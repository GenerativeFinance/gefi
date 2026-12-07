import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { ExampleChecksBadge } from "@/components/site/example-checks";
import {
  AVAILABILITY_LABEL, INVENTORY, JOBS, countBy, filterInventory,
  type Availability, type InventoryEntry,
} from "@/lib/site/inventory";

export const metadata: Metadata = publicPageMetadata("/explore/models", {
  title: "Models — find one by the question it answers",
  description: "Every GeFi model with its real availability: what runs today, what has a sample result and what is a research specification.",
});

// Design source: canvas "GeFi public website — results & privacy" · Models
// Filters are plain GET links and a GET search form, so the page works without script.

type Params = { q?: string | string[]; job?: string | string[]; availability?: string | string[] };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const AVAIL_ORDER: Availability[] = ["run", "sample", "spec", "down"];
const ST_CLASS: Record<Availability, string> = { run: "run", sample: "sample", spec: "spec", down: "down" };
const ST_ICON: Record<Availability, string> = { run: "check", sample: "chart", spec: "doc", down: "warn" };

function href(next: { q: string; job: string; availability: string }) {
  const p = new URLSearchParams();
  if (next.q) p.set("q", next.q);
  if (next.job) p.set("job", next.job);
  if (next.availability) p.set("availability", next.availability);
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
  const { results, facetCounts, facetTotal } = filterInventory({ q, job, availability });
  const all = countBy(INVENTORY);
  const jobLabel = JOBS.find((j) => j.id === job)?.label;
  const filtered = Boolean(q || job || availability);
  const describe = [jobLabel && `“${jobLabel}”`, q && `search “${q}”`, availability && AVAILABILITY_LABEL[availability as Availability]]
    .filter(Boolean).join(", ");

  return (
    <>
      <section className="sec" style={{ paddingTop: 48, paddingBottom: 24 }}>
        <div className="wrap">
          <p className="eyebrow">Models</p>
          <h1 className="h2" style={{ marginTop: 8 }}>Find a model by the question it answers</h1>
          <p className="lead" style={{ marginTop: 10, maxWidth: 760 }}>
            {INVENTORY.length} entries. <b>{all.run}</b> {all.run === 1 ? "model runs" : "models run"} today, <b>{all.sample}</b> {all.sample === 1 ? "has" : "have"} a sample result, and <b>{all.spec}</b> are
            research specifications you can read. All counts come from the same inventory.
          </p>
        </div>
      </section>

      <section aria-labelledby="filters">
        <div className="wrap">
          <h2 id="filters" className="skip">Filters</h2>
          <div className="card" style={{ padding: 20 }}>
            <form role="search" className="row" style={{ gap: 12 }} action="/explore/models" method="get">
              <div className="fld" style={{ flex: "1 1 320px" }}>
                <label htmlFor="q">Search models</label>
                <input id="q" name="q" type="search" defaultValue={q} placeholder="e.g. runway, DCF, working capital" maxLength={100} />
              </div>
              {job && <input type="hidden" name="job" value={job} />}
              {availability && <input type="hidden" name="availability" value={availability} />}
              <button className="btn p" type="submit" style={{ alignSelf: "flex-end" }}>Search</button>
            </form>
            <nav aria-label="Financial job" style={{ marginTop: 18 }}>
              <p className="sm b" style={{ marginBottom: 8 }}>Financial job</p>
              <div className="chips">
                <Link className="chip" href={href({ q, job: "", availability })} aria-current={job === "" ? "true" : undefined}>
                  {job === "" && <SiteIcon name="check" size={14} />}All jobs
                </Link>
                {JOBS.map((j) => (
                  <Link key={j.id} className="chip" href={href({ q, job: j.id, availability })} aria-current={job === j.id ? "true" : undefined}>
                    {job === j.id && <SiteIcon name="check" size={14} />}{j.label}
                  </Link>
                ))}
              </div>
            </nav>
            <nav aria-label="Availability" style={{ marginTop: 16 }}>
              <p className="sm b" style={{ marginBottom: 8 }}>Availability</p>
              <div className="seg">
                <Link href={href({ q, job, availability: "" })} aria-current={availability === "" ? "true" : undefined}>
                  All <span className="mono">{facetTotal}</span>
                </Link>
                {AVAIL_ORDER.map((a) => (
                  <Link key={a} href={href({ q, job, availability: a })} aria-current={availability === a ? "true" : undefined}>
                    {AVAILABILITY_LABEL[a]} <span className="mono">{facetCounts[a]}</span>
                  </Link>
                ))}
              </div>
            </nav>
            <div className="row" style={{ justifyContent: "space-between", marginTop: 20 }}>
              <p role="status" aria-live="polite" className="b">
                {results.length} of {INVENTORY.length} models {filtered ? `match ${describe}` : "shown"}
              </p>
              {filtered && <Link href="/explore/models" className="sm">Clear filters</Link>}
            </div>
          </div>
        </div>
      </section>

      <section className="sec" style={{ paddingTop: 20 }} aria-label="Results">
        <div className="wrap stack" style={{ gap: 16 }}>
          {results.length === 0 && (
            <div className="card" style={{ padding: 28 }}>
              <p className="b">No models match {describe}.</p>
              <p className="sm mu" style={{ marginTop: 6 }}>Try fewer words, another job, or <Link href="/explore/models">clear the filters</Link>.</p>
            </div>
          )}
          {results.map((e) => (e.slug === "cash-flow-runway" ? <RunwayCard key={e.slug} /> : <EntryCard key={e.slug} e={e} />))}
          <div className="card" style={{ background: "#FAFBFF", borderStyle: "dashed", display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <p className="b">Don’t see your question?</p>
              <p className="sm mu">Tell us what you need to answer. We read every request; we don’t promise a model.</p>
            </div>
            <Link className="btn" href="/contact?topic=model">Suggest a model</Link>
          </div>
        </div>
      </section>
    </>
  );
}

function RunwayCard() {
  return (
    <article className="card" style={{ padding: 28, borderColor: "#7180AC" }}>
      <div className="split" style={{ gap: 28 }}>
        <div className="a">
          <div className="row" style={{ gap: 8 }}>
            <span className="st run"><SiteIcon name="check" size={14} />Available to run</span>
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
          </dl>
        </div>
        <div className="b" style={{ flexBasis: 300 }}>
          <div className="card dark" style={{ padding: 16, background: "#0B0E1A" }}>
            <p className="xs" style={{ color: "#A3AAC2" }}>Sample result · USD</p>
            <p className="mono" style={{ fontSize: 22, fontWeight: 600, marginTop: 2 }}>19 months</p>
            <p className="xs" style={{ color: "#A3AAC2" }}>runway if growth falls to 2% a month (fictional sample)</p>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <Link className="btn p sm" href="/explore/models/cash-flow-runway#try">Try it</Link>
            <Link className="btn sm" href="/explore/models/cash-flow-runway">See worked result</Link>
          </div>
        </div>
      </div>
    </article>
  );
}

function EntryCard({ e }: { e: InventoryEntry }) {
  return (
    <article className="card">
      <div className="split" style={{ gap: 28 }}>
        <div className="a">
          <div className="row" style={{ gap: 8 }}>
            <span className={`st ${ST_CLASS[e.availability]}`}><SiteIcon name={ST_ICON[e.availability]} size={14} />{AVAILABILITY_LABEL[e.availability]}</span>
            <span className="st out">{e.output}</span>
            <span className="st out">{e.availability === "sample" ? "Sample evaluation" : "Not evaluated"}</span>
          </div>
          <h3 className="h3" style={{ marginTop: 12 }}>
            <Link href={detailHref(e)} style={{ color: "#0B0E1A", textDecoration: "none" }}>{e.name}</Link>
          </h3>
          {e.question && <p style={{ marginTop: 6 }}><b>Answers:</b> {e.question}</p>}
          <p className="sm mu" style={{ marginTop: 8 }}>{e.family}</p>
        </div>
        <div className="b" style={{ flexBasis: 300 }}>
          <Link className="btn sm" href={detailHref(e)}>{e.availability === "sample" ? "See the sample" : "Read specification"}</Link>
        </div>
      </div>
    </article>
  );
}
