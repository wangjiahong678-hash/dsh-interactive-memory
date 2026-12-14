// 互动记忆 · 当轮输入检索 + 注入预算
const CAT_W = { agreement: 1.6, pref: 1.2, memory: 1.0 };

export function tokenize(text) {
  const s = (text || '').toLowerCase();
  const out = new Set();
  for (const w of s.match(/[a-z0-9_]{2,}/g) || []) out.add(w);
  for (const run of s.match(/[\u4e00-\u9fff]+/g) || []) {
    if (run.length === 1) out.add(run);
    else for (let i = 0; i < run.length - 1; i++) out.add(run.slice(i, i + 2));
    if (run.length <= 4) out.add(run);
  }
  return out;
}

export function scoreRecord(rec, tokens, now = Date.now()) {
  const rt = tokenize(rec.text + ' ' + (rec.quote || ''));
  let overlap = 0;
  for (const t of tokens) if (rt.has(t)) overlap += 1;
  if (!overlap) return 0;
  let score = overlap * 2 + (CAT_W[rec.cat] || 1);
  if (rec.pinned) score += 3;
  const age = now - (rec.updatedAt || rec.createdAt);
  if (age < 7 * 86400_000) score += 1.5;
  else if (age < 30 * 86400_000) score += 0.8;
  return score;
}

export function selectRecords(store, prompt, { budget = 600, maxItems = 8, now = Date.now() } = {}) {
  const tokens = tokenize(prompt);
  const scored = store.active()
    .map((rec) => ({ rec, score: scoreRecord(rec, tokens, now) }))
    .filter((x) => x.score >= 2.5)
    .sort((a, b) => b.score - a.score);
  const picked = [];
  let used = 0;
  for (const { rec } of scored) {
    if (picked.length >= maxItems) break;
    const lineLen = rec.text.length + 24;
    if (used + lineLen > budget) continue;
    picked.push(rec);
    used += lineLen;
  }
  return { picked, used, scanned: store.active().length };
}

export function buildBlock(records) {
  if (!records.length) return null;
  const lines = records.map((r) => {
    const cat = r.cat === 'agreement' ? '约定' : r.cat === 'pref' ? '偏好' : '回忆';
    const short = r.text.length > 72 ? r.text.slice(0, 72) + '…' : r.text;
    return `- [${cat}][${r.id}] ${short}`;
  });
  return [
    '[互动记忆] 以下是我和用户之间已确认/可核对的少量相关条目；需要原话或出处时调用 im_expand(id)。',
    ...lines,
  ].join('\n');
}
