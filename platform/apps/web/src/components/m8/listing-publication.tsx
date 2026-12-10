"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Icon } from "@/components/m8/icon";
import {
  ACTION_LABEL,
  act,
  availableActions,
  CLAIMS,
  claimText,
  LISTING,
  PEOPLE,
  publicationChecks,
  startPublication,
  STATUS_LABEL,
  VERSIONS,
  versionOf,
  type Action,
  type Draft,
  type Publication,
  type Snapshot,
  type VersionId,
} from "@/lib/m8/listing-publication";

const STEPS: { label: string; reached: Publication["status"][] }[] = [
  { label: "Publisher prepares a version", reached: ["in_review", "changes_requested", "published", "withdrawn"] },
  { label: "Reviewer decides", reached: ["published", "withdrawn"] },
  { label: "Publication decision", reached: [] },
];

function ListingPreview({ snap, status }: { snap: Snapshot; status: Publication["status"] }) {
  const v = versionOf(snap.version);
  return (
    <div className="card" style={{ background: "#0B0E1A" }} data-testid="listing-preview" data-status={status}>
      <div className="row" style={{ gap: 8 }}>
        <span className="sec">{LISTING.id} · {LISTING.title}</span>
        <span className={`chip ${status === "published" ? "ok" : status === "withdrawn" ? "ol" : "wa"}`}>{STATUS_LABEL[status]}</span>
      </div>
      <dl className="kvs sm" style={{ marginTop: 8 }}>
        <dt>Version</dt><dd className="mono">{LISTING.model} v{snap.version}</dd>
        <dt>Evidence</dt><dd>{snap.evaluation ?? "None"} · review {v.review?.id ?? "none"}</dd>
        <dt>Claims</dt><dd><ul style={{ margin: 0, paddingLeft: 18 }}>{snap.claims.map((c) => <li key={c}>{c}</li>)}</ul></dd>
        <dt>Conditions</dt><dd>{snap.disclosure.length ? snap.disclosure.join(" ") : "None"}</dd>
        <dt>Runtime</dt><dd>{v.runtime.label}</dd>
        <dt>Price and term</dt><dd>Not shown: no price or term has been approved, and checkout is not implemented.</dd>
      </dl>
      {status === "withdrawn" && (
        <p className="sm" style={{ marginTop: 8 }}>Retained publication record in this tab. New demo licences for this version are unavailable. Existing demo licences keep read access to its evidence.</p>
      )}
    </div>
  );
}

/**
 * Version-bound publisher review and demo publication (#106). Every check is computed from the
 * selected version's fixture records; nothing is sent to a listing service.
 */
export function ListingPublication({ publication: pub, onChange: setPub }: {
  publication: Publication;
  onChange: Dispatch<SetStateAction<Publication>>;
}) {
  const [actor, setActor] = useState("priya");
  const [reason, setReason] = useState("");
  const [focusTick, setFocusTick] = useState(0);
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusTick) result.current?.focus();
  }, [focusTick]);

  const draft = pub.draft;
  const version = versionOf(draft.version);
  const checks = publicationChecks(draft);
  const failingCount = checks.filter((c) => !c.passed).length;
  const editable = pub.status === "draft" || pub.status === "changes_requested";
  const actions = availableActions(pub);
  const last = pub.log.at(-1);
  const current = STEPS.findIndex((s) => !s.reached.includes(pub.status));
  const decision = pub.status === "published" || pub.status === "withdrawn" ? STATUS_LABEL[pub.status] : undefined;
  const snapshot = pub.status === "in_review" ? pub.submitted : pub.status === "published" ? pub.published : undefined;
  const withdrawn = pub.published && pub.withdrawnVersions.includes(pub.published.version) ? pub.published : undefined;

  // Edits go through the same role check as every other action; a refused edit is reported.
  const edit = (next: Draft) => {
    setPub((p) => act(p, actor, { type: "edit", draft: next }));
    if (PEOPLE.find((p) => p.id === actor)?.role !== "publisher") setFocusTick((n) => n + 1);
  };
  const run = (type: Action["type"]) => {
    const action = (type === "request_changes" ? { type, reason } : { type }) as Action;
    setPub((p) => act(p, actor, action));
    if (type === "request_changes" && reason.trim()) setReason("");
    setFocusTick((n) => n + 1);
  };

  return (
    <section className="card col" aria-labelledby="lp-h" style={{ gap: 12 }} data-testid="listing-publication">
      <div className="ch">
        <h3 id="lp-h">Publish a listing · {LISTING.id} · {LISTING.model}</h3>
        <span className="chip sim">Simulated in this tab</span>
      </div>
      <div className="call sim">
        <Icon name="info" size={14} />
        <span className="sm">
          <b>Simulation.</b> Checks are computed from fixture records for the version you choose. “Act as” chooses which
          demo person the simulation speaks for and does not change your own access. Nothing is sent to a listing service;
          refreshing starts again. No price, term or checkout exists.
        </span>
      </div>

      <ol className="steps" aria-label="Publication journey" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {STEPS.map((s, i) => (
          <li key={s.label} className={`stp${i < current ? " done" : i === current ? " on" : ""}`} aria-current={i === current ? "step" : undefined}>
            <b>{i + 1}</b>{i === STEPS.length - 1 && decision ? decision : s.label}
          </li>
        ))}
      </ol>
      <p className="sm" data-testid="publication-status"><b>Status:</b> {STATUS_LABEL[pub.status]}{pub.reviewNote ? ` · reviewer: ${pub.reviewNote}` : ""}</p>

      <div className="col" style={{ gap: 4 }}>
        <label className="sm b" htmlFor="lp-actor">Act as (demo person)</label>
        <select id="lp-actor" className="btn" value={actor} aria-describedby="lp-actor-hint" onChange={(e) => setActor(e.target.value)} style={{ maxWidth: 320 }}>
          {PEOPLE.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <p className="xs mu" id="lp-actor-hint">{PEOPLE.find((p) => p.id === actor)?.detail}</p>
      </div>

      <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} disabled={!editable} data-testid="version-choice">
        <legend className="sec" style={{ marginBottom: 6 }}>Version to publish{editable ? "" : " · locked while " + STATUS_LABEL[pub.status].toLowerCase()}</legend>
        {VERSIONS.map((v) => {
          const fails = publicationChecks({ ...draft, version: v.version }).filter((c) => !c.passed && c.key !== "claims" && c.key !== "disclosure");
          return (
            <label key={v.version} className="row sm" style={{ gap: 8, alignItems: "flex-start", flexWrap: "nowrap" }}>
              <input type="radio" name="lp-version" value={v.version} checked={draft.version === v.version} onChange={() => edit({ ...draft, version: v.version as VersionId })} style={{ marginTop: 3, flexShrink: 0 }} />
              <span>
                <b className="mono">v{v.version}</b> · registered {v.registered}
                <span className="xs mu" style={{ display: "block" }} data-version-state={v.version}>
                  {fails.length ? `Blocked by its records: ${fails.map((c) => c.label.toLowerCase()).join("; ")}` : "Its review, evaluation, runtime and data permission all hold"}
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 6 }} disabled={!editable}>
        <legend className="sec" style={{ marginBottom: 6 }}>Listing text</legend>
        {CLAIMS.map((c) => (
          <label key={c.id} className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
            <input
              type="checkbox"
              checked={draft.claims.includes(c.id)}
              onChange={(e) => edit({ ...draft, claims: e.target.checked ? CLAIMS.filter((x) => x.id === c.id || draft.claims.includes(x.id)).map((x) => x.id) : draft.claims.filter((id) => id !== c.id) })}
              style={{ marginTop: 3, flexShrink: 0 }}
              data-claim={c.id}
            />
            <span>Claim: {claimText(c, version)}</span>
          </label>
        ))}
        {(version.review?.conditions.length ?? 0) > 0 && (
          <label className="row sm" style={{ gap: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
            <input type="checkbox" checked={draft.disclosed} onChange={(e) => edit({ ...draft, disclosed: e.target.checked })} style={{ marginTop: 3, flexShrink: 0 }} data-testid="disclose" />
            <span>Disclose the review condition: {version.review!.conditions.join(" ")}</span>
          </label>
        )}
      </fieldset>

      <div>
        <h4 className="sec" id="lp-checks">Publication checks for v{draft.version} · {failingCount ? `${failingCount} of ${checks.length} blocking` : `all ${checks.length} pass`}</h4>
        <ul aria-labelledby="lp-checks" data-testid="publication-checks" style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
          {checks.map((c) => (
            <li key={c.key} className="ev" data-check={c.key} data-passed={c.passed} style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
              <span style={{ flexShrink: 0, marginTop: 2 }}><Icon name={c.passed ? "check" : "x"} size={14} /></span>
              <span className="sm">
                <b>{c.passed ? "Pass" : "Blocking"} · {c.label}.</b> {c.detail}
                {c.fix && <span className="mu" style={{ display: "block" }}>Next: {c.fix}</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {actions.includes("request_changes") && (
        <div className="col" style={{ gap: 4 }}>
          <label className="sm b" htmlFor="lp-reason">Change request (reviewer)</label>
          <input id="lp-reason" className="btn" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        </div>
      )}
      <div className="acts" role="group" aria-label="Simulated actions">
        {actions.map((type) => (
          <button key={type} type="button" className={`btn${type === "submit" || type === "approve" ? " p" : ""}`} onClick={() => run(type)}>{ACTION_LABEL[type]}</button>
        ))}
        <button type="button" className="btn" onClick={() => { setPub(startPublication()); setActor("priya"); setReason(""); setFocusTick((n) => n + 1); }}>
          Restart the simulation
        </button>
      </div>

      <div
        ref={result}
        tabIndex={-1}
        role="status"
        className={`call ${last && !last.done ? "bad" : "inf"}`}
        data-testid="publication-result"
        data-outcome={last ? (last.done ? "done" : "refused") : "none"}
      >
        <span className="sm">
          {last
            ? `${last.done ? "Done" : "Refused"} · ${last.actor}: ${last.message}`
            : "Nothing has happened yet. As the publisher, choose a version and clear its blocking checks."}
        </span>
      </div>

      {snapshot && <ListingPreview snap={snapshot} status={pub.status} />}
      {withdrawn && <ListingPreview snap={withdrawn} status="withdrawn" />}

      {pub.log.length > 0 && (
        <details>
          <summary className="sm">Simulation log · {pub.log.length} {pub.log.length === 1 ? "step" : "steps"}</summary>
          <ol className="sm" data-testid="publication-log" style={{ paddingLeft: 18 }}>
            {pub.log.map((e) => (
              <li key={e.seq}>{e.actor} · {ACTION_LABEL[e.action]} · {e.done ? "done" : "refused"} · {e.message}</li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
