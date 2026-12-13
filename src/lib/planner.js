// Bayesian viva planner.
// Each concept has a Beta(a, b) belief about the student's mastery m in [0, 1].
// "Understands" means m > THRESH. Evidence e in [0, 1] with weight w updates a += e*w*K, b += (1-e)*w*K.
// The planner asks about the concept whose verdict is most uncertain, and stops once every
// concept is decided (P >= STOP or P <= 1 - STOP) or the follow-up budget is spent.

export const THRESH = 0.6;
export const STOP = 0.85;
export const K = 5;
export const PRIOR = { a: 2, b: 2 };

// P(m > t) for m ~ Beta(a, b), by Simpson integration of the density on [t, 1].
export function pAbove(a, b, t = THRESH) {
  const n = 400;
  const lnB = lgamma(a) + lgamma(b) - lgamma(a + b);
  const f = (x) => (x <= 0 || x >= 1 ? 0 : Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - lnB));
  const h = (1 - t) / n;
  let s = f(t) + f(1 - 1e-9);
  for (let i = 1; i < n; i++) s += f(t + i * h) * (i % 2 ? 4 : 2);
  return Math.max(0, Math.min(1, (s * h) / 3));
}
function lgamma(z) {
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

export function initBelief(conceptIds) {
  const b = {};
  conceptIds.forEach((id) => (b[id] = { ...PRIOR }));
  return b;
}
export function update(belief, conceptId, evidence, weight = 1) {
  const cur = belief[conceptId] || { ...PRIOR };
  const e = Math.max(0, Math.min(1, Number(evidence) || 0));
  const w = Math.max(0.25, Math.min(1.75, Number(weight) || 1));
  return { ...belief, [conceptId]: { a: cur.a + e * w * K, b: cur.b + (1 - e) * w * K } };
}
export const conceptP = (belief, id) => { const x = belief[id] || PRIOR; return pAbove(x.a, x.b); };
export const mastery = (belief, id) => { const x = belief[id] || PRIOR; return x.a / (x.a + x.b); };

// Overall confidence that the student understands the question: the weakest concept limits it.
export function overall(belief) {
  const ids = Object.keys(belief);
  if (!ids.length) return 0;
  const ps = ids.map((id) => conceptP(belief, id));
  const mean = ps.reduce((a, b) => a + b, 0) / ps.length;
  return 0.5 * Math.min(...ps) + 0.5 * mean;
}
export const decided = (p) => p >= STOP || p <= 1 - STOP;

// Expected information gain: how much one more follow-up on this concept is expected to settle
// the verdict "understands or not". The student's reply is modelled as strong, middling or weak, with
// probabilities that follow their mastery m: P(strong) = m^2, P(middling) = 2m(1 - m), P(weak) = (1 - m)^2,
// averaged over the current Beta belief. Each outcome is pushed through the same update the viva uses.
const H = (p) => (p <= 0 || p >= 1 ? 0 : -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p)));
export const OUTCOMES = [{ key: "strong", e: 0.85 }, { key: "middling", e: 0.5 }, { key: "weak", e: 0.15 }];
export function infoGain(belief, id, weight = 1) {
  const x = belief[id] || PRIOR;
  const n = x.a + x.b, m1 = x.a / n, m2 = (x.a * (x.a + 1)) / (n * (n + 1)); // E[m], E[m^2] under Beta(a, b)
  const probs = [m2, 2 * (m1 - m2), 1 - 2 * m1 + m2];
  const before = H(conceptP(belief, id));
  const after = OUTCOMES.reduce((acc, o, i) => acc + probs[i] * H(conceptP(update(belief, id, o.e, weight), id)), 0);
  return Math.max(0, before - after);
}

// Difficulty ladder: start by asking them to explain, move to applying it with new numbers, and
// end with transfer to a new situation once they are clearly doing well. Harder questions answered
// well are stronger evidence; a miss on a hard question is weaker evidence against them.
export const LEVELS = {
  explain: { label: "Explain", hint: "Ask the student to explain the key step in their own words, using their own numbers.", good: 0.85, bad: 1.1 },
  apply: { label: "Apply", hint: "Change one number or condition and ask what happens and why.", good: 1, bad: 1 },
  transfer: { label: "Transfer", hint: "Move the idea to a new situation, or ask for a counter-example or when it would not hold.", good: 1.2, bad: 0.8 },
};
export function levelFor(belief, id) {
  const m = mastery(belief, id);
  return m < 0.5 ? "explain" : m < 0.68 ? "apply" : "transfer";
}
export const levelWeight = (level, evidence) => { const L = LEVELS[level] || LEVELS.apply; return evidence >= 0.5 ? L.good : L.bad; };

// Every undecided concept with its expected gain, best first. Asking the same concept again costs a little.
export function planScores(belief, asked = []) {
  return Object.keys(belief)
    .filter((id) => !decided(conceptP(belief, id)))
    .map((id) => ({ id, p: conceptP(belief, id), gain: infoGain(belief, id), repeats: asked.filter((x) => x === id).length }))
    .map((r) => ({ ...r, score: r.gain - 0.02 * r.repeats }))
    .sort((x, y) => y.score - x.score);
}
export function nextConcept(belief, asked = []) {
  return planScores(belief, asked)[0]?.id ?? null;
}
export function shouldStop(belief, asked, max) {
  if (asked.length >= max) return { stop: true, reason: "budget" };
  if (Object.keys(belief).every((id) => decided(conceptP(belief, id)))) return { stop: true, reason: "confident" };
  return { stop: false };
}
export function verdict(p) {
  if (p >= STOP) return { key: "verified", label: "Understanding verified", tone: "g" };
  if (p <= 1 - STOP) return { key: "not", label: "Not verified", tone: "r" };
  return { key: "partly", label: "Partly verified", tone: "a" };
}

// How much a reply can count, given how it was entered. Pasted or inserted text, or a long reply
// produced in a few seconds, may not be the student's own, so it moves the belief less.
export function replyTrust(t) {
  const ty = t.typing || {};
  const words = (t.reply || "").trim().split(/\s+/).filter(Boolean).length;
  if (ty.pastes || ty.inserts) return { factor: 0.4, why: "Counted at 40%: the reply was pasted or inserted, not typed or spoken." };
  if (!t.voice && t.ms != null && t.ms < 6000 && words >= 25) return { factor: 0.6, why: `Counted at 60%: ${words} words in under 6 seconds.` };
  return { factor: 1, why: "" };
}

