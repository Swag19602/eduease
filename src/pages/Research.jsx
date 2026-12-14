import { useMemo, useState } from "react";
import { toast } from "../components/ui.jsx";
import { ReviewTabs } from "./Review.jsx";
import { db, useDB } from "../lib/store.js";
import { pilotRows, hypotheses, pilotCsv, BANDS, MIN_N } from "../lib/research.js";
import { addSamplePilot } from "../lib/seed.js";
import { download, fmtMin } from "../lib/util.js";
import { STATEMENTS } from "./Sit.jsx";
const STATEMENT_TEXT = STATEMENTS.map((x) => x[1]);

const STATUS = { supported: ["g", "Supported"], not_supported: ["r", "Not supported"], pending: ["", "Not enough data yet"] };
const f2 = (x) => (x == null ? "–" : x.toFixed(2));
const pc = (x) => (x == null ? "–" : Math.round(x * 100) + "%");

export default function Research() {
  const d = useDB();
  const hasReal = d.sessions.some((s) => s.pilot && !s.sample);
  const [withSample, setWithSample] = useState(!hasReal);
  const rows = useMemo(() => pilotRows(d.sessions, { includeSample: withSample }), [d, withSample]);
  const H = useMemo(() => hypotheses(rows), [rows]);
  const nSample = rows.filter((r) => r.s.sample).length;
  const load = () => { const n = addSamplePilot(); setWithSample(true); toast(n ? `Added ${n} sample pilot participants.` : "The sample pilot is already loaded."); };
  const remove = () => { db.replaceAll({ exams: d.exams, sessions: d.sessions.filter((s) => !(s.sample && s.pilot)) }); toast("Sample pilot removed."); };

  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <div className="spread">
        <div>
          <h2>Review</h2>
          <p className="muted" style={{ marginTop: 6 }}>Pilot study: does the AI viva agree with faculty, and is it fair and fast enough? Computed live from pilot data on this device.</p>
        </div>
        <div className="row">
          <button className="btn ghost" onClick={() => download("eduease_pilot.csv", pilotCsv(rows))} disabled={!rows.length}>Export pilot CSV</button>
        </div>
      </div>
      <div style={{ marginTop: 18 }}><ReviewTabs view="pilot" /></div>

      <div className="card pad" style={{ marginTop: 20 }}>
        <div className="spread">
          <p className="small"><b>Design:</b> written test, then AI viva, then faculty viva. Half the participants are asked to use AI on the written answer. Record each participant's condition and faculty viva mark in the review screen under <i>Pilot study fields</i>.</p>
        </div>
        <div className="row" style={{ marginTop: 12, gap: 10 }}>
          <span className="chip n num" id="pilotn">{rows.length} participant{rows.length === 1 ? "" : "s"}</span>
          {nSample > 0 && <span className="tiny"><span className="sample-tag">Sample</span> <span className="muted">{nSample} are simulated participants, not real people. The AI side runs the real viva planner; understanding, faculty marks and ratings are made up.</span></span>}
          <span style={{ marginLeft: "auto" }} />
          {d.sessions.some((s) => s.sample && s.pilot) ? (
            <>
              {hasReal && <label className="row tiny" style={{ gap: 6 }}><input type="checkbox" checked={withSample} onChange={(e) => setWithSample(e.target.checked)} /> Include sample participants</label>}
              <button className="btn quiet sm" onClick={remove}>Remove sample pilot</button>
            </>
          ) : <button className="btn ghost sm" onClick={load} id="loadpilot">Load sample pilot (30 participants)</button>}
        </div>
      </div>

      <div className="stack" style={{ marginTop: 18 }} id="hypotheses">
        {H.map((h) => <Hyp key={h.id} h={h} />)}
      </div>
      <p className="tiny muted" style={{ marginTop: 14 }}>Confidence intervals are 95% percentile bootstrap (1,000 resamples). Bands use the judges' cut points: verified 70 and above, partly 45 to 69, not verified below 45. Flags are a prompt for review, never an automatic fail.</p>
    </div>
  );
}

function Hyp({ h }) {
  const [tone, label] = STATUS[h.status];
  const min = MIN_N[h.id.toLowerCase()];
  return (
    <div className="card pad" data-h={h.id}>
      <div className="spread">
        <h3><span style={{ color: "#C4453C" }}>{h.id}</span> {h.claim}</h3>
        <span className={"chip " + tone} data-status={h.status}>{label}{h.status === "pending" ? ` (n = ${h.n}, needs ${min})` : ""}</span>
      </div>
      <div style={{ marginTop: 12 }}>
        {h.id === "H1" && (
          <div className="grid2" style={{ gap: 18, alignItems: "start" }}>
            <div>
              <Big v={f2(h.value)} k="Quadratic weighted κ" sub={h.ci ? `95% CI ${f2(h.ci[0])} to ${f2(h.ci[1])} · target 0.60` : "target 0.60"} />
              <p className="small muted" style={{ marginTop: 8 }}>Exact agreement on the band: {pc(h.agree)} of {h.n}.</p>
            </div>
            {h.n > 0 && (
              <table aria-label="Agreement matrix">
                <thead><tr><th className="tiny">AI ↓ · Faculty →</th>{BANDS.map((b) => <th key={b} className="r tiny">{b}</th>)}</tr></thead>
                <tbody>{h.matrix.map((r, i) => <tr key={i}><td className="small">{BANDS[i]}</td>{r.map((v, j) => <td key={j} className="r num" style={{ background: i === j ? "#E7F3EC" : v ? "#FBF1E1" : undefined }}>{v}</td>)}</tr>)}</tbody>
              </table>
            )}
          </div>
        )}
        {h.id === "H2" && (
          <div className="grid3" style={{ gap: 14 }}>
            <Big v={f2(h.rv)} k="r: verified vs faculty viva" />
            <Big v={f2(h.rw)} k="r: written vs faculty viva" />
            <Big v={h.value == null ? "–" : (h.value > 0 ? "+" : "") + h.value.toFixed(2)} k="Difference" sub={h.ci ? `95% CI ${f2(h.ci[0])} to ${f2(h.ci[1])}${h.weak ? ", includes 0" : ""}` : ""} />
          </div>
        )}
        {h.id === "H3" && (
          <div className="grid3" style={{ gap: 14 }}>
            <Big v={pc(h.value)} k="AI-assisted answers flagged" sub={`${h.n} AI-assisted · target 70%`} />
            <Big v={pc(h.falseAlarm)} k="Own-work answers flagged" sub={`${h.nHonest} own work · lower is better`} />
            <p className="small muted">Flagged means a red flag on the review screen, for example written score not backed by the viva, several pastes, a phone or drift at the consistency check. A low mark on its own is not a flag.</p>
          </div>
        )}
        {h.id === "H4" && (
          <div className="grid3" style={{ gap: 14 }}>
            <Big v={f2(h.parts.studentFair)} k="Students: fair" sub={`${h.nStudents} responses`} />
            <Big v={f2(h.parts.studentUseful)} k="Students: useful" />
            <Big v={`${f2(h.parts.facultyFair)} / ${f2(h.parts.facultyUseful)}`} k="Faculty: fair / useful" sub={`${h.nFaculty} ratings · target 3.5 each`} />
          </div>
        )}
        {h.id === "H4" && h.statements.some((x) => x.n) && (
          <table style={{ marginTop: 12 }} aria-label="Feedback statements">
            <thead><tr><th className="tiny">Student statement</th><th className="r tiny">n</th><th className="r tiny">Mean</th><th className="r tiny">SD</th></tr></thead>
            <tbody>{h.statements.map((x, i) => <tr key={x.key}><td className="small">f{i + 1}. {STATEMENT_TEXT[i]}</td><td className="r num">{x.n}</td><td className="r num">{f2(x.mean)}</td><td className="r num">{f2(x.sd)}</td></tr>)}</tbody>
          </table>
        )}
        {h.id === "H5" && (
          <div className="grid3" style={{ gap: 14 }}>
            <Big v={h.value != null ? fmtMin(h.value) : "–"} k="Median review time" sub="target under 5 min" />
            <Big v={pc(h.under)} k="Reviews under 5 minutes" sub={`${h.n} reviews`} />
            <p className="small muted">Measured by the review screen's own timer, from opening a student to saving the decision.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Big({ v, k, sub }) {
  return <div><p className="small muted">{k}</p><p className="num" style={{ fontSize: 28, fontWeight: 600, marginTop: 2 }}>{v}</p>{sub && <p className="tiny muted">{sub}</p>}</div>;
}
