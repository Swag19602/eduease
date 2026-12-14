import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { aiMode, getKey, getSettings, siteName, useDB } from "../lib/store.js";
import { STOP } from "../lib/planner.js";

export function Logo({ size = 30 }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#1E2761" />
      <path d="M20 18h24v7H28v4h13v7H28v4h16v7H20z" fill="#fff" />
      <circle cx="48" cy="47" r="7" fill="#E8A33D" />
    </svg>
  );
}

export function TopBar({ route }) {
  useDB();
  const mode = aiMode();
  const s = getSettings();
  const r0 = route[0] || "";
  const on = (k) => (k === r0 || (k === "exams" && ["new", "exam"].includes(r0)) || (k === "join" && r0 === "sit") || (k === "review" && ["report", "learners", "learner", "research"].includes(r0)) ? "on" : "");
  return (
    <header className="top">
      <div className="wrap">
        <a className="brand" href="#/"><Logo /> EduEase</a>
        <nav className="nav" aria-label="Main">
          <a className={on("exams")} href="#/exams">Exams</a>
          <a className={on("join")} href="#/join">Take exam</a>
          <a className={on("review")} href="#/review">Review</a>
          <a className={"x " + on("impact")} href="#/impact">Impact</a>
          <a className={"x " + on("talent")} href="#/talent">Talent</a>
          <a className={"x " + on("lab")} href="#/lab">AI lab</a>
          <a className={"x " + on("workspace")} href="#/workspace">Workspace</a>
          <a className={on("settings")} href="#/settings">Settings</a>
        </nav>
        <div className="right">
          <button className="kbtn" onClick={() => window.dispatchEvent(new Event("eduease:palette"))} aria-label="Search and commands" title="Search and commands (Ctrl or Cmd + K)">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <span className="lbl">Search</span><span className="kbd lbl">{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"} K</span>
          </button>
          <a className={"pill " + (mode === "live" ? "live" : "off")} href="#/settings" title="AI connection">
            <span className="dot" />
            {mode === "live" ? "Gemini live" : s.offline ? "Offline demo" : "Offline demo, no key"}
          </a>
        </div>
      </div>
    </header>
  );
}

export function ModeNote() {
  useDB();
  if (aiMode() === "live") return null;
  const noKey = !getKey();
  return (
    <div className="note amber small" id="modenote">
      <div style={{ flex: 1 }}>
        <b>Offline demo.</b>&nbsp;AI answers here are pre-written and scored by keyword, not by a live model.{" "}
        {noKey
          ? <>No Gemini key is saved in this browser for <b className="mono">{siteName()}</b>. Keys are kept per site and per browser, so a key added on another address or in another browser does not show up here.</>
          : <>A key is saved, but offline demo mode is switched on in Settings.</>}
      </div>
      <a className="btn sm ghost" href="#/settings" style={{ flex: "none" }}>{noKey ? "Add key" : "Open Settings"}</a>
    </div>
  );
}

/* Confidence line: how sure the viva is that the student understands. */
export function ConfidenceChart({ points, height = 220, compact = false }) {
  const ref = useRef(null);
  const [w, setW] = useState(480);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const H = height, padL = compact ? 34 : 42, padR = 46, padT = 18, padB = 34;
  const n = Math.max(points.length, 2);
  const x = (i) => padL + (i * (w - padL - padR)) / (n - 1);
  const y = (p) => padT + (1 - p) * (H - padT - padB);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.p).toFixed(1)}`).join("");
  const area = points.length > 1 ? `${path}L${x(points.length - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : "";
  const last = points[points.length - 1];
  const showLabels = w > 380;
  const step = (w - padL - padR) / (n - 1);
  const lab = (t) => (step < 95 ? String(t).replace(/^Follow-up /, "F").replace(/^Written$/, "Written") : t);
  return (
    <div ref={ref} style={{ width: "100%" }}>
      <svg width={w} height={H} role="img" aria-label={`Confidence the student understands: ${last ? Math.round(last.p * 100) : 0}%`} style={{ display: "block" }}>
        <defs>
          <linearGradient id="cfill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#1E2761" stopOpacity="0.18" />
            <stop offset="1" stopColor="#1E2761" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((g) => (
          <g key={g}>
            <line x1={padL} x2={w - padR} y1={y(g)} y2={y(g)} stroke="#E3E7F0" />
            <text x={padL - 8} y={y(g) + 4} textAnchor="end" fontSize="12" fill="#8B94AD" fontFamily="JetBrains Mono, ui-monospace, Menlo, monospace">{g * 100}%</text>
          </g>
        ))}
        <line x1={padL} x2={w - padR} y1={y(STOP)} y2={y(STOP)} stroke="#1F7A57" strokeDasharray="5 5" strokeWidth="1.5" />
        <text x={w - padR + 6} y={y(STOP) + 4} fontSize="12" fill="#1F7A57" fontWeight="600" fontFamily="Inter, system-ui, sans-serif">Stop</text>
        {area && <path d={area} fill="url(#cfill)" />}
        {points.length > 1 && <path d={path} fill="none" stroke="#1E2761" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />}
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(p.p)} r={i === points.length - 1 ? 6 : 4.5} fill={i === points.length - 1 ? "#E8A33D" : "#1E2761"} stroke="#fff" strokeWidth="2" />
            {(showLabels || i === 0 || i === points.length - 1) && (
              <text x={x(i)} y={H - 10} textAnchor={i === 0 ? "start" : i === points.length - 1 && points.length > 1 ? "end" : "middle"} fontSize="12" fill="#5B6582" fontFamily="Inter, system-ui, sans-serif">{lab(p.label)}</text>
            )}
          </g>
        ))}
        {last && (
          <text x={Math.min(x(points.length - 1) + 10, w - 8)} y={Math.max(14, y(last.p) - 10)} textAnchor={points.length > 1 ? "end" : "start"} fontSize="15" fontWeight="700" fill="#0B1229" fontFamily="JetBrains Mono, ui-monospace, Menlo, monospace">
            {Math.round(last.p * 100)}%
          </text>
        )}
      </svg>
    </div>
  );
}

export function Meter({ value, tone = "navy", label, right }) {
  const color = tone === "g" ? "#1F7A57" : tone === "r" ? "#C4453C" : tone === "a" ? "#E8A33D" : "#1E2761";
  return (
    <div>
      {(label || right) && <div className="spread small" style={{ marginBottom: 6 }}><span>{label}</span><span className="num">{right}</span></div>}
      <div className="bar"><i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, background: color }} /></div>
    </div>
  );
}

export function QR({ text, size = 168 }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: size * 2, color: { dark: "#0B1229", light: "#FFFFFF" } }).then(setSrc).catch(() => setSrc(""));
  }, [text, size]);
  return src ? <img src={src} width={size} height={size} alt="QR code for the student link" style={{ display: "block", borderRadius: 10 }} /> : <div style={{ width: size, height: size }} />;
}

export function Timer({ left, total }) {
  const r = 22, c = 2 * Math.PI * r, f = Math.max(0, left / total);
  const color = left <= 15 ? "#C4453C" : left <= 30 ? "#E8A33D" : "#1E2761";
  return (
    <div style={{ position: "relative", width: 56, height: 56 }} aria-label={`${left} seconds left`}>
      <svg width="56" height="56" viewBox="0 0 56 56">
        <circle cx="28" cy="28" r={r} fill="none" stroke="#E3E7F0" strokeWidth="5" />
        <circle cx="28" cy="28" r={r} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - f)} transform="rotate(-90 28 28)" style={{ transition: "stroke-dashoffset 0.9s linear, stroke 0.3s" }} />
      </svg>
      <div className="num" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontWeight: 600, fontSize: 15, color }}>{left}</div>
    </div>
  );
}

export function Confirm({ open, title, body, yes = "Confirm", onYes, onNo, danger }) {
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(11,18,41,.45)", display: "grid", placeItems: "center", zIndex: 100, padding: 16 }} onClick={onNo}>
      <div className="card pad rise" style={{ maxWidth: 440, width: "100%" }} onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <p className="muted" style={{ marginTop: 8 }}>{body}</p>
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}>
          <button className="btn ghost" onClick={onNo}>Cancel</button>
          <button className={"btn " + (danger ? "danger" : "primary")} onClick={onYes}>{yes}</button>
        </div>
      </div>
    </div>
  );
}

export function Spinner({ dark }) { return <span className={"spinner" + (dark ? " dark" : "")} aria-hidden="true" />; }

export function ErrorBox({ error, onRetry, onOffline }) {
  if (!error) return null;
  return (
    <div className="note red" role="alert">
      <div style={{ flex: 1 }}>
        <b>{error.message || String(error)}</b>
        {error.detail && <div className="tiny" style={{ marginTop: 4, opacity: 0.8 }}>{String(error.detail).slice(0, 220)}</div>}
        <div className="row" style={{ marginTop: 10 }}>
          {onRetry && <button className="btn sm primary" onClick={onRetry}>Try again</button>}
          {onOffline && <button className="btn sm ghost" onClick={onOffline}>Continue in offline demo</button>}
        </div>
      </div>
    </div>
  );
}

/* toasts: short confirmations that do not move the layout */
const toastSubs = new Set();
let toastSeq = 0;
export function toast(text, tone = "g") {
  const t = { id: ++toastSeq, text, tone };
  toastSubs.forEach((f) => f(t));
}
export function Toaster() {
  const [list, setList] = useState([]);
  useEffect(() => {
    const f = (t) => {
      setList((l) => [...l.slice(-2), t]);
      setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), 3200);
    };
    toastSubs.add(f);
    return () => toastSubs.delete(f);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => <div key={t.id} className={"toast " + t.tone}>{t.text}</div>)}
    </div>
  );
}

/* true while the user is typing in a field, so single-key shortcuts stay out of the way */
export const typingInField = (e) => {
  const el = e.target;
  return el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

/* two optional ratings for the pilot (hypothesis H4); they never affect the mark */
export function Rating({ label, value, onPick, name }) {
  return (
    <div role="radiogroup" aria-label={label} className="spread" style={{ gap: 10 }}>
      <span className="small">{label}</span>
      <span className="row" style={{ gap: 4 }}>
        {[1, 2, 3, 4, 5].map((v) => <button key={v} type="button" role="radio" aria-checked={value === v} name={name} className={"chip " + (value === v ? "n" : "")} style={{ border: 0, cursor: "pointer", minWidth: 34, justifyContent: "center", font: "600 13px var(--mono)" }} onClick={() => onPick(v)}>{v}</button>)}
      </span>
    </div>
  );
}
