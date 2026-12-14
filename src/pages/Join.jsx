import { useState } from "react";
import CameraPanel from "../components/CameraPanel.jsx";
import { db, useDB } from "../lib/store.js";
import { addSampleExam } from "../lib/seed.js";
import { go, uid } from "../lib/util.js";

export default function Join({ code }) {
  const d = useDB();
  const [input, setInput] = useState(code || "");
  const ex = code ? db.examByCode(code) : null;

  if (!code) {
    return (
      <div className="wrap section" style={{ maxWidth: 640 }}>
        <h2>Take an exam</h2>
        <p className="muted" style={{ marginTop: 6 }}>Enter the code your examiner shared.</p>
        <form className="card pad" style={{ marginTop: 18 }} onSubmit={(e) => { e.preventDefault(); if (input.trim()) go("join/" + input.trim().toUpperCase()); }}>
          <label className="label" htmlFor="code">Exam code</label>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input id="code" type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="EDU-K4821" autoCapitalize="characters" style={{ fontFamily: "var(--mono)", textTransform: "uppercase" }} />
            <button className="btn primary" type="submit">Continue</button>
          </div>
        </form>
        {d.exams.length > 0 && (
          <div className="card pad" style={{ marginTop: 16 }}>
            <h4>Exams on this device</h4>
            <div className="stack" style={{ marginTop: 10 }}>
              {d.exams.map((e) => (
                <a key={e.id} href={"#/join/" + e.code} className="spread" style={{ textDecoration: "none", color: "inherit", padding: "10px 12px", border: "1px solid #E3E7F0", borderRadius: 10 }}>
                  <span><b>{e.title}</b> {e.sample && <span className="sample-tag">Sample</span>}</span>
                  <span className="num muted">{e.code}</span>
                </a>
              ))}
            </div>
          </div>
        )}
        <p className="small muted" style={{ marginTop: 16 }}>No code? <button className="btn quiet sm" onClick={() => go("join/" + addSampleExam().code)}>Try the sample exam</button></p>
      </div>
    );
  }

  if (!ex) {
    return (
      <div className="wrap section" style={{ maxWidth: 640 }}>
        <div className="card pad">
          <h3>Exam {code} is not on this device</h3>
          <p className="muted" style={{ marginTop: 8 }}>In this prototype, an exam lives on the device where it was set up, so a phone cannot open an exam made on the stand's laptop. You can still try the full student experience with the sample exam.</p>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn primary" onClick={() => go("join/" + addSampleExam().code)}>Try the sample exam</button>
            <a className="btn ghost" href="#/join">Enter another code</a>
          </div>
        </div>
      </div>
    );
  }
  return <Lobby ex={ex} />;
}

function Lobby({ ex }) {
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [extra, setExtra] = useState(false);
  const [cam, setCam] = useState({ status: "idle", faces: 0 });
  const [step, setStep] = useState(1);
  const inv = ex.settings.invigilator;
  const camOk = cam.status === "watching" && cam.faces === 1;
  const camUnavailable = ["denied", "nomodel"].includes(cam.status);

  const start = () => {
    const n = db.sessions().filter((s) => s.examId === ex.id).length;
    const combos = [];
    const maxV = Math.max(...ex.questions.map((q) => q.variants.length));
    for (let v = 0; v < maxV; v++) ex.questions.forEach((q) => { if (q.variants[v]) combos.push([q, q.variants[v]]); });
    const per = Math.max(1, Math.min(ex.settings.perStudent || 1, ex.questions.length));
    const items = [];
    // adaptive testing: the first question by rotation, each later one chosen from the answers so far
    const adaptive = per > 1 && ex.settings.adaptive !== false;
    for (let i = 0; i < (adaptive ? 1 : per); i++) {
      const [q, v] = combos[(n * per + i) % combos.length];
      items.push({ qid: q.id, variantId: v.id, variantText: v.text, status: "write" });
    }
    const s = {
      id: uid("ss_"), examId: ex.id, candidate: name.trim() || `Candidate ${String(n + 1).padStart(3, "0")}`,
      startedAt: Date.now(), consentAt: Date.now(), status: "in_progress", items, plan: { total: per, adaptive }, accommodation: extra ? { extraTime: 1.5 } : null, invig: { events: [], camera: inv ? cam.status : "off" }, review: null,
    };
    db.saveSession(s);
    go("sit/" + s.id);
  };

  return (
    <div className="wrap section" style={{ maxWidth: 880 }}>
      <p className="num small muted">{ex.code}</p>
      <h2 style={{ marginTop: 4 }}>{ex.title}</h2>
      <p className="muted" style={{ marginTop: 6 }}>You will get your own version of the question. After your written answer, EduEase asks up to {ex.settings.followupsMax} short follow-up questions, {ex.settings.seconds} seconds each.</p>

      {step === 1 && (
        <div className="card pad rise" style={{ marginTop: 20 }}>
          <label className="label" htmlFor="nm">Your name or roll number</label>
          <input id="nm" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional for this demo" />
          <div className="divider" />
          <h4>Before you start</h4>
          <ul className="small" style={{ margin: "10px 0 0", paddingLeft: 20, lineHeight: 1.7 }}>
            {inv && <li>Your camera checks for a face, another person or a phone. This runs on this device; no video is stored or sent.</li>}
            <li>Pasting text and leaving the exam tab are recorded for the examiner.</li>
            <li>Your answers are sent to an AI model to write follow-up questions and suggest marks. A faculty member makes the final decision.</li>
            <li>Results are saved on this device only.</li>
          </ul>
          <label className="row" style={{ marginTop: 16, gap: 10, cursor: "pointer", flexWrap: "nowrap" }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 22, height: 22, flex: "none" }} />
            <span>I understand and agree to take part.</span>
          </label>
          <label className="small" style={{ display: "block", marginTop: 14 }}>Time for each follow-up
            <select value={extra ? "1.5" : "1"} onChange={(e) => setExtra(e.target.value === "1.5")} aria-label="Time for each follow-up" style={{ marginTop: 4, maxWidth: 420 }}>
              <option value="1">Standard: {ex.settings.seconds} seconds</option>
              <option value="1.5">Approved accommodation: {Math.round(ex.settings.seconds * 1.5)} seconds (1.5×)</option>
            </select>
          </label>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
            <button className="btn primary lg" disabled={!agree} onClick={() => (inv ? setStep(2) : start())}>{inv ? "Next: camera check" : "Start exam"}</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="rise" style={{ marginTop: 20, display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 20, alignItems: "start" }} id="camgrid">
          <CameraPanel active onChange={setCam} showLog={false} />
          <div className="card pad">
            <h3>Camera check</h3>
            <ul style={{ listStyle: "none", padding: 0, margin: "14px 0 0" }} className="stack">
              <Check ok={["loading", "watching", "nomodel"].includes(cam.status)} text="Camera is on" />
              <Check ok={cam.status === "watching"} text="On-device checks are running" />
              <Check ok={camOk} text="Exactly one face in view" />
              <Check ok={cam.status === "watching" && cam.light != null && !cam.dark} text="Enough light on your face" />
              <Check ok={camOk && !cam.partial} text="Face fully in frame, not too far back" />
              <Check ok={camOk && cam.calibrated} text="Looking straight at the screen (calibrated)" />
            </ul>
            {cam.status === "watching" && (cam.dark || cam.partial) && <p className="tiny muted" style={{ marginTop: 12 }}>{cam.dark ? "Face a window or a lamp, and check nothing covers the camera." : "Sit a little closer and keep your whole face inside the picture."} These are tips; only one face in view is required to start.</p>}
            {camUnavailable && <div className="note amber small" style={{ marginTop: 14 }}>{cam.error || "Camera checks are unavailable."} You can continue; the examiner will see that the camera was off.</div>}
            <div className="row" style={{ marginTop: 20, justifyContent: "space-between" }}>
              <button className="btn ghost" onClick={() => setStep(1)}>Back</button>
              <button className="btn primary lg" disabled={!camOk && !camUnavailable} onClick={start}>Start exam</button>
            </div>
          </div>
          <style>{`@media(max-width:760px){#camgrid{grid-template-columns:minmax(0,1fr)!important}}`}</style>
        </div>
      )}
    </div>
  );
}

function Check({ ok, text }) {
  return (
    <li className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
      <span style={{ width: 24, height: 24, borderRadius: 99, flex: "none", display: "grid", placeItems: "center", background: ok ? "#E4F3EC" : "#F5F6FA", color: ok ? "#1F7A57" : "#8B94AD", fontWeight: 700, fontSize: 13 }}>{ok ? "✓" : "·"}</span>
      <span style={{ color: ok ? "var(--ink)" : "var(--muted)" }}>{text}</span>
    </li>
  );
}
