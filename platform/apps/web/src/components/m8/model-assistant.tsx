// The assistant's place on a model page (#1574, #57): what it would have to work from for this model, and that it is off.
// There is no question box while nothing can answer. Nothing here is generated text.
import Link from "next/link";
import { APPROVED_MODELS, assistantContext, DATA_CLASSES, OPERATIONS, WITHHELD, type AssistantVersion, type Line } from "@/lib/m8/model-assistant";

const summary = { padding: "12px 0", overflowWrap: "anywhere" as const };
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase();

function Lines({ title, rows, none }: { title: string; rows: readonly Line[]; none?: string }) {
  if (!rows.length && !none) return null;
  return <div className="col" style={{ gap: 4 }}><h4 className="sm b">{title}</h4>
    {rows.length ? <ul className="sm" style={{ paddingLeft: 20, margin: 0 }}>{rows.map(([label, text], index) => <li key={index} className="any">{label && <span className="b">{words(label)}: </span>}{text}</li>)}</ul> : <p className="sm">{none}</p>}</div>;
}

function Version({ row, open }: { row: AssistantVersion; open: boolean }) {
  return <details open={open}><summary style={summary}><span className="b">{row.version}</span></summary>
    <div className="col" style={{ gap: 12, minWidth: 0 }}>
      <Lines title="Meant for" rows={row.permittedUse} none="Not recorded." />
      <Lines title="Not for" rows={row.prohibitedUses} />
      <Lines title="Limits" rows={row.limitations} none="Not recorded. Do not read this as no limits." />
      <Lines title="Assumptions" rows={row.assumptions} />
      <div className="col" style={{ gap: 4 }}><h4 className="sm b">Data you must supply</h4><p className="xs mu">Field names as the declaration gives them.</p>
        {row.inputs?.length ? <ul className="sm" style={{ paddingLeft: 20, margin: 0 }}>{row.inputs.map(({ name, required }) => <li key={name} className="any"><code>{name}</code>{!required && " (optional)"}</li>)}</ul> : <p className="sm">This version accepts more than one form of input. Read its declaration.</p>}</div>
      <Lines title="Dataset it needs" rows={row.dataRequirement} />
      <Lines title="Units" rows={row.units} />
      <Lines title="Period covered" rows={row.horizon} />
      <Lines title="Missing values" rows={row.missingValues} />
      <p className="xs mu any">From <a href={`https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/declarations/${row.file}`}>{row.file}</a>, SHA-256 <code>{row.sha256}</code></p>
    </div></details>;
}

export function ModelAssistant({ modelId, slug, name }: { modelId: string; slug: string; name: string }) {
  const { versions, evidence } = assistantContext(modelId, slug);
  return <section className="card col" style={{ gap: 14, minWidth: 0 }} aria-labelledby="assistant-heading" data-state="model-assistant.off">
    <h2 id="assistant-heading">Ask about this model</h2>
    <p className="call inf"><span><span className="b">The AI assistant is off.</span> No AI model is approved ({APPROVED_MODELS} approvals recorded), so no question can be sent. Calculations and reports do not depend on it.</span></p>
    <p className="sm">This is what GeFi has recorded about {name}. You can read it without an assistant.</p>
    <h3 className="b">Results it could cite</h3>
    {evidence.items.length ? <ul className="sm" style={{ paddingLeft: 20, margin: 0, display: "grid", gap: 6 }}>{evidence.items.map((item) => <li key={`${item.kind}-${item.id}`} className="any"><span className="b">{item.chip.label}</span> · {item.kindLabel}: <a href={item.record.href}>{item.id}</a></li>)}</ul>
      : <p className="sm">None. No result is recorded for this model, so it would have to say that it cannot answer.</p>}
    {evidence.pairs.map((pair) => <p key={pair.studyId} className="sm">{pair.sentence}</p>)}
    <h3 className="b">Datasets it may read</h3>
    <p className="sm">None are approved for it. The owner&rsquo;s limit is {DATA_CLASSES.join(" and ")} data, never customer data. <a href="https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826">Read the decision</a>, which counsel has not reviewed.</p>
    <h3 className="b">Scope, inputs and limits of each version</h3>
    {versions.length ? versions.map((row) => <Version key={row.version} row={row} open={versions.length === 1} />) : <p className="sm">No version of this model is declared, so its inputs and limits are not recorded.</p>}
    <details><summary style={summary}>What it would do if a model were approved</summary>
      <div className="col sm" style={{ gap: 10 }}>
        <div><p className="b">It could</p><ul style={{ paddingLeft: 20 }}>{Object.values(OPERATIONS).map((text) => <li key={text}>{text}</li>)}</ul></div>
        <div><p className="b">It could never</p><ul style={{ paddingLeft: 20 }}>{Object.values(WITHHELD).map((text) => <li key={text}>{text}</li>)}</ul></div>
        <p>Every figure must match a stored result exactly and link to it. If a result is missing or two results disagree, it gives no answer and says why. Every answer is a draft for a person to review.</p>
      </div></details>
    <Link className="btn wrap" style={{ alignSelf: "flex-start", minHeight: 44 }} href="/workspace/access">Open your projects</Link>
  </section>;
}
