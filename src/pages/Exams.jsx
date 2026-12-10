import { useDB, db } from "../lib/store.js";
import { addSampleExam } from "../lib/seed.js";
import { fmtDate, go } from "../lib/util.js";

export default function Exams() {
  const d = useDB();
  const counts = (id) => d.sessions.filter((s) => s.examId === id).length;
  return (
    <div className="wrap section">
      <div className="spread">
        <div>
          <h2>Exams</h2>
          <p className="muted" style={{ marginTop: 6 }}>Exams you set up on this device.</p>
        </div>
        <div className="row">
          {!d.exams.some((e) => e.sample) && <button className="btn ghost" onClick={() => { const ex = addSampleExam(); go("exam/" + ex.id); }}>Add the sample exam</button>}
          <a className="btn primary" href="#/new">New exam</a>
        </div>
      </div>
      {d.exams.length === 0 ? (
        <div className="card empty" style={{ marginTop: 24 }}>
          <h3 style={{ color: "var(--ink)" }}>No exams yet</h3>
          <p style={{ marginTop: 8 }}>Set one up from a topic in a few minutes, or start with the sample exam.</p>
          <div className="row" style={{ justifyContent: "center", marginTop: 18 }}>
            <a className="btn primary" href="#/new">Set up an exam</a>
          </div>
        </div>
      ) : (
        <div className="grid2" style={{ marginTop: 24 }}>
          {d.exams.map((e) => (
            <a key={e.id} href={"#/exam/" + e.id} className="card pad" style={{ textDecoration: "none", color: "inherit", display: "block" }}>
              <div className="spread">
                <span className="num" style={{ fontWeight: 600, color: "#1E2761" }}>{e.code}</span>
                {e.sample ? <span className="sample-tag">Sample</span> : <span className="chip g">Live</span>}
              </div>
              <h3 style={{ marginTop: 10 }}>{e.title}</h3>
              <p className="small muted" style={{ marginTop: 6 }}>{e.level} · {e.questions.length} questions · {e.questions.reduce((a, q) => a + q.variants.length, 0)} variants · {counts(e.id)} sessions</p>
              <p className="tiny faint" style={{ marginTop: 10 }}>Created {fmtDate(e.createdAt)}</p>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
