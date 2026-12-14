import { useEffect, useMemo, useRef, useState } from "react";
import { ConfidenceChart, Meter, Rating, toast, typingInField } from "../components/ui.jsx";
import Insights from "../components/Insights.jsx";
import { db, useDB, audit } from "../lib/store.js";
import { sessionMetrics, statusChip } from "../lib/metrics.js";
import { addSampleCohort } from "../lib/seed.js";
import { learnerHref } from "../lib/learner.js";
import { CONDITIONS } from "../lib/research.js";
import { styleShift, SHIFT_MIN } from "../lib/forensics.js";
import { issuable } from "../lib/credential.js";
import { riskModel, explainRisk } from "../lib/ml.js";

import { conceptP, verdict } from "../lib/planner.js";
import { EVENT_LABEL, EVENT_SEVERITY } from "../lib/invigilator.js";
import { avg, download, fmtMin, fmtMs, fmtTime, go, useNow } from "../lib/util.js";

const STATUS = [["all", "All"], ["attention", "Needs attention"], ["awaiting", "Awaiting review"], ["reviewed", "Reviewed"]];

export default function Review({ examId, sessionId, view = "students" }) {
  const d = useDB();
  const [filter, setFilter] = useState(examId || "all");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [help, setHelp] = useState(false);
  useEffect(() => { if (examId) setFilter(examId); }, [examId]);
  const all = useMemo(() => d.sessions
    .filter((s) => filter === "all" || s.examId === filter)
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((s) => ({ s, m: sessionMetrics(s), ex: d.exams.find((e) => e.id === s.examId) })), [d, filter]);
  const rows = useMemo(() => all.filter(({ s, m }) => {
    if (search && !s.candidate.toLowerCase().includes(search.toLowerCase())) return false;
    if (status === "attention") return m.risky && s.status !== "reviewed";
    if (status === "awaiting") return s.status === "awaiting_review";
    if (status === "reviewed") return s.status === "reviewed";
    return true;
  }), [all, status, search]);
  const sel = sessionId ? rows.find((r) => r.s.id === sessionId) || (d.sessions.find((x) => x.id === sessionId) && { s: d.sessions.find((x) => x.id === sessionId), m: sessionMetrics(d.sessions.find((x) => x.id === sessionId)), ex: d.exams.find((e) => e.id === d.sessions.find((x) => x.id === sessionId).examId) }) : null;

  const done = all.filter((r) => r.s.status !== "in_progress");
  const k = {
    n: all.length,
    written: avg(done.map((r) => r.m.written).filter((x) => x != null)),
    verified: avg(done.map((r) => r.m.verified).filter((x) => x != null)),
    attention: done.filter((r) => r.m.risky && r.s.status !== "reviewed").length,
    reviewMs: avg(all.map((r) => r.s.review?.ms).filter((x) => x != null)),
  };
  const csv = () => {
    const head = ["candidate", "exam", "question", "variant", "written", "verified", "judge_a", "judge_b", "confidence", "flags", "status", "final", "review_seconds", "sample"];
    const lines = rows.map(({ s, m, ex }) => { const it = s.items[0] || {}; return [s.candidate, ex?.code, it.qid, it.variantId, r0(m.written), r0(m.verified), it.judges?.A?.score, it.judges?.B?.score, m.confidence != null ? Math.round(m.confidence * 100) : "", m.flags.map((f) => f.text).join("; "), s.status, s.review?.finalScore ?? "", s.review?.ms ? Math.round(s.review.ms / 1000) : "", s.sample ? "yes" : ""]; });
    download("eduease_results.csv", [head, ...lines].map((r) => r.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(",")).join("\n"));
  };
  const anySample = all.some((r) => r.s.sample);
  // the review queue: unreviewed sessions, red flags first, then oldest first
  const queue = useMemo(() => all.filter((r) => r.s.status === "awaiting_review").sort((a, b) => (b.m.risky - a.m.risky) || (a.s.startedAt - b.s.startedAt)), [all]);
  const nextAfter = (id) => queue.find((r) => r.s.id !== id);

  // j/k move through the list, ? shows the shortcuts
  useEffect(() => {
    if (view !== "students") return;
    const f = (e) => {
      if (typingInField(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = rows.findIndex((r) => r.s.id === sessionId);
      if (e.key === "j" || e.key === "ArrowDown") { const n = rows[Math.min(rows.length - 1, i + 1)]; if (n) { e.preventDefault(); go("review/" + n.s.id); } }
      else if (e.key === "k" || e.key === "ArrowUp") { const n = rows[Math.max(0, i - 1)]; if (n && i > 0) { e.preventDefault(); go("review/" + n.s.id); } }
      else if (e.key === "?") setHelp((h) => !h);
      else if (e.key === "Escape") { if (help) setHelp(false); else if (sessionId) go("review"); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [rows, sessionId, view, help]);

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
      <div className="spread" style={{ marginTop: 18 }}>
        <ReviewTabs view={view} />
        {view === "students" && queue.length > 0 && <button className="btn amber sm" onClick={() => go("review/" + queue[0].s.id)} id="nextreview">Review next ({queue.length} waiting)</button>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", gap: 14, marginTop: 20 }} id="kpis">
        {[["Sessions", k.n, "on this device"], ["Average written", r0(k.written), "the answer alone"], ["Average verified", r0(k.verified), "after the viva"], ["Need attention", k.attention, "red flags, not yet reviewed"], ["Faculty time per student", k.reviewMs != null ? fmtMin(k.reviewMs) : "–", "measured in this dashboard"]].map(([t, v, s]) => (
          t === "Need attention" && v > 0
            ? <button key={t} className="card kpi" style={{ textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit" }} onClick={() => { setStatus("attention"); go("review"); }}><p className="small muted">{t}</p><p className="v" style={{ color: "#C4453C" }}>{v}</p><p className="d">{s} · show them</p></button>
            : <div key={t} className="card kpi"><p className="small muted">{t}</p><p className="v">{v ?? "–"}</p><p className="d">{s}</p></div>
        ))}
      </div>
      <style>{`@media(max-width:980px){#kpis{grid-template-columns:repeat(2,minmax(0,1fr))!important}}`}</style>
      {anySample && view === "students" && <p className="tiny" style={{ marginTop: 10 }}><span className="sample-tag">Sample</span> <span className="muted">rows are made-up sample data for the demo, not real students.</span></p>}

      {view === "insights" ? <Insights rows={all} /> : all.length === 0 ? (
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
            <div className="row" style={{ padding: "12px 12px 4px", gap: 8 }}>
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a student" aria-label="Find a student" style={{ maxWidth: 220, minHeight: 36, padding: "6px 12px", fontSize: 14 }} />
              <div className="row" style={{ gap: 4 }} role="group" aria-label="Status">
                {STATUS.map(([k2, l]) => <button key={k2} className={"chip " + (status === k2 ? "n" : "")} style={{ border: 0, cursor: "pointer", font: "600 12.5px var(--body)", padding: "5px 10px" }} aria-pressed={status === k2} onClick={() => setStatus(k2)}>{l}</button>)}
              </div>
              <button className="btn quiet sm desk-only" style={{ marginLeft: "auto" }} onClick={() => setHelp(true)} title="Keyboard shortcuts">Shortcuts <span className="kbd">?</span></button>
            </div>
            {rows.length === 0 && <p className="small muted" style={{ padding: "18px 14px" }}>No students match. <button className="btn quiet sm" onClick={() => { setStatus("all"); setSearch(""); }}>Show everyone</button></p>}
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
          {sel && <Detail key={sel.s.id} row={sel} next={nextAfter(sel.s.id)} />}
        </div>
      )}
      <style>{`@media(max-width:1100px){#revgrid{grid-template-columns:minmax(0,1fr)!important}}`}</style>
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
    </div>
  );
}

export function ReviewTabs({ view }) {
  const tabs = [["students", "Students", "review"], ["insights", "Cohort insights", "review/insights"], ["learners", "Learners", "learners"], ["pilot", "Pilot study", "research"]];
  return (
    <div className="seg" role="tablist" aria-label="Review view" style={{ overflowX: "auto", maxWidth: "100%" }}>
      {tabs.map(([k, l, path]) => <button key={k} role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={() => go(path)}>{l}</button>)}
    </div>
  );
}

function ShortcutHelp({ onClose }) {
  const keys = [["j or ↓", "Next student"], ["k or ↑", "Previous student"], ["1 to 4", "Evidence, Transcript, Integrity, Judges"], ["a", "Approve the verified mark"], ["v", "Call for an in-person viva"], ["n", "Next student waiting for review"], ["p", "Print the evidence report"], ["Esc", "Close"], ["Ctrl or Cmd + K", "Search anything"]];
  return (
    <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" className="kbar-back" onMouseDown={onClose}>
      <div className="card pad" style={{ width: "min(440px,100%)" }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="spread"><h3>Keyboard shortcuts</h3><button className="btn quiet sm" onClick={onClose} autoFocus>Close</button></div>
        <table style={{ marginTop: 10 }}><tbody>{keys.map(([k2, t]) => <tr key={k2}><td style={{ width: 150 }}><span className="kbd">{k2}</span></td><td className="small">{t}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}
const r0 = (x) => (x == null ? null : Math.round(x));

function Detail({ row, next }) {
  const { s, m, ex } = row;
  const [tab, setTab] = useState("evidence");
  const opened = useRef(Date.now());
  const now = useNow(true, 1000);
  const [ii, setII] = useState(0);
  const it = s.items[ii] || s.items[0] || {};
  const q = ex?.questions.find((x) => x.id === it.qid);
  const bias = ex?.calibration?.marking?.n >= 3 ? ex.calibration.marking.bias : null;
  const concepts = (q?.conceptIds || []).map((id) => ex.concepts.find((c) => c.id === id)).filter(Boolean);
  const [score, setScore] = useState(String(s.review?.finalScore ?? (m.verified != null ? Math.round(m.verified) : "")));
  const [note, setNote] = useState(s.review?.note || "");
  const [saved, setSaved] = useState("");
  const [advance, setAdvance] = useState(() => { try { return localStorage.getItem("eduease.review.advance") !== "0"; } catch { return true; } });
  const decide = (decision) => {
    const ms = (s.review?.ms || 0) + (Date.now() - opened.current);
    opened.current = Date.now();
    const finalScore = decision === "viva" ? null : decision === "approve" ? (m.verified != null ? Math.round(m.verified) : null) : Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
    db.patchSession(s.id, (x) => { x.review = { ...(x.review || {}), decision, finalScore, note, ms, at: Date.now() }; x.status = "reviewed"; return x; });
    audit(decision === "viva" ? "Called for in-person viva" : decision === "approve" ? "Approved verified mark" : "Set faculty mark", `${s.candidate}${finalScore != null ? ` · ${finalScore}` : ""}`);
    const msg = decision === "viva" ? "Marked for an in-person viva." : `Saved. Final mark ${finalScore}.`;
    setSaved(msg);
    if (advance && next) { toast(`${msg.replace(/\.$/, "")} for ${s.candidate}. Next: ${next.s.candidate}.`); go("review/" + next.s.id); }
    else if (!next) toast("Everyone in this list is reviewed.");
  };
  const decideRef = useRef(decide);
  decideRef.current = decide;
  useEffect(() => {
    const f = (e) => {
      if (typingInField(e) || e.metaKey || e.ctrlKey || e.altKey || s.status === "in_progress") return;
      const tabs = ["evidence", "transcript", "integrity", "judges"];
      if (/^[1-4]$/.test(e.key)) setTab(tabs[Number(e.key) - 1]);
      else if (e.key === "a" && m.verified != null) decideRef.current("approve");
      else if (e.key === "v") decideRef.current("viva");
      else if (e.key === "n" && next) go("review/" + next.s.id);
      else if (e.key === "p") go("report/" + s.id);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [s.id, s.status, m.verified, next]);
  if (s.status === "in_progress") return <div className="card pad"><h3>{s.candidate}</h3><p className="muted" style={{ marginTop: 8 }}>This session is still in progress. The evidence appears here when it ends.</p></div>;

  return (
    <div className="card rise" style={{ position: "sticky", top: 84, maxHeight: "calc(100vh - 100px)", overflow: "auto" }} id="detail">
      <div style={{ padding: "20px 22px 0" }}>
        <div className="spread">
          <div>
            <h3>{s.candidate} {s.sample && <span className="sample-tag">Sample</span>}</h3>
            <p className="tiny muted" style={{ marginTop: 2 }}>{ex?.code} · {q?.title} · version {it.variantId?.toUpperCase()} · <a href={learnerHref(s.candidate)} id="learnerlink">Learner profile</a></p>
          </div>
          <div className="row" style={{ gap: 4 }}>
            <a className="btn quiet sm" href={"#/report/" + s.id} title="Printable evidence report (p)">Report</a>
            {issuable(s) && <a className="btn quiet sm" href={"#/credential/" + s.id} title="Shareable verified-understanding credential" id="issuecred">Credential</a>}
            <button className="btn quiet sm" onClick={() => go("review")} aria-label="Close">Close</button>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10, marginTop: 14 }}>
          <Stat k="Written" v={r0(m.written)} />
          <Stat k="Verified" v={r0(m.verified)} strong />
          <Stat k="Confidence" v={m.confidence != null ? Math.round(m.confidence * 100) + "%" : "–"} />
        </div>
        {s.items.length > 1 && (
          <div className="row" style={{ gap: 4, marginTop: 12 }} role="group" aria-label="Question">
            {s.items.map((x, i) => <button key={i} className={"chip " + (i === ii ? "n" : "")} style={{ border: 0, cursor: "pointer", font: "600 12.5px var(--body)" }} aria-pressed={i === ii} onClick={() => setII(i)}>Q{i + 1} · {x.qid.toUpperCase()}{x.variantId.toUpperCase()}{x.pick ? " · adaptive" : ""}</button>)}
          </div>
        )}
        {it.pick && <p className="tiny muted" style={{ marginTop: 6 }}>Chosen by adaptive testing. {it.pick.why}</p>}
        {bias != null && m.verified != null && <p className="tiny" style={{ marginTop: 8, color: "#1E2761" }} id="calsuggest">Calibrated suggestion: <b className="num">{Math.max(0, Math.min(100, Math.round(m.verified + bias)))}</b> (verified {Math.round(m.verified)}, your cohort's faculty offset {bias > 0 ? "+" : ""}{bias}).</p>}
        <RiskLine s={s} />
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
                <p className="mono tiny" style={{ color: "#9a6212", fontWeight: 600 }}>{t.mode === "consistency" ? "Consistency check" : `Follow-up ${i + 1}`} · {concepts.find((c) => c.id === t.conceptId)?.name}{t.level && t.mode !== "consistency" ? ` · ${t.level}` : ""}{t.voice ? " · spoken" : ""}</p>
                <p className="small" style={{ marginTop: 4 }}><b>{t.question}</b></p>
                <p className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{t.reply || <i className="faint">No answer</i>}</p>
                <p className="tiny muted" style={{ marginTop: 6 }}>
                  {t.timedOut ? "Time ran out · " : ""}{t.ms ? fmtMs(t.ms) + " · " : ""}{t.typing?.pastes ? `${t.typing.pastes} paste · ` : ""}
                  {t.judge ? <>Evidence <span className="num">{Math.round(t.judge.evidence * 100)}%</span>{t.judge.consistent === false ? " · inconsistent" : ""} · {t.judge.note}</> : ""}
                </p>
                {t.trustNote && <p className="tiny" style={{ marginTop: 4, color: "#9a6212" }}>{t.trustNote}</p>}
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
        {s.review?.decision && <p className="tiny" style={{ marginTop: 6, color: "#1F7A57" }}>Last decision: {s.review.decision === "viva" ? "in-person viva" : `final mark ${s.review.finalScore}`}{s.review.note ? ` · “${s.review.note}”` : ""}</p>}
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
        <Pilot s={s} />
        <label className="row tiny muted" style={{ marginTop: 10, gap: 8, cursor: "pointer" }}>
          <input type="checkbox" checked={advance} onChange={(e) => { setAdvance(e.target.checked); try { localStorage.setItem("eduease.review.advance", e.target.checked ? "1" : "0"); } catch {} }} />
          After deciding, open the next student waiting for review{next ? ` (${next.s.candidate})` : ""}
        </label>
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
        <Stat k="Characters without typing" v={ty.insertChars ?? 0} />
        <Stat k="Integrity events" v={evs.length} />
      </div>
      <Forensics s={s} it={it} />
      <p className="tiny muted">These are signals for a human to weigh, never an automatic fail.</p>
    </div>
  );
}

function Forensics({ s, it }) {
  const m = sessionMetrics(s);
  const sh = styleShift(it);
  return (
    <div style={{ background: "#FAFBFE", border: "1px solid #E3E7F0", borderRadius: 12, padding: 14 }} id="forensics">
      <h4>Text forensics</h4>
      <p className="small" style={{ marginTop: 6 }}>
        {m.shared ? <>Shared answer: <b className="num">{Math.round(m.shared.sim * 100)}%</b> of three-word phrases match <a href={"#/review/" + m.shared.withId}>{m.shared.with}</a>'s answer to the same question.</> : "Shared answer: no close match with another student's answer to this question."}
      </p>
      {sh ? (
        <>
          <p className="small" style={{ marginTop: 6 }}>Style shift between written answer and own viva replies: <b className="num">{sh.score.toFixed(2)}</b> {sh.flag ? <span className="chip a">above {SHIFT_MIN}</span> : <span className="chip g">typical</span>} <span className="muted">(largest gap: {sh.top})</span></p>
          <table style={{ marginTop: 6 }}>
            <thead><tr><th className="tiny">Feature</th><th className="r tiny">Written</th><th className="r tiny">Replies</th></tr></thead>
            <tbody>{[["Words per sentence", "sentLen", 1], ["Letters per word", "wordLen", 1], ["Vocabulary range", "ttr", 2], ["Long words", "longShare", 0]].map(([l, k, dp]) => <tr key={k}><td className="small">{l}</td><td className="r num">{k === "longShare" ? Math.round(sh.written[k] * 100) + "%" : sh.written[k].toFixed(dp)}</td><td className="r num">{k === "longShare" ? Math.round(sh.replies[k] * 100) + "%" : sh.replies[k].toFixed(dp)}</td></tr>)}</tbody>
          </table>
        </>
      ) : <p className="small muted" style={{ marginTop: 6 }}>Style shift: not enough of the student's own typed or spoken replies to compare (needs about 20 words).</p>}
      <p className="tiny muted" style={{ marginTop: 6 }}>Weak signals: people write more carefully than they speak. Use them to decide whether to ask in person.</p>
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

/* pilot study fields: the gold-standard faculty viva, the study condition and faculty ratings */
function Pilot({ s }) {
  const [open, setOpen] = useState(!!s.pilot);
  const p = s.pilot || {};
  const set = (patch) => db.patchSession(s.id, (x) => { x.pilot = { ...(x.pilot || {}), ...patch }; return x; });
  const rate = (k, v) => db.patchSession(s.id, (x) => { x.review = { ...(x.review || {}), rating: { ...(x.review?.rating || {}), [k]: v } }; return x; });
  return (
    <div style={{ marginTop: 14, borderTop: "1px dashed #CBD2E1", paddingTop: 12 }} id="pilotbox">
      <button className="btn quiet sm" onClick={() => setOpen(!open)} aria-expanded={open} style={{ paddingLeft: 0 }}>{open ? "▾" : "▸"} Pilot study fields</button>
      {open && (
        <div className="stack" style={{ marginTop: 8, gap: 10 }}>
          <p className="tiny muted">For the planned pilot: written test, then AI viva, then a faculty viva. The faculty viva mark is recorded separately and never changes the final mark.</p>
          <div className="grid2" style={{ gap: 10 }}>
            <label className="small">Condition
              <select value={p.condition || ""} onChange={(e) => set({ condition: e.target.value || null })} aria-label="Pilot condition" style={{ marginTop: 4 }}>
                <option value="">Not in the pilot</option>
                {Object.entries(CONDITIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="small">Faculty viva mark (0 to 100)
              <input type="number" min="0" max="100" value={p.facultyViva ?? ""} onChange={(e) => set({ facultyViva: e.target.value === "" ? null : Math.max(0, Math.min(100, Number(e.target.value))) })} aria-label="Faculty viva mark" style={{ marginTop: 4, fontFamily: "var(--mono)" }} />
            </label>
          </div>
          <Rating label="The AI evidence was fair to this student." value={s.review?.rating?.fair} onPick={(v) => rate("fair", v)} name="ffair" />
          <Rating label="The AI evidence was useful for my decision." value={s.review?.rating?.useful} onPick={(v) => rate("useful", v)} name="fuseful" />
          <a className="tiny" href="#/research">Open the pilot study results</a>
        </div>
      )}
    </div>
  );
}

function RiskLine({ s }) {
  const d = useDB();
  const t = riskModel(d.sessions);
  const r = explainRisk(t, s);
  if (!r) return null;
  const tone = r.p >= 0.7 ? "#C4453C" : r.p >= 0.4 ? "#9a6212" : "#1F7A57";
  return (
    <p className="tiny" style={{ marginTop: 8 }} id="riskline">
      <a href="#/lab" style={{ color: tone, fontWeight: 600 }}>AI-assistance risk {Math.round(r.p * 100)}%</a>
      <span className="muted"> · model trained on {t.n} labelled pilot sessions{t.anySample ? " (sample)" : ""}, cross-validated AUC {t.cv.auc.toFixed(2)}{r.top.length ? `. Driven by: ${r.top.map((x) => x.label.toLowerCase()).join(", ")}` : ""}. A signal, not a verdict.</span>
    </p>
  );
}
