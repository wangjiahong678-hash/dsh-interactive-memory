// DSH adapter portions adapted from Hindsight, Copyright (c) 2025 Vectorize AI, Inc. See THIRD_PARTY_NOTICES.txt (MIT).
// Interactive memory for DSH.
// Keeps three kinds of durable interaction memory as plain local records
// (no extraction, no embeddings): explicit "记住：…" writes, auto memories,
// and pending proposals that wait for confirmation. Injecting a small lexical
// recall block is opt-in (config.inject) so the old Hindsight injection can be
// switched off independently.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { InteractiveMemory } from './lib/hooks.mjs';
import { createOldClient } from './lib/oldbank.mjs';

const PLUGIN = 'interactive-memory';
const here = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.resolve(here, '.local', 'plugin-config.json');

const DEFAULTS = {
  enabled: false,
  inject: false,
  dataDir: path.resolve(here, '.local', 'data'),
  budget: 600,
  maxItems: 8,
  autoCapture: false,
  // 老 Hindsight 长期库：只读按需检索，不再整段注入。
  // enabled=false 或 bank 为空则完全断开。
  oldBank: {
    enabled: false,
    baseUrl: 'http://127.0.0.1:9077',
    bank: '',
    topK: 3,
    maxChars: 500,
    timeoutMs: 30000,
    ttlMs: 15 * 60 * 1000,
  },
};

function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const merged = { ...DEFAULTS, ...raw };
    merged.oldBank = { ...DEFAULTS.oldBank, ...(raw.oldBank || {}) };
    return merged;
  } catch {
    return { ...DEFAULTS };
  }
}

let cfg = loadConfig();
let cfgMtime = 0;
let memoryInstance = null;
let instanceKey = '';
const lastInjected = new Map();

function refreshConfig() {
  try {
    const st = fs.statSync(configPath);
    if (st.mtimeMs !== cfgMtime) {
      cfgMtime = st.mtimeMs;
      cfg = loadConfig();
    }
  } catch {
    /* no config file: keep defaults */
  }
  const key = JSON.stringify({ dir: cfg.dataDir, oldBank: cfg.oldBank });
  if (memoryInstance && instanceKey !== key) memoryInstance = null;
}

function memory() {
  refreshConfig();
  if (!memoryInstance) {
    const oldCfg = cfg.oldBank || {};
    const oldClient =
      oldCfg.enabled !== false && oldCfg.bank
        ? createOldClient({
            baseUrl: oldCfg.baseUrl,
            bank: oldCfg.bank,
            topK: oldCfg.topK,
            maxChars: oldCfg.maxChars,
            timeoutMs: oldCfg.timeoutMs,
          })
        : null;
    memoryInstance = new InteractiveMemory({
      dir: cfg.dataDir,
      budget: cfg.budget,
      maxItems: cfg.maxItems,
      autoCapture: cfg.autoCapture !== false,
      oldClient,
      oldTtlMs: oldCfg.ttlMs || 15 * 60 * 1000,
    });
    instanceKey = JSON.stringify({ dir: cfg.dataDir, oldBank: cfg.oldBank });
  }
  return memoryInstance;
}

function messageOf(text, form) {
  return {
    id: crypto.randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: `plugin:${PLUGIN}`, form },
  };
}

function promptOf(messages) {
  return (messages || [])
    .filter((message) => message?.source?.kind === 'user')
    .flatMap((message) => message.content || [])
    .filter((block) => block?.type === 'text' && block.text)
    .map((block) => block.text)
    .join('\n')
    .trim();
}

async function preStep({ agent, signal }, next) {
  const decision = await next();
  if (decision.kind !== 'enter' || signal?.aborted) return decision;
  refreshConfig();
  if (!cfg.enabled) return decision;
  const text = promptOf(decision.messages);
  if (!text) return decision;
  const sessionId = agent?.session?.header?.id;
  if (!sessionId) return decision;

  let result;
  try {
    result = await memory().handleUserTurn({ session: sessionId, text });
  } catch (error) {
    // Memory failures must never block the chat.
    return decision;
  }

  const extra = [];
  if (result?.ack) extra.push(messageOf(result.ack, 'ack'));
  if (cfg.inject && result?.injection && lastInjected.get(sessionId) !== result.injection) {
    extra.push(messageOf(result.injection, 'recall'));
    lastInjected.set(sessionId, result.injection);
  }
  if (!extra.length) return decision;
  return { kind: 'enter', messages: [...decision.messages, ...extra] };
}

function registerTools(ctx) {
  ctx.inject(['tools'], (toolCtx) => {
    const tools = toolCtx.tools;
    if (!tools?.register) return;

    const register = (name, description, properties, run) => {
      tools.register({
        name,
        description,
        parameters: {
          type: 'object',
          properties,
          ...(Object.keys(properties).length ? { required: Object.keys(properties) } : {}),
        },
        output: {
          schema: { type: 'string' },
          render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
          try {
            refreshConfig(); if (!cfg.enabled) return 'Memory disabled'; return await run(args || {});
          } catch (error) {
            return `interactive memory tool failed: ${String(error).slice(0, 200)}`;
          }
        },
      });
    };

    const CAT_LABEL = { pref: '偏好', agreement: '约定', memory: '回忆' };
    const fmt = (record) =>
      `${record.id} [${CAT_LABEL[record.cat] || record.cat}]${record.ttlDays ? ` ttl=${record.ttlDays}d` : ''} ${record.text}`;

    register(
      'im_status',
      'Show interactive memory status: counts by category/status and whether recall injection is on.',
      {},
      () => {
        const m = memory();
        const all = m.store ? m.store.all() : [];
        const count = (fn) => all.filter(fn).length;
        return [
          `inject=${cfg.inject ? 'on' : 'off'} enabled=${cfg.enabled ? 'on' : 'off'} auto=${cfg.autoCapture === false ? 'off' : 'on'}`,
          `total=${all.length} active=${count((r) => r.status === 'active')} pending=${count((r) => r.status === 'pending')} archived=${count((r) => r.status === 'archived')}`,
          `pref=${count((r) => r.cat === 'pref')} agreement=${count((r) => r.cat === 'agreement')} memory=${count((r) => r.cat === 'memory')}`,
          `dataDir=${cfg.dataDir}`,
        ].join('\n');
      },
    );

    register(
      'im_recent',
      'List the most recent active interactive memories.',
      { n: { type: 'string', description: 'how many (default 8)' } },
      (args) => {
        const n = Math.min(20, Math.max(1, parseInt(args.n, 10) || 8));
        const rows = memory().recent(n);
        if (!rows.length) return 'no active interactive memories';
        return rows.map(fmt).join('\n');
      },
    );

    register(
      'im_pending',
      'List proposed memories that are waiting for the user to confirm.',
      {},
      () => {
        const rows = memory().pending();
        if (!rows.length) return 'no pending proposals';
        return rows.map(fmt).join('\n');
      },
    );

    register(
      'im_confirm',
      'Confirm a pending memory proposal so it becomes active.',
      { id: { type: 'string', description: 'pending record id' } },
      (args) => {
        const r = memory().confirm(args.id);
        return JSON.stringify(r, null, 2);
      },
    );

    register(
      'im_forget',
      'Archive (forget) one interactive memory record. The user can restore it later.',
      { id: { type: 'string', description: 'record id' } },
      (args) => {
        const r = memory().forget(args.id);
        return JSON.stringify(r, null, 2);
      },
    );

    register(
      'im_expand',
      'Show one interactive memory record in full, including its original quote and source.',
      { id: { type: 'string', description: 'record id' } },
      (args) => {
        const r = memory().expand(args.id);
        if (!r) return `not found: ${args.id}`;
        return JSON.stringify(r, null, 2);
      },
    );

    register(
      'im_search',
      'Search interactive memories by lexical match and return short records.',
      { q: { type: 'string', description: 'query text' } },
      (args) => {
        const m = memory();
        const query = String(args.q || '').trim();
        if (!query) return 'empty query';
        const rows = m.store
          ? m.store.all().filter((r) => r.status === 'active' && (r.text.includes(query) || (r.quote || '').includes(query)))
          : [];
        if (!rows.length) return 'no matching interactive memories';
        return rows.slice(0, 10).map(fmt).join('\n');
      },
    );

    register(
      'im_recall_old',
      'Look up the old Hindsight long-term bank (read-only, on demand). Returns top matching memories with their ids.',
      { q: { type: 'string', description: 'query text' } },
      async (args) => {
        const m = memory();
        if (!m.oldClient) return 'old bank bridge is disabled in plugin-config.json (oldBank.enabled=false)';
        const query = String(args.q || '').trim();
        if (!query) return 'empty query';
        const items = await m.oldRecall(query);
        if (!items.length) return 'no matching old-bank memories';
        return items
          .map((it) => `${it.id ? `${it.id} ` : ''}[${it.type}${it.score != null ? ` score=${it.score.toFixed(2)}` : ''}] ${it.text}`)
          .join('\n');
      },
    );
  });
}

function apply(ctx) {
  refreshConfig();
  ctx.on('agent/pre-step', preStep, { prepend: true });
  registerTools(ctx);
}

const name = PLUGIN;
const inject = [];
export { apply, name, inject };
export default { name, inject, apply };


