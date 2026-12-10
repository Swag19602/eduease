// On-device AI invigilator. Face and phone detection run in this browser with MediaPipe.
// No frames are stored or sent anywhere; only short event labels with timestamps are kept.
import { FilesetResolver, FaceDetector, ObjectDetector } from "@mediapipe/tasks-vision";

const REMOTE = {
  face: "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
  object: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite",
};
const LOCAL = { face: "models/blaze_face_short_range.tflite", object: "models/efficientdet_lite0.tflite" };

let shared = null; // models are loaded once per page
let source = "";
async function modelPath(kind) {
  const local = new URL(LOCAL[kind], document.baseURI).href;
  try {
    const r = await fetch(local, { method: "HEAD" });
    const len = Number(r.headers.get("content-length") || 0);
    const type = r.headers.get("content-type") || "";
    if (r.ok && !/text\/html/.test(type) && (len === 0 || len > 10000)) { source = "this site"; return local; }
  } catch {}
  source = "Google's model storage";
  return REMOTE[kind];
}
async function create(kind, vision, delegate) {
  const modelAssetPath = await modelPath(kind);
  if (kind === "face") return FaceDetector.createFromOptions(vision, { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", minDetectionConfidence: 0.55 });
  return ObjectDetector.createFromOptions(vision, { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", scoreThreshold: 0.35, maxResults: 5, categoryAllowlist: ["cell phone"] });
}
export async function loadModels() {
  if (shared) return shared;
  shared = (async () => {
    const vision = await FilesetResolver.forVisionTasks(new URL("mediapipe/wasm", document.baseURI).href);
    let face, object;
    try { [face, object] = await Promise.all([create("face", vision, "GPU"), create("object", vision, "GPU")]); }
    catch { [face, object] = await Promise.all([create("face", vision, "CPU"), create("object", vision, "CPU")]); }
    return { face, object };
  })();
  try { return await shared; } catch (e) { shared = null; throw e; }
}

// Loads the models and runs both detectors on a blank test frame. No camera is used.
export async function selfTest() {
  const t = performance.now();
  const m = await loadModels();
  const loadMs = performance.now() - t;
  const c = document.createElement("canvas");
  c.width = 320; c.height = 240;
  const g = c.getContext("2d");
  g.fillStyle = "#808080"; g.fillRect(0, 0, 320, 240);
  const ts = performance.now();
  const faces = m.face.detectForVideo(c, ts).detections.length;
  const phones = m.object.detectForVideo(c, ts + 1).detections.length;
  return { loadMs, faces, phones, source: source || "cache" };
}

export const EVENT_LABEL = {
  face_absent: "No face in view",
  extra_person: "Another person in view",
  phone: "Phone seen in frame",
  looking_away: "Looking away from the screen",
  tab_switch: "Left the exam tab",
  camera_off: "Camera turned off",
  paste: "Pasted text",
};
export const EVENT_SEVERITY = { face_absent: 1, extra_person: 2, phone: 2, looking_away: 1, tab_switch: 1, camera_off: 2, paste: 1 };

export class Invigilator {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.events = [];
    this.state = { status: "idle", faces: 0, phone: false, away: false, boxes: [], phoneBoxes: [], error: "" };
    this.timers = { noFace: null, extra: null, away: null };
    this.phoneHits = 0;
    this.lastFace = 0;
    this.lastObj = 0;
    this.raf = 0;
    this.onVis = () => { if (document.hidden) this.log("tab_switch", "Tab hidden"); };
  }
  emit() { this.onUpdate && this.onUpdate({ ...this.state, events: [...this.events] }); }
  log(type, detail = "") {
    const last = this.events[this.events.length - 1];
    if (last && last.type === type && Date.now() - last.t < 4000) return;
    this.events.push({ t: Date.now(), type, detail });
    this.emit();
  }
  async start(video) {
    this.video = video;
    this.state.status = "camera";
    this.emit();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    } catch (e) {
      this.state.status = "denied";
      this.state.error = e?.name === "NotAllowedError" ? "Camera permission was refused." : "No camera could be opened on this device.";
      this.emit();
      return false;
    }
    video.srcObject = this.stream;
    video.muted = true; video.playsInline = true;
    try { await video.play(); } catch {}
    this.stream.getVideoTracks()[0]?.addEventListener("ended", () => this.log("camera_off", "Camera stopped"));
    document.addEventListener("visibilitychange", this.onVis);
    this.state.status = "loading";
    this.emit();
    try {
      this.models = await loadModels();
    } catch (e) {
      this.state.status = "nomodel";
      this.state.error = "The detection models could not load. The camera works, but checks are paused.";
      this.emit();
      return true;
    }
    this.state.status = "watching";
    this.emit();
    this.loop();
    return true;
  }
  loop = () => {
    if (!this.video || !this.models) return;
    const now = performance.now();
    const v = this.video;
    if (v.readyState >= 2 && v.videoWidth) {
      try {
        if (now - this.lastFace > 350) { this.lastFace = now; this.faceStep(this.models.face.detectForVideo(v, now)); }
        if (now - this.lastObj > 900) { this.lastObj = now + 1; this.objStep(this.models.object.detectForVideo(v, now + 1)); }
      } catch (e) { /* a dropped frame is fine */ }
    }
    this.raf = requestAnimationFrame(this.loop);
  };
  faceStep(res) {
    const dets = res?.detections || [];
    const W = this.video.videoWidth, H = this.video.videoHeight;
    this.state.faces = dets.length;
    this.state.boxes = dets.map((d) => ({ x: d.boundingBox.originX / W, y: d.boundingBox.originY / H, w: d.boundingBox.width / W, h: d.boundingBox.height / H }));
    // looking away: nose offset from the eye midpoint, relative to eye distance
    let away = false;
    if (dets.length === 1 && dets[0].keypoints?.length >= 3) {
      const [re, le, nose] = dets[0].keypoints;
      const mid = (re.x + le.x) / 2, dist = Math.abs(le.x - re.x) || 0.01;
      away = Math.abs((nose.x - mid) / dist) > 0.42;
    }
    this.state.away = away;
    this.hold("noFace", dets.length === 0, 3000, () => this.log("face_absent"));
    this.hold("extra", dets.length > 1, 1500, () => this.log("extra_person", dets.length + " faces"));
    this.hold("away", away, 3500, () => this.log("looking_away"));
    this.emit();
  }
  objStep(res) {
    const dets = (res?.detections || []).filter((d) => (d.categories?.[0]?.score || 0) > 0.4);
    const W = this.video.videoWidth, H = this.video.videoHeight;
    this.state.phoneBoxes = dets.map((d) => ({ x: d.boundingBox.originX / W, y: d.boundingBox.originY / H, w: d.boundingBox.width / W, h: d.boundingBox.height / H }));
    this.phoneHits = dets.length ? this.phoneHits + 1 : 0;
    this.state.phone = this.phoneHits >= 2;
    if (this.phoneHits === 2) this.log("phone");
    this.emit();
  }
  hold(name, cond, ms, fire) {
    if (cond) {
      if (!this.timers[name]) this.timers[name] = setTimeout(() => { fire(); this.timers[name] = "fired"; }, ms);
    } else if (this.timers[name]) {
      if (this.timers[name] !== "fired") clearTimeout(this.timers[name]);
      this.timers[name] = null;
    }
  }
  stop() {
    cancelAnimationFrame(this.raf);
    Object.values(this.timers).forEach((t) => t && t !== "fired" && clearTimeout(t));
    document.removeEventListener("visibilitychange", this.onVis);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.models = null;
    this.video = null;
  }
}

export function summarise(events) {
  const counts = {};
  (events || []).forEach((e) => (counts[e.type] = (counts[e.type] || 0) + 1));
  const risk = Object.entries(counts).reduce((a, [k, n]) => a + (EVENT_SEVERITY[k] || 1) * n, 0);
  return { counts, risk, level: risk >= 4 ? "high" : risk >= 2 ? "medium" : "low" };
}
