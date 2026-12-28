// #1537 Source permission decision for a dataset version: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const P = (() => {
  const ms = (t) => Date.parse(t),
    uniq = (a) => [...new Set(a)];
  const canon = (v) =>
    Array.isArray(v)
      ? "[" + v.map(canon).join(",") + "]"
      : v && typeof v === "object"
        ? "{" +
          Object.keys(v)
            .sort()
            .map((k) => JSON.stringify(k) + ":" + canon(v[k]))
            .join(",") +
          "}"
        : JSON.stringify(v);
  const fp = (v) => {
    const s = canon(v);
    let a = 0x811c9dc5,
      b = 0x1b873593;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ (c + i), 2246822519) >>> 0;
    }
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  };
  const NOW = "2026-12-15T11:00:00Z",
    ORG = "northwind-demo";

  const OPS = [
    "ingest",
    "cache",
    "store",
    "compute",
    "historical_replay",
    "ai_inference",
    "ai_training",
    "derived_statistics",
    "external_reporting",
    "redistribution",
  ];
  const OUT = ["external_reporting", "redistribution"],
    TOTALS = ["period_total", "group_mean", "group_count"],
    SAME = ["identity", "mask", "rename"];
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v),
    str = (v) => typeof v === "string" && v.length > 0;
  const id = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v),
    ids = (v) => Array.isArray(v) && v.every(id);
  const time = (v) => {
    const m = typeof v === "string" && /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?Z$/.exec(v);
    return !!m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate();
  };
  const priv = (v) => typeof v === "string" && /^private:[A-Za-z0-9._-]{1,120}$/.test(v),
    keys = (o, k) => isObj(o) && Object.keys(o).length === k.length && k.every((x) => x in o);
  const okGrant = (g) =>
    keys(g, ["state", "roles", "purposes", "recipients", "transformations"]) &&
    ["permitted", "denied", "unknown"].includes(g.state) &&
    ids(g.roles) &&
    ids(g.purposes) &&
    ids(g.recipients) &&
    Array.isArray(g.transformations) &&
    g.transformations.every((x) => TOTALS.includes(x));
  const okTerms = (t) =>
    keys(t, [
      "sourceId",
      "sourceVersion",
      "organizationId",
      "revision",
      "recordedAt",
      "effectiveFrom",
      "effectiveUntil",
      "seller",
      "rightsOwner",
      "signedTerms",
      "basis",
      "territories",
      "requiredNotices",
      "gaps",
      "grants",
      "reviewOwner",
      "onLapse",
      "retainEvidenceDigest",
    ]) &&
    [t.sourceId, t.sourceVersion, t.organizationId, t.reviewOwner].every(id) &&
    Number.isSafeInteger(t.revision) &&
    t.revision > 0 &&
    [t.recordedAt, t.effectiveFrom, t.effectiveUntil].every(time) &&
    priv(t.seller) &&
    (t.rightsOwner === null || priv(t.rightsOwner)) &&
    (t.signedTerms === null || priv(t.signedTerms)) &&
    ["signed_agreement", "synthetic_fixture", "public_url", "committed_file", "code_licence"].includes(t.basis) &&
    ids(t.territories) &&
    t.territories.length > 0 &&
    Array.isArray(t.requiredNotices) &&
    t.requiredNotices.every(str) &&
    Array.isArray(t.gaps) &&
    t.gaps.every(
      (g) =>
        keys(g, ["component", "concern", "note"]) &&
        ["proprietary", "upstream"].includes(g.component) &&
        ["ownership", "maintenance"].includes(g.concern) &&
        str(g.note),
    ) &&
    isObj(t.grants) &&
    Object.keys(t.grants).every((k) => OPS.includes(k) && okGrant(t.grants[k])) &&
    ["hold", "delete"].includes(t.onLapse) &&
    typeof t.retainEvidenceDigest === "boolean" &&
    ms(t.effectiveFrom) < ms(t.effectiveUntil) &&
    (t.basis !== "signed_agreement" || (t.signedTerms !== null && t.rightsOwner !== null));
  const okField = (f) =>
    (keys(f, ["name", "sourceId", "sourceVersion"]) && [f.name, f.sourceId, f.sourceVersion].every(id)) ||
    (keys(f, ["name", "from", "transformation"]) &&
      id(f.name) &&
      ids(f.from) &&
      f.from.length > 0 &&
      [...TOTALS, ...SAME].includes(f.transformation));
  const okRequest = (r) =>
    keys(r, [
      "organizationId",
      "projectId",
      "subjectId",
      "role",
      "purpose",
      "operation",
      "territory",
      "evaluatedAt",
      "recipientId",
      "outputs",
      "fields",
    ]) &&
    [r.organizationId, r.projectId, r.subjectId, r.role, r.purpose, r.territory].every(id) &&
    OPS.includes(r.operation) &&
    time(r.evaluatedAt) &&
    (r.recipientId === null || id(r.recipientId)) &&
    ids(r.outputs) &&
    r.outputs.length > 0 &&
    Array.isArray(r.fields) &&
    r.fields.length > 0 &&
    r.fields.every(okField);
  const refused = (reason, r) => ({
    outcome: "denied",
    reasons: [reason],
    operation: r ? r.operation : null,
    evaluatedAt: r ? r.evaluatedAt : null,
    sources: [],
    notices: [],
  });
  function lineage(r) {
    // every route from an output back to a source column; null when a field is missing, repeated or circular
    const by = new Map(r.fields.map((f) => [f.name, f]));
    if (by.size !== r.fields.length) return null;
    const paths = [];
    const walk = (name, steps, open) => {
      const f = by.get(name);
      if (!f || open.has(name) || paths.length > 1000) return false;
      if ("sourceId" in f) {
        paths.push({ sourceId: f.sourceId, sourceVersion: f.sourceVersion, steps });
        return true;
      }
      const next = new Set(open).add(name);
      return f.from.every((p) => walk(p, [...steps, f.transformation], next));
    };
    return r.outputs.every((o) => walk(o, [], new Set())) ? paths : null;
  }
  const inForce = (terms, r, s, v) => {
    const known = terms.filter(
        (t) => t.organizationId === r.organizationId && t.sourceId === s && t.sourceVersion === v && ms(t.recordedAt) <= ms(r.evaluatedAt),
      ),
      top = Math.max(...known.map((t) => t.revision));
    return known.filter((t) => t.revision === top);
  };
  function assess(t, r, paths) {
    const x = [],
      at = ms(r.evaluatedAt),
      out = OUT.includes(r.operation),
      raw = paths.some((p) => !p.steps.some((s) => TOTALS.includes(s)));
    if (t.basis !== "signed_agreement" && t.basis !== "synthetic_fixture") x.push("basis_is_not_a_licence");
    if (at < ms(t.effectiveFrom)) x.push("terms_not_yet_effective");
    if (at >= ms(t.effectiveUntil)) x.push("terms_expired");
    if (!t.territories.includes(r.territory)) x.push("territory_not_covered");
    if (t.gaps.some((g) => g.concern === "ownership")) x.push("ownership_unresolved");
    for (const op of uniq([r.operation, ...(out ? [raw ? "redistribution" : "derived_statistics"] : [])])) {
      const g = t.grants[op];
      if (!g || g.state === "unknown") {
        x.push("permission_unknown:" + op);
        continue;
      }
      if (g.state === "denied") {
        x.push("permission_denied:" + op);
        continue;
      }
      if (!g.roles.includes(r.role)) x.push("role_not_covered:" + op);
      if (!g.purposes.includes(r.purpose)) x.push("purpose_not_covered:" + op);
      if (out && op === r.operation) {
        if (r.recipientId === null || !g.recipients.includes(r.recipientId)) x.push("recipient_not_covered:" + op);
        if (!raw && !paths.every((p) => p.steps.some((s) => g.transformations.includes(s)))) x.push("transformation_not_covered:" + op);
      }
    }
    return uniq(x).sort();
  }
  const key = (s) => s.sourceId + "@" + s.sourceVersion,
    rkey = (s) => key(s) + "#" + s.revision;
  function decide(r, terms) {
    if (!okRequest(r)) return refused("request_invalid");
    if (!Array.isArray(terms) || !terms.every(okTerms)) return refused("terms_invalid", r);
    if (OUT.includes(r.operation) !== (r.recipientId !== null)) return refused("recipient_mismatch", r);
    const paths = lineage(r);
    if (!paths) return refused("lineage_unresolved", r);
    const by = new Map();
    for (const p of paths) by.set(key(p), [...(by.get(key(p)) || []), p]);
    const notices = new Set();
    const sources = [...by.values()]
      .map((g) => {
        const { sourceId, sourceVersion } = g[0],
          f = inForce(terms, r, sourceId, sourceVersion);
        if (!f.length) return { sourceId, sourceVersion, revision: null, reasons: ["terms_missing"], reviewOwner: null };
        if (f.length > 1)
          return { sourceId, sourceVersion, revision: f[0].revision, reasons: ["terms_conflict"], reviewOwner: f[0].reviewOwner };
        f[0].requiredNotices.forEach((n) => notices.add(n));
        return { sourceId, sourceVersion, revision: f[0].revision, reasons: assess(f[0], r, g), reviewOwner: f[0].reviewOwner };
      })
      .sort((a, b) => (key(a) < key(b) ? -1 : 1));
    const reasons = uniq(sources.flatMap((s) => s.reasons)).sort();
    return {
      outcome: reasons.length ? "denied" : "permitted",
      reasons,
      operation: r.operation,
      evaluatedAt: r.evaluatedAt,
      sources,
      notices: [...notices].sort(),
    };
  }
  const issue = (request, terms) => {
    const decision = decide(request, terms);
    return { request, decision, fingerprint: fp({ request, decision }) };
  };
  function recheck(issued, terms, now) {
    const no = (reason) => ({
      deliver: false,
      decision: refused(reason, issued.request),
      amended: false,
      action: "hold",
      keep: issued.fingerprint,
    });
    if (!time(now) || ms(now) < ms(issued.request.evaluatedAt)) return no("recheck_time_invalid");
    const decision = decide({ ...issued.request, evaluatedAt: now }, terms),
      rev = (d) => d.sources.map(rkey).join(),
      deliver = issued.decision.outcome === "permitted" && decision.outcome === "permitted";
    const bad = new Set(decision.sources.filter((s) => s.reasons.length).map(rkey)),
      lapsed =
        Array.isArray(terms) && terms.every(okTerms)
          ? terms.filter((t) => t.organizationId === issued.request.organizationId && bad.has(rkey(t)))
          : [];
    return {
      deliver,
      decision,
      amended: rev(decision) !== rev(issued.decision),
      action: deliver ? "none" : lapsed.some((t) => t.onLapse === "delete") ? "delete" : "hold",
      keep: lapsed.every((t) => t.retainEvidenceDigest) ? issued.fingerprint : null,
    };
  }

  const T3 = ["R-Lindqvist", "M-Haddad", "A-Okafor", "J-Park", "T-Weber"];
  const PEOPLE = { "R-Lindqvist": "analyst", "M-Haddad": "reviewer", "A-Okafor": "owner", "J-Park": "read_only", "T-Weber": "validator" };
  const g = (purposes, o = {}) => ({
      state: "permitted",
      roles: ["analyst", "reviewer"],
      purposes,
      recipients: [],
      transformations: [],
      ...o,
    }),
    no = { state: "denied", roles: [], purposes: [], recipients: [], transformations: [] };
  const each = (ops, v) => Object.fromEntries(ops.map((o) => [o, v]));
  const T = (sourceId, sourceVersion, o) => ({
    sourceId,
    sourceVersion,
    organizationId: ORG,
    revision: 1,
    seller: "private:demo-seller-" + sourceId,
    rightsOwner: "private:demo-owner-" + sourceId,
    signedTerms: null,
    basis: "synthetic_fixture",
    territories: ["US"],
    requiredNotices: [],
    gaps: [],
    reviewOwner: "A-Okafor",
    onLapse: "hold",
    retainEvidenceDigest: true,
    ...o,
  });
  const EV = "synthetic_evaluation",
    BR = "board_reporting",
    DD = "committee_due_diligence",
    IN = ["ingest", "cache", "store", "compute"];
  const OWN = { roles: ["analyst", "reviewer", "owner"] }; // finished #1554: the owner also runs the board cash schedule inside
  const TERMS = () => [
    T("DS-031", "v3", {
      recordedAt: "2026-09-01T12:00:00Z",
      effectiveFrom: "2026-09-01T00:00:00Z",
      effectiveUntil: "2027-04-01T00:00:00Z",
      requiredNotices: ["Synthetic demo ledger"],
      grants: {
        ...each(IN, g([EV, BR])),
        compute: g([EV, BR], OWN),
        historical_replay: g([EV]),
        ai_inference: g(["entry_suggestion"]),
        derived_statistics: g([EV, BR], OWN),
        external_reporting: no,
        redistribution: no,
      },
    }), // ai_training is left out: unknown
    T("DS-052", "v1", {
      recordedAt: "2026-11-27T09:00:00Z",
      effectiveFrom: "2026-11-27T00:00:00Z",
      effectiveUntil: "2027-04-01T00:00:00Z",
      requiredNotices: ["Demo cash records of Northwind"],
      grants: {
        ...each([...IN, "derived_statistics"], g([DD, EV])),
        external_reporting: g([DD], { recipients: ["S-Brandt"], transformations: ["period_total"] }),
        redistribution: no,
      },
    }),
    T("DS-083", "v1", {
      recordedAt: "2026-12-08T10:00:00Z",
      effectiveFrom: "2026-12-08T00:00:00Z",
      effectiveUntil: "2027-07-01T00:00:00Z",
      territories: ["US", "NO"],
      requiredNotices: ["Fjord Data Cooperative (demo)"],
      reviewOwner: "Fjord-data-owner",
      grants: { ...each([...IN, "derived_statistics"], g([DD, EV])), external_reporting: no, redistribution: no },
    }),
    T("DS-084", "v1", {
      recordedAt: "2025-12-01T09:00:00Z",
      effectiveFrom: "2025-12-01T00:00:00Z",
      effectiveUntil: "2026-12-01T00:00:00Z",
      onLapse: "delete",
      grants: { ...each([...IN, "historical_replay", "derived_statistics"], g([EV])), external_reporting: no, redistribution: no },
    }),
  ];
  const CLAUSE = {
    "DS-031": { time: "TRM-031-1.1", place: "TRM-031-1.2", inside: "TRM-031-2.1", ai_inference: "TRM-031-3.1", out: "TRM-031-4.2" },
    "DS-052": { time: "TRM-052-1.1", place: "TRM-052-1.2", inside: "TRM-052-2.1", external_reporting: "TRM-052-4.1", out: "TRM-052-4.2" },
    "DS-083": { time: "TRM-083-1.1", place: "TRM-083-1.2", inside: "TRM-083-2.1", out: "TRM-083-3.1" },
    "DS-084": { time: "TRM-084-1.1", place: "TRM-084-1.2", inside: "TRM-084-2.1", out: "TRM-084-4.1" },
  };
  function clause(sourceId, reason) {
    const c = CLAUSE[sourceId],
      [r, op] = reason.split(":");
    if (!c || r === "terms_missing" || r === "terms_conflict" || r === "permission_unknown") return null; // nothing written, so nothing to cite
    return /^terms_/.test(r)
      ? c.time
      : r === "territory_not_covered"
        ? c.place
        : op
          ? c[op] || (OUT.includes(op) ? c.out : c.inside)
          : null;
  }

  const src = (name, sourceId, sourceVersion) => ({ name, sourceId, sourceVersion }),
    der = (name, from, transformation) => ({ name, from, transformation });
  const FIELDS = [
    src("ledger_amount", "DS-031", "v3"),
    src("counterparty", "DS-031", "v3"),
    src("invoice_id", "DS-031", "v3"),
    der("counterparty_masked", ["counterparty"], "mask"),
    der("month_end_cash", ["ledger_amount"], "period_total"),
    src("cash_movement", "DS-052", "v1"),
    der("net_cash_change", ["cash_movement"], "period_total"),
    src("days_to_pay", "DS-083", "v1"),
    der("cash_after_late_payment", ["cash_movement", "days_to_pay"], "period_total"),
    src("old_payment", "DS-084", "v1"),
    der("old_month_total", ["old_payment"], "period_total"),
    src("days_to_pay_2", "DS-083", "v2"),
  ];
  function pick(outputs) {
    const by = new Map(FIELDS.map((f) => [f.name, f])),
      out = new Map(),
      go = (n) => {
        const f = by.get(n);
        if (!f || out.has(n)) return;
        (f.from || []).forEach(go);
        out.set(n, f);
      };
    outputs.forEach(go);
    return [...out.values()];
  }
  const USES = {
    backtest: { decision: "DEC-0911", purpose: EV, operation: "historical_replay", recipientId: null, outputs: ["month_end_cash"] },
    board_rows: {
      decision: "DEC-0912",
      purpose: BR,
      operation: "external_reporting",
      recipientId: "Board",
      outputs: ["invoice_id", "counterparty", "ledger_amount"],
    },
    total: { decision: "DEC-0913", purpose: DD, operation: "external_reporting", recipientId: "S-Brandt", outputs: ["net_cash_change"] },
    ended: { decision: "DEC-0914", purpose: EV, operation: "historical_replay", recipientId: null, outputs: ["old_month_total"] },
    partner: {
      decision: "DEC-0915",
      purpose: DD,
      operation: "external_reporting",
      recipientId: "S-Brandt",
      outputs: ["cash_after_late_payment"],
    },
    board_masked: {
      decision: "DEC-0916",
      purpose: BR,
      operation: "external_reporting",
      recipientId: "Board",
      outputs: ["invoice_id", "counterparty_masked", "ledger_amount"],
    },
    board_total: { decision: "DEC-0917", purpose: BR, operation: "external_reporting", recipientId: "Board", outputs: ["month_end_cash"] },
    partner_inside: { decision: "DEC-0918", purpose: EV, operation: "compute", recipientId: null, outputs: ["cash_after_late_payment"] },
    no_terms: { decision: "DEC-0919", purpose: EV, operation: "compute", recipientId: null, outputs: ["days_to_pay_2"] },
    suggest: {
      decision: "DEC-0920",
      purpose: "entry_suggestion",
      operation: "ai_inference",
      recipientId: null,
      outputs: ["ledger_amount"],
    },
    training: { decision: "DEC-0921", purpose: EV, operation: "ai_training", recipientId: null, outputs: ["ledger_amount"] },
    cached: { decision: "DEC-0922", purpose: DD, operation: "cache", recipientId: null, outputs: ["net_cash_change"] },
  };
  const FIVE = ["backtest", "board_rows", "total", "ended", "partner"];
  const ask = (use, o = {}) => {
    const { decision, ...u } = USES[use],
      who = o.subjectId || "R-Lindqvist",
      r = {
        organizationId: ORG,
        projectId: "PRJ-014",
        subjectId: who,
        role: PEOPLE[who] || "none",
        territory: "US",
        evaluatedAt: NOW,
        ...u,
        ...o,
      };
    return { ...r, fields: o.fields || pick(r.outputs) };
  };
  const PROJECTS = {
    "PRJ-014": { members: T3, sources: ["DS-031", "DS-052", "DS-083", "DS-084"] },
    "PRJ-019": { members: ["A-Okafor"], sources: ["DS-030"] },
  };
  function gate(r) {
    const p = PROJECTS[r.projectId],
      x = [];
    if (!p || !p.members.includes(r.subjectId)) x.push("person_not_in_project");
    else if (PEOPLE[r.subjectId] !== r.role) x.push("role_not_confirmed");
    if (!p || r.fields.some((f) => f.sourceId && !p.sources.includes(f.sourceId))) x.push("source_not_in_project");
    return x;
  }
  const full = (r, terms) => {
    const d = decide(r, terms),
      x = okRequest(r) ? gate(r) : [];
    return { ...d, outcome: d.outcome === "permitted" && !x.length ? "permitted" : "denied", gate: x };
  };

  const REV_AT = "2026-12-15T11:30:00Z",
    DUE = "2026-12-15T12:00:00Z",
    ASKED = "2026-12-15T10:20:00Z";
  function revised(kind, terms = TERMS()) {
    const one = terms.find((t) => t.sourceId === "DS-052"),
      r2 = (o) => [...terms, { ...one, revision: 2, recordedAt: REV_AT, ...o }];
    return {
      none: () => terms,
      withdraw: () => r2({ grants: { ...one.grants, external_reporting: no } }),
      end: () => r2({ grants: {}, onLapse: "delete", retainEvidenceDigest: false }),
      widen: () => r2({ territories: ["US", "CA"] }),
      unreadable: () => terms.map((t) => (t === one ? { ...t, basis: "" } : t)),
      removed: () => terms.filter((t) => t !== one),
    }[kind]();
  }
  const ITEMS = [
    ["saved", "total"],
    ["delivery", "total"],
    ["link", "total"],
    ["reading", "cached"],
  ]; // saved permission, waiting delivery, restricted link, saved total read inside GeFi
  const underway = (kind, now = DUE) => {
    const terms = revised(kind);
    return ITEMS.map(([item, use]) => ({ item, use, ...recheck(issue(ask(use, { evaluatedAt: ASKED }), TERMS()), terms, now) }));
  };
  const standing = (issued, terms, now) => {
    const k = recheck(issued, terms, now);
    return issued.decision.outcome === "denied" ? "denied" : !k.deliver ? "ended" : k.amended ? "terms_changed" : "current";
  };

  const gist = (x) => {
    const { evaluatedAt, ...q } = x.request;
    return canon({ q, o: x.decision.outcome, r: x.decision.sources.map((s) => [rkey(s), s.reasons]), z: x.decision.reasons });
  };
  const record = (history, issued) =>
    history.length && gist(history.at(-1)) === gist(issued) ? history : [...history, { ...issued, version: history.length + 1 }];

  const CALLERS = {
    api: (r) => {
      const q = { ...r };
      return { ...q };
    },
    screen: (r) => {
      const f = { person: r.subjectId, forWhom: r.recipientId || "", items: r.outputs.join(";") };
      return { ...r, subjectId: f.person, recipientId: f.forWhom || null, outputs: f.items.split(";") };
    },
    job: (r) => {
      const j = { due: ms(r.evaluatedAt) / 1000, body: canon(r) };
      return { ...JSON.parse(j.body), evaluatedAt: new Date(j.due * 1000).toISOString().replace(".000Z", "Z") };
    },
    export: (r) => {
      const m = { to: r.recipientId === null ? [] : [r.recipientId], columns: r.outputs.map((name) => ({ name })) };
      return { ...r, recipientId: m.to[0] || null, outputs: m.columns.map((c) => c.name) };
    },
  };
  function callers(r, terms, fault = "") {
    const rows = Object.keys(CALLERS).map((name) => {
      let q = CALLERS[name](r);
      if (fault === "export_no_recipient" && name === "export") q = { ...q, recipientId: null };
      if (fault === "job_old_time" && name === "job") q = { ...q, evaluatedAt: "2026-12-15T10:30:00Z" };
      const x = issue(q, terms);
      return { name, outcome: x.decision.outcome, reasons: x.decision.reasons, fingerprint: x.fingerprint };
    });
    return { rows, agree: new Set(rows.map((x) => x.fingerprint)).size === 1 };
  }
  const MARKERS = ["private:", "INV-0412", "18,400", "18400", "799,445", "799445", "RESTRICTED"];
  const clean = (v) => !MARKERS.some((m) => JSON.stringify(v).includes(m)); // [demo] no agreement reference, invoice or amount in a decision
  const daysLeft = (until, now = NOW) => (ms(now) >= ms(until) ? 0 : Math.floor((ms(until) - ms(now)) / 86400000)); // whole days, rounded down
  const matrix = (terms) =>
    Object.fromEntries(
      OPS.map((op) => {
        const s = terms.map((t) => (t.grants[op] ? t.grants[op].state : "unknown"));
        return [
          op,
          {
            permitted: s.filter((x) => x === "permitted").length,
            denied: s.filter((x) => x === "denied").length,
            unknown: s.filter((x) => x === "unknown").length,
          },
        ];
      }),
    );
  return {
    NOW,
    ASKED,
    REV_AT,
    DUE,
    fp,
    canon,
    OPS,
    OUT,
    TOTALS,
    decide,
    issue,
    recheck,
    TERMS,
    CLAUSE,
    clause,
    PEOPLE,
    PROJECTS,
    FIELDS,
    pick,
    USES,
    FIVE,
    ask,
    gate,
    full,
    revised,
    ITEMS,
    underway,
    standing,
    record,
    CALLERS,
    callers,
    clean,
    daysLeft,
    matrix,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v }));
const AMB = "var(--wa)",
  RED = "var(--bad)",
  BLU = "var(--prit)",
  FGC = "var(--tx)",
  TODAY = "2026-12-15";
const NM = {
    "A-Okafor": "A. Okafor",
    "R-Lindqvist": "R. Lindqvist",
    "M-Haddad": "M. Haddad",
    "T-Weber": "T. Weber",
    "J-Park": "J. Park",
    "Outside-person": "This person",
    "Fjord-data-owner": "Data owner, Fjord Data Cooperative (demo)",
  },
  VN = { rl: "R. Lindqvist", mh: "M. Haddad", ao: "A. Okafor", jp: "J. Park" };
const RO = {
    analyst: "analyst",
    reviewer: "reviewer",
    owner: "treasurer and owner",
    read_only: "read-only",
    validator: "independent validator",
  },
  PLC = { US: "the United States", NO: "Norway", CA: "Canada" };
const PUW = {
  synthetic_evaluation: "synthetic evaluation",
  board_reporting: "board reporting",
  committee_due_diligence: "committee due diligence",
  entry_suggestion: "entry suggestion",
  marketing: "marketing",
};
const OPW = {
  historical_replay: "be used to test a model on past data",
  compute: "be used for calculations",
  derived_statistics: "be made into totals",
  cache: "be kept as a temporary copy inside GeFi",
  store: "be stored in GeFi",
  ingest: "be brought into GeFi",
  ai_inference: "be read by the assistant",
  ai_training: "be used to train a model",
};
const RDW = { Board: "go to the board as an export file", "S-Brandt": "go to S. Brandt" };
const COL = {
  ledger_amount: "ledger amount",
  counterparty: "counterparty",
  invoice_id: "invoice number",
  counterparty_masked: "counterparty, name hidden",
  month_end_cash: "month-end cash",
  cash_movement: "cash movement",
  net_cash_change: "net cash change",
  days_to_pay: "days to pay",
  cash_after_late_payment: "cash after late payment",
  old_payment: "old payment",
  old_month_total: "old month total",
  days_to_pay_2: "days to pay",
  average_cash_movement: "average cash movement",
};
const HOW = { period_total: "added up by period", group_mean: "averaged over a group", mask: "name hidden, still lines" };
const VER = {
  ds31: {
    t: "DS-031 v3",
    w: {
      rows: { b: "Invoice lines", o: ["invoice_id", "counterparty", "ledger_amount"] },
      masked: { b: "Invoice lines, names hidden", o: ["invoice_id", "counterparty_masked", "ledger_amount"] },
      total: { b: "Month-end cash (a total)", o: ["month_end_cash"] },
      amt: { b: "Ledger amounts, line by line", o: ["ledger_amount"] },
    },
  },
  ds52: {
    t: "DS-052 v1",
    w: {
      total: { b: "Net cash change (a 13-week total)", o: ["net_cash_change"] },
      mix: { b: "The total with its lines", o: ["net_cash_change", "cash_movement"] },
      avg: {
        b: "A group average",
        o: ["average_cash_movement"],
        x: [
          { name: "cash_movement", sourceId: "DS-052", sourceVersion: "v1" },
          { name: "average_cash_movement", from: ["cash_movement"], transformation: "group_mean" },
        ],
      },
      rows: { b: "Cash movement lines", o: ["cash_movement"] },
    },
  },
  ds5283: { t: "DS-052 v1 with DS-083 v1", w: { total: { b: "Cash after late payment (a total)", o: ["cash_after_late_payment"] } } },
  ds83: { t: "DS-083 v1", w: { rows: { b: "Days to pay, line by line", o: ["days_to_pay"] } } },
  ds832: { t: "DS-083 v2", w: { rows: { b: "Days to pay, line by line", o: ["days_to_pay_2"] } } },
  ds84: {
    t: "DS-084 v1",
    w: { total: { b: "Old month totals", o: ["old_month_total"] }, rows: { b: "Old payment lines", o: ["old_payment"] } },
  },
};
const LOC = {
  backtest: ["ds31", "total"],
  board_rows: ["ds31", "rows"],
  total: ["ds52", "total"],
  ended: ["ds84", "total"],
  partner: ["ds5283", "total"],
  board_masked: ["ds31", "masked"],
  board_total: ["ds31", "total"],
  partner_inside: ["ds5283", "total"],
  no_terms: ["ds832", "rows"],
  suggest: ["ds31", "amt"],
  training: ["ds31", "amt"],
  cached: ["ds52", "total"],
};
const TW = [
  ["permission_denied:external_reporting", "No reporting outside"],
  ["permission_denied:redistribution", "No passing on of lines"],
  ["terms_expired", "Terms have ended"],
  ["terms_not", "Not started yet"],
  ["terms_conflict", "Terms in conflict"],
  ["permission_unknown", "Not stated"],
  ["recipient", "Reader not named"],
  ["transformation", "Kind of total not covered"],
  ["purpose", "Purpose not covered"],
  ["role", "Role not covered"],
  ["territory", "Place not covered"],
];
// a recorded question, put into the fields of the form
const QS = (u) => {
  const x = P.USES[u],
    l = LOC[u];
  return {
    v: l[0],
    f: l[1],
    r: x.recipientId || "in",
    pu: x.purpose,
    op: x.recipientId ? "historical_replay" : x.operation,
    pe: "R-Lindqvist",
    pr: "PRJ-014",
    pl: "US",
    day: TODAY,
  };
};
const LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  uq = (a) => [...new Set(a)],
  Cap = (t) => t.charAt(0).toUpperCase() + t.slice(1),
  low = (t) => (/^[A-Z][A-Z.]/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1)),
  PL = (n, a, b) => n + " " + (n === 1 ? a : b);
const WD = (d) => +d.slice(8, 10) + " " + MO[+d.slice(5, 7) - 1] + " " + d.slice(0, 4),
  HM = (t) => WD(t) + ", " + t.slice(11, 16) + " UTC",
  LAST = (t) => WD(new Date(Date.parse(t.effectiveUntil) - 864e5).toISOString()),
  TRN = (id) => "TRM-" + id.slice(3);
const dayBad = (d) => {
  if (!/^\d{4}-\d\d-\d\d$/.test(d)) return "Enter a full date, for example 31 Mar 2027.";
  const x = new Date(d + "T00:00:00Z");
  if (isNaN(x) || x.toISOString().slice(0, 10) !== d) return "This date does not exist. Enter a real date.";
  return d < "2025-01-01" || d > "2030-12-31" ? "Enter a day from 1 Jan 2025 to 31 Dec 2030." : "";
};
// the terms on record and the clock: the only place that decides both
const CT = (S) => {
  const t = P.revised(S.rev || "none");
  return {
    T:
      S.fault === "removed"
        ? t.filter((x) => x.sourceId !== "DS-052")
        : S.fault === "unreadable"
          ? t.map((x) => (x.sourceId === "DS-052" ? { ...x, basis: "" } : x))
          : t,
    now: S.rev ? P.DUE : P.NOW,
  };
};
const REQ = (S) => {
  if (!S.v || dayBad(S.day)) return null;
  const w = VER[S.v].w[S.f],
    o = {
      subjectId: S.pe,
      projectId: S.pr,
      purpose: S.pu,
      operation: S.r === "in" ? S.op : "external_reporting",
      recipientId: S.r === "in" ? null : S.r,
      territory: S.pl,
      evaluatedAt: S.day === TODAY ? CT(S).now : S.day + "T11:00:00Z",
      outputs: w.o,
    };
  if (w.x) o.fields = w.x;
  return P.ask("backtest", o);
};
const noT = (r) => P.canon({ ...r, evaluatedAt: "" }),
  NUM = (S, r) => (r && S.day === TODAY ? Object.keys(P.USES).find((u) => noT(P.ask(u)) === noT(r)) || "" : "");
const H0 = () =>
  Object.fromEntries(
    Object.keys(P.USES).map((u) => [
      u,
      P.record([], P.issue(P.ask(u, { evaluatedAt: ["total", "cached"].includes(u) ? P.ASKED : P.NOW }), P.TERMS())),
    ]),
  );
const ASKQ = (S, u) => {
  const c = CT(S);
  return P.issue(P.ask(u, { evaluatedAt: c.now }), c.T);
};
// the one state of a numbered decision: may its last version still be used?
const SAME = (a, b) => P.record([a], b).length === 1,
  OK_ = (S) => ({ ...S, fault: "" }),
  HIT = (S, r) =>
    !!S.fault &&
    ((S.fault === "removed" && r.fields.some((f) => f.sourceId === "DS-052")) || !SAME(P.issue(r, CT(OK_(S)).T), P.issue(r, CT(S).T)));
// asked again before use. What the last readable terms ended stays ended: a later fault never brings it back
const RECK = (S, x) => {
  const c = CT(S),
    k = P.recheck(x, c.T, c.now);
  if (!S.fault) return k;
  const b = P.recheck(x, CT(OK_(S)).T, c.now),
    d = b.action === "delete";
  return { ...k, action: d ? "delete" : k.action, keep: b.keep && k.keep, decision: b.deliver ? k.decision : b.decision, was: b.deliver };
};
const KEPT = (S, u) => {
  const h = S.hist[u],
    l = h[h.length - 1],
    k = RECK(S, l),
    yes = l.decision.outcome === "permitted",
    hit = HIT(S, P.ask(u, { evaluatedAt: CT(S).now })),
    same = SAME(l, ASKQ(OK_(S), u));
  const st = yes
    ? !(S.fault ? k.was : k.deliver)
      ? "ended"
      : hit
        ? "held"
        : S.stop[u]
          ? "stopped"
          : k.amended
            ? "changed"
            : "current"
    : !same
      ? "old"
      : hit
        ? "held"
        : "refused";
  return {
    l,
    k,
    st,
    go: st === "current" || st === "changed",
    again: !hit && !["current", "refused"].includes(st),
    flag: !["current", "refused"].includes(st),
  };
};
const FPK = (S, x) => RECK(S, x).keep || "Not kept, the terms no longer allow it";
const STOPS = (S) =>
  Object.fromEntries(
    Object.keys(P.USES)
      .filter((u) => S.stop[u] || ((x) => x.st === "held" && x.l.decision.outcome === "permitted")(KEPT(S, u)))
      .map((u) => [u, S.stop[u] || { f: S.fault, at: CT(S).now }]),
  );
// a stop always names the fault that caused it, and when
const FWAS = (x) =>
    (x.f === "removed" ? "the terms record of DS-052 was gone" : "the terms of DS-052 could not be read") +
    " at " +
    x.at.slice(11, 16) +
    " UTC",
  FNOW = (f) => (f === "removed" ? "The terms record of DS-052 is gone." : "The terms of DS-052 cannot be read.");
// why the test items stop: the terms themselves, a fault now, or an earlier fault
const STOPT = (S) => {
  const n = { terms: 0, held: 0, wait: 0 },
    all = P.ITEMS.length,
    w = P.ITEMS.map(([i, u]) => KEPT(S, u)).filter((x) => !x.go),
    it = (k) => (k === all ? "All " + all + " items" : k === 1 ? "1 item" : k + " items"),
    wh = {};
  P.ITEMS.forEach(([i, u]) => {
    const x = KEPT(S, u);
    if (x.go) return;
    const k = x.l.decision.outcome !== "permitted" || x.st === "ended" ? "terms" : x.st === "held" ? "held" : "wait";
    n[k]++;
    if (k === "wait") {
      const f = FWAS(S.stop[u]);
      wh[f] = (wh[f] || 0) + 1;
    }
  });
  // items stopped by different faults: each cause is named with its number of items
  const cs = Object.keys(wh),
    was = cs.length < 2 ? cs.join("") : LST(cs.map((f) => f + " (" + it(wh[f]) + ")"));
  const go = all - w.length,
    sum =
      go === all
        ? "All " + all + " test items may go ahead."
        : !go
          ? "All " + all + " test items stop."
          : w.length + " of " + all + " test items stop, " + go + " may go ahead.",
    other =
      (n.held ? " " + it(n.held) + (n.held === 1 ? " is" : " are") + " on hold: " + low(FNOW(S.fault)) : "") +
      (n.wait ? " " + it(n.wait) + (n.wait === 1 ? " waits" : " wait") + " for a new question, because " + was + "." : "");
  return {
    n,
    sum,
    was,
    wasN: cs.length,
    mix: !!S.rev && n.held + n.wait > 0,
    part: n.terms ? "stops " + n.terms + " of " + all + " test items" : "stops nothing",
    other,
    rest: go && go < all && n.held + n.wait ? " " + go + " may go ahead." : "",
  };
};
const FORCE = (T, at, id, v) => {
  const a = T.filter((t) => t.sourceId === id && t.sourceVersion === v && Date.parse(t.recordedAt) <= Date.parse(at));
  return a.sort((x, y) => y.revision - x.revision)[0] || null;
};
const OWN = (id, v) => (P.TERMS().find((t) => t.sourceId === id && t.sourceVersion === v) || {}).reviewOwner || null,
  LOR = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " or " + a[a.length - 1]);
// revision 2 may end every right: then the terms do say it, and a right that was there has ended
const REV1 = (t, op) =>
    (
      (P.TERMS().find((x) => x.sourceId === t.sourceId && x.sourceVersion === t.sourceVersion) || { grants: {} }).grants[op] || {
        state: "unknown",
      }
    ).state,
  FIN = (t) => !!t && t.revision > 1 && !Object.keys(t.grants).length,
  ENDED = (t, x) => {
    const [a, op] = x.split(":");
    return a === "permission_unknown" && FIN(t) && REV1(t, op) === "permitted";
  };
// one reason in words
const RS = (x, r, t, q) => {
  const [a, op] = x.split(":"),
    gr = t && t.grants && t.grants[op],
    only = (l, f) => (gr && op === r.operation && l.length ? " They cover " + LST(l.map(f)) + " only." : "");
  return (
    {
      permission_denied: () =>
        op === "redistribution"
          ? "The terms do not allow passing the data on." +
            (r.fields.some((f) => f.transformation === "mask") ? " Hiding a name does not change that." : "")
          : "The terms do not allow reporting outside Northwind.",
      permission_unknown: () =>
        ENDED(t, x)
          ? "Revision " + t.revision + " ended this right."
          : FIN(t) && REV1(t, op) === "denied"
            ? "The terms never allowed " + (op === "redistribution" ? "passing the data on." : "this.")
            : "The terms say nothing about this, so it is refused.",
      role_not_covered: () => "The role of " + NM[r.subjectId] + ", " + RO[r.role] + ", is not covered.",
      purpose_not_covered: () => "The terms do not cover this purpose." + only(gr ? gr.purposes : [], (y) => PUW[y]),
      recipient_not_covered: () => "This reader is not named in the terms.",
      transformation_not_covered: () =>
        "The terms do not cover this kind of total." +
        only(
          gr ? gr.transformations : [],
          (y) => ({ period_total: "period totals", group_mean: "group averages", group_count: "group counts" })[y],
        ),
      territory_not_covered: () => "The terms do not cover " + PLC[r.territory] + ".",
      terms_expired: () => "The terms ended on " + (t ? LAST(t) : "an earlier day") + ".",
      terms_not_yet_effective: () => "The terms have not started.",
      terms_missing: () =>
        q && q.late
          ? "No terms were recorded for this version at that time. " +
            TRN(q.late.sourceId) +
            " was recorded on " +
            HM(q.late.recordedAt) +
            "."
          : q && q.gone
            ? "The terms record of " + q.sourceId + " is gone."
            : "No terms are recorded for this version.",
      terms_conflict: () => "Two records of the same terms differ.",
      terms_invalid: () => "The terms cannot be read.",
      person_not_in_project: () => "This person is not in the project.",
      source_not_in_project: () => "This source does not belong to the project.",
      role_not_confirmed: () => "The role does not match the record.",
    }[a] || (() => "The question is incomplete.")
  )();
};
// everything the page says about one question comes from here
const VIEW = (S, r, extra) => {
  const c = CT(S),
    T = extra ? [...c.T, ...extra] : c.T,
    d = P.full(r, T),
    gate = d.gate.length > 0,
    yes = d.outcome === "permitted",
    src = d.sources.map((q) => {
      const t = FORCE(T, r.evaluatedAt, q.sourceId, q.sourceVersion),
        own = OWN(q.sourceId, q.sourceVersion),
        late = t
          ? null
          : T.filter((x) => x.sourceId === q.sourceId && x.sourceVersion === q.sourceVersion).sort((x, y) => x.revision - y.revision)[0] ||
            null;
      return { ...q, t, own, late, gone: !t && !late && !!own };
    }),
    bad = gate ? [] : src.filter((q) => q.reasons.length),
    inv = !gate && d.reasons.includes("terms_invalid");
  const cl = uq(bad.flatMap((q) => q.reasons.map((x) => P.clause(q.sourceId, x)).filter(Boolean))),
    op = r.operation,
    okc = yes ? src.map((q) => P.CLAUSE[q.sourceId][op] || P.CLAUSE[q.sourceId].inside) : [];
  const fin = bad.some((q) => q.reasons.some((x) => ENDED(q.t, x))),
    two = src.length > 1,
    name = (q) => q.sourceId + " " + q.sourceVersion;
  const term = gate
    ? "No term applies"
    : yes
      ? okc.join(" and ")
      : inv
        ? "Cannot be read"
        : cl.length
          ? cl.join(" and ")
          : fin
            ? "Ended by revision 2"
            : bad.some((q) => q.reasons.includes("terms_missing"))
              ? bad.some((q) => q.late)
                ? "No terms on that day"
                : bad.some((q) => q.gone)
                  ? "Terms record gone"
                  : "No terms recorded"
              : bad.some((q) => q.reasons.includes("terms_conflict"))
                ? "Terms in conflict"
                : "Not stated";
  const why = gate
    ? d.gate.map((x) => RS(x, r)).join(" ")
    : yes
      ? (two ? "Both sources say yes. " : "") + "Allowed by " + term + "."
      : inv
        ? RS("terms_invalid", r) + " One unreadable record refuses every question, also about other sources."
        : bad
            .map(
              (q) =>
                (two ? name(q) + ": " : "") +
                uq(
                  q.reasons
                    .filter((x) => {
                      const [a, o] = x.split(":");
                      return !o || o === op || !a.endsWith("_not_covered") || !q.reasons.includes(a + ":" + op);
                    })
                    .map((x) => RS(x, r, q.t, q)),
                ).join(" "),
            )
            .join(" ") +
          (two && bad.length < src.length
            ? " " +
              src
                .filter((q) => !q.reasons.length)
                .map(name)
                .join("") +
              " says yes, but every source has to."
            : "");
  const pool = (yes ? src : bad)
      .filter((q) => q.t && !q.reasons.includes("terms_missing"))
      .map((q) => q.t)
      .sort((x, y) => Date.parse(x.effectiveUntil) - Date.parse(y.effectiveUntil)),
    end = gate || inv || !pool.length ? null : pool[0];
  const own = gate
    ? "Not reached. The person and project check comes first"
    : inv
      ? "A. Okafor, for DS-052"
      : uq((yes ? src : bad).map((q) => NM[q.own] || "Nobody known, no terms on record"))
          .join(" and ")
          .replace(" and Data", " and data");
  return {
    d,
    gate,
    yes,
    src,
    bad,
    inv,
    fin,
    term,
    why,
    end,
    own,
    tw: gate
      ? "No term applies"
      : yes
        ? "Allows this use"
        : inv
          ? "Cannot be read"
          : (TW.find(([k]) => bad.some((q) => q.reasons.some((x) => x.startsWith(k) && !(fin && k === "permission_unknown")))) || [
              0,
              fin ? "Ended by revision 2" : term,
            ])[1],
    still: yes && op === "ai_inference",
  };
};
const ENDW = (t) => (t ? LAST(t) : ""), // which choice in the form cures which reason
  DIM = (x) =>
    ({
      role_not_covered: "pe",
      purpose_not_covered: "pu",
      recipient_not_covered: "r",
      transformation_not_covered: "f",
      territory_not_covered: "pl",
      terms_expired: "day",
      terms_missing: "day",
    })[x.split(":")[0]] || (x === "permission_denied:redistribution" ? "f" : ""),
  LEFT = (t, now) =>
    FIN(t)
      ? "every right ended by revision 2"
      : Date.parse(now) >= Date.parse(t.effectiveUntil)
        ? "ended"
        : PL(P.daysLeft(t.effectiveUntil, now), "day", "days") + " left";
// ---- advice. Reasons are sorted first: what a choice in the form cures, what only new terms cure and from whom, what nobody can cure.
// Every proposed choice was tried with the same rule and gives yes.
const ASKD = (S) => P.full(REQ(S), CT(S).T),
  CODES = (d) => (d.gate.length ? d.gate : d.reasons);
const VALS = (S, k) => {
  if (k === "f") return Object.keys(VER[S.v].w);
  if (k !== "day")
    return {
      pe: ["R-Lindqvist", "M-Haddad", "A-Okafor", "T-Weber", "J-Park"],
      pr: ["PRJ-014", "PRJ-019"],
      pl: ["US", "NO", "CA"],
      pu: Object.keys(PUW),
      r: ["S-Brandt", "Board"],
    }[k];
  const r = REQ(S),
    q = VIEW(S, r),
    D = (ms) => new Date(ms).toISOString().slice(0, 10);
  return q.src
    .flatMap((x) =>
      x.late
        ? [TODAY, D(Date.parse(x.late.recordedAt)), D(Date.parse(x.late.recordedAt) + 864e5)]
        : x.t && S.day > TODAY
          ? [D(Date.parse(x.t.effectiveUntil) - 864e5)]
          : [],
    )
    .filter((d) => (S.day < TODAY ? d > S.day : d >= TODAY && d < S.day));
};
const CURE = (S) => {
  let c = { ...S },
    dims = [],
    g = null;
  for (;;) {
    const d = ASKD(c);
    if (d.outcome === "permitted") break;
    let hit = false;
    // the person and project check: the project alone, the person alone, then both together
    if (d.gate.length) {
      for (const ks of [["pr"], ["pe"], ["pr", "pe"]]) {
        const o = ks
          .reduce(
            (a, k) =>
              a.flatMap((y) =>
                VALS(c, k)
                  .filter((v) => v !== c[k])
                  .map((v) => ({ ...y, [k]: v })),
              ),
            [{}],
          )
          .find((y) => !ASKD({ ...c, ...y }).gate.length);
        if (!o) continue;
        dims.push(...ks);
        c = { ...c, ...o };
        g = c;
        hit = true;
        break;
      }
      if (hit) continue;
      return { ok: false, dims, d, c, g };
    }
    for (const x of CODES(d)) {
      const k = DIM(x);
      if (!k || dims.includes(k)) continue;
      const v = VALS(c, k).find((v) => v !== c[k] && ((z) => !CODES(z).some((y) => DIM(y) === k))(ASKD({ ...c, [k]: v })));
      if (v === undefined) continue;
      dims.push(k);
      c = { ...c, [k]: v };
      hit = true;
      break;
    }
    if (!hit) return { ok: false, dims, d, c, g };
  }
  return {
    ok: true,
    dims: dims
      .sort((a, b) => (a === "day") - (b === "day"))
      .map((k) => [k, uq(VALS(S, k)).filter((v) => ASKD({ ...c, [k]: v }).outcome === "permitted")])
      .map(([k, v]) => [k, k === "day" && S.day < TODAY && v.includes(TODAY) ? [TODAY] : v]),
    d: null,
  };
};
const PHR = (S, k, v) =>
  k === "pe"
    ? "a person with the role " + LOR(uq(v.map((x) => RO[P.PEOPLE[x]])))
    : k === "pr"
      ? "the project " + LOR(v)
      : k === "pu"
        ? "the purpose " + LOR(v.map((x) => PUW[x]))
        : k === "pl"
          ? LOR(v.map((x) => PLC[x])) + " as the place of use"
          : k === "r"
            ? LOR(v.map((x) => (x === "Board" ? "the board" : "S. Brandt"))) + " as the reader"
            : k === "f"
              ? "“" + LOR(v.map((x) => VER[S.v].w[x].b)) + "” under “What is used”"
              : S.day < TODAY
                ? S.rev && v.includes(TODAY)
                  ? "today as the day of use"
                  : "a later day, for example " + (v.includes(TODAY) ? "today" : WD(v[0]))
                : "a day up to " + WD(v.slice().sort().reverse()[0]);
const DIFF = (S) => {
  const t = QS("total");
  return LST(
    [
      [S.v !== t.v, "another source"],
      [S.r !== t.r, "another reader"],
      [S.pu !== t.pu, "another purpose"],
      [S.f !== t.f, ["rows", "masked", "amt", "mix"].includes(S.f) ? "a total instead of lines" : "a total by period"],
      [S.pe !== t.pe, "another person"],
      [S.pl !== t.pl, "another place"],
      [S.day !== t.day, "another day"],
    ]
      .filter((x) => x[0])
      .map((x) => x[1]),
  );
};
const CHO = (S, c) =>
  "choose " +
  LST(c.dims.map(([k, v]) => PHR(S, k, v))) +
  (!S.mc && c.dims.some(([k]) => ["pe", "pr", "pl", "day"].includes(k)) ? ". Open “Show more conditions” for that" : "") +
  ".";
const ADVICE = (S, r, q, kp, tot, drafted) => {
  const A = (k, t, draft) => ({ k, t, draft: !!draft });
  if (!S.v) return A("form", "choose a version in the form.");
  if (!q) return A("form", "enter a day from 1 Jan 2025 to 31 Dec 2030.");
  // after the fault: a choice in the form where one helps, the terms themselves only where none does
  const fc = HIT(S, r) && !q.gate ? CURE(OK_(S)) : null;
  if (HIT(S, r))
    return A(
      "fault",
      "use “Try again” above. Your choices are kept." +
        (ASKD(OK_(S)).outcome === "permitted"
          ? ""
          : q.gate
            ? " After that the person or the project still has to be changed."
            : fc.ok
              ? " After that, " + CHO(S, fc)
              : " The answer stays no after that, because of the terms themselves."),
    );
  const past = S.day < TODAY,
    ag = kp && kp.again ? "R. Lindqvist asks again, so that the kept decision matches the terms." : "",
    fj = "the data owner at Fjord Data Cooperative (demo)";
  if (q.yes)
    return ag
      ? A("again", ag)
      : past
        ? A("yes", "nothing starts from an answer about a past day. Choose today to ask about now.")
        : S.day > TODAY
          ? A("yes", "ask again on that day. New terms recorded before then can change the answer.")
          : q.still
            ? A("yes", "nothing can start. The assistant stays off until #1574 is decided.")
            : S.r !== "in"
              ? A(
                  "yes",
                  "A. Okafor has to approve this share: the person, the purpose and an end date. No approval is recorded. M. Haddad also has to approve the exact copy CPY-0006 on #1553. Nothing is sent from here.",
                )
              : S.op === "historical_replay"
                ? A("yes", NM[S.pe] + " can look at the runs of PRJ-014. This page starts nothing.")
                : A("yes", "no other permission is missing for this use inside GeFi. This page starts nothing.");
  const go = (x) => (ag ? A("again", ag + " After that: " + x.t, x.draft) : x),
    c = CURE(S),
    ao = !past && !q.gate && q.bad.every((x) => x.own === "A-Okafor");
  if (c.ok) return go(A("form", CHO(S, c) + (ao ? " Or A. Okafor records new terms that cover this." : ""), ao));
  if (q.gate)
    return go(
      A(
        "form",
        "choose a person and a project that belong together. " +
          (c.g ? "That alone is not enough. The answer would still be no: " + VIEW(c.g, REQ(c.g)).why : ""),
      ),
    );
  const al_ = c.dims.filter((k) => k !== "f"),
    alone = al_.length
      ? " Choosing " +
        LOR(
          al_.map(
            (k) =>
              ({
                pe: "another person",
                pr: "another project",
                pu: "another purpose",
                pl: "another place",
                r: "another reader",
                day: "another day",
              })[k],
          ),
        ) +
        " alone does not help."
      : "",
    other = tot ? " The terms allow a different question: one total from DS-052 for S. Brandt. That question has " + DIFF(S) + "." : "";
  if (past)
    return go(
      A(
        "nobody",
        "nobody can change the answer for " +
          WD(S.day) +
          ", because new terms count only from the moment they are recorded. Choose today to ask about now.",
      ),
    );
  const need = c.d.sources
      .filter((x) => x.reasons.length)
      .map((x) => ({ n: x.sourceId + " " + x.sourceVersion, o: OWN(x.sourceId, x.sourceVersion) })),
    of = (o) => need.filter((x) => x.o === o).map((x) => x.n);
  if (of(null).length)
    return go(
      A("nobody", "terms have to be recorded for " + LST(of(null)) + " first. Nobody is known to decide them, so there is nobody to ask."),
    );
  const more = c.dims.filter((k) =>
      q.bad.some((x) => !need.some((z) => z.n === x.sourceId + " " + x.sourceVersion) && x.reasons.some((y) => DIM(y) === k)),
    ),
    also = more.length ? " For the other source, also choose " + LST(more.map((k) => PHR(S, k, [c.c[k]]))) + "." : alone;
  const a = of("A-Okafor"),
    f = of("Fjord-data-owner");
  if (a.length && f.length)
    return go(
      A(
        "terms",
        "both sources need new terms: " + LST(a) + " from A. Okafor and " + LST(f) + " from " + fj + ". One of them alone does not help.",
      ),
    );
  if (f.length)
    return go(
      A(
        "terms",
        "nobody at Northwind can change these terms. Only " + fj + " can change " + LST(f) + ". Until then the answer stays no." + also,
      ),
    );
  return go(
    A(
      "terms",
      (drafted ? "the draft is kept on this page and was not sent, so " : "draft a change request, because ") +
        "the answer stays no until A. Okafor records new terms for " +
        LST(a) +
        "." +
        also +
        other,
      true,
    ),
  );
};
const YW = (x) => (x.yes ? "Permitted" : "Refused");
// owner decision: a yes from the terms does not share a total. The data owner approves each share, and none is approved here
const OUTU = (u) => P.USES[u].recipientId !== null,
  SHN = "share not approved";
const QT = {
  backtest: "Month-end cash of DS-031 v3, to test a model inside",
  board_rows: "Invoice lines of DS-031 v3, as a file for the board",
  total: "Net cash change of DS-052 v1, a total for S. Brandt",
  ended: "Old month totals of DS-084 v1, to test a model inside",
  partner: "Cash after late payment, DS-052 v1 with DS-083 v1, for S. Brandt",
  board_masked: "The board file with names hidden",
  board_total: "Month-end cash of DS-031 v3, a total, as a file for the board",
  partner_inside: "Cash after late payment, calculated inside",
  no_terms: "Days to pay of DS-083 v2, calculated inside",
  suggest: "Ledger amounts of DS-031 v3, read by the assistant",
  training: "Ledger amounts of DS-031 v3, to train a model",
  cached: "Net cash change of DS-052 v1, a temporary copy inside",
};
const RT = [
  [["ingest", "cache", "store", "compute"], "Bring in, keep a temporary copy, store, calculate"],
  [["historical_replay"], "Test on past data"],
  [["ai_inference"], "Let the assistant read it"],
  [["ai_training"], "Train a model"],
  [["derived_statistics"], "Make totals"],
  [["external_reporting"], "Report outside"],
  [["redistribution"], "Pass the data on"],
];
const CHG = [
    ["none", "No change"],
    ["withdraw", "Withdraws reporting outside"],
    ["end", "Ends every right"],
    ["widen", "Adds Canada as a place"],
    ["unreadable", "The record cannot be read"],
    ["removed", "The record is gone"],
  ],
  RVW = { withdraw: "withdraws reporting outside", end: "ends every right", widen: "adds Canada as a place" };
const ITN = {
    saved: "Saved permission",
    delivery: "Delivery waiting for S. Brandt",
    link: "Restricted link for S. Brandt",
    reading: "Saved total, read inside GeFi",
  },
  ACN = { none: "None", hold: "Put on hold", delete: "Marked for deletion" };
const STW = {
  current: "Current",
  changed: "Still yes, terms changed",
  ended: "Ended",
  held: "On hold, terms have a fault",
  stopped: "Stopped, ask again",
  refused: "Refused",
  old: "Out of date, ask again",
};
const CAN = { api: "Interface for other systems", screen: "Page", job: "Scheduled job", export: "Export" };

const START = () =>
  Object.assign(
    {
      who: "rl",
      rev: "",
      fault: "",
      hist: H0(),
      stop: {},
      rk: "withdraw",
      mc: false,
      sf: false,
      al: false,
      rt: false,
      drec: false,
      mq: false,
      cx: false,
      vh: false,
      vo: "",
      cf: false,
      cq: "backtest",
      cz: "",
      dr: {},
      mg: {},
      log: [],
    },
    QS("board_rows"),
  );

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }
  renderVals() {
    const s = this.state;
    const m = (f) => Object.fromEntries(SCREEN_TABS.map((k) => [k, f(k)]));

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
    const jp = s.who === "jp",
      shut = jp,
      ok = !jp,
      nm = VN[s.who],
      mg = s.mg || {},
      c = CT(s),
      eDay = dayBad(s.day),
      r = REQ(s),
      q = r ? VIEW(s, r) : null,
      num = NUM(s, r),
      dec = num ? P.USES[num].decision : "",
      kp = num ? KEPT(s, num) : null;
    if (jp) base.is = m((k) => k === "primary"); // every tab shows the same refusal to a read-only person
    const once = (f) => (e) => {
      if (e && e.detail > 1) return;
      f(e);
    }; // the second click of a double click never presses what moved into place
    const say_ = (at) => (mg.at === at ? mg.t : "");
    const tell = (at, id, t, o) => {
      set(Object.assign({ mg: { at, t } }, o || {}));
      foc(id + "1537");
    };
    const did = (at, id, lg, t, o) => {
      act(nm + " " + lg, Object.assign({ mg: { at, t } }, o || {}));
      foc(id + "1537");
    };
    const ask = (w, t, id) =>
      w === s.who
        ? { no: false, yes: true, t: "", b: "", sw: () => {} }
        : {
            no: true,
            yes: false,
            t,
            b: "Continue as " + VN[w] + " (demo)",
            sw: once(() => {
              set({ who: w, mg: {} });
              foc(id + "1537");
            }),
          };
    const pickQ = (k) => (e) => {
      const v = e.target.value,
        o = { [k]: v, mg: {} };
      if (k === "v" && v) o.f = VER[v].w[s.f] ? s.f : Object.keys(VER[v].w)[0];
      set(o);
    };
    const open = (u) =>
      once(() => {
        set(Object.assign({ mg: {}, mc: false }, QS(u)));
        foc("hd1537");
      });
    const live = (u) => VIEW(s, P.ask(u, { evaluatedAt: c.now })),
      sim = s.rev ? "simulated " : "";
    // ---- the answer
    const W_ = s.v ? VER[s.v].w[s.f] : null,
      what = W_ ? W_.b + " from " + VER[s.v].t : "";
    // a day other than today is always named
    const od = !!q && s.day !== TODAY,
      past = s.day < TODAY,
      q0 = od ? VIEW({ ...s, day: TODAY }, REQ({ ...s, day: TODAY })) : null,
      on_ = od ? "On " + WD(s.day) + ", " : "",
      cap = (t) => (od ? on_ + low(t) : t);
    const out_ = !!q && q.yes && s.r !== "in";
    const hA = !q ? "No answer yet." : cap(
          q.still
            ? "Yes by the terms, but it is off."
            : out_
              ? "Yes by the terms, but this share is not approved."
              : q.yes
                ? "Yes."
                : "No.",
        ),
      hC = !q ? FGC : q.still || out_ || (od && q.yes && !q0.yes) ? AMB : q.yes ? BLU : RED;
    const hT = !s.v
      ? "Choose a dataset version first."
      : !q
        ? "The day of use is not a date this page can use."
        : what +
          (past || out_ ? " could" : " may") +
          (q.yes ? " " : " not ") +
          (s.r === "in" ? OPW[s.op] : RDW[s.r]) +
          ", for " +
          PUW[s.pu] +
          "." +
          (od ? " Today the answer is " + (q0.yes ? (s.r === "in" ? "yes." : "yes by the terms.") : "no.") : "");
    const brIn = VIEW(s, P.ask("backtest", { evaluatedAt: c.now, operation: "derived_statistics", purpose: "board_reporting" })).yes;
    const hP = !s.v
      ? "Nothing is allowed until a version, a purpose and a reader are chosen and the terms say yes."
      : !q
        ? "Correct the day under “Show more conditions”. Until then nothing is allowed."
        : q.why +
          (!q.yes && !q.gate && !q.inv && /^TRM/.test(q.term)
            ? (q.term.includes(" and ") ? " The terms that say no are " : " The term that says no is ") + q.term + "."
            : "") +
          (q.still ? " The assistant is still off: no provider and no data class is approved, see #1574." : "") +
          (out_
            ? " The demo terms would allow it. That alone shares nothing. A. Okafor, who decides about DS-052, has to approve each share: the person, the purpose and an end date."
            : "") +
          (od && q.yes && !q0.yes ? " Today: " + low(q0.why) : "") +
          (s.r === "Board" && s.v === "ds31"
            ? " A file for the board leaves GeFi, so the terms treat it as outside use." +
              (!q.inv && brIn ? " Board reporting inside GeFi is permitted for totals and calculations, as on finished #1554." : "")
            : "");
    const mainU = P.FIVE.map(live),
      nY = mainU.filter((x) => x.yes).length;
    const k3 = !q
        ? "None yet"
        : q.end
          ? ENDW(q.end)
          : q.gate
            ? "Not reached"
            : q.inv
              ? "Cannot be read"
              : q.bad.some((x) => x.late)
                ? "None on that day"
                : q.bad.some((x) => x.gone)
                  ? "Not known"
                  : "None",
      k3s = !q
        ? ""
        : q.end
          ? q.end.sourceId +
            " " +
            q.end.sourceVersion +
            ", " +
            (od && Date.parse(r.evaluatedAt) >= Date.parse(q.end.effectiveUntil)
              ? "ended before the chosen day"
              : ((t) => t + (od && / left$/.test(t) ? " from today" : ""))(
                  LEFT(FORCE(c.T, c.now, q.end.sourceId, q.end.sourceVersion) || q.end, c.now),
                ))
          : q.gate
            ? "The person or project check refused first"
            : q.inv
              ? "TRM-052 has to be readable first"
              : ((x) =>
                  x
                    ? TRN(x.late.sourceId) + " was recorded later, on " + WD(x.late.recordedAt)
                    : q.bad.some((y) => y.gone)
                      ? "The terms record of DS-052 is gone"
                      : "No terms on record")(q.bad.find((y) => y.late));
    const revs =
      q && !q.gate
        ? q.src
            .map((x) =>
              x.t && x.revision
                ? TRN(x.sourceId) + ", revision " + x.revision + ", recorded " + HM(x.t.recordedAt)
                : x.sourceId +
                  " " +
                  x.sourceVersion +
                  (x.late ? ": no terms on record on that day" : x.gone ? ": the terms record is gone" : ": no terms on record"),
            )
            .join("; ")
        : "";
    const slip = !q
        ? kv([["Decision", "None yet"]])
        : kv([
            ["Decision", dec ? dec + ", version " + kp.l.version : "Trial on this page. It has no number and is not kept"],
            ["Term", q.term + (q.end && !q.fin ? ", last day " + ENDW(q.end) : "")],
            ...(dec ? [["Asked by", "R. Lindqvist"]] : []),
            ["Terms decided by", q.own],
          ]),
      slip2 = !q
        ? []
        : kv([
            ...(revs ? [["Terms used", revs]] : []),
            [
              "Checked now for",
              NM[r.subjectId].replace("This person", "A person") +
                (RO[r.role] ? ", " + RO[r.role] : "") +
                ", Northwind Analytics (demo), " +
                r.projectId +
                ", " +
                PLC[r.territory] +
                ", " +
                HM(r.evaluatedAt),
            ],
            ...(q.d.notices.length ? [["Notice to keep", q.d.notices.join("; ")]] : []),
            ...(dec ? [["Demo fingerprint of version " + kp.l.version, FPK(s, kp.l) + ", asked " + HM(kp.l.request.evaluatedAt)]] : []),
          ]);
    const kt = dec ? HM(kp.l.request.evaluatedAt) : "";
    const keptT = !q
      ? ""
      : !dec
        ? "Changing a field only tries a question. No kept decision is changed."
        : {
            current: "Version " + kp.l.version + " was given on " + kt + " and still holds.",
            refused: "Version " + kp.l.version + ", a refusal of " + kt + ", still holds.",
            changed:
              "Version " +
              kp.l.version +
              " was given under older terms. The answer is still yes. Ask again to get a version under the new terms.",
            ended: "Version " + kp.l.version + " of " + kt + " said yes. It may no longer be used.",
            stopped:
              "Version " +
              kp.l.version +
              " was stopped while the terms had a fault. " +
              (s.stop[num] ? Cap(FWAS(s.stop[num])) + ". " : "") +
              "Ask again before anybody uses it.",
            held: "Version " + kp.l.version + " is on hold while the terms of DS-052 have a fault.",
            old: "Version " + kp.l.version + " of " + kt + " no longer matches the terms on record. Ask again.",
          }[kp.st];
    // asking again keeps a version only when the answer, its reasons or the terms changed
    const again = (us, at, id) => {
      if (us.some((u) => !KEPT(s, u).again) && us.every((u) => !KEPT(s, u).again)) return;
      if (s.who !== "rl") {
        tell(at, id, "Only R. Lindqvist asks permission questions. Nothing changed.");
        return;
      }
      const h = { ...s.hist },
        st = { ...s.stop },
        n = [];
      us.forEach((u) => {
        const o = h[u];
        h[u] = P.record(o, ASKQ(s, u));
        delete st[u];
        const l = h[u][h[u].length - 1];
        n.push(
          P.USES[u].decision +
            (h[u] === o
              ? ": same answer, version " + l.version + " stays"
              : " version " + l.version + ": " + (l.decision.outcome === "permitted" ? "permitted" : "refused")),
        );
      });
      did(
        at,
        id,
        "asked again: " + n.join("; ") + ".",
        "Asked again at " +
          c.now.slice(11, 16) +
          " UTC" +
          (s.rev ? " (simulated)" : "") +
          ". " +
          n.join(". ") +
          ". " +
          (us.some((u) => h[u] !== s.hist[u])
            ? "Earlier versions stay readable under “Show kept versions” further down."
            : "No new version was needed."),
        { hist: h, stop: st },
      );
    };
    // ---- next step and request
    const totOK = live("total").yes && num !== "total",
      drk = r ? P.canon([noT(r), s.day, CODES(q.d)]) : "",
      drafted = !!s.dr[drk],
      adv = ADVICE(s, r, q, kp, totOK, drafted),
      canDr = adv.draft,
      nxT = adv.t,
      drMain = canDr && adv.k === "terms";
    const mcL =
      s.mc || !s.v
        ? ""
        : LST(
            [
              s.pe !== "R-Lindqvist" && NM[s.pe].replace("This person", "somebody outside the project"),
              s.pr !== "PRJ-014" && s.pr,
              s.pl !== "US" && PLC[s.pl],
              s.day !== TODAY && (eDay ? "a day that cannot be used" : WD(s.day)),
            ].filter(Boolean),
          );
    const drGo = once(() => {
      if (s.who !== "rl") {
        tell("D", "md", "Only R. Lindqvist asks permission questions. Nothing changed.");
        return;
      }
      if (drafted || !canDr) return;
      did(
        "D",
        "md",
        "drafted a request to A. Okafor about " + (dec || "a trial question") + (od ? " for " + WD(s.day) : "") + " (" + q.term + ").",
        "Draft kept on this page, not sent. It asks A. Okafor to decide whether " +
          (/^TRM/.test(q.term) ? q.term + " should change" : "the terms of " + q.bad[0].sourceId + " should cover this") +
          (od ? ", for use on " + WD(s.day) : "") +
          ". It grants nothing: the answer stays no until A. Okafor records new terms.",
        { dr: { ...s.dr, [drk]: true } },
      );
    });
    // ---- three answers, all answers
    const cw = (x, u) => (x.still || (x.yes && u && OUTU(u)) ? AMB : x.yes ? BLU : RED);
    const tri = [
      ["backtest", "Test a model inside"],
      ["board_rows", "Send invoice lines to the board"],
      ["total", "Give one total to S. Brandt"],
    ].map(([u, t]) => {
      const x = live(u),
        w = KEPT(s, u);
      return {
        t,
        a: YW(x) + (x.yes && OUTU(u) ? " by the terms" : ""),
        c: cw(x, u),
        al: "Open this question: " + t,
        go: open(u),
        w: QT[u] + ". " + x.why.split(" One unreadable")[0] + (x.yes && OUTU(u) ? " The share itself is not approved." : ""),
        d1: P.USES[u].decision + ", version " + w.l.version + (w.flag ? ". " + STW[w.st] : "") + (/^TRM/.test(x.term) ? ", " + x.term : ""),
        d2: x.end ? "Last day " + ENDW(x.end) + ", " + LEFT(x.end, c.now) : "Last day not known",
        d3: "Asked by R. Lindqvist. Terms: " + x.own,
      };
    });
    const tx = live("total"),
      triN =
        "The total has another source, DS-052, and one named reader. " +
        (tx.yes
          ? "The demo terms would allow it. This is not an approval to share."
          : s.fault && ASKD(OK_({ ...s, ...QS("total") })).outcome !== "permitted"
            ? "The terms no longer allow it, and now they have a fault as well."
            : s.fault
              ? "While its terms have a fault it is refused as well."
              : "At " + c.now.slice(11, 16) + " UTC the terms no longer allow it.") +
        " DS-031 v3 stays refused as a file for the board, also as a total." +
        (brIn ? " Board reporting inside GeFi is permitted, as on finished #1554." : "");
    const all = Object.keys(P.USES).map((u) => {
      const x = live(u),
        w = KEPT(s, u);
      return {
        a: P.USES[u].decision + ", version " + w.l.version + (w.flag ? ". " + STW[w.st] : ""),
        b: QT[u],
        c: YW(x) + (x.still ? ", still off (#1574)" : x.yes && OUTU(u) ? " by the terms, " + SHN : ""),
        d: x.term,
        e: x.own,
        col: cw(x, u),
      };
    });
    // ---- fields
    const F = (n) => P.FIELDS.find((f) => f.name === n),
      by = r ? r.fields : [],
      leaf = (n, L) => {
        const f = L.find((x) => x.name === n);
        return f.sourceId ? [f] : uq(f.from.flatMap((x) => leaf(x, L)));
      };
    const outA = (n) => {
      const a = [
          ["Board", "board_reporting", "the board"],
          ["S-Brandt", "committee_due_diligence", "S. Brandt"],
        ].map(([to, pu, w]) => [VIEW(s, P.ask("total", { evaluatedAt: c.now, recipientId: to, purpose: pu, outputs: [n] })), w]),
        y = a.filter((x) => x[0].yes);
      return y.length
        ? { t: "By the terms, to " + LST(y.map((x) => x[1])) + " only. A. Okafor has to approve each share", col: AMB }
        : {
            t:
              "No, " +
              (uq(
                a[1][0].bad.flatMap((b) =>
                  b.reasons
                    .filter((z) => /^terms_|^permission_denied/.test(z))
                    .map((z) => P.clause(b.sourceId, z))
                    .filter(Boolean),
                ),
              ).join(" and ") || low(a[1][0].term)),
            col: RED,
          };
    };
    const res = ["month_end_cash", "net_cash_change", "cash_after_late_payment", "old_month_total"].map((n) => {
      const f = F(n),
        o = outA(n);
      return {
        a: Cap(COL[n]),
        b: leaf(n, P.FIELDS)
          .map((x) => Cap(COL[x.name]) + ", " + x.sourceId + " " + x.sourceVersion)
          .join(" + "),
        c: Cap(HOW[f.transformation]),
        d: o.t,
        col: o.col,
      };
    });
    const path = !r
      ? [{ t: "No question is chosen yet.", c: "var(--control-border)" }]
      : r.outputs.map((n) => {
          const f = by.find((x) => x.name === n),
            l = leaf(n, by);
          const bd = q.gate || q.inv ? null : q.bad.filter((b) => l.some((x) => x.sourceId === b.sourceId));
          return {
            c: !bd ? "var(--control-border)" : bd.length ? RED : BLU,
            t:
              l.map((x) => Cap(COL[x.name]) + " (" + x.sourceId + " " + x.sourceVersion + ")").join(" + ") +
              (f.sourceId ? ", line by line" : " → " + HOW[f.transformation] + " → " + COL[n]) +
              ". " +
              (!bd
                ? "The sources were not asked."
                : bd.length
                  ? "Refused by " + LST(bd.map((b) => b.sourceId)) + "."
                  : "Every source says yes."),
          };
        });
    const m1 = live("board_rows"),
      m2 = live("board_masked"),
      msame = m1.yes === m2.yes && m1.d.reasons.join() === m2.d.reasons.join();
    const msk = [
      { a: "Invoice number", b: "Sent", c: "Sent", col: FGC },
      { a: "Counterparty", b: "Sent", c: "Name hidden, line still sent", col: AMB },
      { a: "Ledger amount", b: "Sent", c: "Sent", col: FGC },
      { a: "Answer", b: YW(m1), c: YW(m2), col: cw(m2) },
      { a: "Term", b: m1.term, c: m2.term, col: FGC },
    ];
    const mkT = msame
      ? m1.yes
        ? "Both are permitted."
        : "Same answer: refused, for the same " +
          (m1.d.reasons.length === 1 ? "reason" : m1.d.reasons.length + " reasons") +
          " (DEC-0912 and DEC-0916)."
      : "The answers differ.";
    // ---- terms
    const SR = [
        ["DS-031", "v3", "synthetic demo ledger"],
        ["DS-052", "v1", "Northwind demo cash records"],
        ["DS-083", "v1", "partner payment timing, Fjord Data Cooperative (demo)"],
        ["DS-084", "v1", "old payment history"],
      ],
      unr = (t) => t && t.basis === "";
    const trm = SR.map(([i, v, w]) => {
      const t = FORCE(c.T, c.now, i, v),
        e = t && !unr(t) && Date.parse(c.now) >= Date.parse(t.effectiveUntil);
      return !t || unr(t)
        ? {
            a: i + " " + v + ", " + w,
            b: TRN(i),
            c: t ? "Cannot be read" : "The record is gone",
            d: "Not known",
            e: NM[OWN(i, v)],
            f: "Not known",
            col: RED,
          }
        : {
            a: i + " " + v + ", " + w,
            b: TRN(i) + ", revision " + t.revision + ", from " + WD(t.effectiveFrom),
            c: LAST(t) + ", " + LEFT(t, c.now),
            d: t.territories.join(", "),
            e: NM[OWN(i, v)],
            f:
              (t.onLapse === "delete" ? "Mark for deletion" : "Put on hold") +
              (t.retainEvidenceDigest ? ", fingerprint may be kept" : ", fingerprint not kept"),
            col: e ? RED : FGC,
          };
    });
    const gw = (i, v, ops) => {
      const t = FORCE(c.T, c.now, i, v);
      if (!t || unr(t)) return "Not known";
      const x = t.grants[ops[0]],
        r1 = FIN(t) ? REV1(t, ops[0]) : "",
        e = Date.parse(c.now) >= Date.parse(t.effectiveUntil) ? ", until " + LAST(t) : "";
      return r1 === "permitted"
        ? "Ended by revision 2"
        : r1 === "denied"
          ? "No"
          : !x || x.state === "unknown"
            ? "Not stated"
            : x.state === "denied"
              ? "No"
              : (x.recipients.length ? "Yes, period totals for S. Brandt only" : "Yes") + ", for " + LST(x.purposes.map((y) => PUW[y])) + e;
    };
    const rts = RT.map(([ops, t]) => ({
      a: t,
      b: gw("DS-031", "v3", ops),
      c: gw("DS-052", "v1", ops),
      d: gw("DS-083", "v1", ops),
      e: gw("DS-084", "v1", ops),
    }));
    // ---- change after the start
    const its = P.ITEMS.map(([i, u]) => {
      const w = KEPT(s, u),
        rs = w.k.decision.reasons;
      return {
        a: ITN[i],
        b: P.USES[u].decision + ", version " + w.l.version,
        c: w.go ? "May go ahead" : "Stopped",
        d:
          w.st === "current"
            ? "Nothing. The answer is still yes"
            : w.st === "changed"
              ? "Nothing. Still yes, but the terms are revision 2 now"
              : w.st === "stopped"
                ? "Waits for a new question. " + Cap(FWAS(s.stop[u]))
                : rs.length
                  ? ACN[w.k.action] +
                    ". " +
                    RS(rs[rs.length - 1], w.l.request, FORCE(CT(OK_(s)).T, c.now, "DS-052", "v1"), {
                      gone: s.fault === "removed",
                      sourceId: "DS-052",
                    })
                  : "Waits. The last answer was no",
        col: w.go ? (w.st === "changed" ? AMB : BLU) : RED,
      };
    });
    const sp = STOPT(s),
      duo = ["total", "cached"],
      due = duo.some((u) => KEPT(s, u).again);
    const nWait = sp.n.wait,
      fltS = FNOW(s.fault);
    const rvT = sp.mix
      ? "Revision 2 " + RVW[s.rev] + " and " + sp.part + "." + sp.other + sp.rest
      : s.rev && s.fault
        ? "Revision 2 " + RVW[s.rev] + ". " + sp.sum + " " + fltS + " That stops nothing more."
        : (s.rev
            ? "Revision 2 " + RVW[s.rev] + ". "
            : s.fault
              ? ""
              : nWait
                ? "The terms can be read again, but " + (nWait === 1 ? "1 item waits" : nWait + " items wait") + " for a new question. "
                : "Asked now, all is unchanged. ") +
          (s.fault ? fltS + " " : "") +
          sp.sum +
          (!s.fault && nWait ? (sp.wasN > 1 ? " The causes: " : " The cause: ") + sp.was + "." : "");
    const tl = [
      ["10:20", "R. Lindqvist asks. DS-052 is on revision 1: permitted.", BLU],
      ["10:30", "A job starts with that permission.", BLU],
      [
        "11:00",
        s.rev ? "Revision 1 was in force." : "Now. " + (s.fault ? fltS : "Revision 1 is in force."),
        s.rev ? BLU : s.fault ? RED : AMB,
      ],
      [
        "11:30",
        s.rev ? "A. Okafor records revision 2, which " + RVW[s.rev] + " (simulated)." : "Later, simulated: new terms may be recorded.",
        s.rev ? AMB : "var(--control-border)",
      ],
      [
        "12:00",
        (s.rev ? "Now, simulated. The" : "Later, simulated: the") +
          " file is due. Each item is asked again." +
          (s.rev && s.fault ? " " + fltS : ""),
        s.rev ? AMB : "var(--control-border)",
      ],
    ].map(([a, b, x]) => ({ a, b, c: x }));
    const rvGo = once(() => {
      if (s.who !== "ao") {
        tell("R", "mr", "Only A. Okafor can record new terms for DS-052. Nothing changed.");
        return;
      }
      if (s.rev || s.fault) return;
      const n = { ...s, rev: s.rk },
        x = P.ITEMS.filter(([i, u]) => !KEPT(n, u).go).length,
        z = STOPT(n);
      did(
        "R",
        "mr",
        "recorded revision 2 of the DS-052 terms at 11:30 UTC (simulated): it " + RVW[s.rk] + ".",
        "Revision 2 is recorded (simulated). " +
          (z.mix
            ? "It " + z.part + "." + z.other + z.rest
            : "At 12:00 UTC " +
              (x === 0 ? "all 4 items may still go ahead" : x === 4 ? "all 4 items stop" : x + " of 4 items stop") +
              ".") +
          " Earlier decisions stay readable.",
        { rev: s.rk },
      );
    });
    const vh = Object.keys(P.USES)
      .filter((u) => duo.includes(u) || s.hist[u].length > 1)
      .flatMap((u) =>
        s.hist[u].map((x) => {
          const l = s.hist[u].length === x.version,
            w = KEPT(s, u),
            id = "vh" + u + x.version + "1537",
            y = x.decision.outcome === "permitted";
          return {
            ...ex(id, s.vo, id),
            t: P.USES[u].decision + ", version " + x.version,
            s: QT[u],
            st: l ? STW[w.st] : "Replaced by version " + (x.version + 1),
            col: l && w.go ? BLU : AMB,
            tog: () => set({ vo: s.vo === id ? "" : id }),
            d: kv([
              ["Answer", y ? "Permitted" : "Refused"],
              [
                "Reason",
                y
                  ? "The terms allowed it"
                  : uq(
                      x.decision.reasons.map((z) => {
                        const y = x.decision.sources.find((o) => o.reasons.includes(z));
                        return RS(
                          z,
                          x.request,
                          y
                            ? CT(OK_(s)).T.find(
                                (t) => t.sourceId === y.sourceId && t.sourceVersion === y.sourceVersion && t.revision === y.revision,
                              )
                            : null,
                        );
                      }),
                    ).join(" "),
              ],
              ["Asked by", "R. Lindqvist, " + HM(x.request.evaluatedAt) + (x.request.evaluatedAt === P.DUE ? " (simulated)" : "")],
              [
                "Terms used",
                x.decision.sources.length
                  ? x.decision.sources.map((z) => (z.revision ? TRN(z.sourceId) + ", revision " + z.revision : "None on record")).join("; ")
                  : "Could not be read",
              ],
              [
                "For",
                ({ Board: "The board, as a file", "S-Brandt": "S. Brandt" }[x.request.recipientId] || "Inside GeFi") +
                  ", " +
                  PUW[x.request.purpose],
              ],
              ["Demo fingerprint", FPK(s, x)],
            ]),
          };
        }),
      );
    const cxs = CHG.map(([kd, t]) => {
      const a = P.underway(kd),
        o = a[0],
        i = a[3],
        w = (x) => (x.deliver ? (x.amended ? "Go ahead, terms changed" : "Go ahead") : "Stop");
      return {
        a: t,
        b: w(o),
        c: w(i),
        d: o.action === i.action ? ACN[o.action] : ACN[o.action] + "; inside: " + low(ACN[i.action]),
        e: o.keep && i.keep ? "Yes" : "No",
      };
    });
    const early = P.underway("withdraw", "2026-12-15T11:15:00Z").every((x) => x.deliver);
    // ---- ended access
    const oldI = P.issue(P.ask("ended", { evaluatedAt: "2026-11-20T10:00:00Z" }), P.TERMS()),
      oldR = RECK(s, oldI),
      oldW = ["2026-11-20T10:00:00Z", "2026-11-30T23:59:59Z", "2026-12-01T00:00:00Z", c.now].map((t) => {
        const x = VIEW(s, P.ask("ended", { evaluatedAt: t }));
        return {
          a: WD(t) + ", " + t.slice(11, t.endsWith("59Z") ? 19 : 16) + " UTC:",
          b: x.yes ? "permitted." : "refused. " + x.why.split(" One unreadable")[0],
          c: x.yes ? BLU : RED,
        };
      }),
      ev = live("ended");
    // ---- two organisations
    const fj = P.TERMS().find((t) => t.sourceId === "DS-083"),
      xt = s.cf ? [{ ...fj, territories: ["NO"] }] : null,
      pe_ = VIEW(s, P.ask("partner", { evaluatedAt: c.now }), xt),
      pi_ = VIEW(s, P.ask("partner_inside", { evaluatedAt: c.now }), xt),
      say1 = (x, i) => {
        const z = x.src.find((y) => y.sourceId === i);
        return !z
          ? "Cannot be read"
          : z.reasons.length
            ? "No, " + (P.clause(i, z.reasons[0]) || low(RS(z.reasons[0], P.ask("partner"), z.t, z)).replace(/\.$/, ""))
            : "Yes";
      },
      cy = (t) => (t === "Yes" || t === "Permitted" ? BLU : RED);
    const par = [
      ...["DS-052", "DS-083"].map((i) => {
        const a = say1(pe_, i),
          b = say1(pi_, i);
        return { a: i + " v1, " + (i === "DS-052" ? "Northwind" : "Fjord"), b: a, c: b, col: cy(a), col2: cy(b) };
      }),
      { a: "Answer", b: YW(pe_), c: YW(pi_), col: cw(pe_), col2: cw(pi_) },
    ];
    // ---- four callers
    const wt = s.cz === "job_old_time",
      cT = wt ? P.revised("withdraw") : s.cz ? P.TERMS() : c.T,
      cU = s.cz ? "total" : s.cq,
      cR = P.ask(cU, { evaluatedAt: wt ? P.DUE : s.cz ? P.NOW : c.now }),
      cA = P.callers(cR, cT, s.cz),
      nAg = P.FIVE.filter((u) => P.callers(P.ask(u, { evaluatedAt: c.now }), c.T).agree).length,
      nLk = Object.keys(P.USES).filter((u) => !P.clean(ASKQ(s, u).decision)).length;
    const cD = P.decide(cR, cT),
      cal = cA.rows.map((x) => ({
        a: CAN[x.name],
        b: x.outcome === "permitted" ? "Permitted" : "Refused",
        c: x.reasons.length
          ? uq(
              x.reasons.map((y) => {
                const z = cD.sources.find((o) => o.reasons.includes(y));
                return RS(
                  y,
                  cR,
                  z ? FORCE(cT, cR.evaluatedAt, z.sourceId, z.sourceVersion) : null,
                  z && { ...z, gone: !s.cz && s.fault === "removed" && z.sourceId === "DS-052" },
                );
              }),
            ).join(" ")
          : "The terms allow it.",
        d: x.fingerprint,
        col: x.outcome === "permitted" ? BLU : RED,
      })),
      odd = cal.find((x) => cal.filter((y) => y.b === x.b).length === 1);
    const setFa = (e) => {
      const f = e.target.value,
        n = { ...s, fault: f };
      if (f === s.fault) return;
      act(
        f
          ? "Demo condition: " + (f === "removed" ? "the DS-052 terms record is gone." : "the DS-052 terms cannot be read.")
          : "Demo condition: the DS-052 terms can be read again.",
        { fault: f, stop: f ? STOPS(n) : s.stop, mg: {} },
      );
    };
    const tryGo = once(() => {
      if (!s.fault) return;
      did(
        "A",
        "ma",
        "loaded the DS-052 terms again. They can be read.",
        "The terms can be read again. Your choices were kept." +
          (Object.keys(s.stop).length ? " Permissions that were stopped need a new question before they are used." : ""),
        { fault: "" },
      );
    });
    const tg = (k, t) => ({
      [k + "O"]: s[k],
      [k + "P"]: s[k] ? "true" : "false",
      [k + "T"]: (s[k] ? "Hide " : "Show ") + t,
      [k + "F"]: () => set({ [k]: !s[k] }),
    });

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
        ok,
        shut,
        hdP: ok && !["denied", "loading"].includes(s.tab),
        hA,
        hC,
        hT,
        hP,
        k1: !q ? "None yet" : YW(q) + (od ? " on " + WD(s.day) : ""),
        k1s: !q
          ? s.v
            ? "The day of use is not valid"
            : "No version chosen"
          : (dec || "Trial, no number") +
            (q.still ? ", but the assistant is off" : "") +
            (out_ ? ", " + SHN : "") +
            (od ? ". Today: " + low(YW(q0)) : ", " + sim + HM(r.evaluatedAt)),
        k2: !q ? "None yet" : q.tw,
        k2s: !q
          ? ""
          : q.gate
            ? "The person or project is refused before the terms"
            : q.inv
              ? "Every question is refused until it can be"
              : q.yes
                ? q.term
                : q.term.startsWith("TRM")
                  ? q.term + ", " + LST(q.bad.map((x) => x.sourceId + " " + x.sourceVersion))
                  : q.bad.some((x) => x.late)
                    ? "The terms were recorded later"
                    : q.fin
                      ? "The terms gave this right before"
                      : q.bad.some((x) => x.gone)
                        ? "No record means no permission"
                        : "What the terms do not say is refused",
        k3,
        k3s,
        k4: nY + " of " + P.FIVE.length,
        k4s: P.FIVE.length - nY + " refused, " + sim + HM(c.now),
        fltT: s.fault
          ? s.fault === "removed"
            ? "The terms record of DS-052 is gone, so every use of DS-052 is refused." +
              (r && !HIT(s, r) ? " The question chosen here does not depend on it." : "")
            : "The terms of DS-052 cannot be read, so every use is refused. No answer is guessed."
          : "",
        tryGo,
        v: s.v,
        setV: pickQ("v"),
        r: s.r,
        setR: pickQ("r"),
        pu: s.pu,
        setPu: pickQ("pu"),
        op: s.op,
        setOp: pickQ("op"),
        pe: s.pe,
        setPe: pickQ("pe"),
        pr: s.pr,
        setPr: pickQ("pr"),
        pl: s.pl,
        setPl: pickQ("pl"),
        day: s.day,
        setDay: pickQ("day"),
        dayW: eDay
          ? " "
          : (s.day === TODAY ? "Today, " : "") + WD(s.day) + ", " + (s.day === TODAY ? c.now.slice(11, 16) : "11:00") + " UTC",
        eDay,
        hasV: !!s.v,
        isIn: s.r === "in",
        whs: s.v ? Object.entries(VER[s.v].w).map(([k, x]) => ch(s.f === k, x.b, () => set({ f: k, mg: {} }))) : [],
        ...tg("mc", "more conditions: person, project, place, day"),
        mcL: mcL ? "In use under more conditions: " + mcL + "." : "",
        slip,
        slip2,
        ...tg("drec", "the full decision record"),
        ...tg("mq", "the three columns"),
        keptT,
        rckO: !!kp && kp.again,
        tryM: !!r && HIT(s, r),
        tryP: !r || !HIT(s, r),
        aK: ask("rl", "R. Lindqvist asks permission questions.", "hd"),
        rckGo: once(() => again([num], "A", "ma")),
        mA: say_("A"),
        nxT,
        shT: !!q && !q.yes && !q.gate && totOK,
        shGo: open("total"),
        drB: canDr && !drafted && s.who === "rl" && !drMain,
        drM: canDr && !drafted && s.who === "rl" && drMain,
        drGo,
        drS: canDr && !drafted && s.who !== "rl",
        aD: ask("rl", "R. Lindqvist can draft a request to change the terms.", "hd"),
        mD:
          say_("D") ||
          (canDr && drafted
            ? "A draft request to A. Okafor about this question" +
              (od ? ", for " + WD(s.day) + "," : "") +
              " is kept on this page. It was not sent and grants nothing."
            : ""),
        tri,
        triN,
        ...tg("sf", "what sharing the total would involve"),
        ...tg("al", "all " + Object.keys(P.USES).length + " numbered questions"),
        alN: String(all.length),
        all,
        sfD: kv([
          ["Answer now", YW(tx) + (tx.yes ? " by the demo terms. The approval of the share is missing" : ". " + tx.why)],
          ["Approval of this share", "Missing. For every share of a total, A. Okafor names one person, one purpose and an end date"],
          ["Reader", "S. Brandt, Harbour Advisory (demo)"],
          ["Purpose", "Committee due diligence"],
          ["Content", "One figure: the 13-week net cash change. No lines. The other seven figures of CPY-0006 were not asked here"],
          ["Place", "It stays inside GeFi. No file leaves"],
          ["Kept how long", "The terms do not say. GeFi’s general rule is the life of the project plus 90 days, or until a deletion request. Decided by the owner on 23 Dec 2026 (#1257), not built, not reviewed by counsel"],
          ["Taking it back", "A new terms revision stops later use. It cannot recall a copy somebody already saved"],
          ["Receipt", "Decision number, version and demo fingerprint"],
          ["Availability", "Decision only. CPY-0006 waits for the approval of the share and for M. Haddad, and issuing is held"],
        ]),
        res,
        path,
        pathN: !q
          ? ""
          : q.gate
            ? "The person or project check refused first."
            : q.yes
              ? "The answer is yes because no source refuses."
              : q.inv
                ? "The terms have to be readable first."
                : "One refusal is enough to refuse the whole result.",
        msk,
        mkT,
        trm,
        ...tg("rt", "all terms and rights"),
        rts,
        rtN: "What is not stated is refused. A run on a dataset is blocked until its permitted uses are recorded. The assistant may read DS-031 v3 by its terms, but it is still off, see #1574. Every yes covers the roles analyst and reviewer. For DS-031 v3, calculating and making totals also cover the treasurer and owner, who runs the board cash report on finished #1554.",
        rvT,
        tl,
        rvA: !s.rev && !s.fault,
        aR: ask("ao", "Only A. Okafor can record new terms for DS-052.", "rk"),
        rk: s.rk,
        setRk: (e) => set({ rk: e.target.value, mg: {} }),
        rvGo,
        rvB: !s.fault && due,
        aC: ask("rl", "R. Lindqvist asks permission questions.", "rv"),
        ckGo: once(() => again(duo, "R", "mr")),
        rvN: s.fault
          ? "Nothing can be recorded while the terms have a fault. Use “Try again” in the first card."
          : s.rev && !due
            ? "Both decisions match the terms on record. To try another change, use Reset demo or the comparison below."
            : "",
        mR: say_("R"),
        ...tg("cx", "the effect of each change"),
        ...tg("vh", "kept versions"),
        vh,
        cxs,
        cxN:
          "Asked at 11:15, before a revision of 11:30, " +
          (early ? "all 4 items would go ahead: the new terms did not exist yet. " : "some items would stop. ") +
          "No change was recorded by this table.",
        its,
        itC:
          "Test items on this page, asked again at " +
          c.now.slice(11, 16) +
          " UTC" +
          (s.rev ? " (simulated)" : "") +
          ". Nothing is really waiting",
        enT: ev.inv
          ? "No answer: the terms cannot be read."
          : "No. The terms of DS-084 v1 ended on " + LAST(P.TERMS().find((t) => t.sourceId === "DS-084")) + ".",
        ens: oldW,
        enP:
          "A test result was saved on 20 Nov 2026, 10:00 UTC, while the terms allowed it (test item). Now: " +
          (oldR.deliver ? "it may be used. " : "it may not be used. ") +
          (oldR.action === "delete" ? "It is marked for deletion, simulated. " : oldR.action === "hold" ? "It stays on hold. " : "") +
          (oldR.keep ? "Its demo fingerprint may be kept: " + oldR.keep + "." : "Its fingerprint may not be kept."),
        paT: pe_.inv
          ? "No answer: the terms cannot be read."
          : xt
            ? "Test: two records of the same terms differ, so everything with DS-083 is refused, also inside."
            : pe_.yes
              ? "Both sources say yes."
              : "Not for S. Brandt: " +
                LST(pe_.bad.map((x) => x.sourceId)) +
                " " +
                (pe_.bad.length === 1 ? "says" : "say") +
                " no." +
                (pi_.yes ? " Inside GeFi, yes." : ""),
        par,
        paP: pe_.inv
          ? "Use “Try again” in the first card."
          : xt
            ? "Our copy names the United States and Norway. Theirs, in this test, names Norway only. Nobody guesses which one is right. The data owner at Fjord Data Cooperative (demo) has to settle it."
            : "Every source has to say yes, so the stricter answer counts. Only the data owner at Fjord Data Cooperative (demo) can change the DS-083 terms, not A. Okafor." +
              (pe_.bad.some((x) => x.gone)
                ? " The terms record of DS-052 is gone. Use “Try again” in the first card." +
                  (P.decide(P.ask("partner", { evaluatedAt: c.now }), CT(OK_(s)).T).sources.some(
                    (x) => x.sourceId === "DS-052" && x.reasons.length,
                  )
                    ? " DS-052 refuses after that too, and those terms are for A. Okafor to change."
                    : "")
                : pe_.bad.some((x) => x.sourceId === "DS-052")
                  ? " DS-052 refuses too, and those terms are for A. Okafor to change."
                  : ""),
        cf: s.cf,
        setCf: () => set({ cf: !s.cf }),
        cq: s.cz ? "total" : s.cq,
        setCq: (e) => set({ cq: e.target.value, cz: "" }),
        cz: s.cz,
        setCz: (e) => set({ cz: e.target.value, cq: e.target.value ? "total" : s.cq }),
        czN: wt
          ? "Test: the right to report outside was withdrawn at 11:30, and all four ask about DEC-0913. The job sends 10:30 instead of 12:00."
          : s.cz
            ? "Test: all four ask about DEC-0913 at 11:00 UTC. The export does not say who the reader is."
            : "",
        caT: cA.agree
          ? "Yes, in this calculation: all four are " + low(cal[0].b) + "."
          : "No. " +
            (odd
              ? "The " + low(odd.a) + " is " + low(odd.b) + ", the others are " + low(cal.find((x) => x !== odd).b) + "."
              : "The answers differ."),
        caC:
          P.USES[cU].decision + ", the same question asked four ways at " + cR.evaluatedAt.slice(11, 16) + " UTC" + (s.cz ? " (test)" : ""),
        cal,
        caP: wt
          ? "This is the dangerous case: the job would still send the total. One rule is not enough. All four must also send the same facts and the present time."
          : s.cz
            ? "The export is refused because its question is incomplete. One rule is not enough. All four must send the same facts."
            : nAg +
              " of " +
              P.FIVE.length +
              " main uses agree. " +
              (nLk === 0 ? "None" : nLk) +
              " of the " +
              Object.keys(P.USES).length +
              " answers contains an amount, an invoice number or a reference to an agreement. The fingerprint includes the time asked, so a version kept from another time has another one.",
        who: s.who,
        setWho: (e) => {
          if (e.target.value === s.who) return;
          set({ who: e.target.value, mg: {} });
          if (jp && s.tab !== "primary")
            setTimeout(() => {
              const t = document.querySelector("[data-state-button][aria-pressed=true]");
              if (t) t.focus();
            }, 80);
        },
        fa: s.fault,
        setFa,
        back: {
          next: this.back(QS("backtest"), "hd1537"),
          empty: this.back({ v: "" }, "v1537"),
          denied: this.back({ who: "jp" }, "dn1537"),
          stale: this.back(Object.assign({ rev: "withdraw", vh: true }, QS("total")), "rv1537"),
          rec: this.back(
            Object.assign({ fault: "unreadable", stop: STOPS({ rev: "", fault: "unreadable", hist: H0(), stop: {} }) }, QS("board_rows")),
            "ft1537",
          ),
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
