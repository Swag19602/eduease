// Printable evidence report for one student: everything a moderator or an appeal panel needs on paper.
import { ConfidenceChart, Meter } from "../components/ui.jsx";
import { useDB } from "../lib/store.js";
import { sessionMetrics } from "../lib/metrics.js";
import { conceptP, verdict } from "../lib/planner.js";
import { EVENT_LABEL } from "../lib/invigilator.js";
import { fmtDate, fmtMs, fmtTime } from "../lib/util.js";

export default function Report({ id }) {
  const d = useDB();
  const s = d.sessions.find((x) => x.id === id);
  const ex = s && d.exams.find((e) => e.id === s.examId);
  if (!s || !ex) return <div className="wrap section"><div className="card empty"><h3>Session not found on this device</h3><p style={{ marginTop: 8 }}><a href="#/review">Back to review</a></p></div></div>;
  const m = sessionMetrics(s);
  const it = s.items[0] || {};
  const q = ex.questions.find((x) => x.id === it.qid);
  const concepts = (q?.conceptIds || []).map((cid) => ex.concepts.find((c) => c.id === cid)).filter(Boolean);
  const v = verdict(m.confidence ?? 0);
  const evs = s.invig?.events || [];
  const A = it.judges?.A, B = it.judges?.B;
  const Sec = ({ title, children }) => <section className="card pad" style={{ marginTop: 14 }}><h4>{title}</h4><div style={{ marginTop: 10 }}>{children}</div></section>;

  return (
    <div className="wrap section" style={{ maxWidth: 860 }} id="report">
      <div className="row noprint" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <a className="btn ghost sm" href={"#/review/" + s.id}>Back to review</a>
        <button className="btn primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <div className="card pad">
        <div className="spread">
          <div>
            <p className="tiny muted mono">EduEase evidence report · {ex.code}</p>
            <h2 style={{ marginTop: 6 }}>{s.candidate} {s.sample && <span className="sample-tag">Sample</span>}</h2>
            <p className="small muted" style={{ marginTop: 4 }}>{ex.title} · {q?.title} · version {it.variantId?.toUpperCase()} · started {fmtDate(s.startedAt)}</p>
          </div>
          <span className={"chip " + v.tone} style={{ fontSize: 14, padding: "6px 14px" }}>{v.label}</span>
        </div>
        {s.sample && <p className="tiny" style={{ marginTop: 10, color: "#9a6212" }}>Sample data made up for the demo. Not a real student.</p>}
        <div className="grid3" style={{ gap: 10, marginTop: 16 }}>
          {[["Written score", m.written], ["Verified score", m.verified], ["Final mark", s.review?.finalScore ?? null]].map(([k, x]) => (
            <div key={k} style={{ background: "#F5F6FA", borderRadius: 12, padding: "10px 12px" }}><p className="tiny muted">{k}</p><p className="num" style={{ fontSize: 24, fontWeight: 600 }}>{x == null ? "n/a" : Math.round(x)}</p></div>
          ))}
        </div>
        {m.flags.length > 0 && <div className="row" style={{ gap: 6, marginTop: 12 }}>{m.flags.map((f) => <span key={f.key} className={"chip " + f.tone}>{f.text}</span>)}</div>}
      </div>

      <Sec title="Confidence during the viva">
        <ConfidenceChart points={it.traj || []} height={210} />
        <div className="grid2" style={{ gap: 10, marginTop: 10 }}>
          {concepts.map((c) => { const p = it.belief ? conceptP(it.belief, c.id) : 0; return <Meter key={c.id} value={p} tone={verdict(p).tone} label={c.name} right={Math.round(p * 100) + "%"} />; })}
        </div>
      </Sec>

      <Sec title="Question and written answer">
        <p className="small"><b>{it.variantText}</b></p>
        <p className="small" style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>{it.written}</p>
      </Sec>

      <Sec title={`Viva transcript (${(it.transcript || []).length} follow-up${(it.transcript || []).length === 1 ? "" : "s"})`}>
        <div className="stack">
          {(it.transcript || []).map((t, i) => (
            <div key={i} style={{ borderLeft: "3px solid #CADCFC", paddingLeft: 12 }}>
              <p className="mono tiny" style={{ color: "#9a6212", fontWeight: 600 }}>{t.mode === "consistency" ? "Consistency check" : `Follow-up ${i + 1}`}{t.level && t.mode !== "consistency" ? ` · ${t.level}` : ""}{t.voice ? " · spoken" : ""}{t.ms ? " · " + fmtMs(t.ms) : ""}{t.judge ? ` · evidence ${Math.round(t.judge.evidence * 100)}%` : ""}</p>
              <p className="small" style={{ marginTop: 4 }}><b>{t.question}</b></p>
              <p className="small" style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{t.reply || "No answer"}{t.timedOut ? " (time ran out)" : ""}</p>
              {t.trustNote && <p className="tiny" style={{ marginTop: 4, color: "#9a6212" }}>{t.trustNote}</p>}
            </div>
          ))}
          {!(it.transcript || []).length && <p className="small muted">No follow-ups were asked.</p>}
        </div>
      </Sec>

      <Sec title="Two AI judges">
        {A && B ? (
          <div className="grid2" style={{ gap: 10 }}>
            {[A, B].map((j) => <div key={j.judge} style={{ background: "#F5F6FA", borderRadius: 12, padding: 12 }}><p className="tiny muted">Judge {j.judge}{j.model ? " · " + j.model : ""}</p><p className="num" style={{ fontSize: 22, fontWeight: 600 }}>{j.score}</p><p className="small" style={{ marginTop: 4 }}>{j.rationale}</p></div>)}
          </div>
        ) : <p className="small muted">Not marked yet.</p>}
      </Sec>

      <Sec title="Integrity events">
        {evs.length === 0 ? <p className="small">No integrity events recorded.</p> : (
          <table><tbody>{evs.map((e, i) => <tr key={i}><td className="small">{EVENT_LABEL[e.type] || e.type}{e.detail ? <span className="faint"> · {e.detail}</span> : ""}</td><td className="r num tiny faint">{fmtTime(e.t)}</td></tr>)}</tbody></table>
        )}
        <p className="tiny muted" style={{ marginTop: 8 }}>Signals for a human to weigh, never an automatic fail. No video was stored or sent.</p>
      </Sec>

      <Sec title="Faculty decision">
        {s.review?.decision ? <p className="small">{s.review.decision === "viva" ? "Called for an in-person viva." : `Final mark ${s.review.finalScore} (${s.review.decision === "approve" ? "verified mark approved" : "faculty override"}).`}{s.review.note ? ` Note: “${s.review.note}”` : ""} Review time {fmtMs(s.review.ms)}.</p> : <p className="small muted">Not reviewed yet.</p>}
      </Sec>
      <p className="tiny faint" style={{ marginTop: 14 }}>Generated by the EduEase research prototype. AI marks are suggestions; the faculty decision above is the result.</p>
    </div>
  );
}
