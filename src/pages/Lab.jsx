import { useMemo, useState } from "react";
import { ConfidenceChart, toast } from "../components/ui.jsx";
import { useDB } from "../lib/store.js";
import { riskModel, MIN_TRAIN, FEATURES } from "../lib/ml.js";
import { PROFILES, DEFAULTS, simulate } from "../lib/simlab.js";
import { addSamplePilot } from "../lib/seed.js";

const f2 = (x) => (x == null ? "–" : x.toFixed(2));
const pc = (x) => (x == null ? "–" : Math.round(x * 100) + "%");

export default function Lab() {
  const [tab, setTab] = useState(() => (location.hash.includes("planner") ? "planner" : "risk"));
  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <h2>AI lab</h2>
      <p className="muted" style={{ marginTop: 6 }}>The models behind EduEase, with how well they work and where they fail. Everything runs in this browser.</p>
      <div className="seg" role="tablist" aria-label="Lab view" style={{ marginTop: 18 }}>
        <button role="tab" aria-selected={tab === "risk"} className={tab === "risk" ? "on" : ""} onClick={() => setTab("risk")}>AI-assistance risk model</button>
        <button role="tab" aria-selected={tab === "planner"} className={tab === "planner" ? "on" : ""} onClick={() => setTab("planner")}>Viva planner simulator</button>
      </div>
      {tab === "risk" ? <Risk /> : <Planner />}
    </div>
  );
}

function Risk() {
  const d = useDB();
  const t = useMemo(() => riskModel(d.sessions), [d.sessions]);
  if (!t.ready) return (
    <div className="card empty" style={{ marginTop: 20 }} id="riskempty">
      <h3 style={{ color: "var(--ink)" }}>Not enough labelled sessions to train yet</h3>
      <p style={{ marginTop: 8 }}>The model learns from pilot sessions whose condition is recorded (own work or AI-assisted): it needs {MIN_TRAIN}, with at least 3 of each. There are {t.n} now.</p>
      <div className="row" style={{ justifyContent: "center", marginTop: 16 }}><button className="btn ghost" onClick={() => { addSamplePilot(); toast("Sample pilot loaded, labelled as sample."); }}>Load the labelled sample pilot</button></div>
    </div>
  );
  const at = t.cv.at50;
  return (
    <div className="stack" style={{ marginTop: 20 }} id="riskmodel">
      {t.anySample && <p className="tiny"><span className="sample-tag">Sample</span> <span className="muted">{t.sample ? "Every" : "Some"} training session is simulated. These numbers show the method, not how the model performs on real students.</span></p>}
      <div className="grid3" style={{ gap: 14 }}>
        <div className="card kpi"><p className="small muted">Cross-validated AUC</p><p className="v" id="auc">{f2(t.cv.auc)}</p><p className="d">{t.k}-fold, 0.5 is chance, 1 is perfect</p></div>
        <div className="card kpi"><p className="small muted">At a 50% threshold</p><p className="v">{pc(at.recall)}</p><p className="d">of AI-assisted caught, {pc(at.fpr)} of own work flagged</p></div>
        <div className="card kpi"><p className="small muted">Calibration (Brier)</p><p className="v">{f2(t.brier)}</p><p className="d">0 is perfect, 0.25 is a coin toss</p></div>
      </div>
      <div className="grid2" style={{ gap: 18, alignItems: "start" }}>
        <div className="card pad">
          <h3>ROC curve</h3>
          <p className="tiny muted" style={{ marginTop: 4 }}>Out-of-fold predictions: each session is scored by a model trained without it.</p>
          <Roc pts={t.cv.roc} />
          <div className="scroll"><table style={{ marginTop: 10 }} aria-label="Confusion matrix at 50%">
            <thead><tr><th /><th className="r tiny">Flagged</th><th className="r tiny">Not flagged</th></tr></thead>
            <tbody>
              <tr><td className="small">Was AI-assisted</td><td className="r num">{at.tp}</td><td className="r num">{at.fn}</td></tr>
              <tr><td className="small">Was own work</td><td className="r num">{at.fp}</td><td className="r num">{at.tn}</td></tr>
            </tbody>
          </table></div>
        </div>
        <div className="card pad">
          <h3>What the model learned</h3>
          <p className="tiny muted" style={{ marginTop: 4 }}>Weights on standardised features. Positive pushes towards AI-assisted.</p>
          <div className="stack" style={{ marginTop: 12, gap: 8 }}>
            {t.importance.map((f) => {
              const max = Math.max(...t.importance.map((x) => Math.abs(x.weight))) || 1;
              return (
                <div key={f.key} className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                  <span className="small" style={{ width: "min(200px, 42%)", flex: "none" }}>{f.label}</span>
                  <span style={{ flex: 1, position: "relative", height: 12, background: "#F5F6FA", borderRadius: 6 }}>
                    <i style={{ position: "absolute", left: f.weight >= 0 ? "50%" : `${50 - (Math.abs(f.weight) / max) * 50}%`, width: `${(Math.abs(f.weight) / max) * 50}%`, top: 0, bottom: 0, borderRadius: 6, background: f.weight >= 0 ? "#C4453C" : "#1F7A57" }} />
                  </span>
                  <span className="num tiny" style={{ width: 44, textAlign: "right" }}>{f.weight >= 0 ? "+" : ""}{f.weight.toFixed(2)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="card pad" id="modelcard">
        <h3>Model card</h3>
        <table style={{ marginTop: 10 }}>
          <tbody>
            {[
              ["Purpose", "Rank sessions for faculty attention by the chance that the written answer was AI-assisted. It never fails a student or changes a mark."],
              ["Model", "Logistic regression with L2 regularisation (λ 0.05), fitted by gradient descent on standardised features. Chosen because each weight can be read and challenged."],
              ["Training data", `${t.n} labelled pilot sessions (${t.nPos} AI-assisted, ${t.n - t.nPos} own work). Label: the condition the participant was assigned.`],
              ["Features", FEATURES.map((f) => f.label).join(", ") + ". No camera images, names or personal data."],
              ["Evaluation", `Stratified ${t.k}-fold cross-validation; AUC ${f2(t.cv.auc)}, accuracy ${pc(at.acc)}, precision ${pc(at.precision)}, recall ${pc(at.recall)} at a 50% threshold.`],
              ["Known limits", "Trained on one question bank and a small pilot. Careful writers and second-language writers may show a style shift for honest reasons. Retrain when the pilot grows, and check error rates by group before any real use."],
              ["Human oversight", "Shown to faculty next to the evidence, with the features that drove it. Faculty decide."],
            ].map(([k, v]) => <tr key={k}><td className="small" style={{ width: 160, verticalAlign: "top" }}><b>{k}</b></td><td className="small">{v}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Roc({ pts }) {
  const W = 320, Hh = 220, x = (v) => 30 + v * (W - 40), y = (v) => Hh - 24 - v * (Hh - 34);
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} style={{ width: "100%", maxWidth: 420, marginTop: 8 }} role="img" aria-label="ROC curve">
      <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="#CBD2E1" strokeDasharray="4 4" />
      <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(0)} stroke="#8B94AD" /><line x1={x(0)} y1={y(0)} x2={x(0)} y2={y(1)} stroke="#8B94AD" />
      <polyline fill="none" stroke="#1E2761" strokeWidth="2.5" points={pts.map(([a, b]) => `${x(a)},${y(b)}`).join(" ")} />
      <text x={x(0.5)} y={Hh - 4} fontSize="10" textAnchor="middle" fill="#5B6582">Own work wrongly flagged</text>
      <text x={10} y={y(0.5)} fontSize="10" textAnchor="middle" fill="#5B6582" transform={`rotate(-90 10 ${y(0.5)})`}>AI-assisted caught</text>
    </svg>
  );
}

function Planner() {
  const [P, setP] = useState(DEFAULTS);
  const [pick, setPick] = useState("ai");
  const runs = useMemo(() => PROFILES.map((pr) => ({ pr, r: simulate(pr, P) })), [P]);
  const cur = runs.find((x) => x.pr.key === pick);
  const set = (k, v) => setP({ ...P, [k]: v });
  const changed = Object.keys(DEFAULTS).some((k) => P[k] !== DEFAULTS[k]);
  return (
    <div className="stack" style={{ marginTop: 20 }} id="plannerlab">
      <p className="small muted">The project document's Section 8 simulation, live: five defined students, no randomness, run through the planner's rules. Move a parameter to see what changes. This never changes a real exam.</p>
      <div className="card pad">
        <div className="grid3" style={{ gap: 14 }}>
          <Slider label="Stop when sure (STOP)" v={P.STOP} min={0.7} max={0.95} step={0.01} on={(v) => set("STOP", v)} fmt={(v) => Math.round(v * 100) + "%"} />
          <Slider label="Evidence strength (K)" v={P.K} min={2} max={10} step={0.5} on={(v) => set("K", v)} fmt={(v) => v} />
          <Slider label="Weight of the written answer" v={P.writtenWeight} min={0.2} max={1.5} step={0.1} on={(v) => set("writtenWeight", v)} fmt={(v) => v.toFixed(1)} />
          <Slider label="Understands means mastery above" v={P.THRESH} min={0.5} max={0.75} step={0.01} on={(v) => set("THRESH", v)} fmt={(v) => Math.round(v * 100) + "%"} />
          <Slider label="Most follow-ups" v={P.maxFollowups} min={1} max={5} step={1} on={(v) => set("maxFollowups", v)} fmt={(v) => v} />
          <label className="small row" style={{ gap: 8, alignSelf: "end" }}><input type="checkbox" checked={P.levels} onChange={(e) => set("levels", e.target.checked)} /> Difficulty ladder (explain, apply, transfer)</label>
        </div>
        <div className="row" style={{ marginTop: 10 }}>{changed ? <><span className="chip a">What-if parameters</span><button className="btn quiet sm" onClick={() => setP(DEFAULTS)}>Back to the live settings</button></> : <span className="chip g">Live settings</span>}</div>
      </div>
      <div className="grid2" style={{ gap: 18, alignItems: "start" }}>
        <div className="card scroll">
          <table>
            <thead><tr><th>Student profile</th><th className="r">Follow-ups</th><th className="r">Final</th><th>Verdict</th></tr></thead>
            <tbody>
              {runs.map(({ pr, r }) => (
                <tr key={pr.key} className={"click" + (pick === pr.key ? " sel" : "")} onClick={() => setPick(pr.key)} data-profile={pr.key}>
                  <td className="small">{pr.name}</td>
                  <td className="r num">{r.steps.length}</td>
                  <td className="r num">{Math.round(r.p * 100)}%</td>
                  <td><span className={"chip " + (r.verdict === "Verified" ? "g" : r.verdict === "Not verified" ? "r" : "a")}>{r.verdict}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card pad">
          <h3>{cur.pr.name}</h3>
          <p className="tiny muted" style={{ marginTop: 4 }}>Written evidence {cur.pr.written}; replies {cur.pr.probe.join(" and ")}; consistency check {cur.pr.consistent ? "holds" : "drifts"}.</p>
          <div style={{ marginTop: 8 }}><ConfidenceChart points={cur.r.traj} height={200} /></div>
          <p className="small" style={{ marginTop: 8 }}>{cur.r.steps.map((s, i) => `${i + 1}: ${s.mode === "consistency" ? "consistency check" : `${s.concept === "c1" ? "concept 1" : "concept 2"} at ${s.level} level`}`).join(" · ")}. Stopped {cur.r.stop === "confident" ? "because every concept was decided" : "at the follow-up limit"}.</p>
        </div>
      </div>
    </div>
  );
}

function Slider({ label, v, min, max, step, on, fmt }) {
  return (
    <label className="small">
      <span className="spread"><span>{label}</span><b className="num">{fmt(v)}</b></span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => on(Number(e.target.value))} aria-label={label} style={{ width: "100%", marginTop: 4 }} />
    </label>
  );
}
