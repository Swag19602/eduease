// AI layer. Live mode calls Google's Gemini API from this browser with the key saved on this device.
// Offline demo mode uses the built-in bank, pre-written follow-ups and keyword scoring, and says so in the UI.
import { getKey, getSettings, aiMode } from "./store.js";
import { SAMPLE_BANK, OFFLINE_FOLLOWUPS, CONSISTENCY_PROMPT } from "./sample.js";
import { clamp, hash } from "./util.js";
import { LEVELS } from "./planner.js";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/";

export class AIError extends Error {
  constructor(msg, detail) { super(msg); this.detail = detail; }
}

const SYSTEM = `You are the assessment engine inside EduEase, an exam platform for Indian schools, coaching centres and universities.
You write in plain, precise Indian English. Use ₹ and lakh/crore where money appears. Never use em dashes or en dashes.
You always reply with one JSON object that matches the requested shape exactly, with no commentary and no code fences.`;

async function gemini({ prompt, model, temperature = 0.4, maxTokens = 2048, signal }) {
  const key = getKey();
  if (!key) throw new AIError("No Gemini key is saved on this device. Add one in Settings, or switch on offline demo mode.");
  const m = model || getSettings().model;
  const body = (thinking) => ({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature, maxOutputTokens: maxTokens, responseMimeType: "application/json",
      ...(thinking ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
    },
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  if (signal) signal.addEventListener("abort", () => ctrl.abort());
  const send = (thinking) => fetch(ENDPOINT + encodeURIComponent(m) + ":generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body(thinking)),
    signal: ctrl.signal,
  });
  let res;
  try {
    res = await send(true);
    if (res.status === 400) {
      const t = await res.clone().text();
      if (/thinking/i.test(t)) res = await send(false);
    }
  } catch (e) {
    clearTimeout(timer);
    if (e.name === "AbortError") throw new AIError("Gemini took too long to answer. Check the connection and try again.");
    throw new AIError("Could not reach Gemini. Check the internet connection.", String(e));
  }
  clearTimeout(timer);
  if (!res.ok) {
    let msg = "";
    try { msg = (await res.json())?.error?.message || ""; } catch {}
    if (res.status === 400 && /api key/i.test(msg)) throw new AIError("Gemini rejected the key. Check it in Settings.", msg);
    if (res.status === 403) throw new AIError("This key is not allowed to use Gemini. Check the key's restrictions in Google AI Studio.", msg);
    if (res.status === 404) throw new AIError(`The model "${m}" is not available to this key. Pick another model in Settings.`, msg);
    if (res.status === 429) throw new AIError("Gemini's rate limit was reached. Wait a minute and try again.", msg);
    throw new AIError(`Gemini returned an error (${res.status}).`, msg);
  }
  const data = await res.json();
  const cand = data?.candidates?.[0];
  if (cand?.finishReason === "SAFETY" || data?.promptFeedback?.blockReason) throw new AIError("Gemini declined to answer this one. Rephrase the answer or try again.");
  const parts = cand?.content?.parts || [];
  const text = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
  if (!text) throw new AIError(cand?.finishReason === "MAX_TOKENS" ? "Gemini ran out of room before answering. Try again." : "Gemini returned an empty answer. Try again.", JSON.stringify(data).slice(0, 400));
  return parseJSON(text);
}

export function parseJSON(raw) {
  const s = String(raw).replace(/```json|```/g, "").trim();
  const i = s.indexOf("{"), j = s.lastIndexOf("}");
  if (i < 0 || j < 0) throw new AIError("The AI answer was not in the expected format. Try again.", s.slice(0, 300));
  try { return JSON.parse(s.slice(i, j + 1)); } catch (e) { throw new AIError("The AI answer was not in the expected format. Try again.", s.slice(0, 300)); }
}

const live = () => aiMode() === "live";
const nodash = (s) => String(s ?? "").replace(/\s*[–—]\s*/g, ", ");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 1. question bank ---------------- */
export async function generateBank({ subject, topic, level, nQuestions = 3, nVariants = 3 }) {
  if (!live()) { await sleep(1400); return structuredClone(SAMPLE_BANK); }
  const prompt = `Create a question bank for a written exam followed by a short oral viva.
Subject: ${subject}
Syllabus or topic: ${topic}
Level: ${level}

Rules:
- Identify ${Math.max(nQuestions * 2, 4)} distinct concepts from the topic. Each concept is one testable idea, named in 2 to 4 words.
- Write ${nQuestions} questions. Each question tests exactly 2 of the concepts and needs a short written explanation (120 to 200 words), not a one-word answer.
- Each question has ${nVariants} variants of equal difficulty that test the same concepts with different numbers or contexts, so no two students get the same paper. Prefer Indian contexts. Every variant must be self-contained and solvable.
- Each question has a rubric: "full" lists 3 things a full-credit answer contains, "partial" lists 2 signs of partial understanding, "misconceptions" lists 2 common wrong ideas.
- For each of the question's concepts, give 6 short lowercase keywords or phrases a correct answer would likely contain.

Return JSON:
{"concepts":[{"id":"c1","name":"...","description":"one sentence"}],
 "questions":[{"id":"q1","title":"2 to 4 words","conceptIds":["c1","c2"],"marks":10,
   "rubric":{"full":["..."],"partial":["..."],"misconceptions":["..."]},
   "keywords":{"c1":["..."],"c2":["..."]},
   "variants":[{"id":"a","text":"..."}]}]}`;
  const out = await gemini({ prompt, temperature: 0.7, maxTokens: 16384 });
  return cleanBank(out);
}

function cleanBank(b) {
  const concepts = (b.concepts || []).map((c, i) => ({ id: String(c.id || "c" + (i + 1)), name: nodash(c.name), description: nodash(c.description) }));
  const ids = new Set(concepts.map((c) => c.id));
  const questions = (b.questions || []).map((q, i) => ({
    id: String(q.id || "q" + (i + 1)),
    title: nodash(q.title || "Question " + (i + 1)),
    conceptIds: (q.conceptIds || []).map(String).filter((id) => ids.has(id)).slice(0, 3),
    marks: Number(q.marks) || 10,
    rubric: { full: (q.rubric?.full || []).map(nodash), partial: (q.rubric?.partial || []).map(nodash), misconceptions: (q.rubric?.misconceptions || []).map(nodash) },
    keywords: q.keywords || {},
    variants: (q.variants || []).map((v, j) => ({ id: String(v.id || "abcdef"[j]), text: nodash(v.text) })).filter((v) => v.text),
  })).filter((q) => q.variants.length && q.conceptIds.length);
  if (!concepts.length || !questions.length) throw new AIError("The AI returned an incomplete question bank. Try again.");
  return { concepts, questions };
}

export async function regenerateVariant({ subject, level, question, concepts }) {
  if (!live()) { await sleep(700); return null; }
  const names = question.conceptIds.map((id) => concepts.find((c) => c.id === id)?.name).join(" and ");
  const prompt = `Write one new variant of this exam question for ${level} ${subject}. It must test the same concepts (${names}) at the same difficulty, with different numbers or a different Indian context, and be self-contained.
Existing variants:\n${question.variants.map((v) => "- " + v.text).join("\n")}
Return JSON: {"text":"..."}`;
  const out = await gemini({ prompt, temperature: 0.9, maxTokens: 4096 });
  return nodash(out.text || "");
}

/* ---------------- 2. written answer ---------------- */
export async function assessWritten({ question, variantText, answer, concepts }) {
  const cs = question.conceptIds.map((id) => concepts.find((c) => c.id === id)).filter(Boolean);
  if (!live()) { await sleep(900); return offlineAssess({ question, answer, cs }); }
  const prompt = `Assess a student's written answer. Judge only what the text shows; a confident tone is not evidence.
Question: ${variantText}
Rubric, full credit: ${question.rubric.full.join("; ")}
Partial credit: ${question.rubric.partial.join("; ")}
Misconceptions: ${question.rubric.misconceptions.join("; ")}
Concepts to judge: ${cs.map((c) => `${c.id} = ${c.name} (${c.description})`).join("; ")}

Student's answer:
"""${answer}"""

For each concept give "evidence" from 0 to 1 (0 = wrong or absent, 0.5 = partly shown, 1 = clearly and correctly shown), "weight" from 0.5 to 1.5 (how informative the text is about that concept), a one-line "note" for the examiner, and a short exact "quote" from the answer that supports it ("" if none). Also give "writtenScore" from 0 to 100 for the answer as written, and a one-sentence "summary".
Return JSON: {"perConcept":[{"conceptId":"...","evidence":0.0,"weight":1.0,"note":"...","quote":"..."}],"writtenScore":0,"summary":"..."}`;
  const out = await gemini({ prompt, temperature: 0.2, maxTokens: 4096 });
  return {
    perConcept: cs.map((c) => {
      const x = (out.perConcept || []).find((p) => String(p.conceptId) === c.id) || {};
      return { conceptId: c.id, evidence: clamp(Number(x.evidence) || 0, 0, 1), weight: clamp(Number(x.weight) || 1, 0.5, 1.5), note: nodash(x.note), quote: nodash(x.quote) };
    }),
    writtenScore: clamp(Math.round(Number(out.writtenScore) || 0), 0, 100),
    summary: nodash(out.summary),
  };
}

/* ---------------- 3. follow-up question ---------------- */
export async function nextFollowUp({ question, variantText, written, transcript, concept, mode, quote, n, level = "apply" }) {
  const L = LEVELS[level] || LEVELS.apply;
  if (!live()) {
    await sleep(800);
    if (mode === "consistency") return { question: CONSISTENCY_PROMPT.replace("{quote}", quote || shortQuote(written)), intent: "Consistency check: the student restates an earlier claim.", expected: ["Same conclusion as before", "Names the key number"] };
    const list = OFFLINE_FOLLOWUPS[concept.id] || [`Explain ${concept.name.toLowerCase()} in your own words, using the numbers in this question.`, `Give one example where ${concept.name.toLowerCase()} would change a business decision.`];
    // the first pre-written question for a concept explains, the second applies or transfers
    const asked = new Set(transcript.filter((t) => t.conceptId === concept.id).map((t) => t.question));
    const prefer = level === "explain" ? [0, 1] : [1, 0];
    const pick = prefer.map((i) => list[i]).find((x) => x && !asked.has(x)) || list[asked.size % list.length];
    return { question: pick, intent: `${L.label}: ${concept.name}`, expected: [concept.description] };
  }
  const prompt = mode === "consistency"
    ? `You are running an oral viva. Ask one consistency-check question: make the student restate, in different words, a claim they made earlier, so outside help would show up as drift.
Question: ${variantText}
Earlier claim to revisit: "${quote || shortQuote(written)}"
Transcript so far:\n${fmtTranscript(written, transcript)}
Keep it under 35 words. Return JSON: {"question":"...","intent":"one line","expected":["what a consistent answer contains"]}`
    : `You are running a short oral viva after a written answer. Ask ONE follow-up question that tests whether the student genuinely understands: ${concept.name} (${concept.description}).
Ground it in the student's own words or numbers. Do not repeat earlier follow-ups. Do not reveal the answer or say whether they were right. It must be answerable in 2 or 3 sentences within 90 seconds. Under 40 words.
Exam question: ${variantText}
Rubric, full credit: ${question.rubric.full.join("; ")}
Known misconceptions: ${question.rubric.misconceptions.join("; ")}
Transcript so far:\n${fmtTranscript(written, transcript)}
This is follow-up number ${n}.
Difficulty: ${L.label}. ${L.hint}
Return JSON: {"question":"...","intent":"one line on what this probes","expected":["2 or 3 points a strong answer contains"]}`;
  const out = await gemini({ prompt, temperature: 0.6, maxTokens: 4096 });
  return { question: nodash(out.question), intent: nodash(out.intent), expected: (out.expected || []).map(nodash) };
}

/* ---------------- 4. judge one reply ---------------- */
export async function judgeReply({ question, variantText, concept, followup, reply, transcript, written, timedOut, mode }) {
  if (!live()) { await sleep(700); return offlineJudgeReply({ question, concept, reply, timedOut, mode, written }); }
  if (!reply.trim()) return { evidence: 0.1, weight: 0.8, consistent: true, note: timedOut ? "No answer before time ran out." : "No answer.", quote: "" };
  const prompt = `Judge one reply in an oral viva. Be fair and strict: a vague or memorised-sounding reply is weak evidence; a specific, correct explanation in the student's own words is strong evidence.
Exam question: ${variantText}
Concept being tested: ${concept.name} (${concept.description})
Follow-up asked: ${followup.question}
What a strong reply contains: ${(followup.expected || []).join("; ")}
${mode === "consistency" ? "This was a consistency check. Set consistent=false if the reply contradicts the student's earlier claims." : ""}
Earlier transcript:\n${fmtTranscript(written, transcript)}
Student's reply${timedOut ? " (time ran out, partial)" : ""}:
"""${reply}"""
Return JSON: {"evidence":0.0,"weight":1.0,"consistent":true,"note":"one line for the examiner","quote":"short exact quote from the reply"}`;
  const out = await gemini({ prompt, temperature: 0.1, maxTokens: 4096 });
  return { evidence: clamp(Number(out.evidence) || 0, 0, 1), weight: clamp(Number(out.weight) || 1, 0.5, 1.5), consistent: out.consistent !== false, note: nodash(out.note), quote: nodash(out.quote) };
}

/* ---------------- 5. final judges ---------------- */
export async function finalJudge({ judge, question, variantText, written, transcript, concepts, belief }) {
  const cs = question.conceptIds.map((id) => concepts.find((c) => c.id === id)).filter(Boolean);
  if (!live()) { await sleep(600); return offlineFinal({ judge, written, transcript, belief, cs }); }
  const s = getSettings();
  const persona = judge === "A"
    ? "You are Judge A, a strict subject examiner who marks against the rubric."
    : "You are Judge B, an independent examiner who did not see Judge A's marks. You focus on whether the student could explain and apply the idea in their own words.";
  const prompt = `${persona}
Mark the whole exam item: the written answer and the viva together. The viva exists to verify that the student understands what they wrote.
Exam question: ${variantText}
Rubric, full credit: ${question.rubric.full.join("; ")}
Misconceptions: ${question.rubric.misconceptions.join("; ")}
Concepts: ${cs.map((c) => c.name).join(", ")}
Full record:\n${fmtTranscript(written, transcript)}

Give "score" from 0 to 100 for verified understanding. Give five dimension scores from 0 to 100: "understanding", "reasoning", "application", "consistency", "communication". Give "verdict": "verified", "partly" or "not_verified". Give a two-sentence "rationale" and up to 2 short exact "quotes" from the student that justify it.
Return JSON: {"score":0,"dims":{"understanding":0,"reasoning":0,"application":0,"consistency":0,"communication":0},"verdict":"...","rationale":"...","quotes":["..."]}`;
  const out = await gemini({ prompt, model: judge === "B" ? s.judgeModel || s.model : s.model, temperature: judge === "A" ? 0.1 : 0.3, maxTokens: 4096 });
  const d = out.dims || {};
  return {
    judge, model: judge === "B" ? s.judgeModel || s.model : s.model,
    score: clamp(Math.round(Number(out.score) || 0), 0, 100),
    dims: Object.fromEntries(["understanding", "reasoning", "application", "consistency", "communication"].map((k) => [k, clamp(Math.round(Number(d[k]) || 0), 0, 100)])),
    verdict: ["verified", "partly", "not_verified"].includes(out.verdict) ? out.verdict : "partly",
    rationale: nodash(out.rationale), quotes: (out.quotes || []).map(nodash).slice(0, 2),
  };
}

// Tries the chosen model, then the others, and keeps the first that answers. Judge B gets a different working model if there is one.
export async function testKey(models) {
  const tried = [];
  const ok = [];
  for (const m of models) {
    try { await gemini({ prompt: 'Reply with JSON {"ok":true}', model: m, maxTokens: 1024 }); ok.push(m); if (ok.length === 2) break; }
    catch (e) {
      tried.push(`${m}: ${e.message}`);
      if (/rejected the key|not allowed/i.test(e.message)) throw e; // a bad key fails on every model
    }
  }
  if (!ok.length) throw new AIError("None of the models answered.", tried.join(" | "));
  return { model: ok[0], judgeModel: ok[1] || ok[0], tried };
}

/* ---------------- helpers and offline logic ---------------- */
function fmtTranscript(written, transcript) {
  const lines = [`WRITTEN ANSWER: ${written}`];
  (transcript || []).forEach((t, i) => {
    lines.push(`FOLLOW-UP ${i + 1}: ${t.question}`);
    lines.push(`REPLY ${i + 1}${t.timedOut ? " (time ran out)" : ""}: ${t.reply || "(no reply)"}`);
  });
  return lines.join("\n");
}
export function shortQuote(text) {
  const s = String(text || "").split(/(?<=[.!?])\s+/).find((x) => x.split(" ").length > 5) || String(text || "");
  return s.length > 140 ? s.slice(0, 137) + "..." : s;
}
function kwScore(text, kws) {
  const t = String(text || "").toLowerCase();
  if (!kws || !kws.length) return Math.min(1, t.split(/\s+/).length / 60);
  const hits = kws.filter((k) => t.includes(String(k).toLowerCase())).length;
  return Math.min(1, hits / Math.max(2, Math.ceil(kws.length * 0.45)));
}
function offlineAssess({ question, answer, cs }) {
  const words = answer.trim().split(/\s+/).filter(Boolean).length;
  const per = cs.map((c) => {
    const k = kwScore(answer, question.keywords?.[c.id]);
    const ev = clamp(0.15 + 0.7 * k * Math.min(1, words / 40), 0.05, 0.9);
    return { conceptId: c.id, evidence: ev, weight: 1, note: ev > 0.6 ? "Key points present in the written answer." : ev > 0.35 ? "Partly addressed." : "Not clearly addressed.", quote: shortQuote(answer).slice(0, 90) };
  });
  const score = Math.round(100 * clamp(0.25 + 0.75 * (per.reduce((a, p) => a + p.evidence, 0) / per.length), 0, 1));
  return { perConcept: per, writtenScore: score, summary: "Offline demo scoring by keyword match against the rubric." };
}
function offlineJudgeReply({ question, concept, reply, timedOut, mode, written }) {
  const words = reply.trim().split(/\s+/).filter(Boolean).length;
  if (!words) return { evidence: 0.1, weight: 0.8, consistent: true, note: timedOut ? "No answer before time ran out." : "No answer.", quote: "" };
  if (mode === "consistency") {
    const k = kwScore(reply, [...new Set(String(written).toLowerCase().match(/\d[\d,.%]*|[a-z]{6,}/g) || [])].slice(0, 12));
    return { evidence: clamp(0.3 + 0.6 * k, 0, 0.9), weight: 0.8, consistent: k > 0.25, note: k > 0.25 ? "Restated the earlier claim consistently." : "Restatement drifted from the earlier claim.", quote: reply.slice(0, 80) };
  }
  const k = kwScore(reply, question.keywords?.[concept.id]);
  const ev = clamp(0.12 + 0.75 * k * Math.min(1, words / 18) - (timedOut ? 0.1 : 0), 0.05, 0.92);
  return { evidence: ev, weight: 1, consistent: true, note: ev > 0.6 ? "Explained the idea in their own words." : ev > 0.35 ? "Partly explained." : "Did not explain the idea.", quote: reply.slice(0, 80) };
}
function offlineFinal({ judge, written, transcript, belief, cs }) {
  const ms = cs.map((c) => { const x = belief[c.id] || { a: 2, b: 2 }; return x.a / (x.a + x.b); });
  const base = 100 * (ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length));
  const jitter = ((hash(written + judge) % 9) - 4) * (judge === "B" ? 1.4 : 0.6);
  const score = clamp(Math.round(base + jitter), 0, 100);
  const consistent = (transcript || []).every((t) => t.judge?.consistent !== false);
  const dims = {
    understanding: clamp(Math.round(score + 3), 0, 100), reasoning: clamp(Math.round(score - 2 + jitter / 2), 0, 100),
    application: clamp(Math.round(score - 4), 0, 100), consistency: consistent ? clamp(score + 8, 0, 100) : clamp(score - 25, 0, 100),
    communication: clamp(Math.round(score + 1 - jitter / 2), 0, 100),
  };
  return { judge, model: "offline demo", score, dims, verdict: score >= 70 ? "verified" : score >= 45 ? "partly" : "not_verified", rationale: "Offline demo mark from keyword evidence and the viva belief. Connect Gemini for real marking.", quotes: [shortQuote(written).slice(0, 90)] };
}
