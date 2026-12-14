// The planned pilot (written test, then AI viva, then faculty viva) and the poster's five hypotheses,
// computed live from whatever pilot data is on this device.
import { sessionMetrics } from "./metrics.js";
import { weightedKappa, pearson, bootstrap, mean, median } from "./stats.js";

export const BANDS = ["Not verified", "Partly", "Verified"];
export const band = (score) => (score >= 70 ? 2 : score >= 45 ? 1 : 0); // the same cut points the judges use
export const CONDITIONS = { honest: "Own work", assisted: "Deliberately AI-assisted" };
export const MIN_N = { h1: 10, h2: 10, h3: 5, h4: 5, h5: 5 };

export function pilotRows(sessions, { includeSample = true } = {}) {
  return sessions
    .filter((s) => s.pilot && s.status !== "in_progress" && (includeSample || !s.sample))
    .map((s) => ({ s, m: sessionMetrics(s), fv: s.pilot.facultyViva, cond: s.pilot.condition }));
}

const status = (ok, n, min) => (n < min ? "pending" : ok ? "supported" : "not_supported");

export function hypotheses(rows) {
  const scored = rows.filter((r) => r.fv != null && r.m.verified != null);

  // H1: AI and faculty viva judgements agree, quadratic weighted kappa >= 0.60
  const k1 = weightedKappa(scored.map((r) => band(r.m.verified)), scored.map((r) => band(r.fv)));
  const k1ci = scored.length >= MIN_N.h1 ? bootstrap(scored, (x) => weightedKappa(x.map((r) => band(r.m.verified)), x.map((r) => band(r.fv))).kappa) : null;
  const H1 = { id: "H1", claim: "AI and faculty viva judgements agree: weighted κ ≥ 0.60", n: scored.length, value: k1.kappa, ci: k1ci, matrix: k1.matrix, agree: k1.agree, status: status(k1.kappa >= 0.6, scored.length, MIN_N.h1) };

  // H2: verified scores track the faculty viva better than written scores
  const both = scored.filter((r) => r.m.written != null);
  const rv = pearson(both.map((r) => r.m.verified), both.map((r) => r.fv));
  const rw = pearson(both.map((r) => r.m.written), both.map((r) => r.fv));
  const diff = (x) => { const a = pearson(x.map((r) => r.m.verified), x.map((r) => r.fv)), b = pearson(x.map((r) => r.m.written), x.map((r) => r.fv)); return a != null && b != null ? a - b : null; };
  const dci = both.length >= MIN_N.h2 ? bootstrap(both, diff) : null;
  const H2 = { id: "H2", claim: "Verified scores track the faculty viva better than written scores", n: both.length, rv, rw, value: rv != null && rw != null ? rv - rw : null, ci: dci, status: status(rv != null && rw != null && rv > rw && (!dci || dci[0] > 0), both.length, MIN_N.h2), weak: rv > rw && dci && dci[0] <= 0 };

  // H3: at least 70% of deliberately AI-assisted answers are flagged
  const assisted = rows.filter((r) => r.cond === "assisted"), honest = rows.filter((r) => r.cond === "honest");
  const flagged = (r) => r.m.risky; // a red flag on the review screen; a low mark alone is not a flag
  const hit = assisted.length ? assisted.filter(flagged).length / assisted.length : null;
  const fa = honest.length ? honest.filter(flagged).length / honest.length : null;
  const H3 = { id: "H3", claim: "At least 70% of deliberately AI-assisted answers are flagged", n: assisted.length, value: hit, falseAlarm: fa, nHonest: honest.length, status: status(hit >= 0.7, assisted.length, MIN_N.h3) };

  // H4: students and faculty rate it fair and useful, mean >= 3.5 of 5
  const stu = rows.map((r) => r.s.survey).filter((x) => x?.fair != null);
  const fac = rows.map((r) => r.s.review?.rating).filter((x) => x?.fair != null);
  const parts = { studentFair: mean(stu.map((x) => x.fair)), studentUseful: mean(stu.map((x) => x.useful)), facultyFair: mean(fac.map((x) => x.fair)), facultyUseful: mean(fac.map((x) => x.useful)) };
  const statements = ["fair", "useful", "f3", "f4", "f5"].map((k) => { const v = rows.map((r) => r.s.survey?.[k]).filter((x) => x != null); const mu = mean(v); return { key: k, n: v.length, mean: mu, sd: v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - mu) ** 2, 0) / (v.length - 1)) : null }; });
  const vals = Object.values(parts).filter((x) => x != null);
  const H4 = { id: "H4", claim: "Students and faculty rate it fair and useful: mean ≥ 3.5 of 5", n: Math.min(stu.length, fac.length), nStudents: stu.length, nFaculty: fac.length, parts, statements, value: vals.length ? Math.min(...vals) : null, status: status(vals.length === 4 && Math.min(...vals) >= 3.5, Math.min(stu.length, fac.length), MIN_N.h4) };

  // H5: faculty review time falls under 5 minutes per student
  const ms = rows.map((r) => r.s.review?.ms).filter((x) => x != null);
  const med = median(ms);
  const H5 = { id: "H5", claim: "Faculty review time falls under 5 minutes per student", n: ms.length, value: med, under: ms.length ? ms.filter((x) => x < 300000).length / ms.length : null, status: status(med != null && med < 300000, ms.length, MIN_N.h5) };

  return [H1, H2, H3, H4, H5];
}

// One row per participant, with the columns of the project document's data dictionary (Appendix B).
export const DICTIONARY = ["participant_id", "condition", "question_id", "variant", "written_score", "p_prior", "p_written", "p_fu1", "p_fu2", "p_fu3", "followups", "stop_reason", "final_confidence", "planner_verdict", "judge_a", "judge_b", "verified_score", "ai_verdict", "pastes", "drift", "flags", "flagged", "faculty_score", "faculty_verdict", "review_minutes", "f1", "f2", "f3", "f4", "f5", "sample"];
const v3 = (score) => (score == null ? "" : band(score) + 1); // 3 verified, 2 partly, 1 not
export function pilotCsv(rows) {
  const lines = rows.map(({ s, m, fv, cond }) => {
    const it = s.items[0] || {}, traj = it.traj || [], p = (i) => (traj[i] ? traj[i].p.toFixed(3) : "");
    const fc = traj.length ? traj[traj.length - 1].p : null;
    const drift = (it.transcript || []).some((t) => t.mode === "consistency" && t.judge?.consistent === false);
    return [s.candidate, cond === "assisted" ? "AI-assisted" : cond === "honest" ? "Own work" : "", it.qid, it.variantId, r(m.written), p(0), p(1), p(2), p(3), p(4), (it.transcript || []).length, it.stopReason || "", fc != null ? fc.toFixed(3) : "", fc == null ? "" : fc >= 0.85 ? 3 : fc <= 0.15 ? 1 : 2, it.judges?.A?.score ?? "", it.judges?.B?.score ?? "", r(m.verified), v3(m.verified), m.pastes, drift ? "Yes" : "No", m.flags.map((f) => f.text).join("; "), m.risky ? "Yes" : "No", fv ?? "", v3(fv), s.review?.ms ? (s.review.ms / 60000).toFixed(1) : "", s.survey?.fair ?? "", s.survey?.useful ?? "", s.survey?.f3 ?? "", s.survey?.f4 ?? "", s.survey?.f5 ?? "", s.sample ? "yes" : ""];
  });
  return [DICTIONARY, ...lines].map((x) => x.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}
const r = (x) => (x == null ? "" : Math.round(x));
