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
    calls.push({ kind, model, key, hasSystem: !!body.systemInstruction, json: body?.generationConfig?.responseMimeType });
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
    await box.fill(reply);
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

/* ---------------- main ---------------- */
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
