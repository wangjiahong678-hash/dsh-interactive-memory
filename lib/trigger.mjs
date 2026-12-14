// 互动记忆 · 显式命令解析（只认顶层用户消息开头，全角/半角冒号）
const CMD = /^(记住|更新记忆|忘掉记忆|确认记忆|恢复记忆)\s*[:：]\s*([\s\S]*)$/;

export function parseCommand(text) {
  if (typeof text !== 'string') return null;
  const t = text.replace(/^\uFEFF/, '').trimStart();
  if (!t) return null;
  if (t.startsWith('```') || t.startsWith('~~~')) return null;
  const m = t.match(CMD);
  if (!m) return null;
  return { op: m[1], body: (m[2] || '').trim() };
}
