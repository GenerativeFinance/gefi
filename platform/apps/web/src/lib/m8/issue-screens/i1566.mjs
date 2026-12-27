// #1566 Permitted funding activities by kind of funding: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const S = (() => {
  const INSTRUMENTS = ["grant", "research_sponsorship", "task_bounty", "licensing", "loan", "equity"];
  const OPEN = ["read", "change", "review", "download", "queue"];
  const DISABLED = [
    "investor_introduction",
    "lender_introduction",
    "personalized_advice",
    "securities_placement",
    "transaction_fee",
    "order_routing",
    "escrow",
    "payment",
    "payout",
    "external_submission",
    "partner_referral",
  ];
  const ACTIONS = OPEN.concat(DISABLED),
    PAY = ["none", "fixed_service_fee", "transaction_fee"];
  const SCOPE = [
    "tenantId",
    "sellerId",
    "institutionId",
    "territory",
    "projectRole",
    "intendedUse",
    "compensation",
    "instrument",
    "action",
  ];
  const idOk = (v) => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v) && !v.endsWith("\n");
  const dayOk = (v) => {
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const [y, m, d] = v.split("-").map(Number),
      leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return m >= 1 && m <= 12 && d >= 1 && d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  };
  const only = (o, keys) =>
    !!o &&
    typeof o === "object" &&
    !Array.isArray(o) &&
    Object.keys(o).length === keys.length &&
    keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));
  const scopeOk = (o) =>
    SCOPE.slice(0, 6).every((k) => idOk(o[k])) &&
    PAY.includes(o.compensation) &&
    INSTRUMENTS.includes(o.instrument) &&
    ACTIONS.includes(o.action);
  const requestOk = (o) =>
    only(o, SCOPE.concat("mode", "dataClass", "evaluatedOn")) &&
    scopeOk(o) &&
    ["isolated_fixture", "pilot", "institutional"].includes(o.mode) &&
    ["synthetic", "customer_financial", "other"].includes(o.dataClass) &&
    dayOk(o.evaluatedOn);
  const ruleOk = (r) =>
    only(r, ["revision", "context", "effectiveFrom", "effectiveUntilExclusive", "reviewRef", "disposition"]) &&
    only(r.context, SCOPE) &&
    scopeOk(r.context) &&
    idOk(r.revision) &&
    idOk(r.reviewRef) &&
    dayOk(r.effectiveFrom) &&
    dayOk(r.effectiveUntilExclusive) &&
    ["allow_fixture_review", "block"].includes(r.disposition) &&
    r.effectiveFrom < r.effectiveUntilExclusive;
  const policyOk = (p) => Array.isArray(p) && p.length <= 1000 && p.every(ruleOk);
  const inForce = (r, day) => r.effectiveFrom <= day && day < r.effectiveUntilExclusive;
  function evaluate(req, policy) {
    const q = requestOk(req) ? req : null;
    const out = (reason, r) => ({
      outcome: reason === "isolated_review_only" ? "fixture_review_permitted" : "blocked",
      reason,
      tenantId: q ? q.tenantId : null,
      instrument: q ? q.instrument : null,
      action: q ? q.action : null,
      evaluatedOn: q ? q.evaluatedOn : null,
      policyRevision: r ? r.revision : null,
      reviewRef: r ? r.reviewRef : null,
    });
    if (!q) return out("invalid_request");
    if (DISABLED.includes(q.action) || q.compensation === "transaction_fee") return out("activity_disabled");
    if (
      q.mode !== "isolated_fixture" ||
      q.dataClass !== "synthetic" ||
      q.instrument !== "grant" ||
      q.action !== "review" ||
      q.compensation !== "none"
    )
      return out("outside_fixture_scope");
    if (!policyOk(policy)) return out("invalid_policy");
    const match = policy.filter((r) => SCOPE.every((k) => r.context[k] === q[k]));
    if (!match.length) return out("scope_not_reviewed");
    const active = match.filter((r) => inForce(r, q.evaluatedOn));
    if (!active.length) return out("scope_review_inactive");
    if (active.length > 1) return out("scope_review_conflict");
    return out(active[0].disposition === "block" ? "blocked_by_review" : "isolated_review_only", active[0]);
  }

  const TODAY = "2026-12-15",
    NOW = "2026-12-15T11:00:00Z";
  const ROLES = ["analyst", "reviewer", "owner", "administrator", "viewer"],
    COVERED = ["analyst", "reviewer", "owner"];
  const USE = {
    grant: "demo-grant-review",
    research_sponsorship: "demo-sponsorship-review",
    task_bounty: "demo-bounty-review",
    licensing: "demo-licence-review",
    loan: "demo-loan-review",
    equity: "demo-equity-review",
  };
  const ask = (instrument, action, projectRole, evaluatedOn = TODAY, more = {}) => ({
    tenantId: "northwind-analytics",
    sellerId: "gefi-demo-seller",
    institutionId: "northwind-analytics",
    territory: "US",
    projectRole,
    intendedUse: USE[instrument],
    compensation: "none",
    instrument,
    action,
    mode: "isolated_fixture",
    dataClass: "synthetic",
    evaluatedOn,
    ...more,
  });
  const row = (revision, reviewRef, instrument, role, effectiveFrom, effectiveUntilExclusive, disposition) => {
    const a = ask(instrument, "review", role),
      context = {};
    SCOPE.forEach((k) => {
      context[k] = a[k];
    });
    return { revision, context, effectiveFrom, effectiveUntilExclusive, reviewRef, disposition };
  };
  const each = (...a) => COVERED.map((role) => row(a[0], a[1], a[2], role, a[3], a[4], a[5]));
  const GRANT = (until) => each("POL-FUND-r3", "REV-FUND-0012", "grant", "2026-12-01", until, "allow_fixture_review");
  const REST = [
    ...each("POL-FUND-r2", "REV-FUND-0008", "task_bounty", "2026-09-01", "2026-12-01", "allow_fixture_review"),
    ...each("POL-FUND-r2", "REV-FUND-0008", "licensing", "2026-09-01", "2027-04-01", "allow_fixture_review"),
    ...each("POL-FUND-r3", "REV-FUND-0012", "licensing", "2026-12-01", "2027-04-01", "block"),
  ];
  const r4 = (from, disposition, instrument = "grant") => each("POL-FUND-r4", "REV-FUND-0015", instrument, from, "2027-10-01", disposition);
  const POLICY = [...GRANT("2027-04-01"), ...REST];
  const WHATIF = {
    current: POLICY,
    none: [],
    stopped: [...POLICY, ...r4(TODAY, "block")],
    replaced: [...GRANT("2026-12-16"), ...REST, ...r4("2026-12-16", "block")],
    renewed: [...POLICY, ...r4("2027-04-01", "allow_fixture_review")],
    overlap: [...POLICY, ...r4("2027-03-15", "allow_fixture_review")],
    sponsorshipYes: [...POLICY, ...r4(TODAY, "allow_fixture_review", "research_sponsorship")],
    broken: POLICY.map((r, i) => (i ? r : { ...r, counselDocument: "private text" })),
  };

  const NOT_OFFERED = ["loan", "equity"];
  function onAsk(q, policy) {
    const instrument = q.instrument,
      day = q.evaluatedOn;
    if (NOT_OFFERED.includes(instrument)) return { state: "not_offered", rows: [] };
    if (!policyOk(policy)) return { state: "unreadable", rows: [] };
    const match =
      q.mode !== "isolated_fixture" || q.dataClass !== "synthetic" ? [] : policy.filter((r) => SCOPE.every((k) => r.context[k] === q[k]));
    if (!match.length) return { state: "none", rows: [] };
    const on = match.filter((r) => inForce(r, day));
    if (on.length > 1) return { state: "conflict", rows: on };
    if (on.length) return { state: on[0].disposition === "block" ? "refused" : "allowed", rows: on };
    const ended = match.filter((r) => r.effectiveUntilExclusive <= day);
    return { state: ended.length ? "ended" : "not_started", rows: ended.length ? ended : match };
  }
  const onRecord = (instrument, role, day, policy) => onAsk(ask(instrument, "review", role, day), policy);
  const days = (q, policy) => [
    q.evaluatedOn,
    ...(policyOk(policy)
      ? [
          ...new Set(
            policy.filter((r) => SCOPE.every((k) => r.context[k] === q[k])).flatMap((r) => [r.effectiveFrom, r.effectiveUntilExclusive]),
          ),
        ]
          .filter((d) => d > q.evaluatedOn)
          .sort()
      : []),
  ];
  function ahead(q, policy) {
    const at = (d) => {
        const a = { ...q, evaluatedOn: d };
        return { from: d, ok: evaluate(a, policy).outcome !== "blocked", rec: onAsk(a, policy) };
      },
      runs = days(q, policy)
        .map(at)
        .filter((x, i, l) => !i || !(x.ok && l[i - 1].ok));
    return runs.map((x, i) => ({ ...x, to: runs[i + 1] ? before(runs[i + 1].from) : "" }));
  }
  const before = (d) => new Date(Date.parse(d + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);
  const lastDay = (r) => new Date(Date.parse(r.effectiveUntilExclusive + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);
  const daysLeft = (r, day) => Math.round((Date.parse(lastDay(r)) - Date.parse(day)) / 864e5);
  const table = (role, day, policy) =>
    INSTRUMENTS.map((i) => {
      const e = evaluate(ask(i, "review", role, day), policy);
      return { instrument: i, allowed: e.outcome !== "blocked", reason: e.reason, record: onRecord(i, role, day, policy) };
    });
  function matrix(day = TODAY, policy = POLICY) {
    const n = { checks: 0, allowed: 0, disabledChecks: 0, reasons: {} };
    ROLES.forEach((role) =>
      INSTRUMENTS.forEach((i) =>
        ACTIONS.forEach((a) => {
          const e = evaluate(ask(i, a, role, day), policy);
          n.checks++;
          if (e.outcome !== "blocked") n.allowed++;
          if (DISABLED.includes(a)) n.disabledChecks++;
          n.reasons[e.reason] = (n.reasons[e.reason] || 0) + 1;
        }),
      ),
    );
    return n;
  }

  const JOB = {
    id: "JOB-0107",
    notice: "NTC-0912",
    noticeRevision: 3,
    placedAt: "2026-12-15T10:30:00Z",
    projectRole: "analyst",
    askedOn: TODAY,
  };
  const runJob = (job, day, policy, roleNow = job.projectRole) =>
    day < job.askedOn
      ? { ran: false, reason: "before_placed" }
      : ((e) => ({ ran: e.outcome !== "blocked", reason: e.reason, evidence: e }))(evaluate(ask("grant", "review", roleNow, day), policy));

  function auditEvent(number, req, policy, by, at, where) {
    const e = evaluate(req, policy),
      known = e.instrument ? onAsk(req, policy) : { state: "none", rows: [] };
    const asked = e.instrument ? Object.fromEntries(SCOPE.concat("mode", "dataClass", "evaluatedOn").map((k) => [k, req[k]])) : null;
    return {
      number,
      at,
      by,
      where,
      asked,
      outcome: e.outcome,
      reason: e.reason,
      policyRevision: e.policyRevision,
      reviewRef: e.reviewRef,
      revisionsSeen: [...new Set(known.rows.map((r) => r.revision))].sort(),
    };
  }

  const SRQ4 = {
    id: "SRQ-0004",
    instrument: "research_sponsorship",
    territory: "US",
    projectRole: "analyst",
    intendedUse: USE.research_sponsorship,
    compensation: "none",
    by: "R. Lindqvist",
    at: "2026-12-14T15:20:00Z",
  };
  const FORM = ["instrument", "territory", "projectRole"],
    TERRITORIES = ["US", "EU"];
  const clock = (day) => (day === TODAY ? NOW : day + "T09:00:00Z");
  function requestState(r, day, policy) {
    const q = (d) => ask(r.instrument, "review", r.projectRole, d, { territory: r.territory }),
      on = (d) => onAsk(q(d), policy),
      saved = r.at.slice(0, 10),
      out = { rec: on(day), saved, then: on(saved) };
    const runs = days(q(saved), policy)
      .filter((d) => d <= day)
      .map((d) => {
        const c = on(d),
          x = c.rows[0],
          later = !!x && x.effectiveFrom > saved;
        return {
          d,
          x,
          state: c.state === "allowed" ? (later ? "answered" : "not_needed") : c.state === "refused" && later ? "answered" : "",
        };
      });
    const i = runs.map((x) => !!x.state).lastIndexOf(true);
    return i < 0
      ? { ...out, state: "waiting", by: null, ended: "" }
      : { ...out, state: runs[i].state, by: runs[i].x, ended: runs[i + 1] ? before(runs[i + 1].d) : "" };
  }
  const waitingFor = (form, list, day, policy) =>
    list.find((r) => FORM.every((k) => r[k] === form[k]) && requestState(r, day, policy).state === "waiting");
  function askReview(form, list, by, byRole, day, policy) {
    if (!COVERED.includes(byRole)) return { refused: "role" };
    if (!form || Object.keys(form).some((k) => !FORM.includes(k))) return { refused: "extra_field" };
    if (!INSTRUMENTS.includes(form.instrument)) return { refused: "instrument" };
    if (!TERRITORIES.includes(form.territory)) return { refused: "territory" };
    if (!ROLES.includes(form.projectRole)) return { refused: "project_role" };
    if (NOT_OFFERED.includes(form.instrument)) return { refused: "not_offered" };
    if (!policyOk(policy)) return { refused: "unreadable" };
    const rec = onAsk(ask(form.instrument, "review", form.projectRole, day, { territory: form.territory }), policy);
    if (rec.state === "allowed") return { refused: "already_allowed", until: lastDay(rec.rows[0]) };
    const same = waitingFor(form, list, day, policy);
    if (same) return { refused: "already_waiting", id: same.id };
    const id = "SRQ-" + String(Math.max(...list.map((r) => Number(r.id.slice(4))), 0) + 1).padStart(4, "0");
    return {
      request: {
        id,
        instrument: form.instrument,
        territory: form.territory,
        projectRole: form.projectRole,
        intendedUse: USE[form.instrument],
        compensation: "none",
        by,
        at: clock(day),
      },
    };
  }
  function takesLater(form, list, by, byRole, day, policy) {
    for (const x of ahead(ask(form.instrument, "review", form.projectRole, day, { territory: form.territory }), policy).slice(1)) {
      if (askReview(form, list, by, byRole, x.from, policy).request) return { from: x.from, to: x.to };
    }
    return null;
  }
  const outgoing = (r) => ["instrument", "territory", "projectRole", "intendedUse", "compensation"].map((k) => [k, r[k]]);

  const PARTNER = [
    "Activity and territory review",
    "Partner authorization evidence",
    "Fee and conflict disclosures",
    "Consent of the person referred",
    "Who owns complaints",
    "Smallest set of data needed",
    "How the route is suspended",
  ];
  const partner = (done, release) => ({
    documented: PARTNER.filter((x) => done.includes(x)).length,
    of: PARTNER.length,
    missing: PARTNER.filter((x) => !done.includes(x)),
    release: !!release,
    open: evaluate(ask("grant", "partner_referral", "owner"), POLICY).outcome !== "blocked",
  });

  return {
    INSTRUMENTS,
    OPEN,
    DISABLED,
    ACTIONS,
    SCOPE,
    ROLES,
    COVERED,
    TODAY,
    NOW,
    POLICY,
    WHATIF,
    JOB,
    SRQ4,
    TERRITORIES,
    PARTNER,
    ask,
    evaluate,
    onAsk,
    onRecord,
    ahead,
    requestState,
    waitingFor,
    takesLater,
    clock,
    lastDay,
    daysLeft,
    table,
    matrix,
    runJob,
    auditEvent,
    askReview,
    outgoing,
    partner,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v })),
  D = (d) => {
    const [y, m, x] = d.split("-").map(Number);
    return x + " " + MO[m - 1] + " " + d.slice(0, 4);
  },
  LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  PL = (n, o, t) => n + " " + (n === 1 ? o : t),
  cap = (t) => t[0].toUpperCase() + t.slice(1);
const WHO = {
    RL: ["R. Lindqvist", "analyst"],
    MH: ["M. Haddad", "reviewer"],
    AO: ["A. Okafor", "owner"],
    AD: ["Administrator (test role)", "administrator"],
    JP: ["J. Park", "viewer"],
  },
  RN = { analyst: "analyst", reviewer: "reviewer", owner: "owner", administrator: "administrator", viewer: "read-only" };
const KN = {
  grant: "Research grant",
  research_sponsorship: "Corporate R&D sponsorship",
  task_bounty: "Task bounty",
  licensing: "Licensing",
  loan: "Loan",
  equity: "Equity",
};
const AN = {
  review: "review a demo notice",
  read: "open other funding records",
  change: "change",
  download: "download",
  queue: "put in a queue",
  investor_introduction: "introduce an investor",
  lender_introduction: "introduce a lender",
  personalized_advice: "personal advice",
  securities_placement: "place securities",
  transaction_fee: "charge a fee on a deal",
  order_routing: "route an order",
  escrow: "hold money in escrow",
  payment: "pay",
  payout: "pay out",
  external_submission: "submit outside GeFi",
  partner_referral: "refer to a partner",
};
const UN = {
    grant: "Review of a demo notice",
    research_sponsorship: "Review of a demo sponsorship",
    task_bounty: "Review of a demo bounty",
    licensing: "Review of a demo licence",
    loan: "Review of a demo loan",
    equity: "Review of a demo equity case",
  },
  TN = { US: "United States", EU: "European Union" };
const PN = {
  current: "as recorded",
  none: "no policy records",
  stopped: "r4 refuses from 15 Dec 2026 while r3 is still open",
  replaced: "r3 closed on 15 Dec 2026, r4 refuses from 16 Dec 2026",
  renewed: "r4 allows from 1 Apr 2027, after r3 ends",
  overlap: "r4 allows from 15 Mar 2027, before r3 ends",
  sponsorshipYes: "r4 says yes to sponsorship from 15 Dec 2026",
  broken: "one entry cannot be read",
};
const XC = {
  "": {},
  org: { tenantId: "other-organisation" },
  inst: { institutionId: "northwind-field-research" },
  sell: { sellerId: "other-seller" },
  eu: { territory: "EU" },
  use: { intendedUse: "other-use" },
  fee: { compensation: "fixed_service_fee" },
  deal: { compensation: "transaction_fee" },
  pilot: { mode: "pilot" },
  norm: { mode: "institutional" },
  real: { dataClass: "customer_financial" },
  proj: { project: "PRJ-023" },
};
const JD = ["2026-12-15", "2026-12-16", "2027-03-14", "2027-03-15", "2027-03-31", "2027-04-01"],
  STAMP = (t) => D(t.slice(0, 10)) + ", " + t.slice(11, 16) + " UTC" + (t.slice(0, 10) > S.TODAY ? " (simulated)" : "");
const rv = (r) => {
    const x = (r.revision || r).slice(9);
    return x === "r4" ? "r4 (what-if)" : x;
  },
  says = (r) => (r.disposition === "block" ? "refuses" : "allows"),
  edge = (l, k, f) => l.reduce((a, b) => (f(b[k], a[k]) ? b : a)),
  lastOf = (l) => edge(l, "effectiveUntilExclusive", (a, b) => a > b);
// two decisions in one phrase, one place for every card
const both = (l) =>
  l[0].disposition === l[1].disposition
    ? rv(l[0]) + " and " + rv(l[1]) + " both " + (l[0].disposition === "block" ? "refuse" : "allow")
    : rv(l[0]) + " " + says(l[0]) + ", " + rv(l[1]) + " " + says(l[1]);
// the one reason function: a = short, b = full sentence. Headline, table, checker, job and record all use it.
const why = (q, P) => {
  const e = S.evaluate(q, P),
    r = e.reason,
    c = e.instrument ? S.onAsk(q, P) : { state: "none", rows: [] },
    R = c.rows,
    o = (a, b) => ({ ok: e.outcome !== "blocked", r, e, a, b });
  if (r === "invalid_request")
    return o(
      "request not valid",
      q.project
        ? "The request carries a project name. The rule accepts fixed fields only, so nothing in it was read further."
        : "The date is missing or does not exist.",
    );
  if (r === "activity_disabled")
    return S.DISABLED.includes(q.action)
      ? o(
          "switched off for everyone",
          "“" + cap(AN[q.action]) + "” is switched off for every role, administrators included. No policy decision can open it.",
        )
      : o("switched off for everyone", "A fee on the deal is switched off for every role, whatever the action.");
  if (r === "outside_fixture_scope") {
    const w = [
      q.instrument !== "grant" ? "only a research grant can be tested" : "",
      q.action !== "review" ? "only reviewing a demo notice can be tested" : "",
      q.mode === "pilot"
        ? "funding is not part of the staging pilot"
        : q.mode !== "isolated_fixture"
          ? "normal use is not open, only an isolated test"
          : "",
      q.dataClass !== "synthetic"
        ? "real financial records stay blocked until the security review for real customer data records a go"
        : "",
      q.compensation !== "none" ? "a review may not be paid for" : "",
    ].filter(Boolean);
    return o("outside what may be tested", cap(LST(w)) + ".");
  }
  if (r === "invalid_policy")
    return o(
      "policy records cannot be read",
      "One policy entry has a field that is not allowed, so no entry is used. The content of that field is not shown.",
    );
  if (r === "scope_not_reviewed") {
    if (!P.length) return o("no decision", "No policy decision is recorded.");
    const w =
      q.tenantId !== "northwind-analytics"
        ? "organisation"
        : q.institutionId !== "northwind-analytics"
          ? "institution"
          : q.sellerId !== "gefi-demo-seller"
            ? "seller"
            : q.territory !== "US"
              ? "territory"
              : q.intendedUse !== S.ask(q.instrument, q.action, q.projectRole).intendedUse
                ? "use"
                : "role";
    return o(
      "no decision covers this " + w,
      q.institutionId === "northwind-field-research" && w === "institution"
        ? "Northwind Field Research, Inc. (demo) is a separate legal entity, and POL-FUND does not cover it. It needs its own approved policy."
        : w === "role"
          ? "No decision covers the " + RN[q.projectRole] + " role. The records name analyst, reviewer and owner only."
          : "No decision covers this " + w + ". A decision counts only for the exact values it names.",
    );
  }
  if (r === "scope_review_inactive") {
    if (c.state === "ended") {
      const d = D(S.lastDay(lastOf(R)));
      return o("decision ended " + d, "The decision ended. Its last day was " + d + ".");
    }
    const f = edge(R, "effectiveFrom", (a, b) => a < b);
    return o("decision starts " + D(f.effectiveFrom), "The decision starts on " + D(f.effectiveFrom) + ".");
  }
  if (r === "scope_review_conflict")
    return o("two decisions conflict", "Two decisions apply on this day: " + both(R) + ". Two at once mean no, even when they agree.");
  if (r === "blocked_by_review")
    return o("refused by " + rv(R[0]), "POL-FUND " + rv(R[0]) + " refuses it, review reference " + R[0].reviewRef + ".");
  return o(
    "allowed by " + rv(R[0]),
    "POL-FUND " +
      rv(R[0]) +
      " (demo), review reference " +
      R[0].reviewRef +
      ", first day " +
      D(R[0].effectiveFrom) +
      ", last day " +
      D(S.lastDay(R[0])) +
      ".",
  );
};
const add = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10),
  GO = (role, day, pol) => S.ahead(S.ask("grant", "review", role, day), S.WHATIF[pol]);
// last day in a row on which the review stays allowed, and the next time it is allowed after a blocked stretch
const until = (role, day, pol) => {
    const a = GO(role, day, pol)[0];
    return a.ok ? a.to : "";
  },
  again_ = (role, day, pol) => {
    const a = GO(role, day, pol),
      i = a.findIndex((x) => !x.ok),
      j = a.findIndex((x, n) => n > i && x.ok);
    return i < 0 || j < 0 ? null : { b: a[i], y: a[j], end: add(a[j].from, -1) };
  };
const SPAN = (a, b) =>
  a === b
    ? "on " + D(a)
    : "from " +
      (a.slice(0, 7) === b.slice(0, 7) ? +a.slice(8) : a.slice(0, 4) === b.slice(0, 4) ? D(a).slice(0, -5) : D(a)) +
      " to " +
      D(b);
// one sentence for a blocked stretch that ends by itself: headline, grant row, saved request and refusal all use it
const GAP = (role, day, pol) => {
  const g = again_(role, day, pol);
  if (!g) return "";
  const c = g.b.rec.state === "conflict";
  return (
    "Blocked" +
    (c ? " by a conflict " : " ") +
    (g.b.from === day ? "until " + D(g.end) : SPAN(g.b.from, g.end)) +
    ". From " +
    D(g.y.from) +
    " " +
    rv(g.y.rec.rows[0]) +
    " allows it" +
    (c ? ", unless product counsel closes one of the two decisions earlier" : "") +
    ". "
  );
};
// the decisions that carry the review from this day to the last allowed day, and what happens on the day after
const parts = (role, day, pol) => {
  const u = until(role, day, pol),
    o = [];
  let d = day;
  while (u && d <= u) {
    const r = S.onRecord("grant", role, d, S.WHATIF[pol]).rows[0],
      l = S.lastDay(r),
      e = l < u ? l : u;
    o.push([rv(r), e]);
    d = add(e, 1);
  }
  return o;
};
const after = (role, day, pol) => {
  const d = add(until(role, day, pol), 1),
    c = S.onRecord("grant", role, d, S.WHATIF[pol]);
  return {
    d,
    c,
    t:
      GAP(role, day, pol) ||
      (c.state === "conflict"
        ? "From " + D(d) + " two decisions conflict. "
        : c.state === "refused"
          ? "From " + D(d) + " " + rv(c.rows[0]) + " refuses it. "
          : ""),
  };
};
// what has to change, from what the records say
const need = (i, c, role, day, pol) => {
  const gap = i === "grant" && c.state === "conflict" && GAP(role, day, pol);
  if (gap) return gap.trim();
  if (c.state === "refused") return "Product counsel has to close " + rv(c.rows[0]) + " and record a new decision that says yes.";
  if (c.state !== "conflict") return i === "grant" ? "A new decision for this role that says yes." : "A new decision.";
  const n = c.rows.filter((r) => r.disposition === "block");
  return (
    "Product counsel has to close one of the two decisions." +
    (i === "grant" && n.length === 1 ? " The review comes back only if that is " + rv(n[0]) + "." : "")
  );
};
// every value of a request in words: [label, value, differs from the usual one]. Checker, record and log all use it.
const PARTS = (q) => {
  const d = S.ask(q.instrument, q.action, q.projectRole),
    w = (k, a, b) => [k, q[a] === d[a] ? b[0] : b[1][q[a]] || b[1], q[a] !== d[a]];
  return [
    w("Organisation", "tenantId", ["Northwind Analytics (demo)", "Another organisation"]),
    w("Institution", "institutionId", ["Northwind Analytics (demo)", "Northwind Field Research, Inc. (demo)"]),
    w("Seller", "sellerId", ["GeFi demo seller", "Another seller"]),
    w("Territory", "territory", ["United States", "European Union"]),
    w("Use", "intendedUse", [UN[q.instrument], "Another use"]),
    w("Pay", "compensation", ["None", { fixed_service_fee: "A fixed service fee", transaction_fee: "A fee on the deal" }]),
    w("Setting", "mode", ["Isolated test", { pilot: "Staging pilot", institutional: "Normal use, outside a test" }]),
    w("Data", "dataClass", ["Demo data", "Real financial records"]),
  ];
};
const ASKED = (q) => {
  if (!q) return "Not kept, because the request was not valid: it carried a field that is not allowed";
  const p = PARTS(q);
  return (
    KN[q.instrument] +
    ": " +
    AN[q.action] +
    ". Role " +
    RN[q.projectRole] +
    ", " +
    p[0][1] +
    ", " +
    p[3][1] +
    ", " +
    D(q.evaluatedOn) +
    "." +
    p
      .filter((x, i) => x[2] && i && i !== 3)
      .map((x) => " " + x[0] + ": " + x[1] + ".")
      .join("")
  );
};
const PER = (id, r) => WHO[id][0] + (id === "AD" ? "" : ", " + RN[r || WHO[id][1]]);
const mkLine = (n, q, P, by, at, where, to) => {
  const ev = S.auditEvent(n, q, P, by, at, where);
  return { ev, a: why(q, P).a, by: to && ev.asked ? "Tested by " + by + ", for " + to : by };
};
const SEED = () => [
  mkLine(1, S.ask("grant", "review", "analyst"), S.POLICY, "R. Lindqvist", "2026-12-15T10:30:00Z", "JOB-0107 placed"),
  mkLine(2, S.ask("grant", "payment", "administrator"), S.POLICY, "Administrator (test role)", "2026-12-15T10:40:00Z", "Direct request"),
  mkLine(3, S.ask("licensing", "review", "analyst"), S.POLICY, "R. Lindqvist", "2026-12-15T10:42:00Z", "Direct request"),
];
const CLOSE = "2027-02-26";

const START = () => ({
  who: "RL",
  day: S.TODAY,
  pol: "current",
  nt: false,
  cW: "RL",
  cK: "research_sponsorship",
  cA: "review",
  cD: S.TODAY,
  cX: "",
  jD: "2027-04-01",
  jP: "current",
  jR: "analyst",
  rl: SEED(),
  rA: false,
  fK: "task_bounty",
  fT: "US",
  fR: "analyst",
  eK: "",
  eT: "",
  eR: "",
  rq: "",
  list: [{ ...S.SRQ4 }],
  mg: null,
  log: [],
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }
  renderVals() {
    const s = this.state;

    const base = this.base();

    const set = (o) => this.setState(o),
      foc = (id) =>
        setTimeout(() => {
          const e = this.root && this.root.querySelector('[id="' + id + '"]');
          if (e) e.focus();
        }, 80);
    const act = (t, o) => set(Object.assign({ log: [...(s.log || []), { t }] }, o || {}));
    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const [nm, role] = WHO[s.who],
      P = S.WHATIF[s.pol],
      g0 = S.onRecord("grant", role, s.day, P),
      see = s.who !== "JP",
      neu = !see || ["denied", "loading"].includes(s.tab),
      NW = S.clock(s.day),
      one = (f) => (e) => {
        if (e && e.detail > 1) return;
        f();
      }; // the second half of a double click is not a second action
    if (!see) base.is = { primary: true }; // J. Park: every tab shows only the denied card
    const E0 = { eK: "", eT: "", eR: "", mg: null },
      now = why(S.ask("grant", "review", role, s.day), P),
      u = until(role, s.day, s.pol),
      okW = S.COVERED.filter((x) => until(x, s.day, s.pol)).map((x) => Object.values(WHO).find((y) => y[1] === x)[0]),
      COV = "R. Lindqvist, M. Haddad or A. Okafor";
    const say = (k, t, o, lt) => {
      const l = lt || t,
        x = { ...E0, mg: { k, t }, ...(o || {}) };
      act(l, x);
      foc("m" + k + "1566");
    };
    // a refusal of a save changes nothing but its message and is listed once
    const no = (k, t, e) => {
      const l = "Refused, " + nm + ": " + t,
        x = { ...E0, mg: t && k ? { k, t } : null, ...(e || {}) };
      if ((s.log || []).some((y) => y.t === l)) set(x);
      else act(l, x);
    };
    const wi = (p) => (p === "current" ? "" : p === "none" ? ", test records" : ", what-if records");
    const rec = (q, pl, where, to) => [...s.rl, mkLine(s.rl.length + 1, q, S.WHATIF[pl], nm, NW, where + wi(pl), to)],
      num = s.rl.length + 1;
    // the notice
    const openN = one(() => {
      const rl = rec(S.ask("grant", "review", role, s.day), s.pol, "Page");
      if (now.ok) {
        act("Check " + num + ": " + nm + " opened NTC-0912. Allowed.", { ...E0, rl, nt: true });
        foc("nt1566");
        return;
      }
      say(
        "N",
        "Check " +
          num +
          ": the notice stays closed. " +
          now.b +
          (okW.length ? " " + LST(okW).replace(" and ", " or ") + " can open it." : ""),
        { rl, nt: false },
        "Check " + num + ": " + nm + " could not open NTC-0912, " + now.a + ".",
      );
    });
    // demo conditions: any change ends what was opened under the earlier check
    const cond = (o, what) => {
      const n = { ...s, ...o },
        r2 = WHO[n.who][1],
        v = why(S.ask("grant", "review", r2, n.day), S.WHATIF[n.pol]),
        late = (x) => x.at.slice(0, 10) > n.day,
        gone = s.list.filter(late),
        goL = s.rl.filter((x) => late(x.ev)),
        gN = [...gone.map((r) => r.id), ...goL.map((x) => "check " + x.ev.number)];
      act(
        "Demo condition: " +
          what +
          "." +
          (gN.length ? " Removed, because " + (gN.length === 1 ? "it is" : "they are") + " dated later: " + LST(gN) + "." : ""),
        {
          ...E0,
          ...o,
          nt: false,
          rl: s.rl.filter((x) => !goL.includes(x)),
          list: s.list.filter((r) => !gone.includes(r)),
          rq: gone.some((r) => r.id === s.rq) ? "" : s.rq,
          mg: s.nt
            ? {
                k: "N",
                t:
                  cap(what) +
                  ", so the notice was closed. " +
                  (v.ok ? "Open it again to run a new check." : "It cannot be opened now: " + v.a + "."),
              }
            : null,
        },
      );
    };
    const again = one(() => {
      const q = S.ask("grant", "review", role, s.day),
        v = why(q, S.POLICY),
        rl = [...s.rl, mkLine(num, q, S.POLICY, nm, NW, "Page")];
      say(
        "N",
        "The records were read again. All " +
          S.POLICY.length +
          " entries are valid. Check " +
          num +
          ": " +
          (v.ok ? "reviewing a demo notice is allowed." : "blocked, " + v.a + "."),
        { pol: "current", rl, nt: false },
      );
    });
    // words for one kind of funding
    const ROL = role === "viewer" ? "read-only" : role,
      ON = (r) => {
        const w = S.waitingFor({ instrument: r, territory: "US", projectRole: role }, s.list, s.day, P);
        return w ? w.id : "";
      },
      canAsk = (i) => !!S.askReview({ instrument: i, territory: "US", projectRole: role }, s.list, nm, role, s.day, P).request;
    const CV = (() => {
        const g = parts(role, s.day, s.pol);
        return !g.length
          ? ""
          : g.length === 1
            ? "POL-FUND " + g[0][0] + " (demo) covers the " + role + " role. The review stays allowed until " + D(u) + "."
            : "POL-FUND " +
              g
                .map((x, i) => (i ? "then " : "") + x[0] + (i ? "" : " (demo) covers the " + role + " role") + " until " + D(x[1]))
                .join(", ") +
              ".";
      })(),
      af = u ? after(role, s.day, s.pol) : null,
      gN = need("grant", g0, role, s.day, s.pol);
    const kinds = S.table(role, s.day, P).map(({ instrument: i, allowed, record: c }) => {
      const w = ON(i),
        off = c.state === "not_offered",
        wt = w ? w + " is saved and waits for product counsel." : "",
        nd = ["conflict", "refused"].includes(c.state) ? need(i, c, role, s.day, s.pol) + (wt ? " " + wt : "") : wt || need(i, c);
      const W =
        i === "grant"
          ? allowed
            ? "You may review a demo notice. " + CV
            : now.b
          : off
            ? "GeFi does not offer " + (i === "loan" ? "loans." : "equity.")
            : c.state === "none"
              ? P.length
                ? S.COVERED.includes(role)
                  ? "No decision is recorded."
                  : "No decision for the " + ROL + " role."
                : "No policy decision is recorded."
              : c.state === "conflict"
                ? "Two decisions conflict: " + both(c.rows) + ". A conflict means no."
                : c.state === "ended"
                  ? "The decision ended on " + D(S.lastDay(lastOf(c.rows))) + "."
                  : c.state === "unreadable"
                    ? "The policy records cannot be read."
                    : c.state === "allowed"
                      ? rv(c.rows[0]) + " says yes, but only a grant is released for testing."
                      : "POL-FUND " + rv(c.rows[0]) + " refuses it.";
      const X = off
        ? "Nothing here. No review is planned."
        : i === "grant"
          ? allowed
            ? af.c.state === "conflict" && again_(role, s.day, s.pol)
              ? af.t.trim()
              : af.t
                ? af.t + need(i, af.c)
                : "Nothing until " +
                  D(u) +
                  ". A renewal must start on " +
                  D(af.d) +
                  ". This demo takes a request for it only from that day, so a gap follows unless product counsel decides first."
            : c.state === "unreadable"
              ? "Read the policy records again, above."
              : nd
          : c.state === "allowed"
            ? "A separate release. The decision alone opens nothing."
            : c.state === "unreadable"
              ? "The records must be readable first." + (wt ? " " + wt : "")
              : nd;
      return {
        t: KN[i],
        a: allowed ? "Allowed" : off ? "Not offered" : "Blocked",
        c: allowed ? "var(--prit)" : off ? "var(--mu)" : "var(--wa)",
        w: W,
        n: X,
        q: canAsk(i) && c.state !== "unreadable",
        al: "Ask for a review: " + KN[i],
        go: () => {
          set({ ...E0, fK: i, fT: "US", fR: role });
          foc("fk1566");
        },
        off,
        ok: allowed,
      };
    });
    const nOk = kinds.filter((x) => x.ok).length,
      nOff = kinds.filter((x) => x.off).length,
      nBl = 6 - nOk - nOff;
    const HT = now.ok
      ? "You may review a demo grant notice. Nothing else is allowed."
      : role === "administrator" && now.r === "scope_not_reviewed" && P.length
        ? "Nothing. Administrators are refused too."
        : "Nothing is allowed " + (s.day === S.TODAY ? "today" : "on " + D(s.day)) + ".";
    const HP = now.ok
      ? "Why: " + CV + " " + af.t + "The review covers demo data only: real financial records and the staging pilot stay blocked."
      : "Why: " +
        now.b +
        (now.r === "scope_not_reviewed" && P.length ? " Being an administrator gives no right to any kind of funding." : "");
    const wG = ON("grant"),
      NX =
        "Next step: " +
        (now.ok
          ? "review NTC-0912 below." +
            (ON("research_sponsorship") ? " " + ON("research_sponsorship") + ", about sponsorship, waits for product counsel." : "")
          : now.r === "invalid_policy"
            ? "read the policy records again. Until they are valid, everything stays blocked."
            : now.r === "scope_review_conflict"
              ? (again_(role, s.day, s.pol) ? (wG ? "wait. " : "wait, or ask for an earlier decision below. ") + gN : "p" + gN.slice(1)) +
                (wG ? " " + wG + " waits for product counsel." : "") +
                " No counsel is named yet."
              : !S.COVERED.includes(role)
                ? okW.length
                  ? LST(okW).replace(" and ", " or ") + " can review the notice."
                  : wG
                    ? wG + " waits for product counsel. Nothing opens meanwhile."
                    : COV + " can ask for a review."
                : (wG
                    ? wG + " waits for product counsel. Nothing opens meanwhile."
                    : "ask for a review of research grants below. Asking opens nothing by itself.") +
                  (g0.state === "refused" ? " " + gN : ""));
    const daysTo = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5),
      gl = g0.state === "ended" ? S.lastDay(lastOf(g0.rows)) : "";
    const k2 =
      g0.state === "allowed"
        ? [
            rv(g0.rows[0]),
            "since " +
              D(g0.rows[0].effectiveFrom) +
              ", " +
              g0.rows[0].reviewRef +
              parts(role, s.day, s.pol)
                .slice(1)
                .map((x) => ". Then " + x[0])
                .join(""),
          ]
        : g0.state === "conflict"
          ? [g0.rows.map(rv).join(" and "), "in conflict, so nothing is allowed"]
          : g0.state === "ended"
            ? [rv(lastOf(g0.rows)) + ", ended", lastOf(g0.rows).reviewRef]
            : g0.state === "refused"
              ? [rv(g0.rows[0]), "refuses, " + g0.rows[0].reviewRef]
              : g0.state === "unreadable"
                ? ["Not readable", "one entry has a field that is not allowed"]
                : ["None", P.length ? "no decision for this role" : "no policy records"];
    const lf = u ? daysTo(s.day, u) : 0,
      kA = again_(role, s.day, s.pol),
      kS = kA ? ". Allowed again " + SPAN(kA.y.from, kA.y.to) : "",
      k3 = u
        ? [D(u), (lf ? PL(lf, "day", "days") + " left" : "today is the last day") + kS]
        : gl
          ? [D(gl), "passed " + PL(daysTo(gl, s.day), "day", "days") + " ago"]
          : ["None", "nothing is allowed " + (s.day === S.TODAY ? "today" : "on this day") + kS];
    // checker
    const cr = WHO[s.cW][1],
      q0 = S.ask(s.cK, s.cA, cr, s.cD, XC[s.cX]),
      cv = why(q0, P),
      oD = S.evaluate(S.ask("grant", "review", "analyst", s.cD), []).reason !== "invalid_request",
      eC = oD ? "" : "Enter a full date that exists, such as 15 Dec 2026.",
      OR = [
        "invalid_request",
        "activity_disabled",
        "outside_fixture_scope",
        "invalid_policy",
        "scope_not_reviewed",
        "scope_review_inactive",
        "scope_review_conflict",
        "blocked_by_review",
      ],
      at = cv.ok ? 8 : OR.indexOf(cv.r);
    const PT = [
      "The request is complete and has no extra field",
      "The action is not switched off for everyone",
      "It is a test review of a demo grant notice, unpaid",
      "The policy records can be read",
      "A decision covers exactly these values",
      "That decision is in force on the date",
      "Only one decision is in force",
      "That decision says yes",
    ];
    const path = PT.map((t, i) => ({
      i: i + 1,
      t,
      r: i < at ? "Yes" : i === at ? "No" : "Not reached",
      c: i < at ? "var(--prit)" : i === at ? "var(--wa)" : "var(--mu)",
      f: i > at ? "var(--mu)" : "var(--tx)",
      o: i === at ? "2px solid var(--wa)" : "none",
    }));
    const cp = (o) => set({ ...o, mg: null }),
      lead =
        cv.r === "outside_fixture_scope"
          ? ((c) =>
              c.state === "ended"
                ? " The policy records also say: decision ended " + D(S.lastDay(lastOf(c.rows))) + "."
                : c.state === "conflict"
                  ? " The policy records also say: " + both(c.rows) + "."
                  : c.state === "none"
                    ? " The policy records hold no decision for exactly these values."
                    : c.state === "allowed"
                      ? " The policy records say yes, but that alone opens nothing."
                      : "")(S.onAsk(q0, P))
          : "";
    const recC = one(() => {
      const to = s.cW === s.who ? "" : PER(s.cW);
      if (!oD) {
        foc("cd1566");
        return;
      }
      say(
        "C",
        "Check " + num + " recorded: " + (cv.ok ? "" : "blocked, ") + cv.a + ".",
        { rl: rec(q0, s.pol, "Direct request", to) },
        "Check " +
          num +
          ": direct request" +
          wi(s.pol) +
          ", tested by " +
          nm +
          (cv.r === "invalid_request" ? ". The request was not valid. " : (to ? ", for " + to : "") + ". " + ASKED(q0) + " ") +
          cap((cv.ok ? "" : "blocked, ") + cv.a) +
          ".",
      );
    });
    // waiting job
    const JP_ = S.WHATIF[s.jP],
      jrun = (d) => S.runJob(S.JOB, d, JP_, s.jR),
      jv = why(S.ask("grant", "review", s.jR, s.jD), JP_),
      jr = jrun(s.jD),
      j0 = why(S.ask("grant", "review", "analyst", S.JOB.askedOn), S.POLICY);
    const jto = s.who === "RL" && s.jR === "analyst" ? "" : "R. Lindqvist as " + RN[s.jR],
      recJ = one(() =>
        say(
          "J",
          "What-if check " +
            num +
            " recorded: " +
            (jr.ran ? "the job would run" : "the job would be stopped") +
            ", " +
            jv.a +
            ". JOB-0107 itself has not run and still waits.",
          { rl: rec(S.ask("grant", "review", s.jR, s.jD), s.jP, "JOB-0107, what-if run", jto) },
          "What-if check " +
            num +
            ", tested by " +
            nm +
            ": JOB-0107 for R. Lindqvist as " +
            RN[s.jR] +
            " on " +
            D(s.jD) +
            wi(s.jP) +
            " " +
            (jr.ran ? "would run" : "would be stopped") +
            ", " +
            jv.a +
            ".",
        ),
      );
    // request
    const save = one(() => {
      const r = S.askReview({ instrument: s.fK, territory: s.fT, projectRole: s.fR }, s.list, nm, role, s.day, P),
        f = r.refused,
        N_ = KN[s.fK] || "";
      if (!f) {
        const x = r.request;
        say(
          "R",
          x.id +
            " is saved in this demo" +
            (s.day === S.TODAY ? "" : ", dated " + STAMP(x.at)) +
            ". It is not sent. It asks a question and opens nothing.",
          { list: [...s.list, x], rq: x.id },
          nm + " saved " + x.id + ": " + KN[x.instrument] + ", " + TN[x.territory] + ", " + RN[x.projectRole] + ". Not sent.",
        );
        return;
      }
      if (f === "role") {
        no("R", "The administrator role cannot ask for a review here. " + COV + " can.");
        foc("mR1566");
        return;
      }
      const bad = {
        instrument: ["eK", "fk", "Choose one of the six kinds of funding."],
        territory: ["eT", "ft", "Choose United States or European Union."],
        project_role: ["eR", "fr", "Choose the role the decision should cover."],
        not_offered: ["eK", "fk", N_ + " funding is not offered, so no review is planned. Choose one of the first four kinds."],
      }[f];
      if (bad) {
        no("", bad[2], { [bad[0]]: bad[2] });
        foc(bad[1] + "1566");
        return;
      }
      if (f === "unreadable") {
        no(
          "R",
          "Not saved. The policy records cannot be read, so nobody can tell whether a review is needed. Use “Read the policy records again” at the top, then save.",
        );
        foc("mR1566");
        return;
      }
      if (f === "already_allowed") {
        const yes = s.fK === "grant",
          n = yes && after(s.fR, s.day, s.pol),
          l =
            yes &&
            again_(s.fR, s.day, s.pol) &&
            S.takesLater({ instrument: s.fK, territory: s.fT, projectRole: s.fR }, s.list, nm, role, s.day, P);
        no(
          "R",
          yes
            ? "Not saved. Reviewing a demo grant notice is still allowed for the " +
                RN[s.fR] +
                " role until " +
                D(until(s.fR, s.day, s.pol)) +
                ". " +
                n.t +
                (l
                  ? "The next time this demo takes a request is " + SPAN(l.from, l.to) + "."
                  : "This demo takes a request only from " +
                    D(n.d) +
                    ". From that day the review is blocked until product counsel decides, unless they decide earlier.")
            : "The policy records already say yes until " +
                D(r.until) +
                " (what-if). What is missing is a separate release, not another review.",
        );
        foc("mR1566");
        return;
      }
      no(
        "R",
        f === "already_waiting"
          ? r.id + " already asks exactly this and waits for product counsel. Nothing was saved twice."
          : "This request cannot be saved.",
        { rq: r.id || s.rq },
      );
      foc("mR1566");
    });
    const mk = (a, f) => (e) => set({ [a]: e.target.value, [f]: "", mg: null }),
      NC = "Not chosen",
      tr = { US: "United States", EU: "European Union" };
    const five = (r) =>
      kv(
        S.outgoing(r).map(([a, b]) => [
          {
            instrument: "Kind of funding",
            territory: "Territory",
            projectRole: "Role",
            intendedUse: "Use, set by GeFi",
            compensation: "Pay, set by GeFi",
          }[a],
          a === "instrument"
            ? KN[b] || NC
            : a === "territory"
              ? tr[b] || NC
              : a === "projectRole"
                ? RN[b]
                  ? cap(RN[b])
                  : NC
                : a === "intendedUse"
                  ? UN[r.instrument] || "Follows from the kind"
                  : "None",
        ]),
      );
    // record
    const lines = [...s.rl].reverse().map(({ ev, a, by }) => ({
      n: "Check " + ev.number + ", " + STAMP(ev.at) + ". " + ev.where,
      b: by,
      q: ASKED(ev.asked),
      a: ev.outcome === "blocked" ? "Blocked, " + a : cap(a),
      d:
        (ev.policyRevision ? rv(ev.policyRevision) + ", " + ev.reviewRef + ". " : "Empty. ") +
        "Seen: " +
        (ev.revisionsSeen.length ? LST(ev.revisionsSeen.map(rv)) : "none"),
    }));
    const M = S.matrix(s.day, P),
      mrows = S.ROLES.map((r) => {
        let y = 0,
          n = 0,
          z = 0,
          f = 0;
        S.INSTRUMENTS.forEach((i) =>
          S.ACTIONS.forEach((a) => {
            const b = S.evaluate(S.ask(i, a, r, s.day), P).outcome === "blocked";
            n++;
            if (!b) y++;
            if (S.DISABLED.includes(a)) {
              z++;
              if (b) f++;
            }
          }),
        );
        return { a: cap(RN[r]), b: y + " of " + n, c: f + " of " + z, f, z };
      }),
      ref = mrows.reduce((t, x) => t + x.f, 0);
    const pa = S.partner([], false),
      pb = S.partner(S.PARTNER, true),
      rdL = s.day <= CLOSE;

    const out = Object.assign(
      base,
      {
        hdP: !["denied", "loading"].includes(s.tab),
        rootRef: this.rootRef,
        wfO: !!s.wf,
        wfX: s.wf ? "true" : "false",
        wfF: () => set({ wf: !s.wf }),
        reset: () => set(Object.assign({ wf: false }, START())),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        h1T: neu ? "Funding" : "Permitted funding activities",
        h1P: neu
          ? "In this demo it is 15 Dec 2026, 11:00 UTC. All data is fictional."
          : nm +
            ", " +
            (s.who === "AO" ? "treasurer and owner" : ROL) +
            " at Northwind Analytics (demo), in PRJ-023 Coastal Flood Study (demo). In this demo it is 15 Dec 2026, 11:00 UTC. All data is fictional.",
        hdP: !neu,
        see,
        shut: !see,
        prm: s.tab === "primary",
        k1l: s.who === "AD" ? "Allowed for administrators" : "Allowed for you",
        k1: nOk + " of 6 kinds",
        k1s: nOk ? "review a demo grant notice, nothing else" : "nothing, as " + ROL,
        k2: k2[0],
        k2s: k2[1],
        k3: k3[0],
        k3s: k3[1],
        k4: S.DISABLED.length + " actions",
        k4s: "for every role, administrators included",
        cx: [
          s.day === S.TODAY ? "" : "Simulated date: " + D(s.day) + ".",
          s.pol === "current"
            ? ""
            : (["none", "broken"].includes(s.pol) ? "Test records: " : "What-if records: ") +
              PN[s.pol] +
              ". This is not the recorded state.",
        ]
          .filter(Boolean)
          .join(" "),
        cxO: s.day !== S.TODAY || s.pol !== "current",
        hT: HT,
        hP: HP,
        hK: g0.rows.length
          ? (g0.rows.length > 1 ? "The decisions name" : "The decision names") +
            " Northwind Analytics (demo). The project’s own company, Northwind Field Research, Inc. (demo), is a separate legal entity. This policy does not cover it: it needs its own approved policy."
          : "",
        nx: NX,
        openN,
        okN: now.ok,
        noN: !now.ok,
        brk: s.pol === "broken",
        again,
        youR: s.who === "AD" ? "as administrator" : "as " + role,
        g5: S.OPEN.slice()
          .sort((a, b) => (b === "review") - (a === "review"))
          .map((a) => {
            const v = why(S.ask("grant", a, role, s.day), P);
            return {
              t:
                a === "review"
                  ? "Review a demo notice"
                  : a === "read"
                    ? "Open other funding records"
                    : a === "queue"
                      ? "Put work in a queue"
                      : cap(a) + " a funding record",
              r: v.ok ? "Allowed" : "Blocked",
              c: v.ok ? "var(--prit)" : "var(--wa)",
            };
          }),
        nt: s.nt && now.ok,
        closeN: one(() => {
          act("Closed the notice.", { nt: false, mg: null });
          foc("op1566");
        }),
        nd1: kv([
          ["Issuer", "Regional Resilience Fund (demo), United States"],
          ["Award", "USD 50,000 to 150,000"],
          ["Co-financing", "20% of the amount requested"],
        ]),
        nd2: kv([
          [rdL ? "Closes" : "Closed", "26 Feb 2027, 17:00 New York time (22:00 UTC)"],
          [
            rdL ? "Time left" : "Now",
            rdL
              ? s.day === CLOSE
                ? "Closes today"
                : PL(daysTo(s.day, CLOSE), "day", "days")
              : "Past its closing date. It can still be read.",
          ],
          ["Known in GeFi", "Since 8 Dec 2026, 06:00 UTC"],
        ]),
        knT:
          cap(s.who === "AD" ? "as administrator" : "as " + role) +
          ", on " +
          D(s.day) +
          ": " +
          nOk +
          " allowed, " +
          nBl +
          " blocked, " +
          nOff +
          " not offered.",
        dayW: "on " + D(s.day),
        kinds,
        cW: s.cW,
        cK: s.cK,
        cA: s.cA,
        cD: s.cD,
        cX: s.cX,
        setCW: (e) => cp({ cW: e.target.value }),
        setCK: (e) => cp({ cK: e.target.value }),
        setCA: (e) => cp({ cA: e.target.value }),
        setCD: (e) => cp({ cD: e.target.value }),
        setCX: (e) => cp({ cX: e.target.value }),
        eC,
        ctx: kv([["Date", oD ? D(s.cD) : "None"], ...PARTS(q0), ["Review reference", cv.e.reviewRef || "None used"]]),
        cT: cv.ok ? "Allowed: review a demo notice." : "Blocked: " + cv.a + ".",
        cP: (cv.ok ? "All eight rules pass. " : "Rule " + (at + 1) + " answered. ") + cv.b + lead,
        path,
        recC,
        jT: jr.ran
          ? "Yes. On " + D(s.jD) + " the job would run, because the second check still says yes."
          : "Yes. On " + D(s.jD) + " the job would be stopped: " + jv.a + ".",
        jds: JD.map((d) => ch(d === s.jD, D(d) + ": " + (jrun(d).ran ? "runs" : "stopped"), () => set({ jD: d, mg: null }))),
        jP: s.jP,
        setJP: (e) => set({ jP: e.target.value, mg: null }),
        jR: s.jR,
        setJR: (e) => set({ jR: e.target.value, mg: null }),
        recJ,
        j0: j0.ok ? "Allowed" : "Blocked",
        j0p: "15 Dec 2026, as analyst. " + cap(j0.a) + ".",
        j1: jr.ran ? "Runs" : "Stopped",
        j1c: jr.ran ? "var(--prit)" : "var(--wa)",
        j1p: D(s.jD) + ", as " + RN[s.jR] + ". " + cap(jv.a) + ".",
        arT:
          PL(s.rl.length, "check", "checks") +
          " recorded, " +
          s.rl.filter((x) => x.ev.outcome === "blocked").length +
          " blocked. Newest first.",
        rec: s.rA ? lines : lines.slice(0, 3),
        recM: lines.length > 3,
        recT: s.rA ? "Show the latest 3" : "Show all " + lines.length + " checks",
        recP: s.rA ? "true" : "false",
        recF: () => set({ rA: !s.rA }),
        fK: s.fK,
        setFK: mk("fK", "eK"),
        fT: s.fT,
        setFT: mk("fT", "eT"),
        fR: s.fR,
        setFR: mk("fR", "eR"),
        eK: s.eK,
        eT: s.eT,
        eR: s.eR,
        save,
        five: five({ instrument: s.fK, territory: s.fT, projectRole: s.fR, compensation: "none" }),
        rqH: PL(s.list.length, "saved request", "saved requests"),
        rqs: [...s.list].reverse().map((r) => {
          const v = S.requestState(r, s.day, P),
            x = v.by,
            gr = r.instrument === "grant",
            id = "rq-" + r.id,
            rel = gr ? "" : " It stays blocked until a separate release.",
            nd = ["conflict", "refused"].includes(v.rec.state) ? need(r.instrument, v.rec, r.projectRole, s.day, s.pol) : "",
            nw = S.askReview({ instrument: r.instrument, territory: r.territory, projectRole: r.projectRole }, s.list, nm, role, s.day, P)
              .request
              ? " A new request can be saved."
              : "",
            cl = v.ended ? " This request no longer waits." + nw : "",
            cv_ = v.ended ? " covered this until " + D(v.ended) + ". " : " already covers this. ";
          return {
            ...ex(r.id, s.rq, id),
            t: r.id + ": " + KN[r.instrument] + ", " + r.territory,
            s: r.by + ", " + STAMP(r.at),
            r: v.state === "not_needed" ? "No longer needed" : v.state === "answered" ? "Answered by " + rv(x) : "Waiting, not sent",
            col: "var(--prit)",
            tog: () => set({ rq: s.rq === r.id ? "" : r.id }),
            d: five(r),
            p:
              v.state === "not_needed"
                ? (v.then.state === "conflict"
                    ? "The conflict ended with " + rv(v.then.rows.find((y) => y !== x)) + ", and " + rv(x) + cv_
                    : rv(x) + cv_) +
                  (v.then.state === "conflict" ? rv(x) : "It") +
                  (v.ended ? " applied from " : " applies from ") +
                  D(x.effectiveFrom) +
                  ", " +
                  (x.effectiveFrom < v.saved ? "before" : "the day") +
                  " this request was saved, so it is not an answer to it." +
                  (v.ended ? cl : rel)
                : v.state === "answered"
                  ? v.ended
                    ? rv(x) +
                      (x.disposition === "block" ? " refused it" : gr ? " allowed it" : " said yes") +
                      " until " +
                      D(v.ended) +
                      "." +
                      cl
                    : x.disposition === "block"
                      ? rv(x) + " refuses it." + nw
                      : rv(x) + (gr ? " allows it." : " says yes.") + rel
                  : "Waits for product counsel. " +
                    (nd
                      ? nd + (gr ? "" : " A yes would also need a separate release.")
                      : gr
                        ? "Only a new decision that covers exactly these values can change the answer."
                        : "A yes would need a new policy revision and a separate release. Until then this kind stays blocked."),
          };
        }),
        mxT: "Nobody, administrators included. " + ref + " of " + M.disabledChecks + " refused.",
        mxP:
          "All " +
          M.checks +
          " combinations of role, kind and action were checked: " +
          M.allowed +
          (M.allowed === 1 ? " is" : " are") +
          " allowed, " +
          (M.checks - M.allowed) +
          " blocked.",
        mrows,
        pT:
          (pa.open ? "Open" : "Closed") + ". " + pa.documented + " of " + pa.of + " items are documented and there is no release decision.",
        pn: pa.missing.map((t, i) => ({ i: i + 1, t })),
        pP: pb.open
          ? ""
          : "Even with all " +
            pb.documented +
            " items and a release, today’s rule would still refuse a referral. The rule itself would have to change.",
        who: s.who,
        setWho: (e) => {
          const v = e.target.value;
          cond({ who: v, fR: v === "JP" ? "analyst" : WHO[v][1] }, "the page now shows " + WHO[v][0]);
        },
        day: s.day,
        setDay: (e) => cond({ day: e.target.value }, "the date is now " + D(e.target.value)),
        pol: s.pol,
        setPol: (e) => cond({ pol: e.target.value }, "the policy records changed to: " + PN[e.target.value]),
        ...Object.fromEntries(["N", "C", "J", "R"].map((x) => ["m" + x, s.mg && s.mg.k === x ? s.mg.t : ""])),
        back: {
          next: this.back({ rq: "SRQ-0004" }, "rq-SRQ-0004"),
          empty: this.back({ pol: "none" }, "out1566"),
          denied: this.back({ who: "JP" }, "x1566"),
          stale: this.back({ day: "2027-04-01", fK: "grant" }, "out1566"),
          rec: this.back({ pol: "broken" }, "out1566"),
        },
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      const q = out[k];
      if (typeof q === "string") out.inv[k] = q && q !== "false" ? "true" : "false";
      else if (k === "err" && q) out.inv.err = Object.fromEntries(Object.keys(q).map((j) => [j, q[j] ? "true" : "false"]));
    });
    return out;
  }
}
