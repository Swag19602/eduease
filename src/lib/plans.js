// The business model from the project document (Section 10): priced against faculty time, not seats.
// Prices are illustrative for the research project, not a quote. AI interview assessments in India
// sell at about ₹500 to ₹2,000 each (document reference 11); every plan here sits below that.
import { callsFor } from "./impact.js";

export const PLANS = {
  school: { segment: "Schools and scholarship boards", use: "Merit and scholarship tests that coaching cannot game", model: "Per exam", price: 25, unit: "per student per exam", bill: (u) => u.sessions * 25 },
  coaching: { segment: "Coaching centres", use: "Weekly tests with a concept-level map of what each student understands", model: "Per student, per month", price: 149, unit: "per active student per month", bill: (u) => u.learners * 149 },
  university: { segment: "Universities and B-schools", use: "Coursework, internals and capstones without the take-home problem", model: "Annual institutional licence", price: 300000, unit: "a year, up to 2,000 students", seats: 2000, bill: () => 300000 / 12 },
  employer: { segment: "Placement cells and employers", use: "Verified, shareable scores with transcripts", model: "Per assessment", price: 499, unit: "per verified assessment", bill: (u) => u.sessions * 499 },
};

export const ROLES = {
  Admin: ["Workspace, plan and members", "Privacy and data", "Everything faculty can do"],
  Faculty: ["Create and publish exams", "Review and decide marks", "Apply calibration", "Issue credentials"],
  Reviewer: ["Review evidence", "Record pilot fields", "Suggest a mark (faculty confirm)"],
  Observer: ["Read dashboards and impact", "No access to answers or names"],
};

// This month's usage and unit economics for the chosen plan.
export function usage(sessions, segment, rupeesPerCall = 0.15) {
  const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
  const month = sessions.filter((s) => s.startedAt >= +start && !s.sample);
  const u = { sessions: month.length, learners: new Set(month.map((s) => s.candidate.trim().toLowerCase())).size, credentials: month.filter((s) => s.credentialAt).length };
  const plan = PLANS[segment] || PLANS.university;
  const revenue = plan.bill(u);
  const aiCost = month.reduce((a, s) => a + callsFor(s), 0) * rupeesPerCall;
  return { ...u, plan, revenue, aiCost, margin: revenue ? (revenue - aiCost) / revenue : null };
}
