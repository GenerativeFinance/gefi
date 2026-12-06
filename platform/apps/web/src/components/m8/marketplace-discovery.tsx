"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BASELINE, runwayMonths } from "@/lib/m8/fixtures";
import { MODELS, filterModels, type ModelRecord } from "@/lib/m8/model-workspace";
import { draftSignature, selectionPlacement } from "@/lib/m8/module-workflows";
import {
  MARKET_CLASSES,
  marketListing,
  marketQuery,
  marketSearch,
} from "@/lib/m8/marketplace";
import { useWorkspace } from "./workspace-provider";
import { StatePanel } from "./state-panel";

/**
 * Marketplace discovery for a finance team choosing a model for one question (#106).
 * Each result states its question, its result sample (or why none exists) and the verb it
 * actually supports. Search, class and selection live in the URL, so returning from a
 * detail destination restores the original filters. Licence, price and entitlement are
 * separate facts; none is a grant, a charge or a checkout.
 */
export function MarketplaceDiscovery() {
  const { moduleDrafts, keepModuleDraft } = useWorkspace();
  const [search, setSearch] = useState("");
  const [modelClass, setClass] = useState("");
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
    if (state.model) setModelId(state.model);
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    const next = marketSearch({ q: search, class: modelClass, model: modelId });
    if (next !== window.location.search) {
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${next}`);
    }
  }, [restored, search, modelClass, modelId]);

  const model = MODELS.find((record) => record.id === modelId) ?? MODELS[0];
  const listing = marketListing(model.id);
  const results = filterModels({ q: search, class: modelClass });
  const placement = selectionPlacement(results, model.id);
  // After an explicit return, focus the restored heading once it has rendered as a result.
  useEffect(() => {
    if (focusDetail && placement === "result") {
      detailHeading.current?.focus();
      setFocusDetail(false);
    }
  }, [focusDetail, placement]);
  const sampleMonths = runwayMonths(BASELINE);
  const licenceDrafts = moduleDrafts.filter((draft) => draft.kind === "license");

  function clearSearch(resetClass: boolean) {
    setSearch("");
    if (resetClass) setClass("");
    searchInput.current?.focus();
  }
  function returnToSelection() {
    setSearch("");
    setClass("");
    setFocusDetail(true);
  }
  function keepLicenceDraft(record: ModelRecord) {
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
        <label className="col sm">
          Model class
          <select className="btn" value={modelClass} onChange={(event) => setClass(event.target.value)}>
            <option value="">All classes</option>
            {MARKET_CLASSES.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <p role="status" className="sm">
          {results.length} of {MODELS.length} demo descriptors; no subscription or performance claims.
        </p>
        {!results.length ? (
          <>
            <StatePanel title="No matching descriptors">
              Clear search or choose another class. No data was fetched from a marketplace.
            </StatePanel>
            <button className="btn" type="button" onClick={() => clearSearch(true)}>
              {modelClass ? "Clear catalogue search and class filter" : "Clear catalogue search"}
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
            The current search or class filter excludes this descriptor, so no action is offered for it
            here. Return to it explicitly before preparing a license-use draft or inspecting its capability.
          </p>
          <button className="btn" type="button" onClick={returnToSelection}>
            Return to {model.name} v{model.version}
          </button>
        </section>
      ) : (
        <section className="card col" aria-label="Selected descriptor">
          <h2 className="b" ref={detailHeading} tabIndex={-1}>{model.name} v{model.version}</h2>
          <p className="sm">{listing.question}</p>
          <dl className="kvs sm">
            <dt>Expected output</dt><dd>{listing.output}</dd>
            <dt>Evidence available</dt><dd>{listing.evidence}</dd>
            <dt>Usable version</dt>
            <dd>
              {model.capability === "local_fixture"
                ? `v${model.version} runs as a bounded local fixture calculator in this demo.`
                : `None. ${model.reason}.`}{" "}
              Review state is a fixture: {model.review.replaceAll("_", " ")}.
            </dd>
          </dl>
          <section className="col" aria-label={`Licence facts for ${model.name} v${model.version}`}>
            <h3 className="b sm">Licence facts</h3>
            <dl className="kvs sm">
              <dt>Price</dt>
              <dd><span className="chip">Unavailable</span> No approved price or term exists for this version. Nothing can be charged.</dd>
              <dt>Entitlement</dt>
              <dd>
                {listing.entitlement.state === "expired" ? (
                  <><span className="chip wa">Expired</span> Demo record {listing.entitlement.id} ended {listing.entitlement.ended}. A draft does not renew it.</>
                ) : (
                  <><span className="chip">None</span> This demo session holds no entitlement for this version.</>
                )}
              </dd>
              <dt>Proposed use</dt>
              <dd>Internal research only. Rights and commercial terms are unreviewed; no entitlement, capital allocation or execution rights are granted.</dd>
            </dl>
          </section>
          <div className="row">
            {model.capability === "local_fixture" ? (
              <Link className="btn" href={`/models/builder?model=${model.id}`}>Try sample in Model Builder</Link>
            ) : (
              <Link className="btn" href={`/models?source=demo&q=${encodeURIComponent(model.id)}`}>Read registry record</Link>
            )}
            <button className="btn" type="button" onClick={() => keepLicenceDraft(model)}>Keep license-use draft</button>
          </div>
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
