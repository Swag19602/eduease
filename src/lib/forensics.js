// Text forensics: signals that the written answer may not be the student's own.
// 1. Shared answers: word 3-gram overlap (Jaccard) between students' answers to the same question.
// 2. Style shift: the written answer and the student's own typed or spoken viva replies should read
//    like the same person. A large gap in sentence length, word length, vocabulary and long-word use
//    is a weak signal, shown in amber for a human to weigh, never a verdict.

const words = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9₹%.\s]/g, " ").split(/\s+/).filter(Boolean);
export function shingles(t, n = 3) {
  const w = words(t).map((x) => x.replace(/\.$/, "")), out = new Set();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}
export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export const SHARED_MIN = 0.45; // share of distinct 3-word phrases in common
// For every session, the closest other answer to the same question. Two sample sessions are never
// compared with each other: their texts come from the same few templates.
const cache = new WeakMap();
export function sharedIndex(sessions) {
  if (cache.has(sessions)) return cache.get(sessions);
  const docs = [];
  sessions.forEach((s) => (s.items || []).forEach((it, i) => { if (it.written && it.written.split(/\s+/).length >= 15) docs.push({ s, i, qid: it.qid, sh: shingles(it.written) }); }));
  const out = {};
  for (let x = 0; x < docs.length; x++) for (let y = x + 1; y < docs.length; y++) {
    const A = docs[x], B = docs[y];
    if (A.qid !== B.qid || A.s.id === B.s.id || (A.s.sample && B.s.sample)) continue;
    const j = jaccard(A.sh, B.sh);
    if (j < SHARED_MIN) continue;
    for (const [me, other] of [[A, B], [B, A]]) if (!out[me.s.id] || out[me.s.id].sim < j) out[me.s.id] = { sim: j, with: other.s.candidate, withId: other.s.id };
  }
  cache.set(sessions, out);
  return out;
}

export function styleOf(t) {
  const w = words(t);
  const sents = String(t || "").split(/[.!?]+\s/).filter((x) => x.trim().length > 2);
  if (w.length < 20) return null;
  const types = new Set(w);
  return {
    wordLen: w.reduce((a, x) => a + x.length, 0) / w.length,
    sentLen: w.length / Math.max(1, sents.length),
    ttr: types.size / Math.sqrt(w.length), // root type-token ratio, steadier across lengths than plain TTR
    longShare: w.filter((x) => x.length >= 8).length / w.length,
    n: w.length,
  };
}
// typical spread of each feature among student writing; the shift is the mean of the scaled gaps
const SCALE = { wordLen: 0.7, sentLen: 9, ttr: 1.4, longShare: 0.08 };
export const SHIFT_MIN = 1.6;
export function styleShift(item) {
  const own = (item.transcript || []).filter((t) => t.reply && !(t.typing?.pastes || t.typing?.inserts)).map((t) => t.reply).join(". ");
  const a = styleOf(item.written), b = styleOf(own);
  if (!a || !b) return null;
  const parts = Object.fromEntries(Object.keys(SCALE).map((k) => [k, Math.abs(a[k] - b[k]) / SCALE[k]]));
  const score = Object.values(parts).reduce((x, y) => x + y, 0) / Object.keys(parts).length;
  const top = Object.entries(parts).sort((x, y) => y[1] - x[1])[0][0];
  const say = { wordLen: "word length", sentLen: "sentence length", ttr: "vocabulary range", longShare: "use of long words" }[top];
  return { score, written: a, replies: b, top: say, flag: score >= SHIFT_MIN };
}
