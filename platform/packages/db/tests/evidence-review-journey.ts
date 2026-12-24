import postgres from "postgres";
import { expect, vi } from "vitest";
import type { AdmissionBundleOptions } from "../../../apps/api/src/admission-bundle-adoption.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createEvidenceReviews, type ReviewSubject } from "../../../apps/api/src/evidence-reviews.js";
import { createApp } from "../../../apps/api/src/index.js";
import { forwardControlRequest } from "../../../apps/web/src/lib/control-proxy.js";
import { decideReview, exportGate, printedRefusal, readSubjectReviews, type Send } from "../../../apps/web/src/lib/m8/bundle-review.js";
import { downloadPack } from "../../../apps/web/src/lib/m8/evidence-pack-download.js";
import { digest } from "../../schemas/src/domain/common.js";
import { buildEvidenceBundle } from "../../schemas/src/domain/evidence-bundle.js";
import { readEvidenceExport, verifyEvidenceExport } from "../../schemas/src/domain/evidence-export.js";
import { readEvidencePack } from "../../schemas/src/domain/evidence-pack.js";
import { readRun } from "../../../scripts/evidence-reproduce.mts";
import { verifyAuditChains } from "../src/audit-chain.js";
import type { Repository } from "../src/index.js";

/**
 * The review of one stored result (#1264), run by the cash, runway and startup suites so each subject kind goes through
 * the same rules. `write` leaves an approved, a rejected and a pending review; `read` finds them after a restart or restore.
 */
type Fixture = { url: string; repo: Repository; org: string; project: string; subject: ReviewSubject; creator: string; bundles?: AdmissionBundleOptions;
  /** The run read a dataset snapshot, so its evidence also needs `datasets:read`. */
  datasets?: boolean };
const names = ["creator", "requester", "reviewer", "second", "unassigned", "reader", "outsider"] as const;
type Name = (typeof names)[number];

function open({ repo, org, project, subject, creator, bundles, url }: Fixture) {
  // One set of people per subject kind, so the suites' own fixtures stay as they are.
  const kindDigit = { cash_run: 1, valuation_run: 2, gfm_experiment: 3 }[subject.kind];
  const idOf = (name: string) => name === "creator" ? creator : `ee${kindDigit}00000-0000-4000-8000-00000000000${[...names, "service"].indexOf(name as Name)}`;
  const accountOf = (name: string) => `github|126${kindDigit}${[...names, "service"].indexOf(name as Name)}`;
  const sql = postgres(url, { onnotice: () => {} });
  let creatorAccount = "";
  const security: ApiSecurity = {
    mode: "authenticated", audience: "review-journey",
    verifyIdentity: async request => {
      const name = names.find(candidate => request.headers.get("authorization") === `Bearer gho_review${candidate}`);
      if (!name) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: name === "creator" ? creatorAccount : accountOf(name),
        aud: "review-journey", iat: now - 1, exp: now + 60 } };
    },
  };
  const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles);
  const base = `/v1/projects/${project}/evidence-reviews`;
  const call = async (name: Name, path = "", init: { key?: string; body?: unknown } = {}, target = base) => {
    const response = await app.request(`${target}${path}`, { method: init.body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer gho_review${name}`, "content-type": "application/json", ...(init.key && { "Idempotency-Key": init.key }) },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }) });
    return { status: response.status, body: await response.json() };
  };
  const missing = { status: 404, body: { error: "not_found" } };
  /** An export (#1267): the archive and its headers, or the refusal. */
  const download = async (name: Name, scope = "numerical_validation", target = `${subject.kind}/${encodeURIComponent(subject.id)}?scope=${scope}`, projectId = project) => {
    const response = await app.request(`/v1/projects/${projectId}/evidence-exports/${target}`, { headers: { authorization: `Bearer gho_review${name}` } });
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (response.status !== 200) return { status: response.status, body: JSON.parse(new TextDecoder().decode(bytes)), bytes: new Uint8Array(), headers: response.headers };
    return { status: 200, body: null, bytes, headers: response.headers };
  };
  const refused = async (name: Name, status: number, error: string, scope?: string, target?: string, projectId?: string) =>
    expect(await download(name, scope, target, projectId), error).toMatchObject({ status, body: { error } });
  const query = `?kind=${subject.kind}&id=${encodeURIComponent(subject.id)}`;
  const grant = (name: string, permissions: string[]) => sql`update domain_project_grants set permissions=${permissions}
    where organization_id=${org} and project_id=${project} and user_id=${idOf(name)}`;
  return { sql, idOf, accountOf, call, query, grant, base, missing, download, refused,
    request: (url: string, init: RequestInit) => app.request(url, init),
    /** The web app's own request (#1295): through its proxy to this API, as one person. */
    browser: (name: Name): Send => async (path, init) => {
      const url = new URL(`http://web.test/api/control${path}`);
      vi.stubGlobal("fetch", (target: URL, forwarded: RequestInit) => app.request(target.href, forwarded));
      try {
        const answer = await forwardControlRequest(new Request(url, { ...init, headers: { ...init?.headers, authorization: `Bearer gho_review${name}` } }),
          url.pathname.split("/").slice(3).map(decodeURIComponent), { GEFI_MODE: "demo", API_INTERNAL_URL: "http://localhost" });
        return new Response(await answer.arrayBuffer(), answer);
      } finally { vi.unstubAllGlobals(); }
    },
    signIn: async () => { creatorAccount = (await sql`select identity_subject from users where id=${creator}`)[0]!.identity_subject; } };
}

/** Changes the stored result behind the database's back, as a repair or a fault would, and puts the same bytes back afterwards. */
async function withChangedResult(sql: postgres.Sql, org: string, resultId: string, work: () => Promise<void>) {
  const [{ result }] = await sql`select result::text as result from domain_experiment_results where organization_id=${org} and id=${resultId}` as unknown as [{ result: string }];
  const write = (text: string) => sql.begin(async tx => {
    await tx`set local session_replication_role = replica`;
    await tx`update domain_experiment_results set result=${text}::text::jsonb where organization_id=${org} and id=${resultId}`;
  });
  const changed = JSON.parse(result);
  changed.limitations = [...changed.limitations, "Changed after the review."];
  await write(JSON.stringify(changed));
  try { await work(); } finally { await write(result); }
}

export async function writeReviews(fixture: Fixture) {
  const { org, project, subject, repo } = fixture;
  const { sql, idOf, accountOf, call, query, grant, base, missing, download, refused, signIn, browser } = open(fixture);
  const READ = ["models:read", "runs:read", "evidence:read", ...(fixture.datasets ? ["datasets:read"] : [])];
  const REVIEWER = [...READ, "results:review"];
  try {
    await signIn();
    for (const name of [...names.slice(1), "service"]) {
      await sql`insert into users(id,email,display_name,identity_subject) values
        (${idOf(name)},${`${name}-${subject.kind}@example.test`},${name},${name === "service" ? `service|${subject.kind}` : accountOf(name)})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${idOf(name)},${["requester", "reader", "outsider"].includes(name) ? "analyst" : "reviewer"})`;
      if (name !== "outsider") await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
        (${org},${project},${idOf(name)},${name === "requester" ? [...REVIEWER, "evidence:write"] : name === "reader" ? READ : REVIEWER})`;
    }
    const rows = async () => (await sql`select md5(string_agg(line, '|' order by line)) as sum from (
      select manifest::text as line from domain_run_manifests union all select attempt::text from domain_run_attempts union all
      select receipt::text from domain_run_outputs union all select result::text from domain_experiment_results union all
      select row_to_json(r)::text from domain_cash_reviews r) as every`)[0]!.sum;
    const untouched = await rows();
    const ask = (reviewers: string[], scope = "numerical_validation", extra = {}) => ({ subject, scope, reviewerIds: reviewers.map(idOf), reason: "Check the result", ...extra });
    const request = (key: string, body: unknown, name: Name = "requester") => call(name, "", { key, body });
    const states = async () => (await call("reader", query)).body.states;

    // Before any review, and for people and projects without access.
    const first = await call("reader", query);
    expect(first).toMatchObject({ status: 200, body: { subject, reviews: [], bundle: { items: { review: { absent: {} } } },
      states: { numerical_validation: "none", scientific_evaluation: "none", research_use: "none", paper_use: "none" } } });
    const { subjectDigest, bundle } = first.body;
    expect(bundle.subject).toMatchObject({ kind: subject.kind, scope: { tenantId: org, projectId: project } });
    const none = "ee000000-0000-4000-8000-0000000000ff";
    const decide = (name: Name, id: string, decision = "approve", reason = "Figures match", digest = subjectDigest) =>
      call(name, `/${id}/decisions`, { body: { decision, reason, subjectDigest: digest } });

    // Each read permission is needed: without any one of them the caller finds nothing.
    for (const lost of READ) {
      await grant("reader", READ.filter(permission => permission !== lost));
      expect(await call("reader", query), lost).toEqual(missing);
    }
    await grant("reader", READ);
    // Only a caller who may request a review learns who could decide it: never themselves, the run's creator, a service or someone without the grant.
    expect(first.body).toMatchObject({ eligibleReviewers: null, viewer: { userId: idOf("reader"), role: "analyst" } });
    expect((await call("requester", query)).body.eligibleReviewers).toEqual(["reviewer", "second", "unassigned"].map(name =>
      ({ userId: idOf(name), displayName: name, role: "reviewer" })));

    await refused("reader", 403, "evidence_export_review_missing");

    // Every refusal has its own code.
    for (const [reviewers, code] of [[["requester"], "reviewer_is_requester"], [["creator"], "reviewer_is_run_creator"], [["service"], "reviewer_not_a_person"],
      [["reader"], "reviewer_not_authorized"], [["outsider"], "reviewer_not_authorized"], [["reviewer", "creator"], "reviewer_is_run_creator"]] as const) {
      expect(await request("refused", ask([...reviewers])), code).toEqual({ status: 403, body: { error: code } });
    }
    expect(await request("refused", ask(["reviewer"], "live"))).toEqual({ status: 400, body: { error: "review_scope_live_refused" } });
    expect(await request("refused", ask(["reviewer", "reviewer"]))).toEqual({ status: 400, body: { error: "review_reviewers_repeated" } });
    for (const body of [ask([]), ask(["reviewer"], "production"), ask(["reviewer"], undefined, { reason: " " }), ask(["reviewer"], undefined, { state: "approved" }), null]) {
      expect(await request("refused", body)).toEqual({ status: 400, body: { error: "invalid_evidence_review_request" } });
    }
    expect((await request("", ask(["reviewer"]))).status).toBe(400);
    expect(await request("refused", ask(["reviewer"]), "reader")).toEqual(missing);
    expect(await request("refused", ask(["second"]), "reviewer")).toEqual({ status: 403, body: { error: "permission_denied" } });
    const otherKind = subject.kind === "cash_run" ? "gfm_experiment" : "cash_run";
    expect(await request("refused", { ...ask(["reviewer"]), subject: { ...subject, kind: otherKind } })).toEqual(missing);
    expect(await call("reader", `?kind=${otherKind}&id=${encodeURIComponent(subject.id)}`)).toEqual(missing);
    // The run's and the result's own ids name nothing under another kind.
    const [ids] = await sql`select a.run_id, r.result->>'id' as result from domain_experiment_results r join domain_run_attempts a
      on a.organization_id=r.organization_id and a.id=r.attempt_id where a.run_id=${subject.id} or r.result->>'id'=${subject.id}`;
    for (const kind of ["cash_run", "valuation_run", "gfm_experiment"].filter(kind => kind !== subject.kind)) for (const other of [ids!.run_id, ids!.result]) {
      expect(await call("reader", `?kind=${kind}&id=${encodeURIComponent(other)}`), kind).toEqual(missing);
    }
    expect((await sql`select count(*)::int as n from domain_evidence_reviews where project_id=${project} and subject_id=${subject.id}`)[0]!.n).toBe(0);

    // One review for one use: pending, then approved by the assigned person.
    const created = await request("numbers", ask(["reviewer"]));
    expect(created).toMatchObject({ status: 201, body: { subject, scope: "numerical_validation", state: "pending", subjectDigest, decisions: [],
      requestedBy: idOf("requester"), reviewerIds: [idOf("reviewer")] } });
    const id = created.body.reviewId as string;
    expect(await request("numbers", ask(["reviewer"]))).toEqual({ status: 200, body: created.body });
    expect(await request("numbers", ask(["second"]))).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
    for (const [name, code] of [["requester", "reviewer_is_requester"], ["unassigned", "reviewer_not_assigned"], ["reader", "reviewer_not_authorized"]] as const) {
      expect(await decide(name, id), code).toEqual({ status: 403, body: { error: code } });
    }
    await refused("reader", 403, "evidence_export_review_pending");
    // A caller without a grant finds nothing, whichever route is asked.
    expect(await call("outsider", query)).toEqual(missing);
    expect(await call("outsider", `/${id}`)).toEqual(missing);
    expect(await decide("outsider", id)).toEqual(missing);
    expect(await request("outside", ask(["reviewer"]), "outsider")).toEqual(missing);
    expect(await call("reader", `/${id}`, {}, base.replace(project, "another-project"))).toEqual(missing);
    expect(await call("reader", `/${none}`)).toEqual(missing);
    // The run's creator holds every permission here and is still refused.
    const [creatorGrant] = await sql`select permissions from domain_project_grants where organization_id=${org} and project_id=${project} and user_id=${idOf("creator")}`;
    await grant("creator", [...new Set([...creatorGrant!.permissions, ...REVIEWER])]);
    expect(await decide("creator", id)).toEqual({ status: 403, body: { error: "reviewer_is_run_creator" } });
    await grant("creator", creatorGrant!.permissions);
    // A service account that reaches the function itself, past sign-in, still cannot decide.
    await expect(createEvidenceReviews(repo, { organizationId: org, subject: `service|${subject.kind}` }, { tenantId: org, projectId: project }, fixture.bundles?.readProtocol)
      .decide(id, { decision: "approve", reason: "Automatic", subjectDigest })).rejects.toThrow("reviewer_not_a_person");
    expect(await decide("reviewer", id, "approve", "Figures match", "0".repeat(64))).toEqual({ status: 409, body: { error: "evidence_review_stale" } });
    expect((await decide("reviewer", id, "accept")).status).toBe(400);
    expect((await states()).numerical_validation).toBe("pending");

    const approved = await decide("reviewer", id);
    expect(approved).toMatchObject({ status: 200, body: { reviewId: id, state: "approved", decisions: [{ reviewerId: idOf("reviewer"), role: "reviewer",
      permissions: [...REVIEWER].sort(), decision: "approve", reason: "Figures match", counted: true }] } });
    expect(await decide("reviewer", id)).toEqual(approved);
    expect(await decide("reviewer", id, "reject", "Second thoughts")).toEqual({ status: 409, body: { error: "evidence_review_decision_recorded" } });
    const reviewed = (await call("reader", query)).body;
    expect(reviewed).toMatchObject({ subjectDigest, states: { numerical_validation: "approved", research_use: "none", paper_use: "none" },
      bundle: { subjectDigest, items: { review: { bound: [{ kind: "review.numerical_validation" }] } } } });
    expect(reviewed.bundle.bundleDigest).not.toBe(bundle.bundleDigest);

    await checkExport(fixture, reviewed.bundle);

    // The web libraries read, decide and download through the web proxy.
    const shown = await readSubjectReviews(project, subject, browser("reader"));
    if (!shown.ok) throw new Error(shown.error);
    // Older cash reviews keep their details on the cash routes; here only their ids are read.
    expect(shown.data).toEqual({ ...reviewed, unscopedReviews: reviewed.unscopedReviews.map(({ reviewId, scope }: { reviewId: string; scope: null }) => ({ reviewId, scope })) });
    expect(["numerical_validation", "paper_use"].map(use => exportGate(shown.data, use as "paper_use").state.id)).toEqual(["review-approved", "review-none"]);
    const [review] = shown.data.reviews;
    expect(await decideReview(review!, "approve", "Figures match", browser("reviewer"))).toEqual({ ok: true, data: approved.body });
    for (const [name, printed] of [["requester", "refused-requester"], ["creator", "refused-run-creator"], ["unassigned", "refused-not-assigned"],
      ["reader", "refused-not-authorized"], ["outsider", "refused-not-found"]] as const) {
      if (name === "creator") await grant(name, [...new Set([...creatorGrant!.permissions, ...REVIEWER])]);
      const answer = await decideReview(review!, "approve", "Figures match", browser(name));
      expect(!answer.ok && printedRefusal(answer.status, answer.error).id, name).toBe(printed);
    }
    await grant("creator", creatorGrant!.permissions);
    expect(await downloadPack(project, subject, "numerical_validation", reviewed.bundle.bundleDigest, browser("reader"))).toMatchObject({ kind: "verified", anchored: true });
    expect(await downloadPack(project, subject, "paper_use", reviewed.bundle.bundleDigest, browser("reader")))
      .toMatchObject({ kind: "unavailable", title: "Not sent for review · nothing was downloaded" });
    for (const lost of READ) {
      await grant("reader", READ.filter(permission => permission !== lost));
      await refused("reader", 404, "not_found");
    }
    await grant("reader", READ);
    await refused("outsider", 404, "not_found");
    await refused("reader", 404, "not_found", undefined, undefined, "another-project");
    await refused("reader", 404, "not_found", undefined, `${otherKind}/${encodeURIComponent(subject.id)}?scope=numerical_validation`);
    for (const target of ["live", "", "numerical_validation&scope2=paper_use"].map(value => `${subject.kind}/${encodeURIComponent(subject.id)}?scope=${value}`)
      .concat(`${subject.kind}/${encodeURIComponent(subject.id)}`, `another_kind/${encodeURIComponent(subject.id)}?scope=paper_use`)) {
      await refused("reader", 400, "invalid_evidence_export_request", undefined, target);
    }

    // An approval lapses with the reviewer's access and returns with it.
    await grant("reviewer", READ);
    await refused("reader", 403, "evidence_export_review_pending");
    expect(await states()).toMatchObject({ numerical_validation: "pending" });
    expect((await call("reader", `/${id}`)).body).toMatchObject({ state: "pending", decisions: [{ decision: "approve", counted: false }] });
    await grant("reviewer", REVIEWER);

    // Two reviewers, one rejection. It outweighs another review's approval, holds after the rejecting reviewer loses access,
    // and a new request cannot replace it.
    const favourable = (await request("research-first", ask(["unassigned"], "research_use"))).body.reviewId as string;
    expect((await decide("unassigned", favourable)).body.state).toBe("approved");
    const second = (await request("research", ask(["reviewer", "second"], "research_use"))).body.reviewId as string;
    expect((await decide("reviewer", second)).body.state).toBe("pending");
    expect((await decide("second", second, "reject", "The population is too small")).body.state).toBe("rejected");
    await grant("second", []);
    expect(await states()).toMatchObject({ numerical_validation: "approved", research_use: "rejected" });
    await grant("second", REVIEWER);
    expect(await request("research-again", ask(["unassigned"], "research_use"))).toEqual({ status: 409, body: { error: "evidence_review_rejected" } });
    const waiting = (await request("paper", ask(["reviewer"], "paper_use"))).body.reviewId as string;

    await refused("reader", 403, "evidence_export_review_rejected", "research_use");
    await refused("reader", 403, "evidence_export_review_missing", "scientific_evaluation");

    // A changed record makes every review of it stale, refuses a decision, and lets go when the record is what it was.
    const [{ result_id: resultId }] = await sql`select result_id from domain_evidence_reviews where id=${id}` as unknown as [{ result_id: string }];
    await withChangedResult(sql, org, resultId, async () => {
      const changed = (await call("reader", query)).body;
      expect(changed.subjectDigest).not.toBe(subjectDigest);
      expect(changed).toMatchObject({ states: { numerical_validation: "stale", scientific_evaluation: "none", research_use: "stale", paper_use: "stale" },
        bundle: { items: { review: { absent: { reason: "review_stale" } } } } });
      expect((await call("reader", `/${id}`)).body).toMatchObject({ state: "stale", subjectDigest, currentSubjectDigest: changed.subjectDigest });
      await refused("reader", 403, "evidence_export_review_stale");
      const shown = await readSubjectReviews(project, subject, browser("reader"));
      expect(shown.ok && exportGate(shown.data, "numerical_validation")).toMatchObject({ allowed: false, state: { id: "review-stale" } });
      expect(await downloadPack(project, subject, "numerical_validation", changed.bundle.bundleDigest, browser("reader")))
        .toMatchObject({ kind: "unavailable", title: "Stale · a new review is required · nothing was downloaded" });
      for (const digest of [subjectDigest, changed.subjectDigest]) {
        expect(await decide("reviewer", waiting, "approve", "Late", digest)).toEqual({ status: 409, body: { error: "evidence_review_stale" } });
      }
    });
    expect(await states()).toEqual({ numerical_validation: "approved", scientific_evaluation: "none", research_use: "rejected", paper_use: "pending" });

    // The database holds the same rules without the API.
    const columns = await sql`select * from domain_evidence_reviews where id=${id}`;
    const insert = (change: Record<string, unknown>) => sql`insert into domain_evidence_reviews ${sql({ ...columns[0], id: none, idempotency_key: "direct", ...change })}`;
    for (const change of [{ scope: "live" }, { reviewer_ids: [idOf("creator")] }, { reviewer_ids: [idOf("requester")] }, { reviewer_ids: [] },
      { run_created_by: idOf("unassigned") }, { run_created_by: idOf("unassigned"), reviewer_ids: [idOf("creator")] },
      { reviewer_ids: [idOf("reviewer"), idOf("reviewer")] }, { subject_id: "another-run" }, { subject_kind: otherKind }, { project_id: "another-project" },
      { protocol: subject.kind === "gfm_experiment" ? "{}" : "{ }" }, { subject_digest: "short" }]) {
      await expect(insert(change), JSON.stringify(change)).rejects.toMatchObject({ code: "23514" });
    }
    const decision = (actor: string, permissions = REVIEWER) => sql`insert into domain_evidence_review_decisions
      (id,organization_id,project_id,review_id,actor_id,actor_role,actor_permissions,decision,reason,created_at) values
      (${none},${org},${project},${waiting},${actor},'reviewer',${permissions},'approve','Direct',now())`;
    await expect(decision(idOf("unassigned"))).rejects.toMatchObject({ code: "23514" });
    await expect(decision(idOf("reviewer"), READ)).rejects.toMatchObject({ code: "23514" });
    await expect(sql`update domain_evidence_reviews set reason='Edited' where id=${id}`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`delete from domain_evidence_reviews where id=${waiting}`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`update domain_evidence_review_decisions set decision='reject' where review_id=${id}`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`delete from domain_evidence_review_decisions where review_id=${id}`).rejects.toMatchObject({ code: "23514" });
    // Exported once more with every review in place, for the read after the restart to compare.
    expect((await download("reader")).status).toBe(200);
    expect(await rows()).toBe(untouched);
    const audit = await sql`select e.kind, count(*)::int as n from audit_events e join domain_evidence_reviews r on r.id::text=e.subject_id
      where e.subject_type='evidence_review' and r.subject_id=${subject.id} group by e.kind order by e.kind`;
    expect(audit.map(row => [row.kind, row.n])).toEqual([["evidence.review.decided", 4], ["evidence.review.exported", fixture.datasets ? 6 : 4], ["evidence.review.requested", 4]]);
    await checkDecisionChain(fixture, sql);
  } finally {
    await sql.end();
  }
}

/** Each decision is bound to its audit event (#1275): a decision edited behind the database's back is named, not accepted. */
async function checkDecisionChain({ url, org, subject }: Fixture, sql: postgres.Sql) {
  const chain = async () => (await verifyAuditChains(url)).organizations.find(row => row.organizationId === org)!;
  const clean = await chain();
  expect(clean, JSON.stringify(clean.broken)).toMatchObject({ ok: true });
  const [decision] = await sql`select e.sequence, d.id, d.reason from audit_events e
    join domain_evidence_review_decisions d on d.id::text = e.payload->'record'->>'id' join domain_evidence_reviews r on r.id = d.review_id
    where e.kind = 'evidence.review.decided' and r.subject_id = ${subject.id} order by e.sequence limit 1`;
  const write = (reason: string) => sql.begin(async tx => {
    await tx`set local session_replication_role = replica`;
    await tx`update domain_evidence_review_decisions set reason = ${reason} where id = ${decision!.id}`;
  });
  try {
    await write("edited");
    expect((await chain()).broken).toMatchObject({ sequence: decision!.sequence, reason: "record_changed" });
  } finally {
    await write(decision!.reason);
  }
  expect((await chain()).ok).toBe(true);
}

/** One approved result as an archive: the same bytes twice, whole for a reader without this service, and only what may leave. */
async function checkExport(fixture: Fixture, bundle: { bundleDigest: string }) {
  const { sql, download, idOf, request } = open(fixture);
  const { subject, org, project } = fixture;
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  try {
    const first = await download("reader");
    // The second time as `pnpm evidence:reproduce <run-id>` reads it (#1265).
    const again = { bytes: await readRun({ api: "http://localhost", project, kind: subject.kind, id: subject.id, scope: "numerical_validation", token: "gho_reviewreviewer" }, request) };
    await expect(readRun({ api: "http://localhost", project, kind: subject.kind, id: subject.id, scope: "research_use", token: "gho_reviewoutsider" }, request))
      .rejects.toMatchObject({ reason: "run_unavailable", detail: "404:not_found" });
    expect(first.status).toBe(200);
    expect(Buffer.from(first.bytes).equals(Buffer.from(again.bytes))).toBe(true);
    const anchor = first.headers.get("x-contents-sha256")!;
    expect(await verifyEvidenceExport(first.bytes, { expectedContentsSha256: anchor })).toMatchObject({ ok: true, sha256: first.headers.get("x-content-sha256") });
    expect([first.headers.get("x-bundle-digest"), first.headers.get("content-type"), first.headers.get("cache-control")]).toEqual([bundle.bundleDigest, "application/x-tar", "private, no-store"]);
    const read = await readEvidencePack(first.bytes);
    expect(read.bundle).toEqual(bundle);
    expect(await buildEvidenceBundle(read.records)).toEqual(bundle);
    expect(read.records.artifact).toBeDefined();
    const { files } = await readEvidenceExport(first.bytes);
    const summary = text(files.get("summary.md")!);
    for (const line of ["Analysis, not investment advice. Inputs as labelled.", "| `numerical_validation` | approved |", `Run \`${read.bundle.subject.runId}\`, field \``,
      "`logs`: `logs_not_recorded`", "pnpm evidence:reproduce"]) expect(summary, line).toContain(line);
    // An experiment's manifest is v1 and records no origin (#1266).
    const origin = { cash_run: "caller_supplied, source_snapshot", valuation_run: "caller_supplied", gfm_experiment: "Input origin not recorded" }[subject.kind];
    expect(summary).toContain(`| ${origin} | [^1] |`);
    // The label comes from the checkout's model evidence register; an app without one says so.
    expect(summary).toContain(`| Model evidence label | ${fixture.bundles ? "Synthetic experiment passed" : "Evidence not loaded"} |`);
    const events = await sql`select e.actor_id, e.payload from audit_events e join domain_evidence_reviews r on r.id::text=e.subject_id
      where e.kind='evidence.review.exported' and r.subject_id=${subject.id} order by e.created_at`;
    expect(events.map(row => [row.actor_id, row.payload.contentsSha256, row.payload.outputWithheld])).toEqual([[idOf("reader"), anchor, false], [idOf("reviewer"), anchor, false]]);
    if (!fixture.datasets) return;

    // The dataset's rights are read now, not from the run: a later policy keeps the output's bytes and figures out.
    const { snapshotId: bound, datasetId } = (read.records.manifest as { body: { datasets: { snapshotId: string; datasetId: string }[] } }).body.datasets[0]!;
    const [policy] = await sql`select * from domain_dataset_policies where organization_id=${org} and dataset_id=${`${project}:${datasetId}`} order by version desc limit 1`;
    for (const [change, snapshotId, reason] of [[{ revoked: true }, bound, "rights_expired_revoked_or_incompatible"],
      [{}, null, "current_policy_differs_from_the_run"]] as const) {
      const next = { ...policy!.policy, ...change, id: `${policy!.policy.id}-export`, version: policy!.version + 1 };
      const row: Record<string, unknown> = { ...policy, id: `${project}:${datasetId}:${next.version}`, version: next.version, policy: next, policy_digest: await digest("data-policy", next) };
      const direct = (work: (tx: postgres.TransactionSql) => Promise<unknown>) => sql.begin(async tx => { await tx`set local session_replication_role = replica`; await work(tx); });
      await direct(tx => tx`insert into domain_dataset_policies ${tx(row)}`);
      try {
        const held = await download("reader");
        const { contents, files: kept } = await readEvidenceExport(held.bytes);
        expect(contents.members.find(member => member.role === "artifact")).toMatchObject({ inclusion: "digest_only", snapshotId, reason });
        expect([...kept.keys()].some(path => path.startsWith("artifacts/"))).toBe(false);
        expect(text(kept.get("summary.md")!)).toContain(`The output is withheld (\`${reason}\``);
        expect(text(kept.get("summary.md")!)).not.toContain("[^1]");
      } finally {
        await direct(tx => tx`delete from domain_dataset_policies where organization_id=${org} and project_id=${project} and id=${row.id as string}`);
      }
    }
  } finally {
    await sql.end();
  }
}

/** The stored digests are recomputed from the restored records, so any state but `stale` shows the evidence came back whole. */
export async function readReviews(fixture: Fixture) {
  const { sql, idOf, call, query, download, refused } = open(fixture);
  try {
    // The last export made before the restart, byte for byte, from records read again.
    const exported = await download("reader");
    const [recorded] = await sql`select payload from audit_events e join domain_evidence_reviews r on r.id::text=e.subject_id
      where e.kind='evidence.review.exported' and r.subject_id=${fixture.subject.id} order by e.created_at desc limit 1`;
    expect([exported.status, exported.headers.get("x-content-sha256")]).toEqual([200, recorded!.payload.archiveSha256]);
    await refused("reader", 403, "evidence_export_review_rejected", "research_use");
    const before = (await call("reader", query)).body;
    expect(before).toMatchObject({ subject: fixture.subject, states: { numerical_validation: "approved", scientific_evaluation: "none", research_use: "rejected", paper_use: "pending" } });
    expect(before.reviews.map((review: { scope: string; subjectDigest: string; decisions: { decision: string }[] }) =>
      [review.scope, review.subjectDigest === before.subjectDigest, review.decisions.map(row => row.decision)])).toEqual([
      ["numerical_validation", true, ["approve"]], ["research_use", true, ["approve"]], ["research_use", true, ["approve", "reject"]], ["paper_use", true, []]]);
    expect(await call("outsider", query)).toEqual({ status: 404, body: { error: "not_found" } });
    // A review opened before the restart can still be decided after it.
    const waiting = before.reviews[3];
    const decided = await call("reviewer", `/${waiting.reviewId}/decisions`, { body: { decision: "approve", reason: "Read after the restart", subjectDigest: before.subjectDigest } });
    expect(decided).toMatchObject({ status: 200, body: { state: "approved", decisions: [{ reviewerId: idOf("reviewer") }] } });
    await withChangedResult(sql, fixture.org, (await sql`select result_id from domain_evidence_reviews where id=${waiting.reviewId}`)[0]!.result_id, async () => {
      expect((await call("reader", query)).body.states).toEqual({ numerical_validation: "stale", scientific_evaluation: "none", research_use: "stale", paper_use: "stale" });
    });
    await checkDecisionChain(fixture, sql);
  } finally {
    await sql.end();
  }
}
