import { useMemo, useState } from "react";
import { Meter } from "../components/ui.jsx";
import { ReviewTabs } from "./Review.jsx";
import { useDB } from "../lib/store.js";
import { learnerList, learnerModel, learnerHref, STATE_LABEL, DECAY } from "../lib/learner.js";
import { addSampleCohort } from "../lib/seed.js";
import { fmtDate, go } from "../lib/util.js";

const r0 = (x) => (x == null ? "–" : Math.round(x));
const abil = (a) => (a ? `${a.theta >= 0 ? "+" : ""}${a.theta.toFixed(2)}` : "–");

export default function Learners({ id }) {
  const d = useDB();
  const list = useMemo(() => learnerList(d), [d]);
  const [q, setQ] = useState("");
  if (id) return <Profile key={id} id={decodeURIComponent(id)} d={d} />;
  const rows = list.filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <h2>Review</h2>
      <p className="muted" style={{ marginTop: 6 }}>Learner model: each student's mastery map, built from every viva on this device.</p>
      <div style={{ marginTop: 18 }}><ReviewTabs view="learners" /></div>
      {list.length === 0 ? (
        <div className="card empty" style={{ marginTop: 20 }}>
          <h3 style={{ color: "var(--ink)" }}>No learners yet</h3>
          <p style={{ marginTop: 8 }}>A learner appears here after their first finished session.</p>
          <div className="row" style={{ justifyContent: "center", marginTop: 16 }}><button className="btn ghost" onClick={addSampleCohort}>Load sample cohort</button></div>
        </div>
      ) : (
        <div className="card scroll" style={{ marginTop: 20 }} id="learnerlist">
          <div style={{ padding: "12px 12px 4px" }}><input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a learner" aria-label="Find a learner" style={{ maxWidth: 240, minHeight: 36, padding: "6px 12px", fontSize: 14 }} /></div>
          <table>
            <thead><tr><th>Learner</th><th className="r">Sessions</th><th className="r">Verified</th><th className="r">Ability θ</th><th>Weakest concept</th><th>Mastery map</th></tr></thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.key} className="click" onClick={() => go(learnerHref(l.name).slice(2))}>
                  <td><b>{l.name}</b> {l.sample && <span className="sample-tag">Sample</span>}<div className="tiny faint">Last seen {fmtDate(l.last)}</div></td>
                  <td className="r num">{l.sessions.length}</td>
                  <td className="r num">{r0(l.verified)}</td>
                  <td className="r num">{abil(l.ability)}</td>
                  <td className="small">{l.map[0] ? <><span className={"chip " + STATE_LABEL[l.map[0].state][0]}>{STATE_LABEL[l.map[0].state][1]}</span> {l.map[0].name}</> : "–"}</td>
                  <td><Dots map={l.map} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Dots({ map }) {
  const col = { secure: "#1F7A57", developing: "#E8A33D", shaky: "#E8A33D", gap: "#C4453C" };
  return <span className="row" style={{ gap: 3 }} aria-label={map.map((c) => `${c.name}: ${STATE_LABEL[c.state][1]}`).join(", ")}>{map.map((c) => <i key={c.name} title={`${c.name}: ${Math.round(c.p * 100)}%`} style={{ width: 12, height: 12, borderRadius: 3, background: col[c.state], opacity: c.state === "shaky" ? 0.55 : 1, display: "inline-block" }} />)}</span>;
}

function Profile({ id, d }) {
  const l = useMemo(() => learnerModel(id, d), [id, d]);
  if (!l.sessions.length) return <div className="wrap section"><div className="card empty"><h3>No finished sessions for this learner on this device</h3><p style={{ marginTop: 8 }}><a href="#/learners">All learners</a></p></div></div>;
  return (
    <div className="wrap section" style={{ paddingTop: 28 }} id="profile">
      <a className="small" href="#/learners">← All learners</a>
      <div className="spread" style={{ marginTop: 8 }}>
        <div>
          <h2>{l.name} {l.sample && <span className="sample-tag">Sample</span>}</h2>
          <p className="muted" style={{ marginTop: 6 }}>Learner model from {l.sessions.length} session{l.sessions.length === 1 ? "" : "s"}. Older sessions count for less ({Math.round(DECAY * 100)}% per session back).</p>
        </div>
      </div>
      <div className="grid3" style={{ marginTop: 18 }}>
        <div className="card kpi"><p className="small muted">Average verified</p><p className="v">{r0(l.verified)}</p><p className="d">written {r0(l.written)}</p></div>
        <div className="card kpi"><p className="small muted">Ability θ (IRT)</p><p className="v" id="theta">{abil(l.ability)}</p><p className="d">{l.ability ? `±${l.ability.se.toFixed(2)}, 0 is the cohort average` : "no marked answers yet"}</p></div>
        <div className="card kpi"><p className="small muted">Integrity history</p><p className="v" style={{ color: l.flagged ? "#C4453C" : "#1F7A57" }}>{l.flagged ? `${l.flagged} flagged` : "Clear"}</p><p className="d">across all sessions</p></div>
      </div>
      <div className="grid2" style={{ marginTop: 18, alignItems: "start", gap: 18 }}>
        <div className="card pad">
          <h3>Mastery map</h3>
          <p className="tiny muted" style={{ marginTop: 4 }}>Chance the student understands each concept, pooled across vivas. Weakest first.</p>
          <div className="stack" style={{ marginTop: 12 }} id="masterymap">
            {l.map.map((c) => (
              <div key={c.name}>
                <Meter value={c.p} tone={c.state === "secure" ? "g" : c.state === "gap" ? "r" : "a"} label={<>{c.name} <span className={"chip " + STATE_LABEL[c.state][0]} style={{ marginLeft: 4 }}>{STATE_LABEL[c.state][1]}</span></>} right={Math.round(c.p * 100) + "%"} />
                <p className="tiny faint" style={{ marginTop: 2 }}>{c.sessions} viva{c.sessions === 1 ? "" : "s"} · mastery {Math.round(c.m * 100)}%{c.trend != null ? ` · ${c.trend >= 0 ? "up" : "down"} ${Math.abs(Math.round(c.trend * 100))} points since the first` : ""} · next viva starts at {c.level}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="stack">
          <div className="card pad" id="studyplan">
            <h3>What to work on next</h3>
            {l.plan.length === 0 ? <p className="small" style={{ marginTop: 8, color: "#1F7A57" }}>Every concept seen so far is secure. Move on to new material or transfer questions.</p> : (
              <ol className="stack" style={{ marginTop: 10, paddingLeft: 18, gap: 10 }}>
                {l.plan.map((p) => <li key={p.concept} className="small"><b>{p.concept}.</b> {p.why} {p.action} <span className="faint">Start the next viva at {p.start}.</span></li>)}
              </ol>
            )}
          </div>
          <div className="card pad">
            <h3>Sessions</h3>
            <table style={{ marginTop: 8 }}>
              <thead><tr><th>When</th><th className="r">Written</th><th className="r">Verified</th><th>Flags</th></tr></thead>
              <tbody>
                {l.sessions.map((s, i) => (
                  <tr key={s.id} className="click" onClick={() => go("review/" + s.id)}>
                    <td className="small">{fmtDate(s.startedAt)}</td>
                    <td className="r num">{r0(l.metrics[i].written)}</td>
                    <td className="r num">{r0(l.metrics[i].verified)}</td>
                    <td>{l.metrics[i].flags.length ? <span className={"chip " + l.metrics[i].flags[0].tone}>{l.metrics[i].flags[0].text}</span> : <span className="chip g">Clear</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
