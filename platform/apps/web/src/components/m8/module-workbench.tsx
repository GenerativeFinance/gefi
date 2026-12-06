"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PF_01, portfolioValue, usd } from "@/lib/m8/fixtures";
import { MODELS, filterModels } from "@/lib/m8/model-workspace";
import {
  draftSignature,
  fundingErrors,
  filterGuides,
  GUIDES,
  invitationErrors,
  selectionPlacement,
  rebalanceProposal,
  type LocalDraftKind,
} from "@/lib/m8/module-workflows";
import { useWorkspace } from "./workspace-provider";
import { StatePanel } from "./state-panel";
import { DraftField } from "./draft-field";
import { OriginHelp, RunwayChoice } from "./learning-context";
import type { LearningOrigin } from "@/lib/m8/learning-context";
type View =
  | "marketplace"
  | "portfolio"
  | "collaboration"
  | "funding"
  | "learn"
  | "deployments"
  | "admin";
const draftKinds: Record<View, readonly LocalDraftKind[]> = {
  marketplace: ["license"], portfolio: ["rebalance"], collaboration: ["invitation", "task"],
  funding: ["funding"], learn: ["learning"], deployments: [], admin: [],
};
export function ModuleWorkbench({
  view,
  guide = "runway",
  origin,
}: {
  view: View;
  guide?: string;
  /** Learning only: the run, comparison and page the reader opened help from (#111). */
  origin?: LearningOrigin;
}) {
  const { runs, moduleDrafts, keepModuleDraft } = useWorkspace();
  const visibleDrafts = moduleDrafts.filter(draft => draftKinds[view].includes(draft.kind));
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [modelClass, setClass] = useState("");
  const [modelId, setModelId] = useState("MDL-0007");
  const [fee, setFee] = useState("10");
  const [proposal, setProposal] = useState<ReturnType<
    typeof rebalanceProposal
  > | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<Record<string, string> | null>(null);
  const [receipt, setReceipt] = useState("");
  const previewRegion = useRef<HTMLElement>(null);
  useEffect(() => {
    if (preview) previewRegion.current?.focus();
  }, [preview]);
  const [runId, setRunId] = useState("RUN-2291");
  const [operation, setOperation] = useState("pause");
  const [account, setAccount] = useState("active");
  const [identity, setIdentity] = useState("not_checked");
  const [membership, setMembership] = useState("report_observer");
  const model = MODELS.find((model) => model.id === modelId)!;
  const modelResults = filterModels({ q: search, class: modelClass });
  const modelPlacement = selectionPlacement(modelResults, model.id);
  const guideResults = filterGuides(search);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  function clearSearch(resetClass: boolean) {
    setSearch("");
    if (resetClass) setClass("");
    searchInput.current?.focus();
  }
  function returnToSelection(resetClass: boolean) {
    setSearch("");
    if (resetClass) setClass("");
    // The restored item renders as a current result on the next paint; move focus to its heading.
    requestAnimationFrame(() => detailHeading.current?.focus());
  }
  function keep(
    kind: LocalDraftKind,
    scope: string,
    payload: Record<string, string>,
  ) {
    const candidate = { kind, scope, payload };
    const exists = moduleDrafts.find(
      (draft) => draftSignature(draft) === draftSignature(candidate),
    );
    if (moduleDrafts.length >= 100 && !exists) {
      setReceipt(
        "This session has reached its 100 module-draft limit. Export required source runs before resetting.",
      );
      return;
    }
    keepModuleDraft(candidate);
    setReceipt(
      exists
        ? `${exists.id} already retains this exact unsubmitted draft; no duplicate was added.`
        : "Unsubmitted draft kept in browser memory. No external action, permission, charge, order, approval or message was created.",
    );
  }
  function validate(
    event: FormEvent<HTMLFormElement>,
    type: "invitation" | "funding" | "task",
  ) {
    event.preventDefault();
    const input = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as Record<string, string>;
    const invalid =
      type === "invitation"
        ? invitationErrors(input.email, input.role, input.expiry)
        : type === "funding"
          ? fundingErrors(input)
          : !input.comment?.trim() || !input.remediation?.trim()
            ? {
                comment:
                  "Provide both source-linked discussion and a concrete remediation task.",
              }
            : {};
    setErrors(invalid);
    if (Object.keys(invalid).length) {
      setPreview(null);
      (
        event.currentTarget.elements.namedItem(
          Object.keys(invalid)[0],
        ) as HTMLElement | null
      )?.focus();
      return;
    }
    setPreview({
      ...input,
      type,
      ...(type === "task" ? { sourceRun: runId } : {}),
    });
    setReceipt(
      "Draft preview prepared below. Review its exact scope before keeping it in this session.",
    );
  }
  const guideRecord = GUIDES.find((record) => record.id === guide);
  const guidePlacement = selectionPlacement(guideResults, guideRecord?.id);
  const readGuides = new Set(
    moduleDrafts.filter((draft) => draft.kind === "learning").map((draft) => draft.scope),
  );
  const nextGuide = guideRecord && GUIDES.find((record) => record.id === guideRecord.next);
  return (
    <section className="col" aria-label="Connected module demo">
      <div className="call sim">
        <p>
          <b>Local interaction demo</b> · Existing typed fixtures and
          unsubmitted browser-memory drafts. There is no connected auth,
          entitlement, broker, payment, messaging or deployment service. Full
          refresh resets these drafts.
        </p>
      </div>
      {receipt && (
        <p role="status" className="call inf">
          {receipt}
        </p>
      )}
      {view === "marketplace" && (
        <>
          <div className="card col">
            <h2 className="b">Discover demo model descriptors</h2>
            <label className="col sm">
              Search demo catalogue
              <input
                className="btn"
                ref={searchInput}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            {search && modelResults.length > 0 && (
              <button
                className="btn"
                type="button"
                onClick={() => clearSearch(false)}
              >
                Clear catalogue search
              </button>
            )}
            <label className="col sm">
              Model class
              <select
                className="btn"
                value={modelClass}
                onChange={(event) => setClass(event.target.value)}
              >
                <option value="">All classes</option>
                {[
                  "deterministic",
                  "predictive",
                  "generative",
                  "grounded_narrative",
                ].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <p role="status" className="sm">
              {modelResults.length} of {MODELS.length} demo descriptors; no
              subscription or performance claims.
            </p>
            {!modelResults.length ? (
              <>
                <StatePanel title="No matching descriptors">
                  Clear search or choose another class. No data was fetched from
                  a marketplace.
                </StatePanel>
                <button
                  className="btn"
                  type="button"
                  onClick={() => clearSearch(true)}
                >
                  {modelClass
                    ? "Clear catalogue search and class filter"
                    : "Clear catalogue search"}
                </button>
              </>
            ) : (
              <ul className="col">
                {modelResults.map((record) => (
                  <li key={record.id}>
                    <button
                      className="btn"
                      type="button"
                      aria-pressed={record.id === model.id}
                      onClick={() => {
                        setModelId(record.id);
                        setPreview(null);
                      }}
                    >
                      {record.name} · {record.id} v{record.version}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {modelPlacement === "outside" ? (
            <section
              className="card col"
              aria-label="Selected descriptor outside these results"
            >
              <h2 className="b">
                Selected outside these results: {model.name} v{model.version}
              </h2>
              <p className="sm mu">
                The current search or class filter excludes this descriptor, so
                no action is offered for it here. Return to it explicitly before
                preparing a license-use draft or inspecting its capability.
              </p>
              <button
                className="btn"
                type="button"
                onClick={() => returnToSelection(true)}
              >
                Return to {model.name} v{model.version}
              </button>
            </section>
          ) : (
          <section className="card col" aria-label="Selected descriptor">
            <h2 className="b" ref={detailHeading} tabIndex={-1}>
              {model.name} v{model.version}
            </h2>
            <p className="sm">
              {model.modelClass.replaceAll("_", " ")} · {model.project} ·{" "}
              {model.reason}. Review state is a fixture:{" "}
              {model.review.replaceAll("_", " ")}.
            </p>
            <p className="sm mu">
              Proposed license use: internal research only. Rights, price and
              commercial terms are unreviewed; no entitlement, capital
              allocation or execution rights are granted.
            </p>
            <button
              className="btn"
              type="button"
              onClick={() =>
                keep("license", `${model.id}@${model.version}`, {
                  intendedUse: "Internal research (draft)",
                  rights: "Unreviewed; no grant",
                  price: "Unavailable; no charge",
                })
              }
            >
              Keep license-use draft
            </button>
            <Link className="btn" href={`/models/builder?model=${model.id}`}>
              Inspect this exact model capability
            </Link>
          </section>
          )}
        </>
      )}
      {view === "portfolio" && (
        <section className="card col">
          <h2 className="b">PF-01 · rebalance proposal</h2>
          <p className="sm">
            Research/paper fixture · USD {usd(portfolioValue().total, 2)} =
            holdings {usd(portfolioValue().holdings, 2)} + cash{" "}
            {usd(PF_01.cash, 2)}. Prices are frozen demo values as of Nov 30,
            2026 close, not live quotes. No return or realized P&amp;L is
            inferred.
          </p>
          <label className="col sm">
            Illustrative transaction-fee assumption (basis points)
            <input
              className="btn"
              inputMode="decimal"
              value={fee}
              onChange={(event) => {
                setFee(event.target.value);
                setProposal(null);
              }}
            />
          </label>
          <button
            className="btn p"
            type="button"
            onClick={() =>
              setProposal(rebalanceProposal(fee.trim() ? Number(fee) : NaN))
            }
          >
            Preview whole-share rebalance
          </button>
          {proposal && !proposal.ok && (
            <StatePanel title="Proposal blocked" tone="error">
              {proposal.reason}
            </StatePanel>
          )}
          {proposal?.ok && (
            <>
              <div className="tw">
                <table className="tbl">
                  <caption>
                    Illustrative target weights, whole-share rounding toward
                    zero; no fills or orders
                  </caption>
                  <thead>
                    <tr>
                      <th>Asset</th>
                      <th>Current shares</th>
                      <th>Target weight</th>
                      <th>Proposed change</th>
                      <th>Fee USD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {proposal.rows.map((row) => (
                      <tr key={row.symbol}>
                        <th scope="row">{row.symbol}</th>
                        <td>{row.qty}</td>
                        <td>
                          {((row.target / proposal.total) * 100).toFixed(1)}%
                        </td>
                        <td>
                          {row.shares > 0 ? "+" : ""}
                          {row.shares} shares
                        </td>
                        <td>{usd(row.fee, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="sm">
                Proposed residual cash USD {usd(proposal.cash, 2)}; fees USD{" "}
                {usd(proposal.fees, 2)}. Whole-share rounding leaves residual
                allocation drift. At unchanged fixture prices, proposed value
                plus fees reconciles to USD {usd(proposal.total, 2)}. No trades
                have been executed.
              </p>
              <button
                className="btn"
                type="button"
                onClick={() =>
                  keep("rebalance", "PF-01@2026-11-30", {
                    feeBps: fee,
                    proposal: JSON.stringify(proposal),
                    state: "Unsubmitted proposal; no orders or fills",
                  })
                }
              >
                Keep unsubmitted rebalance proposal
              </button>
              <button className="btn" type="button" disabled>
                Place orders · unavailable
              </button>
            </>
          )}
        </section>
      )}
      {view === "collaboration" && (
        <>
          <form
            noValidate
            ref={form}
            className="card col"
            onChange={() => setPreview(null)}
            onSubmit={(event) => validate(event, "invitation")}
          >
            <h2 className="b">PRJ-014 · invitation preview</h2>
            <p className="sm mu">
              Review role, project and expiry before retaining an unsubmitted
              draft. Fixture clock: Dec 1, 2026 UTC. No email, token or
              permission is created.
            </p>
            {Object.keys(errors).length > 0 && (
              <p role="alert" className="bad-t">
                {Object.values(errors).join(" ")}
              </p>
            )}
            <DraftField
              name="email"
              label="Invitee email"
              type="email"
              maxLength={254}
              error={errors.email}
            />
            <label className="col sm">
              Proposed demo role
              <select className="btn" name="role">
                <option value="report_observer">
                  Report observer · selected reports only
                </option>
                <option value="reviewer">
                  Reviewer · selected model packets
                </option>
              </select>
            </label>
            <DraftField
              name="expiry"
              label="Proposed expiry (ISO UTC)"
              defaultValue="2026-12-08T00:00:00Z"
              error={errors.expiry}
            />
            <button className="btn" type="submit">
              Review invitation draft
            </button>
          </form>
          <form
            noValidate
            className="card col"
            onChange={() => setPreview(null)}
            onSubmit={(event) => validate(event, "task")}
          >
            <h2 className="b">Discuss an exact run and propose remediation</h2>
            <label className="col sm">
              Source run
              <select
                aria-label="Source run"
                className="btn"
                value={runId}
                onChange={(event) => {
                  setRunId(event.target.value);
                  setPreview(null);
                }}
              >
                {runs.map((run) => (
                  <option key={run.id}>{run.id}</option>
                ))}
              </select>
            </label>
            <label className="col sm">
              Discussion text
              <textarea
                name="comment"
                aria-invalid={!!errors.comment}
                aria-describedby="task-help"
                className="btn resize-none"
                style={{ height: 100 }}
                maxLength={1000}
              />
            </label>
            <label className="col sm">
              Remediation task
              <input className="btn" name="remediation" maxLength={256} />
            </label>
            <p className="xs mu" id="task-help">
              {errors.comment ??
                "Both discussion and remediation text are required; source run is frozen in the preview."}
            </p>
            <button className="btn" type="submit">
              Review source-linked task draft
            </button>
            <Link className="sm" href={`/reviews?run=${runId}`}>
              Inspect the selected run packet
            </Link>
          </form>
        </>
      )}
      {view === "funding" && (
        <form
          noValidate
          ref={form}
          className="card col"
          onChange={() => setPreview(null)}
          onSubmit={(event) => validate(event, "funding")}
        >
          <h2 className="b">PRJ-014 · proposed funding brief</h2>
          <p className="sm mu">
            No investment instrument, escrow, commitment, award or payout is
            available. A requested budget is distinct from
            committed/available/paid funds, which remain unavailable.
          </p>
          {Object.keys(errors).length > 0 && (
            <p role="alert" className="bad-t">
              {Object.values(errors).join(" ")}
            </p>
          )}
          <label className="col sm">
            Proposed instrument
            <select className="btn" name="instrument">
              <option value="task_bounty">Task bounty draft</option>
              <option value="rd_sponsorship">R&amp;D sponsorship draft</option>
            </select>
          </label>
          {Object.entries({
            deliverable: "Deliverable and acceptance evidence",
            amount: "Requested budget (USD)",
            milestone: "Milestone and proposed deadline",
            rights: "Proposed code/data/model rights",
            reviewer: "Proposed reviewer / authority to confirm",
            dispute: "Change request and dispute process",
          }).map(([name, label]) => (
            <DraftField
              key={name}
              name={name}
              label={label}
              error={errors[name]}
            />
          ))}
          <button className="btn" type="submit">
            Review funding brief draft
          </button>
        </form>
      )}
      {preview && ["collaboration", "funding"].includes(view) && (
        <section className="card col" ref={previewRegion} tabIndex={-1}>
          <h2 className="b">Review unsubmitted draft</h2>
          <dl className="kvs sm">
            {Object.entries(preview).map(([key, value]) => (
              <div key={key} style={{ display: "contents" }}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="sm mu">
            Scope: PRJ-014
            {preview.type === "task" ? ` / ${preview.sourceRun}` : ""}. A
            membership proposal does not enroll a federation participant or
            confer dataset rights. No reviewer identity is authenticated.
          </p>
          <button
            className="btn"
            type="button"
            onClick={() => {
              const type = preview.type as "invitation" | "task" | "funding";
              keep(
                type,
                type === "task" ? `PRJ-014/${preview.sourceRun}` : "PRJ-014",
                preview,
              );
              setPreview(null);
            }}
          >
            Keep unsubmitted draft
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => setPreview(null)}
          >
            Return to editing
          </button>
        </section>
      )}
      {view === "learn" && (
        <>
          {origin && <OriginHelp origin={origin} runs={runs} />}
          <section className="card col">
            <h2 className="b">Task guides</h2>
            <label className="col sm">
              Search task guides
              <input
                type="search"
                className="btn"
                ref={searchInput}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            {search && guideResults.length > 0 && (
              <button
                className="btn"
                type="button"
                onClick={() => clearSearch(false)}
              >
                Clear guide search
              </button>
            )}
            <p role="status" className="sm">
              {guideResults.length} of {GUIDES.length} task guides
            </p>
            {guideResults.length > 0 ? (
              <ul>
                {guideResults.map((record) => (
                  <li key={record.id}>
                    <Link
                      href={`/learn?guide=${record.id}`}
                      aria-current={record.id === guideRecord?.id ? "page" : undefined}
                    >
                      {record.title}
                    </Link>{" "}
                    · {record.task}
                    {readGuides.has(record.id) && (
                      <span className="xs mu"> · read in this session</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <StatePanel title="No matching guides">
                  Clear search or try runway, metadata or evidence.
                </StatePanel>
                <button
                  className="btn"
                  type="button"
                  onClick={() => clearSearch(false)}
                >
                  Clear guide search
                </button>
              </>
            )}
          </section>
          {!guideRecord ? (
            <StatePanel
              title="Guide not found"
              tone="error"
              action={{
                href: "/learn?guide=runway",
                label: "Open the runway guide explicitly",
              }}
            >
              This guide identifier is not available.
            </StatePanel>
          ) : guidePlacement === "outside" ? (
            <section
              className="card col"
              aria-label="Open guide outside these results"
            >
              <h2 className="b">
                Open guide outside these results: {guideRecord.title}
              </h2>
              <p className="sm mu">
                The current search does not match this guide, so its demo step
                and read marker are not offered here. Return to it explicitly
                to continue.
              </p>
              <button
                className="btn"
                type="button"
                onClick={() => returnToSelection(false)}
              >
                Return to {guideRecord.title}
              </button>
            </section>
          ) : (
            <article className="card col" aria-label="Open guide">
              <h2 className="b" ref={detailHeading} tabIndex={-1}>
                {guideRecord.title}
              </h2>
              <p className="sm mu">
                Task: {guideRecord.task} · Compatibility: {guideRecord.version} ·{" "}
                {guideRecord.steps.length} steps
              </p>
              <h3 className="b sm">Before you start</h3>
              <ul className="sm">
                {guideRecord.prerequisites.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <h3 className="b sm">Steps</h3>
              <ol className="col sm">
                {guideRecord.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              {guideRecord.id === "runway" ? (
                <RunwayChoice
                  origin={origin}
                  runs={runs}
                  guideVersion={guideRecord.compatibleWith}
                />
              ) : (
                <Link className="btn p" href={guideRecord.href}>
                  Open the supported demo step
                </Link>
              )}
              <button
                className="btn"
                type="button"
                onClick={() =>
                  keep("learning", guideRecord.id, {
                    version: guideRecord.version,
                    state:
                      "Marked read by the user in this session; not a certificate or assessment",
                  })
                }
              >
                Mark read in this session
              </button>
              {readGuides.has(guideRecord.id) && (
                <p className="sm" data-testid="guide-read">
                  Marked read in this session. It is kept in this browser&apos;s
                  memory only and is cleared by a refresh.
                </p>
              )}
              <p className="xs mu">
                Reading progress is not saved to an account or server. &ldquo;Read
                in this session&rdquo; records only that you marked it; it is not
                an assessment, course completion or certificate.
              </p>
              {nextGuide && (
                <p className="sm">
                  Next:{" "}
                  <Link href={`/learn?guide=${nextGuide.id}`}>{nextGuide.title}</Link>
                </p>
              )}
            </article>
          )}
        </>
      )}
      {view === "deployments" && (
        <section className="card col">
          <h2 className="b">DEP-009 · operation impact preview</h2>
          <p className="sm">
            Existing MDL-0012 v0.5 paper-deployment fixture. No endpoint, uptime
            measurement or runtime action is connected.
          </p>
          <label className="col sm">
            Proposed operation
            <select
              className="btn"
              value={operation}
              onChange={(event) => {
                setOperation(event.target.value);
                setPreview(null);
              }}
            >
              <option value="pause">Pause new work</option>
              <option value="rollback">Rollback to an earlier artifact</option>
              <option value="retire">Retire deployment</option>
            </select>
          </label>
          <button
            className="btn"
            type="button"
            onClick={() =>
              setPreview({
                operation,
                artifact: "MDL-0012 v0.5 / DEP-009",
                environment: "Paper fixture only",
              })
            }
          >
            Inspect proposed effect
          </button>
          {preview && (
            <StatePanel title="Operation unavailable" tone="warning">
              Requested intent:{" "}
              {operation === "pause"
                ? "stop admission of new jobs"
                : operation === "rollback"
                  ? "restore a previously reviewed immutable artifact"
                  : "remove the deployment from future use"}
              . Actual in-flight job handling, consumer notification, artifact
              availability and financial-execution effects require an accepted
              backend policy. No operation was sent. Evaluation, authorization,
              recorded approval and supported evidence remain gates.
            </StatePanel>
          )}
          <button className="btn" type="button" disabled>
            Apply operation · unavailable
          </button>
          <Link className="btn" href="/reviews">
            Inspect review requirements
          </Link>
          <Link className="btn" href="/evidence">
            Inspect evidence limitations
          </Link>
        </section>
      )}
      {view === "admin" && (
        <section className="card col">
          <h2 className="b">
            Separate account, identity and project membership
          </h2>
          <p className="sm mu">
            Select a design-state combination. This is not a live account record
            and does not change access.
          </p>
          <label className="col sm">
            Account access state
            <select
              className="btn"
              value={account}
              onChange={(event) => setAccount(event.target.value)}
            >
              {["active", "suspended", "revoked"].map((state) => (
                <option key={state}>{state}</option>
              ))}
            </select>
          </label>
          <label className="col sm">
            Identity review state
            <select
              className="btn"
              value={identity}
              onChange={(event) => setIdentity(event.target.value)}
            >
              {["not_checked", "pending", "expired"].map((state) => (
                <option key={state}>{state}</option>
              ))}
            </select>
          </label>
          <label className="col sm">
            Project membership state
            <select
              className="btn"
              value={membership}
              onChange={(event) => setMembership(event.target.value)}
            >
              {["report_observer", "reviewer", "removed"].map((state) => (
                <option key={state}>{state}</option>
              ))}
            </select>
          </label>
          <StatePanel title="Design-state inspection only">
            Account: {account}; identity review: {identity.replaceAll("_", " ")}
            ; PRJ-014 membership: {membership.replaceAll("_", " ")}. None
            establishes effective permission. Actual authentication, identity
            checks, tenant scope, revocation and audit history must come from
            the control API. Suspension, deletion and permission changes remain
            unavailable.
          </StatePanel>
        </section>
      )}
      {draftKinds[view].length > 0 && <section className="card col">
        <h2 className="b">Unsubmitted drafts in this browser session</h2>
        <p className="sm mu">{visibleDrafts.length} drafts for this module. Refresh clears these records.</p>
        {visibleDrafts.map(draft => <details key={draft.id}>
          <summary>{draft.id} · {draft.kind} · {draft.scope}</summary>
          <dl className="kvs sm">
            {Object.entries(draft.payload).map(([field, value]) => <div key={field} style={{display:"contents"}}>
              <dt>{field.replace(/([a-z])([A-Z])/g, "$1 $2")}</dt><dd>{value}</dd>
            </div>)}
          </dl>
          {draft.kind === "task" && <Link className="btn" href={"/reviews?model=MDL-0007&source=demo&run="+encodeURIComponent(draft.payload.sourceRun)}>Open original review packet</Link>}
        </details>)}
      </section>}
    </section>
  );
}
