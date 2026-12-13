import { useEffect, useRef, useState } from "react";
import { Invigilator, EVENT_LABEL } from "../lib/invigilator.js";
import { fmtTime } from "../lib/util.js";

// Live camera with on-device checks. Calls onChange({status, faces, phone, away, events}).
export default function CameraPanel({ active = true, onChange, compact = false, showLog = true }) {
  const video = useRef(null);
  const inv = useRef(null);
  const [st, setSt] = useState({ status: "idle", faces: 0, phone: false, away: false, boxes: [], phoneBoxes: [], events: [] });
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    if (!active) return;
    const i = new Invigilator((s) => { setSt(s); cb.current && cb.current(s); });
    inv.current = i;
    i.start(video.current);
    return () => { i.stop(); inv.current = null; };
  }, [active]);

  const watching = st.status === "watching";
  const statusText = {
    idle: "Camera off", camera: "Opening camera…", loading: "Loading on-device checks…", watching: "Watching on this device",
    denied: st.error, nomodel: st.error,
  }[st.status] || "";
  const chips = watching ? [
    st.faces === 1 ? ["g", "1 face"] : st.faces === 0 ? ["r", "No face"] : ["r", `${st.faces} faces`],
    st.phone ? ["r", "Phone seen"] : ["g", "No phone"],
    st.away ? ["a", st.gaze ? `Looking ${st.gaze}` : "Looking away"] : ["g", "Facing screen"],
    ...(st.notes ? [["r", "Notes in view"]] : []),
    ...(st.device ? [["r", "Another device"]] : []),
    ...(st.eyes ? [["a", `Eyes ${st.eyes}`]] : []),
    ...(st.talking ? [["a", "Talking"]] : []),
    ...(st.dark ? [["r", "Too dark or covered"]] : []),
    ...(st.partial && !st.dark ? [["a", "Move into frame"]] : []),
    ...(st.frozen ? [["r", "Image not changing"]] : []),
    ...(st.faces === 1 && !st.calibrated ? [["b", "Calibrating"]] : []),
  ] : [];

  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className={compact ? "camwrap" : ""} style={{ position: "relative", background: "#0B1229", aspectRatio: compact ? "16 / 10" : "4 / 3" }}>
        <video ref={video} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)", display: "block" }} />
        <div style={{ position: "absolute", inset: 0, transform: "scaleX(-1)", pointerEvents: "none" }}>
          {st.boxes.map((b, i) => (
            <div key={"f" + i} style={{ position: "absolute", left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, border: `2px solid ${st.faces > 1 ? "#E06A5E" : "#3FB27F"}`, borderRadius: 10 }} />
          ))}
          {st.phoneBoxes.map((b, i) => (
            <div key={"p" + i} style={{ position: "absolute", left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, border: "2px solid #E8A33D", borderRadius: 6 }} />
          ))}
        </div>
        {["idle", "camera", "denied"].includes(st.status) && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#CADCFC", fontSize: 14, textAlign: "center", padding: 16 }}>{statusText}</div>
        )}
        {["loading", "nomodel"].includes(st.status) && (
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, background: "rgba(11,18,41,.72)", color: "#fff", fontSize: 12.5, padding: "8px 12px" }}>{st.status === "loading" ? "Loading on-device checks…" : "Checks paused: detection models did not load."}</div>
        )}
        <div style={{ position: "absolute", left: 10, top: 10, display: "flex", gap: 6, alignItems: "center", background: "rgba(11,18,41,.66)", color: "#fff", borderRadius: 99, padding: "4px 10px", fontSize: 12, fontWeight: 600 }}>
          <span style={{ width: 7, height: 7, borderRadius: 9, background: watching ? "#3FB27F" : "#8B94AD" }} /> AI invigilator
        </div>
      </div>
      <div style={{ padding: compact ? 10 : 14 }}>
        {watching ? (
          <div className="row" style={{ gap: 6 }}>{chips.map(([t, l]) => <span key={l} className={"chip " + t}>{l}</span>)}</div>
        ) : (
          <p className="tiny muted">{statusText}</p>
        )}
        <p className="tiny faint" style={{ marginTop: 8 }}>Runs on this device. No video is stored or sent.{watching && st.eyesModel === "loading" ? " Eye and mouth checks loading." : watching && st.eyesModel === "unavailable" ? " Eye and mouth checks unavailable here." : ""}</p>
        {showLog && st.events.length > 0 && (
          <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", maxHeight: 120, overflow: "auto" }}>
            {st.events.slice(-6).reverse().map((e) => (
              <li key={e.t + e.type} className="tiny spread" style={{ padding: "4px 0", borderTop: "1px solid #E3E7F0" }}>
                <span>{EVENT_LABEL[e.type] || e.type}</span><span className="num faint">{fmtTime(e.t)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
