// Verified-understanding credential: a shareable record of a faculty-approved result.
// The whole record travels inside the link, with a SHA-256 fingerprint of its contents. The verify
// page recomputes the fingerprint, so an edited link shows as altered. This is tamper-evident, not a
// signed credential: without a server, anyone could make a new record with its own fingerprint.
// A production version would sign records on the institution's server.
import { sessionMetrics } from "./metrics.js";
import { conceptP } from "./planner.js";

export const issuable = (s) => s.status === "reviewed" && s.review?.decision && s.review.decision !== "viva" && s.review.finalScore != null;

export function buildRecord(s, ex) {
  const m = sessionMetrics(s);
  const concepts = [];
  s.items.forEach((it) => Object.keys(it.belief || {}).forEach((cid) => {
    const name = ex?.concepts.find((c) => c.id === cid)?.name || cid;
    if (!concepts.some((c) => c[0] === name)) concepts.push([name, Math.round(conceptP(it.belief, cid) * 100)]);
  }));
  return {
    v: 1, id: s.id, name: s.candidate, exam: ex?.title || "", code: ex?.code || "", level: ex?.level || "",
    date: new Date(s.finishedAt || s.startedAt).toISOString().slice(0, 10),
    written: m.written != null ? Math.round(m.written) : null, verified: m.verified != null ? Math.round(m.verified) : null,
    final: s.review.finalScore, decision: s.review.decision, followups: s.items.reduce((a, i) => a + (i.transcript?.length || 0), 0),
    concepts, integrity: m.flags.length ? "flags reviewed by faculty" : "no flags", sample: !!s.sample,
  };
}

const enc = (obj) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function decode(str) {
  try {
    const b = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
  } catch { return null; }
}
export async function fingerprint(rec) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(rec)));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);
}
export async function credentialLink(s, ex) {
  const rec = buildRecord(s, ex);
  const fp = await fingerprint(rec);
  return { rec, fp, hash: `verify/${enc(rec)}.${fp}`, url: `${location.origin}${location.pathname}#/verify/${enc(rec)}.${fp}` };
}
export async function check(param) {
  const [body, fp] = String(param || "").split(".");
  const rec = body ? decode(body) : null;
  if (!rec) return { state: "invalid" };
  const want = await fingerprint(rec);
  return { state: want === fp ? "intact" : "altered", rec, fp: want, given: fp };
}
