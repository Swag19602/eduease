import { useMemo, useState } from "react";
import { Meter } from "../components/ui.jsx";
import { useDB } from "../lib/store.js";
import { funnel, impact, roi, audit, inr, inrShort, MANUAL_VIVA_MIN } from "../lib/impact.js";
import { addSampleCohort, addSamplePilot } from "../lib/seed.js";

const f1 = (x, d = 1) => (x == null || !isFinite(x) ? "–" : x.toFixed(d));
const pc = (x) => (x == null ? "–" : Math.round(x * 100) + "%");
const ASSUME = "eduease.impact.assume";
const loadA = () => { try { return { facultyPerHour: 1500, rupeesPerCall: 0.15, students: 300, ...(JSON.parse(localStorage.getItem(ASSUME) || "{}")) }; } catch { return { facultyPerHour: 1500, rupeesPerCall: 0.15, students: 300 }; } };

export default function Impact() {
  const d = useDB();
  const [a, setA] = useState(loadA);
  const set = (k, v) => { const n = { ...a, [k]: v }; setA(n); try { localStorage.setItem(ASSUME, JSON.stringify(n)); } catch {} };
  const [real, setReal] = useState(false);
  const sessions = useMemo(() => d.sessions.filter((s) => !real || !s.sample), [d, real]);
  const k = useMemo(() => impact(sessions, a), [sessions, a]);
  const fn = useMemo(() => funnel(sessions), [sessions]);
  const au = useMemo(() => audit(sessions, d.exams), [sessions, d.exams]);
  const reviewMin = k.medianReviewMin ?? 3;
  const r = roi({ students: a.students, facultyPerHour: a.facultyPerHour, manualMin: MANUAL_VIVA_MIN, reviewMin, rupeesPerCall: a.rupeesPerCall, followups: au.viva.followups ?? 2.2 });
  const anySample = sessions.some((s) => s.sample);

  return (
    <div className="wrap section" style={{ paddingTop: 28 }}>
      <div className="spread">
        <div>
          <h2>Impact</h2>
          <p className="muted" style={{ marginTop: 6 }}>What EduEase saves, what it costs, and whether its judgements can be trusted. From the sessions on this device.</p>
        </div>
        <div className="row">
          {anySample || d.sessions.some((s) => s.sample) ? <label className="row tiny" style={{ gap: 6 }}><input type="checkbox" checked={real} onChange={(e) => setReal(e.target.checked)} /> Real sessions only</label> : null}
          {!d.sessions.length && <button className="btn ghost sm" onClick={() => { addSampleCohort(); addSamplePilot(); }}>Load labelled sample data</button>}
        </div>
      </div>
      {anySample && <p className="tiny" style={{ marginTop: 10 }}><span className="sample-tag">Sample</span> <span className="muted">sessions are included in these figures. They are made up, so the figures show how the page works, not results.</span></p>}

      <div className="card pad" style={{ marginTop: 18, background: "#1E2761", color: "#fff" }} id="northstar">
        <div className="spread" style={{ alignItems: "flex-end" }}>
          <div>
            <p className="small" style={{ color: "#CADCFC" }}>North Star: verified students per faculty hour</p>
            <p className="num" style={{ fontSize: 54, fontWeight: 700, lineHeight: 1.1, marginTop: 4 }}>{f1(k.perHour)}</p>
            <p className="small" style={{ color: "#CADCFC" }}>against {f1(k.manualPerHour)} with a {MANUAL_VIVA_MIN}-minute manual viva{k.lift ? <> · <b style={{ color: "#E8A33D" }}>{f1(k.lift)}× more students</b> per hour of faculty time</> : ""}</p>
          </div>
          <div className="grid3" style={{ gap: 18, minWidth: "min(100%, 520px)" }}>
            {[["Faculty hours saved", f1(k.savedHours), `${k.reviewed} reviewed`], ["Saved at your faculty cost", k.reviewed ? inrShort(k.savedRupees) : "–", `${inr(a.facultyPerHour)} an hour`], ["Cost per student", k.perStudent != null ? inr(k.perStudent) : "–", `manual viva ${inr(k.manualPerStudent)}`]].map(([t, v, s]) => (
              <div key={t}><p className="tiny" style={{ color: "#CADCFC" }}>{t}</p><p className="num" style={{ fontSize: 24, fontWeight: 600 }}>{v}</p><p className="tiny" style={{ color: "#8FA3D6" }}>{s}</p></div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid2" style={{ marginTop: 18, gap: 18, alignItems: "start" }}>
        <div className="card pad" id="funnel">
          <h3>Exam funnel</h3>
          <p className="tiny muted" style={{ marginTop: 4 }}>Where students drop out between joining and a faculty decision.</p>
          <div className="stack" style={{ marginTop: 12, gap: 10 }}>
            {fn.map((s, i) => <Meter key={s.label} value={s.rate} tone={i === fn.length - 1 ? "g" : "navy"} label={s.label} right={`${s.n} · ${pc(s.rate)}`} />)}
          </div>
          {fn[0].n > 0 && <p className="small" style={{ marginTop: 12 }}>{biggestDrop(fn)}</p>}
        </div>
        <div className="card pad" id="roi">
          <h3>Plan a term</h3>
          <p className="tiny muted" style={{ marginTop: 4 }}>Uses the median review time measured here ({f1(reviewMin)} min{k.medianReviewMin == null ? ", a placeholder until someone is reviewed" : ""}) and an average of {f1(au.viva.followups ?? 2.2)} follow-ups.</p>
          <div className="grid3" style={{ marginTop: 12, gap: 10 }}>
            <Num label="Students" v={a.students} on={(v) => set("students", v)} min={1} />
            <Num label="Faculty cost, ₹ an hour" v={a.facultyPerHour} on={(v) => set("facultyPerHour", v)} min={0} />
            <Num label="AI cost, ₹ per call" v={a.rupeesPerCall} on={(v) => set("rupeesPerCall", v)} min={0} step={0.05} />
          </div>
          <table style={{ marginTop: 14 }}>
            <thead><tr><th /><th className="r">Manual viva</th><th className="r">EduEase</th></tr></thead>
            <tbody>
              <tr><td className="small">Faculty hours</td><td className="r num">{f1(r.manualHours, 0)}</td><td className="r num">{f1(r.eduHours, 0)}</td></tr>
              <tr><td className="small">Total cost</td><td className="r num">{inrShort(r.manualCost)}</td><td className="r num">{inrShort(r.eduCost)}</td></tr>
            </tbody>
          </table>
          <p className="small" style={{ marginTop: 12 }} id="roisaved">Saves <b className="num">{f1(r.hoursSaved, 0)}</b> faculty hours and <b className="num">{inrShort(r.saved)}</b> a term, after {inrShort(r.aiCost)} of AI calls.</p>
          <p className="tiny muted" style={{ marginTop: 6 }}>The AI cost per call is an assumption: change it to your plan's price.</p>
        </div>
      </div>

      <h3 style={{ marginTop: 28 }}>Quality and fairness audit</h3>
      <p className="small muted" style={{ marginTop: 4 }}>Checks a responsible-AI review would ask for, over {au.n} finished session{au.n === 1 ? "" : "s"}.</p>
      <div className="grid2" style={{ marginTop: 12, gap: 18, alignItems: "start" }} id="audit">
        <Check title="Two AI judges agree" ok={au.judges.r != null ? au.judges.r >= 0.7 && au.judges.within10 >= 0.7 : null}
          body={au.judges.n ? `Correlation ${f1(au.judges.r, 2)}, average gap ${f1(au.judges.meanGap)} points, ${pc(au.judges.within10)} within 10 points, over ${au.judges.n} items.` : "No judged items yet."} />
        <Check title="Faculty agree with the AI" ok={au.faculty.n >= 3 ? au.faculty.approve >= 0.6 : null}
          body={au.faculty.n ? `${pc(au.faculty.approve)} approved as is, ${pc(au.faculty.override)} marked by faculty${au.faculty.offset != null ? ` (on average ${au.faculty.offset > 0 ? "+" : ""}${f1(au.faculty.offset)} points)` : ""}, ${pc(au.faculty.viva)} sent to an in-person viva.` : "No faculty decisions yet."} />
        <Check title="Papers are equally hard" ok={au.variants.some((v) => v.spread != null) ? !au.variants.some((v) => v.uneven) : null}
          body={au.variants.length ? au.variants.map((v) => `${v.title}: ${v.by.map((x) => `${x.id.toUpperCase()} ${f1(x.mean, 0)} (n ${x.n})`).join(", ")}${v.uneven ? ", uneven" : ""}`).join(". ") + "." : "No question has answers on two versions yet."}
          note="Unique papers are only fair if every version is about as hard. A spread above 15 points (3 or more answers each) is marked uneven: edit or recalibrate that version." />
        <Check title="The viva is efficient" ok={au.viva.n ? au.viva.followups <= 3 : null}
          body={au.viva.n ? `${f1(au.viva.followups)} follow-ups per answer on average; ${pc(au.viva.early)} stopped early because every concept was decided.` : "No vivas yet."} />
        <Check title="Accommodations" ok={null}
          body={au.accommodation.n ? `${au.accommodation.n} student${au.accommodation.n === 1 ? "" : "s"} had extra time: average verified ${f1(au.accommodation.verified, 0)} against ${f1(au.accommodation.others, 0)} for others.` : "No student has used extra time yet. Students can ask for 1.5× time on the consent step."} />
        <Check title="Flag rate" ok={au.flagged != null ? au.flagged <= 0.35 : null}
          body={au.flagged != null ? `${pc(au.flagged)} of sessions have a red flag. Each one costs faculty time, so a high rate needs a look at the thresholds.` : "No sessions yet."} />
      </div>
    </div>
  );
}

function biggestDrop(fn) {
  let worst = null;
  for (let i = 1; i < fn.length; i++) { const lost = fn[i - 1].n - fn[i].n; if (lost > 0 && (!worst || lost > worst.lost)) worst = { lost, from: fn[i - 1].label, to: fn[i].label }; }
  return worst ? `Biggest drop: ${worst.lost} between “${worst.from}” and “${worst.to}”.` : "No drop-off: everyone who joined reached a faculty decision.";
}

function Num({ label, v, on, min, step = 1 }) {
  return <label className="small">{label}<input type="number" value={v} min={min} step={step} onChange={(e) => on(Math.max(min, Number(e.target.value) || 0))} style={{ marginTop: 4, fontFamily: "var(--mono)" }} aria-label={label} /></label>;
}

function Check({ title, ok, body, note }) {
  const [t, l] = ok == null ? ["", "Not enough data"] : ok ? ["g", "Pass"] : ["a", "Check"];
  return (
    <div className="card pad">
      <div className="spread"><h4>{title}</h4><span className={"chip " + t}>{l}</span></div>
      <p className="small" style={{ marginTop: 8 }}>{body}</p>
      {note && <p className="tiny muted" style={{ marginTop: 6 }}>{note}</p>}
    </div>
  );
}
