// The assistant's place on a model page (#1574, #57): what it would have to work from for this model, and that it is off.
// There is no question box while nothing can answer. Nothing here is generated text.
import Link from "next/link";
import { workspaceVersionHref } from "@/lib/m8/workspace-project-link";
import { partAnchor, partTitle, withoutReferences } from "@/lib/site/model-page-parts";
import { APPROVED_MODELS, assistantContext, DATA_CLASSES, OPERATIONS, WITHHELD, type AssistantVersion, type Line } from "@/lib/m8/model-assistant";

const summary = { padding: "12px 0", overflowWrap: "anywhere" as const };
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase();

/** A declaration may hold the same line twice. It is never rewritten, so the line is shown once here. */
function Lines({ title, rows: recorded, none }: { title: string; rows: readonly Line[]; none?: string }) {
  const rows = recorded.filter(([label, text], index) => recorded.findIndex((other) => other[0] === label && other[1] === text) === index);
  if (!rows.length && !none) return null;
  return <div className="col" style={{ gap: 4 }}><h5 className="sm b">{title}</h5>
    {rows.length ? <ul className="sm" style={{ paddingLeft: 20, margin: 0 }}>{rows.map(([label, text], index) => <li key={index} className="any">{label && <span className="b">{words(label)}: </span>}{withoutReferences(text)}</li>)}</ul> : <p className="sm">{none}</p>}</div>;
}

/** The version. Where another file declares the same one, the name of the file in words tells them apart. */
const versionName = ({ version, file }: AssistantVersion, all: readonly AssistantVersion[]) =>
  all.filter((other) => other.version === version).length === 1 ? version : `${version}, ${file.replace(/-\d.*$/, "").replaceAll("-", " ")}`;

function Version({ row, name: title }: { row: AssistantVersion; name: string }) {
  return <details><summary style={summary}><span className="b">{title}</span></summary>
    <div className="col" style={{ gap: 12, minWidth: 0 }}>
      <Lines title="Meant for" rows={row.permittedUse} none="Not recorded." />
      <Lines title="Not for" rows={row.prohibitedUses} />
      <Lines title="Limits" rows={row.limitations} none="Not recorded. Do not read this as no limits." />
      <Lines title="Assumptions" rows={row.assumptions} />
      <div className="col" style={{ gap: 4 }}><h5 className="sm b">Data you must supply</h5><p className="xs mu">Field names as the declaration gives them.</p>
        {row.inputs?.length ? <ul className="sm" style={{ paddingLeft: 20, margin: 0 }}>{row.inputs.map(({ name, required }) => <li key={name} className="any"><code>{name}</code> ({required ? "required" : "optional"})</li>)}</ul> : <p className="sm">This version accepts more than one form of input. Read its declaration.</p>}</div>
      <Lines title="Dataset it needs" rows={row.dataRequirement.filter(([, text]) => text !== "none")} none={row.dataRequirement.length ? "None. You supply every value." : undefined} />
      <Lines title="Units" rows={row.units} />
      <Lines title="Period covered" rows={row.horizon} />
      <Lines title="Missing values" rows={row.missingValues} />
      <p className="xs mu any">From <a href={`https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/declarations/${row.file}`}>the declaration of this version on GitHub</a>, SHA-256 <code>{row.sha256}</code></p>
    </div></details>;
}

/** `runnable` are the versions that the API can run. Each link keeps its version while the reader signs in and chooses a project. */
export function ModelAssistant({ modelId, slug, name, runnable }: { modelId: string; slug: string; name: string; runnable: readonly Readonly<{ id: string; version: string }>[] }) {
  const { versions, evidence } = assistantContext(modelId, slug);
  const counted = [...new Set(evidence.items.map(({ chip }) => chip.label))].map((label) => [label, evidence.items.filter(({ chip }) => chip.label === label).length] as const);
  return <section className="col" style={{ gap: 14, minWidth: 0 }} aria-labelledby="assistant-heading" data-state="model-assistant.off">
    <h3 id="assistant-heading" tabIndex={-1}>Ask about this model</h3>
    <p className="call inf"><span><span className="b">The AI assistant is off.</span> No AI model is approved ({APPROVED_MODELS} approvals recorded), so no question can be sent. Calculations and reports do not depend on it.</span></p>
    <p className="sm">This is what an assistant could use to talk about {name}. You can read all of it without one.</p>
    <h4 className="b">Results it could cite</h4>
    {evidence.items.length ? <>
      <p className="sm">Only results of the evidence register, with their outcome: {counted.map(([label, count]) => `${count} ${label.toLowerCase()}`).join(", ")}. What each one says stands under <a href={`#${partAnchor("tests")}`}>{partTitle("tests")}</a>.</p>
      <details><summary style={summary}>Show {evidence.items.length === 1 ? "the one result" : `the ${evidence.items.length} results`} it could cite</summary>
        <ul className="sm" style={{ paddingLeft: 20, margin: 0, display: "grid", gap: 6 }}>{evidence.items.map((item) => <li key={`${item.kind}-${item.id}`} className="any"><span className="b">{item.chip.label}</span> · {item.kindLabel}: <a href={item.record.href}>{item.id}</a></li>)}</ul>
        {evidence.pairs.map((pair) => <p key={pair.studyId} className="sm">{pair.sentence}</p>)}
      </details>
    </> : <p className="sm">None. No result is recorded for this model, so it would have to say that it cannot answer.</p>}
    <h4 className="b">Datasets it may read</h4>
    <p className="sm">None are approved for it. The owner&rsquo;s limit is {DATA_CLASSES.join(" and ")} data, never customer data. <a href="https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826">Read the decision</a>, which counsel has not reviewed.</p>
    <h4 className="b">Scope, inputs and limits of each version</h4>
    {versions.length ? versions.map((row) => <Version key={row.file} row={row} name={versionName(row, versions)} />) : <p className="sm">No version of this model is declared, so its inputs and limits are not recorded.</p>}
    <details><summary style={summary}>What it would do if a model were approved</summary>
      <div className="col sm" style={{ gap: 10 }}>
        <div><p className="b">It could</p><ul style={{ paddingLeft: 20 }}>{Object.values(OPERATIONS).map((text) => <li key={text}>{text}</li>)}</ul></div>
        <div><p className="b">It could never</p><ul style={{ paddingLeft: 20 }}>{Object.values(WITHHELD).map((text) => <li key={text}>{text}</li>)}</ul></div>
        <p>Every figure must match a stored result exactly and link to it. If a result is missing or two results disagree, it gives no answer and says why. Every answer is a draft for a person to review.</p>
      </div></details>
    {runnable.length ? <>
      <p className="sm">To check a stored result yourself, open the version, sign in and choose your project. The address holds the version only.</p>
      {runnable.map(({ id, version }) => <Link key={id} className="btn wrap" style={{ alignSelf: "flex-start", minHeight: 44 }} href={workspaceVersionHref(id)}>Open {version} in your projects</Link>)}
    </> : <Link className="btn wrap" style={{ alignSelf: "flex-start", minHeight: 44 }} href="/workspace/access">Open your projects</Link>}
  </section>;
}
