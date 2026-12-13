import { useRef, useState } from "react";
import { Confirm, Spinner } from "../components/ui.jsx";
import { testKey } from "../lib/ai.js";
import { selfTest } from "../lib/invigilator.js";
import { db, getKey, getSettings, keyHint, setKey, setSettings, siteName, useDB } from "../lib/store.js";
import { addSampleCohort, addSampleExam } from "../lib/seed.js";
import { download } from "../lib/util.js";

const MODELS = ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash"];

export default function Settings() {
  useDB();
  const s = getSettings();
  const has = !!getKey();
  const [key, setK] = useState("");
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  const file = useRef(null);
  const [msg, setMsg] = useState("");

  // saving also tests the key straight away, so a bad paste shows up here and not halfway through an exam
  const save = (raw = key) => {
    const k = String(raw || "").trim();
    if (!k) return;
    setKey(k); setK(""); setTest(null);
    if (s.offline) setSettings({ offline: false }); // a freshly saved key means "use it"
    setTimeout(runTest, 0);
  };
  const runTest = async () => {
    setBusy(true); setTest(null);
    try {
      const order = [s.model, ...MODELS.filter((m) => m !== s.model)].filter(Boolean);
      const r = await testKey(order);
      setSettings({ model: r.model, judgeModel: r.judgeModel });
      setTest({ ok: true, text: r.model === r.judgeModel ? `Connected. Using ${r.model} for questions and both judges.` : `Connected. Using ${r.model} for questions and Judge A, ${r.judgeModel} for Judge B.` });
    }
    catch (e) { setTest({ ok: false, text: e.message, detail: e.detail }); }
    setBusy(false);
  };
  const exp = () => download("eduease_backup.json", JSON.stringify(db.get(), null, 2), "application/json");
  const imp = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const d = JSON.parse(await f.text()); if (!Array.isArray(d.exams) || !Array.isArray(d.sessions)) throw 0; db.replaceAll(d); setMsg(`Imported ${d.exams.length} exams and ${d.sessions.length} sessions.`); }
    catch { setMsg("That file is not an EduEase backup."); }
    e.target.value = "";
  };

  return (
    <div className="wrap section" style={{ maxWidth: 820 }}>
      <h2>Settings</h2>
      <p className="muted" style={{ marginTop: 6 }}>These apply to this browser only.</p>

      <div className="card pad" style={{ marginTop: 20 }}>
        <div className="spread">
          <h3>Gemini connection</h3>
          <span className={"chip " + (has ? "g" : "a")} id="keystate">{has ? `Key ${keyHint()} saved` : "No key in this browser"}</span>
        </div>
        <p className="small muted" style={{ marginTop: 6 }}>Create a key in Google AI Studio with your own Google account and paste it here. It is saved in this browser for <b className="mono">{siteName()}</b> and sent only to Google's Gemini API. Another address (such as a local preview) or another browser keeps its own key.</p>
        <form className="row" style={{ marginTop: 14, flexWrap: "nowrap" }} onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input type="password" value={key} onChange={(e) => setK(e.target.value)} onPaste={(e) => { const t = e.clipboardData?.getData("text"); if (t && t.trim().length > 20) { e.preventDefault(); save(t); } }}
            placeholder={has ? "Paste a new key to replace the saved one" : "Paste your Gemini API key"} aria-label="Gemini API key" autoComplete="off" spellCheck={false} />
          <button className="btn primary" type="submit" disabled={!key.trim()}>Save</button>
        </form>
        {key.trim() && <p className="hint" style={{ color: "#9a6212" }} id="keyunsaved">Not saved yet. Press Save or Enter.</p>}
        {has && s.offline && <div className="note amber small" style={{ marginTop: 12 }}><div style={{ flex: 1 }}>A key is saved, but <b>offline demo mode</b> is on, so the app is not using it.</div><button className="btn sm ghost" onClick={() => setSettings({ offline: false })}>Use the key</button></div>}
        <div className="grid2" style={{ marginTop: 16 }}>
          <div>
            <label className="label" htmlFor="m1">Model for questions and Judge A</label>
            <ModelPick id="m1" value={s.model} onChange={(v) => setSettings({ model: v })} />
          </div>
          <div>
            <label className="label" htmlFor="m2">Model for Judge B</label>
            <ModelPick id="m2" value={s.judgeModel} onChange={(v) => setSettings({ judgeModel: v })} />
            <p className="hint">A different model makes the two judges more independent.</p>
          </div>
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn ghost" onClick={runTest} disabled={!has || busy}>{busy ? <><Spinner dark /> Testing…</> : "Test connection"}</button>
          {has && <button className="btn quiet sm" style={{ color: "#C4453C" }} onClick={() => { setKey(""); setTest(null); }}>Remove key</button>}
        </div>
        {test && <div className={"note " + (test.ok ? "green" : "red")} style={{ marginTop: 12 }}><div><b>{test.text}</b>{test.detail && <div className="tiny" style={{ marginTop: 4 }}>{String(test.detail).slice(0, 200)}</div>}</div></div>}
        <div className="note small" style={{ marginTop: 14 }}>For the stand: in Google Cloud, restrict this key to your site's address and set a low quota, so a copied key is useless elsewhere.</div>
      </div>

      <InvigilatorCheck />

      <div className="card pad" style={{ marginTop: 16 }}>
        <h3>Demo behaviour</h3>
        <div className="stack" style={{ marginTop: 12 }}>
          <Toggle on={s.offline} onChange={(v) => setSettings({ offline: v })} title="Offline demo mode" body="Use the built-in sample bank, pre-written follow-ups and keyword scoring, even if a key is saved. Clearly labelled on every screen." />
          <Toggle on={s.showMeter} onChange={(v) => setSettings({ showMeter: v })} title="Show the examiner view during the viva" body="Shows the live confidence line and the planner's reasoning beside the student's screen. Useful at the stand; off for a real exam." />
        </div>
      </div>

      <div className="card pad" style={{ marginTop: 16 }}>
        <h3>Data on this device</h3>
        <p className="small muted" style={{ marginTop: 6 }}>Exams and results are stored in this browser. Export a backup before clearing browser data.</p>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn ghost" onClick={() => { addSampleExam(); setMsg("Sample exam added."); }}>Add sample exam</button>
          <button className="btn ghost" onClick={() => { addSampleCohort(); setMsg("Sample cohort added, labelled as sample."); }}>Add sample cohort</button>
          <button className="btn ghost" onClick={() => { db.removeSamples(); setMsg("Sample data removed."); }}>Remove sample data</button>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn ghost" onClick={exp}>Export backup</button>
          <button className="btn ghost" onClick={() => file.current?.click()}>Import backup</button>
          <input ref={file} type="file" accept="application/json" onChange={imp} style={{ display: "none" }} />
          <button className="btn danger" onClick={() => setConfirm("clear")}>Clear everything</button>
        </div>
        {msg && <p className="small" style={{ marginTop: 10, color: "#1F7A57" }}>{msg}</p>}
      </div>
      <Confirm open={confirm === "clear"} danger title="Clear all exams and results?" body="This deletes every exam and session stored in this browser. Export a backup first if you need them. The Gemini key stays." yes="Clear everything" onNo={() => setConfirm("")} onYes={() => { db.clearAll(); setConfirm(""); setMsg("Cleared."); }} />
    </div>
  );
}

function InvigilatorCheck() {
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setR(null);
    try { const x = await selfTest(); setR({ ok: true, text: `Detection models loaded in ${(x.loadMs / 1000).toFixed(1)} s from ${x.source}. Face and object detectors ran on a blank test frame (${x.faces} faces, ${x.phones} phones, as expected). Eye and mouth checks: ${x.eyes ? "ready" : "not available, the other checks still run"}.` }); }
    catch (e) { setR({ ok: false, text: "The detection models did not load: " + (e?.message || String(e)).slice(0, 160) }); }
    setBusy(false);
  };
  return (
    <div className="card pad" style={{ marginTop: 16 }}>
      <h3>AI invigilator check</h3>
      <p className="small muted" style={{ marginTop: 6 }}>Loads the on-device face, object (phone, notes, second device) and eye and mouth models and runs them once on a blank test image. The camera is not used.</p>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn ghost" onClick={run} disabled={busy} id="invcheck">{busy ? <><Spinner dark /> Checking…</> : "Check on-device detection"}</button>
      </div>
      {r && <div className={"note " + (r.ok ? "green" : "red")} style={{ marginTop: 12 }} id="invresult"><b>{r.text}</b></div>}
    </div>
  );
}

function ModelPick({ id, value, onChange }) {
  const custom = !MODELS.includes(value);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <select id={id} value={custom ? "custom" : value} onChange={(e) => onChange(e.target.value === "custom" ? "" : e.target.value)}>
        {MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
        <option value="custom">Other model name…</option>
      </select>
      {custom && <input type="text" value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder="e.g. gemini-3-flash-preview" aria-label="Custom model name" style={{ fontFamily: "var(--mono)" }} />}
    </div>
  );
}

function Toggle({ on, onChange, title, body }) {
  return (
    <label style={{ display: "flex", gap: 14, alignItems: "flex-start", cursor: "pointer" }}>
      <span role="switch" aria-checked={on} tabIndex={0} onKeyDown={(e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), onChange(!on))} onClick={(e) => { e.preventDefault(); onChange(!on); }}
        style={{ flex: "none", width: 46, height: 28, borderRadius: 99, background: on ? "#1E2761" : "#D3D9E6", position: "relative", transition: "background .2s", marginTop: 2 }}>
        <span style={{ position: "absolute", top: 3, left: on ? 21 : 3, width: 22, height: 22, borderRadius: 99, background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.2)", transition: "left .2s" }} />
      </span>
      <span><b>{title}</b><p className="small muted" style={{ marginTop: 2 }}>{body}</p></span>
    </label>
  );
}
