import Link from "next/link";
import { notFound } from "next/navigation";
import { LeaseBuyResults } from "@/components/m8/lease-buy-result";
import { PaymentQuoteRecovery } from "@/components/m8/payment-quote-recovery";
import { FraudAlertReview } from "@/components/m8/fraud-alert-review";
import { FactorConfigurationPolicy } from "@/components/m8/factor-configuration-policy";
import { FundReconciliationView } from "@/components/m8/fund-reconciliation-view";
import { PaymentQuoteStates } from "@/components/m8/payment-quote-states";
import { PaymentReadback } from "@/components/m8/payment-readback";
import { KybCorrectionView } from "@/components/m8/kyb-correction-view";
import { GrowthEquityDefinitionHelp } from "@/components/m8/growth-equity-definition-help";
import { ModelAssistant } from "@/components/m8/model-assistant";
import { Shell } from "@/components/m8/shell";
import { MomentumExclusions } from "@/components/m8/momentum-exclusions";
import { StatePanel } from "@/components/m8/state-panel";
import { VcValuationResults } from "@/components/m8/vc-valuation-results";
import { acceptedDefinitions, findDefinition } from "@/lib/m8/catalogue";
import { leaseReferenceReceipts, legacyLeaseArtifact } from "@/lib/m8/lease-buy-reference-receipts";
import { parseLeaseComparison } from "@/lib/m8/lease-buy-receipt";
import { leaseBuyCases } from "@/lib/m8/lease-buy-cases";
import { VendorAlertReadback } from "@/components/m8/vendor-alert-readback";
import { purchaseReviewHref } from "@/lib/m8/purchase-review";
import { RESULTS_LINK, resultsHref, resultsLinkFor } from "@/lib/m8/model-results";
import { ModelRegisterRecord, RegisterRunReason } from "@/components/m8/model-register-record";
import { catalogueReturn } from "@/lib/m8/model-register-filter";
import { FUND_MODEL_SLUG } from "@/lib/m8/fund-reconciliation-view";
import { ReportFiguresView } from "@/components/m8/report-figures-view";
import { ModelEvidencePairs } from "@/components/site/model-evidence";
import { FirstScreen } from "@/components/site/model-page/first-screen";
import { ModelParts } from "@/components/site/model-page/model-parts";
import { loadModelPage } from "@/lib/site/model-page-view";

/** The words for a model whose results page holds nothing to open. They are no label for a link. */
const NO_RESULTS = RESULTS_LINK.specification.opens;

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Partial<Record<"settlement" | "quote" | "comparison" | "q" | "family" | "evidence" | "fund", string | string[]>>> };

export async function generateMetadata({ params }: Props) {
  const model = findDefinition((await params).slug);
  return { title: model ? `${model.name} — GeFi` : "Model specification unavailable — GeFi" };
}

export default async function DefinitionPage({ params, searchParams }: Props) {
  const model = findDefinition((await params).slug);
  if (!model) notFound();
  const definition = acceptedDefinitions.find(item => item.id === model.id);
  const vc = model.id === "model-vc-method-valuation";
  const leaseBuy = model.experimentId === "GF-M47";
  const receiptCases = leaseBuy ? await leaseReferenceReceipts() : [];
  const cases = [leaseBuyCases[0], ...leaseBuyCases.slice(1), ...receiptCases, legacyLeaseArtifact()] as const;
  const selected = parseLeaseComparison((await searchParams).comparison, cases.map(item => item.id));
  const page = await loadModelPage(model.slug, "workspace");
  const record = page.register;
  const results = resultsLinkFor(model.slug).opens;
  const back = catalogueReturn(await searchParams);
  return <Shell active="registry" crumbs={["Models", model.name]} axes={vc ? [
    { icon: "db", label: "Data", value: "Public synthetic" },
    { icon: "cpu", label: "Compute", value: "Recorded" },
    { icon: "shield", label: "Verification", value: "Reference checks" },
    { icon: "flag", label: "Environment", value: "Research" },
  ] : undefined}>
    <FirstScreen page={page}
      heading={<div className="ph"><div><h1>{model.name}</h1><p>{model.experimentId} · {model.category}</p></div></div>}
      links={results !== NO_RESULTS && <Link href={resultsHref(model.slug)}>Model results: {results}</Link>} />
    {vc && <VcValuationResults />}
    <ModelParts page={page} charts={<ModelEvidencePairs evidence={page.evidence} />} assistant={<ModelAssistant modelId={model.id} slug={model.slug} name={model.name} runnable={page.run.api.versions} />} technical={<>
      <section className="card col" aria-labelledby="definition-heading">
        <h2 id="definition-heading">Repository definition</h2>
        <dl className="kvs">
          <dt>Source identity</dt><dd><code>{model.id}</code></dd>
          <dt>Source category</dt><dd>{model.category}</dd>
          <dt>Programme area</dt><dd>{model.wing}</dd>
          {results === NO_RESULTS && <><dt>Results page</dt><dd>It has no run to show. <Link href={resultsHref(model.slug)}>Open the results page</Link></dd></>}
        </dl>
        <a className="btn wrap" href={`https://github.com/GenerativeFinance/gefi/blob/cc735f82daeb22eb16e7181bf07be351a0ebb198/_models/${model.slug}.md`}>Read the research specification on GitHub</a>
      </section>
      {/* The VC page has no "Executable version unavailable" panel, so the record itself gives the reason there. */}
      <ModelRegisterRecord record={record} showReason={vc} />
    </>} unfolded={<>
      {definition && <section className="card col" aria-labelledby="accepted-definition">
        <h2 id="accepted-definition">{vc ? "Original registry requirements" : "Registry requirements"}</h2>
        <p className="mu">This is the original catalogue entry. What was recorded later stands in the parts above.</p>
        <p>{definition.purpose}</p>
        <dl className="kvs">
          <dt>Definition availability</dt><dd>{definition.availability}</dd>
          <dt>Permitted use</dt><dd>{definition.permittedUse.join(", ")}</dd>
          <dt>Catalogue definition, initial status</dt><dd>{definition.initialExperimentStatus.replaceAll("_", " ")}</dd>
        </dl>
        <h3>Requirements recorded when the model was first catalogued</h3>
        <ul>{definition.evaluationRequirements.map(requirement => <li key={requirement}>{requirement}</li>)}</ul>
        <Link className="btn" href={`/models/${model.slug}/compare`}>Compare local version records</Link>
      </section>}
      {!vc && <StatePanel title="Executable version unavailable" tone="warning"
        action={leaseBuy || record.routedApiVersions.length ? { href: "/workspace/models", label: "Check authorized model versions" } : undefined}>
        The capability service must supply an exact version, engine, input and output units, and accepted evidence for {model.experimentId}. This definition is available for research discovery.
        <RegisterRunReason record={record} />
      </StatePanel>}
      <section className="card col" aria-labelledby="distribution-heading">
        <h2 id="distribution-heading">Distribution</h2>
        <dl className="kvs"><dt>Deployment</dt><dd>Unavailable</dd><dt>Marketplace listing</dt><dd>Unavailable</dd></dl>
        <Link className="btn" style={{ minHeight: 44 }} href={back.href}>Back to the catalogue</Link>
        {back.kept.length > 0 && <p className="sm">Keeps your {back.kept.join(", ")}.</p>}
      </section>
    </>}>
      {model.experimentId === "GF-M28" && <Link className="btn" href={purchaseReviewHref}>Review recorded purchase price allocation</Link>}
      {model.experimentId === "GF-M10" && <Link className="btn" href="/models/fraud-graph/alert-history">Inspect retained alert decision histories</Link>}
      {model.slug === FUND_MODEL_SLUG && <FundReconciliationView params={await searchParams} />}
      {model.slug === "board-lp-report-generator" && <ReportFiguresView params={await searchParams} />}
      {model.slug === "kyb-graph" && <KybCorrectionView />}
      {model.experimentId === "GF-M09" && <VendorAlertReadback />}
      {model.experimentId === "GF-M12" && <Link className="btn" href="/models/claim-fraud-vision/screening">Inspect retained claim screening states</Link>}
      {model.slug === "renewable-project-modeler" && <section className="card col" aria-labelledby="renewable-recorded-results">
        <h2 id="renewable-recorded-results">Recorded renewable results</h2>
        <p>Inspect accepted synthetic generation, negative-price cash and construction financing cases. Recorded evidence is available; an authorized project run is not supplied by this view.</p>
        <Link className="btn" href="/models/renewable-project-modeler/results">Inspect recorded renewable results</Link>
      </section>}
      {model.slug === "multifactor-ranking-engine" && <FactorConfigurationPolicy />}
      {model.slug === "growth-equity-model" && <GrowthEquityDefinitionHelp />}
      {model.slug === "re-acquisition-underwriter" && <Link className="btn" href="/models/re-acquisition-underwriter/refinance">Inspect retained refinance context</Link>}
      {model.experimentId === "GF-M14" && <PaymentReadback hasObservation={(await searchParams).settlement !== "absent"} />}
      {model.slug === "fraud-graph" && <FraudAlertReview />}
      {model.experimentId === "GF-M14" && <PaymentQuoteStates quote={(await searchParams).quote} />}
      {model.experimentId === "GF-M14" && <PaymentQuoteRecovery />}
      {model.slug === "momentum-factor-screener" && <MomentumExclusions />}
      {leaseBuy && <LeaseBuyResults key={selected ?? "invalid"} cases={cases} initialSelection={selected} />}
      {model.experimentId === "GF-M45" && <Link className="btn" href={`/models/${model.slug}/compare`}>Compare recorded development assumptions</Link>}
      {model.experimentId === "GF-M30" && <Link className="btn" href="/evaluation/owner-reference?ipoScenario=mixed-conversion-endpoints">Review recorded IPO scenarios</Link>}
    </ModelParts>
  </Shell>;
}
