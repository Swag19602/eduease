import { useEffect, useState } from "react";

export const uid = (p = "") => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const code = () => {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return "EDU-" + a[Math.floor(Math.random() * a.length)] + Math.floor(1000 + Math.random() * 9000);
};
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const pct = (x) => Math.round(x * 100);
export const fmtMs = (ms) => {
  if (ms == null || !isFinite(ms)) return "–";
  const s = Math.round(ms / 1000);
  if (s < 60) return s + " s";
  const m = Math.floor(s / 60), r = s % 60;
  return m + " min " + String(r).padStart(2, "0") + " s";
};
export const fmtMin = (ms) => (ms == null ? "–" : (ms / 60000).toFixed(1) + " min");
export const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export const fmtDate = (t) => new Date(t).toLocaleDateString([], { day: "numeric", month: "short" }) + ", " + fmtTime(t);
export const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

export function useRoute() {
  const get = () => (location.hash.replace(/^#\/?/, "") || "").split("/").filter(Boolean);
  const [r, setR] = useState(get);
  useEffect(() => {
    const f = () => { setR(get()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return r;
}
export const go = (path) => { location.hash = "#/" + path.replace(/^\/+/, ""); };

export function useNow(on = true, every = 250) {
  const [t, setT] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const i = setInterval(() => setT(Date.now()), every);
    return () => clearInterval(i);
  }, [on, every]);
  return t;
}

export function download(name, text, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
