// Recorded dated-input cases on /workspace/datasets (#1538). Server-rendered; the case is chosen by a query parameter
// through a plain GET form. This file only lays out what src/lib/m8/dated-input-cases.ts has checked.
import { FieldsFollowPage } from "@/components/fields-follow-page";
import { chooseDatedInputCase, datedDay, readDatedInputCases, type DatedInputCase, type DatedInputCases } from "@/lib/m8/dated-input-cases";

export const DATED_CASE_PARAM = "datedCase";
const cell = "border border-slate-700 px-2 py-1 align-top";
const summary = "min-h-11 w-fit cursor-pointer py-3 font-semibold";
const field = "min-h-11 rounded border border-slate-500 bg-slate-900 px-3 py-2 text-slate-100";
type Moment = DatedInputCase["rows"][number]["eventAt"];

function When({ value, zone }: { value: Moment; zone?: string }) {
  if (!value.at) return <>{value.text} <span>(as written; not a full moment)</span></>;
  return <>
    <span className="block">{value.at.utc}</span>
    {value.at.written && <span className="block text-slate-300">Source clock: {value.at.written}{zone ? `, ${zone}` : ""}</span>}
  </>;
}

function Request({ item }: { item: DatedInputCase }) {
  const { request } = item;
  return <dl className="space-y-1">
    <div><dt className="font-semibold">Cutoff</dt><dd><When value={request.cutoff} /></dd></div>
    <div><dt className="font-semibold">What the rows are for</dt><dd>{request.purpose}</dd></div>
    <div><dt className="font-semibold">Periods asked for</dt><dd>{request.periods.map(datedDay).join(", ")}</dd></div>
    <div><dt className="font-semibold">Entities</dt><dd>{request.universe.length
      ? request.universe.map(member => `${member.entityId} (listed from ${datedDay(member.from)}${member.to ? ` to ${datedDay(member.to)}` : ""})`).join(", ")
      : "None"}</dd></div>
    <div><dt className="font-semibold">Market calendar, supplied with the request</dt>
      <dd><code>{request.calendarId}</code> · {request.closed.length ? `closed on ${request.closed.map(datedDay).join(", ")}` : "no closed days listed"}</dd></div>
    <div><dt className="font-semibold">Oldest value still counted as recent</dt><dd>{request.maxAgeDays} days before the cutoff</dd></div>
  </dl>;
}

function Deliveries({ item, name }: { item: DatedInputCase; name: string }) {
  return <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${name}: deliveries`}>
    <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
      <caption className="pb-1 text-left font-semibold">{item.kind === "view" ? "Each delivery and what the rule decided" : "The deliveries in the refused request"}</caption>
      <thead><tr>
        <th scope="col" className={cell}>Delivery</th><th scope="col" className={cell}>Entity, period and content</th>
        <th scope="col" className={cell}>Observed</th><th scope="col" className={cell}>Published by the source</th>
        <th scope="col" className={cell}>Received here</th>{item.kind === "view" && <th scope="col" className={cell}>Decision</th>}
      </tr></thead>
      <tbody>{item.rows.map(row => <tr key={row.deliveryId}>
        <th scope="row" className={cell}><code>{row.deliveryId}</code></th>
        <td className={cell}>{row.entityId}, {datedDay(row.period)}<span className="block">{row.content}</span>
          <span className="block">Revision <code>{row.revisionId}</code>{row.correctionOf ? <> · {row.content === "Withdrawal notice" ? "withdraws" : "corrects"} <code>{row.correctionOf}</code></> : null}</span></td>
        <td className={cell}><When value={row.eventAt} zone={row.timeZone} /></td>
        <td className={cell}><When value={row.publishedAt} zone={row.timeZone} /></td>
        <td className={cell}><When value={row.retrievedAt} /></td>
        {item.kind === "view" && <td className={cell}>{row.decision?.words}</td>}
      </tr>)}</tbody>
    </table>
  </div>;
}

function Case({ item, heading }: { item: DatedInputCase; heading: string }) {
  const id = `dated-case-${item.id}`;
  return <section aria-labelledby={id} data-testid={id} className="min-w-0 space-y-3">
    <h3 id={id} className="font-semibold">{heading}</h3>
    <Request item={item} />
    <Deliveries item={item} name={heading} />
    {item.kind === "refusal" ? <>
      <p><strong>Refused.</strong> {item.words}</p>
      <p>No row was selected.</p>
    </> : <>
      <div><h4 className="font-semibold">Used</h4>
        {item.selected.length ? <ul>{item.selected.map(row => <li key={row.rowSha256} className="break-words">
          {row.entityId}, {datedDay(row.period)}: {row.value}, revision <code>{row.revisionId}</code>
        </li>)}</ul> : <p>No row was used.</p>}</div>
      <div><h4 className="font-semibold">Left out</h4>
        {item.rows.some(row => !row.decision?.used) ? <ul>{item.rows.filter(row => !row.decision?.used).map(row => <li key={row.deliveryId}>
          Delivery <code>{row.deliveryId}</code> (revision <code>{row.revisionId}</code>). {row.decision?.words}
        </li>)}</ul> : <p>No delivery was left out.</p>}</div>
      <div><h4 className="font-semibold">Periods with no value in this view</h4>
        {item.missing.length ? <ul>{item.missing.map(row => <li key={`${row.entityId} ${row.period}`}>{row.entityId}, {datedDay(row.period)}: {row.words}</li>)}</ul>
          : <p>None.</p>}</div>
      <div><h4 className="font-semibold">Entities with no recent value</h4>
        {item.stale.length ? <ul>{item.stale.map(row => <li key={row.entityId}>
          {row.entityId}: {row.latestPeriod ? `latest value is for ${datedDay(row.latestPeriod)}` : "no value at all in this view"}
        </li>)}</ul> : <p>None.</p>}</div>
    </>}
    <details className="break-words text-sm">
      <summary className={summary}>Technical details of this case</summary>
      <p>Test vector <code className="break-all">{item.id}</code></p>
      {item.kind === "refusal" ? <p>Code <code>{item.code}</code> on field <code>{item.field}</code>. No view digest exists.</p> : <>
        {item.selected.map(row => <p key={row.rowSha256}>Row {row.entityId}, {datedDay(row.period)}, SHA-256 <code className="break-all">{row.rowSha256}</code></p>)}
        <p>View SHA-256 <code className="break-all" data-testid={`${id}-digest`}>{item.viewSha256}</code></p>
      </>}
      <p>Recorded request SHA-256 <code className="break-all">{item.requestSha256}</code></p>
      <p>Recorded outcome SHA-256 <code className="break-all">{item.outcomeSha256}</code></p>
    </details>
  </section>;
}

function Chosen({ data, chosen }: { data: DatedInputCases; chosen: DatedInputCase }) {
  const pair = [data.pair.original, data.pair.later];
  if (!pair.includes(chosen.id)) return <Case item={chosen} heading={chosen.label} />;
  const [original, later] = pair.map(id => data.cases.find(item => item.id === id));
  if (!original || !later) return <Case item={chosen} heading={chosen.label} />;
  return <>
    <p>The same two deliveries are read at two cutoffs. Each view is shown separately and keeps its own digest: the later view does not replace the earlier one, which still gives the same answer.</p>
    <Case item={original} heading={`Earlier cutoff. ${original.label}`} />
    <Case item={later} heading={`Later cutoff. ${later.label}`} />
  </>;
}

export function DatedInputCasesView({ caseId }: { caseId: string | undefined }) {
  const read = readDatedInputCases();
  return <section id="dated-input-cases" aria-labelledby="dated-input-cases-title" className="min-w-0 space-y-4 rounded border border-slate-700 p-4">
    <h2 id="dated-input-cases-title" className="text-xl font-semibold">Recorded test cases of the dated-input rule</h2>
    {read.status === "unavailable" ? <p role="status">{read.reason}</p> : <Available data={read.data} caseId={caseId} />}
  </section>;
}

function Available({ data, caseId }: { data: DatedInputCases; caseId: string | undefined }) {
  const chosen = chooseDatedInputCase(data, caseId);
  const [rule] = data.producers;
  const views = data.cases.filter(item => item.kind === "view").length;
  return <>
    <p><strong>Invented test rows, replayed from a recording.</strong> This is not a study, not your data, and not connected to the snapshot selector above.
      The rule that decides which dated rows could have been known at a cutoff was run on {views} of its {data.vectors.vectorCount} committed test cases
      and {data.cases.length - views} of its {data.vectors.refusalCount} refusal cases. The results were stored with this page and are checked against their digests each time it is shown.</p>
    <ul className="list-disc space-y-1 pl-5">
      <li>Nothing is stored by the rule, and no page, service route or run uses it yet. Choosing a snapshot above does not apply it.</li>
      <li>No source permissions are checked by the rule.</li>
      <li>The market calendar is supplied with each request; the rule does not look one up.</li>
      <li>Two implementations, one in Python and one in a TypeScript library, are each held to the same expected digests. No service route calls the rule, so agreement between a service and Python has not been shown, and no replay of a real study is included.</li>
    </ul>
    <details className="break-words text-sm">
      <summary className={summary}>Technical details</summary>
      <p>Rule file <code className="break-all">platform/{rule.path}</code>, revision <code>{rule.sourceRevision.slice(0, 9)}</code>, SHA-256 <code className="break-all">{rule.sha256}</code></p>
      <p>Test cases <code className="break-all">platform/{data.vectors.path}</code>, SHA-256 <code className="break-all">{data.vectors.sha256}</code></p>
    </details>
    <form method="get" action="/workspace/datasets#dated-input-cases" className="space-y-2">
      <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1" htmlFor="dated-case-choice">Test case
        <select id="dated-case-choice" name={DATED_CASE_PARAM} defaultValue={chosen.id} className={field + " w-full min-w-0"}>
          {data.cases.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <button className={field + " hover:border-cyan-300"}>Show this case</button>
      <FieldsFollowPage values={{ [DATED_CASE_PARAM]: chosen.id }} />
      <p className="text-sm">Showing a case reloads this page, which clears any project or snapshot chosen above.</p>
    </form>
    {/* A case is long, so it is shown once it is asked for: the address then names it. */}
    {caseId !== undefined && <Chosen data={data} chosen={chosen} />}
  </>;
}
