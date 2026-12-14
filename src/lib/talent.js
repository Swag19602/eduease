// Talent search for placement cells and employers: rank learners by verified understanding of the
// skills a role needs. Matching is TF-IDF cosine similarity between the query and each concept's name
// and description (with simple stemming), so "confounding variables" finds "Confounders and tests".
// Only faculty-reviewed sessions count as evidence.
import { learnerModel, learnerKey } from "./learner.js";

const STOP = new Set("a an and or the of to in on for with by is are be how why what when who can at from as it its this that their".split(" "));
const stem = (w) => w.replace(/(ations?|ings?|ers?|ies|es|s|ed|ly)$/, "").slice(0, 7);
export const tokens = (t) => String(t || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem);

function tfidf(docs) {
  const df = new Map();
  docs.forEach((d) => new Set(d).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
  const N = docs.length;
  const idf = (w) => Math.log(1 + N / (1 + (df.get(w) || 0))) + 0.5;
  const vec = (d) => { const v = new Map(); d.forEach((w) => v.set(w, (v.get(w) || 0) + 1)); v.forEach((c, w) => v.set(w, c * idf(w))); return v; };
  return { vec };
}
export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  a.forEach((v, w) => { na += v * v; if (b.has(w)) dot += v * b.get(w); });
  b.forEach((v) => (nb += v * v));
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function search(d, query, { minSim = 0.12 } = {}) {
  const by = new Map();
  d.sessions.filter((s) => s.status === "reviewed").forEach((s) => { const k = learnerKey(s.candidate); by.set(k, [...(by.get(k) || []), s]); });
  const all = [...by.entries()].map(([k, ss]) => learnerModel(k, d, ss));
  const concepts = [...new Map(all.flatMap((l) => l.map.map((c) => [c.name.toLowerCase(), c]))).values()];
  const docs = concepts.map((c) => tokens(`${c.name} ${c.name} ${c.description}`));
  const q = tokens(query);
  const T = tfidf([...docs, q]);
  const qv = T.vec(q);
  const sims = new Map(concepts.map((c, i) => [c.name.toLowerCase(), q.length ? cosine(qv, T.vec(docs[i])) : 1]));
  const matched = [...sims.entries()].filter(([, s]) => s >= minSim).sort((a, b) => b[1] - a[1]);
  const rows = all.map((l) => {
    let w = 0, sum = 0; const hits = [];
    l.map.forEach((c) => { const s = sims.get(c.name.toLowerCase()) || 0; if (s >= minSim) { w += s; sum += s * c.p; hits.push({ name: c.name, p: c.p, sim: s }); } });
    const coverage = matched.length ? hits.length / matched.length : 0;
    const fit = w ? (sum / w) * (0.6 + 0.4 * coverage) : null;
    return { l, fit, hits: hits.sort((a, b) => b.sim - a.sim), coverage, credential: l.sessions.some((s) => s.credentialAt), clean: l.flagged === 0 };
  }).filter((r) => r.fit != null).sort((a, b) => b.fit - a.fit);
  return { rows, matched: matched.map(([n, s]) => ({ name: concepts.find((c) => c.name.toLowerCase() === n).name, sim: s })), pool: all.length };
}
