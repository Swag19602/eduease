import { useMemo } from "react";
import { toast } from "./ui.jsx";
import { db, audit } from "../lib/store.js";
import { calibrate, difficultyLabel, separationLabel, itemKey, MIN_COHORT } from "../lib/irt.js";
import { fmtDate } from "../lib/util.js";

// The recalibration loop on the exam page: preview what this cohort would change, then apply it.
export default function Calibration({ ex, sessions }) {
  const preview = useMemo(() => calibrate(ex, sessions), [ex, sessions]);
  const cal = ex.calibration;
  const shown = cal || preview;
  const enough = preview.n >= MIN_COHORT;
  const apply = () => { audit("Calibration applied", `${ex.code} · ${preview.n} sessions`); db.saveExam({ ...ex, calibration: preview }); toast(`Calibrated from ${preview.n} sessions. New sessions use it now.`); };
  const reset = () => { const { calibration, ...rest } = ex; db.saveExam(rest); toast("Calibration removed. New sessions use the default starting point."); };
  const name = (cid) => ex.concepts.find((c) => c.id === cid)?.name || cid;
  const sample = sessions.some((s) => s.sample && s.examId === ex.id);

  return (
    <div className="card pad" id="calibration" style={{ marginTop: 20 }}>
      <div className="spread">
        <div>
          <h3>Cohort calibration</h3>
          <p className="small muted" style={{ marginTop: 4 }}>Every finished cohort recalibrates question difficulty, where the viva starts for each concept, and the marking offset. You choose when to apply it.</p>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {cal && <button className="btn quiet sm" onClick={reset}>Remove</button>}
          <button className="btn primary sm" onClick={apply} disabled={!enough} id="applycal">{cal ? "Recalibrate" : "Apply calibration"}</button>
        </div>
      </div>
      <p className="tiny" style={{ marginTop: 8 }} id="calstate">
        {cal ? <span style={{ color: "#1F7A57" }}>In use: calibrated {fmtDate(cal.at)} from {cal.n} sessions.</span> : <span className="muted">Not applied yet. Below is a preview from {preview.n} finished session{preview.n === 1 ? "" : "s"}.</span>}
        {!enough && <span className="muted"> Needs at least {MIN_COHORT} finished sessions.</span>}
        {sample && <> <span className="sample-tag">Sample</span> <span className="muted">sessions are included.</span></>}
      </p>

      <h4 style={{ marginTop: 16 }}>Item difficulty (adaptive testing)</h4>
      <p className="tiny muted" style={{ marginTop: 2 }}>Two-parameter IRT fitted to the marks: difficulty b and how sharply the item separates students, a.</p>
      <div className="scroll" style={{ marginTop: 8 }}>
        <table>
          <thead><tr><th>Item</th><th className="r">b</th><th>Difficulty</th><th className="r">a</th><th>Separation</th><th className="r">Answers</th></tr></thead>
          <tbody>
            {ex.questions.flatMap((q) => q.variants.map((v) => {
              const it = shown.items?.[itemKey(q.id, v.id)];
              return (
                <tr key={q.id + v.id}>
                  <td className="small">{q.title} <span className="faint num">{v.id.toUpperCase()}</span></td>
                  <td className="r num">{it ? it.b.toFixed(2) : "–"}</td>
                  <td className="small">{it ? difficultyLabel(it.b) : <span className="faint">No answers yet</span>}</td>
                  <td className="r num">{it ? it.a.toFixed(2) : "–"}</td>
                  <td className="small">{it ? separationLabel(it.a) : ""}</td>
                  <td className="r num">{it?.n ?? 0}</td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </div>

      <div className="grid2" style={{ marginTop: 16, gap: 16, alignItems: "start" }}>
        <div>
          <h4>Viva starting point per concept</h4>
          <p className="tiny muted" style={{ marginTop: 2 }}>Cohort mastery, pulled towards 50% so a small class moves it a little. A higher start means fewer easy questions.</p>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>Concept</th><th className="r">Cohort</th><th className="r">Start</th><th className="r">Shift per follow-up</th></tr></thead>
            <tbody>
              {Object.entries(shown.conceptPriors || {}).map(([cid, p]) => (
                <tr key={cid}>
                  <td className="small">{name(cid)}</td>
                  <td className="r num">{p.n ? Math.round(p.mastery * 100) + "%" : "–"}</td>
                  <td className="r num">{Math.round((p.a / (p.a + p.b)) * 100)}%</td>
                  <td className="r num">{shown.followups?.[cid]?.shift != null ? Math.round(shown.followups[cid].shift * 100) + " pts" : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h4>Marking</h4>
          <p className="small" style={{ marginTop: 6 }} id="calbias">
            {shown.marking?.n ? <>Faculty marks sit <b className="num">{shown.marking.bias > 0 ? "+" : ""}{shown.marking.bias}</b> points from the AI verified score, over {shown.marking.n} reviewed session{shown.marking.n === 1 ? "" : "s"} ({shown.marking.overrides} with your own mark).</> : "No reviewed sessions yet, so no marking offset."}
          </p>
          <p className="tiny muted" style={{ marginTop: 6 }}>The review screen shows a calibrated suggestion next to the verified score. It never changes a mark by itself.</p>
          <h4 style={{ marginTop: 14 }}>Follow-ups</h4>
          <p className="small" style={{ marginTop: 6 }}>{shown.stops ? `${shown.stops.confident} vivas stopped early because every concept was decided; ${shown.stops.budget} used the full follow-up budget.` : "–"}</p>
        </div>
      </div>
    </div>
  );
}
