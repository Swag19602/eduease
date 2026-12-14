import { useState } from "react";
import BankEditor from "../components/BankEditor.jsx";
import Calibration from "../components/Calibration.jsx";
import { Confirm, QR } from "../components/ui.jsx";
import { db, useDB } from "../lib/store.js";
import { fmtMs, go } from "../lib/util.js";

export default function ExamDetail({ id, published }) {
  const d = useDB();
  const ex = d.exams.find((e) => e.id === id);
  const [del, setDel] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!ex) return <div className="wrap section"><div className="card empty"><h3>Exam not found on this device</h3><p style={{ marginTop: 8 }}><a href="#/exams">Back to exams</a></p></div></div>;
  const link = `${location.origin}${location.pathname}#/join/${ex.code}`;
  const sessions = d.sessions.filter((s) => s.examId === ex.id);
  const variants = ex.questions.reduce((a, q) => a + q.variants.length, 0);
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {} };

  return (
    <div className="wrap section">
      {published && (
        <div className="note green rise" style={{ marginBottom: 18 }}>
          <div>
            <b>Published.</b> Set up in <b className="num">{fmtMs(ex.setupMs)}</b>, including your review. You approved {ex.questions.length} questions and {variants} variants with rubrics; the AI drafted them.
          </div>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 300px", gap: 20, alignItems: "start" }} id="exgrid">
        <div>
          <div className="row" style={{ gap: 8 }}>
            <span className="num" style={{ fontWeight: 600, color: "#1E2761" }}>{ex.code}</span>
            {ex.sample && <span className="sample-tag">Sample</span>}
          </div>
          <h2 style={{ marginTop: 6 }}>{ex.title}</h2>
          <p className="muted" style={{ marginTop: 6 }}>{ex.level} · up to {ex.settings.followupsMax} follow-ups of {ex.settings.seconds} s · invigilator {ex.settings.invigilator ? "on" : "off"}</p>
          <div style={{ marginTop: 20 }}>
            <BankEditor exam={ex} onChange={(x) => db.saveExam(x)} />
          </div>
          <Calibration ex={ex} sessions={d.sessions} />
        </div>
        <aside className="stack" style={{ position: "sticky", top: 84 }}>
          <div className="card pad">
            <h3>Students join with</h3>
            <p className="num" style={{ fontSize: 30, fontWeight: 700, marginTop: 8, letterSpacing: "0.02em" }}>{ex.code}</p>
            <div style={{ marginTop: 12, display: "grid", placeItems: "center", background: "#F5F6FA", borderRadius: 12, padding: 14 }}><QR text={link} size={170} /></div>
            <p className="tiny muted" style={{ marginTop: 10 }}>In this prototype, exams and results stay on the device that created them. A phone that scans this gets the sample exam.</p>
            <button className="btn ghost sm" style={{ marginTop: 10, width: "100%" }} onClick={copy}>{copied ? "Link copied" : "Copy student link"}</button>
          </div>
          <div className="card pad">
            <span className="label">Questions per student</span>
            <div className="seg" role="radiogroup" aria-label="Questions per student" id="perstudent">
              {[1, 2, 3].filter((n) => n <= ex.questions.length).map((n) => <button key={n} role="radio" aria-checked={(ex.settings.perStudent || 1) === n} className={(ex.settings.perStudent || 1) === n ? "on" : ""} onClick={() => db.saveExam({ ...ex, settings: { ...ex.settings, perStudent: n } })}>{n}</button>)}
            </div>
            <p className="tiny muted" style={{ marginTop: 8 }}>{(ex.settings.perStudent || 1) > 1 ? "Adaptive: after the first question, each next one is picked by IRT to suit what the student has shown so far." : "One question per student, with its own viva."}</p>
          </div>
          <button className="btn primary lg" style={{ width: "100%" }} onClick={() => go("join/" + ex.code)}>Start a student session here</button>
          <a className="btn ghost" style={{ width: "100%" }} href={"#/review/exam/" + ex.id}>Review {sessions.length} session{sessions.length === 1 ? "" : "s"}</a>
          <button className="btn quiet sm" style={{ width: "100%", color: "#C4453C" }} onClick={() => setDel(true)}>Delete exam</button>
        </aside>
      </div>
      <style>{`@media(max-width:900px){#exgrid{grid-template-columns:minmax(0,1fr)!important}#exgrid aside{position:static!important}}`}</style>
      <Confirm open={del} danger title="Delete this exam?" body={`This removes ${ex.code} and its ${sessions.length} session${sessions.length === 1 ? "" : "s"} from this device. It cannot be undone.`} yes="Delete" onNo={() => setDel(false)} onYes={() => { db.deleteExam(ex.id); go("exams"); }} />
    </div>
  );
}
