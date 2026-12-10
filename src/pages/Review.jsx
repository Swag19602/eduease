import { useEffect, useMemo, useRef, useState } from "react";
import { ConfidenceChart, Meter } from "../components/ui.jsx";
import { db, useDB } from "../lib/store.js";
import { sessionMetrics, statusChip } from "../lib/metrics.js";
import { addSampleCohort } from "../lib/seed.js";
import { conceptP, verdict } from "../lib/planner.js";
import { EVENT_LABEL, EVENT_SEVERITY } from "../lib/invigilator.js";
import { avg, download, fmtMin, fmtMs, fmtTime, go, useNow } from "../lib/util.js";

export default function Review({ examId, sessionId }) {
  const d = useDB();
  const [filter, setFilter] = useState(examId || "all");
  useEffect(() => { if (examId) setFilter(examId); }, [examId]);
  const rows = useMemo(() => d.sessions
    .filter((s) => filter === "all" || s.examId === filter)
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((s) => ({ s, m: sessionMetrics(s), ex: d.exams.find((e) => e.id === s.examId) })), [d, filter]);
  const sel = sessionId ? rows.find((r) => r.s.id === sessionId) || (d.sessions.find((x) => x.id === sessionId) && { s: d.sessions.find((x) => x.id === sessionId), m: sessionMetrics(d.sessions.find((x) => x.id === sessionId)), ex: d.exams.find((e) => e.id === d.sessions.find((x) => x.id === sessionId).examId) }) : null;

  const done = rows.filter((r) => r.s.status !== "in_progress");
  const k = {
    n: rows.length,
    written: avg(done.map((r) => r.m.written).filter((x) => x != null)),
    verified: avg(done.map((r) => r.m.verified).filter((x) => x != null)),
    attention: done.filter((r) => r.m.risky && r.s.status !== "reviewed").length,
    reviewMs: avg(rows.map((r) => r.s.review?.ms).filter((x) => x != null)),
  };
  const csv = () => {
    const head = ["candidate", "exam", "question", "variant", "written", "verified", "judge_a", "judge_b", "confidence", "flags", "status", "final", "review_seconds", "sample"];
    const lines = rows.map(({ s, m, ex }) => { const it = s.items[0] || {}; return [s.candidate, ex?.code, it.qid, it.variantId, r0(m.written), r0(m.verified), it.judges?.A?.score, it.judges?.B?.score, m.confidence != null ? Math.round(m.confidence * 100) : "", m.flags.map((f) => f.text).join("; "), s.status, s.review?.finalScore ?? "", s.review?.ms ? Math.round(s.review.ms / 1000) : "", s.sample ? "yes" : ""]; });
    download("eduease_results.csv", [head, ...lines].map((r) => r.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(",")).join("\n"));
  };
  const anySample = rows.some((r) => r.s.sample);

  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <div className="spread">
        <div>
          <h2>Review</h2>
          <p className="muted" style={{ marginTop: 6 }}>Evidence for each student. You decide the final mark.</p>
        </div>
        <div className="row">
          <select value={filter} onChange={(e) => { setFilter(e.target.value); go("review"); }} aria-label="Exam" style={{ width: "auto", minWidth: 220 }}>
            <option value="all">All exams</option>
            {d.exams.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title}</option>)}
          </select>
          <button className="btn ghost" onClick={csv} disabled={!rows.length}>Export CSV</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", gap: 14, marginTop: 20 }} id="kpis">
        {[["Sessions", k.n, "on this device"], ["Average written", r0(k.written), "the answer alone"], ["Average verified", r0(k.verified), "after the viva"], ["Need attention", k.attention, "red flags, not yet reviewed"], ["Faculty time per student", k.reviewMs != null ? fmtMin(k.reviewMs) : "–", "measured in this dashboard"]].map(([t, v, s]) => (
          <div key={t} className="card kpi"><p className="small muted">{t}</p><p className="v">{v ?? "–"}</p><p className="d">{s}</p></div>
        ))}
      </div>
      <style>{`@media(max-width:980px){#kpis{grid-template-columns:repeat(2,minmax(0,1fr))!important}}`}</style>
      {anySample && <p className="tiny" style={{ marginTop: 10 }}><span className="sample-tag">Sample</span> <span className="muted">rows are made-up sample data for the demo, not real students.</span></p>}

      {rows.length === 0 ? (
        <div className="card empty" style={{ marginTop: 20 }}>
          <h3 style={{ color: "var(--ink)" }}>No sessions yet</h3>
          <p style={{ marginTop: 8 }}>Run a student session, or load a labelled sample cohort to see the dashboard.</p>
          <div className="row" style={{ justifyContent: "center", marginTop: 16 }}>
            <a className="btn primary" href="#/join">Start a session</a>
            <button className="btn ghost" onClick={addSampleCohort}>Load sample cohort</button>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: sel ? "minmax(0,1fr) minmax(0,1.05fr)" : "minmax(0,1fr)", gap: 20, marginTop: 20, alignItems: "start" }} id="revgrid">
          <div className="card scroll">
            <table>
              <thead><tr><th>Student</th><th className="r">Written</th><th className="r">Verified</th>{!sel && <th>Change</th>}{!sel && <th>Confidence</th>}<th>Flags</th>{!sel && <th>Status</th>}</tr></thead>
              <tbody>
                {rows.map(({ s, m }) => {
                  const change = m.written != null && m.verified != null ? Math.round(m.verified - m.written) : null;
                  const [t, l] = statusChip(s);
                  return (
                    <tr key={s.id} className={"click" + (sel?.s.id === s.id ? " sel" : "")} onClick={() => go("review/" + s.id)}>
                      <td style={{ minWidth: 150 }}><b style={{ whiteSpace: "nowrap" }}>{s.candidate}</b> {s.sample && <span className="sample-tag">Sample</span>}<div className="tiny faint" style={{ whiteSpace: "nowrap" }}>{sel ? l : `${s.items[0]?.qid?.toUpperCase()}${s.items[0]?.variantId?.toUpperCase()} · ${fmtTime(s.startedAt)}`}</div></td>
                      <td className="r num">{r0(m.written) ?? "–"}</td>
                      <td className="r num"><b>{r0(m.verified) ?? "–"}</b></td>
                      {!sel && <td className="num" style={{ color: change == null ? "#8B94AD" : change <= -15 ? "#C4453C" : change >= 5 ? "#1F7A57" : "#5B6582" }}>{change == null ? "–" : (change > 0 ? "+" : "") + change}</td>}
                      {!sel && <td style={{ minWidth: 120 }}>{m.confidence != null ? <Meter value={m.confidence} tone={verdict(m.confidence).tone} right={Math.round(m.confidence * 100) + "%"} /> : "–"}</td>}
                      <td>{m.flags.length ? <div className="row" style={{ gap: 4 }}>{m.flags.slice(0, sel ? 1 : 2).map((f) => <span key={f.key} className={"chip " + f.tone}>{f.text}</span>)}{m.flags.length > (sel ? 1 : 2) && <span className="chip">+{m.flags.length - (sel ? 1 : 2)}</span>}</div> : <span className="chip g">Clear</span>}</td>
                      {!sel && <td><span className={"chip " + t}>{l}</span></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!anySample && <div style={{ padding: 12, textAlign: "right" }}><button className="btn quiet sm" onClick={addSampleCohort}>Add a labelled sample cohort</button></div>}
          </div>
          {sel && <Detail key={sel.s.id} row={sel} />}
        </div>
      )}
      <style>{`@media(max-width:1100px){#revgrid{grid-template-columns:minmax(0,1fr)!important}}`}</style>
    </div>
  );
}
const r0 = (x) => (x == null ? null : Math.round(x));

function Detail({ row }) {
  const { s, m, ex } = row;
  const [tab, setTab] = useState("evidence");
  const opened = useRef(Date.now());
  const now = useNow(true, 1000);
  const it = s.items[0] || {};
  const q = ex?.questions.find((x) => x.id === it.qid);
  const concepts = (q?.conceptIds || []).map((id) => ex.concepts.find((c) => c.id === id)).filter(Boolean);
  const [score, setScore] = useState(String(s.review?.finalScore ?? (m.verified != null ? Math.round(m.verified) : "")));
  const [note, setNote] = useState(s.review?.note || "");
  const [saved, setSaved] = useState("");
  const decide = (decision) => {
    const ms = (s.review?.ms || 0) + (Date.now() - opened.current);
    opened.current = Date.now();
    const finalScore = decision === "viva" ? null : decision === "approve" ? (m.verified != null ? Math.round(m.verified) : null) : Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
    db.patchSession(s.id, (x) => { x.review = { decision, finalScore, note, ms, at: Date.now() }; x.status = "reviewed"; return x; });
    setSaved(decision === "viva" ? "Marked for an in-person viva." : `Saved. Final mark ${finalScore}.`);
  };
  if (s.status === "in_progress") return <div className="card pad"><h3>{s.candidate}</h3><p className="muted" style={{ marginTop: 8 }}>This session is still in progress. The evidence appears here when it ends.</p></div>;

  return (
    <div className="card rise" style={{ position: "sticky", top: 84, maxHeight: "calc(100vh - 100px)", overflow: "auto" }} id="detail">
      <div style={{ padding: "20px 22px 0" }}>
        <div className="spread">
          <div>
            <h3>{s.candidate} {s.sample && <span className="sample-tag">Sample</span>}</h3>
            <p className="tiny muted" style={{ marginTop: 2 }}>{ex?.code} · {q?.title} · version {it.variantId?.toUpperCase()}</p>
          </div>
          <button className="btn quiet sm" onClick={() => go("review")} aria-label="Close">Close</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10, marginTop: 14 }}>
          <Stat k="Written" v={r0(m.written)} />
          <Stat k="Verified" v={r0(m.verified)} strong />
          <Stat k="Confidence" v={m.confidence != null ? Math.round(m.confidence * 100) + "%" : "–"} />
        </div>
        {m.flags.length > 0 && <div className="row" style={{ gap: 6, marginTop: 12 }}>{m.flags.map((f) => <span key={f.key} className={"chip " + f.tone}>{f.text}</span>)}</div>}
        <div className="seg" style={{ marginTop: 16 }} role="tablist">
          {[["evidence", "Evidence"], ["transcript", "Transcript"], ["integrity", "Integrity"], ["judges", "Judges"]].map(([k2, l]) => <button key={k2} role="tab" aria-selected={tab === k2} className={tab === k2 ? "on" : ""} onClick={() => setTab(k2)}>{l}</button>)}
        </div>
      </div>
      <div style={{ padding: "16px 22px" }}>
        {tab === "evidence" && (
          <div className="stack">
            <ConfidenceChart points={it.traj || []} height={200} />
            {concepts.map((c) => { const p = it.belief ? conceptP(it.belief, c.id) : 0; return <Meter key={c.id} value={p} tone={verdict(p).tone} label={c.name} right={Math.round(p * 100) + "%"} />; })}
            {it.stopReason && <p className="tiny muted">Viva stopped {it.stopReason === "confident" ? "because every concept was decided" : "at the follow-up limit"} after {(it.transcript || []).length} follow-up{(it.transcript || []).length === 1 ? "" : "s"}.</p>}
            <div style={{ background: "#FAFBFE", border: "1px solid #E3E7F0", borderRadius: 12, padding: 14 }}>
              <p className="tiny muted">Question</p><p className="small" style={{ marginTop: 4 }}>{it.variantText}</p>
              <p className="tiny muted" style={{ marginTop: 10 }}>Written answer</p><p className="small" style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{it.written}</p>
            </div>
          </div>
        )}
        {tab === "transcript" && (
          <div className="stack">
            {(it.transcript || []).length === 0 && <p className="muted small">No follow-ups were asked.</p>}
            {(it.transcript || []).map((t, i) => (
              <div key={i} style={{ borderLeft: "3px solid #CADCFC", paddingLeft: 12 }}>
                <p className="mono tiny" style={{ color: "#9a6212", fontWeight: 600 }}>{t.mode === "consistency" ? "Consistency check" : `Follow-up ${i + 1}`} · {concepts.find((c) => c.id === t.conceptId)?.name}</p>
                <p className="small" style={{ marginTop: 4 }}><b>{t.question}</b></p>
                <p className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{t.reply || <i className="faint">No answer</i>}</p>
                <p className="tiny muted" style={{ marginTop: 6 }}>
                  {t.timedOut ? "Time ran out · " : ""}{t.ms ? fmtMs(t.ms) + " · " : ""}{t.typing?.pastes ? `${t.typing.pastes} paste · ` : ""}
                  {t.judge ? <>Evidence <span className="num">{Math.round(t.judge.evidence * 100)}%</span>{t.judge.consistent === false ? " · inconsistent" : ""} · {t.judge.note}</> : ""}
                </p>
              </div>
            ))}
          </div>
        )}
        {tab === "integrity" && <Integrity s={s} it={it} />}
        {tab === "judges" && <Judges it={it} />}
      </div>
      <div style={{ padding: "16px 22px 22px", borderTop: "1px solid #E3E7F0", background: "#FAFBFE" }}>
        <div className="spread">
          <h4>Your decision</h4>
          <span className="tiny muted">Review time <span className="num">{fmtMs((s.review?.ms || 0) + (now - opened.current))}</span></span>
        </div>
        {s.review && <p className="tiny" style={{ marginTop: 6, color: "#1F7A57" }}>Last decision: {s.review.decision === "viva" ? "in-person viva" : `final mark ${s.review.finalScore}`}{s.review.note ? ` · “${s.review.note}”` : ""}</p>}
        <div style={{ display: "grid", gridTemplateColumns: "110px minmax(0,1fr)", gap: 10, marginTop: 12 }}>
          <input type="number" min="0" max="100" value={score} onChange={(e) => setScore(e.target.value)} aria-label="Final mark" style={{ fontFamily: "var(--mono)" }} />
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the record (optional)" aria-label="Note" />
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn primary" onClick={() => decide("approve")} disabled={m.verified == null}>Approve verified mark</button>
          <button className="btn ghost" onClick={() => decide("override")}>Save my mark</button>
          <button className="btn ghost" onClick={() => decide("viva")}>Call for in-person viva</button>
        </div>
        {saved && <p className="small" style={{ marginTop: 10, color: "#1F7A57" }}>{saved}</p>}
      </div>
      <style>{`@media(max-width:1100px){#detail{position:static!important;max-height:none!important}}`}</style>
    </div>
  );
}

function Stat({ k, v, strong }) {
  return <div style={{ background: strong ? "#1E2761" : "#F5F6FA", color: strong ? "#fff" : "var(--ink)", borderRadius: 12, padding: "10px 12px" }}><p className="tiny" style={{ opacity: 0.75 }}>{k}</p><p className="num" style={{ fontSize: 22, fontWeight: 600 }}>{v ?? "–"}</p></div>;
}

function Integrity({ s, it }) {
  const evs = s.invig?.events || [];
  const t0 = s.startedAt, t1 = s.finishedAt || Date.now();
  const ty = it.typing || {};
  const wpm = ty.ms ? Math.round(((it.written || "").split(/\s+/).length / ty.ms) * 60000) : null;
  return (
    <div className="stack">
      <p className="small muted">Camera: {s.invig?.camera === "watching" ? "on-device checks ran" : s.invig?.camera === "off" ? "invigilator off for this exam" : s.sample ? "sample data" : "checks unavailable"}.</p>
      <div style={{ position: "relative", height: 46, background: "#F5F6FA", borderRadius: 10 }} aria-label="Timeline of integrity events">
        {evs.map((e, i) => { const x = Math.max(0, Math.min(1, (e.t - t0) / Math.max(1, t1 - t0))); const sev = EVENT_SEVERITY[e.type] || 1; return <span key={i} title={EVENT_LABEL[e.type]} style={{ position: "absolute", left: `calc(${x * 100}% - 5px)`, top: sev > 1 ? 8 : 20, width: 10, height: 18, borderRadius: 4, background: sev > 1 ? "#C4453C" : "#E8A33D" }} />; })}
        <span className="tiny faint" style={{ position: "absolute", left: 8, bottom: -20 }}>Start</span>
        <span className="tiny faint" style={{ position: "absolute", right: 8, bottom: -20 }}>End</span>
      </div>
      <div style={{ height: 14 }} />
      {evs.length === 0 ? <p className="small">No integrity events recorded.</p> : (
        <table><tbody>{evs.map((e, i) => <tr key={i}><td className="small">{EVENT_LABEL[e.type] || e.type}{e.detail ? <span className="faint"> · {e.detail}</span> : ""}</td><td className="r num tiny faint">{fmtTime(e.t)}</td></tr>)}</tbody></table>
      )}
      <div className="grid2" style={{ gap: 10 }}>
        <Stat k="Pasted characters (written)" v={ty.pasteChars ?? "–"} />
        <Stat k="Seconds before first key" v={ty.firstKeyMs != null ? Math.round(ty.firstKeyMs / 1000) : "–"} />
        <Stat k="Keystrokes" v={ty.keys ?? "–"} />
        <Stat k="Words per minute" v={wpm ?? "–"} />
      </div>
      <p className="tiny muted">These are signals for a human to weigh, never an automatic fail.</p>
    </div>
  );
}

function Judges({ it }) {
  const A = it.judges?.A, B = it.judges?.B;
  if (!A || !B) return <p className="muted small">Judges have not marked this item yet.</p>;
  const dims = ["understanding", "reasoning", "application", "consistency", "communication"];
  const gap = Math.abs(A.score - B.score);
  return (
    <div className="stack">
      <div className="grid2" style={{ gap: 10 }}>
        <Stat k={`Judge A · ${A.model || ""}`} v={A.score} />
        <Stat k={`Judge B · ${B.model || ""}`} v={B.score} />
      </div>
      <p className={"small " + (gap >= 15 ? "" : "muted")} style={{ color: gap >= 15 ? "#9a6212" : undefined }}>{gap >= 15 ? `The judges differ by ${gap} points, so this needs your call.` : `The judges agree within ${gap} points.`}</p>
      <table>
        <thead><tr><th>Dimension</th><th className="r">A</th><th className="r">B</th></tr></thead>
        <tbody>{dims.map((k) => <tr key={k}><td className="small" style={{ textTransform: "capitalize" }}>{k}</td><td className="r num">{A.dims?.[k] ?? "–"}</td><td className="r num">{B.dims?.[k] ?? "–"}</td></tr>)}</tbody>
      </table>
      {[A, B].map((j) => (
        <div key={j.judge} style={{ background: "#F5F6FA", borderRadius: 12, padding: 12 }}>
          <p className="tiny muted">Judge {j.judge} rationale</p>
          <p className="small" style={{ marginTop: 4 }}>{j.rationale}</p>
          {(j.quotes || []).filter(Boolean).map((qq, i) => <p key={i} className="small" style={{ marginTop: 6, fontStyle: "italic" }}>“{qq}”</p>)}
        </div>
      ))}
    </div>
  );
}
