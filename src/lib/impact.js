// Impact, cost and quality: what an institution buys. All figures come from sessions on this device;
// assumptions (faculty cost, AI cost per call, manual viva time) are shown and editable on the page.
import { sessionMetrics } from "./metrics.js";
import { pearson, mean, median } from "./stats.js";

export const MANUAL_VIVA_MIN = 20; // poster: a viva costs faculty about 20 minutes per student

export function funnel(sessions) {
  const steps = [
    ["Joined", () => true],
    ["Wrote an answer", (s) => s.items.some((i) => i.written)],
    ["Finished the viva", (s) => s.status !== "in_progress"],
    ["Marked by two judges", (s) => s.items.length && s.items.every((i) => i.judges?.A && i.judges?.B)],
    ["Faculty decision", (s) => s.status === "reviewed"],
  ];
  const base = sessions.length;
  return steps.map(([label, f]) => { const n = sessions.filter(f).length; return { label, n, rate: base ? n / base : 0 }; });
}

// AI calls per item: one assessment, a question and a judgement per follow-up, two final judges.
export const callsFor = (s) => s.items.reduce((a, it) => a + 1 + 2 * (it.transcript?.length || 0) + 2, 0);

export function impact(sessions, { facultyPerHour = 1500, rupeesPerCall = 0.15, manualMin = MANUAL_VIVA_MIN } = {}) {
  const done = sessions.filter((s) => s.status !== "in_progress");
  const reviewed = done.filter((s) => s.status === "reviewed" && s.review?.ms != null);
  const reviewHours = reviewed.reduce((a, s) => a + s.review.ms, 0) / 3600000;
  const perHour = reviewHours ? reviewed.length / reviewHours : null; // North Star: verified students per faculty hour
  const manualPerHour = 60 / manualMin;
  const savedHours = reviewed.length * manualMin / 60 - reviewHours;
  const calls = done.reduce((a, s) => a + callsFor(s), 0);
  const aiCost = calls * rupeesPerCall;
  const perStudent = done.length ? (aiCost + (reviewHours * facultyPerHour)) / Math.max(1, done.length) : null;
  return {
    done: done.length, reviewed: reviewed.length, reviewHours, perHour, manualPerHour,
    lift: perHour ? perHour / manualPerHour : null, savedHours, savedRupees: savedHours * facultyPerHour,
    calls, aiCost, perStudent, manualPerStudent: (manualMin / 60) * facultyPerHour,
    medianReviewMin: reviewed.length ? median(reviewed.map((s) => s.review.ms)) / 60000 : null,
  };
}

// Scale-up: what a term looks like for an institution, using the measured review time when there is one.
export function roi({ students, facultyPerHour, manualMin, reviewMin, followups = 2.2, rupeesPerCall = 0.15 }) {
  const manualHours = (students * manualMin) / 60, eduHours = (students * reviewMin) / 60;
  const aiCost = students * (3 + 2 * followups) * rupeesPerCall;
  const saved = (manualHours - eduHours) * facultyPerHour - aiCost;
  return { manualHours, eduHours, hoursSaved: manualHours - eduHours, aiCost, saved, manualCost: manualHours * facultyPerHour, eduCost: eduHours * facultyPerHour + aiCost };
}

// Quality and fairness audit.
export function audit(sessions, exams) {
  const rows = sessions.filter((s) => s.status !== "in_progress").map((s) => ({ s, m: sessionMetrics(s) }));
  const pairs = rows.flatMap(({ s }) => s.items.filter((i) => i.judges?.A && i.judges?.B).map((i) => [i.judges.A.score, i.judges.B.score]));
  const gaps = pairs.map(([a, b]) => Math.abs(a - b));
  const judges = { n: pairs.length, r: pearson(pairs.map((p) => p[0]), pairs.map((p) => p[1])), meanGap: mean(gaps), within10: gaps.length ? gaps.filter((g) => g <= 10).length / gaps.length : null };

  const decided = rows.filter(({ s }) => s.review?.decision);
  const overrides = decided.filter(({ s }) => s.review.decision === "override");
  const offsets = overrides.map(({ s, m }) => (m.verified != null && s.review.finalScore != null ? s.review.finalScore - m.verified : null)).filter((x) => x != null);
  const faculty = { n: decided.length, approve: decided.length ? decided.filter(({ s }) => s.review.decision === "approve").length / decided.length : null, override: decided.length ? overrides.length / decided.length : null, viva: decided.length ? decided.filter(({ s }) => s.review.decision === "viva").length / decided.length : null, offset: mean(offsets) };

  const items = rows.flatMap(({ s }) => s.items.filter((i) => i.status === "done"));
  const viva = { n: items.length, followups: mean(items.map((i) => i.transcript?.length || 0)), early: items.length ? items.filter((i) => i.stopReason === "confident").length / items.length : null };

  // equal papers: within each question, do the variants give similar verified scores?
  const variants = [];
  exams.forEach((ex) => ex.questions.forEach((q) => {
    const by = q.variants.map((v) => {
      const sc = rows.flatMap(({ s }) => s.items.filter((i) => i.qid === q.id && i.variantId === v.id && i.judges?.A && i.judges?.B && s.examId === ex.id).map((i) => (i.judges.A.score + i.judges.B.score) / 2));
      return { id: v.id, n: sc.length, mean: mean(sc) };
    }).filter((v) => v.n);
    const ok = by.filter((v) => v.n >= 3);
    if (by.length > 1) {
      const spread = ok.length > 1 ? Math.max(...ok.map((v) => v.mean)) - Math.min(...ok.map((v) => v.mean)) : null;
      variants.push({ exam: ex.code, title: q.title, by, spread, uneven: spread != null && spread > 15 });
    }
  }));

  const accom = rows.filter(({ s }) => s.accommodation?.extraTime);
  const accommodation = { n: accom.length, verified: mean(accom.map((r) => r.m.verified).filter((x) => x != null)), others: mean(rows.filter(({ s }) => !s.accommodation?.extraTime).map((r) => r.m.verified).filter((x) => x != null)) };
  const flagged = rows.length ? rows.filter((r) => r.m.risky).length / rows.length : null;
  return { judges, faculty, viva, variants, accommodation, flagged, n: rows.length };
}

export const inr = (x) => "₹" + Math.round(x).toLocaleString("en-IN");
export function inrShort(x) {
  const a = Math.abs(x), sign = x < 0 ? "−" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} crore`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)} lakh`;
  return sign + inr(a);
}
