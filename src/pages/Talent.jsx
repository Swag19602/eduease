import { useMemo, useState } from "react";
import { toast } from "../components/ui.jsx";
import { useDB, audit } from "../lib/store.js";
import { search } from "../lib/talent.js";
import { learnerHref } from "../lib/learner.js";
import { addSampleCohort, addSamplePilot } from "../lib/seed.js";
import { download } from "../lib/util.js";

const SKEY = "eduease.talent.shortlist";
const EXAMPLES = ["Business analyst: percentages, averages and skewed data", "Strategy consultant: causation, confounders, fair tests", "Data-literate manager: choosing the right measure"];

export default function Talent() {
  const d = useDB();
  const [q, setQ] = useState(EXAMPLES[1]);
  const [onlyClean, setOnlyClean] = useState(false);
  const [list, setList] = useState(() => { try { return JSON.parse(localStorage.getItem(SKEY) || "[]"); } catch { return []; } });
  const res = useMemo(() => search(d, q), [d, q]);
  const rows = res.rows.filter((r) => !onlyClean || r.clean);
  const toggle = (key) => { const n = list.includes(key) ? list.filter((x) => x !== key) : [...list, key]; setList(n); try { localStorage.setItem(SKEY, JSON.stringify(n)); } catch {} };
  const exportCsv = () => {
    const head = ["learner", "fit", "matched_skills", "verified_avg", "credential", "integrity", "sample"];
    const lines = rows.filter((r) => list.includes(r.l.key)).map((r) => [r.l.name, Math.round(r.fit * 100), r.hits.map((h) => `${h.name} ${Math.round(h.p * 100)}%`).join("; "), r.l.verified != null ? Math.round(r.l.verified) : "", r.credential ? "yes" : "no", r.clean ? "clear" : "flags reviewed", r.l.sample ? "yes" : ""]);
    download("eduease_shortlist.csv", [head, ...lines].map((x) => x.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n"));
    audit("Shortlist exported", `${lines.length} learners for: ${q.slice(0, 60)}`);
  };
  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <div className="spread">
        <div>
          <h2>Talent</h2>
          <p className="muted" style={{ marginTop: 6 }}>For placement cells and employers: find students by understanding verified in a viva and confirmed by faculty, not by a written answer anyone could have generated.</p>
        </div>
        {list.length > 0 && <button className="btn ghost" onClick={exportCsv}>Export shortlist ({list.length})</button>}
      </div>
      <div className="card pad" style={{ marginTop: 18 }}>
        <label className="label" htmlFor="talentq">Describe the role or the skills you need</label>
        <input id="talentq" type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example: confounders, causation and fair tests" />
        <div className="row" style={{ marginTop: 10, gap: 6 }}>
          {EXAMPLES.map((x) => <button key={x} className={"chip " + (q === x ? "n" : "")} style={{ border: 0, cursor: "pointer", font: "600 12px var(--body)" }} onClick={() => setQ(x)}>{x.split(":")[0]}</button>)}
          <label className="row tiny" style={{ gap: 6, marginLeft: "auto" }}><input type="checkbox" checked={onlyClean} onChange={(e) => setOnlyClean(e.target.checked)} /> No integrity flags only</label>
        </div>
        <p className="tiny muted" style={{ marginTop: 10 }} id="matched">
          {res.matched.length ? <>Matched skills: {res.matched.map((m) => `${m.name} (${Math.round(m.sim * 100)}%)`).join(", ")}. </> : "No skill in the data matches yet. "}
          Searching {res.pool} learner{res.pool === 1 ? "" : "s"} with a faculty-reviewed result. Ranking: verified mastery of the matched skills, weighted by how well each skill matches, with a bonus for covering all of them.
        </p>
      </div>
      {res.pool === 0 ? (
        <div className="card empty" style={{ marginTop: 18 }}><h3 style={{ color: "var(--ink)" }}>No reviewed learners yet</h3><p style={{ marginTop: 8 }}>Learners appear once faculty review their session.</p><div className="row" style={{ justifyContent: "center", marginTop: 14 }}><button className="btn ghost" onClick={() => { addSampleCohort(); addSamplePilot(); toast("Labelled sample data loaded."); }}>Load labelled sample data</button></div></div>
      ) : (
        <div className="card scroll" style={{ marginTop: 18 }} id="talentlist">
          <table>
            <thead><tr><th>#</th><th>Learner</th><th className="r">Fit</th><th>Verified skills</th><th>Evidence</th><th /></tr></thead>
            <tbody>
              {rows.slice(0, 30).map((r, i) => (
                <tr key={r.l.key}>
                  <td className="num faint">{i + 1}</td>
                  <td><a href={learnerHref(r.l.name)}><b>{r.l.name}</b></a> {r.l.sample && <span className="sample-tag">Sample</span>}</td>
                  <td className="r num"><b>{Math.round(r.fit * 100)}</b></td>
                  <td><div className="row" style={{ gap: 4 }}>{r.hits.slice(0, 3).map((h) => <span key={h.name} className={"chip " + (h.p >= 0.85 ? "g" : h.p >= 0.5 ? "a" : "r")}>{h.name} {Math.round(h.p * 100)}%</span>)}</div></td>
                  <td className="tiny">{r.credential ? <span className="chip g">Credential</span> : null} {r.clean ? <span className="chip">No flags</span> : <span className="chip a">Flags reviewed</span>}</td>
                  <td className="r"><button className={"btn sm " + (list.includes(r.l.key) ? "primary" : "ghost")} onClick={() => toggle(r.l.key)} aria-pressed={list.includes(r.l.key)}>{list.includes(r.l.key) ? "Shortlisted" : "Shortlist"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="tiny muted" style={{ marginTop: 12 }}>Students consent to faculty seeing their results. Sharing with an employer would need their separate consent, which a production version would collect per learner.</p>
    </div>
  );
}
