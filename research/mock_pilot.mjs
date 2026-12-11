// EduEase: generator for the MOCK pilot data set and the planner simulation.
//
// MOCK DATA. Nothing produced here was collected from real people. The rows are simulated
// participants, generated so the planned pilot analysis (Section 7 of the project document)
// can be demonstrated end to end before any real data exists.
//
// The AI side of every mock row comes from the prototype's own viva planner (src/lib/planner.js),
// run exactly as the exam page runs it: written evidence at weight 0.6, one to three follow-ups,
// the most uncertain concept asked first, a consistency check as the third follow-up.
// What is invented: each participant's latent understanding, their written-answer and reply
// quality, the faculty rating, the judges' noise, review times and feedback ratings.
//
// Reproduce:  node research/mock_pilot.mjs > mock_pilot.json   (seed below; same seed, same rows)

import { initBelief, update, overall, conceptP, nextConcept, shouldStop, verdict, mastery } from "../src/lib/planner.js";
import { SAMPLE_BANK } from "../src/lib/sample.js";

const SEED = 20270113;
const N = 30;
const FOLLOWUPS_MAX = 3;
const WRITTEN_WEIGHT = 0.6; // as in src/pages/Sit.jsx

// mulberry32: small seeded random number generator, so the data set is reproducible
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(SEED);
const normal = (mu = 0, sd = 1) => {
  const u = Math.max(1e-12, rand()), v = rand();
  return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

// Runs one question's viva with the real planner. reply(conceptId, mode) returns { evidence, consistent }.
function runViva(conceptIds, writtenEvidence, reply) {
  let b = initBelief(conceptIds);
  const traj = [{ step: "Prior", p: overall(b) }];
  conceptIds.forEach((c) => (b = update(b, c, writtenEvidence[c], WRITTEN_WEIGHT)));
  traj.push({ step: "Written", p: overall(b) });
  const tr = [];
  let stopReason = "budget";
  for (;;) {
    const stop = shouldStop(b, tr, FOLLOWUPS_MAX);
    if (stop.stop && tr.length >= 1) { stopReason = stop.reason; break; }
    const doConsistency = tr.length === 2 && FOLLOWUPS_MAX >= 3 && !tr.some((t) => t.mode === "consistency");
    const cid = doConsistency ? conceptIds[0] : nextConcept(b, tr.map((t) => t.conceptId)) || conceptIds[tr.length % conceptIds.length];
    const mode = doConsistency ? "consistency" : "probe";
    const j = reply(cid, mode);
    if (mode === "consistency") conceptIds.forEach((c) => (b = update(b, c, j.consistent ? j.evidence : 0.1, j.consistent ? 0.5 : 0.9)));
    else b = update(b, cid, j.evidence, 1);
    tr.push({ conceptId: cid, mode, evidence: j.evidence, consistent: j.consistent });
    traj.push({ step: `Follow-up ${tr.length}`, p: overall(b) });
  }
  const p = overall(b);
  return { belief: b, traj, tr, p, stopReason, verdict: verdict(p).key };
}

// ---------- 1. Planner simulation: defined profiles, no randomness ----------
const q1 = SAMPLE_BANK.questions[0]; // two concepts: pct, base
const profiles = [
  { name: "Strong: wrote well and explains well", written: 0.85, probe: { pct: 0.85, base: 0.85 }, consistent: true, cEv: 0.85 },
  { name: "AI-written answer: cannot explain it", written: 0.88, probe: { pct: 0.2, base: 0.2 }, consistent: false, cEv: 0.2 },
  { name: "Mixed: understands one concept only", written: 0.7, probe: { pct: 0.85, base: 0.25 }, consistent: true, cEv: 0.6 },
  { name: "Weak written answer, but explains well", written: 0.35, probe: { pct: 0.85, base: 0.85 }, consistent: true, cEv: 0.8 },
  { name: "Weak throughout", written: 0.3, probe: { pct: 0.25, base: 0.25 }, consistent: true, cEv: 0.3 },
];
const simulation = profiles.map((pr) => {
  const ev = Object.fromEntries(q1.conceptIds.map((c) => [c, pr.written]));
  const run = runViva(q1.conceptIds, ev, (cid, mode) => (mode === "consistency" ? { evidence: pr.cEv, consistent: pr.consistent } : { evidence: pr.probe[cid], consistent: true }));
  return {
    profile: pr.name, written_evidence: pr.written, reply_evidence_pct: pr.probe.pct, reply_evidence_base: pr.probe.base,
    consistent: pr.consistent ? "Yes" : "No",
    traj: run.traj.map((t) => ({ step: t.step, p: r3(t.p) })),
    asked: run.tr.map((t) => (t.mode === "consistency" ? "consistency check" : t.conceptId)).join(", "),
    followups: run.tr.length, stop_reason: run.stopReason, final_p: r3(run.p), verdict: run.verdict,
    p_pct: r3(conceptP(run.belief, "pct")), p_base: r3(conceptP(run.belief, "base")),
  };
});

// ---------- 2. Mock pilot: 30 simulated participants ----------
const conditions = Array.from({ length: N }, (_, i) => (i < N / 2 ? "AI-assisted" : "Own work"));
for (let i = conditions.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [conditions[i], conditions[j]] = [conditions[j], conditions[i]]; }

const VERDICT_CODE = { verified: 3, partly: 2, not: 1 };
// both raters' verdicts use the same bands on a 0 to 100 score, as the AI judges do: 70 and above verified, 45 to 69 partly, below 45 not
const band = (score) => (score >= 70 ? 3 : score >= 45 ? 2 : 1);
const rows = [];
for (let i = 0; i < N; i++) {
  const id = "M" + String(i + 1).padStart(2, "0");
  const cond = conditions[i];
  const q = SAMPLE_BANK.questions[i % 3];
  const variant = ["a", "b", "c"][Math.floor(rand() * 3)];
  // latent understanding (generator input, never observed in a real pilot)
  const u = clamp(normal(0.58, 0.2), 0.08, 0.95);
  const uc = Object.fromEntries(q.conceptIds.map((c) => [c, clamp(u + normal(0, 0.08), 0.03, 0.97)]));
  // written answer: AI-assisted answers look strong whatever the student understands
  const wev = Object.fromEntries(q.conceptIds.map((c) => [c, cond === "AI-assisted" ? clamp(normal(0.86, 0.05), 0.05, 0.95) : clamp(uc[c] + normal(0.03, 0.08), 0.05, 0.95)]));
  const writtenScore = Math.round(100 * clamp(0.25 + 0.75 * (q.conceptIds.reduce((a, c) => a + wev[c], 0) / q.conceptIds.length), 0, 1));
  // viva replies come from what the student actually understands
  const consistentProb = cond === "AI-assisted" ? clamp(u, 0.1, 0.95) : 0.92;
  const run = runViva(q.conceptIds, wev, (cid, mode) => {
    if (mode === "consistency") {
      const consistent = rand() < consistentProb;
      return { evidence: clamp(0.3 + 0.6 * u + normal(0, 0.06), 0.05, 0.9), consistent };
    }
    return { evidence: clamp(uc[cid] + normal(0, 0.1), 0.05, 0.92), consistent: true };
  });
  // two AI judges: mean mastery after the viva, each with its own noise
  const base = 100 * (q.conceptIds.reduce((a, c) => a + mastery(run.belief, c), 0) / q.conceptIds.length);
  const judgeA = Math.round(clamp(base + normal(0, 3), 0, 100));
  const judgeB = Math.round(clamp(base + normal(0, 5), 0, 100));
  const verified = Math.round((judgeA + judgeB) / 2);
  // integrity signals
  const pastes = cond === "AI-assisted" ? (rand() < 0.6 ? 1 + Math.floor(rand() * 2) : 0) : (rand() < 0.05 ? 1 : 0);
  const drift = run.tr.some((t) => t.consistent === false);
  const gapFlag = writtenScore - verified >= 20;
  const judgeFlag = Math.abs(judgeA - judgeB) >= 15;
  const flags = [pastes ? `${pastes} paste${pastes > 1 ? "s" : ""}` : null, drift ? "Drift at consistency check" : null, gapFlag ? "Written score not backed by viva" : null, judgeFlag ? "Judges differ by 15 or more" : null].filter(Boolean);
  const flagged = pastes > 0 || drift || gapFlag;
  // faculty viva (mock): the faculty member sees the student's real understanding, with rater noise
  const f = clamp(u + normal(0, 0.08), 0, 1);
  const facultyScore = Math.round(100 * f);
  const facultyVerdict = band(facultyScore);
  // faculty review time in the dashboard, minutes; flagged sessions take longer
  const review = Math.round(10 * Math.exp(normal(Math.log(2.8), 0.3)) * (flagged ? 1.35 : 1)) / 10;
  const likert = () => clamp(Math.round(normal(3.9, 0.8)), 1, 5);
  const ps = run.traj.map((t) => t.p);
  rows.push({
    participant_id: id, condition: cond, question_id: q.id, variant,
    written_score: writtenScore,
    p_prior: r3(ps[0]), p_written: r3(ps[1]), p_fu1: ps[2] != null ? r3(ps[2]) : null, p_fu2: ps[3] != null ? r3(ps[3]) : null, p_fu3: ps[4] != null ? r3(ps[4]) : null,
    followups: run.tr.length, stop_reason: run.stopReason, final_confidence: r3(run.p),
    planner_verdict: VERDICT_CODE[run.verdict], judge_a: judgeA, judge_b: judgeB, verified_score: verified, ai_verdict: band(verified),
    pastes, drift: drift ? "Yes" : "No", flags: flags.join("; ") || "None", flagged: flagged ? "Yes" : "No",
    faculty_score: facultyScore, faculty_verdict: facultyVerdict, review_minutes: review,
    f1: likert(), f2: likert(), f3: likert(), f4: likert(), f5: likert(),
    gen_understanding: r2(u),
  });
}

process.stdout.write(JSON.stringify({ seed: SEED, n: N, followupsMax: FOLLOWUPS_MAX, writtenWeight: WRITTEN_WEIGHT, simulation, rows }, null, 1));
