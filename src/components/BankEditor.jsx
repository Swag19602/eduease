import { useState } from "react";
import { regenerateVariant } from "../lib/ai.js";
import { aiMode } from "../lib/store.js";
import { Spinner } from "./ui.jsx";

// Shows and edits a question bank: concept map, questions, variants, rubrics.
export default function BankEditor({ exam, onChange, editable = true }) {
  const [open, setOpen] = useState(exam.questions[0]?.id);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const cmap = Object.fromEntries(exam.concepts.map((c) => [c.id, c]));

  const setQ = (qid, fn) => onChange({ ...exam, questions: exam.questions.map((q) => (q.id === qid ? fn(structuredClone(q)) : q)) });
  const addVariant = async (q) => {
    setErr(""); setBusy(q.id);
    try {
      const text = await regenerateVariant({ subject: exam.subject, level: exam.level, question: q, concepts: exam.concepts });
      const t = text || "New variant: edit this text.";
      setQ(q.id, (x) => { x.variants.push({ id: "v" + Date.now().toString(36), text: t }); return x; });
    } catch (e) { setErr(e.message); }
    setBusy("");
  };

  return (
    <div>
      <div className="card pad">
        <div className="spread">
          <h3>Concept map</h3>
          <span className="small muted">{exam.concepts.length} concepts</span>
        </div>
        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          {exam.concepts.map((c) => (
            <span key={c.id} className="chip b" title={c.description} style={{ fontSize: 13.5, padding: "6px 12px" }}>{c.name}</span>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 16 }} className="stack">
        {exam.questions.map((q, qi) => {
          const isOpen = open === q.id;
          return (
            <div key={q.id} className="card" style={{ overflow: "hidden" }}>
              <button onClick={() => setOpen(isOpen ? "" : q.id)} style={{ all: "unset", cursor: "pointer", display: "flex", width: "100%", boxSizing: "border-box", padding: "18px 22px", gap: 14, alignItems: "center" }} aria-expanded={isOpen}>
                <span className="num" style={{ fontWeight: 700, color: "#E8A33D", fontSize: 18 }}>Q{qi + 1}</span>
                <span style={{ flex: 1 }}>
                  <b style={{ fontFamily: "var(--head)", fontSize: 17 }}>{q.title}</b>
                  <span className="row" style={{ gap: 6, marginTop: 6 }}>
                    {q.conceptIds.map((id) => <span key={id} className="chip">{cmap[id]?.name || id}</span>)}
                    <span className="chip a">{q.variants.length} variants</span>
                  </span>
                </span>
                <span aria-hidden="true" style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform .2s", color: "#8B94AD" }}>▾</span>
              </button>
              {isOpen && (
                <div style={{ padding: "0 22px 22px" }} className="rise">
                  <div className="stack">
                    {q.variants.map((v, vi) => (
                      <div key={v.id} style={{ display: "grid", gridTemplateColumns: "34px minmax(0,1fr) auto", gap: 10, alignItems: "start" }}>
                        <span className="num faint" style={{ paddingTop: 11 }}>{String.fromCharCode(65 + vi)}</span>
                        {editable ? (
                          <textarea value={v.text} rows={3} style={{ minHeight: 0 }} aria-label={`Question ${qi + 1} variant ${vi + 1}`}
                            onChange={(e) => setQ(q.id, (x) => { x.variants[vi].text = e.target.value; return x; })} />
                        ) : <p style={{ paddingTop: 10 }}>{v.text}</p>}
                        {editable && q.variants.length > 1 ? (
                          <button className="btn quiet sm" title="Remove this variant" onClick={() => setQ(q.id, (x) => { x.variants.splice(vi, 1); return x; })}>Remove</button>
                        ) : <span />}
                      </div>
                    ))}
                  </div>
                  {editable && (
                    <div className="row" style={{ marginTop: 12 }}>
                      <button className="btn ghost sm" onClick={() => addVariant(q)} disabled={busy === q.id}>
                        {busy === q.id ? <><Spinner dark /> Writing variant…</> : aiMode() === "live" ? "Add an AI variant" : "Add a blank variant"}
                      </button>
                    </div>
                  )}
                  {err && <p className="tiny" style={{ color: "#C4453C", marginTop: 8 }}>{err}</p>}
                  <div className="grid3" style={{ marginTop: 18, gap: 14 }}>
                    {[["Full credit", q.rubric.full, "g"], ["Partial credit", q.rubric.partial, "a"], ["Misconceptions to probe", q.rubric.misconceptions, "r"]].map(([t, list, tone]) => (
                      <div key={t} style={{ background: "#FAFBFE", border: "1px solid #E3E7F0", borderRadius: 12, padding: 14 }}>
                        <span className={"chip " + tone}>{t}</span>
                        <ul style={{ margin: "10px 0 0", paddingLeft: 18 }} className="small">
                          {list.map((x, i) => <li key={i} style={{ marginTop: 4 }}>{x}</li>)}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
