import { useRef, useState } from "react";
import BankEditor from "../components/BankEditor.jsx";
import { ErrorBox, ModeNote, Spinner } from "../components/ui.jsx";
import { generateBank } from "../lib/ai.js";
import { SAMPLE_TOPIC } from "../lib/sample.js";
import { newExam } from "../lib/seed.js";
import { db, setSettings, aiMode } from "../lib/store.js";
import { fmtMs, go, useNow } from "../lib/util.js";

export default function Setup() {
  const started = useRef(Date.now());
  const [step, setStep] = useState(1);
  const [f, setF] = useState({ subject: "", level: "", topic: "", nQuestions: 3, nVariants: 3, followupsMax: 3, seconds: 90, invigilator: true, perStudent: 1 });
  const [busy, setBusy] = useState(false);
  const [genAt, setGenAt] = useState(0);
  const [genMs, setGenMs] = useState(0);
  const [err, setErr] = useState(null);
  const [draft, setDraft] = useState(null);
  const now = useNow(true, 1000);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "number" ? Number(e.target.value) : e.target.value });

  const run = async () => {
    setErr(null); setBusy(true); setGenAt(Date.now());
    const t = Date.now();
    try {
      const bank = await generateBank({ subject: f.subject, topic: f.topic, level: f.level, nQuestions: f.nQuestions, nVariants: f.nVariants });
      setGenMs(Date.now() - t);
      setDraft(newExam({ subject: f.subject || "Sample subject", topic: f.topic, level: f.level || "Not set", bank, settings: { followupsMax: f.followupsMax, seconds: f.seconds, invigilator: f.invigilator, perStudent: f.perStudent, adaptive: true } }));
      setStep(2);
    } catch (e) { setErr(e); }
    setBusy(false);
  };
  const publish = () => {
    const ex = { ...draft, setupMs: Date.now() - started.current, createdAt: Date.now() };
    db.saveExam(ex);
    go("exam/" + ex.id + "/published");
  };
  const ok = f.subject.trim() && f.topic.trim().length > 10;
  const variants = draft ? draft.questions.reduce((a, q) => a + q.variants.length, 0) : 0;

  return (
    <div className="wrap section" style={{ maxWidth: 980 }}>
      <div className="spread">
        <div>
          <p className="mono small" style={{ color: "#9a6212", fontWeight: 600 }}>Step {step} of 3</p>
          <h2 style={{ marginTop: 4 }}>{step === 1 ? "Set up an exam" : "Review the question bank"}</h2>
        </div>
        <div className="card" style={{ padding: "10px 16px", textAlign: "right" }}>
          <p className="tiny muted">Setup time so far</p>
          <p className="num" style={{ fontWeight: 600, fontSize: 20 }}>{fmtMs(now - started.current)}</p>
        </div>
      </div>
      <Steps step={step} />
      <div style={{ marginTop: 16 }}><ModeNote /></div>

      {step === 1 && (
        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="spread">
            <h3>What is the exam about?</h3>
            <button className="btn quiet sm" onClick={() => setF({ ...f, ...SAMPLE_TOPIC })}>Use a sample topic</button>
          </div>
          <div className="grid2" style={{ marginTop: 16 }}>
            <div><label className="label" htmlFor="subj">Subject</label><input id="subj" type="text" value={f.subject} onChange={set("subject")} placeholder="Business Statistics" /></div>
            <div><label className="label" htmlFor="lvl">Level</label><input id="lvl" type="text" value={f.level} onChange={set("level")} placeholder="MBA, semester 1" /></div>
          </div>
          <div style={{ marginTop: 16 }}>
            <label className="label" htmlFor="topic">Topic or syllabus</label>
            <textarea id="topic" value={f.topic} onChange={set("topic")} rows={5} placeholder="Paste the unit's syllabus, learning outcomes or a few lines on what students should understand." />
            <p className="hint">The AI identifies the concepts in this text and writes questions that test them.</p>
          </div>
          <div className="divider" />
          <h4>Paper and viva</h4>
          <div className="grid3" style={{ marginTop: 12 }}>
            <Choice label="Questions in the bank" value={f.nQuestions} options={[2, 3, 4]} onPick={(v) => setF({ ...f, nQuestions: v })} />
            <Choice label="Variants per question" value={f.nVariants} options={[2, 3, 4]} onPick={(v) => setF({ ...f, nVariants: v })} />
            <Choice label="Most follow-ups per answer" value={f.followupsMax} options={[2, 3, 4]} onPick={(v) => setF({ ...f, followupsMax: v })} />
            <Choice label="Seconds per follow-up" value={f.seconds} options={[60, 90, 120]} onPick={(v) => setF({ ...f, seconds: v })} />
            <Choice label="Questions per student (adaptive after the first)" value={f.perStudent} options={[1, 2, 3]} onPick={(v) => setF({ ...f, perStudent: v })} />
            <Choice label="AI invigilator" value={f.invigilator ? "On" : "Off"} options={["On", "Off"]} onPick={(v) => setF({ ...f, invigilator: v === "On" })} />
          </div>
          <div className="divider" />
          <div className="spread">
            <p className="small muted">{f.nQuestions} questions × {f.nVariants} variants = <b className="num" style={{ color: "var(--ink)" }}>{f.nQuestions * f.nVariants}</b> different papers.</p>
            <button className="btn primary lg" disabled={!ok || busy} onClick={run}>
              {busy ? <><Spinner /> Writing the bank… {Math.round((now - genAt) / 1000)} s</> : "Generate question bank"}
            </button>
          </div>
          {busy && <p className="hint" style={{ textAlign: "right" }}>{aiMode() === "live" ? "Gemini is mapping concepts and writing questions, variants and rubrics. Usually 15 to 40 seconds." : "Loading the built-in sample bank."}</p>}
          {!ok && !busy && <p className="hint" style={{ textAlign: "right" }}>Add a subject and a topic to continue.</p>}
          <div style={{ marginTop: 12 }}><ErrorBox error={err} onRetry={run} onOffline={() => { setSettings({ offline: true }); setErr(null); }} /></div>
        </div>
      )}

      {step === 2 && draft && (
        <div style={{ marginTop: 16 }}>
          <div className="card pad" style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 12 }} id="summ">
            {[["Concepts", draft.concepts.length], ["Questions", draft.questions.length], ["Variants written", variants], ["AI drafting time", fmtMs(genMs)]].map(([k, v]) => (
              <div key={k}><p className="tiny muted">{k}</p><p className="num" style={{ fontSize: 24, fontWeight: 600 }}>{v}</p></div>
            ))}
            <style>{`@media(max-width:640px){#summ{grid-template-columns:repeat(2,minmax(0,1fr))!important}}`}</style>
          </div>
          <p className="small muted" style={{ margin: "12px 2px 16px" }}>Read each question, edit anything you would phrase differently, then publish. Nothing reaches students until you do.</p>
          <BankEditor exam={draft} onChange={setDraft} />
          <div className="card pad spread" style={{ marginTop: 16, position: "sticky", bottom: 12 }}>
            <button className="btn ghost" onClick={() => setStep(1)}>Back</button>
            <button className="btn primary lg" onClick={publish}>Approve and publish</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Steps({ step }) {
  const s = ["Topic", "Review", "Publish"];
  return (
    <div className="row" style={{ marginTop: 18, gap: 8 }}>
      {s.map((t, i) => (
        <div key={t} className="row" style={{ gap: 8 }}>
          <span style={{ width: 26, height: 26, borderRadius: 99, display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700, background: i + 1 <= step ? "#1E2761" : "#E3E7F0", color: i + 1 <= step ? "#fff" : "#5B6582" }}>{i + 1}</span>
          <span className="small" style={{ fontWeight: i + 1 === step ? 700 : 500, color: i + 1 === step ? "var(--ink)" : "var(--muted)" }}>{t}</span>
          {i < s.length - 1 && <span style={{ width: 28, height: 2, background: "#E3E7F0" }} />}
        </div>
      ))}
    </div>
  );
}

function Choice({ label, value, options, onPick }) {
  return (
    <div>
      <span className="label">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((o) => <button key={o} role="radio" aria-checked={o === value} className={o === value ? "on" : ""} onClick={() => onPick(o)}>{o}</button>)}
      </div>
    </div>
  );
}
