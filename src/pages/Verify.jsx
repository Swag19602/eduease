import { useEffect, useState } from "react";
import { Logo, QR, Spinner, toast } from "../components/ui.jsx";
import { db, useDB, audit } from "../lib/store.js";
import { check, credentialLink, issuable } from "../lib/credential.js";

// #/credential/:sessionId issues (builds the link and opens it); #/verify/:record.fingerprint shows and checks it.
export function Issue({ id }) {
  const d = useDB();
  const s = d.sessions.find((x) => x.id === id);
  const ex = s && d.exams.find((e) => e.id === s.examId);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!s) return;
    if (!issuable(s)) { setErr("A credential can be issued only after a faculty member approves or sets the final mark."); return; }
    credentialLink(s, ex).then(({ hash }) => {
      if (!s.credentialAt) { audit("Credential issued", s.candidate); } if (!s.credentialAt) db.patchSession(s.id, (x) => { x.credentialAt = Date.now(); return x; });
      location.replace("#/" + hash);
    }).catch(() => setErr("This browser could not compute the fingerprint. Open the site over HTTPS."));
  }, [s?.id]); // eslint-disable-line
  if (!s) return <div className="wrap section"><div className="card empty"><h3>Session not found on this device</h3></div></div>;
  return <div className="wrap section"><div className="card empty">{err ? <><h3>Not ready to issue</h3><p style={{ marginTop: 8 }}>{err}</p><p style={{ marginTop: 8 }}><a href={"#/review/" + s.id}>Back to the review</a></p></> : <p><Spinner dark /> Issuing…</p>}</div></div>;
}

export default function Verify({ param }) {
  const d = useDB();
  const [r, setR] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { check(param).then(setR).catch(() => setR({ state: "invalid" })); }, [param]);
  if (!r) return <div className="wrap section"><p><Spinner dark /> Checking…</p></div>;
  if (r.state === "invalid") return <div className="wrap section"><div className="card empty" id="verifystate" data-state="invalid"><h3>This is not a readable EduEase credential</h3><p style={{ marginTop: 8 }}>The link may be cut short. Ask for it again.</p></div></div>;
  const c = r.rec;
  const local = d.sessions.find((s) => s.id === c.id);
  const matchesLocal = local ? local.review?.finalScore === c.final && local.candidate === c.name : null;
  const url = location.href;
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); toast("Credential link copied."); setTimeout(() => setCopied(false), 1500); } catch {} };
  const ok = r.state === "intact";

  return (
    <div className="wrap section" style={{ maxWidth: 860 }}>
      <div className={"note " + (ok ? "green" : "")} style={{ marginBottom: 16, background: ok ? undefined : "#FBEAE8", borderColor: ok ? undefined : "#E9B4AE" }} id="verifystate" data-state={r.state}>
        <div>
          <b>{ok ? "Intact." : "Altered."}</b> {ok ? <>The record matches its fingerprint <span className="num">{r.fp}</span>, so it has not been edited since it was issued.</> : <>The record does not match its fingerprint (expected <span className="num">{r.fp}</span>, the link says <span className="num">{r.given}</span>). Something in it was changed.</>}
          {matchesLocal != null && <> {matchesLocal ? "It also matches the original record on this device." : "It does not match the record on this device."}</>}
        </div>
      </div>
      <div className="card" style={{ padding: "clamp(22px,4vw,40px)", position: "relative", overflow: "hidden" }} id="certificate">
        {c.sample && <span className="sample-tag" style={{ position: "absolute", top: 16, right: 16 }}>Sample, not a real result</span>}
        <div className="row" style={{ gap: 10 }}><Logo size={28} /><b>EduEase</b><span className="tiny muted">Verified understanding record</span></div>
        <h1 style={{ marginTop: 18, fontSize: "clamp(28px,4vw,40px)" }}>{c.name}</h1>
        <p className="muted" style={{ marginTop: 6 }}>{c.exam}{c.level ? ` · ${c.level}` : ""} · {c.code} · {c.date}</p>
        <div className="grid3" style={{ marginTop: 20, gap: 12 }}>
          {[["Final mark", c.final, "set by faculty"], ["Verified by viva", c.verified ?? "–", `after ${c.followups} follow-up${c.followups === 1 ? "" : "s"}`], ["Written answer", c.written ?? "–", "the answer alone"]].map(([k, v, s2], i) => (
            <div key={k} style={{ background: i === 0 ? "#1E2761" : "#F5F6FA", color: i === 0 ? "#fff" : "var(--ink)", borderRadius: 12, padding: "12px 14px" }}><p className="tiny" style={{ opacity: 0.75 }}>{k}</p><p className="num" style={{ fontSize: 28, fontWeight: 600 }}>{v}</p><p className="tiny" style={{ opacity: 0.7 }}>{s2}</p></div>
          ))}
        </div>
        {c.concepts?.length > 0 && (
          <>
            <h4 style={{ marginTop: 20 }}>Understanding shown in the viva</h4>
            <div className="row" style={{ gap: 6, marginTop: 8 }}>{c.concepts.map(([n, p]) => <span key={n} className={"chip " + (p >= 85 ? "g" : p >= 50 ? "a" : "r")}>{n} · {p}%</span>)}</div>
          </>
        )}
        <div className="spread" style={{ marginTop: 22, alignItems: "flex-end" }}>
          <p className="tiny muted" style={{ maxWidth: 520 }}>The student wrote an answer, then explained it in an adaptive AI viva watched by an on-device invigilator ({c.integrity}). Two AI judges marked it and a faculty member {c.decision === "approve" ? "approved the verified mark" : "set the final mark"}. Fingerprint <span className="num">{r.fp}</span>.</p>
          <div style={{ background: "#fff", padding: 6, borderRadius: 8, border: "1px solid #E3E7F0" }}><QR text={url} size={110} /></div>
        </div>
      </div>
      <div className="row noprint" style={{ marginTop: 16 }}>
        <button className="btn primary" onClick={copy}>{copied ? "Copied" : "Copy link to share"}</button>
        <button className="btn ghost" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <p className="tiny muted noprint" style={{ marginTop: 12 }}>How this check works: the whole record is inside the link, with a SHA-256 fingerprint. Editing the link breaks the fingerprint. It is tamper-evident, not a signed credential, so confirm important results with the institution. A production version would sign records on the institution's server.</p>
    </div>
  );
}
