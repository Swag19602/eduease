// Bayesian viva planner.
// Each concept has a Beta(a, b) belief about the student's mastery m in [0, 1].
// "Understands" means m > THRESH. Evidence e in [0, 1] with weight w updates a += e*w*K, b += (1-e)*w*K.
// The planner asks about the concept whose verdict is most uncertain, and stops once every
// concept is decided (P >= STOP or P <= 1 - STOP) or the follow-up budget is spent.

export const THRESH = 0.6;
export const STOP = 0.85;
export const K = 4;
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

export function nextConcept(belief, asked = []) {
  const ids = Object.keys(belief).filter((id) => !decided(conceptP(belief, id)));
  if (!ids.length) return null;
  // most uncertain first; small penalty for asking the same concept repeatedly
  const score = (id) => { const p = conceptP(belief, id); return p * (1 - p) - 0.04 * asked.filter((x) => x === id).length; };
  return ids.sort((x, y) => score(y) - score(x))[0];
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
