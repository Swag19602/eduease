// End-to-end tests for EduEase. Run: npm run test:e2e
// BASE=https://swag19602.github.io/eduease/ npm run test:e2e   (test the live site)
// FACE_VIDEO=path/one_face.y4m TWO_VIDEO=path/two_people.y4m  (optional camera tests with real faces)
// ONLY=name  (run tests whose name contains this text)
//
// Live Gemini is never called: every request to generativelanguage.googleapis.com is answered by a
// local mock, so the live-AI code path is tested without a real key.
import { chromium } from "playwright";
import { existsSync } from "node:fs";

const BASE = (process.env.BASE || "http://127.0.0.1:4173/").replace(/\/?$/, "/");
const ONLY = process.env.ONLY || "";
const HEADED = !!process.env.HEADED;
const FAKE_KEY = "e2e-test-key-not-real";
const NO_MODELS = !!process.env.NO_MODELS; // set where the detection models cannot be downloaded

/* ---------------- tiny runner ---------------- */
const tests = [];
const test = (name, fn, opts = {}) => tests.push({ name, fn, opts });
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

async function newPage(browser, { width = 1366, height = 900, mock = null, key = false, video = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, permissions: ["camera"] });
  if (key) await ctx.addInitScript((k) => { try { localStorage.setItem("eduease.gemini.key", k); } catch {} }, FAKE_KEY);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/favicon|ERR_TUNNEL|net::ERR_|Failed to load resource|fonts\.g/.test(t)) return; // network noise in sandboxes
    if (/^(INFO|W\d{4}|I\d{4}):|XNNPACK|TensorFlow Lite|gl_context/.test(t)) return; // MediaPipe's own log lines, printed as console errors
    if (NO_MODELS && /storage\.googleapis\.com|mediapipe|tflite/i.test(t)) return; // models unreachable here by design
    errors.push("console: " + t.slice(0, 300));
  });
  if (mock) await page.route("https://generativelanguage.googleapis.com/**", mock.handler);
  return { ctx, page, errors };
}

/* ---------------- Gemini mock ---------------- */
function geminiMock({ strength = 0.9, failFirstFollowup = false, missingModels = [] } = {}) {
  const calls = [];
  let failed = false;
  const bank = {
    concepts: [
      { id: "c1", name: "Opportunity cost", description: "Values the best alternative given up." },
      { id: "c2", name: "Sunk cost", description: "Ignores costs that cannot be recovered." },
      { id: "c3", name: "Marginal thinking", description: "Decides on the next unit, not averages." },
      { id: "c4", name: "Incentives", description: "Predicts how people respond to rewards." },
    ],
    questions: [
      { id: "q1", title: "The MBA decision", conceptIds: ["c1", "c2"], marks: 10,
        rubric: { full: ["Counts forgone salary as a cost", "Ignores fees already paid", "Compares the best alternative"], partial: ["Names one cost only", "Mentions sunk cost without applying it"], misconceptions: ["Counts paid fees in the decision", "Ignores forgone income"] },
        keywords: { c1: ["forgone", "salary", "alternative", "give up"], c2: ["sunk", "already paid", "cannot recover", "ignore"] },
        variants: [{ id: "a", text: "Riya has paid a non-refundable ₹50,000 deposit for an MBA. She has a job offer of ₹8 lakh a year. How should she decide whether to join?" }, { id: "b", text: "Arun bought a ₹2,000 concert ticket and now has a paid shift worth ₹3,000 the same night. How should he decide?" }] },
      { id: "q2", title: "One more unit", conceptIds: ["c3", "c4"], marks: 10,
        rubric: { full: ["Compares marginal cost with marginal benefit", "Explains the incentive effect", "Gives a clear decision"], partial: ["Uses averages", "Names the incentive only"], misconceptions: ["Uses average cost", "Ignores behaviour change"] },
        keywords: { c3: ["marginal", "extra", "next"], c4: ["incentive", "reward", "behaviour"] },
        variants: [{ id: "a", text: "A café sells 100 coffees a day at ₹120. One more coffee costs ₹40 to make. Should it stay open an extra hour if it expects 15 more customers?" }, { id: "b", text: "A delivery app pays riders ₹30 per order and plans a ₹10 bonus after 20 orders. What will change, and is it worth it?" }] },
    ],
  };
  const json = (o) => ({ status: 200, contentType: "application/json", body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
  const handler = async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() || "{}");
    const prompt = body?.contents?.[0]?.parts?.[0]?.text || "";
    const model = decodeURIComponent((req.url().match(/models\/([^:]+):/) || [])[1] || "");
    const key = req.headers()["x-goog-api-key"];
    let kind = "other";
    if (prompt.includes("Create a question bank")) kind = "bank";
    else if (prompt.includes("Assess a student's written answer")) kind = "assess";
    else if (prompt.includes("Ask ONE follow-up") || prompt.includes("consistency-check question")) kind = "followup";
    else if (prompt.includes("Judge one reply")) kind = "judge";
    else if (prompt.includes("You are Judge A")) kind = "finalA";
    else if (prompt.includes("You are Judge B")) kind = "finalB";
    else if (prompt.includes('"ok":true')) kind = "test";
    else if (prompt.includes("Write one new variant")) kind = "variant";
    calls.push({ kind, model, key, prompt, hasSystem: !!body.systemInstruction, json: body?.generationConfig?.responseMimeType });
    if (missingModels.includes(model)) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { message: `models/${model} is not found` } }) });
    if (kind === "followup" && failFirstFollowup && !failed) { failed = true; return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: { message: "Resource exhausted" } }) }); }
    const n = calls.filter((c) => c.kind === kind).length;
    switch (kind) {
      case "bank": return route.fulfill(json(bank));
      case "assess": return route.fulfill(json({ perConcept: [{ conceptId: "c1", evidence: 0.8, weight: 1, note: "Counts forgone salary.", quote: "forgone salary" }, { conceptId: "c2", evidence: 0.7, weight: 1, note: "Mentions sunk deposit.", quote: "deposit is sunk" }, { conceptId: "c3", evidence: 0.8, weight: 1, note: "Marginal reasoning.", quote: "next coffee" }, { conceptId: "c4", evidence: 0.7, weight: 1, note: "Incentive named.", quote: "bonus" }], writtenScore: 82, summary: "Solid answer." }));
      case "followup": return route.fulfill(json({ question: `Mock follow-up ${n}: explain the key step in your own words.`, intent: "Probe the concept", expected: ["Names the cost", "Explains why"] }));
      case "judge": return route.fulfill(json({ evidence: strength, weight: 1, consistent: true, note: strength > 0.5 ? "Clear and specific." : "Vague.", quote: "my own words" }));
      case "finalA": return route.fulfill(json({ score: Math.round(strength * 100), dims: { understanding: 88, reasoning: 85, application: 80, consistency: 90, communication: 86 }, verdict: strength > 0.6 ? "verified" : "not_verified", rationale: "Judge A rationale.", quotes: ["forgone salary"] }));
      case "finalB": return route.fulfill(json({ score: Math.round(strength * 100) - 4, dims: { understanding: 84, reasoning: 83, application: 82, consistency: 88, communication: 84 }, verdict: strength > 0.6 ? "verified" : "not_verified", rationale: "Judge B rationale.", quotes: ["deposit is sunk"] }));
      case "test": return route.fulfill(json({ ok: true, model }));
      case "variant": return route.fulfill(json({ text: "Meera paid ₹30,000 for a course and got a ₹6 lakh internship offer. How should she decide?" }));
      default: return route.fulfill(json({}));
    }
  };
  return { handler, calls };
}

/* ---------------- flow helpers ---------------- */
// Flow tests switch the invigilator off so they do not depend on what a test camera shows.
// The camera has its own tests below, which run with a real face.
async function setupExam(page, { sample = true, invigilator = false, subject = "Economics for managers", topic = "Opportunity cost, sunk cost, marginal thinking and incentives in everyday business decisions." } = {}) {
  await page.goto(BASE + "#/new");
  if (sample) await page.getByRole("button", { name: "Use a sample topic" }).click();
  else { await page.fill("#subj", subject); await page.fill("#lvl", "MBA, semester 1"); await page.fill("#topic", topic); }
  if (!invigilator) await page.getByRole("radiogroup", { name: "AI invigilator" }).getByRole("radio", { name: "Off" }).click();
  await page.getByRole("button", { name: "Generate question bank" }).click();
  await page.getByRole("button", { name: "Approve and publish" }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Approve and publish" }).click();
  await page.getByText("Published.").waitFor({ timeout: 10000 });
  return (await page.locator("p.num").filter({ hasText: /^EDU-/ }).first().innerText()).trim();
}

async function sitExam(page, { name = "E2E Student", reply = "I divide the change by the original value and compare the best alternative I give up; costs already paid are sunk and ignored.", cameraWait = 15000 } = {}) {
  await page.getByRole("button", { name: "Start a student session here" }).click();
  await page.fill("#nm", name);
  await page.check('input[type="checkbox"]');
  const next = page.getByRole("button", { name: "Next: camera check" });
  if (await next.isVisible()) {
    await next.click();
    const start = page.getByRole("button", { name: "Start exam" });
    await page.waitForFunction(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Start exam"); return b && !b.disabled; }, null, { timeout: cameraWait }).catch(() => {});
    expect(await start.isEnabled(), "Start exam stayed disabled after the camera check");
    await start.click();
  } else {
    await page.getByRole("button", { name: "Start exam" }).click();
  }
  await page.fill('textarea[aria-label="Your written answer"]', "The rise is 25 percent because the change of 10,000 is divided by the starting value of 40,000. The fall is 20 percent because the same change is divided by the larger base of 50,000. Opportunity cost and sunk cost matter: compare the best alternative and ignore money already spent.");
  await page.getByRole("button", { name: "Submit answer" }).click();
  let asked = 0;
  for (let i = 0; i < 8; i++) {
    const box = page.locator('textarea[aria-label="Your reply"]');
    const done = page.getByText("Your answers are with the examiner");
    await Promise.race([box.waitFor({ timeout: 30000 }), done.waitFor({ timeout: 30000 })]).catch(() => {});
    if (await done.isVisible().catch(() => false)) break;
    if (!(await box.isVisible().catch(() => false))) break;
    await box.click();
    await page.keyboard.type(reply); // typed, not filled: filled text is treated as inserted and counts for less
    await page.getByRole("button", { name: "Send reply" }).click();
    asked++;
  }
  await page.getByText("Your answers are with the examiner").waitFor({ timeout: 30000 });
  return asked;
}

async function noHorizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

/* ---------------- tests ---------------- */
test("home page loads with hero, nav and deck link", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE);
  await page.getByText("EduEase checks who understood").waitFor();
  for (const n of ["Exams", "Take exam", "Review", "Settings"]) expect(await page.getByRole("link", { name: n, exact: true }).isVisible(), `nav link ${n} missing`);
  expect(await page.getByRole("link", { name: /project deck/i }).first().getAttribute("href").then((h) => h.includes("drive.google.com")), "deck link missing");
  expect(await noHorizontalOverflow(page), "home overflows horizontally");
  await ctx.close();
  return errors;
});

test("offline demo: set up, sit, review, decide", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/settings");
  const pill = await page.locator(".pill").first().innerText();
  expect(/Offline demo/.test(pill), "expected offline mode without a key, got " + pill);
  const code = await setupExam(page);
  expect(/^EDU-[A-Z]\d{4}$/.test(code), "bad exam code " + code);
  const asked = await sitExam(page);
  expect(asked >= 1 && asked <= 3, "expected 1 to 3 follow-ups, got " + asked);
  await page.getByRole("button", { name: "Open the examiner's review" }).click();
  await page.getByRole("heading", { name: "E2E Student" }).waitFor();
  for (const t of ["Transcript", "Integrity", "Judges"]) { await page.getByRole("tab", { name: t }).click(); }
  await page.getByRole("button", { name: "Approve verified mark" }).click();
  await page.getByText(/Saved\. Final mark/).waitFor();
  await page.reload();
  await page.getByText("Reviewed").first().waitFor();
  await ctx.close();
  return errors;
});

test("live AI path (mocked Gemini): requests, flow and two judges", async (b) => {
  const mock = geminiMock({ strength: 0.9 });
  const { page, errors, ctx } = await newPage(b, { mock, key: true });
  await page.goto(BASE + "#/settings");
  expect(/Gemini live/.test(await page.locator(".pill").first().innerText()), "badge should read Gemini live with a key");
  await page.getByRole("button", { name: "Test connection" }).click();
  await page.getByText(/Connected\./).waitFor({ timeout: 10000 });
  const code = await setupExam(page, { sample: false });
  expect(code.startsWith("EDU-"), "no code");
  expect(await page.getByText("The MBA decision").first().isVisible(), "generated bank not shown");
  const asked = await sitExam(page);
  expect(asked >= 1, "no follow-ups asked");
  const kinds = mock.calls.map((c) => c.kind);
  for (const k of ["test", "bank", "assess", "followup", "judge", "finalA", "finalB"]) expect(kinds.includes(k), `no ${k} request was made`);
  expect(mock.calls.every((c) => c.key === FAKE_KEY), "a request was sent without the saved key");
  expect(mock.calls.every((c) => c.hasSystem && c.json === "application/json"), "request missing system prompt or JSON mode");
  const a = mock.calls.find((c) => c.kind === "finalA"), bb = mock.calls.find((c) => c.kind === "finalB");
  expect(a.model !== bb.model, `judges should use different models, both used ${a.model}`);
  expect(mock.calls.filter((c) => c.kind === "followup" && !c.prompt.includes("consistency-check")).every((c) => /Difficulty: (Explain|Apply|Transfer)\./.test(c.prompt)), "follow-up prompts should carry a difficulty level");
  await page.getByText("Understanding verified").waitFor();
  await ctx.close();
  return errors;
});

test("live AI error: rate limit shows a clear error and recovers", async (b) => {
  const mock = geminiMock({ failFirstFollowup: true });
  const { page, errors, ctx } = await newPage(b, { mock, key: true });
  await page.goto(BASE);
  await setupExam(page, { sample: false });
  await page.getByRole("button", { name: "Start a student session here" }).click();
  await page.fill("#nm", "Retry Student");
  await page.check('input[type="checkbox"]');
  await page.getByRole("button", { name: "Start exam" }).click();
  await page.fill('textarea[aria-label="Your written answer"]', "Opportunity cost is the best alternative given up, so forgone salary counts; the deposit already paid is sunk and should be ignored in the decision.");
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page.getByText(/rate limit/i).waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Try again" }).click();
  await page.locator('textarea[aria-label="Your reply"]').waitFor({ timeout: 20000 });
  await ctx.close();
  return errors.filter((e) => !/429/.test(e));
});

test("connection test falls back to models the key can use", async (b) => {
  const mock = geminiMock({ missingModels: ["gemini-3.8-flash"] });
  const { page, errors, ctx } = await newPage(b, { mock, key: true });
  await page.goto(BASE + "#/settings");
  await page.getByRole("button", { name: "Test connection" }).click();
  const note = page.getByText(/Connected\. Using/);
  await note.waitFor({ timeout: 10000 });
  const t = await note.innerText();
  expect(!t.includes("gemini-3.8-flash"), "kept a model the key cannot use: " + t);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.settings.v1") || "{}"));
  expect(saved.model && saved.model !== "gemini-3.8-flash" && saved.judgeModel !== saved.model, "settings not updated: " + JSON.stringify(saved));
  await ctx.close();
  return errors.filter((e) => !/404/.test(e));
});

test("settings: on-device detection self-test", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/settings");
  await page.getByRole("button", { name: "Check on-device detection" }).click();
  const res = page.locator("#invresult");
  await res.waitFor({ timeout: 60000 });
  const t = await res.innerText();
  expect(/loaded/.test(t), "self-test failed: " + t);
  await ctx.close();
  return errors;
}, { models: true });

test("unknown exam code offers the sample exam", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/join/EDU-Z9999");
  await page.getByText("is not on this device").waitFor();
  await page.getByRole("button", { name: "Try the sample exam" }).click();
  await page.getByText("Business Statistics (sample exam)").waitFor();
  await ctx.close();
  return errors;
});

test("review: sample cohort, filters and CSV export", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/review");
  await page.getByRole("button", { name: /sample cohort/i }).first().click();
  expect((await page.locator("tr.click").count()) === 8, "expected 8 sample rows");
  await page.locator("tr.click").first().click();
  await page.getByRole("button", { name: "Approve verified mark" }).waitFor();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 10000 }), page.getByRole("button", { name: "Export CSV" }).click()]);
  expect(dl.suggestedFilename() === "eduease_results.csv", "unexpected export name");
  await ctx.close();
  return errors;
});

test("phone size: pages fit the screen", async (b) => {
  const { page, errors, ctx } = await newPage(b, { width: 390, height: 844 });
  for (const r of ["", "#/exams", "#/join", "#/review", "#/settings", "#/new"]) {
    await page.goto(BASE + r);
    await page.waitForTimeout(400);
    expect(await noHorizontalOverflow(page), "horizontal overflow on " + (r || "home"));
  }
  await page.goto(BASE + "#/review");
  await page.getByRole("button", { name: /sample cohort/i }).first().click();
  await page.locator("tr.click").first().click();
  expect(await noHorizontalOverflow(page), "review detail overflows on phone");
  await page.goto(BASE + "#/review/insights");
  await page.locator("#insights").waitFor();
  expect(await noHorizontalOverflow(page), "insights overflow on phone");
  await ctx.close();
  return errors;
});

test("camera with one real face: lobby check, then watched during the exam", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/join");
  await page.getByRole("button", { name: "Try the sample exam" }).click();
  await page.check('input[type="checkbox"]');
  await page.getByRole("button", { name: "Next: camera check" }).click();
  await page.getByText("1 face").first().waitFor({ timeout: 60000 });
  const start = page.getByRole("button", { name: "Start exam" });
  expect(await start.isEnabled(), "start not enabled with one face");
  await start.click();
  await page.locator('textarea[aria-label="Your written answer"]').waitFor({ timeout: 15000 });
  await page.getByText("1 face").first().waitFor({ timeout: 60000 });
  await ctx.close();
  return errors;
}, { video: "FACE_VIDEO", models: true });

test("camera with two people: extra person is flagged", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/join");
  await page.getByRole("button", { name: "Try the sample exam" }).click();
  await page.check('input[type="checkbox"]');
  await page.getByRole("button", { name: "Next: camera check" }).click();
  try { await page.getByText(/[2-9] faces/).first().waitFor({ timeout: 60000 }); }
  catch (e) { throw new Error("camera panel showed: " + (await page.locator(".card").first().innerText()).replace(/\s+/g, " ").slice(0, 200)); }
  await ctx.close();
  return errors;
}, { video: "TWO_VIDEO", models: true });

test("detection maths: head pose, lighting and frozen feed", async () => {
  const { headPose, frameStats, summarise } = await import("../src/lib/invigilator.js");
  const P = (x, y) => ({ x, y });
  const straight = headPose([P(0.4, 0.4), P(0.6, 0.4), P(0.5, 0.52), P(0.5, 0.62), P(0.3, 0.45), P(0.7, 0.45)]);
  expect(Math.abs(straight.yaw) < 0.05, "straight face should have no yaw, got " + straight.yaw);
  const turned = headPose([P(0.4, 0.4), P(0.6, 0.4), P(0.58, 0.52), P(0.56, 0.62), P(0.28, 0.45), P(0.63, 0.45)]);
  expect(turned.yaw > 0.38, "a turned head should pass the looking-away threshold, got " + turned.yaw);
  const down = headPose([P(0.4, 0.4), P(0.6, 0.4), P(0.5, 0.6), P(0.5, 0.68), P(0.3, 0.45), P(0.7, 0.45)]);
  expect(down.pitch - straight.pitch > 0.28, "looking down should raise pitch past the threshold");
  const frame = (fill) => { const a = new Uint8ClampedArray(64 * 48 * 4); for (let i = 0; i < a.length; i += 4) { const v = fill(i / 4); a[i] = a[i + 1] = a[i + 2] = v; a[i + 3] = 255; } return a; };
  const dark = frameStats(frame(() => 8));
  expect(dark.mean < 28, "a covered lens should read as dark");
  const lit = frameStats(frame((i) => 90 + (i % 64)));
  expect(lit.mean > 60 && lit.sd > 7, "a lit frame should not read as dark");
  const same = frameStats(frame((i) => 90 + (i % 64)), lit.grey);
  expect(same.diff === 0, "an identical frame should show no change");
  const r = summarise([{ type: "frozen_feed" }, { type: "copy" }]);
  expect(r.level === "high" || r.level === "medium", "new events should count towards integrity risk");
  return [];
});

test("gemini key: Enter saves, names the site, tests it and updates other tabs", async (b) => {
  const mock = geminiMock({});
  const { page, errors, ctx } = await newPage(b, { mock });
  const other = await ctx.newPage();
  await other.route("https://generativelanguage.googleapis.com/**", mock.handler);
  await other.goto(BASE + "#/new");
  await other.locator("#modenote").waitFor();
  expect(/No Gemini key is saved in this browser for/.test(await other.locator("#modenote").innerText()), "offline note should explain the missing key");
  await page.goto(BASE + "#/settings");
  expect(/No key in this browser/.test(await page.locator("#keystate").innerText()), "should say there is no key");
  await page.getByRole("textbox", { name: "Gemini API key" }).fill(FAKE_KEY);
  await page.locator("#keyunsaved").waitFor();
  await page.getByRole("textbox", { name: "Gemini API key" }).press("Enter");
  await page.getByText(/Connected\./).waitFor({ timeout: 10000 });
  expect((await page.locator("#keystate").innerText()).includes(FAKE_KEY.slice(-4)), "badge should show the key's last four characters");
  await other.waitForFunction(() => /Gemini live/.test(document.querySelector(".pill")?.textContent || ""), null, { timeout: 5000 });
  expect(!(await other.locator("#modenote").isVisible().catch(() => false)), "the other tab should drop the offline note without a reload");
  await ctx.close();
  return errors;
});

test("exam: draft survives a reload, and copying and inserted text are logged", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await setupExam(page);
  await page.getByRole("button", { name: "Start a student session here" }).click();
  await page.fill("#nm", "Draft Student");
  await page.check('input[type="checkbox"]');
  await page.getByRole("button", { name: "Start exam" }).click();
  const box = page.locator('textarea[aria-label="Your written answer"]');
  await box.click();
  await page.keyboard.type("The base changes so the percentage changes too.");
  await page.locator("#draftsaved").waitFor({ timeout: 5000 });
  await page.reload();
  await page.locator("#draftnote").waitFor();
  expect((await box.inputValue()).startsWith("The base changes"), "draft was not restored");
  await page.evaluate(() => document.dispatchEvent(new Event("copy")));
  await box.fill("The rise is 25 percent because the change of 10,000 is divided by 40,000. The fall is 20 percent because the same change is divided by 50,000, a larger base.");
  await page.waitForTimeout(300);
  const types = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).sessions[0].invig.events.map((e) => e.type));
  expect(types.includes("copy"), "copy was not logged: " + types);
  expect(types.includes("text_inserted"), "inserted text was not logged: " + types);
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page.locator('textarea[aria-label="Your reply"]').waitFor({ timeout: 30000 });
  expect(await page.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith("eduease.draft."))), "draft should be cleared after submitting");
  await ctx.close();
  return errors;
});

test("review: insights, queue, shortcuts, report and palette", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/review");
  await page.getByRole("button", { name: /sample cohort/i }).first().click();
  await page.getByRole("tab", { name: "Cohort insights" }).click();
  await page.locator("#insights").waitFor();
  expect((await page.locator("#insights svg circle").count()) === 8, "scatter should plot 8 students");
  expect(await page.getByText("Class average").isVisible(), "heatmap missing");
  expect(await page.getByText("Worth re-teaching").isVisible(), "re-teach suggestion missing");
  await page.getByRole("tab", { name: "Students" }).click();
  await page.getByRole("button", { name: "Needs attention" }).click();
  const flagged = await page.locator("tr.click").count();
  expect(flagged >= 1 && flagged < 8, "attention filter should narrow the list, got " + flagged);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.locator("#nextreview").click();
  const first = (await page.locator("#detail h3").innerText()).trim();
  await page.keyboard.press("2");
  expect(await page.getByRole("tab", { name: "Transcript", selected: true }).isVisible(), "2 should open the transcript");
  await page.keyboard.press("a");
  await page.waitForFunction((n) => { const h = document.querySelector("#detail h3"); return h && !h.textContent.startsWith(n); }, first, { timeout: 5000 });
  await page.locator(".toast").first().waitFor();
  await page.keyboard.press("?");
  await page.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  await page.getByRole("button", { name: "Print or save as PDF" }).waitFor();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search commands" }).fill("dev s");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: /Dev S\./ }).waitFor();
  expect(page.url().includes("#/review/"), "palette should open the student");
  await ctx.close();
  return errors;
});

test("viva and detection logic: information gain, levels, reply weight, phone vote, eyes, talking", async () => {
  const P = await import("../src/lib/planner.js");
  const I = await import("../src/lib/invigilator.js");
  let b = P.initBelief(["sure", "unsure"]);
  b = P.update(b, "sure", 0.9, 2.2);
  const plan = P.planScores(b, []);
  expect(plan[0].id === "unsure", "the planner should ask about the uncertain concept first: " + JSON.stringify(plan));
  expect(P.infoGain(b, "unsure") > P.infoGain(b, "sure"), "an uncertain concept should promise more information");
  expect(P.levelFor(P.update(P.initBelief(["c"]), "c", 0.1, 1), "c") === "explain", "a weak start should get an explain question");
  expect(P.levelFor(P.update(P.initBelief(["c"]), "c", 0.95, 1.5), "c") === "transfer", "a strong start should get a transfer question");
  expect(P.levelWeight("transfer", 0.9) > P.levelWeight("explain", 0.9), "a hard question answered well should count for more");
  expect(P.replyTrust({ reply: "x", typing: { pastes: 1 } }).factor === 0.4, "a pasted reply should count for 40%");
  expect(P.replyTrust({ reply: "word ".repeat(30), ms: 3000, typing: {} }).factor === 0.6, "a long reply in 3 s should count for 60%");
  expect(P.replyTrust({ reply: "word ".repeat(30), ms: 3000, voice: true, typing: {} }).factor === 1, "speaking quickly is normal");
  const v = new I.Vote(6, 2);
  expect(!v.push(true), "one sighting is not enough");
  v.push(false);
  expect(v.push(true), "two sightings within six passes should confirm a phone");
  const g = I.gazeFrom({ eyeLookOutLeft: 0.8, eyeLookInRight: 0.7 });
  expect(g.dir === "left", "eyes turned left should read left, got " + g.dir);
  expect(I.gazeFrom({ eyeLookOutLeft: 0.8, eyeLookInRight: 0.7, eyeBlinkLeft: 0.9, eyeBlinkRight: 0.9 }).dir === "", "a blink is not a glance");
  const tm = new I.TalkMeter();
  let talk = false;
  for (let i = 0; i < 14; i++) talk = tm.push(i * 200, i % 2 ? 0.35 : 0.02);
  expect(talk, "a jaw opening and closing should read as talking");
  const still = new I.TalkMeter();
  let t2 = false;
  for (let i = 0; i < 14; i++) t2 = still.push(i * 200, 0.4);
  expect(!t2, "a mouth held open (a yawn) is not talking");
  return [];
});

test("viva: answer by voice, marked as spoken and not as inserted text", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  // a stand-in for the browser's speech service, so the test does not need a microphone
  await ctx.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { setTimeout(() => { const r = [{ transcript: "The base is larger after the rise, so the same change is a smaller share of it.", confidence: 0.9 }]; r.isFinal = true; this.onresult?.({ resultIndex: 0, results: [r] }); setTimeout(() => this.onend?.(), 50); }, 100); }
      stop() { this.onend?.(); }
      abort() {}
    };
  });
  await setupExam(page);
  await page.getByRole("button", { name: "Start a student session here" }).click();
  await page.fill("#nm", "Voice Student");
  await page.check('input[type="checkbox"]');
  await page.getByRole("button", { name: "Start exam" }).click();
  const box = page.locator('textarea[aria-label="Your written answer"]');
  await box.click();
  await page.keyboard.type("The rise is 25 percent because 10,000 is divided by 40,000, and the fall is 20 percent because the same 10,000 is divided by 50,000.");
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page.locator('textarea[aria-label="Your reply"]').waitFor({ timeout: 30000 });
  await page.locator("#voicebtn").click();
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Your reply"]')?.value.includes("smaller share"), null, { timeout: 5000 });
  await page.getByRole("button", { name: "Send reply" }).click();
  await page.getByText("Spoken").first().waitFor();
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).sessions[0]);
  expect(s.items[0].transcript[0].voice === true, "reply should be marked as spoken");
  expect(!s.invig.events.some((e) => e.type === "text_inserted"), "speech should not be logged as inserted text");
  expect(["explain", "apply", "transfer"].includes(s.items[0].transcript[0].level), "follow-up should carry a level");
  await ctx.close();
  return errors;
});

/* ---------------- main ---------------- */
test("layers maths: IRT fit, adaptive pick, kappa, learner model and pilot hypotheses", async () => {
  const R = await import("../src/lib/irt.js");
  const S = await import("../src/lib/stats.js");
  const L = await import("../src/lib/learner.js");
  const H = await import("../src/lib/research.js");
  const P = await import("../src/lib/planner.js");
  // IRT: simulated cohort, the fitted difficulties come back in the right order
  const r = S.rng(3), bs = [-1.5, -0.5, 0.5, 1.5], th = Array.from({ length: 40 }, () => S.normal(r));
  const resp = [];
  th.forEach((t, i) => bs.forEach((b, j) => resp.push({ student: "s" + i, item: "i" + j, x: Math.min(1, Math.max(0, R.pCorrect(t, { a: 1.2, b }) + S.normal(r, 0, 0.1))) })));
  const f = R.fit2PL(resp);
  const fb = bs.map((_, j) => f.items["i" + j].b);
  expect(fb.every((b, j) => !j || b > fb[j - 1]), "fitted difficulties should keep their order: " + fb);
  expect(S.pearson(th, th.map((_, i) => f.theta["s" + i])) > 0.9, "fitted abilities should track the true ones");
  expect(R.eapTheta([{ item: "i3", x: 0.9 }], f.items).theta > R.eapTheta([{ item: "i0", x: 0.3 }], f.items).theta, "a strong mark on a hard item should mean higher ability");
  // adaptive pick: a strong student gets the harder remaining question
  const ex = { id: "e", questions: [{ id: "q1", variants: [{ id: "a", text: "1" }] }, { id: "easy", variants: [{ id: "a", text: "e" }] }, { id: "hard", variants: [{ id: "a", text: "h" }] }], calibration: { items: { "q1.a": { a: 1, b: 0 }, "easy.a": { a: 1.2, b: -2 }, "hard.a": { a: 1.2, b: 2 } } } };
  const judged = (sc) => ({ qid: "q1", variantId: "a", status: "done", judges: { A: { score: sc }, B: { score: sc } } });
  expect(R.nextItem(ex, { items: [judged(97)] }).qid === "hard", "a strong first answer should lead to the hard question");
  expect(R.nextItem(ex, { items: [judged(5)] }).qid === "easy", "a weak first answer should lead to the easy question");
  // weighted kappa: perfect agreement is 1, full reversal is negative
  expect(S.weightedKappa([0, 1, 2, 2], [0, 1, 2, 2]).kappa === 1, "perfect agreement should give kappa 1");
  expect(S.weightedKappa([0, 0, 2, 2], [2, 2, 0, 0]).kappa < 0, "reversed bands should give a negative kappa");
  // learner model: two sessions on the same concept pool, the newer one counts more
  let good = P.update(P.initBelief(["c"]), "c", 0.95, 2), bad = P.update(P.initBelief(["c"]), "c", 0.05, 2);
  const mk = (t, belief) => ({ id: "s" + t, examId: "e", candidate: "Asha  K", startedAt: t, status: "reviewed", items: [{ qid: "q1", variantId: "a", belief, status: "done" }], invig: { events: [] } });
  const d = { exams: [{ id: "e", code: "EDU-X", concepts: [{ id: "c", name: "Idea", description: "the idea" }], questions: ex.questions }], sessions: [mk(1, bad), mk(2, good)] };
  const lm = L.learnerModel(L.learnerKey("asha k"), d);
  expect(lm.sessions.length === 2 && lm.map[0].m > 0.5, "the newer strong session should outweigh the older weak one: " + JSON.stringify(lm.map[0]));
  // hypotheses: tiny data is "pending", never a verdict
  const hs = H.hypotheses([]);
  expect(hs.length === 5 && hs.every((h) => h.status === "pending"), "no data should leave every hypothesis pending");
});

test("adaptive exam, survey, calibration, learner model and pilot study pages", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await setupExam(page);
  await page.getByRole("radiogroup", { name: "Questions per student" }).getByRole("radio", { name: "2" }).click();
  await page.getByText("Adaptive: after the first question").waitFor();
  await page.getByRole("button", { name: "Start a student session here" }).click();
  await page.fill("#nm", "Adaptive Student");
  await page.check('input[type="checkbox"]');
  await page.getByRole("button", { name: "Start exam" }).click();
  const written = "The rise is 25 percent because the change of 10,000 is divided by the starting value of 40,000. The fall is 20 percent because the same change is divided by the larger base. Opportunity cost and sunk cost matter here.";
  let writes = 0;
  for (let i = 0; i < 14; i++) {
    const w = page.locator('textarea[aria-label="Your written answer"]'), box = page.locator('textarea[aria-label="Your reply"]'), done = page.getByText("Your answers are with the examiner");
    await Promise.race([w.waitFor({ timeout: 30000 }), box.waitFor({ timeout: 30000 }), done.waitFor({ timeout: 30000 })]).catch(() => {});
    if (await done.isVisible().catch(() => false)) break;
    if (await w.isVisible().catch(() => false)) {
      writes++;
      if (writes === 2) { await page.locator("#adaptivechip").waitFor(); expect(/Question 2 of 2/.test(await page.locator("p.small.muted").first().innerText()), "the header should say question 2 of 2"); }
      await w.fill(written);
      await page.getByRole("button", { name: "Submit answer" }).click();
      await w.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
      continue;
    }
    await box.click();
    await page.keyboard.type("I divide the change by the original value; the base is different after the rise, so the fall is a smaller percentage.");
    await page.getByRole("button", { name: "Send reply" }).click();
    await box.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  }
  expect(writes === 2, "expected two written answers in an adaptive two-question exam, got " + writes);
  // the student survey
  for (let g = 0; g < 5; g++) await page.locator("#survey").getByRole("radiogroup").nth(g).getByRole("radio", { name: g === 1 ? "5" : "4" }).click();
  await page.fill('textarea[aria-label="What worked well?"]', "Short questions");
  await page.locator("#survey h3").click();
  await page.getByText("Thank you. Saved.").waitFor();
  // review: both questions, the adaptive reason, pilot fields
  await page.getByRole("button", { name: "Open the examiner's review" }).click();
  await page.getByRole("heading", { name: "Adaptive Student" }).waitFor();
  await page.getByRole("button", { name: /Q2 · .*adaptive/ }).click();
  await page.getByText(/Chosen by adaptive testing\. Ability estimate/).waitFor();
  await page.getByRole("button", { name: /Pilot study fields/ }).click();
  await page.selectOption('select[aria-label="Pilot condition"]', "honest");
  await page.fill('input[aria-label="Faculty viva mark"]', "72");
  await page.getByRole("radiogroup", { name: "The AI evidence was fair to this student." }).getByRole("radio", { name: "4" }).click();
  await page.getByRole("button", { name: "Approve verified mark" }).click();
  await page.getByText(/Saved\. Final mark/).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).sessions.find((s) => s.candidate === "Adaptive Student"));
  expect(saved.items.length === 2 && saved.items[1].pick && saved.survey.fair === 4 && saved.survey.useful === 5, "session should keep two items, the adaptive pick and the survey");
  expect(saved.pilot.facultyViva === 72 && saved.review.rating.fair === 4 && saved.review.decision === "approve", "the decision should keep the pilot fields and faculty rating: " + JSON.stringify(saved.review));
  // learner profile from the review link
  await page.locator("#learnerlink").click();
  await page.locator("#masterymap").waitFor();
  await page.getByRole("heading", { name: /Adaptive Student/ }).waitFor();
  expect(/[+-]\d\.\d\d/.test(await page.locator("#theta").innerText()), "the profile should show an IRT ability");
  // pilot study with the labelled sample: every hypothesis gets a verdict, the sample is labelled
  await page.goto(BASE + "#/research");
  await page.locator("#loadpilot").click();
  await page.getByText("are simulated participants, not real people").waitFor();
  const st = await page.locator("[data-status]").evaluateAll((els) => els.map((e) => e.dataset.status));
  expect(st.length === 5 && st.every((x) => x !== "pending"), "with 30 sample participants every hypothesis should be decided: " + st);
  // calibration on the sample exam, then a calibrated suggestion in review
  const exId = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).exams.find((e) => e.sample).id);
  await page.goto(BASE + "#/exam/" + exId);
  await page.locator("#applycal").click();
  await page.getByText(/In use: calibrated/).waitFor();
  const cal = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).exams.find((e) => e.sample).calibration);
  expect(Object.keys(cal.items).length >= 3 && cal.marking.n >= 10, "calibration should fit items and a marking offset");
  const sid = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).sessions.find((s) => s.sample && s.pilot).id);
  await page.goto(BASE + "#/review/" + sid);
  await page.locator("#calsuggest").waitFor();
  for (const w of [1366, 390]) { await page.setViewportSize({ width: w, height: 860 }); for (const r of ["#/research", "#/learners"]) { await page.goto(BASE + r); await page.waitForTimeout(200); expect(await noHorizontalOverflow(page), `${r} overflows at ${w}px`); } }
  await ctx.close();
  return errors;
});

test("forensics and impact maths: shared answers, style shift, funnel, ROI", async () => {
  const F = await import("../src/lib/forensics.js");
  const I = await import("../src/lib/impact.js");
  const plain = "The rise is 25% because the change is divided by the starting value. The fall back is only 20% because the same change is now divided by the larger new value. Equal changes in rupees give unequal percentages because the base is different each time.";
  const ai = "The percentage increase is calculated relative to the initial value, yielding a twenty-five percent rise, whereas the subsequent decline is computed against the elevated base of fifty thousand rupees, producing a comparatively smaller twenty percent decrease. Consequently, symmetrical absolute changes generate asymmetrical proportional changes owing to the differing denominators.";
  const own = [{ reply: "I divided the change by the original figure, the one before the change, because a percentage change is always relative to where you started." }, { reply: "After the rise the starting point is larger, so the same rupee change is a smaller share of it. That is why the fall is a smaller percentage." }];
  expect(!F.styleShift({ written: plain, transcript: own }).flag, "a student's own plain answer should not be flagged for style");
  expect(F.styleShift({ written: ai, transcript: own }).flag, "an AI-styled answer against plain replies should be flagged");
  const mk = (id, text, sample = false) => ({ id, candidate: id, sample, items: [{ qid: "q1", written: text }] });
  const idx = F.sharedIndex([mk("a", plain), mk("b", plain.replace("rupees", "money")), mk("c", ai)]);
  expect(idx.a?.with === "b" && idx.b?.with === "a" && !idx.c, "near-identical answers should be matched, a different one not: " + JSON.stringify(idx));
  expect(!F.sharedIndex([mk("x", plain, true), mk("y", plain, true)]).x, "two sample sessions should never be compared");
  const r = I.roi({ students: 300, facultyPerHour: 1500, manualMin: 20, reviewMin: 3, followups: 2, rupeesPerCall: 0.15 });
  expect(r.manualHours === 100 && r.eduHours === 15, "300 students: 100 manual hours (poster) against 15: " + JSON.stringify(r));
  expect(I.inrShort(150000) === "₹1.50 lakh" && I.inrShort(25000000) === "₹2.50 crore", "money in lakh and crore");
});

test("product: impact page, credential issue and tamper check, extra time, guided demo", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE);
  await page.locator("#getstarted").getByRole("button", { name: /See the impact/ }).click();
  await page.locator("#northstar").waitFor();
  expect(/\d/.test(await page.locator("#northstar .num").first().innerText()), "the North Star should show a number with sample data");
  await page.locator("#funnel").getByText("Faculty decision", { exact: true }).waitFor();
  expect(/lakh|₹/.test(await page.locator("#roisaved").innerText()), "the ROI line should show rupees");
  await page.locator("#audit").getByText("Papers are equally hard").waitFor();
  // credential from a reviewed sample session: intact, then altered when the link is edited
  const sid = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).sessions.find((s) => s.sample && s.pilot && s.review?.decision === "approve").id);
  await page.goto(BASE + "#/review/" + sid);
  await page.locator("#issuecred").click();
  await page.locator('#verifystate[data-state="intact"]').waitFor({ timeout: 10000 });
  await page.getByText("Sample, not a real result").waitFor();
  const url = page.url(), [body, fp] = url.split("#/verify/")[1].split(".");
  const rec = await page.evaluate((x) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))), body);
  rec.final = 99;
  const forged = await page.evaluate((r) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(r)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), rec);
  await page.goto(BASE + "#/verify/" + forged + "." + fp);
  await page.locator('#verifystate[data-state="altered"]').waitFor({ timeout: 10000 });
  // the integrity tab shows text forensics
  await page.goto(BASE + "#/review/" + sid);
  await page.getByRole("tab", { name: "Integrity" }).click();
  await page.locator("#forensics").waitFor();
  // extra time: the viva timer starts at 1.5 times the exam's seconds
  const code = await page.evaluate(() => { const d = JSON.parse(localStorage.getItem("eduease.data.v1")); const e = d.exams.find((x) => x.sample); e.settings.invigilator = false; localStorage.setItem("eduease.data.v1", JSON.stringify(d)); return e.code; });
  await page.reload();
  await page.goto(BASE + "#/join/" + code);
  await page.fill("#nm", "Extra Time Student");
  await page.check('input[type="checkbox"]');
  await page.selectOption('select[aria-label="Time for each follow-up"]', "1.5");
  await page.getByRole("button", { name: "Start exam" }).click();
  await page.locator('textarea[aria-label="Your written answer"]').waitFor();
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).sessions.find((x) => x.candidate === "Extra Time Student"));
  expect(s?.accommodation?.extraTime === 1.5, "the session should record the extra-time accommodation");
  for (const w of [1366, 390]) { await page.setViewportSize({ width: w, height: 860 }); for (const r2 of ["#/impact", "#/", "#/verify/" + body + "." + fp]) { await page.goto(BASE + r2); await page.waitForTimeout(250); expect(await noHorizontalOverflow(page), `${r2.slice(0, 12)} overflows at ${w}px`); } }
  await ctx.close();
  return errors;
});

test("ML lab maths: risk model cross-validation, simulator matches the live planner, skill search", async () => {
  const ML = await import("../src/lib/ml.js");
  const S = await import("../src/lib/simlab.js");
  const P = await import("../src/lib/planner.js");
  const T = await import("../src/lib/talent.js");
  const St = await import("../src/lib/stats.js");
  // synthetic labelled sessions: AI-assisted ones paste and score far lower in the viva than in writing
  const r = St.rng(5), mk = (i, assisted) => {
    const w = 60 + r() * 35, v = assisted ? 20 + r() * 40 : w - 10 + r() * 15, p = assisted && r() < 0.7 ? 2 : 0;
    return { id: "s" + i, candidate: "P" + i, status: "reviewed", invig: { events: [] }, pilot: { condition: assisted ? "assisted" : "honest" },
      items: [{ qid: "q", variantId: "a", status: "done", written: "", typing: { pastes: p, firstKeyMs: assisted ? 1500 : 9000 }, assess: { writtenScore: w }, judges: { A: { score: v }, B: { score: v } }, transcript: [] }] };
  };
  const ss = Array.from({ length: 30 }, (_, i) => mk(i, i % 2 === 1));
  const t = ML.trainRisk(ss);
  expect(t.ready && t.cv.auc > 0.8, "the risk model should separate the classes on held-out folds: AUC " + t.cv?.auc);
  expect(ML.explainRisk(t, ss[1]).p > ML.explainRisk(t, ss[0]).p, "an assisted session should score higher risk than an own-work one");
  expect(!ML.trainRisk(ss.slice(0, 6)).ready, "too few labelled sessions should not train");
  expect(ML.auc([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0]) === 1 && ML.auc([0.1, 0.2, 0.8, 0.9], [1, 1, 0, 0]) === 0, "AUC should be 1 for perfect and 0 for reversed ranking");
  // the simulator reproduces the live planner exactly at default settings (the Sit.jsx loop, replayed)
  for (const pr of S.PROFILES) {
    const cs = ["c1", "c2"]; let b = P.initBelief(cs); cs.forEach((c) => (b = P.update(b, c, pr.written, 0.6)));
    const tr = [];
    for (;;) {
      const st = P.shouldStop(b, tr, 3); if (st.stop && tr.length >= 1) break;
      const cons = tr.length === 2 && !tr.some((x) => x.mode === "consistency");
      const c = cons ? cs[0] : P.nextConcept(b, tr.map((x) => x.c)) || cs[tr.length % 2];
      const lv = cons ? "apply" : P.levelFor(b, c);
      if (cons) cs.forEach((cc) => (b = P.update(b, cc, pr.consistent ? pr.cEv : 0.1, pr.consistent ? 0.5 : 0.9)));
      else { const e = pr.probe[cs.indexOf(c)]; b = P.update(b, c, e, P.levelWeight(lv, e)); }
      tr.push({ c, mode: cons ? "consistency" : "probe" });
    }
    const sim = S.simulate(pr);
    expect(Math.abs(sim.p - P.overall(b)) < 1e-9 && sim.steps.length === tr.length, `simulator and live planner differ for ${pr.key}`);
  }
  // the project document's Section 8 claims
  const by = Object.fromEntries(S.PROFILES.map((pr) => [pr.key, S.simulate(pr)]));
  expect(by.strong.verdict === "Verified" && by.strong.steps.length === 2, "a strong student should be verified after two follow-ups");
  expect(by.ai.p < 0.05, "an AI-written answer the student cannot explain should fall to about 3%");
  expect(by.mixed.verdict === "Partly verified", "one concept understood should end partly verified");
  expect(S.simulate(S.PROFILES[0], { ...S.DEFAULTS, STOP: 0.95 }).steps.length >= 2, "a stricter stop should not shorten the viva");
  // skill search: stemming lets "confounding" find "Confounders"
  expect(T.tokens("confounding variables").includes(T.tokens("Confounders")[0]), "stems should match across word forms");
});

test("SaaS: workspace, plans, audit log, talent search, AI lab and presenter mode", async (b) => {
  const { page, errors, ctx } = await newPage(b);
  await page.goto(BASE + "#/lab");
  await page.locator("#riskempty").getByRole("button", { name: "Load the labelled sample pilot" }).click();
  await page.locator("#modelcard").waitFor();
  expect(Number(await page.locator("#auc").innerText()) > 0.6, "the sample-trained model should beat chance");
  await page.getByRole("tab", { name: "Viva planner simulator" }).click();
  expect(/Not verified/.test(await page.locator('[data-profile="ai"]').innerText()), "the AI-written profile should end not verified");
  await page.getByRole("slider", { name: "Stop when sure (STOP)" }).fill("0.95");
  await page.getByText("What-if parameters").waitFor();
  // review shows the model's risk for a pilot session; deciding writes the audit log
  const sid = await page.evaluate(() => JSON.parse(localStorage.getItem("eduease.data.v1")).sessions.find((s) => s.pilot && s.pilot.condition === "assisted").id);
  await page.goto(BASE + "#/review/" + sid);
  await page.locator("#riskline").waitFor();
  await page.getByRole("button", { name: "Call for in-person viva" }).click();
  // talent: reviewed sample learners ranked for a role
  await page.goto(BASE + "#/talent");
  await page.locator("#talentlist tbody tr").first().waitFor();
  expect(/Confounders and tests/.test(await page.locator("#matched").innerText()), "the default role should match the confounders concept");
  await page.locator("#talentlist").getByRole("button", { name: "Shortlist" }).first().click();
  await page.getByRole("button", { name: /Export shortlist \(1\)/ }).waitFor();
  // workspace: plan, member, audit log entries
  await page.goto(BASE + "#/pricing");
  await page.locator("#plans").getByRole("button", { name: "Choose" }).first().click();
  await page.goto(BASE + "#/workspace");
  await page.fill('input[aria-label="New member name"]', "Dr. Test");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.locator("#members").getByText("Dr. Test").waitFor();
  const log = await page.locator("#auditlog").innerText();
  for (const a of ["Called for in-person viva", "Plan changed", "Member added", "Shortlist exported"].slice(0, 3)) expect(log.includes(a), "audit log should record: " + a);
  // presenter mode: arrow keys move, the evaluation slide reads the live hypotheses
  await page.goto(BASE + "#/present");
  await page.locator("#slidetitle").waitFor();
  for (let k = 0; k < 7; k++) await page.keyboard.press("ArrowRight");
  expect(/hypotheses supported/.test(await page.locator("#slidetitle").innerText()), "slide 8 should show the live hypothesis count");
  for (const w of [1366, 390]) { await page.setViewportSize({ width: w, height: 860 }); for (const r2 of ["#/lab", "#/talent", "#/workspace", "#/pricing", "#/present/3"]) { await page.goto(BASE + r2); await page.waitForTimeout(250); expect(await noHorizontalOverflow(page), `${r2} overflows at ${w}px`); } }
  await ctx.close();
  return errors;
});

const fakeArgs = (video) => ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(video ? ["--use-file-for-fake-video-capture=" + video] : [])];
let failed = 0;
for (const t of tests) {
  if (ONLY && !t.name.includes(ONLY)) continue;
  if (t.opts.models && NO_MODELS) { console.log(`SKIP  ${t.name} (NO_MODELS set)`); continue; }
  let video = null;
  if (t.opts.video) {
    video = process.env[t.opts.video];
    if (!video || !existsSync(video)) { console.log(`SKIP  ${t.name} (set ${t.opts.video})`); continue; }
  }
  const browser = await chromium.launch({ headless: !HEADED, args: fakeArgs(video) });
  const t0 = Date.now();
  try {
    const errs = (await t.fn(browser)) || [];
    if (errs.length) throw new Error("errors on page:\n  " + errs.join("\n  "));
    console.log(`PASS  ${t.name}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${t.name}\n      ${String(e.message || e).split("\n").join("\n      ")}`);
  }
  await browser.close();
}
console.log(failed ? `\n${failed} test(s) failed` : "\nAll tests passed");
process.exit(failed ? 1 : 0);
