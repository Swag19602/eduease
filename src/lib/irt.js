// Layer 2: adaptive testing with item response theory, and the cohort recalibration loop.
//
// Model: two-parameter logistic (2PL). A student of ability theta scores on item j with expected
// proportion P = 1 / (1 + exp(-a_j (theta - b_j))), where b_j is the item's difficulty and a_j how
// sharply it separates weaker from stronger students. Marks are fractional (0 to 1), so the
// likelihood is the Bernoulli one with a fractional outcome. Parameters are fitted by penalised
// joint maximum likelihood (gradient ascent with normal priors), which stays stable on the small
// cohorts a single class produces. An "item" is one variant of one question.
import { PRIOR, mastery } from "./planner.js";

export const itemKey = (qid, variantId) => `${qid}.${variantId}`;
export const DEFAULT_ITEM = { a: 1, b: 0, n: 0 };
const sig = (x) => 1 / (1 + Math.exp(-x));
export const pCorrect = (theta, it) => sig((it.a ?? 1) * (theta - (it.b ?? 0)));
// Fisher information: how much one response at this ability narrows the ability estimate
export const info = (theta, it) => { const p = pCorrect(theta, it); return (it.a ?? 1) ** 2 * p * (1 - p); };

// The mark that counts for calibration: the faculty mark when there is one, else the verified score.
export function itemMark(s, it) {
  if (s.items?.length === 1 && s.review?.finalScore != null) return s.review.finalScore / 100;
  if (it.judges?.A && it.judges?.B) return (it.judges.A.score + it.judges.B.score) / 200;
  return null;
}

// responses: [{ student, item, x }] with x in [0, 1]
export function fit2PL(responses, iters = 800) {
  const S = [...new Set(responses.map((r) => r.student))], I = [...new Set(responses.map((r) => r.item))];
  const si = new Map(S.map((s, i) => [s, i])), ii = new Map(I.map((s, i) => [s, i]));
  const th = new Float64Array(S.length), b = new Float64Array(I.length), la = new Float64Array(I.length);
  const R = responses.map((r) => [si.get(r.student), ii.get(r.item), Math.max(0.01, Math.min(0.99, r.x))]);
  const lr = 0.08;
  for (let t = 0; t < iters; t++) {
    const gth = new Float64Array(S.length).map((_, i) => -th[i]);            // theta ~ N(0, 1)
    const gb = new Float64Array(I.length).map((_, j) => -b[j] / 4);          // b ~ N(0, 2^2)
    const gla = new Float64Array(I.length).map((_, j) => -la[j] / 0.25);     // log a ~ N(0, 0.5^2)
    for (const [i, j, x] of R) {
      const a = Math.exp(la[j]), p = sig(a * (th[i] - b[j])), r = x - p;
      gth[i] += a * r; gb[j] -= a * r; gla[j] += a * (th[i] - b[j]) * r;
    }
    for (let i = 0; i < S.length; i++) th[i] += lr * gth[i];
    for (let j = 0; j < I.length; j++) { b[j] += lr * gb[j]; la[j] = Math.max(-1.2, Math.min(1, la[j] + lr * 0.5 * gla[j])); }
  }
  const n = (j) => R.filter((r) => r[1] === j).length;
  return {
    theta: Object.fromEntries(S.map((s, i) => [s, +th[i].toFixed(3)])),
    items: Object.fromEntries(I.map((k, j) => [k, { a: +Math.exp(la[j]).toFixed(3), b: +b[j].toFixed(3), n: n(j) }])),
  };
}

// Ability from a few marks, by expected a posteriori over a grid with a N(0, 1) prior.
// Returns the estimate and its standard error.
export function eapTheta(obs, items = {}) {
  let sw = 0, s1 = 0, s2 = 0;
  for (let g = -4; g <= 4.0001; g += 0.1) {
    let ll = -0.5 * g * g;
    for (const { item, x } of obs) { const p = pCorrect(g, items[item] || DEFAULT_ITEM); ll += x * Math.log(p) + (1 - x) * Math.log(1 - p); }
    const w = Math.exp(ll);
    sw += w; s1 += w * g; s2 += w * g * g;
  }
  const m = s1 / sw;
  return { theta: m, se: Math.sqrt(Math.max(0, s2 / sw - m * m)) };
}

// The next question for this student: the unused question whose best variant tells us most about
// their ability right now. Among equally useful variants, the one fewest students have seen, so
// papers stay different from one student to the next.
export function nextItem(ex, session, allSessions = []) {
  const items = ex.calibration?.items || {};
  const obs = (session.items || []).filter((i) => i.status === "done").map((i) => ({ item: itemKey(i.qid, i.variantId), x: itemMark({ items: [] }, i) })).filter((o) => o.x != null);
  const { theta, se } = eapTheta(obs, items);
  const usedQ = new Set((session.items || []).map((i) => i.qid));
  const seen = {};
  allSessions.filter((s) => s.examId === ex.id).forEach((s) => s.items.forEach((i) => { const k = itemKey(i.qid, i.variantId); seen[k] = (seen[k] || 0) + 1; }));
  const cands = [];
  ex.questions.filter((q) => !usedQ.has(q.id)).forEach((q) => q.variants.forEach((v) => {
    const k = itemKey(q.id, v.id), it = items[k] || DEFAULT_ITEM;
    cands.push({ q, v, key: k, info: info(theta, it), b: it.b ?? 0, seen: seen[k] || 0 });
  }));
  if (!cands.length) return null;
  cands.sort((x, y) => (y.info - x.info > 1e-3 ? 1 : x.info - y.info > 1e-3 ? -1 : x.seen - y.seen));
  const c = cands[0];
  return { qid: c.q.id, variantId: c.v.id, variantText: c.v.text, status: "write", pick: { theta: +theta.toFixed(2), se: +se.toFixed(2), info: +c.info.toFixed(3), b: +c.b.toFixed(2), why: `Ability estimate ${theta.toFixed(2)} (±${se.toFixed(2)}). This item gives the most information there (${c.info.toFixed(2)}), difficulty ${c.b.toFixed(2)}.` } };
}

// The recalibration loop: every finished cohort updates item difficulty, the starting belief for each
// concept, follow-up usefulness and the marking offset between the AI and faculty.
export const MIN_COHORT = 5;
export function calibrate(ex, sessions) {
  const done = sessions.filter((s) => s.examId === ex.id && s.status !== "in_progress");
  const responses = [];
  done.forEach((s) => s.items.forEach((it) => { const x = itemMark(s, it); if (x != null) responses.push({ student: s.id, item: itemKey(it.qid, it.variantId), x }); }));
  const fit = responses.length ? fit2PL(responses) : { theta: {}, items: {} };

  // concept priors: cohort mean mastery, shrunk towards 0.5 so a small class moves it only a little
  const conceptPriors = {}, followups = {};
  ex.concepts.forEach((c) => {
    const ms = [], gains = [];
    done.forEach((s) => s.items.forEach((it) => {
      if (it.belief?.[c.id]) ms.push(mastery(it.belief, c.id));
      const tr = it.transcript || [];
      tr.forEach((t, i) => { if (t.conceptId === c.id && t.pAfter != null && t.mode !== "consistency") { const before = i ? tr[i - 1].pAfter : it.traj?.[1]?.p; if (before != null) gains.push(Math.abs(t.pAfter - before)); } });
    }));
    const n = ms.length, m = n ? ms.reduce((a, b) => a + b, 0) / n : 0.5;
    const mu = Math.max(0.35, Math.min(0.65, 0.5 + (m - 0.5) * n / (n + 10)));
    const k = PRIOR.a + PRIOR.b;
    conceptPriors[c.id] = { a: +(k * mu).toFixed(3), b: +(k * (1 - mu)).toFixed(3), n, mastery: +m.toFixed(3) };
    followups[c.id] = { n: gains.length, shift: gains.length ? +(gains.reduce((a, b) => a + b, 0) / gains.length).toFixed(3) : null };
  });

  // marking: how far faculty marks sit from the AI verified score, on sessions faculty marked themselves
  const diffs = done.filter((s) => s.review?.finalScore != null && s.review.decision !== "approve").map((s) => {
    const v = s.items.map((it) => (it.judges?.A && it.judges?.B ? (it.judges.A.score + it.judges.B.score) / 2 : null)).filter((x) => x != null);
    return v.length ? s.review.finalScore - v.reduce((a, b) => a + b, 0) / v.length : null;
  }).filter((x) => x != null);
  const approvals = done.filter((s) => s.review?.decision === "approve").length;
  const all = [...diffs, ...Array(approvals).fill(0)]; // an approval says the AI mark was right
  const bias = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0;

  const stops = done.flatMap((s) => s.items.map((it) => it.stopReason)).filter(Boolean);
  const early = stops.filter((r) => r === "confident").length;
  return {
    at: Date.now(), n: done.length, responses: responses.length,
    items: fit.items, theta: fit.theta, conceptPriors, followups,
    marking: { bias: +bias.toFixed(1), n: all.length, overrides: diffs.length },
    stops: { confident: early, budget: stops.length - early },
  };
}

// Plain-language reading of an item's parameters.
export const difficultyLabel = (b) => (b <= -1 ? "Easy" : b < -0.3 ? "Fairly easy" : b <= 0.3 ? "Medium" : b < 1 ? "Fairly hard" : "Hard");
export const separationLabel = (a) => (a < 0.75 ? "Weak" : a < 1.3 ? "Fair" : "Strong");
