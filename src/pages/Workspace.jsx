import { useState } from "react";
import { Confirm, toast } from "../components/ui.jsx";
import { db, useDB, getOrg, setOrg, getAudit, audit } from "../lib/store.js";
import { PLANS, ROLES, usage } from "../lib/plans.js";
import { inr, inrShort } from "../lib/impact.js";
import { learnerKey } from "../lib/learner.js";
import { download, fmtDate } from "../lib/util.js";

export default function Workspace() {
  const d = useDB();
  const org = getOrg();
  const u = usage(d.sessions, org.segment);
  const [name, setName] = useState(org.name);
  const [member, setMember] = useState({ name: "", role: "Faculty" });
  const [ask, setAsk] = useState(null);
  const [erase, setErase] = useState("");
  const learners = [...new Set(d.sessions.filter((s) => !s.sample).map((s) => s.candidate))].sort();
  const old = org.retentionDays ? d.sessions.filter((s) => s.startedAt < Date.now() - org.retentionDays * 86400000) : [];
  const log = getAudit();

  const run = () => {
    if (ask === "retention") { db.replaceAll({ exams: d.exams, sessions: d.sessions.filter((s) => !old.includes(s)) }); audit("Retention applied", `${old.length} sessions older than ${org.retentionDays} days erased`); toast(`Erased ${old.length} old sessions.`); }
    if (ask === "erase") { const k = learnerKey(erase); const n = d.sessions.filter((s) => learnerKey(s.candidate) === k).length; db.replaceAll({ exams: d.exams, sessions: d.sessions.filter((s) => learnerKey(s.candidate) !== k) }); audit("Learner data erased", `${n} sessions`); toast(`Erased ${n} sessions for that learner.`); setErase(""); }
    setAsk(null);
  };

  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <h2>Workspace</h2>
      <p className="muted" style={{ marginTop: 6 }}>Your institution, plan, people, privacy controls and audit trail. In this prototype the workspace lives in this browser.</p>

      <div className="grid2" style={{ marginTop: 20, gap: 18, alignItems: "start" }}>
        <div className="card pad" id="orgcard">
          <h3>Organisation and plan</h3>
          <label className="small" style={{ display: "block", marginTop: 12 }}>Name
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== org.name) { setOrg({ name: name.trim() }); audit("Workspace renamed", name.trim()); } }} aria-label="Organisation name" style={{ marginTop: 4 }} />
          </label>
          <label className="small" style={{ display: "block", marginTop: 12 }}>Plan
            <select value={org.segment} onChange={(e) => { setOrg({ segment: e.target.value }); audit("Plan changed", PLANS[e.target.value].segment); }} aria-label="Plan" style={{ marginTop: 4 }}>
              {Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.segment}: {p.model}</option>)}
            </select>
          </label>
          <p className="small" style={{ marginTop: 8 }}>{u.plan.use}. <b className="num">{inr(u.plan.price)}</b> {u.plan.unit}. <a href="#/pricing">Compare plans</a></p>
        </div>
        <div className="card pad" id="usage">
          <h3>This month</h3>
          <div className="grid3" style={{ marginTop: 12, gap: 10 }}>
            {[["Assessments", u.sessions], ["Active learners", u.learners], ["Credentials issued", u.credentials]].map(([k, v]) => <div key={k}><p className="tiny muted">{k}</p><p className="num" style={{ fontSize: 24, fontWeight: 600 }}>{v}</p></div>)}
          </div>
          {u.plan.seats && <div style={{ marginTop: 10 }}><div className="spread tiny"><span>Licence seats used</span><span className="num">{u.learners} of {u.plan.seats.toLocaleString("en-IN")}</span></div><div className="bar" style={{ marginTop: 4 }}><i style={{ width: `${Math.min(100, (u.learners / u.plan.seats) * 100)}%`, background: "#1E2761" }} /></div></div>}
          <table style={{ marginTop: 12 }}>
            <tbody>
              <tr><td className="small">Plan revenue this month</td><td className="r num">{inrShort(u.revenue)}</td></tr>
              <tr><td className="small">AI inference cost (estimate)</td><td className="r num">{inrShort(u.aiCost)}</td></tr>
              <tr><td className="small"><b>Gross margin</b></td><td className="r num"><b>{u.margin != null ? Math.round(u.margin * 100) + "%" : "–"}</b></td></tr>
            </tbody>
          </table>
          <p className="tiny muted" style={{ marginTop: 6 }}>Real sessions only. Illustrative prices from the project's business model, not a quote.</p>
        </div>
      </div>

      <div className="grid2" style={{ marginTop: 18, gap: 18, alignItems: "start" }}>
        <div className="card pad" id="members">
          <h3>People and roles</h3>
          <table style={{ marginTop: 10 }}>
            <tbody>{org.members.map((m, i) => (
              <tr key={i}><td className="small">{m.name}</td><td><span className="chip n">{m.role}</span></td>
                <td className="r">{org.members.length > 1 && m.role !== "Admin" && <button className="btn quiet sm" onClick={() => { setOrg({ members: org.members.filter((_, j) => j !== i) }); audit("Member removed", m.name); }} aria-label={"Remove " + m.name}>Remove</button>}</td></tr>
            ))}</tbody>
          </table>
          <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: "nowrap" }}>
            <input type="text" value={member.name} onChange={(e) => setMember({ ...member, name: e.target.value })} placeholder="Name" aria-label="New member name" />
            <select value={member.role} onChange={(e) => setMember({ ...member, role: e.target.value })} aria-label="New member role" style={{ width: 140 }}>{Object.keys(ROLES).map((r) => <option key={r}>{r}</option>)}</select>
            <button className="btn ghost sm" disabled={!member.name.trim()} onClick={() => { setOrg({ members: [...org.members, { name: member.name.trim(), role: member.role }] }); audit("Member added", `${member.name.trim()} as ${member.role}`); setMember({ name: "", role: "Faculty" }); }}>Add</button>
          </div>
          <table style={{ marginTop: 14 }} aria-label="What each role can do">
            <tbody>{Object.entries(ROLES).map(([r, can]) => <tr key={r}><td className="small" style={{ width: 90, verticalAlign: "top" }}><b>{r}</b></td><td className="tiny muted">{can.join(" · ")}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="card pad" id="privacy">
          <h3>Privacy and data (DPDP Act, 2023)</h3>
          <ul className="small" style={{ marginTop: 8, paddingLeft: 18 }}>
            <li>No video leaves the student's device; only short event labels with times are kept.</li>
            <li>{d.sessions.filter((s) => s.consentAt).length} sessions have a recorded consent time.</li>
            <li>A human decides every mark; flags never fail a student.</li>
          </ul>
          <label className="small" style={{ display: "block", marginTop: 10 }}>Keep session data for
            <select value={org.retentionDays} onChange={(e) => { setOrg({ retentionDays: Number(e.target.value) }); audit("Retention set", e.target.value === "0" ? "No limit" : e.target.value + " days"); }} aria-label="Retention" style={{ marginTop: 4 }}>
              {[[0, "No limit"], [30, "30 days"], [90, "90 days"], [180, "180 days"], [365, "1 year"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          {org.retentionDays > 0 && <button className="btn ghost sm" style={{ marginTop: 8 }} disabled={!old.length} onClick={() => setAsk("retention")}>Erase {old.length} older session{old.length === 1 ? "" : "s"} now</button>}
          <label className="small" style={{ display: "block", marginTop: 12 }}>Erase one learner's data (right to erasure)
            <span className="row" style={{ gap: 8, marginTop: 4, flexWrap: "nowrap" }}>
              <select value={erase} onChange={(e) => setErase(e.target.value)} aria-label="Learner to erase"><option value="">Choose a learner</option>{learners.map((n) => <option key={n}>{n}</option>)}</select>
              <button className="btn ghost sm" disabled={!erase} onClick={() => setAsk("erase")} style={{ color: "#C4453C" }}>Erase</button>
            </span>
          </label>
          <button className="btn quiet sm" style={{ marginTop: 12, paddingLeft: 0 }} onClick={() => { download("eduease_export.json", JSON.stringify({ exportedAt: new Date().toISOString(), workspace: org, ...db.get() }, null, 2), "application/json"); audit("Data exported", "All exams and sessions"); }}>Export all data (JSON)</button>
        </div>
      </div>

      <div className="card pad" style={{ marginTop: 18 }} id="auditlog">
        <div className="spread"><h3>Audit log</h3><span className="tiny muted">{log.length} entries, newest first</span></div>
        {log.length === 0 ? <p className="small muted" style={{ marginTop: 8 }}>Consequential actions appear here: exams created, marks decided, calibration, credentials, data erased.</p> : (
          <div className="scroll" style={{ maxHeight: 300, marginTop: 8 }}>
            <table><tbody>{log.slice(0, 100).map((e, i) => <tr key={i}><td className="tiny faint num" style={{ whiteSpace: "nowrap" }}>{fmtDate(e.t)}</td><td className="small"><b>{e.action}</b>{e.detail ? <span className="muted"> · {e.detail}</span> : ""}</td><td className="tiny muted">{e.who}</td></tr>)}</tbody></table>
          </div>
        )}
      </div>
      <Confirm open={!!ask} danger title={ask === "erase" ? `Erase all data for ${erase}?` : "Erase old sessions?"} body={ask === "erase" ? "Every session for this learner is removed from this device. It cannot be undone." : `${old.length} sessions older than ${org.retentionDays} days are removed from this device. It cannot be undone.`} yes="Erase" onNo={() => setAsk(null)} onYes={run} />
    </div>
  );
}

export function Pricing() {
  const org = getOrg();
  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <h2>Plans</h2>
      <p className="muted" style={{ marginTop: 6 }}>Priced against faculty time, not software seats: a manual viva costs about 20 minutes of a teacher's time; EduEase costs a few rupees of AI per student.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 16, marginTop: 20 }} id="plans">
        {Object.entries(PLANS).map(([k, p]) => (
          <div key={k} className="card pad" style={{ display: "flex", flexDirection: "column", border: org.segment === k ? "2px solid #1E2761" : undefined }}>
            <p className="tiny muted">{p.model}</p>
            <h3 style={{ marginTop: 4 }}>{p.segment}</h3>
            <p className="num" style={{ fontSize: 28, fontWeight: 700, marginTop: 10 }}>{inrShort(p.price)}</p>
            <p className="tiny muted">{p.unit}</p>
            <p className="small" style={{ marginTop: 10, flex: 1 }}>{p.use}.</p>
            <button className={"btn sm " + (org.segment === k ? "primary" : "ghost")} style={{ marginTop: 12 }} onClick={() => { setOrg({ segment: k }); audit("Plan changed", p.segment); toast(`Workspace plan: ${p.segment}.`); }}>{org.segment === k ? "Current plan" : "Choose"}</button>
          </div>
        ))}
      </div>
      <p className="tiny muted" style={{ marginTop: 14 }}>Illustrative prices for the research project, not a quote. AI interview assessments in India typically sell at ₹500 to ₹2,000 each.</p>
    </div>
  );
}
