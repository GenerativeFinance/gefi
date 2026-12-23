"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BASELINE, runwayMonths } from "@/lib/m8/fixtures";
import { demoResearchAvailability, MODELS, type ModelRecord } from "@/lib/m8/model-workspace";
import { draftSignature, selectionPlacement } from "@/lib/m8/module-workflows";
import {
  FACETS,
  NO_FACETS,
  activeFilterCount,
  facetCounts,
  filterMarket,
  type FacetFilters,
  type FacetKey,
  marketListing,
  marketQuery,
  marketSearch,
} from "@/lib/m8/marketplace";
import { useWorkspace } from "./workspace-provider";
import { StatePanel } from "./state-panel";
import { DemoLicence } from "./demo-licence";
import { startLicence } from "@/lib/m8/demo-licence";
import { marketplaceComparisonHref } from "@/lib/m8/marketplace-comparison";
import { LISTING, newListingUseRestriction, type Publication } from "@/lib/m8/listing-publication";
import { g07Href, type BoardState } from "@/lib/m8/g07-board";
import { BoardStateBanner } from "./g07-board";

/** Query parameters other pages use on /marketplace; the filter mirror keeps them. */
const KEPT_PARAMS = ["state", "detail", "view"] as const;

/**
 * Marketplace discovery for a finance team choosing a model for one question (#106).
 * Each result states its question, its result sample (or why none exists) and the verb it
 * actually supports. Search, class, the orthogonal facets (task, domain, family, runtime,
 * licence state) and the selection live in the URL, so returning from a
 * detail destination restores the original filters. Licence, price and entitlement are
 * separate facts; none is a grant, a charge or a checkout.
 */
export function MarketplaceDiscovery({ publication, catalogueState = "", detailDemo = null }: {
  publication: Publication;
  /** G07-S01 demo state that needs a catalogue service ("unavailable", "offline"). */
  catalogueState?: string;
  /** G07-S02 demo state that needs an entitlement or licence service. */
  detailDemo?: BoardState | null;
}) {
  const { moduleDrafts, keepModuleDraft, marketplaceLicences: licences, keepMarketplaceLicence } = useWorkspace();
  const [search, setSearch] = useState("");
  const [modelClass, setClass] = useState("");
  const [facets, setFacets] = useState<FacetFilters>(NO_FACETS);
  const [modelId, setModelId] = useState("MDL-0007");
  const [receipt, setReceipt] = useState("");
  const [restored, setRestored] = useState(false);
  const [focusDetail, setFocusDetail] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);

  // Restore filters and selection from the URL once, then mirror every change into it.
  useEffect(() => {
    const state = marketQuery(window.location.search);
    setSearch(state.q);
    setClass(state.class);
    setFacets(Object.fromEntries(FACETS.map(({ key }) => [key, state[key]])) as FacetFilters);
    if (state.model) setModelId(state.model);
    setFocusDetail(window.location.hash === "#marketplace-selection");
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    const params = new URLSearchParams(marketSearch({ q: search, class: modelClass, ...facets, model: modelId }));
    const current = new URLSearchParams(window.location.search);
    for (const key of KEPT_PARAMS) { const value = current.get(key); if (value) params.set(key, value); }
    const text = params.toString();
    const next = text ? `?${text}` : "";
    if (next !== window.location.search) {
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${next}${window.location.hash}`);
    }
  }, [restored, search, modelClass, facets, modelId]);

  const model = MODELS.find((record) => record.id === modelId) ?? MODELS[0];
  // The workspace provider keeps the demo record across selection, research navigation and Back.
  const licence = licences[model.id] ?? startLicence(model.id);
  const listing = marketListing(model.id);
  const newUseRestriction = newListingUseRestriction(publication, model.id, model.version);
  const filters = { q: search, class: modelClass, ...facets };
  const catalogueDown = catalogueState === "unavailable";
  const results = catalogueDown ? [] : filterMarket(filters);
  const factsDown = detailDemo?.key === "unavailable" || detailDemo?.key === "offline";
  const active = activeFilterCount(filters);
  const placement = selectionPlacement(results, model.id);
  // After an explicit return, focus the restored heading once it has rendered as a result.
  useEffect(() => {
    if (restored && focusDetail && placement === "result") {
      detailHeading.current?.focus();
      setFocusDetail(false);
    }
  }, [restored, focusDetail, placement]);
  const sampleMonths = runwayMonths(BASELINE);
  const licenceDrafts = moduleDrafts.filter((draft) => draft.kind === "license");

  function clearSearch(resetFilters: boolean) {
    setSearch("");
    if (resetFilters) clearFilters(false);
    searchInput.current?.focus();
  }
  function clearFilters(focus = true) {
    setClass("");
    setFacets(NO_FACETS);
    if (focus) searchInput.current?.focus();
  }
  function setFacet(key: FacetKey, value: string) {
    setFacets((current) => ({ ...current, [key]: value }));
  }
  function returnToSelection() {
    setSearch("");
    clearFilters(false);
    setFocusDetail(true);
  }
  function keepLicenceDraft(record: ModelRecord) {
    const restriction = newListingUseRestriction(publication, record.id, record.version);
    if (restriction) { setReceipt(restriction); return; }
    const candidate = {
      kind: "license" as const,
      scope: `${record.id}@${record.version}`,
      payload: {
        intendedUse: "Internal research (draft)",
        rights: "Unreviewed; no grant",
        price: "Unavailable; no approved price",
      },
    };
    const exists = moduleDrafts.find((draft) => draftSignature(draft) === draftSignature(candidate));
    if (moduleDrafts.length >= 100 && !exists) {
      setReceipt("This session has reached its 100 module-draft limit. Export required source runs before resetting.");
      return;
    }
    keepModuleDraft(candidate);
    setReceipt(
      exists
        ? `${exists.id} already retains this exact unsubmitted draft; no duplicate was added.`
        : `Licence-use draft for ${record.name} v${record.version} kept in browser memory. No entitlement, charge, order or message was created.`,
    );
  }

  return (
    <section className="col" aria-label="Connected module demo">
      <div className="call sim">
        <p>
          <b>Local interaction demo</b> · Six typed demo descriptors and unsubmitted browser-memory drafts.
          There is no connected entitlement, payment or checkout service. Full refresh resets drafts;
          the filters stay in the page address.
        </p>
      </div>
      {receipt && <p role="status" className="call inf">{receipt}</p>}
      <div className="card col">
        <h2 className="b">Find a model by the question it answers</h2>
        <label className="col sm">
          Search demo catalogue
          <input className="btn" ref={searchInput} type="search" value={search}
            onChange={(event) => setSearch(event.target.value)} />
        </label>
        {search && results.length > 0 && (
          <button className="btn" type="button" onClick={() => clearSearch(false)}>Clear catalogue search</button>
        )}
        <fieldset className="col market-filters">
          <legend className="b sm">Filter by</legend>
          <p className="xs mu">
            Each filter is independent. Every descriptor has one value per filter, so the numbers
            in a list add up to the descriptors the other filters leave.
          </p>
          <div className="market-filter-grid">
            <label className="col sm">
              Model class
              <select className="btn" value={modelClass} onChange={(event) => setClass(event.target.value)}>
                <option value="">All classes</option>
                {facetCounts(filters, "class").map(({ value, count }) => (
                  <option key={value} value={value}>{value.replaceAll("_", " ")} ({count})</option>
                ))}
              </select>
            </label>
            {FACETS.map(({ key, label }) => (
              <label key={key} className="col sm">
                {label}
                <select className="btn" value={facets[key]} onChange={(event) => setFacet(key, event.target.value)}>
                  <option value="">All</option>
                  {facetCounts(filters, key).map(({ value, count }) => (
                    <option key={value} value={value}>{value} ({count})</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {active > 0 && (
            <button className="btn" type="button" onClick={() => clearFilters()}>
              Clear all filters ({active})
            </button>
          )}
        </fieldset>
        <p role="status" className="sm" data-testid="catalogue-count">
          {catalogueDown ? "Unavailable · the catalogue could not be loaded; nothing is counted" : <>{results.length} of {MODELS.length} demo descriptors
          {active > 0 && ` · ${active} ${active === 1 ? "filter" : "filters"} applied`}; no subscription or performance claims.</>}
        </p>
        {catalogueDown ? null : !results.length ? (
          <>
            <StatePanel title="No matching descriptors">
              Clear the search or loosen a filter. No data was fetched from a marketplace.
            </StatePanel>
            <button className="btn" type="button" onClick={() => clearSearch(true)}>
              {active > 0 ? (search ? "Clear catalogue search and filters" : "Clear filters") : "Clear catalogue search"}
            </button>
          </>
        ) : (
          <ul className="col market-results">
            {results.map((record) => {
              const entry = marketListing(record.id);
              return (
                <li key={record.id}>
                  <button className="btn market-card" type="button" aria-pressed={record.id === model.id}
                    onClick={() => { setModelId(record.id); setReceipt(""); }}>
                    <span className="b">{record.name} · {record.id} v{record.version}</span>
                    <span className="sm">{entry.question}</span>
                    <span className="xs">{entry.task} · {entry.domain} · {entry.family}</span>
                    <span className="xs mu">
                      {record.capability === "local_fixture"
                        ? `Result sample: ${sampleMonths === null ? "cash stays positive over the horizon" : `${sampleMonths} months of runway`} (demo baseline RUN-2291)`
                        : "No result sample: runtime not connected"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {placement === "outside" ? (
        <section className="card col" aria-label="Selected descriptor outside these results">
          <h2 className="b">Selected outside these results: {model.name} v{model.version}</h2>
          <p className="sm mu">
            The current search or filters exclude this descriptor, so no action is offered for it
            here. Return to it explicitly before preparing a license-use draft or inspecting its capability.
          </p>
          <button className="btn" type="button" onClick={returnToSelection}>
            Return to {model.name} v{model.version}
          </button>
        </section>
      ) : (
        <section className="card col" aria-label="Selected descriptor">
          <h2 id="marketplace-selection" className="b" ref={detailHeading} tabIndex={-1}>{model.name} v{model.version}</h2>
          {detailDemo && <BoardStateBanner id="detail-state" state={detailDemo} demo here={`/marketplace?model=${model.id}`} live={[]} level={3} />}
          <p className="sm">{listing.question}</p>
          <dl className="kvs sm">
            <dt>Expected output</dt><dd>{listing.output}</dd>
            <dt>Evidence available</dt><dd>{listing.evidence}</dd>
            <dt>Evaluation record</dt>
            <dd>{listing.evaluation
              // A document navigation, not client routing: the record sits in a collapsed reference section,
              // and only a real fragment navigation opens it.
              ? <><a href={listing.evaluation.href}>{listing.evaluation.label}</a> · static reference example on Evaluation</>
              : "No evaluation record exists for this listing."}</dd>
            <dt>Limitations</dt><dd>{listing.limitations}</dd>
            <dt>Research availability</dt>
            <dd>
              <strong>{demoResearchAvailability(model.capability)}</strong>.{" "}
              {model.reason}.{" "}
              Review state is a fixture: {model.review.replaceAll("_", " ")}.
            </dd>
          </dl>
          {model.id === LISTING.model && (
            <Link className="btn" href={marketplaceComparisonHref({ ...filters, model: model.id })}>
              Compare versions
            </Link>
          )}
          {factsDown ? (
            <section className="col" aria-label={`Licence facts for ${model.name} v${model.version}`} data-testid="licence-facts-unavailable">
              <h3 className="b sm">Licence facts</h3>
              <div className="g3">
                <div className="card col"><h4 className="sec">1 · Entitlement</h4><p className="sm b">Unavailable</p><p className="xs mu">The entitlement record could not be read. This is not “No” and not “Expired”.</p></div>
                <div className="card col"><h4 className="sec">2 · Execution</h4><p className="sm b">Unavailable</p><p className="xs mu">Nothing is unlocked or locked until the record can be read.</p></div>
                <div className="card col"><h4 className="sec">3 · Capital</h4><p className="sm b">USD 0 allocated</p><p className="xs mu">A licence never moves or reserves money.</p></div>
              </div>
            </section>
          ) : (
            <DemoLicence
              name={`${model.name} v${model.version}`}
              licence={licence}
              newUseRestriction={newUseRestriction}
              onChange={keepMarketplaceLicence}
            />
          )}
          <nav aria-label={`More about ${model.name} v${model.version}`} className="row" style={{ flexWrap: "wrap" }}>
            <Link className="btn" href={`/marketplace/entitlements/request?model=${model.id}&version=${model.version}`}>Request an entitlement</Link>
            {model.owner === "Kenji Mori"
              ? <Link className="btn" href="/marketplace/developers/kenji-mori">Open profile · {model.owner}</Link>
              : <Link className="btn" href={g07Href("developers")}>Find the developer · {model.owner}</Link>}
            <Link className="btn" href={g07Href("entitlements")}>Your entitlements</Link>
            <Link className="btn" href={g07Href("licensing")}>Why there is no price</Link>
          </nav>
          <p className="xs mu">
            Proposed use for a draft: internal research only. Rights and commercial terms are unreviewed; a draft grants no
            entitlement, capital allocation or execution rights.
          </p>
          <div className="row">
            {model.capability === "local_fixture" ? (
              <Link className="btn" href={`/models/builder?model=${model.id}`}>Try sample in Model Builder</Link>
            ) : (
              <Link className="btn" href={`/models?source=demo&q=${encodeURIComponent(model.id)}`}>Read registry record</Link>
            )}
            <button className="btn" type="button" disabled={!!newUseRestriction} aria-describedby={newUseRestriction ? "market-withdrawal" : undefined} onClick={() => keepLicenceDraft(model)}>Keep license-use draft</button>
          </div>
          {newUseRestriction && <p id="market-withdrawal" role="status" className="sm">{newUseRestriction}</p>}
          {licenceDrafts.length > 0 && (
            <p className="xs mu">
              Licence-use drafts in this session: {licenceDrafts.map((draft) => draft.scope).join(", ")}
            </p>
          )}
        </section>
      )}
    </section>
  );
}
