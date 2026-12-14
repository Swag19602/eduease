import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CameraPanel from "../components/CameraPanel.jsx";
import { ConfidenceChart, ErrorBox, Meter, ModeNote, Spinner, Timer, Rating } from "../components/ui.jsx";
import { assessWritten, finalJudge, judgeReply, nextFollowUp, shortQuote } from "../lib/ai.js";
import { PRIOR, update, overall, conceptP, nextConcept, planScores, shouldStop, verdict, levelFor, levelWeight, replyTrust, LEVELS, STOP } from "../lib/planner.js";
import { db, getSettings, setSettings, useDB } from "../lib/store.js";
import { sessionMetrics } from "../lib/metrics.js";
import { summarise, EVENT_LABEL, PAGE_EVENTS } from "../lib/invigilator.js";
import { go } from "../lib/util.js";
import { nextItem } from "../lib/irt.js";

const WRITTEN_WEIGHT = 0.6; // a written answer could be AI-written, so it counts for less than the viva

/* typing and paste signals for one text box */
const INSERT_MIN = 30; // characters arriving in one input event without a paste: an auto-typer, a drop or a filled field

function useTyping(onInsert, startLen = 0) {
  const fresh = () => ({ start: Date.now(), firstKey: null, keys: 0, pastes: 0, pasteChars: 0, inserts: 0, insertChars: 0, len: startLen });
  const r = useRef(fresh());
  const reset = () => (r.current = fresh());
  const handlers = {
    onKeyDown: () => { const x = r.current; x.keys++; if (x.firstKey == null) x.firstKey = Date.now() - x.start; },
    onPaste: (e) => { const x = r.current; x.pastes++; x.pasteChars += (e.clipboardData?.getData("text") || "").length; },
    onInput: (e) => {
      const x = r.current, len = e.target.value.length, grew = len - x.len;
      x.len = len;
      const kind = e.nativeEvent?.inputType || "";
      if (grew >= INSERT_MIN && kind !== "insertFromPaste") { x.inserts++; x.insertChars += grew; onInsert && onInsert(grew); }
    },
  };
  const stats = () => { const x = r.current; return { keys: x.keys, pastes: x.pastes, pasteChars: x.pasteChars, inserts: x.inserts, insertChars: x.insertChars, voiceChars: x.voiceChars || 0, firstKeyMs: x.firstKey, ms: Date.now() - x.start }; };
  // text the app itself put in the box (speech): move the baseline so it is not read as an insertion
  const sync = (len, voiceAdded = 0) => { r.current.len = len; r.current.voiceChars = (r.current.voiceChars || 0) + voiceAdded; };
  return { handlers, stats, reset, sync };
}

/* window focus, copying and a second screen: signals from the page itself, with or without the camera */
function usePageSignals(log) {
  const logRef = useRef(log);
  logRef.current = log;
  useEffect(() => {
    let blurT = null;
    // a short blur (a system dialog, a notification) is ignored; two seconds away is recorded
    const onBlur = () => { if (!document.hidden) blurT = setTimeout(() => logRef.current("window_blur", "Another window was in front"), 2000); };
    const onFocus = () => { clearTimeout(blurT); blurT = null; };
    const onCopy = () => logRef.current("copy", (String(window.getSelection?.() || "").length || 0) + " characters");
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("copy", onCopy);
    if (window.screen?.isExtended) logRef.current("second_screen", "The browser reports more than one display");
    return () => { clearTimeout(blurT); window.removeEventListener("blur", onBlur); window.removeEventListener("focus", onFocus); document.removeEventListener("copy", onCopy); };
  }, []);
}

export default function Sit({ id }) {
  const d = useDB();
  const s = d.sessions.find((x) => x.id === id);
  const ex = s ? d.exams.find((e) => e.id === s.examId) : null;
  if (!s || !ex) return <div className="wrap section"><div className="card empty"><h3>Session not found on this device</h3><p style={{ marginTop: 8 }}><a href="#/join">Start a new one</a></p></div></div>;
  if (s.status !== "in_progress") return <Result s={s} ex={ex} />;
  return <Runner s={s} ex={ex} />;
}

function Runner({ s, ex }) {
  const settings = getSettings();
  const idx = s.items.findIndex((i) => i.status !== "done");
  const item = s.items[idx];
  const q = ex.questions.find((x) => x.id === item.qid);
  const concepts = useMemo(() => q.conceptIds.map((cid) => ex.concepts.find((c) => c.id === cid)).filter(Boolean), [q, ex.concepts]);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState("");
  const inflight = useRef("");
  const camEvents = useRef([]);

  const patchItem = useCallback((fn) => db.patchSession(s.id, (x) => { x.items[idx] = fn(x.items[idx]); return x; }), [s.id, idx]);
  const fresh = () => db.session(s.id).items[idx];

  // integrity events from the camera and tab, merged with paste events
  const onCam = useCallback((st) => {
    const evs = st.events || [];
    if (evs.length === camEvents.current.length) return;
    camEvents.current = evs;
    db.patchSession(s.id, (x) => {
      const page = (x.invig.events || []).filter((e) => PAGE_EVENTS.has(e.type));
      x.invig.events = [...evs, ...page].sort((a, b) => a.t - b.t);
      x.invig.camera = st.status;
      return x;
    });
  }, [s.id]);
  useEffect(() => {
    if (ex.settings.invigilator) return;
    const f = () => { if (document.hidden) db.patchSession(s.id, (x) => { x.invig.events.push({ t: Date.now(), type: "tab_switch", detail: "" }); return x; }); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [s.id, ex.settings.invigilator]);
  const logPage = useCallback((type, detail = "") => db.patchSession(s.id, (x) => {
    const evs = x.invig.events || (x.invig.events = []);
    const last = [...evs].reverse().find((e) => e.type === type);
    if (type !== "paste" && type !== "text_inserted" && last && Date.now() - last.t < 4000) return x; // no bursts of the same signal
    evs.push({ t: Date.now(), type, detail });
    return x;
  }), [s.id]);
  const logPaste = (n) => logPage("paste", n + " characters");
  const onInsert = useCallback((n) => logPage("text_inserted", n + " characters at once"), [logPage]);
  usePageSignals(logPage);

  /* the state machine: each status triggers one AI step */
  const step = useCallback(async () => {
    const it = fresh();
    const key = it.status + ":" + (it.transcript?.length || 0) + ":" + (it.transcript?.[it.transcript.length - 1]?.reply != null);
    if (inflight.current === key) return;
    inflight.current = key;
    setErr(null);
    try {
      if (it.status === "assessing") {
        setBusy("Reading your answer…");
        const a = await assessWritten({ question: q, variantText: it.variantText, answer: it.written, concepts: ex.concepts });
        // the starting belief per concept comes from the last applied cohort calibration, if any
        const pri = ex.calibration?.conceptPriors || {};
        const start = Object.fromEntries(q.conceptIds.map((c) => [c, pri[c] ? { a: pri[c].a, b: pri[c].b } : { ...PRIOR }]));
        let b = start;
        const prior = overall(b);
        a.perConcept.forEach((p) => (b = update(b, p.conceptId, p.evidence, p.weight * WRITTEN_WEIGHT)));
        patchItem((x) => ({ ...x, assess: a, belief: b, traj: [{ label: "Prior", p: prior }, { label: "Written", p: overall(b) }], transcript: [], prior: start, status: "viva" }));
      } else if (it.status === "viva") {
        const tr = it.transcript || [];
        const last = tr[tr.length - 1];
        if (last && last.reply == null) return; // waiting for the student
        const asked = tr.map((t) => t.conceptId);
        const stop = shouldStop(it.belief, tr, ex.settings.followupsMax);
        if (stop.stop && tr.length >= 1) { patchItem((x) => ({ ...x, stopReason: stop.reason, status: "final" })); return; }
        const doConsistency = tr.length === 2 && ex.settings.followupsMax >= 3 && !tr.some((t) => t.mode === "consistency");
        const plan = planScores(it.belief, asked);
        let cid = doConsistency ? q.conceptIds[0] : nextConcept(it.belief, asked) || q.conceptIds[tr.length % q.conceptIds.length];
        const concept = concepts.find((c) => c.id === cid) || concepts[0];
        const level = doConsistency ? "apply" : levelFor(it.belief, concept.id);
        setBusy(doConsistency ? "Preparing a consistency check…" : `Preparing a ${LEVELS[level].label.toLowerCase()} question on ${concept.name.toLowerCase()}…`);
        const quote = it.assess?.perConcept?.find((p) => p.quote)?.quote || shortQuote(it.written);
        const fu = await nextFollowUp({ question: q, variantText: it.variantText, written: it.written, transcript: tr, concept, mode: doConsistency ? "consistency" : "probe", quote, n: tr.length + 1, level });
        const top = plan.find((r) => r.id === concept.id);
        const other = plan.find((r) => r.id !== concept.id);
        const why = doConsistency ? "Checks that an earlier claim holds when asked again."
          : `${concept.name} is ${Math.round(conceptP(it.belief, concept.id) * 100)}% sure; one more answer is expected to settle ${top ? Math.round(top.gain * 100) : 0}% of the remaining doubt${other ? `, against ${Math.round(other.gain * 100)}% for ${concepts.find((c) => c.id === other.id)?.name || "the next concept"}` : ""}. Asked at ${LEVELS[level].label.toLowerCase()} level.`;
        patchItem((x) => ({ ...x, transcript: [...(x.transcript || []), { conceptId: concept.id, mode: doConsistency ? "consistency" : "probe", level, question: fu.question, intent: fu.intent, expected: fu.expected, askedAt: Date.now(), reply: null, why, plan: plan.map((r) => ({ id: r.id, gain: +r.gain.toFixed(3), p: +r.p.toFixed(3) })) }] }));
      } else if (it.status === "judging") {
        const tr = it.transcript;
        const t = tr[tr.length - 1];
        const concept = concepts.find((c) => c.id === t.conceptId) || concepts[0];
        setBusy("Checking your reply…");
        const j = await judgeReply({ question: q, variantText: it.variantText, concept, followup: t, reply: t.reply, transcript: tr.slice(0, -1), written: it.written, timedOut: t.timedOut, mode: t.mode });
        let b = it.belief;
        const { factor, why: wNote } = replyTrust(t);
        // a consistency check speaks to ownership of the whole answer, so it updates every concept a little
        if (t.mode === "consistency") q.conceptIds.forEach((cid) => (b = update(b, cid, j.consistent ? j.evidence : 0.1, (j.consistent ? 0.5 : 0.9) * factor)));
        else b = update(b, concept.id, j.evidence, j.weight * levelWeight(t.level, j.evidence) * factor);
        const p = overall(b);
        patchItem((x) => {
          const trx = [...x.transcript];
          trx[trx.length - 1] = { ...trx[trx.length - 1], judge: j, pAfter: p, trust: factor, trustNote: wNote };
          return { ...x, belief: b, transcript: trx, traj: [...x.traj, { label: `Follow-up ${trx.length}`, p }], status: "viva" };
        });
      } else if (it.status === "final") {
        setBusy("Two AI judges are marking independently…");
        const args = { question: q, variantText: it.variantText, written: it.written, transcript: it.transcript, concepts: ex.concepts, belief: it.belief };
        const [A, B] = await Promise.all([finalJudge({ ...args, judge: "A" }), finalJudge({ ...args, judge: "B" })]);
        db.patchSession(s.id, (x) => {
          x.items[idx] = { ...x.items[idx], judges: { A, B }, status: "done" };
          // adaptive testing: pick the next question from what this answer showed about the student
          if (x.plan?.adaptive && x.items.length < x.plan.total) { const nx = nextItem(ex, x, db.sessions()); if (nx) { x.items.push(nx); return x; } }
          if (x.items.every((i) => i.status === "done")) { x.status = "awaiting_review"; x.finishedAt = Date.now(); }
          return x;
        });
      }
    } catch (e) {
      setErr(e); // no automatic retry: the student or examiner presses Try again
    }
    setBusy("");
  }, [q, ex, concepts, patchItem]);

  useEffect(() => { if (["assessing", "viva", "judging", "final"].includes(item.status)) step(); }, [item.status, item.transcript?.length, item.transcript?.[item.transcript?.length - 1]?.reply, step]);

  const showMeter = settings.showMeter;
  return (
    <div className="wrap section" style={{ paddingTop: 24 }}>
      <div className="spread" style={{ marginBottom: 14 }}>
        <div>
          <p className="small muted">{ex.title} · {s.candidate}{(s.plan?.total || s.items.length) > 1 ? ` · Question ${idx + 1} of ${s.plan?.total || s.items.length}` : ""}</p>
          <h3 style={{ marginTop: 2 }}>{item.status === "write" ? "Written answer" : item.status === "done" ? "Done" : "Viva"}</h3>
        </div>
        <Progress item={item} max={ex.settings.followupsMax} />
      </div>
      <ModeNote />
      <div style={{ display: "grid", gridTemplateColumns: showMeter || ex.settings.invigilator ? "minmax(0,1fr) 340px" : "minmax(0,1fr)", gap: 20, alignItems: "start", marginTop: 14 }} id="sitgrid">
        <main className="stack">
          <div className="card pad">
            <div className="row" style={{ gap: 6 }}>
              {concepts.map((c) => <span key={c.id} className="chip">{c.name}</span>)}
              <span className="chip a">Your version: {item.variantId.toUpperCase()}</span>
              {item.pick && <span className="chip n" title={item.pick.why} id="adaptivechip">Chosen for you</span>}
            </div>
            <p style={{ marginTop: 12, fontSize: 17.5, lineHeight: 1.6 }}>{item.variantText}</p>
          </div>
          {item.status === "write" ? (
            <Writer item={item} sid={s.id} idx={idx} onInsert={onInsert} onSubmit={(written, typing) => { if (typing.pastes) logPaste(typing.pasteChars); patchItem((x) => ({ ...x, written, typing, status: "assessing" })); }} />
          ) : (
            <Viva item={item} ex={ex} busy={busy} onInsert={onInsert} extraTime={s.accommodation?.extraTime} onReply={(reply, timedOut, typing, voice) => {
              if (typing.pastes) logPaste(typing.pasteChars);
              patchItem((x) => { const tr = [...x.transcript]; tr[tr.length - 1] = { ...tr[tr.length - 1], reply, timedOut, voice: !!voice, ms: Date.now() - tr[tr.length - 1].askedAt, typing }; return { ...x, transcript: tr, status: "judging" }; });
            }} />
          )}
          {showMeter && <div className="mob-only"><Examiner item={item} concepts={concepts} /></div>}
          <ErrorBox error={err} onRetry={() => { inflight.current = ""; step(); }} onOffline={() => { setSettings({ offline: true }); setErr(null); inflight.current = ""; setTimeout(step, 50); }} />
        </main>
        {(showMeter || ex.settings.invigilator) && (
          <aside className="stack" style={{ position: "sticky", top: 84 }}>
            {ex.settings.invigilator && <CameraPanel active onChange={onCam} compact />}
            {showMeter && <div className="desk-only"><Examiner item={item} concepts={concepts} /></div>}
          </aside>
        )}
      </div>
      <style>{`@media(max-width:940px){#sitgrid{grid-template-columns:minmax(0,1fr)!important}#sitgrid aside{position:static!important;order:-1}}`}</style>
    </div>
  );
}

function Progress({ item, max }) {
  const n = item.transcript?.length || 0;
  const steps = ["Write", ...Array.from({ length: max }, (_, i) => `F${i + 1}`)];
  const at = item.status === "write" ? 0 : Math.min(max, n);
  return (
    <div className="row" style={{ gap: 4 }} aria-label="Progress">
      {steps.map((t, i) => (
        <span key={t} className="num" style={{ fontSize: 12, padding: "4px 8px", borderRadius: 7, background: i < at || (i === 0 && item.status !== "write") ? "#1E2761" : i === at ? "#E8A33D" : "#E3E7F0", color: i < at || (i === 0 && item.status !== "write") ? "#fff" : i === at ? "#0B1229" : "#8B94AD" }}>{t}</span>
      ))}
    </div>
  );
}

/* drafts live in this browser until the answer is submitted, so a reload or a crash loses nothing */
const draftKey = (sid, idx) => `eduease.draft.${sid}.${idx}`;
const readDraft = (sid, idx) => { try { return JSON.parse(localStorage.getItem(draftKey(sid, idx)) || "null"); } catch { return null; } };
const clearDraft = (sid, idx) => { try { localStorage.removeItem(draftKey(sid, idx)); } catch {} };

function Writer({ item, sid, idx, onSubmit, onInsert }) {
  const draft = useMemo(() => readDraft(sid, idx), [sid, idx]);
  const [text, setText] = useState(item.written || draft?.text || "");
  const [savedAt, setSavedAt] = useState(draft?.t || null);
  const ty = useTyping(onInsert, (item.written || draft?.text || "").length);
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => { try { const at = Date.now(); localStorage.setItem(draftKey(sid, idx), JSON.stringify({ text, t: at })); setSavedAt(at); } catch {} }, 600);
    return () => clearTimeout(t);
  }, [text, sid, idx]);
  const goal = Math.min(1, words / 80);
  const submit = () => { if (words < 12) return; clearDraft(sid, idx); onSubmit(text.trim(), ty.stats()); };
  return (
    <div className="stack">
      {draft?.text && !item.written && <div className="note green small" id="draftnote"><span>Your draft from <b className="num">{new Date(draft.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</b> was restored.</span></div>}
      <div className="paper">
        <textarea value={text} onChange={(e) => setText(e.target.value)} {...ty.handlers}
          onKeyDown={(e) => { ty.handlers.onKeyDown(e); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }}
          placeholder="Write your answer here. Show your working and explain your reasoning." aria-label="Your written answer" />
        <div className="wordbar" aria-hidden="true"><i style={{ width: `${goal * 100}%`, background: words >= 80 ? "#1F7A57" : "#E8A33D" }} /></div>
      </div>
      <div className="spread">
        <span className="small muted">
          <span className="num">{words}</span> words · aim for 80 to 200
          {words > 200 && <span style={{ color: "#9a6212" }}> · a little long</span>}
          {savedAt && <span className="faint" id="draftsaved"> · draft saved</span>}
        </span>
        <button className="btn primary lg" disabled={words < 12} onClick={submit} title="Ctrl or Cmd + Enter">Submit answer</button>
      </div>
    </div>
  );
}

function Viva({ item, ex, busy, onReply, onInsert, extraTime }) {
  const tr = item.transcript || [];
  const pending = tr.length && tr[tr.length - 1].reply == null ? tr[tr.length - 1] : null;
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [tr.length, pending, busy]);
  return (
    <div className="stack">
      <div className="card pad" style={{ background: "#FAFBFE" }}>
        <p className="tiny muted">Your written answer</p>
        <p className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{item.written}</p>
      </div>
      {tr.map((t, i) => (
        <div key={i} className="stack rise">
          <Bubble who="ai" n={i + 1} mode={t.mode} level={t.level}>{t.question}</Bubble>
          {t.reply != null && <Bubble who="me" timedOut={t.timedOut} voice={t.voice}>{t.reply || "(no answer)"}</Bubble>}
        </div>
      ))}
      {pending && <Composer key={tr.length} seconds={Math.round(ex.settings.seconds * (extraTime || 1))} question={pending.question} onSend={onReply} onInsert={onInsert} />}
      {busy && !pending && <div className="row small muted" style={{ padding: "6px 4px" }}><Spinner dark /> {busy}</div>}
      <div ref={end} />
    </div>
  );
}

function Bubble({ who, n, mode, level, timedOut, voice, children }) {
  const ai = who === "ai";
  return (
    <div style={{ display: "flex", justifyContent: ai ? "flex-start" : "flex-end" }}>
      <div style={{ maxWidth: "88%", background: ai ? "#1E2761" : "#fff", color: ai ? "#fff" : "var(--ink)", border: ai ? "0" : "1px solid #E3E7F0", borderRadius: ai ? "4px 16px 16px 16px" : "16px 4px 16px 16px", padding: "12px 16px", boxShadow: "var(--shadow)" }}>
        {ai && <p className="mono" style={{ fontSize: 12, color: "#E8A33D", fontWeight: 600, marginBottom: 4 }}>{mode === "consistency" ? "Consistency check" : `Follow-up ${n}`}{level && mode !== "consistency" ? ` · ${LEVELS[level]?.label}` : ""}</p>}
        {!ai && voice && <p className="tiny" style={{ color: "#5B6582", fontWeight: 600, marginBottom: 4 }}>Spoken</p>}
        {!ai && timedOut && <p className="tiny" style={{ color: "#C4453C", fontWeight: 600, marginBottom: 4 }}>Time ran out</p>}
        <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.55 }}>{children}</p>
      </div>
    </div>
  );
}

const SpeechRec = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const readPref = () => { try { return localStorage.getItem("eduease.viva.readAloud") === "1"; } catch { return false; } };

function Composer({ seconds, question, onSend, onInsert }) {
  const [text, setText] = useState("");
  const [left, setLeft] = useState(seconds);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [voiceErr, setVoiceErr] = useState("");
  const [readAloud, setReadAloud] = useState(readPref);
  const usedVoice = useRef(false);
  const rec = useRef(null);
  const sent = useRef(false);
  const ty = useTyping(onInsert);
  const ta = useRef(null);
  const send = useCallback((timedOut) => {
    if (sent.current) return;
    sent.current = true;
    try { rec.current?.stop(); } catch {}
    onSend(ta.current?.value.trim() || "", timedOut, ty.stats(), usedVoice.current);
  }, [onSend]);
  useEffect(() => { ta.current?.focus(); const t = setInterval(() => setLeft((l) => l - 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (left <= 0) send(true); }, [left, send]);
  // read the question aloud if the student asked for it (the browser's own voice, on this device)
  useEffect(() => {
    if (!readAloud || !window.speechSynthesis || !question) return;
    const u = new SpeechSynthesisUtterance(question);
    u.lang = "en-IN"; u.rate = 0.98;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
    return () => window.speechSynthesis.cancel();
  }, [readAloud, question]);
  useEffect(() => () => { try { rec.current?.abort(); } catch {} }, []);

  const toggleVoice = () => {
    if (listening) { try { rec.current?.stop(); } catch {} return; }
    setVoiceErr("");
    const r = new SpeechRec();
    r.lang = "en-IN"; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let fin = "", mid = "";
      for (let i = e.resultIndex; i < e.results.length; i++) (e.results[i].isFinal ? (fin += e.results[i][0].transcript) : (mid += e.results[i][0].transcript));
      setInterim(mid);
      if (fin.trim()) {
        usedVoice.current = true;
        setText((cur) => { const next = (cur.trim() ? cur.trim() + " " : "") + fin.trim(); ty.sync(next.length, fin.trim().length); return next; });
      }
    };
    r.onerror = (e) => setVoiceErr(e.error === "not-allowed" ? "Microphone permission was refused. You can still type." : "Voice input stopped. You can still type.");
    r.onend = () => { setListening(false); setInterim(""); };
    rec.current = r;
    try { r.start(); setListening(true); window.speechSynthesis?.cancel(); } catch { setVoiceErr("Voice input could not start. You can still type."); }
  };

  return (
    <div className="card rise" style={{ padding: 14, borderColor: "#CADCFC", boxShadow: "0 0 0 4px rgba(202,220,252,.45), var(--shadow)" }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 12, alignItems: "start" }}>
        <div>
          <textarea ref={ta} value={text} onChange={(e) => setText(e.target.value)} {...ty.handlers} rows={3} style={{ minHeight: 96 }} placeholder={listening ? "Listening… speak your answer." : "Answer in two or three sentences, in your own words."}
            onKeyDown={(e) => { ty.handlers.onKeyDown(e); if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) send(false); }} aria-label="Your reply" />
          {interim && <p className="small faint" style={{ marginTop: 6, fontStyle: "italic" }} aria-live="polite">{interim}</p>}
        </div>
        <Timer left={Math.max(0, left)} total={seconds} />
      </div>
      <div className="spread" style={{ marginTop: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          {SpeechRec && (
            <button type="button" className={"btn sm " + (listening ? "danger" : "ghost")} onClick={toggleVoice} aria-pressed={listening} id="voicebtn">
              <span className={listening ? "recdot" : ""} aria-hidden="true">{listening ? "" : "🎙"}</span>{listening ? "Stop speaking" : "Answer by voice"}
            </button>
          )}
          {window.speechSynthesis && (
            <button type="button" className="btn sm quiet" aria-pressed={readAloud} onClick={() => { const v = !readAloud; setReadAloud(v); try { localStorage.setItem("eduease.viva.readAloud", v ? "1" : "0"); } catch {} if (!v) window.speechSynthesis.cancel(); }}>
              {readAloud ? "Read aloud: on" : "Read aloud: off"}
            </button>
          )}
          <span className="tiny faint desk-only"><span className="kbd">Ctrl</span> + <span className="kbd">Enter</span> sends</span>
        </div>
        <button className="btn primary" disabled={!text.trim()} onClick={() => send(false)}>Send reply</button>
      </div>
      {voiceErr && <p className="tiny" style={{ marginTop: 8, color: "#9a6212" }}>{voiceErr}</p>}
      {SpeechRec && <p className="tiny faint" style={{ marginTop: 8 }}>Voice is turned into text by your browser's speech service, which may send the audio to its provider (Google, in Chrome). EduEase keeps only the text.</p>}
    </div>
  );
}

function Examiner({ item, concepts }) {
  const tr = item.transcript || [];
  const traj = item.traj || [];
  const last = tr[tr.length - 1];
  return (
    <div className="card pad">
      <div className="spread">
        <h4>Examiner view</h4>
        <span className="chip b">Live</span>
      </div>
      <p className="tiny muted" style={{ marginTop: 2 }}>Shown for the demo. Students would not see this.</p>
      {traj.length ? (
        <>
          <p className="small" style={{ marginTop: 12, fontWeight: 600 }}>Confidence the student understands</p>
          <ConfidenceChart points={traj} height={190} compact />
          <div className="stack" style={{ marginTop: 10 }}>
            {concepts.map((c) => { const p = item.belief ? conceptP(item.belief, c.id) : 0; const v = verdict(p); return <Meter key={c.id} value={p} tone={v.tone === "g" ? "g" : v.tone === "r" ? "r" : "navy"} label={c.name} right={Math.round(p * 100) + "%"} />; })}
          </div>
          {last && (
            <div style={{ marginTop: 14, background: "#F5F6FA", borderRadius: 12, padding: 12 }}>
              <p className="tiny muted">Planner chose this follow-up because</p>
              <p className="small" style={{ marginTop: 4 }}>{last.why}</p>
              {last.judge && <p className="small" style={{ marginTop: 8 }}><b>Judged:</b> {last.judge.note} <span className="num faint">({Math.round(last.judge.evidence * 100)}% evidence)</span></p>}
              {last.trustNote && <p className="tiny" style={{ marginTop: 6, color: "#9a6212" }}>{last.trustNote}</p>}
              {last.plan?.length > 1 && (
                <div style={{ marginTop: 10 }}>
                  <p className="tiny muted">Expected information gain when this was asked</p>
                  {last.plan.map((r) => <Meter key={r.id} value={Math.min(1, r.gain / 0.6)} tone={r.id === last.conceptId ? "a" : "navy"} label={concepts.find((c) => c.id === r.id)?.name} right={Math.round(r.gain * 100) + "%"} />)}
                </div>
              )}
            </div>
          )}
          <p className="tiny faint" style={{ marginTop: 10 }}>Stops when every concept is above {Math.round(STOP * 100)}% or below {Math.round((1 - STOP) * 100)}%, or the follow-up limit is reached.</p>
        </>
      ) : <p className="small muted" style={{ marginTop: 12 }}>The confidence line starts once the written answer is in.</p>}
    </div>
  );
}

/* ---------------- result ---------------- */
function Result({ s, ex }) {
  const m = sessionMetrics(s);
  const item = s.items[0];
  const p = item?.traj?.[item.traj.length - 1]?.p ?? 0;
  const v = verdict(p);
  const inv = summarise((s.invig?.events || []).filter((e) => e.type !== "paste"));
  return (
    <div className="wrap section" style={{ maxWidth: 980 }}>
      <div className="card pad rise" style={{ textAlign: "center", padding: "36px 24px" }}>
        <span className={"chip " + v.tone} style={{ fontSize: 14, padding: "6px 14px" }}>{v.label}</span>
        <h2 style={{ marginTop: 14 }}>Your answers are with the examiner</h2>
        <p className="muted" style={{ marginTop: 8 }}>A faculty member reviews the evidence and decides the final mark. Below is what they see, shown here for the demo.</p>
      </div>
      <div className="grid3" style={{ marginTop: 18 }}>
        <div className="card kpi"><p className="small muted">Written score</p><p className="v">{m.written != null ? Math.round(m.written) : "–"}</p><p className="d">The answer on its own</p></div>
        <div className="card kpi"><p className="small muted">Verified score</p><p className="v">{m.verified != null ? Math.round(m.verified) : "–"}</p><p className="d">After the viva, average of two AI judges</p></div>
        <div className="card kpi"><p className="small muted">Integrity</p><p className="v" style={{ color: inv.level === "low" ? "#1F7A57" : inv.level === "medium" ? "#9a6212" : "#C4453C" }}>{inv.level === "low" ? "Clear" : inv.level === "medium" ? "Check" : "Review"}</p><p className="d">{Object.entries(inv.counts).map(([k, n]) => `${EVENT_LABEL[k] || k}${n > 1 ? " ×" + n : ""}`).join(", ") || "No events"}</p></div>
      </div>
      <div className="card pad" style={{ marginTop: 18 }}>
        <h3>How confidence changed during the viva</h3>
        <div style={{ marginTop: 10 }}><ConfidenceChart points={item?.traj || []} height={240} /></div>
      </div>
      <Survey s={s} />
      <div className="row" style={{ marginTop: 20, justifyContent: "center" }}>
        <button className="btn primary lg" onClick={() => go("review/" + s.id)}>Open the examiner's review</button>
        <button className="btn ghost lg" onClick={() => go("join/" + ex.code)}>Next student</button>
      </div>
    </div>
  );
}

export const STATEMENTS = [
  ["fair", "The follow-up questions were a fair test of my understanding."],
  ["useful", "This format was useful for showing what I know."],
  ["f3", "The questions were clear."],
  ["f4", "The time for each follow-up was enough."],
  ["f5", "I would be comfortable with this format in a real exam."],
];
function Survey({ s }) {
  const sv = s.survey || {};
  const set = (k, v) => db.patchSession(s.id, (x) => { x.survey = { ...(x.survey || {}), [k]: v, at: Date.now() }; return x; });
  const [liked, setLiked] = useState(sv.liked || "");
  const [change, setChange] = useState(sv.change || "");
  const all = STATEMENTS.every(([k]) => sv[k]);
  return (
    <div className="card pad" style={{ marginTop: 18 }} id="survey">
      <h3>Your feedback, about two minutes</h3>
      <p className="small muted" style={{ marginTop: 4 }}>Optional. It never changes your mark. 1 is strongly disagree, 5 is strongly agree.</p>
      <div className="stack" style={{ marginTop: 12, gap: 10 }}>
        {STATEMENTS.map(([k, t]) => <Rating key={k} label={t} value={sv[k]} onPick={(v) => set(k, v)} name={k} />)}
      </div>
      <div className="grid2" style={{ marginTop: 12, gap: 10 }}>
        <label className="small">What worked well?<textarea rows={2} value={liked} onChange={(e) => setLiked(e.target.value)} onBlur={() => set("liked", liked.trim())} aria-label="What worked well?" style={{ marginTop: 4, minHeight: 60 }} /></label>
        <label className="small">What should change?<textarea rows={2} value={change} onChange={(e) => setChange(e.target.value)} onBlur={() => set("change", change.trim())} aria-label="What should change?" style={{ marginTop: 4, minHeight: 60 }} /></label>
      </div>
      {all && <p className="small" style={{ marginTop: 10, color: "#1F7A57" }}>Thank you. Saved.</p>}
    </div>
  );
}
