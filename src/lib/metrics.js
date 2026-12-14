import { summarise, EVENT_LABEL } from "./invigilator.js";
import { avg } from "./util.js";
import { db } from "./store.js";
import { sharedIndex, styleShift } from "./forensics.js";

export function sessionMetrics(s) {
  const items = (s.items || []).filter((i) => i.status === "done" || i.judges);
  const written = avg(items.map((i) => i.assess?.writtenScore).filter((x) => x != null));
  const verifiedByItem = items.map((i) => (i.judges?.A && i.judges?.B ? (i.judges.A.score + i.judges.B.score) / 2 : null)).filter((x) => x != null);
  const verified = avg(verifiedByItem);
  const confidence = avg(items.map((i) => i.traj?.[i.traj.length - 1]?.p).filter((x) => x != null));
  const gap = avg(items.map((i) => (i.judges?.A && i.judges?.B ? Math.abs(i.judges.A.score - i.judges.B.score) : null)).filter((x) => x != null));
  const pastes = (s.items || []).reduce((a, i) => a + (i.typing?.pastes || 0) + (i.transcript || []).reduce((b, t) => b + (t.typing?.pastes || 0), 0), 0);
  const events = [...(s.invig?.events || [])];
  const inv = summarise(events.filter((e) => e.type !== "paste"));
  const inconsistent = (s.items || []).some((i) => (i.transcript || []).some((t) => t.judge && t.judge.consistent === false));
  const flags = [];
  if (inv.level !== "low") flags.push({ key: "invig", tone: inv.level === "high" ? "r" : "a", text: describeEvents(inv.counts) });
  if (pastes) flags.push({ key: "paste", tone: pastes > 1 ? "r" : "a", text: `${pastes} paste${pastes > 1 ? "s" : ""}` });
  if (inconsistent) flags.push({ key: "drift", tone: "r", text: "Drift at consistency check" });
  if (gap != null && gap >= 15) flags.push({ key: "judges", tone: "a", text: `Judges differ by ${Math.round(gap)}` });
  if (written != null && verified != null && written - verified >= 20) flags.push({ key: "gap", tone: "r", text: "Written score not backed by viva" });
  const shared = sharedIndex(db.sessions())[s.id];
  if (shared) flags.push({ key: "shared", tone: "r", text: `Answer ${Math.round(shared.sim * 100)}% the same as ${shared.with}` });
  const shift = (s.items || []).map(styleShift).filter(Boolean).sort((a, b) => b.score - a.score)[0] || null;
  if (shift?.flag) flags.push({ key: "style", tone: "a", text: "Writing style differs from viva replies" });
  const final = s.review?.finalScore ?? (verified != null ? Math.round(verified) : null);
  return { written, verified, confidence, gap, pastes, inv, flags, final, shared, shift, risky: flags.some((f) => f.tone === "r") };
}

function describeEvents(c) {
  const order = ["phone", "extra_person", "second_device", "notes_seen", "virtual_camera", "frozen_feed", "camera_blocked", "camera_off", "text_inserted", "tab_switch", "window_blur", "copy", "second_screen", "face_absent", "face_partial", "looking_away", "eyes_away", "talking"];
  return order.filter((k) => c[k]).map((k) => (c[k] > 1 ? `${EVENT_LABEL[k]} ×${c[k]}` : EVENT_LABEL[k])).slice(0, 2).join(", ");
}

export function statusChip(s) {
  if (s.status === "in_progress") return ["b", "In progress"];
  if (s.status === "reviewed") return ["g", "Reviewed"];
  return ["a", "Awaiting review"];
}
