// 互动记忆 · 规则式自主记忆
// 只从普通用户消息里识别两类低风险信号：
//   - 强偏好（我喜欢/我讨厌/叫我…）→ 允许自动生效（30 天到期、每天 3 条）
//   - 强约定 / 弱信号 → 写成待确认提案，等用户点头
// 不做模型抽取，不调用任何 LLM。
const STRONG_PREF =
  /我(最|更|也)?(喜欢|讨厌|不喜欢|爱用|爱吃|爱喝|习惯|受不了|怕)|叫(我|我做)|称呼我|我的(口味|风格|偏好|习惯)[是：:]/;
const STRONG_CONV =
  /以后(都|要|别|不要|直接|先|就)|从今以后|我们(约定|说好|统一)|每次(都|要|别)|一律|永远(不要|别|都)/;
const WEAK = /下次|以后可以|最好|建议|可以的话|尽量/;
const EPHEMERAL = /今天|今晚|这次|暂时|一会儿|刚刚|现在|周末|明天/;

function sentenceWith(text, re) {
  for (const m of text.matchAll(/[^。！？!?\n]+[。！？!?]?/g)) {
    const s = m[0].trim();
    if (s && re.test(s)) return s.slice(0, 120);
  }
  return null;
}

export function detectCandidate(rawText) {
  const text = String(rawText || '').trim();
  if (text.length < 4 || text.length > 300) return null;
  if (text.startsWith('```') || text.startsWith('~~~') || text.startsWith('>')) return null;
  if (/^[\w./\\:-]{1,10}\s+(is|are|was|error|failed)/im.test(text)) return null;
  const pref = sentenceWith(text, STRONG_PREF);
  if (pref && !EPHEMERAL.test(pref)) return { cat: 'pref', strength: 'strong', text: pref, quote: pref };
  const conv = sentenceWith(text, STRONG_CONV);
  if (conv && !EPHEMERAL.test(conv)) return { cat: 'agreement', strength: 'strong', text: conv, quote: conv };
  const weak = sentenceWith(text, WEAK);
  if (weak && !EPHEMERAL.test(weak)) return { cat: 'memory', strength: 'weak', text: weak, quote: weak };
  return null;
}
