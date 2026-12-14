// Local storage for exams, sessions and settings. Everything stays in this browser.
import { useEffect, useState } from "react";

const KEY = "eduease.data.v1";
const SKEY = "eduease.settings.v1";
const KKEY = "eduease.gemini.key";

const empty = () => ({ exams: [], sessions: [] });

function read() {
  if (typeof localStorage === "undefined") return empty(); // node, for the logic tests
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const d = JSON.parse(raw);
    return { exams: d.exams || [], sessions: d.sessions || [] };
  } catch {
    return empty();
  }
}

let cache = read();
const listeners = new Set();
let channel = null;
try { channel = new BroadcastChannel("eduease"); } catch { channel = null; }
if (channel) channel.onmessage = () => { cache = read(); listeners.forEach((f) => f()); };
// another tab changed the data, the settings or the Gemini key: refresh every view here too
if (typeof window !== "undefined") window.addEventListener("storage", (e) => {
  if (e.key === KEY) cache = read();
  if ([KEY, SKEY, KKEY, null].includes(e.key)) listeners.forEach((f) => f());
});

function write(next) {
  cache = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { console.warn("storage full?", e); }
  listeners.forEach((f) => f());
  if (channel) channel.postMessage("changed");
}

export const db = {
  get: () => cache,
  exams: () => cache.exams,
  sessions: () => cache.sessions,
  exam: (id) => cache.exams.find((e) => e.id === id),
  examByCode: (code) => cache.exams.find((e) => e.code.toUpperCase() === String(code || "").trim().toUpperCase()),
  session: (id) => cache.sessions.find((s) => s.id === id),
  saveExam(exam) {
    if (!cache.exams.some((e) => e.id === exam.id) && !exam.sample) audit("Exam created", `${exam.code} · ${exam.title}`);
    const exams = cache.exams.some((e) => e.id === exam.id) ? cache.exams.map((e) => (e.id === exam.id ? exam : e)) : [exam, ...cache.exams];
    write({ ...cache, exams });
  },
  deleteExam(id) {
    write({ exams: cache.exams.filter((e) => e.id !== id), sessions: cache.sessions.filter((s) => s.examId !== id) });
  },
  saveSession(s) {
    const sessions = cache.sessions.some((x) => x.id === s.id) ? cache.sessions.map((x) => (x.id === s.id ? s : x)) : [s, ...cache.sessions];
    write({ ...cache, sessions });
  },
  patchSession(id, fn) {
    const cur = cache.sessions.find((s) => s.id === id);
    if (!cur) return;
    db.saveSession(fn(structuredClone(cur)));
  },
  removeSamples() {
    write({ exams: cache.exams.filter((e) => !e.sample), sessions: cache.sessions.filter((s) => !s.sample) });
  },
  clearAll() { write(empty()); },
  replaceAll(d) { write({ exams: d.exams || [], sessions: d.sessions || [] }); },
};

export function useDB() {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
  return cache;
}

/* settings */
const defaults = {
  model: "gemini-3.8-flash",
  judgeModel: "gemini-3.6-flash",
  showMeter: true,
  invigilator: true,
  offline: false,
};
export function getSettings() {
  try { return { ...defaults, ...(JSON.parse(localStorage.getItem(SKEY) || "{}")) }; } catch { return { ...defaults }; }
}
export function setSettings(patch) {
  const next = { ...getSettings(), ...patch };
  try { localStorage.setItem(SKEY, JSON.stringify(next)); } catch {}
  listeners.forEach((f) => f());
  return next;
}
export function getKey() { try { return localStorage.getItem(KKEY) || ""; } catch { return ""; } }
// "…a1B2": enough to tell keys apart without showing the key
export function keyHint() { const k = getKey(); return k ? "…" + k.slice(-4) : ""; }
// the key is stored per site and per browser, so name the site in the UI
export const siteName = () => location.host || "this page";
export function setKey(k) {
  try { if (k) localStorage.setItem(KKEY, k.trim()); else localStorage.removeItem(KKEY); } catch {}
  listeners.forEach((f) => f());
}
export function aiMode() {
  const s = getSettings();
  return getKey() && !s.offline ? "live" : "offline";
}

/* workspace (organisation, plan, members) and an audit log of consequential actions */
const OKEY = "eduease.org.v1", AKEY = "eduease.audit.v1";
const orgDefaults = { name: "My institution", segment: "university", members: [{ name: "You", role: "Admin" }], retentionDays: 0 };
export function getOrg() { try { return { ...orgDefaults, ...(JSON.parse(localStorage.getItem(OKEY) || "{}")) }; } catch { return { ...orgDefaults }; } }
export function setOrg(patch) {
  const next = { ...getOrg(), ...patch };
  try { localStorage.setItem(OKEY, JSON.stringify(next)); } catch {}
  listeners.forEach((f) => f());
  return next;
}
export function getAudit() { try { return JSON.parse(localStorage.getItem(AKEY) || "[]"); } catch { return []; } }
export function audit(action, detail = "") {
  if (typeof localStorage === "undefined") return;
  const who = getOrg().members.find((m) => m.role === "Admin")?.name || "You";
  try { localStorage.setItem(AKEY, JSON.stringify([{ t: Date.now(), who, action, detail }, ...getAudit()].slice(0, 500))); } catch {}
}
