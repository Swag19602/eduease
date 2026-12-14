// Machine learning on the device: an AI-assistance risk model, trained on labelled pilot sessions.
// Label: the pilot condition (1 = told to use AI on the written answer, 0 = own work).
// Model: L2-regularised logistic regression on standardised behavioural features, fitted by gradient
// descent. Evaluation: stratified k-fold cross-validation, so every reported number comes from
// sessions the model did not see while training. A risk score is a signal for faculty, never a verdict.
import { sessionMetrics } from "./metrics.js";
import { styleShift } from "./forensics.js";
import { rng } from "./stats.js";

export const FEATURES = [
  { key: "gap", label: "Written score above verified", get: (s, m) => (m.written != null && m.verified != null ? Math.max(0, m.written - m.verified) / 100 : 0) },
  { key: "pastes", label: "Pastes", get: (s, m) => Math.log1p(m.pastes || 0) },
  { key: "inserted", label: "Text inserted without typing", get: (s) => Math.log1p(s.items.reduce((a, i) => a + (i.typing?.insertChars || 0), 0) / 50) },
  { key: "style", label: "Style shift, answer vs replies", get: (s) => Math.max(0, ...s.items.map((i) => styleShift(i)?.score || 0)) },
  { key: "drift", label: "Drift at consistency check", get: (s) => (s.items.some((i) => (i.transcript || []).some((t) => t.mode === "consistency" && t.judge?.consistent === false)) ? 1 : 0) },
  { key: "fastStart", label: "Fast first keystroke", get: (s) => { const f = s.items[0]?.typing?.firstKeyMs; return f == null ? 0 : Math.max(0, 1 - f / 10000); } },
  { key: "events", label: "Invigilator events", get: (s) => Math.log1p((s.invig?.events || []).filter((e) => e.type !== "paste").length) },
  { key: "judgeGap", label: "Judges disagree", get: (s, m) => (m.gap || 0) / 100 },
];

export function featurise(s) {
  const m = sessionMetrics(s);
  return FEATURES.map((f) => f.get(s, m));
}

const sig = (z) => 1 / (1 + Math.exp(-z));
function fitLR(X, y, { lambda = 0.05, iters = 1500, lr = 0.3 } = {}) {
  const d = X[0].length, n = X.length;
  const mean = Array(d).fill(0), sd = Array(d).fill(0);
  X.forEach((r) => r.forEach((v, j) => (mean[j] += v / n)));
  X.forEach((r) => r.forEach((v, j) => (sd[j] += (v - mean[j]) ** 2 / n)));
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]) || 1;
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]) / sd[j]));
  let w = Array(d).fill(0), b = 0;
  for (let t = 0; t < iters; t++) {
    const gw = Array(d).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) { const e = sig(b + Z[i].reduce((a, v, j) => a + v * w[j], 0)) - y[i]; gb += e / n; Z[i].forEach((v, j) => (gw[j] += (e * v) / n)); }
    w = w.map((wj, j) => wj - lr * (gw[j] + lambda * wj));
    b -= lr * gb;
  }
  return { w, b, mean, sd };
}
export const predict = (model, x) => sig(model.b + x.reduce((a, v, j) => a + ((v - model.mean[j]) / model.sd[j]) * model.w[j], 0));

// AUC by the rank (Mann-Whitney) formula; ROC points for the chart.
export function auc(scores, y) {
  const pos = scores.filter((_, i) => y[i] === 1), neg = scores.filter((_, i) => y[i] === 0);
  if (!pos.length || !neg.length) return null;
  let s = 0;
  for (const p of pos) for (const q of neg) s += p > q ? 1 : p === q ? 0.5 : 0;
  return s / (pos.length * neg.length);
}
export function roc(scores, y) {
  const P = y.filter((v) => v === 1).length, N = y.length - P;
  const order = scores.map((s, i) => [s, y[i]]).sort((a, b) => b[0] - a[0]);
  const pts = [[0, 0]]; let tp = 0, fp = 0;
  order.forEach(([, l]) => { if (l) tp++; else fp++; pts.push([fp / (N || 1), tp / (P || 1)]); });
  return pts;
}

export const MIN_TRAIN = 12;
export function labelledSessions(sessions) {
  return sessions.filter((s) => s.pilot?.condition && s.status !== "in_progress" && s.items.some((i) => i.judges?.A));
}

// Train with stratified k-fold CV for honest metrics, then refit on everything for scoring new sessions.
export function trainRisk(sessions, k = 5, seed = 11) {
  const L = labelledSessions(sessions);
  const y = L.map((s) => (s.pilot.condition === "assisted" ? 1 : 0));
  const nPos = y.filter(Boolean).length;
  if (L.length < MIN_TRAIN || nPos < 3 || L.length - nPos < 3) return { ready: false, n: L.length, nPos };
  const X = L.map(featurise);
  const rand = rng(seed);
  const idx = L.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; } // Fisher-Yates
  idx.sort((a, b) => y[a] - y[b]); // stable: shuffled within each class, then dealt round-robin into folds
  const fold = Array(L.length);
  idx.forEach((i, r) => (fold[i] = r % k));
  const oof = Array(L.length).fill(0);
  for (let f = 0; f < k; f++) {
    const tr = L.map((_, i) => i).filter((i) => fold[i] !== f), te = L.map((_, i) => i).filter((i) => fold[i] === f);
    if (!te.length) continue;
    const m = fitLR(tr.map((i) => X[i]), tr.map((i) => y[i]));
    te.forEach((i) => (oof[i] = predict(m, X[i])));
  }
  const model = fitLR(X, y);
  const at = (th) => {
    const tp = oof.filter((p, i) => p >= th && y[i]).length, fp = oof.filter((p, i) => p >= th && !y[i]).length;
    const fn = oof.filter((p, i) => p < th && y[i]).length, tn = L.length - tp - fp - fn;
    return { th, tp, fp, fn, tn, acc: (tp + tn) / L.length, precision: tp + fp ? tp / (tp + fp) : null, recall: tp / (tp + fn || 1), fpr: fp / (fp + tn || 1) };
  };
  // Brier score: mean squared error of the probabilities (lower is better calibrated)
  const brier = oof.reduce((a, p, i) => a + (p - y[i]) ** 2, 0) / L.length;
  const importance = FEATURES.map((f, j) => ({ key: f.key, label: f.label, weight: model.w[j] })).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  return {
    ready: true, n: L.length, nPos, k, model, importance, brier,
    cv: { auc: auc(oof, y), roc: roc(oof, y), at50: at(0.5), oof, y },
    sample: L.every((s) => s.sample), anySample: L.some((s) => s.sample),
  };
}

// One session's risk, with the features that pushed it up the most.
export function explainRisk(trained, s) {
  if (!trained?.ready) return null;
  const x = featurise(s), m = trained.model;
  const contrib = FEATURES.map((f, j) => ({ label: f.label, c: ((x[j] - m.mean[j]) / m.sd[j]) * m.w[j] })).sort((a, b) => b.c - a.c);
  return { p: predict(m, x), top: contrib.filter((c) => c.c > 0.2).slice(0, 3) };
}

// Memoised per data snapshot, so every screen shares one trained model.
const memo = new WeakMap();
export function riskModel(sessions) {
  if (!memo.has(sessions)) memo.set(sessions, trainRisk(sessions));
  return memo.get(sessions);
}
