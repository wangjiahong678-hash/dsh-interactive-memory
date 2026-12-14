// 互动记忆 · 写入规则（显式命令 / 规则式自主记忆 / 待确认提案）
import crypto from 'node:crypto';
import { hashText } from './store.mjs';
import { tokenize, scoreRecord } from './retrieve.mjs';

const EPHEMERAL = /今天|今晚|这次|暂时|一会儿|刚刚|现在不想|临时/;
const SENSITIVE = /密码|密钥|api[\s_-]?key|token|身份证|银行卡|住址|手机号|工资|病历/;

export function classifyCat(text) {
  if (/约定|以后|每次|一律|不要|必须|记得|交接|格式/.test(text)) return 'agreement';
  if (/喜欢|讨厌|偏好|称呼|叫我|管我叫|风格|口味/.test(text)) return 'pref';
  return 'memory';
}

export function newId() {
  return 'im_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

export function addExplicit(store, { text, source = null, cat = null }) {
  const body = (text || '').trim();
  if (!body) return { status: 'empty' };
  const h = hashText(body);
  const dupe = store.active().find((r) => hashText(r.text) === h);
  if (dupe) return { status: 'duplicate', id: dupe.id };
  const id = newId();
  store.append({
    op: 'add', id, cat: cat || classifyCat(body), text: body, quote: body,
    source, status: 'active', ttlDays: null, confirmed: true,
    reason: '用户显式命令',
  });
  return { status: 'added', id, cat: cat || classifyCat(body), explicit: true };
}

export function resolveTarget(store, body) {
  const b = (body || '').trim();
  const byId = b.match(/^(im_[a-z0-9]{6,})/i);
  if (byId) {
    const rec = store.get(byId[1]);
    return rec ? { status: 'unique', rec } : { status: 'notfound' };
  }
  const hits = store.all().filter((r) => r.status === 'active' && r.text.includes(b));
  if (hits.length === 1) return { status: 'unique', rec: hits[0] };
  if (hits.length === 0) return { status: 'notfound' };
  return { status: 'ambiguous', candidates: hits.slice(0, 5).map((r) => ({ id: r.id, text: r.text })) };
}

export function updateExplicit(store, body) {
  const m = (body || '').match(/^(.*?)=>(.*)$/s);
  if (!m) return { status: 'need-format' };
  const target = resolveTarget(store, m[1]);
  if (target.status === 'notfound') return { status: 'notfound' };
  if (target.status === 'ambiguous') return { status: 'ambiguous', candidates: target.candidates };
  const rec = target.rec;
  store.append({ op: 'update', id: rec.id, text: m[2].trim(), quote: m[2].trim() });
  return { status: 'updated', id: rec.id };
}

export function forgetExplicit(store, body) {
  const target = resolveTarget(store, body);
  if (target.status === 'notfound') return { status: 'notfound' };
  if (target.status === 'ambiguous') return { status: 'ambiguous', candidates: target.candidates };
  store.append({ op: 'archive', id: target.rec.id });
  return { status: 'archived', id: target.rec.id };
}

export function restoreExplicit(store, body) {
  const b = (body || '').trim();
  const byId = b.match(/^(im_[a-z0-9]{6,})/i);
  const rec = byId ? store.get(byId[1]) : store.all().find((r) => r.status === 'archived' && r.text.includes(b));
  if (!rec) return { status: 'notfound' };
  store.append({ op: 'restore', id: rec.id });
  return { status: 'restored', id: rec.id };
}

export function proposeAuto(store, { text, quote, sourceText, cat, reason, source = null, now = Date.now() }) {
  const body = (text || '').trim();
  if (!body) return { status: 'skip', why: 'empty' };
  if (!quote || !(sourceText || '').includes(quote)) return { status: 'skip', why: 'no-quote-evidence' };
  if (!['pref', 'agreement', 'memory'].includes(cat)) return { status: 'skip', why: 'bad-cat' };
  if (EPHEMERAL.test(body) || EPHEMERAL.test(quote || '')) return { status: 'skip', why: 'ephemeral' };
  if (SENSITIVE.test(body)) return { status: 'skip', why: 'sensitive' };
  const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
  const todayAuto = store.all().filter((r) => !r.confirmed && r.createdAt >= todayStart.getTime()).length;
  if (todayAuto >= 3) return { status: 'skip', why: 'daily-limit' };
  const h = hashText(body);
  const dupe = store.active().find((r) => hashText(r.text) === h);
  if (dupe) return { status: 'skip', why: 'duplicate', id: dupe.id };
  if (cat === 'agreement' && store.active().some((r) => r.confirmed && r.cat === 'agreement')) {
    return { status: 'skip', why: 'override-confirmed-agreement' };
  }
  const id = newId();
  store.append({
    op: 'add', id, cat, text: body, quote, source, status: 'active',
    ttlDays: 30, confirmed: false, reason: reason || '规则判定',
  });
  return { status: 'added', id, cat, ttlDays: 30, auto: true };
}

export function proposePending(store, { text, quote, sourceText, cat, reason, source = null, now = Date.now() }) {
  const body = (text || '').trim();
  if (!body) return { status: 'skip', why: 'empty' };
  if (quote && sourceText && !sourceText.includes(quote)) return { status: 'skip', why: 'no-quote-evidence' };
  if (!['pref', 'agreement', 'memory'].includes(cat)) return { status: 'skip', why: 'bad-cat' };
  const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
  const todayPending = store.all().filter((r) => r.status === 'pending' && r.createdAt >= todayStart.getTime()).length;
  if (todayPending >= 3) return { status: 'skip', why: 'pending-limit' };
  const id = newId();
  store.append({
    op: 'add', id, cat, text: body, quote: quote || body, source,
    status: 'pending', ttlDays: null, confirmed: false, reason: reason || '待用户确认',
  });
  return { status: 'pending', id, cat };
}

export function confirmPending(store, id) {
  const rec = store.get(id);
  if (!rec || rec.status !== 'pending') return { status: 'notfound' };
  store.append({ op: 'confirm', id });
  return { status: 'confirmed', id };
}
