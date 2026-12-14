// Ready-made sample exam and a clearly labelled sample cohort for the review dashboard.
import { SAMPLE_BANK, SAMPLE_TOPIC, OFFLINE_FOLLOWUPS } from "./sample.js";
import { db } from "./store.js";
import { uid, code } from "./util.js";
import { initBelief, update, overall, nextConcept, shouldStop, mastery } from "./planner.js";
import { rng, normal } from "./stats.js";

export function newExam({ subject, topic, level, bank, settings, setupMs, sample = false, title }) {
  return {
    id: uid("ex_"), code: code(), sample,
    title: title || subject,
    subject, topic, level, createdAt: Date.now(), setupMs: setupMs ?? null,
    concepts: bank.concepts, questions: bank.questions,
    settings: { perStudent: 1, followupsMax: 3, seconds: 90, invigilator: true, ...(settings || {}) },
    status: "live",
  };
}

export function addSampleExam() {
  const existing = db.exams().find((e) => e.sample);
  if (existing) return existing;
  const ex = newExam({ ...SAMPLE_TOPIC, bank: structuredClone(SAMPLE_BANK), sample: true, title: "Business Statistics (sample exam)" });
  db.saveExam(ex);
  return ex;
}

// Sample texts so the dashboard reads like real use. Labelled "Sample" everywhere they appear.
const WRITTEN = {
  q1: "The rise is 25% because the change is divided by the starting value. The fall back is only 20% because the same change is now divided by the larger new value. Equal changes in rupees give unequal percentages because the base is different each time.",
  q2: "No. One extreme value pulls the mean far above what nine of the ten cases look like. The median is a fairer picture of the typical case. The mean only makes sense for a total, such as total payroll or total cost.",
  q3: "Correlation does not show causation. A hidden factor can drive both numbers, so acting on one of them may change nothing. A fair test would compare similar groups before and after the change, holding the hidden factor constant.",
};
const REPLY = {
  pct: ["I divided the change by the original figure, the one before the change, because a percentage change is always relative to where you started.", "It is the change over the total, so you divide by the bigger number I think."],
  base: ["After the rise the starting point is larger, so the same rupee change is a smaller share of it. That is why the fall is a smaller percentage.", "Because percentages work differently when things go down."],
  skew: ["Without the extreme value the mean falls close to the median, which shows that one value was distorting it.", "The mean would change a bit but averages are averages."],
  measure: ["The mean is right for a total, because every rupee or minute counts there. For the typical case I would quote the median.", "The mean is more accurate because it uses every number."],
  causal: ["A strong correlation only shows the two move together. Something else can push both up at the same time.", "The correlation is very high so it is probably causal."],
  confound: ["A hidden factor such as wealth or how sick people already are would drive both numbers, so they rise together without one causing the other.", "Maybe the weather, I am not sure."],
};

const PEOPLE = [
  ["Priya N.", 0.88, 0.9, []], ["Ravi K.", 0.74, 0.86, []], ["Ananya B.", 0.85, 0.82, []], ["Meenal R.", 0.7, 0.74, ["looking_away"]],
  ["Fatima S.", 0.8, 0.64, []], ["Karan M.", 0.9, 0.46, ["tab_switch", "paste"]], ["Arjun P.", 0.62, 0.58, []], ["Dev S.", 0.95, 0.22, ["phone", "paste", "paste", "tab_switch"]],
];

export function addSampleCohort() {
  const ex = addSampleExam();
  if (db.sessions().some((s) => s.sample && s.examId === ex.id)) return;
  const t0 = Date.now() - 1000 * 60 * 90;
  PEOPLE.forEach(([name, w, v, evs], k) => {
    const q = ex.questions[k % ex.questions.length];
    const variant = q.variants[k % q.variants.length];
    let belief = initBelief(q.conceptIds);
    q.conceptIds.forEach((c) => (belief = update(belief, c, w * 0.9, 0.6)));
    const traj = [{ label: "Prior", p: overall(initBelief(q.conceptIds)) }, { label: "Written", p: overall(belief) }];
    const transcript = [];
    const nF = v > 0.8 || v < 0.3 ? 2 : 3;
    for (let i = 0; i < nF; i++) {
      const c = q.conceptIds[i % q.conceptIds.length];
      const e = Math.max(0.05, Math.min(0.95, v + (i % 2 ? -0.05 : 0.05)));
      belief = update(belief, c, e, 1);
      const p = overall(belief);
      traj.push({ label: `Follow-up ${i + 1}`, p });
      const good = e >= 0.5;
      transcript.push({ conceptId: c, mode: "probe", question: (OFFLINE_FOLLOWUPS[c] || ["Explain this idea in your own words."])[i % 2] || OFFLINE_FOLLOWUPS[c][0], reply: (REPLY[c] || ["", ""])[good ? 0 : 1], ms: 40000 + i * 9000, timedOut: false, judge: { evidence: e, weight: 1, consistent: true, note: e > 0.6 ? "Explained the idea in their own words." : "Could not explain the step behind the written answer.", quote: "" }, pAfter: p });
    }
    const written = Math.round(100 * w);
    const A = Math.round(100 * v), B = Math.round(100 * v + (k % 3 === 0 ? 6 : -3) + (name.startsWith("Karan") ? 14 : 0));
    const events = evs.map((type, i) => ({ t: t0 + k * 600000 + 120000 + i * 45000, type, detail: "" }));
    db.saveSession({
      id: uid("ss_"), sample: true, examId: ex.id, candidate: name, startedAt: t0 + k * 600000, finishedAt: t0 + k * 600000 + 420000,
      status: k < 3 ? "reviewed" : "awaiting_review",
      items: [{
        qid: q.id, variantId: variant.id, variantText: variant.text, written: WRITTEN[q.id] || "",
        typing: { keys: evs.includes("paste") ? 40 : 290, pastes: evs.filter((x) => x === "paste").length, pasteChars: evs.includes("paste") ? 260 : 0, firstKeyMs: evs.includes("paste") ? 2100 : 9000, ms: evs.includes("paste") ? 60000 : 240000 },
        assess: { writtenScore: written, summary: "Sample assessment.", perConcept: [] },
        belief, traj, transcript,
        judges: { A: { judge: "A", score: A, dims: dimsFor(A), verdict: vd(A), rationale: v >= 0.7 ? "Sample: explained each step in their own words and held the position under follow-up." : "Sample: the written answer was strong but the follow-ups showed the reasoning was not their own.", quotes: [], model: "sample" }, B: { judge: "B", score: Math.max(0, Math.min(100, B)), dims: dimsFor(B), verdict: vd(B), rationale: "Sample: independent mark from the transcript.", quotes: [], model: "sample" } },
        stopReason: nF === 2 ? "confident" : "budget", status: "done",
      }],
      invig: { events },
      review: k < 3 ? { decision: "approve", finalScore: Math.round((A + B) / 2), note: "", ms: 70000 + k * 20000, at: t0 + 7200000 } : null,
    });
  });
}
const vd = (s) => (s >= 70 ? "verified" : s >= 45 ? "partly" : "not_verified");
const dimsFor = (s) => ({ understanding: s, reasoning: Math.max(0, s - 4), application: Math.max(0, s - 6), consistency: Math.min(100, s + 5), communication: Math.min(100, s + 2) });

// Labelled sample pilot: 30 made-up participants who sit the written test, the AI viva and a faculty viva,
// half told to use AI on the written answer. The AI side runs the real viva planner; the participants'
// understanding, reply quality, faculty marks, review times and ratings are simulated with a fixed seed.
// Shown as "Sample" everywhere. Nothing here comes from real people.
export function addSamplePilot(n = 30) {
  const ex = addSampleExam();
  if (db.sessions().some((s) => s.sample && s.pilot)) return 0;
  const rand = rng(20270113), N = (mu, sd) => normal(rand, mu, sd), cl = (x, a = 0.03, b = 0.97) => Math.max(a, Math.min(b, x));
  const t0 = Date.now() - 1000 * 60 * 60 * 26;
  for (let k = 0; k < n; k++) {
    const assisted = k % 2 === 1;
    const u = cl(N(0.6, 0.2), 0.08, 0.95); // the participant's own understanding
    const q = ex.questions[k % ex.questions.length], variant = q.variants[Math.floor(k / ex.questions.length) % q.variants.length];
    const wq = assisted ? cl(N(0.88, 0.05)) : cl(u + N(0.05, 0.1));
    let belief = initBelief(q.conceptIds);
    const traj = [{ label: "Prior", p: overall(belief) }];
    q.conceptIds.forEach((c) => (belief = update(belief, c, wq, 0.6)));
    traj.push({ label: "Written", p: overall(belief) });
    const transcript = [], asked = [];
    let stopReason = "budget";
    for (;;) {
      const st = shouldStop(belief, asked, 3);
      if (st.stop && asked.length >= 1) { stopReason = st.reason; break; }
      const cons = asked.length === 2;
      const c = cons ? q.conceptIds[0] : nextConcept(belief, asked) || q.conceptIds[asked.length % q.conceptIds.length];
      const e = cl(u + N(0, 0.12) - (assisted ? 0.05 : 0));
      const consistent = !cons || !assisted || rand() > 0.55;
      if (cons) q.conceptIds.forEach((cid) => (belief = update(belief, cid, consistent ? e : 0.1, consistent ? 0.5 : 0.9)));
      else belief = update(belief, c, e, 1);
      asked.push(c);
      const p = overall(belief);
      traj.push({ label: `Follow-up ${asked.length}`, p });
      transcript.push({ conceptId: c, mode: cons ? "consistency" : "probe", level: "apply", question: cons ? "Restate your main conclusion in one sentence, in different words." : OFFLINE_FOLLOWUPS[c][asked.length % 2], reply: (REPLY[c] || ["Sample reply.", "Sample reply."])[e >= 0.5 ? 0 : 1], ms: Math.round(30000 + rand() * 50000), timedOut: false, judge: { evidence: +e.toFixed(2), weight: 1, consistent, note: e >= 0.5 ? "Sample: explained the step." : "Sample: could not explain the step.", quote: "" }, pAfter: p });
    }
    const replyMean = transcript.reduce((a, t) => a + t.judge.evidence, 0) / transcript.length;
    const meanMastery = q.conceptIds.reduce((acc, c) => acc + mastery(belief, c), 0) / q.conceptIds.length;
    const A = Math.round(Math.max(0, Math.min(100, 100 * (0.7 * replyMean + 0.3 * meanMastery) + N(0, 4))));
    const B = Math.round(Math.max(0, Math.min(100, A + N(0, 6))));
    // most AI users paste, some retype the answer by hand; a few honest students paste their own notes
    const pastes = assisted ? (rand() < 0.55 ? 1 + Math.floor(rand() * 3) : 0) : rand() < 0.12 ? 1 : 0;
    const start = t0 + k * 1000 * 60 * 35;
    const events = [];
    for (let i = 0; i < pastes; i++) events.push({ t: start + 90000 + i * 30000, type: "paste", detail: "Sample" });
    if (assisted && rand() < 0.35) events.push({ t: start + 150000, type: "tab_switch", detail: "Sample" });
    if (assisted && rand() < 0.2) events.push({ t: start + 200000, type: "phone", detail: "Sample" });
    if (!assisted && rand() < 0.15) events.push({ t: start + 200000, type: "looking_away", detail: "Sample" });
    const fv = Math.round(Math.max(0, Math.min(100, 100 * u + N(0, 8))));
    const decision = Math.abs((A + B) / 2 - fv) > 12 ? "override" : "approve";
    const reviewMs = Math.round(Math.exp(N(Math.log(170000), 0.4)));
    const rate = (mu) => Math.max(1, Math.min(5, Math.round(N(mu, 0.8))));
    db.saveSession({
      id: uid("ss_"), sample: true, examId: ex.id, candidate: `Pilot P${String(k + 1).padStart(2, "0")}`, startedAt: start, finishedAt: start + 600000, status: "reviewed",
      items: [{
        qid: q.id, variantId: variant.id, variantText: variant.text, written: WRITTEN[q.id] || "",
        typing: { keys: pastes ? 30 + Math.round(rand() * 80) : 200 + Math.round(rand() * 200), pastes, pasteChars: pastes ? 120 + Math.round(rand() * 300) : 0, firstKeyMs: Math.round((assisted ? 2500 : 4000) + rand() * 9000), ms: Math.round((pastes ? 70000 : 180000) + rand() * 120000) },
        assess: { writtenScore: Math.round(100 * wq), summary: "Sample assessment.", perConcept: [] },
        belief, traj, transcript,
        judges: { A: { judge: "A", score: A, dims: dimsFor(A), verdict: vd(A), rationale: "Sample: simulated pilot mark.", quotes: [], model: "sample" }, B: { judge: "B", score: B, dims: dimsFor(B), verdict: vd(B), rationale: "Sample: simulated pilot mark.", quotes: [], model: "sample" } },
        stopReason, status: "done",
      }],
      invig: { events },
      review: { decision, finalScore: decision === "approve" ? Math.round((A + B) / 2) : fv, note: "", ms: reviewMs, at: start + 3600000, rating: { fair: rate(4), useful: rate(4.2) } },
      survey: { fair: rate(assisted ? 3.6 : 4), useful: rate(3.9), f3: rate(4.1), f4: rate(3.5), f5: rate(3.6) },
      pilot: { condition: assisted ? "assisted" : "honest", facultyViva: fv, sample: true },
    });
  }
  return n;
}
