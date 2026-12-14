// Planner lab: the viva planner's rules with every parameter exposed, run on defined student profiles
// (the project document's Section 8 simulation). At the default parameters it reproduces the live
// planner step for step; a test checks that. Changing a parameter here never changes a live exam.
import { pAbove, THRESH, STOP, K, PRIOR, LEVELS } from "./planner.js";

export const DEFAULTS = { K, STOP, THRESH, writtenWeight: 0.6, maxFollowups: 3, prior: PRIOR.a, levels: true };

export const PROFILES = [
  { key: "strong", name: "Strong: wrote well and explains well", written: 0.85, probe: [0.85, 0.85], consistent: true, cEv: 0.85 },
  { key: "ai", name: "AI-written answer: cannot explain it", written: 0.88, probe: [0.2, 0.2], consistent: false, cEv: 0.2 },
  { key: "mixed", name: "Mixed: understands one concept only", written: 0.7, probe: [0.85, 0.25], consistent: true, cEv: 0.6 },
  { key: "late", name: "Weak written answer, but explains well", written: 0.35, probe: [0.85, 0.85], consistent: true, cEv: 0.8 },
  { key: "weak", name: "Weak throughout", written: 0.3, probe: [0.25, 0.25], consistent: true, cEv: 0.3 },
];

const H = (p) => (p <= 0 || p >= 1 ? 0 : -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p)));
export function makePlanner(P = DEFAULTS) {
  const pr = { a: P.prior, b: P.prior };
  const update = (bel, c, e, w = 1) => { const cur = bel[c] || pr; const ww = Math.max(0.25, Math.min(1.75, w)); return { ...bel, [c]: { a: cur.a + e * ww * P.K, b: cur.b + (1 - e) * ww * P.K } }; };
  const cp = (bel, c) => pAbove(bel[c].a, bel[c].b, P.THRESH);
  const decided = (p) => p >= P.STOP || p <= 1 - P.STOP;
  const overall = (bel) => { const ps = Object.keys(bel).map((c) => cp(bel, c)); return 0.5 * Math.min(...ps) + 0.5 * ps.reduce((a, b) => a + b, 0) / ps.length; };
  const gain = (bel, c) => {
    const x = bel[c], n = x.a + x.b, m1 = x.a / n, m2 = (x.a * (x.a + 1)) / (n * (n + 1));
    const probs = [m2, 2 * (m1 - m2), 1 - 2 * m1 + m2];
    return Math.max(0, H(cp(bel, c)) - [0.85, 0.5, 0.15].reduce((a, e, i) => a + probs[i] * H(cp(update(bel, c, e), c)), 0));
  };
  const level = (bel, c) => { const m = bel[c].a / (bel[c].a + bel[c].b); return m < 0.5 ? "explain" : m < 0.68 ? "apply" : "transfer"; };
  return { update, cp, decided, overall, gain, level, pr };
}

// Runs one viva the way Sit.jsx does: written evidence, then follow-ups chosen by expected gain,
// a consistency check as the third, stop when every concept is decided or the budget is spent.
export function simulate(profile, P = DEFAULTS, concepts = ["c1", "c2"]) {
  const pl = makePlanner(P);
  let b = Object.fromEntries(concepts.map((c) => [c, { ...pl.pr }]));
  const traj = [{ label: "Prior", p: pl.overall(b) }];
  concepts.forEach((c) => (b = pl.update(b, c, profile.written, P.writtenWeight)));
  traj.push({ label: "Written", p: pl.overall(b) });
  const asked = [], steps = [];
  let stop = "budget";
  for (;;) {
    if (asked.length >= P.maxFollowups) { stop = "budget"; break; }
    if (asked.length >= 1 && concepts.every((c) => pl.decided(pl.cp(b, c)))) { stop = "confident"; break; }
    const cons = asked.length === 2 && P.maxFollowups >= 3 && !steps.some((s) => s.mode === "consistency");
    const open = concepts.filter((c) => !pl.decided(pl.cp(b, c))).map((c) => ({ c, score: pl.gain(b, c) - 0.02 * asked.filter((x) => x === c).length })).sort((x, y) => y.score - x.score);
    const c = cons ? concepts[0] : open[0]?.c || concepts[asked.length % concepts.length];
    const lv = cons ? "apply" : pl.level(b, c);
    if (cons) concepts.forEach((cc) => (b = pl.update(b, cc, profile.consistent ? profile.cEv : 0.1, profile.consistent ? 0.5 : 0.9)));
    else { const e = profile.probe[concepts.indexOf(c)]; const L = LEVELS[lv]; b = pl.update(b, c, e, P.levels ? (e >= 0.5 ? L.good : L.bad) : 1); }
    asked.push(c);
    steps.push({ concept: c, mode: cons ? "consistency" : "probe", level: lv });
    traj.push({ label: `Follow-up ${asked.length}`, p: pl.overall(b) });
  }
  const p = pl.overall(b);
  return { traj, steps, stop, p, verdict: p >= P.STOP ? "Verified" : p <= 1 - P.STOP ? "Not verified" : "Partly verified", perConcept: concepts.map((c) => pl.cp(b, c)) };
}
