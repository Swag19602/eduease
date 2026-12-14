import { useEffect, useMemo, useState } from "react";
import { useDB } from "../lib/store.js";
import { addSampleExam, addSampleCohort, addSamplePilot } from "../lib/seed.js";
import { pilotRows, hypotheses } from "../lib/research.js";
import { riskModel } from "../lib/ml.js";
import { impact } from "../lib/impact.js";
import { go } from "../lib/util.js";
import { typingInField as tif } from "../components/ui.jsx";

// Presenter mode for the REL Poster Symposium: the project's story in nine screens, each with a
// button that opens the live product at the right place. Arrow keys move between screens.
export default function Present({ n }) {
  const d = useDB();
  const [i, setI] = useState(Math.max(0, Math.min(8, (Number(n) || 1) - 1)));
  const H = useMemo(() => hypotheses(pilotRows(d.sessions)), [d.sessions]);
  const risk = useMemo(() => riskModel(d.sessions), [d.sessions]);
  const imp = useMemo(() => impact(d.sessions), [d.sessions]);
  const sample = d.sessions.some((s) => s.sample);
  const demo = (path) => { addSampleCohort(); addSamplePilot(); go(path); };
  const student = () => go("join/" + addSampleExam().code);
  const supported = H.filter((h) => h.status === "supported").length;

  const slides = [
    { k: "The problem", t: "From paper leaks to AI answers", body: <Stats items={[["20 lakh+", "NEET-UG re-test takers, 2026"], ["90%+", "Indian employees use generative AI"], ["133 yrs", "of unproctored exams ended at Princeton"], ["100 hrs", "of faculty time to viva 300 students"]]} />, note: "Computer-based tests stop leaks, not AI help. A viva still verifies understanding, but costs faculty about 20 minutes per student." },
    { k: "Research question", t: "Can AI-led adaptive follow-ups separate understanding from AI-written answers, at a cost institutions can bear?", body: <List items={["H1 AI and faculty viva judgements agree: weighted κ ≥ 0.60", "H2 Verified scores track the faculty viva better than written scores", "H3 At least 70% of deliberately AI-assisted answers are flagged", "H4 Students and faculty rate it fair and useful: mean ≥ 3.5 of 5", "H5 Faculty review time under 5 minutes per student"]} />, note: "Design science research (Peffers et al., 2007): identify, define, design and build, demonstrate, evaluate, communicate." },
    { k: "The system", t: "Two checks in one platform", body: <List items={["Author: a unique paper per student, drafted by AI, approved by faculty", "Deliver: an on-device AI invigilator, no video leaves the device", "Viva: 1 to 3 adaptive AI follow-ups per answer, stop at 85%", "Evaluate: two independent AI judges; faculty decide", "Insight: verified score, mastery map, credential", "Every cohort recalibrates difficulty, follow-ups and marking"]} />, cta: ["Try it as a student", student], note: "An AI invigilator verifies who is answering; the adaptive viva verifies what they understand." },
    { k: "Six-layer AI engine", t: "All six layers now run in the prototype", body: <List items={["L1 Item engine: concepts, questions, variants, rubrics", "L2 Adaptive testing: 2PL IRT picks each later question", "L3 Viva planner: Bayesian beliefs, expected information gain", "L4 Scoring: two AI judges, calibrated to faculty marks", "L5 AI invigilator: face, extra person, phone, eyes, pastes", "L6 Learner model: mastery map across sessions"]} />, cta: ["Open the planner simulator", () => go("lab/planner")] },
    { k: "Live: the viva", t: "Watch confidence move with each follow-up", body: <p className="present-p">A student writes an answer, then explains it. The planner asks about the concept it is least sure of, at the right difficulty, and stops once every concept is decided.</p>, cta: ["Sit the sample exam", student] },
    { k: "Live: faculty review", t: "Evidence in one screen, a decision in minutes", body: <List items={["Written vs verified score, confidence trajectory", "Transcript with the reason each question was asked", "Integrity timeline and text forensics", "AI-assistance risk from a trained model, with its reasons", "Approve, set a mark or call for an in-person viva"]} />, cta: ["Open the review queue", () => demo("review")] },
    { k: "Machine learning", t: risk.ready ? `Risk model: cross-validated AUC ${risk.cv.auc.toFixed(2)}` : "A risk model trained on labelled pilot sessions", body: <List items={["Logistic regression on eight behavioural features, no images or names", "Stratified 5-fold cross-validation, ROC curve and model card", "IRT item calibration and cohort recalibration", "TF-IDF skill matching for employers"]} />, cta: ["Open the AI lab", () => demo("lab")], sample: risk.anySample },
    { k: "Evaluation", t: `Pilot plan: ${supported} of 5 hypotheses supported${sample ? " on sample data" : ""}`, body: <List items={H.map((h) => `${h.id} ${h.status === "supported" ? "Supported" : h.status === "pending" ? "Not enough data yet" : "Not supported"}`)} />, cta: ["Open the pilot study", () => demo("research")], note: "No primary data yet. The sample pilot is simulated and labelled; the real pilot (30 adult volunteers) will fill the same page.", sample },
    { k: "Impact and business model", t: imp.perHour ? `${imp.perHour.toFixed(1)} verified students per faculty hour, against 3 by hand` : "Priced against faculty time, not seats", body: <List items={["Schools and boards: per exam", "Coaching centres: per student per month", "Universities and B-schools: annual licence", "Placement cells and employers: per verified assessment"]} />, cta: ["Open impact and ROI", () => demo("impact")], note: "Consent, no video stored, DPDP Act 2023 controls, and a human decides every mark.", sample },
  ];
  const s = slides[i];
  useEffect(() => {
    const f = (e) => { if (tif(e)) return; if (["ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); setI((x) => Math.min(slides.length - 1, x + 1)); } if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [slides.length]);
  useEffect(() => { history.replaceState(null, "", "#/present/" + (i + 1)); }, [i]);

  return (
    <div style={{ background: "#1E2761", color: "#fff", minHeight: "calc(100vh - 64px)" }} id="present">
      <div className="wrap" style={{ padding: "clamp(28px,5vw,64px) max(4vw,16px)", maxWidth: 1100 }}>
        <div className="spread">
          <p className="mono" style={{ color: "#E8A33D", fontWeight: 600 }}>{i + 1} / {slides.length} · {s.k}</p>
          {s.sample && <span className="sample-tag">Sample data</span>}
        </div>
        <h1 style={{ marginTop: 14, fontSize: "clamp(28px,4.4vw,52px)", lineHeight: 1.1 }} id="slidetitle">{s.t}</h1>
        <div style={{ marginTop: 26 }}>{s.body}</div>
        {s.note && <p style={{ marginTop: 22, color: "#CADCFC", fontSize: 16, maxWidth: 760 }}>{s.note}</p>}
        <div className="row" style={{ marginTop: 30, gap: 10 }}>
          <button className="btn lg" style={{ background: "rgba(255,255,255,.1)", color: "#fff", border: "1px solid rgba(255,255,255,.28)" }} disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
          {i < slides.length - 1 && <button className="btn amber lg" onClick={() => setI(i + 1)} id="nextslide">Next</button>}
          {s.cta && <button className="btn lg" style={{ background: "#fff", color: "#1E2761" }} onClick={s.cta[1]}>{s.cta[0]} ↗</button>}
        </div>
        <div className="row" style={{ marginTop: 26, gap: 6 }} aria-label="Slides">
          {slides.map((x, j) => <button key={j} onClick={() => setI(j)} aria-label={`Slide ${j + 1}: ${x.k}`} aria-current={i === j} style={{ width: i === j ? 28 : 10, height: 10, borderRadius: 99, border: 0, background: i === j ? "#E8A33D" : "rgba(255,255,255,.3)", cursor: "pointer", transition: "width .2s" }} />)}
        </div>
        <p className="tiny" style={{ marginTop: 18, color: "#8FA3D6" }}>Arrow keys move between screens. Team EduEase, NMIMS CDOE · REL Poster Symposium, 13 January 2027.</p>
      </div>
      <style>{`.present-p{font-size:clamp(17px,1.8vw,22px);color:#E6ECFA;max-width:820px;line-height:1.5}.present-list{list-style:none;padding:0;display:grid;gap:12px;max-width:880px}.present-list li{font-size:clamp(16px,1.7vw,21px);color:#E6ECFA;padding-left:26px;position:relative;line-height:1.4}.present-list li:before{content:"";position:absolute;left:0;top:.5em;width:10px;height:10px;border-radius:3px;background:#E8A33D}`}</style>
    </div>
  );
}

function Stats({ items }) {
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 16 }}>{items.map(([v, l]) => <div key={l} style={{ background: "rgba(255,255,255,.07)", borderRadius: 14, padding: "18px 20px", borderTop: "3px solid #E8A33D" }}><p className="num" style={{ fontSize: "clamp(30px,3.6vw,44px)", fontWeight: 700 }}>{v}</p><p style={{ color: "#CADCFC", marginTop: 4 }}>{l}</p></div>)}</div>;
}
function List({ items }) {
  return <ul className="present-list">{items.map((x) => <li key={x}>{x}</li>)}</ul>;
}
