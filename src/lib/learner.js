// Layer 6: the learner model. One student's evidence across every session on this device, joined
// into a mastery map per concept. Each viva leaves a Beta belief per concept; the evidence in it
// (what was added on top of the starting belief) is pooled across sessions, with older sessions
// counting for less (DECAY per session back), so the map follows how the student is now.
import { PRIOR, pAbove, THRESH, STOP, levelFor, LEVELS } from "./planner.js";
import { sessionMetrics } from "./metrics.js";
import { summarise } from "./invigilator.js";
import { eapTheta, itemKey, itemMark } from "./irt.js";

export const DECAY = 0.8;
export const learnerKey = (name) => String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
const slug = (k) => encodeURIComponent(k);
export const learnerHref = (name) => "#/learner/" + slug(learnerKey(name));

export function learnerList(d) {
  const by = new Map();
  d.sessions.filter((s) => s.status !== "in_progress").forEach((s) => {
    const k = learnerKey(s.candidate);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(s);
  });
  return [...by.entries()].map(([key, ss]) => learnerModel(key, d, ss)).sort((a, b) => b.last - a.last);
}

export function learnerModel(key, d, sessions) {
  const ss = (sessions || d.sessions.filter((s) => s.status !== "in_progress" && learnerKey(s.candidate) === key)).sort((a, b) => b.startedAt - a.startedAt);
  const concepts = new Map(); // concept name (lower case) -> pooled evidence and history
  const obs = [];
  let calItems = {};
  ss.forEach((s, age) => {
    const ex = d.exams.find((e) => e.id === s.examId);
    const w = DECAY ** age;
    calItems = { ...(ex?.calibration?.items || {}), ...calItems };
    s.items.forEach((it) => {
      const x = itemMark(s, it);
      if (x != null) obs.push({ item: itemKey(it.qid, it.variantId), x });
      Object.entries(it.belief || {}).forEach(([cid, bel]) => {
        const c = ex?.concepts.find((cc) => cc.id === cid);
        const name = c?.name || cid, ck = name.toLowerCase();
        const start = it.prior?.[cid] || PRIOR;
        const ea = Math.max(0, bel.a - start.a), eb = Math.max(0, bel.b - start.b);
        if (!concepts.has(ck)) concepts.set(ck, { name, description: c?.description || "", a: PRIOR.a, b: PRIOR.b, history: [], sessions: 0 });
        const r = concepts.get(ck);
        r.a += w * ea; r.b += w * eb; r.sessions++;
        r.history.unshift({ t: s.startedAt, m: bel.a / (bel.a + bel.b), exam: ex?.code || "", sample: !!s.sample });
      });
    });
  });
  const map = [...concepts.values()].map((r) => {
    const p = pAbove(r.a, r.b, THRESH), m = r.a / (r.a + r.b);
    const h = r.history, trend = h.length > 1 ? h[h.length - 1].m - h[0].m : null;
    const state = p >= STOP ? "secure" : p <= 1 - STOP ? "gap" : p >= 0.5 ? "developing" : "shaky";
    const level = levelFor({ x: { a: r.a, b: r.b } }, "x");
    return { ...r, p, m, trend, state, level, evidence: +(r.a + r.b - PRIOR.a - PRIOR.b).toFixed(2) };
  }).sort((x, y) => x.p - y.p);
  const metrics = ss.map((s) => sessionMetrics(s));
  const ability = obs.length ? eapTheta(obs, calItems) : null;
  const events = ss.flatMap((s) => (s.invig?.events || []).filter((e) => e.type !== "paste"));
  return {
    key, name: ss[0]?.candidate || key, sessions: ss, metrics, map, ability,
    last: ss[0]?.startedAt || 0, sample: ss.length > 0 && ss.every((s) => s.sample),
    written: avgOf(metrics.map((m) => m.written)), verified: avgOf(metrics.map((m) => m.verified)),
    integrity: summarise(events), flagged: metrics.filter((m) => m.risky).length,
    plan: studyPlan(map),
  };
}
const avgOf = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

// What to do next, weakest first: each line says why, and at what level the next viva should start.
export function studyPlan(map) {
  return map.filter((c) => c.state !== "secure").slice(0, 3).map((c) => ({
    concept: c.name,
    why: c.state === "gap" ? "The viva evidence says this is not understood yet." : c.state === "shaky" ? "More evidence against than for so far." : "Mostly there, not yet certain.",
    action: c.state === "gap" || c.state === "shaky" ? `Re-teach: ${c.description || c.name}. Then ask them to explain it in their own words.` : `Practise with new numbers or a new situation, at ${LEVELS[c.level].label.toLowerCase()} level.`,
    start: LEVELS[c.level].label,
  }));
}
export const STATE_LABEL = { secure: ["g", "Secure"], developing: ["a", "Developing"], shaky: ["a", "Shaky"], gap: ["r", "Gap"] };
