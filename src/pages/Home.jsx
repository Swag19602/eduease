import { useEffect, useState } from "react";
import { ConfidenceChart } from "../components/ui.jsx";
import { useDB } from "../lib/store.js";
import { addSampleExam, addSampleCohort, addSamplePilot } from "../lib/seed.js";
import { go } from "../lib/util.js";

const DECK_URL = "https://drive.google.com/file/d/1NA0hJhtQutJ0lw8ft6DbxMOtUf5MuaRz/view";

const DEMO = [
  { label: "Prior", p: 0.35 }, { label: "Written", p: 0.52 }, { label: "Follow-up 1", p: 0.61 },
  { label: "Follow-up 2", p: 0.78 }, { label: "Follow-up 3", p: 0.89 },
];

export default function Home() {
  const d = useDB();
  const [k, setK] = useState(2);
  useEffect(() => {
    const i = setInterval(() => setK((x) => (x >= DEMO.length ? 2 : x + 1)), 1600);
    return () => clearInterval(i);
  }, []);
  const tryIt = () => { const ex = addSampleExam(); go("join/" + ex.code); };
  const live = d.exams.filter((e) => !e.sample).length;

  return (
    <>
      <section style={{ background: "#1E2761", color: "#fff", overflow: "hidden" }}>
        <div className="wrap" style={{ padding: "clamp(36px,6vw,80px) max(4vw,16px)", display: "grid", gridTemplateColumns: "minmax(0,1.05fr) minmax(0,1fr)", gap: "clamp(24px,4vw,56px)", alignItems: "center" }} id="hero">
          <div>
            <p className="mono" style={{ color: "#E8A33D", fontSize: 14, fontWeight: 600 }}>Research prototype · REL Poster Symposium 2027</p>
            <h1 style={{ marginTop: 14 }}>AI can write any answer.<br />EduEase checks who understood.</h1>
            <p style={{ marginTop: 18, fontSize: 18, color: "#CADCFC", maxWidth: 560 }}>
              It drafts a unique paper for every student, invigilates on the student's own device, and runs a short adaptive viva after each answer. Faculty see the evidence and make the call.
            </p>
            <div className="row" style={{ marginTop: 28 }}>
              <a className="btn amber lg" href="#/new">Set up an exam</a>
              <button className="btn lg" style={{ background: "rgba(255,255,255,.1)", color: "#fff", border: "1px solid rgba(255,255,255,.28)" }} onClick={tryIt}>Try it as a student</button>
            </div>
            <p style={{ marginTop: 18 }}><a href={DECK_URL} target="_blank" rel="noopener" style={{ color: "#E8A33D", fontWeight: 600, textDecoration: "none" }}>Open the project deck ↗</a></p>
          </div>
          <div className="card" style={{ padding: 20, color: "var(--ink)", boxShadow: "0 30px 80px rgba(0,0,0,.35)" }}>
            <div className="spread">
              <div>
                <p className="small muted">Live viva, examiner view</p>
                <h3 style={{ marginTop: 2 }}>Confidence the student understands</h3>
              </div>
              <span className={"chip " + (DEMO[k - 1].p >= 0.85 ? "g" : "b")}>{DEMO[k - 1].p >= 0.85 ? "Verified, viva stops" : "Asking follow-up " + Math.max(1, k - 2)}</span>
            </div>
            <div style={{ marginTop: 10 }}><ConfidenceChart points={DEMO.slice(0, k)} height={210} /></div>
            <div className="note small" style={{ marginTop: 10 }}>
              <span><b>Follow-up {Math.max(1, k - 2)}:</b> {k <= 3 ? "If sales fall from ₹50,000 back to ₹40,000, why is the fall not also 25%?" : k === 4 ? "A manager says nothing changed overall. What would you tell them?" : "Restate your conclusion in one line and name the number that matters."}</span>
            </div>
          </div>
        </div>
        <style>{`@media (max-width: 900px){ #hero{ grid-template-columns: minmax(0,1fr) !important; } }`}</style>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="grid3">
            {[
              ["1", "Set up in minutes", "Paste a topic. The AI maps the concepts and drafts questions, variants and rubrics. You edit and approve.", "#/new", "Set up an exam"],
              ["2", "Sit with an AI invigilator", "Each student gets a different paper. The camera checks run on their device. After each answer, one to three follow-ups test whether they understand it.", null, "Try it as a student"],
              ["3", "Review the evidence", "Written and verified scores, two AI judges, the transcript and integrity events side by side. Faculty approve or override.", "#/review", "Open the dashboard"],
            ].map(([n, t, b, href, cta]) => (
              <div key={n} className="card pad" style={{ display: "flex", flexDirection: "column" }}>
                <span className="num" style={{ fontSize: 30, fontWeight: 700, color: "#E8A33D" }}>{n}</span>
                <h3 style={{ marginTop: 8 }}>{t}</h3>
                <p className="muted" style={{ marginTop: 8, flex: 1 }}>{b}</p>
                <div style={{ marginTop: 16 }}>
                  {href ? <a className="btn ghost" href={href}>{cta}</a> : <button className="btn ghost" onClick={tryIt}>{cta}</button>}
                </div>
              </div>
            ))}
          </div>

          <GetStarted d={d} tryIt={tryIt} />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12, marginTop: 20 }} id="explore">
            {[["#/present", "Presenter mode", "The project story in nine screens"], ["#/impact", "Impact", "Students per faculty hour, ₹ saved"], ["#/lab", "AI lab", "Risk model, ROC, planner simulator"], ["#/talent", "Talent", "Search verified skills"], ["#/research", "Pilot study", "H1 to H5, live"], ["#/workspace", "Workspace", "Plan, people, privacy, audit"]].map(([h, t, b]) => (
              <a key={h} href={h} className="card" style={{ padding: "14px 16px", textDecoration: "none", color: "inherit" }}><b>{t}</b><span className="tiny muted" style={{ display: "block", marginTop: 2 }}>{b}</span></a>
            ))}
          </div>

          <div className="card pad" style={{ marginTop: 20 }}>
            <div className="spread">
              <div>
                <h3>What is built in this prototype</h3>
                <p className="muted small" style={{ marginTop: 4 }}>Everything below runs in this browser. Results are saved on this device only.</p>
              </div>
              {live === 0 && <a className="btn primary" href="#/new">Create your first exam</a>}
            </div>
            <div className="grid3" style={{ marginTop: 16, gap: 12 }}>
              {[
                ["AI question bank", "Concepts, questions, variants and rubrics from a topic"],
                ["Adaptive viva", "Bayesian planner picks each follow-up and stops at 85% confidence"],
                ["AI invigilator", "Face, extra person, phone, looking away, tab switches, pastes"],
                ["Two AI judges", "Independent marks, disagreements flagged for faculty"],
                ["Faculty review", "Approve or override, with review time measured"],
                ["Unique papers", "Each student draws a different variant"],
                ["Adaptive testing", "IRT picks each later question to suit the student"],
                ["Learner model", "A mastery map per student across every viva"],
                ["Verified credential", "Shareable, tamper-evident record after faculty review"],
              ].map(([t, b]) => (
                <div key={t} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <span style={{ width: 22, height: 22, borderRadius: 99, background: "#E4F3EC", color: "#1F7A57", display: "grid", placeItems: "center", flex: "none", fontWeight: 700, fontSize: 13, marginTop: 2 }}>✓</span>
                  <div><b>{t}</b><p className="small muted">{b}</p></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
      <footer className="foot"><div className="wrap">EduEase research prototype · Team EduEase, NMIMS CDOE · Not for real exams yet: results stay on this device. · <a href={DECK_URL} target="_blank" rel="noopener">Project deck</a></div></footer>
    </>
  );
}

// Activation: the five steps from a new teacher to a verified result, ticked from the data on this device,
// and a guided demo that reaches the "aha" in about a minute with labelled sample data.
function GetStarted({ d, tryIt }) {
  const real = d.sessions.filter((s) => !s.sample);
  const steps = [
    ["Create an exam", d.exams.some((e) => !e.sample), "#/new"],
    ["Run a student session", real.length > 0, null],
    ["Review the evidence and decide", real.some((s) => s.status === "reviewed"), "#/review"],
    ["Calibrate from your cohort", d.exams.some((e) => !e.sample && e.calibration), "#/exams"],
    ["Issue a verified credential", real.some((s) => s.credentialAt), "#/review"],
  ];
  const done = steps.filter((x) => x[1]).length;
  const demo = (path) => { addSampleCohort(); addSamplePilot(); go(path); };
  const tour = [
    ["Sit the exam as a student", "Write one answer, then face the adaptive viva.", () => tryIt()],
    ["See the review queue", "Red flags first, keyboard shortcuts, one-click decisions.", () => demo("review")],
    ["Open a learner's mastery map", "Every viva joined into one picture per student.", () => demo("learners")],
    ["Check the pilot hypotheses", "H1 to H5 computed live, with confidence intervals.", () => demo("research")],
    ["See the impact", "Students per faculty hour, ₹ saved, fairness audit.", () => demo("impact")],
  ];
  return (
    <div className="grid2" style={{ marginTop: 20, gap: 20, alignItems: "start" }} id="getstarted">
      <div className="card pad">
        <div className="spread"><h3>Your setup</h3><span className="chip n num">{done} of {steps.length}</span></div>
        <div className="bar" style={{ marginTop: 10 }}><i style={{ width: `${(done / steps.length) * 100}%`, background: "#1F7A57" }} /></div>
        <ol className="stack" style={{ marginTop: 12, gap: 8, listStyle: "none", padding: 0 }}>
          {steps.map(([t, ok, href]) => (
            <li key={t} className="row" style={{ gap: 10 }}>
              <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 99, display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700, background: ok ? "#E4F3EC" : "#EEF1F7", color: ok ? "#1F7A57" : "#8B94AD" }}>{ok ? "✓" : ""}</span>
              {ok ? <span className="small muted" style={{ textDecoration: "line-through" }}>{t}</span> : href ? <a className="small" href={href}>{t}</a> : <button className="btn quiet sm" style={{ padding: 0 }} onClick={tryIt}>{t}</button>}
            </li>
          ))}
        </ol>
        <p className="tiny muted" style={{ marginTop: 10 }}>Ticks come from your own exams and sessions on this device, not the sample.</p>
      </div>
      <div className="card pad">
        <h3>Guided demo, about a minute</h3>
        <p className="tiny muted" style={{ marginTop: 4 }}>Steps 2 to 5 load a labelled sample cohort and pilot, marked “Sample” on every screen.</p>
        <ol className="stack" style={{ marginTop: 12, gap: 8, paddingLeft: 0, listStyle: "none" }}>
          {tour.map(([t, b, run], i) => (
            <li key={t}>
              <button className="card" onClick={run} style={{ width: "100%", textAlign: "left", padding: "10px 12px", cursor: "pointer", font: "inherit", color: "inherit", display: "flex", gap: 12, alignItems: "center" }}>
                <span className="num" style={{ color: "#E8A33D", fontWeight: 700 }}>{i + 1}</span>
                <span><b className="small">{t}</b><span className="tiny muted" style={{ display: "block" }}>{b}</span></span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
