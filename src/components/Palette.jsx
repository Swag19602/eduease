// Command palette: Ctrl or Cmd + K jumps to any page, exam or student, or runs a common action.
import { useEffect, useMemo, useRef, useState } from "react";
import { aiMode, db, getSettings, setSettings, useDB } from "../lib/store.js";
import { addSampleCohort, addSampleExam } from "../lib/seed.js";
import { sessionMetrics, statusChip } from "../lib/metrics.js";
import { go } from "../lib/util.js";
import { toast } from "./ui.jsx";

export const openPalette = () => window.dispatchEvent(new Event("eduease:palette"));

export default function Palette() {
  const d = useDB();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef(null);
  const back = useRef(null); // focus returns here when the palette closes

  useEffect(() => {
    const show = () => { back.current = document.activeElement; setQ(""); setAt(0); setOpen(true); };
    const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); open ? close() : show(); } };
    window.addEventListener("eduease:palette", show);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("eduease:palette", show); window.removeEventListener("keydown", onKey); };
  });
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 0); }, [open]);
  const close = () => { setOpen(false); setTimeout(() => back.current?.focus?.(), 0); };

  const items = useMemo(() => {
    const live = aiMode() === "live";
    const out = [
      { k: "Page", t: "Home", run: () => go("") },
      { k: "Page", t: "Exams", run: () => go("exams") },
      { k: "Page", t: "Take an exam", run: () => go("join") },
      { k: "Page", t: "Review dashboard", run: () => go("review") },
      { k: "Page", t: "Cohort insights", hint: "charts", run: () => go("review/insights") },
      { k: "Page", t: "Learners", hint: "mastery map", run: () => go("learners") },
      { k: "Page", t: "Pilot study", hint: "hypotheses H1 to H5", run: () => go("research") },
      { k: "Page", t: "Impact and ROI", hint: "North Star, funnel, fairness audit", run: () => go("impact") },
      { k: "Page", t: "AI lab", hint: "risk model, ROC, model card", run: () => go("lab") },
      { k: "Page", t: "Viva planner simulator", hint: "what-if parameters", run: () => go("lab/planner") },
      { k: "Page", t: "Talent search", hint: "employers, placement cells", run: () => go("talent") },
      { k: "Page", t: "Workspace", hint: "plan, people, privacy, audit log", run: () => go("workspace") },
      { k: "Page", t: "Plans and pricing", run: () => go("pricing") },
      { k: "Action", t: "Start presenter mode", hint: "symposium", run: () => go("present") },
      { k: "Page", t: "Settings and Gemini key", run: () => go("settings") },
      { k: "Action", t: "Set up a new exam", run: () => go("new") },
      { k: "Action", t: "Try the sample exam as a student", run: () => go("join/" + addSampleExam().code) },
      { k: "Action", t: "Load the labelled sample cohort", run: () => { addSampleCohort(); go("review"); toast("Sample cohort loaded, labelled as sample."); } },
      { k: "Action", t: getSettings().offline ? "Switch offline demo mode off" : "Switch offline demo mode on", hint: live ? "now live" : "now offline", run: () => { const v = !getSettings().offline; setSettings({ offline: v }); toast(v ? "Offline demo mode on." : "Offline demo mode off.", "a"); } },
    ];
    d.exams.forEach((e) => out.push({ k: "Exam", t: `${e.title}`, hint: e.code, run: () => go("exam/" + e.id) }));
    d.sessions.forEach((s) => {
      const m = sessionMetrics(s);
      out.push({ k: "Student", t: s.candidate + (s.sample ? " (sample)" : ""), hint: statusChip(s)[1] + (m.risky ? " · flagged" : ""), run: () => go("review/" + s.id) });
    });
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return out.slice(0, 40);
    return out
      .map((it) => { const hay = `${it.k} ${it.t} ${it.hint || ""}`.toLowerCase(); const ok = words.every((w) => hay.includes(w)); return ok ? { ...it, score: it.t.toLowerCase().startsWith(words[0]) ? 0 : 1 } : null; })
      .filter(Boolean).sort((a, b) => a.score - b.score).slice(0, 40);
  }, [d, q, open]);

  useEffect(() => { setAt(0); }, [q]);
  const listRef = useRef(null);
  useEffect(() => { listRef.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);
  if (!open) return null;
  const run = (it) => { close(); it?.run(); };

  return (
    <div className="kbar-back" onMouseDown={close}>
      <div className="kbar" role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <input ref={input} type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jump to a page, exam or student, or run an action" aria-label="Search commands"
          role="combobox" aria-expanded="true" aria-controls="kbar-list" aria-activedescendant={items[at] ? "kbar-" + at : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAt((x) => Math.min(items.length - 1, x + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt((x) => Math.max(0, x - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); run(items[at]); }
            else if (e.key === "Escape") { e.preventDefault(); close(); }
          }} />
        <ul ref={listRef} id="kbar-list" role="listbox">
          {items.length === 0 && <li className="muted small" style={{ cursor: "default" }}>Nothing matches “{q}”.</li>}
          {items.map((it, i) => (
            <li key={it.k + it.t + i} id={"kbar-" + i} role="option" aria-selected={i === at} className={i === at ? "on" : ""} onMouseMove={() => setAt(i)} onClick={() => run(it)}>
              <span className="k">{it.k}</span><span className="t">{it.t}</span>{it.hint && <span className="tiny faint num">{it.hint}</span>}
            </li>
          ))}
        </ul>
        <div className="foot2"><span><span className="kbd">↑</span> <span className="kbd">↓</span> move</span><span><span className="kbd">Enter</span> open</span><span><span className="kbd">Esc</span> close</span></div>
      </div>
    </div>
  );
}
