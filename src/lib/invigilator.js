// On-device AI invigilator. Face and phone detection run in this browser with MediaPipe.
// No frames are stored or sent anywhere; only short event labels with timestamps are kept.
import { FilesetResolver, FaceDetector, ObjectDetector, FaceLandmarker } from "@mediapipe/tasks-vision";

const REMOTE = {
  face: "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
  object: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite",
  landmarks: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
};
const LOCAL = { face: "models/blaze_face_short_range.tflite", object: "models/efficientdet_lite0.tflite", landmarks: "models/face_landmarker.task" };
// What the object detector looks for. A remote control is often a phone seen at an angle.
const OBJECTS = { "cell phone": { kind: "phone", min: 0.3 }, remote: { kind: "phone", min: 0.5 }, book: { kind: "notes", min: 0.5 }, laptop: { kind: "device", min: 0.55 } };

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
  if (kind === "landmarks") return FaceLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true, minFaceDetectionConfidence: 0.5 });
  return ObjectDetector.createFromOptions(vision, { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", scoreThreshold: 0.28, maxResults: 6, categoryAllowlist: Object.keys(OBJECTS) });
}
// The landmark model (eyes and mouth) is optional: if it cannot load, the other checks carry on.
let landmarker = null;
export function loadLandmarker() {
  if (landmarker) return landmarker;
  landmarker = (async () => {
    const vision = await FilesetResolver.forVisionTasks(new URL("mediapipe/wasm", document.baseURI).href);
    try { return await create("landmarks", vision, "GPU"); } catch { return await create("landmarks", vision, "CPU"); }
  })();
  landmarker.catch(() => (landmarker = null));
  return landmarker;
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
  let eyes = false;
  try { const lm = await loadLandmarker(); lm.detectForVideo(c, ts + 2); eyes = true; } catch {}
  return { loadMs, faces, phones, eyes, source: source || "cache" };
}

export const EVENT_LABEL = {
  face_absent: "No face in view",
  extra_person: "Another person in view",
  phone: "Phone seen in frame",
  looking_away: "Looking away from the screen",
  face_partial: "Face not fully in frame",
  camera_blocked: "Camera covered or too dark",
  frozen_feed: "Camera image not changing",
  virtual_camera: "Virtual camera software",
  second_screen: "Second screen connected",
  tab_switch: "Left the exam tab",
  window_blur: "Exam window lost focus",
  camera_off: "Camera turned off",
  paste: "Pasted text",
  copy: "Copied text",
  text_inserted: "Text appeared without typing",
  notes_seen: "Book or notes in view",
  second_device: "Another laptop or screen in view",
  eyes_away: "Eyes off the screen",
  talking: "Mouth moving as if talking",
};
export const EVENT_SEVERITY = {
  face_absent: 1, extra_person: 2, phone: 2, looking_away: 1, face_partial: 1, camera_blocked: 2, frozen_feed: 2, virtual_camera: 2,
  second_screen: 1, tab_switch: 1, window_blur: 1, camera_off: 2, paste: 1, copy: 1, text_inserted: 2,
  notes_seen: 2, second_device: 2, eyes_away: 1, talking: 1,
};
// Events raised by the page (not the camera). They are kept when camera events are merged in.
export const PAGE_EVENTS = new Set(["paste", "copy", "window_blur", "text_inserted", "second_screen"]);

const VIRTUAL_CAM = /obs|virtual|manycam|snap camera|xsplit|mmhmm|camtwist|droidcam|epoccam|iriun|nvidia broadcast/i;
const CALIBRATE_MS = 4000; // first seconds with one face set this student's "facing the screen" pose

// Head pose from BlazeFace's six keypoints: right eye, left eye, nose tip, mouth, right ear, left ear.
// yaw: <0 turned one way, >0 the other. pitch: nose height below the eyes, relative to eye distance.
export function headPose(kp) {
  if (!kp || kp.length < 4) return null;
  const [re, le, nose, mouth, rear, lear] = kp;
  const eyeMid = { x: (re.x + le.x) / 2, y: (re.y + le.y) / 2 };
  const eyeDist = Math.hypot(le.x - re.x, le.y - re.y) || 0.01;
  let yaw = (nose.x - eyeMid.x) / eyeDist;
  if (rear && lear) {
    // turning the head brings one ear towards its eye: a second, independent yaw estimate
    const dR = Math.abs(re.x - rear.x), dL = Math.abs(lear.x - le.x);
    // same sign as the nose offset: turning towards the left eye's side hides the left ear
    const earYaw = (dR - dL) / ((dL + dR) || 0.01);
    yaw = 0.5 * yaw + 0.5 * earYaw * 0.8;
  }
  const pitch = (nose.y - eyeMid.y) / eyeDist;
  const mouthGap = (mouth.y - nose.y) / eyeDist;
  return { yaw, pitch, mouthGap };
}

// Tiny greyscale frame stats for lighting, covering and frozen-feed checks.
export function frameStats(data, prev) {
  let sum = 0, sq = 0, diff = 0;
  const n = data.length / 4, grey = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const g = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
    grey[i] = g; sum += g; sq += g * g;
    if (prev) diff += Math.abs(g - prev[i]);
  }
  const mean = sum / n;
  return { mean, sd: Math.sqrt(Math.max(0, sq / n - mean * mean)), diff: prev ? diff / n : null, grey };
}

// Phone, notes and device sightings: k of the last n detector passes, so one flicker is ignored
// and a phone that comes and goes is still caught (two hits in a row were needed before).
export class Vote {
  constructor(n = 6, k = 2) { this.n = n; this.k = k; this.hist = []; }
  push(hit) { this.hist.push(!!hit); if (this.hist.length > this.n) this.hist.shift(); return this.on(); }
  on() { return this.hist.filter(Boolean).length >= this.k; }
  recent() { return this.hist.slice(-2).some(Boolean); }
}

// Eye direction from the landmark model's blendshapes (0 to 1 each). Directions are the student's own.
export function gazeFrom(bs) {
  const g = (name) => bs?.[name] ?? 0;
  const left = (g("eyeLookOutLeft") + g("eyeLookInRight")) / 2;
  const right = (g("eyeLookInLeft") + g("eyeLookOutRight")) / 2;
  const down = (g("eyeLookDownLeft") + g("eyeLookDownRight")) / 2;
  const up = (g("eyeLookUpLeft") + g("eyeLookUpRight")) / 2;
  const blink = (g("eyeBlinkLeft") + g("eyeBlinkRight")) / 2;
  let dir = "";
  if (blink < 0.5) {
    if (left > 0.55 && left > right) dir = "left";
    else if (right > 0.55) dir = "right";
    else if (down > 0.6) dir = "down";
    else if (up > 0.6) dir = "up";
  }
  return { left, right, down, up, blink, dir };
}

// Talking: the jaw keeps opening and closing over a couple of seconds. A single yawn or smile is not talking.
export class TalkMeter {
  constructor(windowMs = 2500) { this.w = windowMs; this.xs = []; }
  push(t, jaw) {
    this.xs.push({ t, jaw });
    while (this.xs.length && t - this.xs[0].t > this.w) this.xs.shift();
    return this.talking();
  }
  talking() {
    if (this.xs.length < 6) return false;
    let swings = 0, travel = 0;
    for (let i = 1; i < this.xs.length; i++) {
      const d = this.xs[i].jaw - this.xs[i - 1].jaw;
      travel += Math.abs(d);
      if (i > 1 && Math.sign(d) !== Math.sign(this.xs[i - 1].jaw - (this.xs[i - 2]?.jaw ?? 0)) && Math.abs(d) > 0.03) swings++;
    }
    return swings >= 3 && travel > 0.35;
  }
}

export class Invigilator {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.events = [];
    this.state = { status: "idle", faces: 0, phone: false, notes: false, device: false, away: false, gaze: "", eyes: "", talking: false, eyesModel: "off", partial: false, dark: false, frozen: false, calibrated: false, light: null, boxes: [], phoneBoxes: [], error: "" };
    this.timers = { noFace: null, extra: null, away: null, partial: null, dark: null, frozen: null, eyes: null, talking: null };
    this.calib = { since: 0, yaw: [], pitch: [] };
    this.base = null;
    this.lastFrame = 0;
    this.prevGrey = null;
    this.stillSince = 0;
    this.votes = { phone: new Vote(), notes: new Vote(6, 3), device: new Vote(6, 3) };
    this.objPass = 0;
    this.lastLm = 0;
    this.talk = new TalkMeter();
    this.lastKey = 0;
    this.onKey = () => { this.lastKey = Date.now(); };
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
    const track = this.stream.getVideoTracks()[0];
    track?.addEventListener("ended", () => this.log("camera_off", "Camera stopped"));
    if (track && VIRTUAL_CAM.test(track.label || "")) this.log("virtual_camera", track.label);
    document.addEventListener("visibilitychange", this.onVis);
    document.addEventListener("keydown", this.onKey, true);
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
    this.state.eyesModel = "loading";
    this.emit();
    loadLandmarker().then((lm) => { if (this.video) { this.lm = lm; this.state.eyesModel = "on"; this.emit(); } }).catch(() => { this.state.eyesModel = "unavailable"; this.emit(); });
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
        // faster passes for a few seconds after any sighting, so a brief phone is confirmed or cleared quickly
        const objEvery = this.votes.phone.recent() ? 350 : 700;
        if (now - this.lastObj > objEvery) { this.lastObj = now + 1; this.objStep(v, now + 1); }
        if (this.lm && this.state.faces === 1 && now - this.lastLm > 200) { this.lastLm = now + 2; this.lmStep(this.lm.detectForVideo(v, now + 2)); }
        if (now - this.lastFrame > 1000) { this.lastFrame = now; this.frameStep(v); }
      } catch (e) { /* a dropped frame is fine */ }
    }
    this.raf = requestAnimationFrame(this.loop);
  };
  faceStep(res) {
    const dets = res?.detections || [];
    const W = this.video.videoWidth, H = this.video.videoHeight;
    this.state.faces = dets.length;
    this.state.boxes = dets.map((d) => ({ x: d.boundingBox.originX / W, y: d.boundingBox.originY / H, w: d.boundingBox.width / W, h: d.boundingBox.height / H }));
    let away = false, gaze = "", partial = false;
    if (dets.length === 1) {
      const b = this.state.boxes[0];
      // cut off at an edge, or so far back that the checks become unreliable
      partial = b.x < -0.02 || b.y < -0.02 || b.x + b.w > 1.02 || b.y + b.h > 1.02 || b.w < 0.1;
      const pose = headPose(dets[0].keypoints);
      if (pose) {
        if (!this.base) this.calibrate(pose);
        const base = this.base || { yaw: 0, pitch: 0.55 };
        const dy = pose.yaw - base.yaw, dp = pose.pitch - base.pitch;
        if (Math.abs(dy) > 0.38) { away = true; gaze = dy > 0 ? "left" : "right"; }
        else if (dp > 0.28) { away = true; gaze = "down"; }
        else if (dp < -0.3) { away = true; gaze = "up"; }
      }
    } else this.calib.since = 0; // calibration needs one steady face
    this.state.away = away;
    this.state.gaze = gaze;
    this.state.partial = partial;
    this.hold("noFace", dets.length === 0, 3000, () => this.log("face_absent"));
    this.hold("extra", dets.length > 1, 1500, () => this.log("extra_person", dets.length + " faces"));
    this.hold("away", away, gaze === "down" ? 5000 : 3500, () => this.log("looking_away", gaze ? "looking " + gaze : ""));
    this.hold("partial", partial, 4000, () => this.log("face_partial"));
    this.emit();
  }
  // The first few seconds with one face set this student's own straight-ahead pose,
  // so a laptop camera that sits off to one side is not read as looking away.
  calibrate(pose) {
    const now = Date.now();
    if (!this.calib.since) this.calib = { since: now, yaw: [], pitch: [] };
    this.calib.yaw.push(pose.yaw); this.calib.pitch.push(pose.pitch);
    if (now - this.calib.since >= CALIBRATE_MS && this.calib.yaw.length >= 6) {
      const med = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
      const yaw = med(this.calib.yaw), pitch = med(this.calib.pitch);
      // a starting pose that is far off is not "straight ahead": fall back to the neutral pose
      this.base = Math.abs(yaw) < 0.35 && pitch > 0.25 && pitch < 0.95 ? { yaw, pitch } : { yaw: 0, pitch: 0.55 };
      this.state.calibrated = true;
    }
  }
  // Once a second: lighting, a covered lens and a frozen or injected feed, from a 64 x 48 copy of the frame.
  frameStep(v) {
    if (!this.canvas) { this.canvas = document.createElement("canvas"); this.canvas.width = 64; this.canvas.height = 48; this.ctx = this.canvas.getContext("2d", { willReadFrequently: true }); }
    this.ctx.drawImage(v, 0, 0, 64, 48);
    const st = frameStats(this.ctx.getImageData(0, 0, 64, 48).data, this.prevGrey);
    this.prevGrey = st.grey;
    const dark = st.mean < 28 || (st.sd < 7 && st.mean < 60);
    this.state.dark = dark;
    this.state.light = st.mean;
    const still = st.diff != null && st.diff < 0.12;
    this.stillSince = still ? this.stillSince || Date.now() : 0;
    this.state.frozen = !!this.stillSince && Date.now() - this.stillSince > 8000;
    this.hold("dark", dark, 3000, () => this.log("camera_blocked", st.mean < 28 ? "very dark" : "lens covered"));
    this.hold("frozen", this.state.frozen && !dark, 1, () => this.log("frozen_feed"));
  }
  // Alternate between the whole picture and an enlarged crop of the lower part, where a phone held
  // on the lap or the desk is small and easy to miss at full-frame scale.
  objStep(v, ts) {
    const W = v.videoWidth, H = v.videoHeight;
    const crop = this.objPass++ % 2 === 1;
    let res, map = (b) => ({ x: b.originX / W, y: b.originY / H, w: b.width / W, h: b.height / H });
    if (crop) {
      if (!this.cropCanvas) { this.cropCanvas = document.createElement("canvas"); this.cropCanvas.width = 480; this.cropCanvas.height = 270; this.cropCtx = this.cropCanvas.getContext("2d"); }
      const sx = W * 0.1, sy = H * 0.4, sw = W * 0.8, sh = H * 0.6;
      this.cropCtx.drawImage(v, sx, sy, sw, sh, 0, 0, 480, 270);
      res = this.models.object.detectForVideo(this.cropCanvas, ts);
      map = (b) => ({ x: (sx + (b.originX / 480) * sw) / W, y: (sy + (b.originY / 270) * sh) / H, w: ((b.width / 480) * sw) / W, h: ((b.height / 270) * sh) / H });
    } else res = this.models.object.detectForVideo(v, ts);
    const found = { phone: [], notes: [], device: [] };
    (res?.detections || []).forEach((d) => {
      const c = d.categories?.[0];
      const rule = c && OBJECTS[c.categoryName];
      if (!rule || c.score < rule.min) return;
      const box = map(d.boundingBox);
      // a "laptop" that fills the frame is usually the background, not a second device
      if (rule.kind === "device" && box.w * box.h > 0.6) return;
      found[rule.kind].push(box);
    });
    this.state.phoneBoxes = found.phone;
    const wasPhone = this.state.phone, wasNotes = this.state.notes, wasDevice = this.state.device;
    this.state.phone = this.votes.phone.push(found.phone.length > 0);
    this.state.notes = this.votes.notes.push(found.notes.length > 0);
    this.state.device = this.votes.device.push(found.device.length > 0);
    if (this.state.phone && !wasPhone) this.log("phone", crop ? "low in the frame" : "");
    if (this.state.notes && !wasNotes) this.log("notes_seen");
    if (this.state.device && !wasDevice) this.log("second_device");
    this.emit();
  }
  // Eyes and mouth from the landmark model. Looking down while typing is normal, so it is ignored then.
  lmStep(res) {
    const cats = res?.faceBlendshapes?.[0]?.categories;
    if (!cats) return;
    const bs = Object.fromEntries(cats.map((c) => [c.categoryName, c.score]));
    const gz = gazeFrom(bs);
    const typing = Date.now() - this.lastKey < 3000;
    const off = gz.dir && !(gz.dir === "down" && typing) && !this.state.away; // head turns are logged separately
    this.state.eyes = off ? gz.dir : "";
    this.state.talking = this.talk.push(Date.now(), bs.jawOpen ?? 0);
    this.hold("eyes", !!off, gz.dir === "down" ? 6000 : 3000, () => this.log("eyes_away", "eyes " + gz.dir));
    this.hold("talking", this.state.talking, 4000, () => this.log("talking"));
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
    document.removeEventListener("keydown", this.onKey, true);
    this.lm = null;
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
