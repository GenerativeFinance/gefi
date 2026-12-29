import { addressProblems } from "@/lib/m8/address-values";
import { FieldsFollowPage } from "@/components/fields-follow-page";
import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { SiteIcon } from "@/components/site/icon";
import { ExampleChecksBadge } from "@/components/site/example-checks";
import {
  AVAILABILITY_LABEL, JOBS, catalogueExampleRows, catalogueResultKind, catalogueSummary,
  type Availability, type InventoryEntry,
} from "@/lib/site/inventory";
import { EvidenceChipLink } from "@/components/site/model-evidence";
import { describePublicCatalogue, filterPublicCatalogue, isEvidenceFilter } from "@/lib/m8/model-register-filter";
import { modelEvidenceFor } from "@/lib/site/model-evidence";
import { RESULT_KINDS, RESULT_KIND_ORDER } from "@/lib/m8/result-kind";
import { pct, runFor, runwayText } from "@/lib/site/runway-example";

export const metadata: Metadata = publicPageMetadata("/explore/models", {
  title: "Models — find one by the question it answers",
  description: "Every GeFi model with its real availability: what runs today, what has a sample result and what is a research specification.",
});

// Design source: canvas "GeFi public website — results & privacy" · Models
// Filters are plain GET links and a GET search form, so the page works without script.

type Params = { q?: string | string[]; job?: string | string[]; availability?: string | string[]; evidence?: string | string[] };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const AVAIL_ORDER: Availability[] = ["run", "sample", "spec", "down"];
const ST_CLASS: Record<Availability, string> = { run: "run", sample: "sample", spec: "spec", down: "down" };
const ST_ICON: Record<Availability, string> = { run: "check", sample: "chart", spec: "doc", down: "warn" };

function href(next: { q: string; job: string; availability: string; evidence: string }) {
  const p = new URLSearchParams();
  if (next.q) p.set("q", next.q);
  if (next.job) p.set("job", next.job);
  if (next.availability) p.set("availability", next.availability);
  if (next.evidence) p.set("evidence", next.evidence);
  const s = p.toString();
  return s ? `/explore/models?${s}` : "/explore/models";
}

function detailHref(e: InventoryEntry) {
  return `/explore/models/${e.slug}`;
}

export default async function ModelsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100);
  const job = JOBS.some((j) => j.id === one(sp.job)) ? one(sp.job) : "";
  const availability = AVAIL_ORDER.includes(one(sp.availability) as Availability) ? one(sp.availability) : "";
  const evidence = isEvidenceFilter(one(sp.evidence)) ? one(sp.evidence) : "";
  const query = { q, job, availability, evidence };
  const ignored = addressProblems([
    { what: "financial job", asked: sp.job, known: JOBS.map((j) => j.id), shown: "all jobs" },
    { what: "availability", asked: sp.availability, known: AVAIL_ORDER, shown: "every availability" },
    { what: "evidence filter", asked: sp.evidence, known: isEvidenceFilter, shown: "all evidence" },
  ]);
  const { results, facetCounts, facetTotal, evidenceCounts, evidenceTotal } = filterPublicCatalogue(query);
  const all = catalogueSummary();
  const view = describePublicCatalogue(query, results.length);
  const filtered = view.state !== "all";
  const empty = view.state === "empty";
  const exampleRows = catalogueExampleRows(results);
  const count = (n: number, word: string) => (n === 1 ? word : String(n));

  return (
    <>
      <section className="sec" style={{ paddingTop: 48, paddingBottom: 24 }}>
        <div className="wrap">
          <p className="eyebrow">Models</p>
          <h1 className="h2" style={{ marginTop: 8 }}>Find a model by the question it answers</h1>
          <p className="lead" style={{ marginTop: 10, maxWidth: 760 }}>
            {all.total} model records, each with its real availability. {all.run === 0 ? "None runs" : `${count(all.run, "One")} ${all.run === 1 ? "runs" : "run"}`} in your browser now{all.down > 0 ? ` (${all.down} temporarily unavailable)` : ""},{" "}
            {count(all.sample, "one")} {all.sample === 1 ? "has" : "have"} a sample result you can read, and {all.spec} are research specifications that describe intended behaviour.
          </p>
          {all.run > 0 && <Link className="btn" href="/explore/models/cash-flow-runway#try" style={{ marginTop: 16 }}>Run now: Cash-flow &amp; runway</Link>}
        </div>
      </section>

      <section aria-labelledby="exists" style={{ paddingBottom: 24 }}>
        <div className="wrap">
          <h2 id="exists" className="h3">What exists</h2>
          <div className="g3" style={{ marginTop: 12 }}>
            {AVAIL_ORDER.filter((a) => a !== "down" || all.down > 0).map((a) => (
              <div key={a} className="card kpi">
                <p className="l">{AVAILABILITY_LABEL[a]}</p>
                <p className="v">{all[a]}</p>
              </div>
            ))}
          </div>
          <p className="sm" style={{ marginTop: 12 }}>
            <span className="mono">{AVAIL_ORDER.filter((a) => a !== "down" || all.down > 0).map((a) => all[a]).join(" + ")} = {all.total}</span> model records.
            Each card says which result kind it would carry; a research specification has none.
          </p>
        </div>
      </section>

      <section aria-labelledby="filters">
        <div className="wrap">
          <h2 id="filters" className="skip">Filters</h2>
          <div className="card" style={{ padding: 20 }}>
            <form role="search" className="row" style={{ gap: 12 }} action="/explore/models" method="get">
              <div className="fld" style={{ flex: "1 1 320px", minWidth: 0 }}>
                <label htmlFor="q">Search models</label>
                <input id="q" name="q" type="search" defaultValue={q} autoFocus={empty} placeholder="e.g. runway, DCF, working capital" maxLength={100} />
              </div>
              {job && <input type="hidden" name="job" value={job} />}
              {availability && <input type="hidden" name="availability" value={availability} />}
              {evidence && <input type="hidden" name="evidence" value={evidence} />}
              <button className="btn p" type="submit" style={{ alignSelf: "flex-end" }}>Search</button>
              <FieldsFollowPage values={{ q }} />
              {filtered && <Link href="/explore/models" className="sm" style={{ alignSelf: "flex-end", padding: "10px 0" }}>Clear filters</Link>}
            </form>
            {ignored.length > 0 && <div className="prov wa" role="note" aria-label="About this address" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
              <SiteIcon name="warn" /><span>{ignored.join(" ")}</span>
            </div>}
            <nav aria-label="Financial job" style={{ marginTop: 18 }}>
              <p className="sm b" style={{ marginBottom: 8 }}>Financial job</p>
              <div className="chips">
                <Link className="chip" href={href({ ...query, job: "" })} aria-current={job === "" ? "true" : undefined}>
                  {job === "" && <SiteIcon name="check" size={14} />}All jobs
                </Link>
                {JOBS.map((j) => (
                  <Link key={j.id} className="chip" href={href({ ...query, job: j.id })} aria-current={job === j.id ? "true" : undefined}>
                    {job === j.id && <SiteIcon name="check" size={14} />}{j.label}
                  </Link>
                ))}
              </div>
            </nav>
            <nav aria-label="Availability" style={{ marginTop: 16 }}>
              <p className="sm b" style={{ marginBottom: 8 }}>Availability</p>
              <div className="seg">
                <Link href={href({ ...query, availability: "" })} aria-current={availability === "" ? "true" : undefined}>
                  All <span className="mono">{facetTotal}</span>
                </Link>
                {AVAIL_ORDER.map((a) => (
                  <Link key={a} href={href({ ...query, availability: a })} aria-current={availability === a ? "true" : undefined}>
                    {AVAILABILITY_LABEL[a]} <span className="mono">{facetCounts[a]}</span>
                  </Link>
                ))}
              </div>
            </nav>
            <nav aria-label="Recorded evidence" style={{ marginTop: 16 }}>
              <p className="sm b" style={{ marginBottom: 8 }}>Recorded evidence</p>
              <div className="seg">
                <Link href={href({ ...query, evidence: "" })} style={{ minHeight: 44 }} aria-current={evidence === "" ? "true" : undefined}>
                  All <span className="mono">{evidenceTotal}</span>
                </Link>
                {evidenceCounts.map((option) => (
                  <Link key={option.state} href={href({ ...query, evidence: option.state })} style={{ minHeight: 44 }} aria-current={evidence === option.state ? "true" : undefined}>
                    {option.label} <span className="mono">{option.count}</span>
                  </Link>
                ))}
              </div>
              <p className="sm mu" style={{ marginTop: 8, maxWidth: 760 }}>
                Taken from the model evidence register. The cash-flow calculator is a separate calculator with its own checks, so it is not counted under any evidence label.
              </p>
            </nav>
            <div style={{ marginTop: 20 }}>
              <p role="status" aria-live="polite" className="b">{view.countLine}</p>
              {view.state === "filtered" && (
                <p className="sm mu" style={{ marginTop: 4 }}>
                  Showing {results.length} of {all.total}. {view.appliedLine} {view.remainingLine}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="sec" style={{ paddingTop: 20 }} aria-label="Results">
        <div className="wrap stack" style={{ gap: 16 }}>
          {empty && (
            <div className="card" style={{ padding: 28 }}>
              <h2 className="b" style={{ fontSize: 17 }}>No models match {view.describe}.</h2>
              <p className="sm" style={{ marginTop: 6, maxWidth: 760 }}>
                Nothing in the catalogue answers that yet. This is an empty search, not an error and not an outage.
                Try fewer words, another job, or clear the filters. You can also tell us the question you need answered;
                that opens a separate contact page and nothing is sent from here.
              </p>
              <div className="row" style={{ marginTop: 14 }}>
                <Link className="btn p sm" href="/explore/models/cash-flow-runway#try">Open the calculator</Link>
              </div>
            </div>
          )}
          {results.map((e) => (e.slug === "cash-flow-runway" ? <RunwayCard key={e.slug} e={e} /> : <EntryCard key={e.slug} e={e} />))}
          {exampleRows.length > 0 && (
            <div className="tw" role="region" aria-label="Model records, example rows" tabIndex={0}>
              <table className="tbl" style={{ minWidth: 640 }}>
                <caption className="skip">Model records, example rows</caption>
                <thead><tr><th scope="col">Model</th><th scope="col">Availability</th><th scope="col">What you can open</th><th scope="col">Result kind</th><th scope="col"><span className="skip">Action</span></th></tr></thead>
                <tbody>
                  {exampleRows.map(({ entry, openable, resultKind }) => (
                    <tr key={entry.slug}>
                      <th scope="row">{entry.name}</th>
                      <td>{AVAILABILITY_LABEL[entry.availability]}</td>
                      <td>{openable}</td>
                      <td>{resultKind}</td>
                      <td><Link className="btn sm" href={detailHref(entry)} aria-label={`Open ${entry.name}`}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="card" style={{ background: "#FAFBFF", borderStyle: "dashed", display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p className="b">Don’t see your question?</p>
              <p className="sm mu">Tell us what you need to answer. We read every request; we don’t promise a model.</p>
            </div>
            <Link className="btn" href="/contact?topic=model">Suggest a model</Link>
          </div>
          <details className="card">
            <summary className="b">What the result kinds mean</summary>
            <dl id="result-kinds" className="sm" style={{ display: "grid", gridTemplateColumns: "minmax(0, auto) minmax(0, 1fr)", gap: "6px 14px", marginTop: 12 }}>
              {RESULT_KIND_ORDER.map((k) => (
                <Fragment key={k}>
                  <dt className="b">{RESULT_KINDS[k].label}</dt>
                  <dd style={{ margin: 0 }}>{RESULT_KINDS[k].rows[0][1]}.{RESULT_KINDS[k].available ? "" : ` ${RESULT_KINDS[k].rows.find(([term]) => term === "Today")?.[1] ?? "These pages do not show one yet"}.`}</dd>
                </Fragment>
              ))}
            </dl>
          </details>
        </div>
      </section>
    </>
  );
}

function RunwayCard({ e }: { e: InventoryEntry }) {
  const down = e.availability === "down";
  const downside = runFor("downside");
  return (
    <article className="card" style={{ padding: 28, borderColor: "#7180AC" }}>
      <div className="split" style={{ gap: 28 }}>
        <div className="a">
          <div className="row" style={{ gap: 8 }}>
            <span className={`st ${ST_CLASS[e.availability]}`}><SiteIcon name={ST_ICON[e.availability]} size={14} />{AVAILABILITY_LABEL[e.availability]}</span>
            <span className="st out">Calculated result</span>
            <ExampleChecksBadge />
          </div>
          <h3 className="h3" style={{ marginTop: 12 }}>
            <Link href="/explore/models/cash-flow-runway" style={{ color: "#0B0E1A", textDecoration: "none" }}>Cash-flow &amp; runway</Link>
          </h3>
          <p style={{ marginTop: 6 }}><b>Answers:</b> How many months will our cash last, and which assumption moves that most?</p>
          <dl className="sm" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 14px", marginTop: 12 }}>
            <dt className="mu">You get</dt><dd style={{ margin: 0 }}>Monthly cash, burn and runway for 24 months, with scenarios side by side</dd>
            <dt className="mu">You need</dt><dd style={{ margin: 0 }}>Six numbers: opening cash, revenue, growth, gross margin, opex, opex growth</dd>
            <dt className="mu">Result kind</dt><dd style={{ margin: 0 }}>{catalogueResultKind(e)}</dd>
          </dl>
          {down && (
            <div className="prov wa" style={{ marginTop: 14 }}>
              <SiteIcon name="warn" size={16} />
              <span>
                <b>The calculator is temporarily unavailable.</b> You cannot run a calculation right now. The worked example and the
                method are still readable. This model normally runs in your browser; it is not a research specification, which has never had a result.
              </span>
            </div>
          )}
        </div>
        <div className="b" style={{ flexBasis: 300 }}>
          <div className="card dark" style={{ padding: 16, background: "#0B0E1A" }}>
            <p className="xs" style={{ color: "#A3AAC2" }}>Sample result · USD</p>
            <p className="mono" style={{ fontSize: 22, fontWeight: 600, marginTop: 2 }}>{runwayText(downside.runway).replace(/ mo$/, " months")}</p>
            <p className="xs" style={{ color: "#A3AAC2" }}>runway if growth falls to {pct(downside.growth)} a month (fictional sample)</p>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            {down
              ? <Link className="btn p sm" href="#result-kinds">See result kinds</Link>
              : <Link className="btn p sm" href="/explore/models/cash-flow-runway#try">Try it</Link>}
            <Link className="btn sm" href="/explore/models/cash-flow-runway">See worked result</Link>
          </div>
        </div>
      </div>
    </article>
  );
}

function EntryCard({ e }: { e: InventoryEntry }) {
  const evidence = modelEvidenceFor(e.sourceSlug);
  // A row with nothing admitted reads "Research specification" on both chips, so say what the register holds.
  const nothingAdmitted = evidence.headline.tone === "absent";
  return (
    <article className="card">
      <div className="split" style={{ gap: 28 }}>
        <div className="a">
          <div className="row" style={{ gap: 8 }}>
            <span className={`st ${ST_CLASS[e.availability]}`}><SiteIcon name={ST_ICON[e.availability]} size={14} />{AVAILABILITY_LABEL[e.availability]}</span>
            <span className="st out">{e.output}</span>
            {e.availability === "sample" && <span className="st out">Sample evaluation</span>}
            <EvidenceChipLink chip={evidence.headline} axis="Evidence" />
          </div>
          <h3 className="h3" style={{ marginTop: 12 }}>
            <Link href={detailHref(e)} style={{ color: "#0B0E1A", textDecoration: "none" }}>{e.name}</Link>
          </h3>
          {e.question && <p style={{ marginTop: 6 }}><b>Answers:</b> {e.question}</p>}
          <p className="sm mu" style={{ marginTop: 8 }}>{e.family}</p>
          <p className="sm" style={{ marginTop: 4 }}><span className="mu">Result kind:</span> {catalogueResultKind(e) ?? "None · research specification"}</p>
          {nothingAdmitted && (
            <p className="sm" style={{ marginTop: 4 }}>
              No admitted evidence in the register.{evidence.items.length > 0 ? " Its registered studies are listed on the model page." : ""}
            </p>
          )}
          {evidence.pairs.length > 0 && (
            <p className="sm" style={{ marginTop: 4 }}>
              The experiment and {evidence.pairs.length === 1 ? "a registered study" : `${evidence.pairs.length} registered studies`} disagree.{" "}
              <Link href={`${detailHref(e)}#evidence`} style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }} aria-label={`See both outcomes for ${e.name}`}>See both outcomes</Link>
            </p>
          )}
        </div>
        <div className="b" style={{ flexBasis: 300 }}>
          <Link className="btn sm" href={detailHref(e)}>{e.availability === "sample" ? "See the sample" : "Read specification"}</Link>
        </div>
      </div>
    </article>
  );
}
