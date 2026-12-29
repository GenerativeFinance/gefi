// #1551 Multi-party review decision with conditions and dissent: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const R = (() => {
  const canon = (v) =>
    v === null || typeof v !== "object"
      ? JSON.stringify(v)
      : Array.isArray(v)
        ? "[" + v.map(canon).join(",") + "]"
        : "{" +
          Object.keys(v)
            .sort()
            .map((k) => JSON.stringify(k) + ":" + canon(v[k]))
            .join(",") +
          "}";
  function fingerprint(v) {
    const t = typeof v === "string" ? v : canon(v);
    let a = 0x811c9dc5,
      b = 0x9e3779b9;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ (c + i), 2246822519) >>> 0;
      b = (b ^ (b >>> 13)) >>> 0;
    }
    return "demo-" + a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  }
  const T = (s) => Date.parse(s);

  const PEOPLE = {
    lindqvist: { name: "R. Lindqvist", role: "analyst, prepared this submission" },
    okafor: { name: "A. Okafor", role: "treasurer and owner, committee chair" },
    weber: { name: "T. Weber", role: "independent validator" },
    haddad: { name: "M. Haddad", role: "reviewer" },
    osei: { name: "K. Osei", role: "independent reviewer" },
    varga: { name: "N. Varga", role: "independent reviewer" },
    park: { name: "J. Park", role: "read-only" },
  };
  const SCOPE = "board-cash-section",
    UNTIL = "2027-04-01T00:00:00Z";
  const grant = (grantId, reviewerId, from, conflict = null) => ({ grantId, reviewerId, scope: SCOPE, from, until: UNTIL, conflict });
  const GRANTS = {
    okafor: grant("GR-01", "okafor", "2026-12-14T00:00:00Z"),
    weber: grant("GR-02", "weber", "2026-12-14T00:00:00Z"),
    haddad: grant("GR-03", "haddad", "2026-12-14T00:00:00Z", "Prepared the ASM-0007 v4 inputs that this run uses"),
    lindqvist: grant("GR-04", "lindqvist", "2026-12-14T00:00:00Z"),
    osei: grant("GR-05", "osei", "2026-12-15T09:00:00Z"),
    varga: grant("GR-06", "varga", "2026-12-15T00:00:00Z"),
  };
  const POLICY = { revision: "POL-REV-r3", approvalsRequired: 2, dissent: "recorded" };
  const ADMINS = ["okafor"];
  const FILES = {
    "ATT-01": { 1: "Month-end cash table of RUN-2292" },
    "ATT-02": { 1: "Bridge term sheet, USD 750,000, closing by 31 Jan 2027", 2: "Bridge term sheet, USD 600,000, closing by 31 Jan 2027" },
    "ATT-03": { 1: "Inputs of ASM-0007 v4" },
  };
  function subject(term = 1, revision = 1, missing = false) {
    const a = [
      ["ATT-01", 1],
      ["ATT-02", term],
      ["ATT-03", 1],
    ].filter((x) => !(missing && x[0] === "ATT-02"));
    return {
      runDigest: fingerprint("RUN-2292"),
      assumptionsDigest: fingerprint("ASM-0007 v4"),
      evidenceDigest: fingerprint("Evidence for RUN-2292"),
      attachments: a.map(([id, v]) => ({ id, sha256: fingerprint(FILES[id][v]) })),
      requiredAttachments: ["ATT-01", "ATT-02", "ATT-03"],
      scope: SCOPE,
      preparerIds: ["lindqvist"],
      revision,
    };
  }
  const BRIDGE = (id = "CND-01", minor = "75000000", dueAt = "2027-01-31T23:59:59Z") => ({
    id,
    statement: "The bridge closes for this amount by this date",
    dueAt,
    amount: { currency: "USD", minor },
  });

  function openReview(subj, reviewers, policy = POLICY, administrators = ADMINS) {
    if (
      !reviewers.length ||
      new Set(reviewers.map((r) => r.grantId)).size !== reviewers.length ||
      new Set(reviewers.map((r) => r.reviewerId)).size !== reviewers.length
    )
      throw new Error("reviewer_duplicate");
    return { subject: subj, subjectDigest: fingerprint(subj), policy, administrators, reviewers, events: [], history: [] };
  }
  const revokedAt = (r, g) => {
    const e = r.events.find((e) => e.kind === "revoke_grant" && e.grantId === g);
    return e ? e.at : null;
  };
  const reassigned = (r, g) => r.events.some((e) => e.kind === "reassign" && e.fromGrantId === g);
  function standing(r) {
    const m = new Map();
    for (const e of r.events) {
      if (e.kind === "decide") m.set(e.grantId, e);
      if (e.kind === "retract") m.delete(e.grantId);
    }
    return [...m.values()];
  }

  const okId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
  const okT = (v) =>
    typeof v === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(v) &&
    !Number.isNaN(T(v)) &&
    new Date(T(v)).toISOString().slice(0, 19) === v.slice(0, 19);
  const okM = (m) =>
    !!m &&
    Object.keys(m).sort().join() === "currency,minor" &&
    /^[A-Z]{3}$/.test(m.currency) &&
    typeof m.minor === "string" &&
    /^(0|[1-9][0-9]{0,17})$/.test(m.minor);
  const okS = (v) => typeof v === "string" && v.length > 0;
  const okC = (c) =>
    !!c && Object.keys(c).sort().join() === "amount,dueAt,id,statement" && okId(c.id) && okS(c.statement) && okT(c.dueAt) && okM(c.amount);
  const okG = (g) =>
    !!g &&
    Object.keys(g).sort().join() === "conflict,from,grantId,reviewerId,scope,until" &&
    okId(g.grantId) &&
    okId(g.reviewerId) &&
    okId(g.scope) &&
    okT(g.from) &&
    okT(g.until) &&
    (g.conflict === null || okS(g.conflict));
  const FORM = {
    decide: {
      grantId: okId,
      subjectDigest: okS,
      decision: (v) => ["approve", "approve_with_conditions", "request_changes", "reject"].includes(v),
      rationaleRef: okId,
      conditions: (v) => Array.isArray(v) && v.every(okC),
    },
    retract: { grantId: okId },
    evidence_for_condition: { grantId: okId, conditionId: okId, occurredAt: okT, amount: okM, evidenceDigest: okS },
    revoke_grant: { grantId: okId },
    reassign: { fromGrantId: okId, to: okG },
    withdraw_submission: {},
    supersede: { bySubjectDigest: okS },
  };
  function wellFormed(e) {
    const f = e && typeof e === "object" && Object.hasOwn(FORM, e.kind) && FORM[e.kind];
    if (!f || !okId(e.id) || !okT(e.at) || !okId(e.actorId)) return false;
    return (
      Object.keys(e).every((k) => ["id", "at", "actorId", "kind"].includes(k) || Object.hasOwn(f, k)) &&
      Object.keys(f).every((k) => f[k](e[k]))
    );
  }

  function check(r, e) {
    if (r.events.some((x) => x.kind === "withdraw_submission" || x.kind === "supersede")) return "review_closed";
    if (e.kind === "withdraw_submission") return r.subject.preparerIds.includes(e.actorId) ? "recorded" : "actor_not_permitted";
    if (e.kind === "supersede")
      return e.bySubjectDigest === r.subjectDigest
        ? "stale_revision"
        : r.administrators.includes(e.actorId)
          ? "recorded"
          : "actor_not_permitted";
    const gid = e.kind === "reassign" ? e.fromGrantId : e.grantId,
      g = r.reviewers.find((x) => x.grantId === gid);
    if (!g) return "grant_unknown";
    if (e.kind === "revoke_grant")
      return !r.administrators.includes(e.actorId) ? "actor_not_permitted" : revokedAt(r, gid) ? "grant_inactive" : "recorded";
    if (e.kind === "reassign") {
      if (!r.administrators.includes(e.actorId)) return "actor_not_permitted";
      if (reassigned(r, gid) || standing(r).some((d) => d.grantId === gid)) return "already_decided";
      if (r.reviewers.some((x) => x.reviewerId === e.to.reviewerId || x.grantId === e.to.grantId)) return "reviewer_already_assigned";
      return "recorded";
    }
    if (g.reviewerId !== e.actorId) return "actor_not_permitted";
    const at = T(e.at);
    if (revokedAt(r, gid) || reassigned(r, gid) || at < T(g.from) || at >= T(g.until)) return "grant_inactive";
    if (g.scope !== r.subject.scope) return "grant_scope";
    if (r.subject.preparerIds.includes(e.actorId)) return "self_review";
    if (g.conflict !== null) return "reviewer_conflicted";
    if (e.kind === "retract") return standing(r).some((d) => d.grantId === gid) ? "recorded" : "nothing_to_retract";
    if (e.kind === "evidence_for_condition")
      return standing(r).some((d) => d.conditions.some((c) => c.id === e.conditionId)) && T(e.occurredAt) <= at
        ? "recorded"
        : "condition_unknown";
    if (e.subjectDigest !== r.subjectDigest) return "stale_revision";
    const have = new Set(r.subject.attachments.map((a) => a.id)),
      yes = e.decision === "approve" || e.decision === "approve_with_conditions";
    if (yes && !r.subject.requiredAttachments.every((id) => have.has(id))) return "attachment_missing";
    const others = standing(r)
        .filter((d) => d.grantId !== gid)
        .flatMap((d) => d.conditions.map((c) => c.id)),
      ids = e.conditions.map((c) => c.id);
    if (
      (e.decision === "approve_with_conditions") !== ids.length > 0 ||
      new Set([...ids, ...others]).size !== ids.length + others.length ||
      e.conditions.some((c) => T(c.dueAt) <= at)
    )
      return "conditions_mismatch";
    return "recorded";
  }
  function recordReview(r, input) {
    const e = wellFormed(input) ? input : null;
    let result = "event_invalid";
    if (e) {
      const p = r.events.find((x) => x.id === e.id),
        l = r.events[r.events.length - 1];
      result = p
        ? canon(p) === canon(e)
          ? "duplicate"
          : "event_id_conflict"
        : l && T(e.at) < T(l.at)
          ? "event_out_of_order"
          : check(r, e);
    }
    const ok = !!e && result === "recorded";
    return {
      result,
      record: {
        ...r,
        reviewers: ok && e.kind === "reassign" ? [...r.reviewers, e.to] : r.reviewers,
        events: ok ? [...r.events, e] : r.events,
        history: [...r.history, { eventId: e ? e.id : null, actorId: e ? e.actorId : null, at: e ? e.at : null, result }],
      },
    };
  }

  // an approval given while the reviewer had access keeps counting for its exact version after that access ends
  function downstreamUse(r, currentDigest, now) {
    const ds = standing(r),
      name = (g) => r.reviewers.find((x) => x.grantId === g).reviewerId;
    const conditions = ds.flatMap((d) =>
      d.conditions.map((c) => {
        const ev = r.events.filter((e) => e.kind === "evidence_for_condition" && e.conditionId === c.id && T(e.at) >= T(d.at)).pop();
        const exact = ev && canon(ev.amount) === canon(c.amount) && T(ev.occurredAt) <= T(c.dueAt);
        return {
          id: c.id,
          state: ev ? (exact ? "met" : "reassess") : T(now) > T(c.dueAt) ? "expired" : "open",
          dueAt: c.dueAt,
          setBy: name(d.grantId),
        };
      }),
    );
    const approvals = ds
      .filter((d) => d.decision === "approve" || d.decision === "approve_with_conditions")
      .map((d) => name(d.grantId))
      .sort();
    const dissent = ds
      .filter((d) => d.decision === "reject" || d.decision === "request_changes")
      .map((d) => ({ reviewerId: name(d.grantId), decision: d.decision, rationaleRef: d.rationaleRef }));
    const has = (k) => r.events.some((e) => e.kind === k),
      blocks = r.policy.dissent === "blocks";
    const status =
      currentDigest !== r.subjectDigest
        ? "stale_revision"
        : has("supersede")
          ? "superseded"
          : has("withdraw_submission")
            ? "withdrawn"
            : blocks && dissent.some((d) => d.decision === "reject")
              ? "rejected"
              : blocks && dissent.length
                ? "changes_requested"
                : approvals.length < r.policy.approvalsRequired
                  ? "pending"
                  : conditions.some((c) => c.state === "reassess" || c.state === "expired")
                    ? "reassessment_required"
                    : conditions.some((c) => c.state === "open")
                      ? "conditions_open"
                      : "approved";
    const done = new Set(ds.map((d) => d.grantId));
    const outstanding = r.reviewers
      .filter(
        (x) =>
          !done.has(x.grantId) &&
          !reassigned(r, x.grantId) &&
          !revokedAt(r, x.grantId) &&
          x.conflict === null &&
          !r.subject.preparerIds.includes(x.reviewerId),
      )
      .map((x) => x.reviewerId)
      .sort();
    return {
      allowed: status === "approved",
      status,
      subjectDigest: r.subjectDigest,
      policyRevision: r.policy.revision,
      scope: r.subject.scope,
      approvals,
      dissent,
      conditions,
      outstanding,
    };
  }

  const mayReceive = (id) => ["okafor", "weber", "osei", "varga"].includes(id);
  function changedFields(a, b) {
    const out = [];
    for (const k of ["runDigest", "assumptionsDigest", "evidenceDigest", "scope"]) if (a[k] !== b[k]) out.push(k);
    for (const id of [...new Set([...a.attachments, ...b.attachments].map((x) => x.id))].sort()) {
      const f = (s) => (s.attachments.find((x) => x.id === id) || {}).sha256;
      if (f(a) !== f(b)) out.push("attachment " + id);
    }
    if (a.revision !== b.revision) out.push("revision");
    return out;
  }
  function cents(text) {
    const t = String(text).trim();
    if (!/^(\d{1,3}(,\d{3})+|\d{1,13})(\.\d{1,2})?$/.test(t)) return null;
    const [w, f = ""] = t.replace(/,/g, "").split(".");
    const n = (w + f.padEnd(2, "0")).replace(/^0+(?=\d)/, "");
    return n === "0" || n.length > 18 ? null : n;
  }
  function usd(minor) {
    const n = String(minor).padStart(3, "0"),
      w = n.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ","),
      f = n.slice(-2);
    return "USD " + w + (f === "00" ? "" : "." + f);
  }

  const NOW = "2026-12-15T11:00:00Z";
  const ev = (id, at, actorId, kind, x = {}) => ({ id, at, actorId, kind, ...x });
  const decide = (id, at, who, digest, decision, rationaleRef, conditions = []) =>
    ev(id, at, who, "decide", { grantId: GRANTS[who].grantId, subjectDigest: digest, decision, rationaleRef, conditions });
  const receipt = (id, at, who, conditionId, occurredAt, minor, currency = "USD") =>
    ev(id, at, who, "evidence_for_condition", {
      grantId: GRANTS[who].grantId,
      conditionId,
      occurredAt,
      amount: { currency, minor },
      evidenceDigest: fingerprint(["receipt", conditionId, occurredAt, currency, minor]),
    });
  function script(digest) {
    return [
      decide("E-01", "2026-12-14T10:00:00Z", "weber", digest, "request_changes", "N-01"),
      decide("E-02", "2026-12-14T10:00:00Z", "okafor", digest, "approve_with_conditions", "N-02", [BRIDGE()]),
      decide("E-03", "2026-12-14T14:00:00Z", "haddad", digest, "approve", "N-03"),
      ev("E-04", "2026-12-15T09:00:00Z", "okafor", "reassign", { fromGrantId: "GR-03", to: GRANTS.osei }),
      decide("E-05", "2026-12-15T09:30:00Z", "lindqvist", digest, "approve", "N-05"),
    ];
  }
  const FIRST = () => [GRANTS.okafor, GRANTS.weber, GRANTS.haddad, GRANTS.lindqvist];
  function rev0131() {
    let r = openReview(subject(1, 1), FIRST());
    for (const e of script(r.subjectDigest)) r = recordReview(r, e).record;
    return r;
  }
  const NOTES = {
    "N-01": "The 2% monthly growth has no documented basis. Attach the source or change the input.",
    "N-02": "I accept the downside for the board cash section only if the USD 750,000 bridge closes by 31 Jan 2027.",
    "N-03": "Attempted approval. Not kept as a decision.",
    "N-05": "Attempted approval of own submission. Not kept as a decision.",
  };

  return {
    canon,
    fingerprint,
    PEOPLE,
    GRANTS,
    subject,
    openReview,
    recordReview,
    downstreamUse,
    standing,
    revokedAt,
    reassigned,
    mayReceive,
    changedFields,
    cents,
    usd,
    NOW,
    ev,
    decide,
    receipt,
    script,
    FIRST,
    rev0131,
    NOTES,
  };
})();
const P = R.PEOPLE,
  NM = (w) => P[w].name,
  ISO = (x) => new Date(x).toISOString().slice(0, 19) + "Z",
  DAY = (i) => Number(i.slice(8, 10)) + " " + MO[Number(i.slice(5, 7)) - 1] + " " + i.slice(0, 4),
  DTM = (i) => DAY(i) + ", " + i.slice(11, 16);
const DAYS = ["2026-12-15T11:00:00Z", "2027-01-29T12:00:00Z", "2027-01-31T18:00:00Z", "2027-02-01T09:00:00Z", "2027-02-05T09:00:00Z"];
const FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// a typed date, as 31 Jan 2027 or 2027-01-31, becomes one form; anything else is null
const pday = (t) => {
  t = t.trim().toLowerCase();
  let y,
    mm,
    d,
    q = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (q) [, y, mm, d] = q.map(Number);
  else {
    q = /^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})$/.exec(t);
    if (!q) return null;
    d = Number(q[1]);
    y = Number(q[3]);
    mm = FULL.findIndex((x) => x.startsWith(q[2])) + 1;
  }
  if (!mm || mm > 12 || y < 1000) return null;
  const x = new Date(Date.UTC(y, mm - 1, d));
  return x.getUTCMonth() === mm - 1 && x.getUTCDate() === d && d > 0 ? x.toISOString().slice(0, 10) : null;
};
const MON = (a) => a.currency + " " + R.usd(a.minor).slice(4),
  AND = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  WS = (t) => t.trim().replace(/\s+/g, " "),
  QT = (t) => "\u201c" + t + "\u201d",
  UPP = (t) => t[0].toUpperCase() + t.slice(1);
const APR = (n) => (n > 2 ? n + " approvals, 2 needed" : n + " of 2 approvals");
const NUM = ["No", "One", "Two"],
  DUE = (d, h) => d + (h || "T23:59:59Z");
// the downside run, from the six inputs of ASM-0007 v4 with 2% growth. extra = bridge money added outside the model
const CASH = (extra) => {
  let c = 5400000 + extra;
  const f = [];
  for (let i = 0; i < 24; i++) {
    c += 180000 * Math.pow(1.02, i) * 0.72 - 400000 * Math.pow(1.01, i);
    f.push(c);
  }
  return f;
};
const RUNW = (extra) => {
  const f = CASH(extra),
    i = f.findIndex((x) => x < 0);
  return { i, mon: lab(i), low: "USD " + usd(f[i]), end: "USD " + usd(f[23]) };
};
const TERMS = (c) => MON(c.amount) + " that must close by " + DAY(c.dueAt),
  BRIEF = (c) => c.id + " (" + MON(c.amount) + " by " + DAY(c.dueAt) + ")";
// what is wrong with a receipt under a condition. Empty means it meets it. Used for the counting receipt and for an earlier one
const FAULTS = (e, c) => {
  const bad = [];
  if (e.amount.currency !== c.amount.currency) bad.push("the receipt is in " + e.amount.currency + ", not " + c.amount.currency);
  else if (e.amount.minor !== c.amount.minor) {
    const g = Number(e.amount.minor) - Number(c.amount.minor);
    bad.push(
      "the receipt is for " +
        MON(e.amount) +
        ", which is " +
        R.usd(String(Math.abs(g))) +
        (g < 0 ? " less" : " more") +
        " than the condition",
    );
  }
  if (Date.parse(e.occurredAt) > Date.parse(c.dueAt)) bad.push("the bridge closed on " + DAY(e.occurredAt) + ", after " + DAY(c.dueAt));
  return bad;
};
const TOOK = (r, w) => r.events.some((e) => e.kind === "retract" && e.grantId === GID(r, w)) && !OWN(r, w);
// every condition in force, with the receipt that counts for it
const CONDS = (r, u) =>
  R.standing(r).flatMap((d) =>
    d.conditions.map((c) => {
      const e = r.events
          .filter((x) => x.kind === "evidence_for_condition" && x.conditionId === c.id && Date.parse(x.at) >= Date.parse(d.at))
          .pop(),
        st = u.conditions.find((x) => x.id === c.id).state,
        by = r.reviewers.find((x) => x.grantId === d.grantId).reviewerId,
        terms = TERMS(c),
        pre = e ? null : r.events.filter((x) => x.kind === "evidence_for_condition" && x.conditionId === c.id).pop(),
        old = pre
          ? "The receipt of " +
            DAY(pre.occurredAt) +
            " for " +
            MON(pre.amount) +
            " was recorded before this decision, so it does not count. "
          : "",
        bad = e && st === "reassess" ? FAULTS(e, c) : [],
        shut = u.status === "withdrawn" || u.status === "superseded",
        redo =
          !pre || shut
            ? ""
            : FAULTS(pre, c).length
              ? "It would not meet this condition either. " +
                (st === "open" ? "A new receipt for " + MON(c.amount) + ", closed by " + DAY(c.dueAt) + ", is needed. " : "")
              : "Record it again. ";
      return {
        id: c.id,
        by,
        st,
        terms,
        brief: BRIEF(c),
        amt: c.amount,
        due: c.dueAt,
        rc: e,
        word: { open: "Open", met: "Met", expired: "Expired", reassess: "Needs a new decision" }[st],
        why:
          st === "open"
            ? pre
              ? (old + redo).trim()
              : "No receipt is recorded yet."
            : st === "met"
              ? "The receipt shows " + MON(e.amount) + " closed on " + DAY(e.occurredAt) + "."
              : st === "expired"
                ? old + redo + "No " + (pre ? "new " : "") + "receipt was recorded by the end of " + DAY(c.dueAt) + "."
                : UPP(AND(bad)) + ".",
      };
    }),
  );
// every condition that a later step of the same reviewer dropped or changed
const DROPPED = (r) => {
  const seen = {};
  r.events.forEach((d, i) => {
    if (d.kind !== "decide") return;
    const n = r.events.slice(i + 1).find((x) => x.grantId === d.grantId && (x.kind === "decide" || x.kind === "retract"));
    if (!n) return;
    const now = R.standing(r).find((x) => x.grantId === d.grantId),
      nm = NM(r.reviewers.find((x) => x.grantId === d.grantId).reviewerId);
    for (const c of d.conditions) {
      if (now && now.conditions.some((x) => R.canon(x) === R.canon(c))) continue;
      const same = now && now.conditions.find((x) => x.id === c.id);
      seen[R.canon(c)] = {
        brief: BRIEF(c),
        t: BRIEF(c) + " was " + (same ? "changed" : "dropped") + " by " + nm + " on " + DAY(n.at) + ".",
      };
    }
  });
  return Object.values(seen);
};
const DEC = {
  approve: ["Approved", "approve"],
  approve_with_conditions: ["Approved with a condition", "approve with a condition"],
  request_changes: ["Asked for changes", "ask for changes"],
  reject: ["Rejected", "reject"],
};
const MOVED = (r, w) => {
  const e = r.events.find((x) => x.kind === "reassign" && r.reviewers.some((q) => q.grantId === x.fromGrantId && q.reviewerId === w));
  return e ? { to: e.to.reviewerId, at: e.at } : null;
};
const ENDED = (r, w) => {
  const q = r.reviewers.find((x) => x.reviewerId === w);
  return q ? R.revokedAt(r, q.grantId) : null;
};
const GID = (r, w) => (r.reviewers.find((x) => x.reviewerId === w) || R.GRANTS[w] || { grantId: "none" }).grantId;
const OWN = (r, w) => R.standing(r).find((d) => d.grantId === GID(r, w));
const E0 = () => Object.fromEntries(R.script(R.rev0131().subjectDigest).map((e) => [e.id, e]));
const TRY = (r, ...es) => {
  const got = [];
  for (const e of es) {
    const y = R.recordReview(r, e);
    r = y.record;
    got.push(y.result);
  }
  return { r, got };
};
const SHORT = {
  nothing_changed: "nothing changed",
  review_closed: "the review is closed",
  grant_unknown: "no reviewer place",
  grant_inactive: "place moved or access ended",
  self_review: "prepared this submission",
  reviewer_conflicted: "conflict of interest",
  stale_revision: "names another revision",
  actor_not_permitted: "not allowed for this person",
  already_decided: "the place has a decision or has moved",
  reviewer_already_assigned: "already a reviewer",
  attachment_missing: "the bridge term sheet is missing",
  duplicate: "already recorded, counted once",
  event_id_conflict: "entry number already used for something else",
  nothing_to_retract: "no decision to take back",
  conditions_mismatch: "condition not usable",
  condition_unknown: "condition or date not usable",
  event_out_of_order: "dated before the last entry",
  recorded: "recorded",
  event_invalid: "incomplete entry",
};
const KIND = {
  decide: "decide",
  retract: "decide",
  evidence_for_condition: "receipt",
  revoke_grant: "access",
  reassign: "move",
  withdraw_submission: "withdraw",
  supersede: "replace",
};
// one cause for each refusal, permission first. The message and the history both read it
const CAUSE = (code, w, kind) =>
  code === "review_closed"
    ? code
    : kind === "withdraw"
      ? "actor_not_permitted"
      : ["access", "move", "replace"].includes(kind)
        ? w !== "okafor"
          ? "actor_not_permitted"
          : kind === "replace"
            ? "nothing_changed"
            : code
        : w === "lindqvist"
          ? "self_review"
          : w === "haddad"
            ? "reviewer_conflicted"
            : w === "park"
              ? "grant_unknown"
              : code;
const NEXT1 = () => {
  const b = R.rev0131(),
    e = R.decide("E-06", R.NOW, "osei", b.subjectDigest, "approve", "N-06");
  return {
    rec: R.recordReview(b, e).record,
    ents: { ...E0(), "E-06": e },
    notes: { ...R.NOTES, "N-06": "The cash table and the term sheet agree with the submission." },
    n: 7,
    last: R.NOW,
  };
};
const EMPTY = () => ({ rec: R.openReview(R.subject(1, 1), R.FIRST()), ents: {}, notes: {}, n: 1, who: "okafor" });
const START = () => ({
  rec: R.rev0131(),
  rec2: null,
  ents: E0(),
  notes: { ...R.NOTES },
  n: 6,
  day: 0,
  lock: 0,
  last: "",
  term: 1,
  termAt: "",
  who: "osei",
  dec: "",
  why: "",
  cA: "750,000",
  cD: "31 Jan 2027",
  rD: "29 Jan 2027",
  rA: "750,000",
  rC: "USD",
  cnd: "",
  er: {},
  msg: null,
  view: "",
  tgt: "osei",
  to: "varga",
  cs: "",
  ca: false,
  wi: false,
  ow: false,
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

    const now = ISO(Math.max(Date.parse(DAYS[s.day]), s.last ? Date.parse(s.last) : 0)),
      at = s.last && Date.parse(s.last) + 60000 > Date.parse(DAYS[s.day]) ? ISO(Date.parse(s.last) + 60000) : DAYS[s.day],
      dT = DAY(DAYS[s.day]),
      sim = s.day ? " (simulated date)" : "";
    const live = s.rec2 || s.rec,
      rk = s.rec2 ? "rec2" : "rec",
      lid = s.rec2 ? "REV-0132" : "REV-0131",
      curS = R.subject(s.term, s.term),
      curD = R.fingerprint(curS),
      has = (r, k) => r.events.find((e) => e.kind === k);
    const who = s.who,
      nm = NM(who),
      wd = has(live, "withdraw_submission");
    // one rule for who may act: ask the review rules with a harmless entry on a copy
    const gate = (w, r = live) =>
      R.recordReview(r, {
        ...R.ev("test", at, w, "decide"),
        grantId: GID(r, w),
        subjectDigest: curD,
        decision: "request_changes",
        rationaleRef: "test",
        conditions: [],
      }).result;
    // who can still decide, and may the result be used: the headline, reasons, figures, people list, next step and form all read these two
    const waits = (r) =>
      r.reviewers
        .map((x) => x.reviewerId)
        .filter((w) => !OWN(r, w) && gate(w, r) === "recorded")
        .sort();
    const usageOf = (r, n = now) => {
        const U = R.downstreamUse(r, curD, n),
          w = has(r, "withdraw_submission");
        return { ...U, ...(w ? { status: "withdrawn", allowed: false } : {}), outstanding: waits(r) };
      },
      u = usageOf(live),
      cs = CONDS(live, u);
    // access that ended on either review is over for both
    const OUT = (w) => ENDED(s.rec, w) || (s.rec2 && ENDED(s.rec2, w)) || null;
    const closed = (r) =>
      has(r, "withdraw_submission")
        ? "R. Lindqvist withdrew this submission on " + DAY(has(r, "withdraw_submission").at) + ", so nothing more can be recorded."
        : "This review is closed. Use REV-0132.";
    // why a person was refused, in one place for the message, the list and the standing line
    const refusal = (code0, w, kind, r = live, tg = s.tgt, to_ = s.to) => {
      const code = CAUSE(code0, w, kind),
        q = NM(w),
        mv_ = MOVED(r, w),
        en = OUT(w);
      if (code === "review_closed") return closed(r);
      if (kind === "withdraw") return "Only R. Lindqvist, who prepared the submission, can withdraw it.";
      if (kind === "replace")
        return w !== "okafor"
          ? "Only A. Okafor, who administers this review, can open a new one."
          : "Nothing changed since the submission, so there is nothing new to review. R. Lindqvist first attaches the revised term sheet.";
      if (kind === "access" || kind === "move") {
        if (w !== "okafor") return "Only A. Okafor can change who holds a reviewer place.";
        const g = NM(tg),
          m2 = MOVED(r, tg),
          e2 = ENDED(r, tg);
        if (code === "grant_unknown")
          return g + " holds no reviewer place on " + lid + "." + (OUT(tg) ? " Their access ended on " + DAY(OUT(tg)) + "." : "");
        if (m2) return g + "\u2019s place already moved to " + NM(m2.to) + " on " + DAY(m2.at) + ".";
        if (kind === "access") return g + "\u2019s access already ended on " + DAY(e2) + ".";
        return code === "reviewer_already_assigned"
          ? NM(to_) + " is already a reviewer here, or was one. Two places for one person would not make two independent approvals."
          : g + " already has a decision on record, so the place cannot move. A signature is never passed on.";
      }
      if (w === "park") return "J. Park can read this review but holds no reviewer place. A. Okafor assigns reviewers.";
      if (w === "lindqvist")
        return "R. Lindqvist prepared this submission and cannot " + (kind === "receipt" ? "record evidence for it." : "decide on it.");
      if (w === "haddad")
        return (
          "M. Haddad is excluded for a conflict of interest: they prepared the ASM-0007 v4 inputs that this run uses." +
          (mv_ ? " Their place moved to " + NM(mv_.to) + "." : "")
        );
      if (mv_) return q + "\u2019s place moved to " + NM(mv_.to) + " on " + DAY(mv_.at) + ", so " + q + " can no longer act here.";
      if (en)
        return (
          q +
          "\u2019s access to " +
          (ENDED(r, w) ? "this review" : "REV-0131") +
          " ended on " +
          DAY(en) +
          ". The owner grants access in project administration, never from a review."
        );
      if (code === "grant_unknown")
        return q + " holds no reviewer place on " + lid + "." + (w === "varga" ? " A. Okafor can hand them an undecided place." : "");
      if (code === "stale_revision")
        return (
          "The current submission is revision " +
          s.term +
          ", but " +
          lid +
          " covers revision 1. A decision here would cover something that is no longer current. A. Okafor opens REV-0132 first."
        );
      return UPP(SHORT[code] || "not accepted") + ".";
    };
    const mine = OWN(live, who),
      okMe = gate(who),
      clr = { msg: null, er: {} },
      say_ = (k, t) => {
        set({ msg: { k, t }, er: {} });
        foc(k + "1551");
      },
      bad = (o, id) => {
        set({ er: o, msg: null });
        foc(id + "1551");
      };
    // the only way an entry reaches a review. A refusal adds its line to the history and changes nothing else
    const send = (k, kind, e, after, extra) => {
      const r = R.recordReview(live, e),
        ok = r.result === "recorded",
        lastL = live.history[live.history.length - 1],
        lastE = lastL && s.ents[lastL.eventId],
        bare = (x) => R.canon({ ...x, id: 0, at: 0, rationaleRef: 0 });
      const t = ok ? after(r.record) : refusal(r.result, who, kind);
      if (!ok && lastE && lastL.result === r.result && lastE.at.slice(0, 10) === at.slice(0, 10) && bare(lastE) === bare(e)) {
        say_(k, "Not recorded. " + t + " The same attempt is already in the history.");
        return;
      }
      act(ok ? (t.startsWith(nm) ? t : nm + ": " + t) : nm + " was refused. " + t, {
        [rk]: r.record,
        ents: { ...s.ents, [e.id]: e },
        n: s.n + 1,
        last: e.at,
        lock: s.day,
        er: {},
        msg: { k, t: ok ? t : "Not recorded. " + t + " The attempt is kept in the history." },
        ...(ok && extra ? extra(r.record) : {}),
      });
      foc(k + "1551");
    };
    const eid = "E-" + String(s.n).padStart(2, "0"),
      nid = "N-" + String(s.n).padStart(2, "0");
    // the answer, its reasons and the next step. used by the first card, the four figures, the messages and the preview
    const pplOf = (a) => AND(a.map(NM)),
      need = live.policy.approvalsRequired;
    const seatE = (tg, to) => ({
      ...R.ev(eid, at, "okafor", "reassign"),
      fromGrantId: GID(live, tg),
      to: R.GRANTS[to] || { ...R.GRANTS.varga, grantId: "GR-07", reviewerId: to },
    });
    // may this person be given a place at all, and may this place go to them? used by the hint, the button and the next step
    const barred = (to) =>
      !R.mayReceive(to)
        ? NM(to) + " can only read, so could never decide."
        : OUT(to)
          ? NM(to) + "\u2019s access ended on " + DAY(OUT(to)) + ". The owner grants access in project administration, never from a review."
          : "";
    const moveNo = (tg, to) => {
      if (wd) return closed(live);
      const b = barred(to);
      if (b) return b;
      const c = R.recordReview(live, seatE(tg, to)).result;
      return c === "recorded" ? "" : refusal(c, "okafor", "move", live, tg, to);
    };
    // conditions that are no longer in force, on this review and on the one it replaced. They stay in what travels
    const gonC = [
      ...(s.rec2
        ? [
            ...CONDS(s.rec, usageOf(s.rec, has(s.rec, "supersede").at)).map((c) => ({
              brief: c.brief,
              t:
                c.brief +
                ", set by " +
                NM(c.by) +
                ", belonged to REV-0131, replaced on " +
                DAY(has(s.rec, "supersede").at) +
                ". Its state then: " +
                c.word.toLowerCase() +
                ".",
            })),
            ...DROPPED(s.rec),
          ]
        : []),
      ...DROPPED(live),
    ];
    const wdT = wd ? "R. Lindqvist withdrew revision " + s.term + " on " + DAY(wd.at) : "";
    const answer = (U, r) => {
      const cc = CONDS(r, U),
        miss = need - U.approvals.length,
        open = cc.filter((c) => c.st === "open"),
        redo = cc.filter((c) => c.st === "expired" || c.st === "reassess");
      return U.status === "approved"
        ? "Yes, for the board cash section only."
        : U.status === "withdrawn"
          ? "No. R. Lindqvist withdrew the submission."
          : U.status === "stale_revision"
            ? "No. The bridge term sheet changed after the review was submitted."
            : U.status === "pending"
              ? "No. " +
                NUM[miss] +
                (miss > 1 ? " approvals are" : " approval is") +
                " missing" +
                (cc.some((c) => c.st !== "met") ? " and the bridge condition is not met." : ".")
              : U.status === "reassessment_required"
                ? "No. The bridge condition " + redo[0].id + (redo[0].st === "expired" ? " has expired." : " needs a new decision.")
                : "No. The approvals are in, but " +
                  (open.length > 1 ? "the conditions are" : "condition " + open[0].id + " is") +
                  " still open.";
    };
    // why the result may not be used although enough approvals are in. The travel card and the access rule both read it
    const offRev = curD !== live.subjectDigest,
      whyNot = (U, r) => {
        const cc = CONDS(r, U),
          g = (st, a, b) => {
            const x = cc.filter((c) => c.st === st).map((c) => c.id);
            return x.length ? [(x.length > 1 ? "conditions " : "condition ") + AND(x) + (x.length > 1 ? b : a)] : [];
          };
        return U.status === "stale_revision"
          ? "the submission changed and REV-0131 covers revision 1 only"
          : U.status === "withdrawn"
            ? "the submission was withdrawn"
            : AND([
                ...g("open", " is still open", " are still open"),
                ...g("expired", " has expired", " have expired"),
                ...g("reassess", " needs a new decision", " need a new decision"),
              ]);
      };
    const stop = "var(--bad)",
      trav = "var(--wa)",
      fine = "var(--prit)",
      gone = R.standing(live)
        .filter((d) => /^approve/.test(d.decision) && R.revokedAt(live, d.grantId))
        .map((d) => live.reviewers.find((x) => x.grantId === d.grantId).reviewerId);
    const earlier = s.rec2 ? usageOf(s.rec).dissent.filter((d) => !OWN(s.rec2, d.reviewerId)) : [],
      saidOf = (d) =>
        NM(d.reviewerId) + (d.decision === "reject" ? " rejected it: " : " asked for changes: ") + QT(s.notes[d.rationaleRef] || "");
    const why = [
      ...(wd ? [{ c: stop, h: "Submission withdrawn.", t: wdT + ". Nobody can decide on " + lid + " any more." }] : []),
      ...(s.term === 2 && !s.rec2
        ? [
            {
              c: stop,
              h: "Changed since submission.",
              t: "REV-0131 covers revision 1 with a bridge of USD 750,000. Revision 2 says USD 600,000, so no approval on REV-0131 covers it.",
            },
          ]
        : []),
      {
        c: u.approvals.length < need ? stop : fine,
        h: APR(u.approvals.length) + ".",
        t:
          (u.approvals.length ? pplOf(u.approvals) + " approved." : "Nobody has approved.") +
          (u.outstanding.length
            ? [
                [u.outstanding.filter((w) => !TOOK(live, w)), " has not decided.", " have not decided."],
                [
                  u.outstanding.filter((w) => TOOK(live, w)),
                  " took their decision back and can decide again.",
                  " took their decisions back and can decide again.",
                ],
              ]
                .filter((x) => x[0].length)
                .map(([a, x, y]) => " " + pplOf(a) + (a.length > 1 ? y : x))
                .join("")
            : wd
              ? " The review is closed, so nobody can decide."
              : u.status === "stale_revision"
                ? " Nobody can decide until REV-0132 is open."
                : u.approvals.length < need
                  ? " Nobody else is waiting to decide."
                  : "") +
          gone
            .map(
              (w) =>
                " " + NM(w) + "\u2019s access ended on " + DAY(ENDED(live, w)) + ". Their approval still counts for this exact version.",
            )
            .join(""),
      },
      ...(cs.length
        ? cs.map((c) => ({
            c: c.st === "met" ? fine : stop,
            h: "Condition " + c.id + ": " + c.word.toLowerCase() + ".",
            t: "Bridge of " + c.terms + ", set by " + NM(c.by) + ". " + c.why,
          }))
        : gonC.length
          ? []
          : [{ c: fine, h: "No condition.", t: "No approval in force on " + lid + " carries one." }]),
      ...gonC.map((c) => ({ c: trav, h: "Earlier condition, no longer in force.", t: c.t + " It stays visible in what travels." })),
      ...u.dissent.map((d) => ({
        c: trav,
        h: "Dissent travels with the result.",
        t: saidOf(d) + " Policy POL-REV r3 does not let this block use, but it stays attached.",
      })),
      ...earlier.map((d) => ({ c: trav, h: "Earlier dissent in REV-0131, not answered.", t: saidOf(d) + " Showing it here is proposed." })),
      ...(!u.dissent.length && !earlier.length
        ? [
            {
              c: fine,
              h: "No dissent in force.",
              t:
                s.rec2 && usageOf(s.rec).dissent.length
                  ? pplOf(usageOf(s.rec).dissent.map((d) => d.reviewerId)) +
                    " has decided again on REV-0132. The earlier dissent stays in the history of REV-0131."
                  : "A request for changes or a rejection would appear here.",
            },
          ]
        : []),
    ];
    // a new review starts with everybody who can still act on this one. If no independent reviewer is left, or fewer than two people, others who still have access join, also when their place here was moved
    const able = ["okafor", "weber", "osei", "varga"].filter((w) => !OUT(w)),
      keep = able.filter((w) => live.reviewers.some((x) => x.reviewerId === w) && !MOVED(live, w)),
      indep = [
        ...keep,
        ...(keep.includes("osei") || keep.includes("varga") ? [] : able.filter((w) => w === "osei" || w === "varga").slice(0, 1)),
      ],
      // an approver whose access ended is replaced by somebody new, never by fewer reviewers
      plan = [
        ...indep,
        ...able.filter((w) => !indep.includes(w)).slice(0, Math.max(0, need - indep.length, gone.length - (indep.length - keep.length))),
      ],
      noNew = gone.length > 0 && plan.length === keep.length,
      cannot = plan.length < 2 || noNew;
    const step = (() => {
      const cO = cs.filter((c) => c.st === "open"),
        cR = cs.filter((c) => c.st === "expired" || c.st === "reassess"),
        few = "the owner first grants another reviewer access in project administration. That is not part of this demo.",
        fresh =
          s.term === 2
            ? "a further changed submission and review are needed. This demo stops at revision 2."
            : cannot
              ? few
              : "R. Lindqvist changes the submission and A. Okafor opens a new review.";
      if (wd) return "Next step: R. Lindqvist would have to submit again. That is not part of this demo, so use Reset demo to continue.";
      if (u.allowed)
        return (
          "Next step: keep " +
          (cs.length || gonC.length ? "the condition and " : "") +
          "any dissent attached wherever RUN-2292 is used. Memo RPT-0042 and a funding submission each need their own review first."
        );
      if (u.status === "stale_revision")
        return "Next step: " + (cannot ? few : "A. Okafor opens REV-0132 on revision 2. No approval is copied.");
      if (u.status === "pending") {
        const p2 = u.outstanding,
          miss = need - u.approvals.length,
          rc = cO.length
            ? " Even with every approval in, the bridge receipt for " +
              AND(cO.map((c) => c.id + " (by " + DAY(c.due) + ")")) +
              " is still needed."
            : cR.length
              ? " The condition also needs a new decision."
              : "";
        if (p2.length >= miss) return "Next step: " + pplOf(p2) + (p2.length > 1 ? " decide." : " decides.") + rc;
        // an undecided place that its holder cannot use can go to somebody who can: ended places first, then excluded ones
        const free = ["osei", "varga", "weber"].filter((w) => !barred(w) && !live.reviewers.some((x) => x.reviewerId === w)),
          seats = live.reviewers
            .map((x) => x.reviewerId)
            .filter((w) => gate(w) !== "recorded" && free.length && !moveNo(w, free[0]))
            .sort((a, b) => (ENDED(live, b) ? 1 : 0) - (ENDED(live, a) ? 1 : 0)),
          pairs = seats
            .slice(0, miss - p2.length)
            .map((w, i) => [w, free[i]])
            .filter((x) => x[1]),
          hand = pairs.length ? "A. Okafor hands " + AND(pairs.map(([a, b]) => NM(a) + "\u2019s place to " + NM(b))) + ". " : "",
          all = [...p2, ...pairs.map((x) => x[1])],
          chg = u.dissent.map((d) => d.reviewerId).filter((w) => gate(w) === "recorded");
        if (all.length >= miss) return "Next step: " + hand + "Then " + pplOf(all) + (all.length > 1 ? " decide." : " decides.") + rc;
        if (all.length + chg.length >= miss)
          return (
            "Next step: " +
            hand +
            (all.length ? pplOf(all) + " can decide, but that alone is not enough. " : "") +
            pplOf(chg) +
            " would have to change their decision. Otherwise " +
            fresh +
            rc
          );
        return "Next step: too few reviewers are left. " + UPP(fresh) + rc;
      }
      const c = cR[0] || cO[0],
        can = gate(c.by) === "recorded";
      if (c.st === "open")
        return (
          "Next step: a reviewer records the bridge receipt for " +
          c.id +
          ". It must show exactly " +
          MON(c.amt) +
          ", closed by " +
          DAY(c.due) +
          "."
        );
      return (
        "Next step: " +
        (can ? NM(c.by) + " decides again on " + c.id + "." : NM(c.by) + " set " + c.id + " but can no longer decide, so " + fresh) +
        (c.st === "expired" ? " A receipt that shows the bridge closed on time would also settle it." : "")
      );
    })();
    // history of one review, oldest first
    const vr = s.rec2 && s.view === "old" ? s.rec : live,
      vid = vr === s.rec ? "REV-0131" : "REV-0132",
      rev = vr === s.rec ? 1 : 2,
      vu = usageOf(vr);
    const what = (e, ok) => {
      const c = e.conditions && e.conditions[0],
        j = (x) => (ok ? x[0] : x[1]),
        o = (w) =>
          NM(
            (
              vr.reviewers.find((x) => x.grantId === w) || {
                reviewerId: Object.keys(R.GRANTS).find((k) => R.GRANTS[k].grantId === w) || "park",
              }
            ).reviewerId,
          );
      return e.kind === "decide"
        ? ok
          ? DEC[e.decision][0] + (c ? " " + c.id + ": bridge of " + TERMS(c) : "") + ". " + QT(s.notes[e.rationaleRef] || "")
          : "Tried to " + DEC[e.decision][1] + "."
        : e.kind === "retract"
          ? j(["Took their decision back.", "Tried to take a decision back."])
          : e.kind === "evidence_for_condition"
            ? ok
              ? "Recorded a bridge receipt for " + e.conditionId + ": " + MON(e.amount) + ", closed " + DAY(e.occurredAt) + "."
              : "Tried to record a bridge receipt."
            : e.kind === "revoke_grant"
              ? j(["Ended the access of " + o(e.grantId) + ".", "Tried to end the access of " + o(e.grantId) + "."])
              : e.kind === "reassign"
                ? j([
                    "Handed " + o(e.fromGrantId) + "\u2019s place to " + NM(e.to.reviewerId) + ". No decision was copied.",
                    "Tried to hand " + o(e.fromGrantId) + "\u2019s place to " + NM(e.to.reviewerId) + ".",
                  ])
                : e.kind === "withdraw_submission"
                  ? j(["Withdrew the submission.", "Tried to withdraw the submission."])
                  : j(["Replaced this review with REV-0132.", "Tried to open a new review."]);
    };
    const later = (e) => {
      const g = e.grantId,
        i = vr.events.indexOf(e),
        n2 = vr.events.slice(i + 1).find((x) => x.grantId === g && (x.kind === "decide" || x.kind === "retract"));
      return !n2 ? "In force" : n2.kind === "retract" ? "Taken back later" : "Replaced later";
    };
    const rowOf = (h) => {
      const e = s.ents[h.eventId],
        ok = h.result === "recorded",
        en = ENDED(vr, e.actorId);
      return {
        k: e.at,
        a: DTM(e.at),
        b: NM(e.actorId),
        b2: P[e.actorId].role.split(",")[0] + (en ? ". Access ended " + DAY(en) : ""),
        c: what(e, ok),
        d: e.kind === "decide" ? "Revision " + (e.subjectDigest === R.fingerprint(R.subject(1, 1)) ? 1 : 2) : "\u2013",
        e: ok
          ? e.kind === "decide"
            ? later(vr.events.find((x) => x.id === e.id))
            : "Recorded"
          : "Refused: " + SHORT[CAUSE(h.result, e.actorId, KIND[e.kind])],
      };
    };
    const first =
      rev === 1
        ? {
            k: "",
            a: DTM("2026-12-14T08:30:00Z"),
            b: "R. Lindqvist",
            b2: "analyst",
            c: "Submitted RUN-2292 for review.",
            d: "Revision 1",
            e: "Submitted",
          }
        : {
            k: "",
            a: DTM(has(s.rec, "supersede").at),
            b: "A. Okafor",
            b2: "treasurer and owner",
            c: "Opened REV-0132 to replace REV-0131. No decision was copied.",
            d: "Revision 2",
            e: "Opened",
          };
    const hist = [
      first,
      ...vr.history.map(rowOf),
      ...(s.term === 2 && rev === 1
        ? [
            {
              k: s.termAt,
              a: DTM(s.termAt),
              b: "R. Lindqvist",
              b2: "analyst",
              c: "Attached the revised bridge term sheet, USD 600,000.",
              d: "Revision 2",
              e: "Changed",
            },
          ]
        : []),
    ]
      .map((x, i) => [x, i])
      .sort((x, y) => (x[0].k < y[0].k ? -1 : x[0].k > y[0].k ? 1 : x[1] - y[1]))
      .map((x) => x[0]);
    const nRef = vr.history.filter((h) => h.result !== "recorded").length,
      nOk = vr.history.length - nRef,
      sd = R.standing(vr),
      pair = sd.find((d) => sd.some((x) => x !== d && x.at === d.at)),
      pairN = pair ? sd.filter((x) => x.at === pair.at).map((x) => vr.reviewers.find((q) => q.grantId === x.grantId).reviewerId) : [];
    const undecided = (w) => {
      const c = gate(w, vr),
        b = TOOK(vr, w) ? "Took their decision back" : "";
      return c === "recorded"
        ? b
          ? b + ", and can decide again."
          : "Has not decided yet, and still can."
        : (b || "Did not decide") +
            " before " +
            (has(vr, "withdraw_submission")
              ? "the submission was withdrawn. Nobody can decide now."
              : has(vr, "supersede")
                ? "the review closed."
                : "a new review was opened. REV-0132 is needed first."
            ).replace("a new review was opened", b ? "deciding again" : "the submission changed");
    };
    const people = [
      ...vr.reviewers.map((g) => {
        const w = g.reviewerId,
          d = OWN(vr, w),
          mv_ = MOVED(vr, w),
          en = ENDED(vr, w),
          yes = d && /^approve/.test(d.decision);
        const c_ = yes && vu.approvals.includes(w);
        return {
          a: NM(w),
          k: c_ ? fine : !d && vu.outstanding.includes(w) ? trav : "var(--control-border)",
          b: UPP(P[w].role.split(", prepared")[0]) + ". Place " + g.grantId + ", access " + DAY(g.from) + " to " + DAY(en || g.until),
          d: g.conflict
            ? "Excluded for a conflict of interest: prepared the ASM-0007 v4 inputs." + (mv_ ? " Place moved to " + NM(mv_.to) + "." : "")
            : vr.subject.preparerIds.includes(w)
              ? "Excluded: prepared this submission."
              : mv_
                ? "Does not count. " +
                  (TOOK(vr, w) ? "Took their decision back, then their place" : "Place") +
                  " moved to " +
                  NM(mv_.to) +
                  " on " +
                  DAY(mv_.at) +
                  "."
                : yes
                  ? (vr === live && offRev ? "Counts for revision 1 only. " : "Counts. ") +
                    DEC[d.decision][0] +
                    " on " +
                    DAY(d.at) +
                    "." +
                    (en ? " Access ended " + DAY(en) + ". The approval still counts for this exact version." : "")
                  : d
                    ? "Does not count. " +
                      DEC[d.decision][0] +
                      " on " +
                      DAY(d.at) +
                      ", which is not an approval." +
                      (en ? " Access ended " + DAY(en) + ". The dissent stays." : "")
                    : en
                      ? "Does not count. " +
                        (TOOK(vr, w)
                          ? "Took their decision back, then their access ended " + DAY(en) + "."
                          : "Access ended before any decision.")
                      : undecided(w),
        };
      }),
      ...(vr === s.rec2
        ? s.rec.reviewers
            .map((x) => x.reviewerId)
            .filter(
              (w) =>
                (ENDED(s.rec, w) || (w !== "haddad" && w !== "lindqvist" && MOVED(s.rec, w))) &&
                !vr.reviewers.some((x) => x.reviewerId === w),
            )
            .map((w) => ({
              a: NM(w),
              k: "var(--control-border)",
              b: UPP(P[w].role) + ". No place on REV-0132",
              d: ENDED(s.rec, w)
                ? "Does not count. Access ended " + DAY(OUT(w)) + " on REV-0131, so they cannot be given a place here."
                : "Does not count. Their place on REV-0131 moved to " + NM(MOVED(s.rec, w).to) + " before REV-0132 was opened.",
            }))
        : []),
    ];
    // decision form
    const reset2 = {
      dec: "",
      why: "",
      cA: s.term === 2 ? "600,000" : "750,000",
      cD: "31 Jan 2027",
      rD: "29 Jan 2027",
      rA: s.term === 2 ? "600,000" : "750,000",
      rC: "USD",
      cnd: "",
      ...clr,
    };
    const freeId = () => {
      const mineC = live.events.find((e) => e.kind === "decide" && e.grantId === GID(live, who) && e.conditions.length);
      if (mineC) return mineC.conditions[0].id;
      const used = new Set(
        [s.rec, s.rec2]
          .filter(Boolean)
          .flatMap((r) => r.events)
          .filter((e) => e.kind === "decide")
          .flatMap((e) => e.conditions.map((c) => c.id)),
      );
      if (!used.has("CND-01") && rk === "rec") return "CND-01";
      return ["02", "04", "05", "06", "08", "09", "10"].map((x) => "CND-" + x).find((x) => !used.has(x));
    };
    const decideGo = () => {
      if (!s.dec) {
        bad({ de: "Choose a decision." }, "de");
        return;
      }
      const mk = (note, c) => ({
          ...R.ev(eid, at, who, "decide"),
          grantId: GID(live, who),
          subjectDigest: curD,
          decision: s.dec,
          rationaleRef: note,
          conditions: c,
        }),
        cnd = s.dec === "approve_with_conditions";
      if (okMe !== "recorded") {
        send(
          "dc",
          "decide",
          mk(nid, cnd ? [{ id: "CND-99", statement: "none", dueAt: "2027-01-31T23:59:59Z", amount: { currency: "USD", minor: "1" } }] : []),
          () => "",
        );
        return;
      }
      if (s.dec === "approve" && mine && mine.conditions.length) {
        bad(
          {
            de:
              "This would drop your condition " +
              mine.conditions[0].id +
              ". Choose Approve with a condition to change it, or take your decision back first. The dropped condition then stays visible in what travels.",
          },
          "de",
        );
        return;
      }
      const er = {},
        cm = R.cents(s.cA),
        cd = pday(s.cD),
        rs = WS(s.why);
      if (cnd && !cm) er.cA = "Enter an amount above zero with at most two decimals, such as 750,000.";
      if (cnd && !cd) er.cD = "Enter a date such as 31 Jan 2027.";
      else if (cnd && DUE(cd) <= at) er.cD = "The last day must be " + dT + " or later.";
      else if (cnd && cd > "2028-12-31") er.cD = "The plan ends in Dec 2028. Enter a date up to 31 Dec 2028.";
      if (rs.length < 10) er.wy = "Give a reason of at least 10 characters. It stays with the decision.";
      const k0 = ["cA", "cD", "wy"].find((k) => er[k]);
      if (k0) {
        bad(er, k0);
        return;
      }
      const cl = cnd
        ? [
            {
              id: freeId(),
              statement: "The bridge closes for this amount by this date",
              dueAt: DUE(cd),
              amount: { currency: "USD", minor: cm },
            },
          ]
        : [];
      if (
        mine &&
        mine.decision === s.dec &&
        s.notes[mine.rationaleRef] === rs &&
        R.canon(mine.conditions) === R.canon(cl) &&
        !cs.some((c) => c.by === who && (c.st === "reassess" || c.st === "expired"))
      ) {
        say_("dc", "Already recorded on " + DAY(mine.at) + ". Counted once.");
        return;
      }
      send(
        "dc",
        "decide",
        mk(nid, cl),
        (r) =>
          nm +
          " " +
          DEC[s.dec][0].toLowerCase() +
          (cl.length ? " " + cl[0].id : "") +
          " on " +
          lid +
          ", revision " +
          s.term +
          ". " +
          APR(usageOf(r).approvals.length) +
          ". May it be used? " +
          answer(usageOf(r), r),
        () => ({ dec: "", why: "", notes: { ...s.notes, [nid]: rs }, view: "" }),
      );
    };
    // bridge receipt
    const cc = cs.find((c) => c.id === s.cnd) || cs[0],
      dAdd = (i, n) => ISO(Date.parse(i.slice(0, 10) + "T00:00:00Z") + n * 864e5),
      lastD = DAYS[DAYS.length - 1].slice(0, 10),
      okD = cc ? [[dAdd(cc.due, -2), lastD + "T00:00:00Z"].sort()[0], "2026-12-14T00:00:00Z"].sort()[1] : "",
      exs = cc
        ? [
            ["Right amount, on time", okD, R.usd(cc.amt.minor).slice(4)],
            ["Wrong amount", okD, cc.amt.minor === "60000000" ? "750,000" : "600,000"],
            ["Right amount, one day late", dAdd(cc.due, 1), R.usd(cc.amt.minor).slice(4)],
          ].filter((x) => x[1].slice(0, 10) <= lastD)
        : [];
    const rcGo = () => {
      const mk = (c, d, a, q) => ({
        ...R.ev(eid, at, who, "evidence_for_condition"),
        grantId: GID(live, who),
        conditionId: c,
        occurredAt: d,
        amount: { currency: q, minor: a },
        evidenceDigest: R.fingerprint(["receipt", c, d, q, a]),
      });
      if (okMe !== "recorded" && okMe !== "stale_revision") {
        send("rc", "receipt", mk(cc ? cc.id : "CND-01", at, "1", "USD"), () => "");
        return;
      }
      if (!cc) {
        say_("rc", "No condition is in force on " + lid + ", so there is nothing to record a receipt against.");
        return;
      }
      const er = {},
        a = R.cents(s.rA),
        d = pday(s.rD);
      if (!d) er.rD = "Enter a date such as 29 Jan 2027.";
      else if (d + "T00:00:00Z" > at)
        er.rD = "A receipt cannot be dated after today, which is " + dT + " on this page. Choose a later date in “Date of the next entry”.";
      else if (d < "2026-12-14") er.rD = "The bridge was still open when the review was submitted. Enter 14 Dec 2026 or later.";
      if (!a) er.rA = "Enter an amount above zero with at most two decimals, such as 750,000.";
      const k0 = ["rD", "rA"].find((k) => er[k]);
      if (k0) {
        bad(er, k0);
        return;
      }
      const e = mk(cc.id, d + "T00:00:00Z", a, s.rC);
      if (cc.rc && cc.rc.evidenceDigest === e.evidenceDigest) {
        say_("rc", "This receipt is already recorded. " + cc.id + " reads: " + cc.word.toLowerCase() + ".");
        return;
      }
      send("rc", "receipt", e, (r) => {
        const U = usageOf(r),
          c = CONDS(r, U).find((x) => x.id === cc.id);
        return (
          "Receipt recorded for " +
          cc.id +
          ". It now reads: " +
          c.word.toLowerCase() +
          ". " +
          c.why +
          " May the result be used? " +
          answer(U, r)
        );
      });
    };
    const CP = (() => {
      const b = R.rev0131(),
        b2 = R.recordReview(b, R.decide("T-1", R.NOW, "osei", b.subjectDigest, "approve", "N-06")).record,
        late = "2027-02-05T09:00:00Z";
      return [
        ["Right amount, on time", "2027-01-29", "75000000", "USD"],
        ["One cent short", "2027-01-29", "74999999", "USD"],
        ["Smaller bridge", "2027-01-29", "60000000", "USD"],
        ["Other currency", "2027-01-29", "75000000", "EUR"],
        ["One day late", "2027-02-01", "75000000", "USD"],
      ].map(([a, d, c, q]) => {
        const r = R.recordReview(b2, R.receipt("T-2", late, "weber", "CND-01", d + "T00:00:00Z", c, q)).record,
          U = R.downstreamUse(r, b.subjectDigest, late);
        return {
          a,
          b: MON({ currency: q, minor: c }) + ", closed " + DAY(d),
          c:
            { met: "Met", reassess: "Needs a new decision" }[U.conditions[0].state] +
            (U.allowed ? ", so the result may be used for the board cash section" : ""),
          k: U.allowed ? fine : stop,
        };
      });
    })();
    // access and handover
    const aGid = GID(live, s.tgt),
      adm = (kind) => {
        const e = kind === "access" ? { ...R.ev(eid, at, who, "revoke_grant"), grantId: aGid } : { ...seatE(s.tgt, s.to), actorId: who },
          g = NM(s.tgt),
          own = OWN(live, s.tgt);
        if (who === "okafor" && !wd && live.reviewers.some((x) => x.reviewerId === s.tgt)) {
          if (kind === "access" && MOVED(live, s.tgt)) {
            say_("ac", refusal("grant_inactive", who, kind));
            return;
          }
          if (kind === "move" && barred(s.to)) {
            const t = "Not recorded. " + barred(s.to) + " This check is proposed.";
            if (!(s.msg && s.msg.t === t)) act(nm + " was refused. " + t.slice(14), { msg: { k: "ac", t }, er: {} });
            foc("ac1551");
            return;
          }
        }
        send("ac", kind, e, (r) =>
          kind === "access"
            ? g +
              "\u2019s access to " +
              lid +
              " ended on " +
              DAY(at) +
              " in this simulation. " +
              (own
                ? "Their decision stays in the history with name and date." +
                  (/^approve/.test(own.decision) ? " The approval still counts for this exact version." : " The dissent still travels.")
                : "They hold no decision, so A. Okafor can still hand the place over.") +
              " May the result be used? " +
              answer(usageOf(r), r)
            : g +
              "\u2019s place moved to " +
              NM(s.to) +
              ". No decision was copied: still " +
              APR(usageOf(r).approvals.length) +
              ". " +
              NM(s.to) +
              " has to decide for themselves.",
        );
      };
    // changed submission and new review
    const S1 = R.subject(1, 1),
      diff = R.changedFields(S1, curS),
      ch2 = (k) => (diff.includes(k) ? "Changed" : "Same"),
      T1 = "USD 750,000, closing by 31 Jan 2027",
      T2 = "USD 600,000, closing by 31 Jan 2027";
    const termGo = () => {
      if (who !== "lindqvist" || wd) {
        const t = "Not recorded. " + (wd ? closed(live) : "Only R. Lindqvist, who prepared the submission, can change it.");
        if (!(s.msg && s.msg.t === t)) act(nm + " was refused. " + t.slice(14), { msg: { k: "rp", t }, er: {} });
        foc("rp1551");
        return;
      }
      act("R. Lindqvist attached the revised bridge term sheet. The submission is now revision 2.", {
        term: 2,
        termAt: at,
        last: at,
        lock: s.day,
        er: {},
        cA: "600,000",
        rA: "600,000",
        msg: {
          k: "rp",
          t: "Revision 2 is now current. One item changed: the bridge term sheet, from USD 750,000 to USD 600,000. REV-0131 covers revision 1 only, so the result may not be used until a new review decides.",
        },
      });
      foc("rp1551");
    };
    const openGo = () => {
      if (who === "okafor" && s.term === 2 && !wd && cannot) {
        say_(
          "rp",
          plan.length < 2
            ? "Not opened. Fewer than two reviewers still have access, so two approvals could never be reached."
            : "Not opened. The access of " + pplOf(gone) + " ended, and nobody new is left to take that place.",
        );
        return;
      }
      send(
        "rp",
        "replace",
        { ...R.ev(eid, at, who, "supersede"), bySubjectDigest: curD },
        () => "REV-0132 is open on revision 2 with 0 of 2 approvals. No decision was copied. REV-0131 is closed and stays readable above.",
        () => ({
          rec2: R.openReview(
            R.subject(2, 2),
            plan.map((w) => R.GRANTS[w]),
          ),
          view: "",
          dec: "",
          why: "",
          cnd: "",
        }),
      );
    };
    const wdGo = () =>
      send(
        "rp",
        "withdraw",
        R.ev(eid, at, who, "withdraw_submission"),
        () => "The submission is withdrawn. Earlier decisions stay readable. No new decision can be added to " + lid + ".",
        () => ({ dec: "", why: "" }),
      );
    // awkward cases, always on a fresh copy of REV-0131 as it stood on 15 Dec 2026
    const CASE = (key) => {
        const b = R.rev0131(),
          D = b.subjectDigest,
          D2 = R.fingerprint(R.subject(2, 2)),
          y = (id, w, d = "approve", dg = D) => R.decide(id, R.NOW, w, dg, d, "N-06");
        // run the steps on a copy. every row is the line that the step added to its history, beside what was expected
        const run = (r, steps, t) => {
          const q = TRY(r, ...steps.map((x) => x[1])),
            L = q.r.history.slice(r.history.length);
          return {
            t:
              t +
              " " +
              R.downstreamUse(q.r, q.r.subjectDigest, R.NOW).approvals.length +
              " of 2 approvals afterwards. The history gained " +
              L.length +
              (L.length === 1 ? " line." : " lines."),
            l: steps.map(([a, e, x], i) => ({
              a: DTM(L[i].at),
              b: NM(L[i].actorId),
              c: a,
              v: "Revision " + ((e.subjectDigest || e.bySubjectDigest) === D2 ? 2 : 1),
              d: UPP(SHORT[x]),
              e: UPP(SHORT[L[i].result]),
              f: x === L[i].result ? "As expected" : "Different",
            })),
          };
        };
        if (key === "dup")
          return run(
            b,
            [
              ["Approves", y("E-06", "osei"), "recorded"],
              ["The same entry arrives again", y("E-06", "osei"), "duplicate"],
              ["The same entry number, changed to a rejection", { ...y("E-06", "osei"), decision: "reject" }, "event_id_conflict"],
            ],
            "The approval is counted once.",
          );
        if (key === "mis") {
          const o = R.openReview(R.subject(1, 1, true), R.FIRST()),
            d = o.subjectDigest;
          return run(
            { ...o, reviewers: [...o.reviewers, R.GRANTS.osei] },
            [
              ["Approves without ATT-02", y("T-1", "okafor", "approve", d), "attachment_missing"],
              ["Approves without ATT-02", y("T-2", "osei", "approve", d), "attachment_missing"],
              ["Asks for changes", y("T-3", "weber", "request_changes", d), "recorded"],
            ],
            "Without ATT-02 nobody can approve, but a reviewer can still ask for changes.",
          );
        }
        if (key === "old")
          return run(
            b,
            [["Approves, naming revision 2", y("E-06", "osei", "approve", D2), "stale_revision"]],
            "REV-0131 covers revision 1, so an approval that names another revision does not count.",
          );
        if (key === "own")
          return run(
            b,
            [["Approves their own submission", y("E-06", "lindqvist"), "self_review"]],
            "Holding a reviewer place does not help: whoever prepared the submission cannot decide on it.",
          );
        return run(
          b,
          [
            ["Replaces the review", { ...R.ev("E-06", R.NOW, "okafor", "supersede"), bySubjectDigest: D2 }, "recorded"],
            ["Approves the old review", y("E-07", "osei"), "review_closed"],
          ],
          "A replaced review stays readable and takes no new decision.",
        );
      },
      CS = [
        ["dup", "Same decision twice"],
        ["mis", "Missing attachment"],
        ["old", "Another revision"],
        ["own", "Approving own work"],
        ["cls", "Deciding on a replaced review"],
      ],
      cAll = CS.map(([k]) => CASE(k)),
      cOk = cAll.filter((x) => x.l.every((y) => y.f === "As expected")).length,
      cSel = cAll[CS.findIndex(([k]) => k === s.cs)] || { l: [], t: "" };
    const W0 = RUNW(0),
      W6 = RUNW(600000),
      W7 = RUNW(750000),
      wNow = s.term === 2 ? W6 : W7,
      mAt = (k) => (s.msg && s.msg.k === k ? s.msg.t : ""),
      E1 = { de: "", wy: "", cA: "", cD: "", rD: "", rA: "", ...s.er },
      fv = (k) => (e) => set({ [k]: e.target.value, ...clr });
    const lead = answer(u, live),
      fpr = live.subjectDigest,
      park = who === "park",
      no_ = wd ? "Withdrawn, not for use" : park ? "Not for use" : "Draft only, not for use",
      nAp = APR(u.approvals.length) + " (" + lid + ")",
      travels = u.allowed
        ? "Approved, " + nAp + "."
        : wd
          ? "Withdrawn. " + wdT + ". Not for use. It had " + nAp + (offRev ? ", for revision 1 only" : "") + "."
          : (park ? "Not for use" : "Draft only") +
            ". " +
            (u.status === "stale_revision"
              ? UPP(whyNot(u, live)) + "."
              : u.status === "pending"
                ? "RUN-2292 is not approved: " + nAp + "." + (whyNot(u, live) ? " Also, " + whyNot(u, live) + "." : "")
                : nAp + ", but " + whyNot(u, live) + "."),
      tgtO = u.allowed ? "Not covered. This use needs its own review" : no_;
    const pickDay = DAYS.map((d, i) =>
      ch(s.day === i, DAY(d) + (i < s.lock ? " (passed)" : ""), () => {
        if (i === s.day) return;
        if (i < s.lock) {
          set({
            msg: {
              k: "dy",
              t:
                "The history already has an entry on " +
                DAY(DAYS[s.lock]) +
                ", so this page cannot go back before it. Reset demo starts again.",
            },
            er: {},
          });
          return;
        }
        set({ day: i, ...clr });
      }),
    );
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
        k1: u.approvals.length > need ? String(u.approvals.length) : u.approvals.length + " of " + need,
        k1s:
          u.approvals.length < need
            ? u.outstanding.length
              ? "Still to decide: " + pplOf(u.outstanding)
              : wd
                ? "Review closed, nobody can decide"
                : u.status === "stale_revision"
                  ? "Nobody can decide until REV-0132 is open"
                  : "Nobody else is waiting to decide"
            : wd
              ? "Review closed, nobody can decide"
              : u.status === "stale_revision"
                ? "For revision 1 only"
                : need + " needed, so enough are in",
        k2: cs.length ? (cs.length > 1 ? cs.length + " conditions" : MON(cs[0].amt)) : gonC.length ? "None in force" : "None",
        k2s:
          (cs.length
            ? cs.length > 1
              ? cs.map((c) => c.id + ": " + c.word.toLowerCase()).join(". ")
              : "Must close by " + DAY(cs[0].due) + ". " + cs[0].word
            : gonC.length
              ? ""
              : "No condition on " + lid) +
          (gonC.length ? (cs.length ? ". " : "") + "Earlier: " + gonC.map((c) => c.brief).join(", ") : ""),
        k3: String(u.dissent.length),
        k3s: u.dissent.length
          ? pplOf(u.dissent.map((d) => d.reviewerId)) + ". Travels with the result"
          : earlier.length
            ? "Earlier, in REV-0131: " + pplOf(earlier.map((d) => d.reviewerId))
            : "No dissent in force",
        k4: W0.end,
        hT: lead,
        hD:
          "On " +
          dT +
          sim +
          ", " +
          lid +
          (wd
            ? " is closed. It covered"
            : u.status === "stale_revision"
              ? " no longer covers the current submission. It covered"
              : " is the review that decides. It covers") +
          " RUN-2292 on ASM-0007 v4, revision " +
          (rk === "rec" ? 1 : 2) +
          ".",
        why,
        nx: step,
        days: pickDay,
        dy: mAt("dy"),
        hasV: !!s.rec2,
        vws: [
          ch(vr !== s.rec, "REV-0132, " + (wd ? "withdrawn" : "current"), () => set({ view: "" })),
          ch(vr === s.rec, "REV-0131, closed", () => set({ view: "old" })),
        ],
        vT:
          vid +
          " covers revision " +
          rev +
          ": RUN-2292, ASM-0007 v4, its evidence, three attachments and the board cash section. " +
          (rev === 1 && s.rec2 ? "Replaced by REV-0132 on " + DAY(has(s.rec, "supersede").at) + ". " : "") +
          "Demo fingerprint " +
          vr.subjectDigest +
          ".",
        hiT: vr.history.length
          ? vr.history.length +
            (vr.history.length > 1 ? " entries" : " entry") +
            " since it was opened: " +
            nOk +
            " recorded, " +
            nRef +
            " refused." +
            (pairN.length ? " " + pplOf(pairN) + " decided in the same minute, and both decisions stand." : "")
          : "No reviewer has decided yet.",
        hist,
        people,
        pC: "Who counts towards the " + need + " approvals on " + vid,
        hC: "History of " + vid + ", oldest first, times in UTC",
        who,
        setWho: (e) => {
          const v = e.target.value;
          if (v !== s.who) set({ who: v, ...reset2 });
        },
        can:
          okMe === "recorded"
            ? nm +
              " can decide on " +
              lid +
              "." +
              (mine
                ? " Their decision now: " +
                  DEC[mine.decision][0].toLowerCase() +
                  (mine.conditions.length ? " " + mine.conditions[0].id : "") +
                  ". A new one replaces it, and the old one stays in the history."
                : TOOK(live, who)
                  ? " They took their decision back and can decide again."
                  : " They have not decided yet.")
            : nm + " cannot decide on " + lid + ". " + refusal(okMe, who, "decide"),
        dec: s.dec,
        setDec: fv("dec"),
        why2: s.why,
        setWhy: fv("why"),
        cA: s.cA,
        setCA: fv("cA"),
        cD: s.cD,
        setCD: fv("cD"),
        isC: s.dec === "approve_with_conditions",
        err: E1,
        decideGo,
        mine: !!mine && okMe !== "grant_inactive" && okMe !== "review_closed",
        backGo: () =>
          send(
            "dc",
            "retract",
            { ...R.ev(eid, at, who, "retract"), grantId: GID(live, who) },
            (r) =>
              nm +
              " took their decision back. It stays in the history. " +
              APR(usageOf(r).approvals.length) +
              ". May the result be used? " +
              answer(usageOf(r), r),
          ),
        dc: mAt("dc"),
        dT,
        cds: cs.map((c) => ({
          t: c.id + ": bridge of " + c.terms,
          w: c.word,
          s: "Set by " + NM(c.by) + ". " + c.why,
          c: c.st === "met" ? fine : c.st === "open" ? trav : stop,
        })),
        noC: !cs.length,
        noCT:
          "No condition is in force on " +
          lid +
          ". " +
          (wd ? "" : "A reviewer sets one by approving with a condition.") +
          gonC.map((c) => " Earlier condition: " + c.t).join(""),
        g3: cs.some((c) => c.st === "reassess"),
        many: cs.length > 1,
        cps: cs.map((c) => ch(c === cc, c.id, () => set({ cnd: c.id, ...clr }))),
        hasX: !!cc,
        exs: exs.map(([t, d, a]) =>
          ch(pday(s.rD) === d.slice(0, 10) && R.cents(s.rA) === R.cents(a) && s.rC === "USD", t, () =>
            set({ rD: DAY(d), rA: a, rC: "USD", ...clr }),
          ),
        ),
        rD: s.rD,
        setRD: fv("rD"),
        rA: s.rA,
        setRA: fv("rA"),
        rC: s.rC,
        setRC: fv("rC"),
        rcGo,
        rc: mAt("rc"),
        cp: CP,
        wiL:
          "What-if, not part of RUN-2292: with USD " +
          (s.term === 2 ? "600,000" : "750,000") +
          " added, month-end cash still falls below zero in " +
          wNow.mon +
          " instead of " +
          W0.mon +
          ". The bridge moves the shortfall. It does not remove it.",
        wiT: s.wi ? "on" : "off",
        wiP: s.wi ? "true" : "false",
        wiF: () => set({ wi: !s.wi }),
        wiO: s.wi,
        wi: [
          ["No bridge, as in RUN-2292", W0],
          ["USD 600,000 added", W6],
          ["USD 750,000 added", W7],
        ].map(([a, w]) => ({ a, b: w.mon + ", " + w.low, c: String(w.i), d: w.end })),
        trT: travels,
        trv: [
          ["Review", lid + ", policy POL-REV r3 (demo)"],
          ["Exact version", fpr + " (demo fingerprint)"],
          ...(offRev
            ? [
                [
                  wd ? "Last submitted" : "Current revision",
                  "Revision " +
                    s.term +
                    ", with a bridge of USD 600,000. " +
                    (wd ? "Withdrawn, and no review covers it." : "No review covers it yet."),
                ],
              ]
            : []),
          ["Scope", "Board cash section"],
          [
            "Approved by",
            u.approvals.length
              ? AND(u.approvals.map((w) => NM(w) + (gone.includes(w) ? " (access ended " + DAY(ENDED(live, w)) + ")" : ""))) +
                (offRev ? ", for revision 1 only" : "")
              : wd
                ? "Nobody"
                : "Nobody yet",
          ],
          ["Dissent", u.dissent.length ? u.dissent.map(saidOf).join(" ") : "None in force"],
          ...(earlier.length ? [["Earlier dissent", "REV-0131, not answered. " + earlier.map(saidOf).join(" ")]] : []),
          ["Condition", cs.length ? cs.map((c) => c.id + ": bridge of " + c.terms + ". " + c.word + ".").join(" ") : "None in force"],
          ...(gonC.length ? [["Earlier condition", gonC.map((c) => c.t).join(" ")]] : []),
        ].map(([k, v]) => ({ k, v })),
        tgs: [
          park
            ? { a: "Report RPT-0042", b: "Downside not included", c: "Version 1 leaves the downside out." }
            : {
                a: "Report RPT-0042, downside section",
                b: tgtO,
                c:
                  "Version 1 leaves the downside out. The open draft includes it and " +
                  (u.allowed
                    ? "stays blocked, because " + lid + " covers the board cash section only."
                    : wd
                      ? "stays blocked, because the submission was withdrawn."
                      : offRev
                        ? "stays blocked. No review covers revision " + s.term + ", and this memo needs its own."
                        : "stays blocked. " + lid + " is not approved, and this memo needs its own review."),
              },
          { a: "Funding submission", b: tgtO, c: "Nothing is submitted from here." },
          {
            a: "Export of the review record",
            b: u.allowed ? "Approved, with the lines above" : no_,
            c: "Would also list who decided, and refused attempts.",
          },
        ],
        mvT: moveNo(s.tgt, s.to)
          ? "This hand-over would be refused. " + moveNo(s.tgt, s.to)
          : "A. Okafor can hand " + NM(s.tgt) + "\u2019s place to " + NM(s.to) + ".",
        tgt: s.tgt,
        setTgt: fv("tgt"),
        to: s.to,
        setTo: fv("to"),
        revGo: () => adm("access"),
        movGo: () => adm("move"),
        ac: mAt("ac"),
        cntT: gone.length
          ? "The access of " +
            pplOf(gone) +
            " ended after they approved. " +
            (gone.length > 1 ? "Their approvals still count" : "That approval still counts") +
            " for revision " +
            (s.rec2 ? 2 : 1) +
            ", so " +
            lid +
            " has " +
            APR(u.approvals.length) +
            "."
          : "No approver on " + lid + " has lost access. " + lid + " has " + APR(u.approvals.length) + ".",
        cur: wd ? "Last submitted" : "Current",
        cmT: wd
          ? wdT +
            ". " +
            (s.term === 1
              ? "Nothing had changed: it is the revision REV-0131 covers."
              : "One item had changed: the bridge term sheet ATT-02, from USD 750,000 to USD 600,000. " +
                (s.rec2 ? "REV-0132 covers it." : "No review covers that revision."))
          : s.term === 1
            ? "Nothing changed. The current submission is still revision 1, the one REV-0131 covers."
            : "One item changed: the bridge term sheet ATT-02, from USD 750,000 to USD 600,000. The current submission is revision 2" +
              (s.rec2 ? ", which REV-0132 covers." : ", and no review covers it yet."),
        caT: s.ca ? "on" : "off",
        caP: s.ca ? "true" : "false",
        caF: () => set({ ca: !s.ca }),
        cmH: s.ca || s.term === 2,
        cmC: s.ca ? "Submitted and current, every item" : "What changed",
        cmp: [
          ["Run", "RUN-2292", "RUN-2292", "runDigest"],
          ["Assumptions", "ASM-0007 v4", "ASM-0007 v4", "assumptionsDigest"],
          ["Evidence", "Evidence for RUN-2292", "Evidence for RUN-2292", "evidenceDigest"],
          ["Scope", "Board cash section", "Board cash section", "scope"],
          ["ATT-01", "Month-end cash table", "Month-end cash table", "attachment ATT-01"],
          ["ATT-02", "Bridge term sheet, " + T1, "Bridge term sheet, " + (s.term === 2 ? T2 : T1), "attachment ATT-02"],
          ["ATT-03", "Inputs of ASM-0007 v4", "Inputs of ASM-0007 v4", "attachment ATT-03"],
        ]
          .map(([a, b, c, k]) => ({ a, b, c, d: ch2(k) }))
          .concat([{ a: "Demo fingerprint", b: R.fingerprint(S1), c: curD, d: curD === R.fingerprint(S1) ? "Same" : "Changed" }])
          .filter((x) => s.ca || x.d === "Changed"),
        t1: s.term === 1,
        noR2: !s.rec2,
        noW: !wd,
        termGo,
        openGo,
        wdGo,
        rp: mAt("rp"),
        plT:
          plan.length < 2
            ? "Too few reviewers still have access, so it could not be opened now."
            : noNew
              ? "The access of " + pplOf(gone) + " ended, and nobody new is left to take that place, so it could not be opened now."
              : "It copies no decision. It would start with 0 of 2 approvals and these reviewers: " + pplOf(plan) + ".",
        css: CS.map(([k, t]) => ch(s.cs === k, t, () => set({ cs: s.cs === k ? "" : k }))),
        csO: !!s.cs,
        csL: cSel.l,
        csT: cSel.t,
        awT: cOk + " of " + CS.length + " cases end as expected. Open one to see each step and its history lines.",
        owT: s.ow ? "on" : "off",
        owP: s.ow ? "true" : "false",
        owF: () => set({ ow: !s.ow }),
        owO: s.ow,
        back: {
          next: this.back(NEXT1(), "out1551"),
          empty: this.back(EMPTY(), "out1551"),
          denied: this.back({ who: "park" }, "can1551"),
          stale: this.back({ term: 2, termAt: R.NOW, last: R.NOW, who: "okafor", cA: "600,000", rA: "600,000" }, "cm1551"),
          rec: this.back({}, "hi1551"),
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
