// Cohort insights: what the class as a whole understood, and where the written scores were not backed up.
import { useLayoutEffect, useRef, useState } from "react";
import { conceptP, STOP } from "../lib/planner.js";
import { EVENT_LABEL, EVENT_SEVERITY } from "../lib/invigilator.js";
import { avg, go } from "../lib/util.js";

const NAVY = "#1E2761", AMBER = "#E8A33D", GREEN = "#1F7A57", RED = "#C4453C", LINE = "#E3E7F0", FAINT = "#8B94AD", MONO = "JetBrains Mono, ui-monospace, Menlo, monospace";

function useWidth(min = 260) {
  const ref = useRef(null);
  const [w, setW] = useState(min);
  // measure before the first paint, so a chart never draws wider than a phone screen
  useLayoutEffect(() => {
    if (!ref.current) return;
    setW(Math.max(min, ref.current.clientWidth));
    const ro = new ResizeObserver(([e]) => setW(Math.max(min, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [min]);
  return [ref, w];
}

export default function Insights({ rows }) {
  const done = rows.filter((r) => r.s.status !== "in_progress" && r.m.written != null && r.m.verified != null);
  if (!done.length) return <div className="card empty" style={{ marginTop: 20 }}><h3 style={{ color: "var(--ink)" }}>No finished sessions yet</h3><p style={{ marginTop: 8 }}>Insights appear once students finish the viva.</p></div>;
  const notBacked = done.filter((r) => r.m.written - r.m.verified >= 20);
  const gaps = done.map((r) => r.m.gap).filter((x) => x != null);
  const agree = gaps.length ? gaps.filter((g) => g < 10).length / gaps.length : null;
  const anySample = done.some((r) => r.s.sample);
  return (
    <div className="stack" style={{ marginTop: 20 }} id="insights">
      {anySample && <p className="tiny"><span className="sample-tag">Sample</span> <span className="muted">Charts include made-up sample students.</span></p>}
      <div className="grid3" style={{ gap: 14 }}>
        <div className="card kpi"><p className="small muted">Written score not backed by the viva</p><p className="v" style={{ color: notBacked.length ? RED : GREEN }}>{notBacked.length} <span style={{ fontSize: 16, color: FAINT }}>of {done.length}</span></p><p className="d">written beat verified by 20 or more</p></div>
        <div className="card kpi"><p className="small muted">Average drop, written to verified</p><p className="v">{Math.round(avg(done.map((r) => r.m.written - r.m.verified)))}</p><p className="d">points; large drops suggest outside help</p></div>
        <div className="card kpi"><p className="small muted">Judges within 10 points</p><p className="v">{agree == null ? "n/a" : Math.round(agree * 100) + "%"}</p><p className="d">of sessions; the rest need a closer look</p></div>
      </div>
      <div className="grid2" style={{ gap: 14 }}>
        <div className="card pad"><h4>Written vs verified</h4><p className="tiny muted" style={{ marginTop: 2 }}>Each dot is a student. Dots in the red band wrote well but could not explain it. Click a dot to open the evidence.</p><Scatter rows={done} /></div>
        <div className="card pad"><h4>Verified score spread</h4><p className="tiny muted" style={{ marginTop: 2 }}>How many students fall in each band of 10 points.</p><Histogram values={done.map((r) => r.m.verified)} /></div>
      </div>
      <div className="card pad"><h4>Concept mastery</h4><p className="tiny muted" style={{ marginTop: 2 }}>Confidence each student understands each concept, from the viva. Blank means the concept was not in their paper.</p><Heatmap rows={done} /></div>
      <div className="card pad"><h4>Integrity signals across the cohort</h4><p className="tiny muted" style={{ marginTop: 2 }}>Signals for a human to weigh, never an automatic fail.</p><EventBars rows={done} /></div>
    </div>
  );
}

function Scatter({ rows }) {
  const [ref, w] = useWidth();
  const H = 280, pad = { l: 40, r: 14, t: 12, b: 36 };
  const x = (v) => pad.l + (v / 100) * (w - pad.l - pad.r);
  const y = (v) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
  const [hover, setHover] = useState(null);
  // the "not backed" band: written - verified >= 20, i.e. below the line verified = written - 20
  const band = `M${x(20)},${y(0)} L${x(100)},${y(80)} L${x(100)},${y(0)} Z`;
  return (
    <div ref={ref} style={{ position: "relative", marginTop: 8 }}>
      <svg width={w} height={H} role="img" aria-label="Scatter of written against verified scores">
        <path d={band} fill="#FBE9E7" />
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1={x(0)} x2={x(100)} y1={y(g)} y2={y(g)} stroke={LINE} />
            <text x={pad.l - 8} y={y(g) + 4} textAnchor="end" fontSize="11" fill={FAINT} fontFamily={MONO}>{g}</text>
            <text x={x(g)} y={H - 18} textAnchor="middle" fontSize="11" fill={FAINT} fontFamily={MONO}>{g}</text>
          </g>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(100)} y2={y(100)} stroke={FAINT} strokeDasharray="4 4" />
        <text x={x(100) - 4} y={y(100) + 14} textAnchor="end" fontSize="11" fill={FAINT}>same score</text>
        <text x={x(100) - 6} y={y(6)} textAnchor="end" fontSize="11" fill={RED} fontWeight="600">not backed by viva</text>
        <text x={(x(0) + x(100)) / 2} y={H - 2} textAnchor="middle" fontSize="12" fill="#5B6582">Written score</text>
        <text transform={`translate(11 ${(y(0) + y(100)) / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill="#5B6582">Verified</text>
        {rows.map((r) => {
          const tone = r.m.written - r.m.verified >= 20 ? RED : r.m.risky ? AMBER : NAVY;
          return (
            <circle key={r.s.id} cx={x(r.m.written)} cy={y(r.m.verified)} r={hover === r.s.id ? 8 : 6} fill={tone} stroke="#fff" strokeWidth="2" style={{ cursor: "pointer", transition: "r .15s" }}
              onMouseEnter={() => setHover(r.s.id)} onMouseLeave={() => setHover(null)} onClick={() => go("review/" + r.s.id)}>
              <title>{`${r.s.candidate}: written ${Math.round(r.m.written)}, verified ${Math.round(r.m.verified)}`}</title>
            </circle>
          );
        })}
      </svg>
      {hover && (() => { const r = rows.find((z) => z.s.id === hover); return r && (
        <div className="tiny" style={{ position: "absolute", left: Math.min(w - 170, x(r.m.written) + 10), top: Math.max(0, y(r.m.verified) - 44), background: "#0B1229", color: "#fff", padding: "6px 10px", borderRadius: 8, pointerEvents: "none", whiteSpace: "nowrap" }}>
          <b>{r.s.candidate}</b> <span className="num">{Math.round(r.m.written)} → {Math.round(r.m.verified)}</span>
        </div>); })()}
    </div>
  );
}

function Histogram({ values }) {
  const [ref, w] = useWidth();
  const bins = Array.from({ length: 10 }, (_, i) => values.filter((v) => Math.min(9, Math.floor(v / 10)) === i).length);
  const max = Math.max(1, ...bins);
  const H = 280, pad = { l: 26, r: 6, t: 14, b: 36 };
  const bw = (w - pad.l - pad.r) / 10;
  const y = (n) => pad.t + (1 - n / max) * (H - pad.t - pad.b);
  return (
    <div ref={ref} style={{ marginTop: 8 }}>
      <svg width={w} height={H} role="img" aria-label="Histogram of verified scores">
        <line x1={pad.l} x2={w - pad.r} y1={y(0)} y2={y(0)} stroke={LINE} />
        {bins.map((n, i) => (
          <g key={i}>
            {n > 0 && <rect x={pad.l + i * bw + 3} y={y(n)} width={bw - 6} height={y(0) - y(n)} rx="5" fill={i * 10 >= 70 ? GREEN : i * 10 >= 45 ? NAVY : RED} opacity="0.9" />}
            {n > 0 && <text x={pad.l + i * bw + bw / 2} y={y(n) - 5} textAnchor="middle" fontSize="12" fontWeight="600" fill="#0B1229" fontFamily={MONO}>{n}</text>}
            {(i % 2 === 0 || bw > 34) && <text x={pad.l + i * bw + bw / 2} y={H - 18} textAnchor="middle" fontSize="11" fill={FAINT} fontFamily={MONO}>{i * 10}</text>}
          </g>
        ))}
        <text x={(pad.l + w) / 2} y={H - 2} textAnchor="middle" fontSize="12" fill="#5B6582">Verified score</text>
      </svg>
    </div>
  );
}

function Heatmap({ rows }) {
  // columns: every concept that appears in a finished paper, keyed per exam
  const cols = [];
  const seen = new Set();
  rows.forEach(({ s, ex }) => {
    const q = ex?.questions.find((z) => z.id === s.items[0]?.qid);
    (q?.conceptIds || []).forEach((cid) => {
      const k = ex.id + ":" + cid;
      if (!seen.has(k)) { seen.add(k); cols.push({ k, cid, exId: ex.id, name: ex.concepts.find((c) => c.id === cid)?.name || cid }); }
    });
  });
  const cell = (r, c) => {
    if (r.ex?.id !== c.exId) return null;
    const it = r.s.items[0];
    if (!it?.belief || !(c.cid in it.belief)) return null;
    return conceptP(it.belief, c.cid);
  };
  const colAvg = cols.map((c) => avg(rows.map((r) => cell(r, c)).filter((x) => x != null)));
  const weakest = cols.map((c, i) => ({ c, p: colAvg[i] })).filter((z) => z.p != null).sort((a, b) => a.p - b.p).slice(0, 2).filter((z) => z.p < STOP);
  const color = (p) => {
    // red (not understood) through paper to green (understood)
    const t = Math.max(0, Math.min(1, p));
    if (t < 0.5) { const k = t / 0.5; return `rgb(${Math.round(196 + (245 - 196) * k)},${Math.round(69 + (246 - 69) * k)},${Math.round(60 + (250 - 60) * k)})`; }
    const k = (t - 0.5) / 0.5; return `rgb(${Math.round(245 + (31 - 245) * k)},${Math.round(246 + (122 - 246) * k)},${Math.round(250 + (87 - 250) * k)})`;
  };
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      {weakest.length > 0 && <div className="note amber small"><span><b>Worth re-teaching:</b> {weakest.map((z) => `${z.c.name} (${Math.round(z.p * 100)}% average)`).join(", ")}.</span></div>}
      <div className="scroll">
        <table style={{ minWidth: 160 + cols.length * 96 }}>
          <thead><tr><th>Student</th>{cols.map((c) => <th key={c.k} className="r" style={{ whiteSpace: "normal", minWidth: 90 }}>{c.name}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.s.id} className="click" onClick={() => go("review/" + r.s.id)}>
                <td style={{ whiteSpace: "nowrap" }}><b>{r.s.candidate}</b> {r.s.sample && <span className="sample-tag">Sample</span>}</td>
                {cols.map((c) => { const p = cell(r, c); return <td key={c.k} className="r num" style={{ background: p == null ? "transparent" : color(p), color: p == null ? FAINT : p > 0.78 || p < 0.22 ? "#fff" : "#0B1229", fontWeight: 600 }}>{p == null ? "" : Math.round(p * 100)}</td>; })}
              </tr>
            ))}
            <tr><td className="small muted"><b>Class average</b></td>{colAvg.map((p, i) => <td key={i} className="r num" style={{ fontWeight: 700 }}>{p == null ? "" : Math.round(p * 100) + "%"}</td>)}</tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EventBars({ rows }) {
  const counts = {};
  const students = {};
  rows.forEach(({ s }) => {
    const seenHere = new Set();
    (s.invig?.events || []).forEach((e) => { counts[e.type] = (counts[e.type] || 0) + 1; seenHere.add(e.type); });
    seenHere.forEach((t) => (students[t] = (students[t] || 0) + 1));
  });
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (!list.length) return <p className="small" style={{ marginTop: 10 }}>No integrity events in these sessions.</p>;
  const max = Math.max(...list.map(([, n]) => n));
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      {list.map(([t, n]) => (
        <div key={t} style={{ display: "grid", gridTemplateColumns: "minmax(0,220px) minmax(0,1fr) 88px", gap: 12, alignItems: "center" }}>
          <span className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{EVENT_LABEL[t] || t}</span>
          <div className="bar" style={{ height: 10 }}><i style={{ width: `${(n / max) * 100}%`, background: (EVENT_SEVERITY[t] || 1) > 1 ? RED : AMBER }} /></div>
          <span className="tiny muted num" style={{ textAlign: "right" }}>{n} · {students[t]} student{students[t] === 1 ? "" : "s"}</span>
        </div>
      ))}
    </div>
  );
}
