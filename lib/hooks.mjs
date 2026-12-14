// 互动记忆 · 与插件钩子的对接层
// 三类写入：显式命令、规则式自主记忆（强偏好自动 / 其余先提案）、待确认提案。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Store } from './store.mjs';
import { parseCommand } from './trigger.mjs';
import { detectCandidate } from './autocapture.mjs';
import {
  addExplicit, updateExplicit, forgetExplicit, restoreExplicit, resolveTarget,
  proposeAuto, proposePending, confirmPending,
} from './manage.mjs';
import { selectRecords, buildBlock } from './retrieve.mjs';
import { buildOldBlock } from './oldbank.mjs';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

export class InteractiveMemory {
  constructor({ dir, budget = 600, maxItems = 8, autoCapture = true, oldClient = null, oldTtlMs = 15 * 60 * 1000 }) {
    this.dir = dir;
    this.budget = budget;
    this.maxItems = maxItems;
    this.autoCapture = autoCapture;
    this.oldClient = oldClient; // 只读老库 recall；null = 不接老库
    this.oldTtlMs = oldTtlMs;
    this.oldCache = new Map();   // session -> { ts, items, block }
    this.oldInflight = new Map(); // session -> true（防并发重复请求）
    this.oldBank = oldClient?.bank || null;
    this.oldTopK = oldClient?.topK || 3;
    // 仅用于验收断言“旧链路 0 调用”
    this.lastOldIds = [];
    this.cacheFile = path.join(dir, 'im-cache.json');
    this.diagFile = path.join(dir, 'im-diag.jsonl');
    this.broken = null;
    try {
      this.store = new Store(dir);
      if (this.store.error) this.broken = this.store.error;
    } catch (e) {
      this.broken = String(e);
      this.store = null;
    }
  }

  diag(event, data = {}) {
    try {
      fs.appendFileSync(this.diagFile, JSON.stringify({ ts: Date.now(), event, ...data }) + '\n');
    } catch { /* 诊断写失败不影响主流程 */ }
  }

  ackText(r) {
    if (r.status === 'added' && r.auto) return `已自动记住（${r.id}，${r.cat}，30 天到期）；不对就说「忘掉记忆：${r.id}」`;
    if (r.status === 'added') return `已记住（${r.id}，${r.cat}）`;
    if (r.status === 'updated') return `已更新（${r.id}），旧内容不再使用`;
    if (r.status === 'archived') return `已忘掉（${r.id}），归档可恢复`;
    if (r.status === 'restored') return `已恢复（${r.id}）`;
    if (r.status === 'confirmed') return `已确认（${r.id}），现在生效`;
    if (r.status === 'duplicate') return `已存在相同条目（${r.id}），未重复写入`;
    if (r.status === 'ambiguous') {
      return `匹配到多条，请问是哪一条：\n` + r.candidates.map((c) => `- ${c.id} ${c.text.slice(0, 40)}`).join('\n');
    }
    if (r.status === 'notfound') return '没有找到匹配的条目，未做修改';
    if (r.status === 'need-format') return '更新格式：更新记忆：<目标> => <新内容>';
    if (r.status === 'pending') return `已记为候选（${r.id}）；确认后生效，说「确认记忆：${r.id}」`;
    if (r.status === 'skip') return null;
    return `操作结果：${r.status}`;
  }

  applyCommand(cmd, src) {
    if (cmd.op === '记住') return addExplicit(this.store, { text: cmd.body, source: src });
    if (cmd.op === '更新记忆') return updateExplicit(this.store, cmd.body);
    if (cmd.op === '忘掉记忆') return forgetExplicit(this.store, cmd.body);
    if (cmd.op === '确认记忆') return confirmPending(this.store, cmd.body.trim());
    if (cmd.op === '恢复记忆') return restoreExplicit(this.store, cmd.body);
    return { status: 'skip', why: 'unknown-op' };
  }

  autoRemember(text, src) {
    const cand = detectCandidate(text);
    if (!cand) return null;
    if (cand.strength === 'strong' && cand.cat === 'pref') {
      const r = proposeAuto(this.store, { ...cand, sourceText: text, source: src, reason: '规则：强偏好' });
      this.diag('auto_capture', { cat: cand.cat, status: r.status, id: r.id || null, why: r.why || null });
      return this.ackText(r);
    }
    const r = proposePending(this.store, { ...cand, sourceText: text, source: src, reason: '规则：约定/弱信号' });
    this.diag('pending_capture', { cat: cand.cat, status: r.status, id: r.id || null, why: r.why || null });
    return this.ackText(r);
  }

  async handleUserTurn({ session = 'anon', msgId = null, text = '', role = 'user', sourceKind = 'user' } = {}) {
    if (role !== 'user' || String(sourceKind).startsWith('plugin:')) {
      return { ack: null, injection: null, skipped: 'not-user-message' };
    }
    if (this.broken) {
      this.diag('paused_broken', { reason: this.broken });
      return { ack: null, injection: null, paused: true, error: this.broken };
    }
    const src = { session, msgId, ts: Date.now() };
    let ack = null;
    const cmd = parseCommand(text);
    try {
      if (cmd) {
        ack = this.ackText(this.applyCommand(cmd, src));
        this.diag('command', { op: cmd.op, ack: String(ack).slice(0, 80) });
      } else if (this.autoCapture) {
        ack = this.autoRemember(text, src);
      }
    } catch (e) {
      this.diag('write_error', { error: String(e) });
      ack = '记忆写入失败（不影响聊天）：' + String(e).slice(0, 120);
    }
    let injection = null;
    try {
      injection = await this.buildInjection(session, text);
    } catch (e) {
      this.diag('inject_error', { error: String(e) });
    }
    return { ack, injection, version: this.store?.version };
  }

  async buildInjection(session, prompt) {
    if (!prompt || this.broken) return null;
    const hash = sha(prompt);
    let cache = {};
    try { cache = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')); } catch { cache = {}; }

    // 老库：只读、按会话缓存、后台预取。检索本身在 CPU 上要 6–12 秒，
    // 绝不能卡在本轮注入里；本轮用缓存，过期就异步刷新，下一轮生效。
    const entry = this.oldCache.get(session);
    const fresh = entry && Date.now() - entry.ts < this.oldTtlMs;
    if (this.oldClient && !fresh) this.refreshOld(session, prompt);
    const oldItems = entry?.items || [];
    const oldBlock = entry?.block || '';
    const oldKey = sha(oldBlock);
    const prev = cache[session];
    if (prev && prev.hash === hash && prev.version === this.store.version && prev.oldKey === oldKey) {
      this.diag('inject_cache_hit', { session });
      return prev.block;
    }
    const { picked, scanned } = selectRecords(this.store, prompt, { budget: this.budget, maxItems: this.maxItems });
    const newBlock = buildBlock(picked);
    const block = [newBlock, oldBlock].filter(Boolean).join('\n\n') || null;
    cache[session] = { hash, version: this.store.version, oldKey, block };
    try { fs.writeFileSync(this.cacheFile, JSON.stringify(cache)); } catch { /* ignore */ }
    this.diag('inject_build', { session, picked: picked.map((p) => p.id), scanned, old: oldItems.length, oldFresh: !!fresh });
    return block;
  }

  refreshOld(session, prompt) {
    if (!this.oldClient) return;
    if (this.oldInflight.has(session)) return;
    this.oldInflight.set(session, true);
    this.oldClient
      .recall(prompt)
      .then((items) => {
        this.oldCache.set(session, { ts: Date.now(), items, block: buildOldBlock(items) });
        this.lastOldIds = items.map((it) => it.id);
        this.diag('old_recall', { session, count: items.length });
      })
      .catch((e) => this.diag('old_recall_failed', { session, error: String(e).slice(0, 160) }))
      .finally(() => this.oldInflight.delete(session));
  }

  oldRecall(query) {
    if (!this.oldClient) return Promise.resolve([]);
    return this.oldClient.recall(query);
  }

  expand(id) {
    const r = this.store.get(id);
    if (!r) return null;
    return { id: r.id, cat: r.cat, status: r.status, text: r.text, quote: r.quote, source: r.source, ttlDays: r.ttlDays, confirmed: r.confirmed };
  }

  recent(n = 5) {
    return this.store.all()
      .filter((r) => r.status === 'active' && !r.confirmed)
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, n)
      .map((r) => ({ id: r.id, cat: r.cat, text: r.text, ttlDays: r.ttlDays }));
  }

  pending() {
    return this.store.all().filter((r) => r.status === 'pending').map((r) => ({ id: r.id, cat: r.cat, text: r.text }));
  }

  confirm(id) { return confirmPending(this.store, id); }
  forget(id) { return forgetExplicit(this.store, id); }
  update(body) { return updateExplicit(this.store, body); }
  auto(args) { return proposeAuto(this.store, args); }
  pendingProposal(args) { return proposePending(this.store, args); }
  resolve(body) { return resolveTarget(this.store, body); }
}
