import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { findEntry, type Availability } from "@/lib/site/inventory";
import { USE_CASES, USE_CASE_GROUPS, type UseCase } from "@/lib/site/use-cases";

export const metadata: Metadata = publicPageMetadata("/use-cases", {
  title: "Financial use cases — start with the decision",
  description: "Explore financial questions, required inputs, intended outputs and actual model availability.",
});

/** Status is derived from linked canonical inventory entries, never from marketing copy. */
function status(item: UseCase): Availability {
  const statuses = item.modelSlugs.map((slug) => findEntry(slug)?.availability);
  if (statuses.includes("run")) return "run";
  if (statuses.includes("sample")) return "sample";
  return "spec";
}

function CaseCard({ item }: { item: UseCase }) {
  const state = status(item);
  return (
    <Link className="card link stack" href={"/use-cases/" + item.slug} style={{ gap: 12 }}>
      <div className="row">
        <span className={"st " + state}>
          <SiteIcon name={state === "run" ? "check" : state === "sample" ? "chart" : "doc"} size={14} />
          {state === "run" ? "Working example linked" : state === "sample" ? "Sample evaluation linked" : "Research models only"}
        </span>
      </div>
      <h3 className="h3">{item.title}</h3>
      <p className="b">{item.question}</p>
      <p className="sm mu">{item.summary}</p>
      <p className="xs mu">For {item.audience.toLowerCase()}</p>
      <p className="sm b" style={{ marginTop: "auto" }}>View inputs, review workflow and model status <SiteIcon name="arrow" size={14} /></p>
    </Link>
  );
}

export default function UseCasesPage() {
  const runnable = USE_CASES.filter((c) => status(c) === "run").length;
  const sample = USE_CASES.filter((c) => status(c) === "sample").length;
  return (
    <>
      <section className="sec" style={{ paddingTop: 48, paddingBottom: 36 }}>
        <div className="wrap">
          <p className="eyebrow">Use cases</p>
          <h1 className="h1" style={{ fontSize: "clamp(36px, 6vw, 56px)", marginTop: 12 }}>Start with the financial decision.</h1>
          <p className="lead" style={{ maxWidth: 780, marginTop: 12 }}>
            {USE_CASES.length} decision-led use cases with specific models, required inputs, intended outputs and honest availability.
          </p>
          <p className="sm mu" style={{ marginTop: 14 }}>
            {runnable} with a working example · {sample} with a sample evaluation · {USE_CASES.length - runnable - sample} with research models only. Research specifications cannot run on your data.
          </p>
          <nav className="chips" aria-label="Use case categories" style={{ marginTop: 22 }}>
            {USE_CASE_GROUPS.filter((g) => USE_CASES.some((c) => c.category === g.label)).map((g) => (
              <a className="chip" href={"#" + g.id} key={g.id}>{g.label}</a>
            ))}
          </nav>
        </div>
      </section>
      {USE_CASE_GROUPS.map((group) => {
        const items = USE_CASES.filter((c) => c.category === group.label);
        if (items.length === 0) return null;
        return (
          <section key={group.id} className="sec alt" id={group.id} aria-labelledby={group.id + "-title"}>
            <div className="wrap">
              <p className="eyebrow">{items.length} use cases</p>
              <h2 className="h2" id={group.id + "-title"} style={{ marginTop: 8 }}>{group.label}</h2>
              <p className="mu" style={{ marginTop: 8, maxWidth: 680 }}>{group.description}</p>
              <div className="g3" style={{ marginTop: 28 }}>
                {items.map((item) => <CaseCard key={item.slug} item={item} />)}
              </div>
            </div>
          </section>
        );
      })}
      <section className="sec">
        <div className="wrap split">
          <div className="a">
            <h2 className="h3">Not seeing your decision?</h2>
            <p className="mu" style={{ marginTop: 8 }}>Explore all GeFi model specifications or tell us what result your team needs. A model listing is not an availability guarantee.</p>
          </div>
          <div className="b row">
            <Link className="btn p" href="/explore/models">Browse model catalogue</Link>
            <Link className="btn" href="/contact?topic=model">Suggest a use case</Link>
          </div>
        </div>
      </section>
    </>
  );
}
