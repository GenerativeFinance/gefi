// #1556 Financial error correction case and impact trace: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const c2 = (c) => {
  const a = Math.abs(c),
    d = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  return (c < 0 ? "\u2212" : "") + d;
};
const kv = (a) => a.map(([k, v]) => ({ k, v }));
// Board 1556, correction case COR-0009. Fictional data. Synchronous, no imports, no crypto. Money is whole US cents (Number).
// Rules marked [#1871] match error-corrections.ts at 259d1991a. Rules marked [demo] are proposed and exist only here.
const R = (() => {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    ms = (t) => Date.parse(t);
  // Demo fingerprint: a short label that changes when the content changes. It is not a security digest.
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
  const NOW = "2026-12-15T11:00:00Z";

  // ---- the file and the figures
  const FEED = [
    ["Sep 2026", "61.2"],
    ["Oct 2026", "63.4"],
    ["Nov 2026", "65.4"],
  ]; // contractor payroll as written in DS-044
  const OTHER = 21000000,
    BUDGET = 38000000,
    LEDGER = 19000000; // cents
  // [demo] exact decimal shift, never rounded. unit 'usd' or 'thousand'
  function toCents(text, unit) {
    const m = /^(-?)(\d{1,9})(?:\.(\d{1,8}))?$/.exec(String(text).trim());
    if (!m) return { error: "Enter a number such as 65.4." };
    if (unit !== "usd" && unit !== "thousand") return { error: "Choose the unit of the file." };
    const f = (m[3] || "").replace(/0+$/, ""),
      places = unit === "thousand" ? 5 : 2;
    if (f.length > places) return { error: "This value does not convert to whole cents. Ask the data owner; do not round it." };
    const n = Number(m[2] + f.padEnd(places, "0")); // at most 14 digits, exact
    return { cents: m[1] && n ? -n : n };
  }
  function figures(unit, feed = FEED) {
    let payroll = 0;
    const rows = [];
    for (const [month, text] of feed) {
      const c = toCents(text, unit);
      if (c.error) return { error: c.error, month };
      rows.push([month, c.cents]);
      payroll += c.cents;
    }
    const spent = OTHER + payroll;
    return { rows, payroll, spent, remaining: BUDGET - spent };
  }
  const decision = (remaining) => (remaining >= 0 ? "Release phase 2: budget remains" : "Hold phase 2: budget is overspent"); // [demo]
  const material = (delta) => {
    const limit = BUDGET * 0.05;
    return { limit, share: Math.abs(delta) / BUDGET, over: Math.abs(delta) >= limit };
  }; // [demo] 5% of budget
  const unitsCheck = (total, ledger = LEDGER) => ({
    difference: total - ledger,
    pass: ledger !== 0 && Math.abs(total - ledger) <= Math.abs(ledger) * 0.01,
  }); // [demo] regression case: within 1% of ledger

  // ---- the dependency index
  const n = (id, kind, projectId, dependsOn = []) => ({ id, kind, projectId, dependsOn });
  const NODES = [
    n("DS-044", "source", "PRJ-017"),
    n("MDL-0021", "model", "PRJ-017"),
    n("RUN-2330", "run", "PRJ-017", ["DS-044", "MDL-0021"]),
    n("REV-0140", "review", "PRJ-017", ["RUN-2330"]),
    n("RPT-0045", "report", "PRJ-017", ["REV-0140"]),
    n("RPT-0046", "report", "PRJ-017", ["REV-0140"]),
    n("FND-003", "application", "PRJ-017", ["RPT-0045"]),
    n("SCH-011", "schedule", "PRJ-017", ["RPT-0046"]),
    n("CPY-0021", "recipient_copy", "PRJ-017", ["RPT-0045"]),
    n("CPY-0022", "recipient_copy", "PRJ-017", ["RPT-0045"]),
    n("CPY-0023", "recipient_copy", "PRJ-017", ["RPT-0046"]),
    n("CPY-0024", "recipient_copy", "PRJ-017", ["RPT-0046"]),
    n("DS-030", "source", "PRJ-019"),
    n("RUN-2327", "run", "PRJ-019", ["DS-030", "MDL-0021"]),
    n("RPT-0047", "report", "PRJ-019", ["RUN-2327"]),
    n("RUN-2301", "run", "PRJ-014"),
    n("RUN-2302", "run", "PRJ-014"),
    n("REV-0118", "review", "PRJ-014", ["RUN-2301", "RUN-2302"]),
    n("RPT-0042", "report", "PRJ-014", ["REV-0118"]),
    n("ASM-0007-v3", "source", "PRJ-014"),
    n("RUN-2270", "run", "PRJ-014", ["ASM-0007-v3"]),
    n("RPT-0039", "report", "PRJ-014", ["RUN-2270"]),
  ];
  const EXPECTED = ["CPY-0021", "CPY-0022", "CPY-0023", "CPY-0024", "FND-003", "REV-0140", "RPT-0045", "RPT-0046", "RUN-2330", "SCH-011"]; // written down before tracing
  // [#1871] everything that depends on the origin; an incomplete or circular index gives no list
  function affected(nodes, originId) {
    const by = new Map(nodes.map((x) => [x.id, x]));
    if (by.size !== nodes.length) return { refused: "node_duplicate" };
    for (const x of nodes) for (const d of x.dependsOn) if (!by.has(d)) return { refused: "dependency_missing", at: x.id, needs: d };
    const st = new Map();
    const visit = (id) => {
      if (st.get(id) === 2) return true;
      if (st.get(id) === 1) return false;
      st.set(id, 1);
      for (const d of by.get(id).dependsOn) if (!visit(d)) return false;
      st.set(id, 2);
      return true;
    };
    for (const id of by.keys()) if (!visit(id)) return { refused: "dependency_cycle" };
    if (!by.has(originId)) return { refused: "origin_unknown" };
    const hit = new Set([originId]);
    for (let size = 0; size !== hit.size;) {
      size = hit.size;
      for (const x of by.values()) if (x.dependsOn.some((d) => hit.has(d))) hit.add(x.id);
    }
    hit.delete(originId);
    return { ids: [...hit].sort(cmp), nodes: [...hit].sort(cmp).map((id) => by.get(id)) };
  }
  // [demo] exact comparison with the list written down before tracing
  const reconcile = (traced, expected = EXPECTED) => {
    const missing = expected.filter((x) => !traced.includes(x)),
      extra = traced.filter((x) => !expected.includes(x));
    return { missing, extra, exact: !missing.length && !extra.length };
  };

  // ---- the case
  const CASE = {
    id: "COR-0009",
    originId: "DS-044",
    cause: "source_error",
    occurredAt: "2026-12-01T08:00:00Z",
    discoveredAt: "2026-12-14T09:05:00Z",
    containedAt: "2026-12-14T12:15:00Z",
    materiality: "material",
    authorityId: "A-Okafor",
    notify: true,
    notifyReason: "Two reports show too much budget left",
  };
  // cause: source_error | arithmetic_defect | later_revision. digests: {nodeId: fingerprint as issued}  [#1871]
  function assess(c, nodes, digests) {
    if (!c.notifyReason || ms(c.occurredAt) > ms(c.discoveredAt) || (c.containedAt !== null && ms(c.discoveredAt) > ms(c.containedAt)))
      return { refused: "times_or_reason" };
    const a = affected(nodes, c.originId);
    if (a.refused) return a;
    const recall = c.cause !== "later_revision";
    return {
      recall,
      minutes: c.containedAt === null ? null : Math.floor((ms(c.containedAt) - ms(c.discoveredAt)) / 60000),
      holds: a.nodes.map((x) => ({
        nodeId: x.id,
        kind: x.kind,
        projectId: x.projectId,
        artifactDigest: digests[x.id],
        action: recall ? "hold" : "keep",
      })),
    };
  }
  const span = (min) =>
    min === null
      ? "not contained yet"
      : [
          [Math.floor(min / 1440), "d"],
          [Math.floor(min / 60) % 24, "h"],
          [min % 60, "min"],
        ]
          .filter((p, i) => p[0] || (i === 2 && min < 60))
          .map((p) => p.join(" "))
          .join(" ");

  // ---- issued and corrected content
  const FIG = { payroll: "Contractor payroll, Sep to Nov 2026", spent: "Spent to 30 Nov 2026", remaining: "Budget left" };
  const USES = { "RUN-2330": ["payroll", "spent", "remaining"], "RPT-0045": ["remaining"], "RPT-0046": ["payroll", "spent"] };
  const NEXT = { "RUN-2330": "RUN-2331", "RPT-0045": "RPT-0045 v2", "RPT-0046": "RPT-0046 v2" };
  const pickFig = (id, f) => Object.fromEntries(USES[id].map((k) => [k, f[k]]));
  const issued = (id) => fp(USES[id] ? { id, version: 1, figures: pickFig(id, figures("usd")) } : { id, version: 1 });
  const DIGESTS = Object.fromEntries(NODES.map((x) => [x.id, issued(x.id)]));
  function draft(id, unit = "thousand", by = "R-Lindqvist") {
    const a = figures("usd"),
      b = figures(unit);
    return {
      caseId: "COR-0009",
      nodeId: id,
      originalDigest: DIGESTS[id],
      revisedDigest: fp({ id, version: unit === "usd" ? 1 : 2, figures: pickFig(id, b) }),
      reason: "The file gives USD thousands. It was read as USD.",
      preparedBy: by,
      approvedBy: "",
      approvedAt: NOW,
      changes: USES[id].map((k) => ({ figureId: k, currency: "USD", original: a[k], revised: b[k] })),
      originalDecision: decision(a.remaining),
      revisedDecision: decision(b.remaining),
    };
  }
  // [#1871] checks in this order
  function correct(c, holds) {
    if (!c.reason.trim() || !c.approvedBy || !c.changes.length) return { refused: "fields" };
    const h = holds.find((x) => x.nodeId === c.nodeId && x.action === "hold");
    if (!h) return { refused: "not_held" };
    if (h.artifactDigest !== c.originalDigest) return { refused: "original_mismatch" };
    if (c.preparedBy === c.approvedBy) return { refused: "approval_not_independent" };
    if (c.originalDigest === c.revisedDigest || c.changes.every((x) => x.original === x.revised)) return { refused: "nothing_changed" };
    if (new Set(c.changes.map((x) => x.figureId)).size !== c.changes.length) return { refused: "figure_duplicate" };
    return {
      ok: {
        ...c,
        deltas: c.changes.map((x) => ({ figureId: x.figureId, currency: x.currency, delta: x.revised - x.original })),
        fingerprint: fp(c),
      },
    };
  }
  // [#1871] what a reader gets now: current | corrected | superseded | held
  function access(holds, corrections, nodeId, digest) {
    const h = holds.find((x) => x.nodeId === nodeId),
      f = corrections.filter((c) => c.nodeId === nodeId).at(-1);
    if (!h || h.action === "keep") return { status: "current", serve: digest };
    if (f && f.revisedDigest === digest) return { status: "corrected", serve: digest };
    if (f && h.artifactDigest === digest) return { status: "superseded", serve: null, replacedBy: f.revisedDigest, reason: f.reason };
    return { status: "held", serve: null };
  }
  // [demo] the schedule stays blocked until the run and the report it repeats both have an approved correction
  const scheduleReady = (corrections) => ["RUN-2330", "RPT-0046"].every((id) => corrections.some((c) => c.nodeId === id));

  // ---- notices
  const RECIPIENTS = ["REC-41", "REC-42", "REC-43", "REC-44"];
  const COPIES = [
    // openings before the freeze; the reference counts each served opening as a copy outside control
    { id: "CPY-0021", of: "RPT-0045", to: "REC-41", opened: 1, used: true },
    { id: "CPY-0022", of: "RPT-0045", to: "REC-42", opened: 2, used: true },
    { id: "CPY-0023", of: "RPT-0046", to: "REC-43", opened: 1, used: true },
    { id: "CPY-0024", of: "RPT-0046", to: "REC-44", opened: 1, used: false },
  ];
  const e = (noticeId, recipientRef, at, event) => ({ noticeId, recipientRef, at, event });
  const EVENTS = [
    e("N-1", "REC-41", "2026-12-14T12:20:00Z", "queued"),
    e("N-1", "REC-41", "2026-12-14T13:05:00Z", "acknowledged"),
    e("N-2", "REC-42", "2026-12-14T12:20:00Z", "queued"),
    e("N-2", "REC-42", "2026-12-14T15:40:00Z", "offline_copy_reported"),
    e("N-3", "REC-43", "2026-12-14T12:20:00Z", "queued"),
    e("N-3", "REC-43", "2026-12-14T12:21:00Z", "delivery_failed"),
    e("N-4", "REC-44", "2026-12-14T12:20:00Z", "queued"),
    e("N-4", "REC-44", "2026-12-15T08:10:00Z", "acknowledged"),
  ];
  // [#1871] queued | delivery_failed | unreachable | acknowledged | not_notified. Only an acknowledgment counts as one.
  function notices(events, recipients = RECIPIENTS) {
    if (events.some((x) => !recipients.includes(x.recipientRef))) return { refused: "recipient_unknown" };
    return {
      rows: [...recipients].sort(cmp).map((ref) => {
        const own = events.filter((x) => x.recipientRef === ref).sort((a, b) => ms(a.at) - ms(b.at)),
          d = own.filter((x) => x.event !== "offline_copy_reported").at(-1);
        return {
          recipientRef: ref,
          state: own.some((x) => x.event === "acknowledged") ? "acknowledged" : d ? d.event : "not_notified",
          offlineCopy: own.some((x) => x.event === "offline_copy_reported"),
        };
      }),
    };
  }
  const openCopies = (rows) => COPIES.filter((c) => rows.find((r) => r.recipientRef === c.to).state !== "acknowledged");

  // ---- closing [#1871]. k = {ledgerDifference, outstandingOwners, impactReport, regressionCaseId, classifications:[{nodeId,reviewerId,usedWrongFigure}], responses:[{nodeId,response,decidedBy}]}
  function gaps(c, holds, corrections, rows, k) {
    const g = [];
    if (c.containedAt === null) g.push("not_contained");
    if (c.materiality === "undetermined") g.push("materiality_undetermined");
    if (k.ledgerDifference !== 0) g.push("ledger_not_reconciled");
    if (k.impactReport === null) g.push("impact_report_missing");
    if (k.regressionCaseId === null) g.push("regression_case_missing");
    k.outstandingOwners.forEach((o) => g.push("owner_outstanding:" + o));
    for (const h of holds) {
      const cl = k.classifications.filter((x) => x.nodeId === h.nodeId);
      if (cl.length !== 1) g.push("unclassified:" + h.nodeId);
      if (
        h.action === "hold" &&
        !(cl[0] && cl[0].usedWrongFigure === false) &&
        (h.kind === "report" || h.kind === "run") &&
        !corrections.some((x) => x.nodeId === h.nodeId && x.caseId === c.id)
      )
        g.push("uncorrected:" + h.nodeId);
      if (h.action === "hold" && h.kind === "application" && !k.responses.some((x) => x.nodeId === h.nodeId))
        g.push("application_response_missing:" + h.nodeId);
    }
    if (c.notify)
      rows.filter((r) => r.state !== "acknowledged" && r.state !== "unreachable").forEach((r) => g.push("notice_open:" + r.recipientRef));
    return g.sort(cmp);
  }
  return {
    NOW,
    fp,
    FEED,
    OTHER,
    BUDGET,
    LEDGER,
    toCents,
    figures,
    decision,
    material,
    unitsCheck,
    NODES,
    EXPECTED,
    affected,
    reconcile,
    CASE,
    assess,
    span,
    FIG,
    USES,
    NEXT,
    DIGESTS,
    draft,
    correct,
    access,
    scheduleReady,
    RECIPIENTS,
    COPIES,
    EVENTS,
    notices,
    openCopies,
    gaps,
  };
})();
R.USES["RPT-0048"] = ["remaining"];
R.NEXT["RPT-0048"] = "RPT-0048 v2";
R.DIGESTS["RPT-0048"] = R.fp({ id: "RPT-0048", version: 1, figures: { remaining: R.figures("usd").remaining } });
const NM = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", JP: "J. Park" },
  RO = { RL: "analyst", MH: "reviewer", AO: "treasurer and owner", JP: "read-only" },
  HY = { RL: "R-Lindqvist", MH: "M-Haddad", AO: "A-Okafor" };
const F0 = R.figures("usd"),
  F1 = R.figures("thousand"),
  U = c2,
  DU = (c) => (c > 0 ? "+" : "") + c2(c),
  li = (a) => a.map((t) => ({ t })),
  pl = (n, w) => n + " " + w + (n === 1 ? "" : "s"),
  yn = (b) => (b ? "on" : "off"),
  tf = (b) => (b ? "true" : "false"),
  and = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const tm = (t) => Number(t.slice(8, 10)) + " " + MO[Number(t.slice(5, 7)) - 1] + " " + t.slice(11, 16),
  WH = "15 Dec 2026, 11:00 UTC";
const num = (t) => {
    t = t.trim();
    if (!/^(\d{1,8}|\d{1,3}(,\d{3}){1,2})(\.\d{1,2})?$/.test(t)) return null;
    const [a, b = ""] = t.replace(/,/g, "").split("."),
      c = Number(a) * 100 + Number((b + "00").slice(0, 2));
    return c <= 1e9 ? c : null;
  },
  EA = "Enter an amount from 0 to 10,000,000.00, such as 190,000.00.";
const LATE = { id: "RPT-0048", kind: "report", projectId: "PRJ-017", dependsOn: ["RUN-2330"] };
const ND = (ix) =>
  ix === "late"
    ? [...R.NODES, LATE]
    : ix === "miss"
      ? R.NODES.filter((x) => x.id !== "MDL-0021")
      : ix === "link"
        ? R.NODES.map((x) => (x.id === "RPT-0046" ? { ...x, dependsOn: [] } : x))
        : ix === "circ"
          ? R.NODES.map((x) => (x.id === "DS-044" ? { ...x, dependsOn: ["RPT-0045"] } : x))
          : R.NODES;
const KD = {
  source: "File",
  model: "Method",
  run: "Run",
  review: "Review",
  report: "Report",
  application: "Funding package",
  schedule: "Schedule",
  recipient_copy: "Copy",
};
const NAME = {
  "DS-044": "Contractor payroll, read again 14 Dec",
  "RUN-2330": "Budget run",
  "REV-0140": "Review by T. Weber, approved 3 Dec",
  "RPT-0045": "Risk review, Nov 2026",
  "RPT-0046": "Monthly cost report, Nov 2026",
  "RPT-0048": "Report built on 15 Dec",
  "FND-003": "funding package",
  "SCH-011": "monthly schedule",
  "CPY-0021": "copy for REC-41",
  "CPY-0022": "copy for REC-42",
  "CPY-0023": "copy for REC-43",
  "CPY-0024": "copy for REC-44",
};
const PROP = {
    "RUN-2330": "It read the file as USD.",
    "REV-0140": "It approved RUN-2330.",
    "RPT-0045": "It states budget left of " + U(F0.remaining) + ".",
    "RPT-0046": "It states spending of " + U(F0.spent) + ".",
    "RPT-0048": "It was built from RUN-2330.",
    "FND-003": "It states budget left of " + U(F0.remaining) + ".",
    "SCH-011": "It repeats RPT-0046.",
    "CPY-0021": "It shows RPT-0045.",
    "CPY-0022": "It shows RPT-0045.",
    "CPY-0023": "It shows RPT-0046.",
    "CPY-0024": "The cost section was withheld. Only headcount was shown.",
  },
  pv = (id) => (id === "CPY-0024" ? "no" : "yes");
const NS = {
    acknowledged: "Acknowledged",
    queued: "Placed, not acknowledged",
    delivery_failed: "Delivery failed",
    unreachable: "Cannot be reached",
    not_notified: "Not notified",
  },
  EV = {
    queued: "placed",
    acknowledged: "acknowledged",
    offline_copy_reported: "offline copy",
    delivery_failed: "delivery failed",
    unreachable: "recorded as cannot be reached",
  };
const FA = { amend: "Amend it", withdraw: "Withdraw it", no_change_needed: "No change needed" },
  FL = { amend: "amend", withdraw: "withdraw", no_change_needed: "no change needed" };
const MA = { material: "Material", not_material: "Not material", undetermined: "Not decided" };
// everything the page says about the case is read from here
const CALC = (q) => {
  const tr = R.affected(ND(q.ix), "DS-044"),
    rc = tr.refused ? null : R.reconcile(tr.ids),
    c = { ...R.CASE, materiality: q.cd.mat, notify: q.cd.no === "yes" };
  const as = R.assess(c, q.h48 ? ND("late") : R.NODES, R.DIGESTS),
    holds = as.holds,
    held = holds.map((h) => h.nodeId),
    corr = Object.keys(q.cr)
      .filter((i) => q.cr[i].st === "ok")
      .map((i) => q.cr[i].c);
  const evs = [...R.EVENTS, ...q.ev],
    rows = R.notices(evs).rows,
    unres = R.openCopies(rows),
    done = (id) => corr.some((x) => x.nodeId === id),
    run = done("RUN-2330") ? "RUN-2331" : "RUN-2330";
  const ledOk = !!q.lg && run === "RUN-2331" && q.lg.run === run && q.lg.val === R.LEDGER && q.lg.diff === 0,
    sn = R.fp({ cl: q.cl, co: corr.map((x) => x.fingerprint).sort(), cd: q.cd, fr: q.fr ? [q.fr.v, q.fr.why] : null, held }),
    irOk = !!q.ir && q.ir.sn === sn;
  const g = R.gaps(c, holds, corr, rows, {
    ledgerDifference: ledOk ? 0 : 1,
    outstandingOwners: q.ow ? [] : ["A-Okafor"],
    impactReport: irOk ? q.ir.sn : null,
    regressionCaseId: q.rg_ ? "REG-009" : null,
    classifications: Object.keys(q.cl)
      .filter((i) => held.includes(i))
      .map((i) => ({ nodeId: i, reviewerId: "M-Haddad", usedWrongFigure: q.cl[i].v === "yes" })),
    responses: q.fr ? [{ nodeId: "FND-003", response: q.fr.v, decidedBy: "A-Okafor" }] : [],
  });
  if (tr.refused || rc.missing.length) g.push("links:");
  if (rc && rc.extra.some((x) => !held.includes(x))) g.push("late:RPT-0048");
  const of = (k) => g.filter((x) => x === k || x.startsWith(k + ":")).map((x) => x.split(":")[1] || "");
  const last = q.ks[q.ks.length - 1];
  return {
    tr,
    rc,
    as,
    holds,
    held,
    corr,
    evs,
    rows,
    unres,
    done,
    run,
    ledOk,
    sn,
    irOk,
    g,
    n: g.length,
    of,
    shut: !!last && !last.ro,
    acc: (id) => R.access(holds, corr, id, R.DIGESTS[id]).status,
  };
};
const HOLDT = "14 Dec 2026, 12:15 UTC",
  lc = (t) => (/^[A-Z]{2}/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));

const START = () => ({
  who: "RL",
  ix: "ok",
  wo: "DS-044",
  h48: false,
  cl: {},
  cr: {},
  ev: [],
  fr: null,
  lg: null,
  ow: false,
  ir: null,
  irs: [],
  rg_: false,
  cd: {
    mat: "material",
    no: "yes",
    mr: { why: "", at: "14 Dec 2026, 12:15 UTC" },
    nr: { why: "Two reports show too much budget left", at: "14 Dec 2026, 12:15 UTC" },
  },
  ks: [],
  hs: [],
  msg: null,
  er: {},
  co: "",
  open: null,
  ws: false,
  uxr: "",
  fao: false,
  lko: false,
  oc: false,
  cy: "",
  rt: "",
  an: "",
  fa: "",
  fy: "",
  ux: "",
  ls: "190,000.00",
  rg: "190.00",
  dm: "material",
  dn: "yes",
  dy: "",
  dz: "",
  mt: "19,000.00",
  cdo: false,
  rv: "RPT-0045",
  tl: false,
  hi: false,
  kp: -1,
  ro: "",
  pr: "REC-42",
  pe: "acknowledged",
  log: [],
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }
  renderVals() {
    const s = this.state;

    const base = this.base(["tm", "na"]);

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
    const X = CALC(s),
      nm = NM[s.who],
      see = s.who !== "JP",
      den = !see || s.tab === "denied",
      live = !X.shut,
      AM = "var(--wa)",
      RD = "var(--bad)",
      GN = "var(--tx)",
      tr = X.tr,
      rc = X.rc,
      nums = (q) => pl(CALC(q).n, "item") + " open.";
    // a person without access gets the refusal on every tab
    if (!see && s.tab !== "primary")
      Object.keys(base.is).forEach((k) => {
        base.is[k] = k === "denied";
      });
    // one way to record, one way to refuse, one way to mark a field
    const did = (c, t, o, by) => {
      const w = by || nm;
      act(w + ": " + t, { ...o, msg: { c, t: t + " " + nums({ ...s, ...o }) }, er: {}, hs: [...s.hs, WH + ", " + w + ": " + t] });
      foc("m" + c + "1556");
    };
    const no = (c, t) => {
      t += " Nothing changed.";
      if (!(s.msg && s.msg.c === c && s.msg.t === t))
        act(nm + " was refused: " + t, { msg: { c, t }, er: {}, hs: [...s.hs, WH + ", " + nm + " was refused: " + t] });
      foc("m" + c + "1556");
    };
    const same = (c, t) => {
        set({ msg: { c, t }, er: {} });
        foc("m" + c + "1556");
      },
      bad = (k, id, t) => {
        set({ er: { [k]: t }, msg: null });
        foc(id + "1556");
      };
    const may = (r, c, what) => {
      if (!live) {
        no(c, "COR-0009 is closed. A. Okafor must reopen it first.");
        return false;
      }
      if (!r.includes(s.who)) {
        no(c, "Only " + r.map((x) => NM[x]).join(" or ") + " can " + what + ". " + nm + " is the " + RO[s.who] + ".");
        return false;
      }
      return true;
    };
    const ty = (k, e) => (v) => set({ [k]: v.target.value, er: e && s.er[e] ? {} : s.er }),
      mg = (c) => (s.msg && s.msg.c === c ? s.msg.t : "");
    const answered = X.held.filter((i) => s.cl[i]),
      marked = (i) => !!s.cl[i] && s.cl[i].v === "no",
      fix = ["RUN-2330", "RPT-0045", "RPT-0046", "RPT-0048"].filter((i) => X.held.includes(i)),
      need = fix.filter((i) => !marked(i)),
      okd = need.filter(X.done),
      back = need.filter((i) => s.cr[i] && s.cr[i].st === "back");
    // the run comes first: a report rests on it. Returns and answers stay with the correction, oldest first.
    const early = (i) => i !== "RUN-2330" && !X.done("RUN-2330"),
      talk = (i) =>
        ((s.cr[i] || {}).hx || []).flatMap((x, j, l) => {
          const n = l.length > 1 ? " " + (j + 1) : "";
          return [["Returned" + n, "M. Haddad: “" + x.why + "”"]].concat(x.ans ? [["Answer" + n, "R. Lindqvist: “" + x.ans + "”"]] : []);
        }),
      runBy = (back.includes("RUN-2330") ? "R. Lindqvist, M. Haddad" : "M. Haddad") + ", then ";
    // where the records stand now, used by the headline, the trace and the closing record
    const repl = X.held.filter((i) => X.acc(i) === "superseded"),
      onh = X.held.length - repl.length,
      moved = repl.length
        ? repl.length +
          (repl.length === 1 ? " is" : " are") +
          " now replaced by a corrected version and " +
          onh +
          (onh === 1 ? " stays" : " stay") +
          " on hold."
        : "",
      still = X.held
        .filter((i) => !repl.includes(i) && !need.includes(i))
        .sort((a, b) => R.NODES.findIndex((x) => x.id === a) - R.NODES.findIndex((x) => x.id === b));
    const row = (ref) => X.rows.find((r) => r.recipientRef === ref),
      cpy = (ref) => R.COPIES.find((c) => c.to === ref).id,
      nst = (ref) => NS[row(ref).state] + (row(ref).offlineCopy ? ", offline copy" : ""),
      un = X.unres.map((c) => c.id),
      acks = X.rows.filter((r) => r.state === "acknowledged").length;
    const v1 = (i) => (i.startsWith("RPT") ? i + " v1" : i),
      ready = R.scheduleReady(X.corr),
      opn = (a) => a.reduce((n, c) => n + c.opened, 0);
    const st = (i) => {
      const a = X.acc(i),
        lost = rc && rc.missing.includes(i) ? "Not found by this trace. " : "";
      if (i === "DS-044") return { st: "Read again correctly", c: GN };
      const mk = marked(i) ? ", marked not affected" : "";
      if (i.startsWith("CPY")) {
        const r = row(R.COPIES.find((c) => c.id === i).to);
        return { st: lost + nst(r.recipientRef) + mk, c: r.state === "acknowledged" ? GN : r.state === "queued" ? AM : RD };
      }
      if (!X.held.includes(i)) return { st: "Not on hold", c: RD };
      if (a === "superseded") return { st: lost + "Replaced by " + R.NEXT[i], c: GN };
      return {
        st:
          lost +
          "On hold" +
          mk +
          (i === "FND-003"
            ? s.fr
              ? ". Answer: " + FL[s.fr.v]
              : ". No answer yet"
            : i === "SCH-011" && ready
              ? ", A. Okafor may lift it"
              : ""),
        c: AM,
      };
    };
    const nd = (i, k) =>
      Object.assign(
        { id: i, k: k || KD[(i === "RPT-0048" ? LATE : R.NODES.find((x) => x.id === i)).kind] + (NAME[i] ? ": " + NAME[i] : "") },
        st(i),
      );
    const lane = (i) => {
      const kids = R.NODES.filter((x) => x.dependsOn.includes(i)).map((x) => nd(x.id, NAME[x.id]));
      return {
        n: nd(i, i === "RPT-0048" ? "Built from RUN-2330 on 15 Dec, after the hold and without a review" : NAME[i]),
        kids,
        has: kids.length > 0,
      };
    };
    const lateIn = s.ix === "late" || s.h48,
      why0 = (t) =>
        t.refused === "dependency_missing"
          ? "No list. " + t.at + " needs " + t.needs + ", which is missing from the links, so any list would be incomplete."
          : "No list. The links go round in a circle, so what depends on what is unclear.";
    const rset = ["RPT-0045", "RPT-0046"].concat(lateIn ? ["RPT-0048"] : []),
      W = ["No", "One", "Two", "Three", "Four"];
    // what-if trace
    const wid = { ASM: "ASM-0007-v3" }[s.wo] || s.wo,
      wt = R.affected(ND(s.ix), wid),
      wx = (() => {
        if (wt.refused) return why0(wt);
        if (s.wo === "DS-044") return "This is the case itself: " + pl(wt.ids.length, "record") + ".";
        if (!wt.ids.length) return "Nothing used this record. No other record depends on " + wid + ".";
        if (s.wo === "ASM") {
          const a = R.assess({ ...R.CASE, originId: wid, cause: "later_revision", notify: false, containedAt: null }, ND(s.ix), R.DIGESTS);
          return (
            "What-if: " +
            and(wt.ids) +
            " used it. It was right when it was used, so " +
            (a.recall ? "they go on hold." : "this is a later revision and nothing goes on hold.")
          );
        }
        const pr = ND(s.ix)
          .filter((x) => wt.ids.includes(x.id) && x.projectId === "PRJ-019")
          .map((x) => x.id);
        return (
          "What-if: " +
          pl(wt.ids.length, "record") +
          " would be affected" +
          (s.wo === "MDL-0021"
            ? ": the " +
              (wt.ids.length - pr.length) +
              " found from this method in PRJ-017, plus " +
              and(pr) +
              " of the control project. The control uses the same method, but another file."
            : ": " + and(wt.ids) + ". None of them is in this case.")
        );
      })();
    // what is open, step by step; the counts add up to the total
    const G = (k) => X.of(k).length,
      nopen = X.of("notice_open");
    const steps = [
      ["Answers for each record", "unclassified", answered.length + " of " + X.held.length + " answered", "M. Haddad"],
      [
        "Corrections",
        "uncorrected",
        okd.length + " of " + need.length + " approved" + (back.length ? ". Returned: " + and(back) : ""),
        back.length ? "R. Lindqvist, then M. Haddad" : "M. Haddad",
      ],
      [
        "Notices",
        "notice_open",
        nopen.length
          ? nopen.map((r) => r + ": " + (row(r).state === "queued" ? "not acknowledged" : NS[row(r).state].toLowerCase())).join(". ")
          : s.cd.no === "no"
            ? "Decision: do not tell recipients"
            : un.length
              ? "No notice waits. Still unresolved: " + and(un)
              : "All acknowledged",
        [...new Set(nopen.map((r) => (row(r).state === "queued" ? r + " itself" : "R. Lindqvist or A. Okafor")))].join(", "),
      ],
      ["FND-003", "application_response_missing", s.fr ? FA[s.fr.v] : "No answer recorded", "A. Okafor"],
      [
        "Ledger check",
        "ledger_not_reconciled",
        s.lg
          ? "Checked against " + s.lg.run + ": difference " + U(s.lg.diff)
          : "Not checked" + (X.done("RUN-2330") ? "" : ". It needs RUN-2331 approved"),
        X.done("RUN-2330") ? "R. Lindqvist" : runBy + "R. Lindqvist",
      ],
      [
        "Owner",
        "owner_outstanding",
        s.ow ? "Revised decision confirmed" : "Revised decision not confirmed",
        X.done("RUN-2330") ? "A. Okafor" : runBy + "A. Okafor",
      ],
      [
        "Impact report",
        "impact_report_missing",
        s.ir ? "Version " + s.ir.v + (X.irOk ? " is current" : " is out of date") : "Not written",
        "R. Lindqvist",
      ],
      ["Repeat check", "regression_case_missing", s.rg_ ? "REG-009 is kept" : "REG-009 is not kept yet", "R. Lindqvist"],
      ["Materiality", "materiality_undetermined", MA[s.cd.mat], "A. Okafor"],
      [
        "Links",
        "links",
        tr.refused
          ? "No list"
          : rc.missing.length
            ? rc.missing.length + " missing"
            : "0 missing, " + rc.extra.length + " extra" + (G("late") ? ", not on hold" : rc.extra.length ? ", on hold too" : ""),
        G("links") ? "R. Lindqvist" : "A. Okafor",
      ],
    ].map(([a, g, b, w]) => {
      const n = G(g) + (g === "links" ? G("late") : 0);
      return { a, b, c: String(n), d: n ? w : "Done", n };
    });
    const nxt = !live
      ? ["It is closed. The closing record keeps every answer, notice and refusal.", "cz", ""]
      : G("links")
        ? ["R. Lindqvist repairs the links between records, so the list can be trusted.", "tr", "Go to the trace"]
        : G("late")
          ? ["A. Okafor puts RPT-0048 on hold. It was built from the wrong run after the others were held.", "tr", "Go to the trace"]
          : back.length
            ? ["R. Lindqvist answers why " + and(back) + (back.length > 1 ? " were" : " was") + " returned.", "co", "Go to the corrections"]
            : G("uncorrected")
              ? [
                  "M. Haddad reviews " +
                    (G("uncorrected") === 1 ? "the last correction" : "the " + W[G("uncorrected")].toLowerCase() + " corrections") +
                    ".",
                  "co",
                  "Go to the corrections",
                ]
              : G("unclassified")
                ? [
                    "M. Haddad answers for " + pl(G("unclassified"), "record") + " whether it used the wrong figure.",
                    "tr",
                    "Go to the records",
                  ]
                : nopen.some((r) => row(r).state !== "queued")
                  ? [
                      "Try the failed notice to " +
                        and(nopen.filter((r) => row(r).state !== "queued")) +
                        " again, or record that the recipient cannot be reached.",
                      "nt",
                      "Go to the notices",
                    ]
                  : G("application_response_missing")
                    ? ["A. Okafor records an answer for FND-003.", "fu", "Go to FND-003"]
                    : G("materiality_undetermined")
                      ? ["A. Okafor decides whether the error is material.", "mGx", "Go to the decisions"]
                      : X.n && nopen.length < X.n
                        ? [
                            "Still to do: " +
                              and(steps.filter((x) => x.n && x.a !== "Notices").map((x) => lc(x.a) + " (" + x.d + ")")) +
                              ".",
                            "cz",
                            "Go to the closing list",
                          ]
                        : nopen.length
                          ? ["Wait for " + and(nopen) + " to acknowledge.", "nt", "Go to the notices"]
                          : ["A. Okafor closes the case.", "cz", "Go to the closing list"];
    const ln = num(s.ls),
      cur = X.done("RUN-2330") ? F1 : F0,
      rn = num(s.rg),
      mt = num(s.mt),
      mm = R.material(F1.remaining - F0.remaining),
      pct = (x) => (x * 100).toFixed(2) + "%";
    // answers that contradict the recorded figures: named in the headline, listed as warnings beside the trace, in the closing card and in the kept records
    const flg = X.held.filter((i) => s.cl[i] && s.cl[i].v !== pv(i)),
      mkd = flg.filter(marked),
      nocg = !!s.fr && s.fr.v === "no_change_needed",
      nomat = s.cd.mat === "not_material" && mm.over;
    // the request to check a mark is shown only while the case is open; kept records and a closed case state the contradiction alone
    const limC = flg.map((i) =>
        !marked(i)
          ? i + " is answered yes by M. Haddad: “" + s.cl[i].why + "” Yet its cost section was withheld."
          : v1(i) +
            " is marked not affected by M. Haddad: “" +
            s.cl[i].why +
            "” " +
            (fix.includes(i) ? "So its correction is no longer required, although it rests on the wrong file." : "Yet " + lc(PROP[i])),
      ),
      limA = limC.map((t, j) => (live ? t + " Check this " + (marked(flg[j]) ? "mark" : "answer") + " before closing." : t));
    const limN =
      s.cd.no === "no" && X.rows.some((r) => !["acknowledged", "unreachable"].includes(r.state))
        ? ["The decision is not to tell recipients. Notices without an answer no longer block closing, but their copies stay unresolved."]
        : [];
    const limO = [
        ...(nocg
          ? [
              "A. Okafor recorded no change needed for FND-003: “" +
                s.fr.why +
                "” Yet it states budget left of " +
                U(F0.remaining) +
                ". The correct figure is " +
                U(F1.remaining) +
                ".",
            ]
          : []),
        ...(nomat
          ? [
              "A. Okafor recorded the error as not material: “" +
                s.cd.mr.why +
                "” Yet the change is " +
                pct(mm.share) +
                " of the budget, and the proposed rule starts at 5%.",
            ]
          : []),
      ],
      limW = [...limA, ...limO],
      limK = [...limC, ...limO];
    const hF = [
      mkd.length ? "But M. Haddad marked " + and(mkd) + " not affected, which contradicts the case records." : "",
      flg.length > mkd.length ? "M. Haddad answered that CPY-0024 used it, although its costs were withheld." : "",
      nocg ? "A. Okafor recorded no change needed for FND-003, although it states the wrong figure." : "",
      nomat ? "A. Okafor recorded the error as not material, although the change is " + pct(mm.share) + " of the budget." : "",
    ]
      .filter(Boolean)
      .map((t) => " " + t)
      .join("");
    // each decision keeps its own reason, person and time
    const decBy = (d) => ", decided by A. Okafor on " + d.at + (d.why ? ": “" + d.why + "”." : ". No reason was written down."),
      matT =
        s.cd.mat === "undetermined"
          ? "Not decided yet. Recorded by A. Okafor on " + s.cd.mr.at + ": “" + s.cd.mr.why + "”."
          : MA[s.cd.mat] + decBy(s.cd.mr),
      frT = s.fr ? FA[s.fr.v] + ". A. Okafor: “" + s.fr.why + "”, " + s.fr.at : "";
    const rk = s.rv.replace("+", ""),
      nw = s.rv.endsWith("+"),
      KF = { "RPT-0045": "Budget left " + U(F1.remaining), "RPT-0046": "Payroll " + U(F1.payroll) + " and spent " + U(F1.spent) };
    const rdr = nw
      ? marked(rk)
        ? [
            "No corrected version",
            "M. Haddad marked " + rk + " v1 not affected, so no corrected version will be made. " + rk + " v1 stays on hold.",
          ]
        : X.done(rk)
          ? ["Corrected, current", "Opens " + R.NEXT[rk] + ". " + KF[rk] + " (USD). It names the change, the reason and who approved it."]
          : [
              "Does not exist for readers yet",
              s.cr[rk] && s.cr[rk].st === "back"
                ? "M. Haddad returned it. R. Lindqvist must answer first."
                : early(rk)
                  ? "It rests on RUN-2331, so it waits for approval of the run first, then for its own approval by M. Haddad."
                  : "It waits for approval by M. Haddad.",
            ]
      : rk === "RPT-0039"
        ? [
            "Current, with a label",
            "“A newer version of the assumptions exists. This was right for what was known.” It opens with its figures. The label is proposed.",
          ]
        : rk === "CPY-0021"
          ? [
              "On hold",
              "No figures are shown. " +
                (X.done("RPT-0045") ? "Proposed: it opens the same replacement notice as RPT-0045 v1. " : "") +
                "It was already opened " +
                pl(R.COPIES[0].opened, "time") +
                " before the hold, and GeFi cannot reach that file.",
            ]
          : X.acc(rk) === "superseded"
            ? [
                "Replaced, not current",
                "“" +
                  rk +
                  " v1 was replaced by " +
                  R.NEXT[rk] +
                  " on 15 Dec 2026. Reason: " +
                  R.draft(rk).reason +
                  "” The old version stays on record but is not shown as current.",
              ]
            : X.acc(rk) === "held"
              ? [
                  "On hold",
                  "“On hold since " + HOLDT + ". A figure in its source was wrong.” No figure is shown. The history stays readable.",
                ]
              : ["Current", "It opens as issued. COR-0009 does not touch it."];
    const bmx = F1.spent,
      bw = (x) => ((x * 100) / bmx).toFixed(2) + "%";
    const noText = (s.cd.no === "yes" ? "Yes" : "No") + decBy(s.cd.nr);
    const fails = X.rows.filter((r) => ["delivery_failed", "unreachable"].includes(r.state)).map((r) => r.recipientRef);
    const kept = [
      ...s.irs.map((r) => ({
        t: "Impact report, version " + r.v,
        s: r.by + ", " + WH,
        r: r.v === s.irs.length && X.irOk ? "Current" : "Out of date",
        f: r.f,
      })),
      ...s.ks.map((r, i) => ({
        t: "Closing " + (i + 1),
        s: "A. Okafor, " + WH,
        r: r.ro ? "Reopened" : "Closed",
        f: r.f.concat(r.ro ? kv([["Reopened", "A. Okafor: “" + r.ro + "”"]]) : []),
      })),
    ];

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
        see,
        park: !see,
        live,
        shut: !live,
        whoN: nm + ", " + RO[s.who],
        mB: mg("B"),
        mC: mg("C"),
        mD: mg("D"),
        mE: mg("E"),
        mF: mg("F"),
        mG: mg("G"),
        mH: mg("H"),
        mI: mg("I"),
        hdQ: !den && s.tab !== "loading",
        crT: den ? "" : " / COR-0009",
        h1T: den ? "Correction case, not open to you" : "Correction case COR-0009: payroll read in the wrong unit",
        h1P: den
          ? "In this demo it is 15 Dec 2026, 11:00 UTC. All data is fictional, and nothing here is stored or sent."
          : "Who relied on the wrong figure, what is corrected, and what still stops the case from closing. In this demo it is 15 Dec 2026, 11:00 UTC. All data is fictional, and nothing here is stored or sent.",
        k1: tr.refused ? "Not known" : String(tr.ids.length),
        k1s: tr.refused
          ? "The links are incomplete. " + pl(onh, "known record") + (onh === 1 ? " stays" : " stay") + " on hold"
          : rc.missing.length
            ? rc.missing.length + " more are on the expected list"
            : pl(tr.ids.filter((i) => i.startsWith("RPT")).length, "report") + " and 1 funding package among them",
        k2: usd(F0.remaining / 100) + " → " + usd(F1.remaining / 100),
        k2s:
          "As issued, then corrected. RUN-2331 " +
          (X.done("RUN-2330") ? "is approved" : back.includes("RUN-2330") ? "was returned and is not approved" : "waits for approval"),
        k3: un.length + " of " + R.COPIES.length,
        k3s: un.length ? and(un) + ", opened " + pl(opn(X.unres), "time") + " outside GeFi" : "All four recipients acknowledged",
        k4: R.span(X.as.minutes),
        k4s: "Found 14 Dec, 09:05. On hold 12:15 UTC" + (G("late") ? ". RPT-0048 is not on hold yet" : ""),
        hT: W[rset.length] + " reports and one funding package used the wrong payroll figure." + hF,
        hP:
          "Payroll file DS-044 gives USD thousands but was read as USD. The budget is overspent by " +
          U(-F1.remaining) +
          ". It does not have " +
          U(F0.remaining) +
          " left.",
        hW:
          (G("late")
            ? "Inside GeFi, not fully contained: " +
              (repl.length
                ? "of the " + X.held.length + " records put on hold, " + moved + " RPT-0048 is not on hold. "
                : X.held.length + " records are on hold, but RPT-0048 is not. ")
            : "Inside GeFi, contained: all " +
              (X.held.length - (s.h48 ? 1 : 0)) +
              " records " +
              (repl.length
                ? "were put on hold on " + HOLDT + (s.h48 ? ", and RPT-0048 on 15 Dec, 11:00. " : ". ") + moved + " "
                : "on hold since " + HOLDT + (s.h48 ? ", and RPT-0048 since 15 Dec, 11:00. " : ". "))) +
          (G("links") ? "The latest trace is not complete, so there may be more. " : "") +
          "Outside GeFi, not contained: " +
          (un.length
            ? un.length + " of " + R.COPIES.length + " copies unresolved, and a funder has FND-003."
            : "the recipients keep their copies, and a funder has FND-003."),
        dec: [
          ["RPT-0045", "Risk review", "Budget left " + U(F0.remaining), U(F1.remaining)],
          ["RPT-0046", "Monthly cost report", "Spent " + U(F0.spent), U(F1.spent)],
          ["FND-003", "Funding package", "Budget left " + U(F0.remaining), U(F1.remaining)],
        ]
          .concat(lateIn ? [["RPT-0048", "Built after the hold", "Budget left " + U(F0.remaining), U(F1.remaining)]] : [])
          .map(([i, n, a, b]) => ({ a: i + ", " + n, b: a, c: b, d: st(i).st })),
        vT: !live
          ? "It is closed."
          : X.n
            ? "No. " + pl(X.n, "item") + " " + (X.n === 1 ? "is" : "are") + " open."
            : "Yes. Nothing is open.",
        nx: (live ? "Next step: " : "") + nxt[0],
        nxB: !!nxt[2],
        nxL: nxt[2],
        nxGo: () => {
          if (nxt[2] === "Go to the records") set({ oc: true });
          if (nxt[1] === "mGx") {
            set({ open: "tm", cdo: true });
            foc("dm1556");
          } else foc(nxt[1] + "1556");
        },
        trOk: !tr.refused,
        n1: nd("DS-044"),
        n2: nd("RUN-2330"),
        n3: nd("REV-0140", "Review by T. Weber, approved 3 Dec"),
        lanes: ["RPT-0045", "RPT-0046"].concat(lateIn ? ["RPT-0048"] : []).map(lane),
        trT: tr.refused
          ? why0(tr)
          : rc.missing.length
            ? "The trace found " +
              tr.ids.length +
              " records. " +
              rc.missing.length +
              " on the list written down before tracing are missing: " +
              and(rc.missing) +
              "."
            : rc.extra.length
              ? tr.ids.length +
                " records depend on DS-044, " +
                rc.extra.length +
                " more than on the list written down before tracing: RPT-0048, built after the hold."
              : tr.ids.length + " records depend on DS-044. This matches the list written down before tracing exactly: 0 missing, 0 extra.",
        trP: G("links")
          ? (repl.length
              ? "Of the " + X.held.length + " records put on hold, " + moved
              : "The " + X.held.length + " records already on hold stay on hold.") +
            " R. Lindqvist repairs the links, then the trace runs again."
          : (G("late")
              ? "RPT-0048 is not on hold. A. Okafor must add it." +
                (repl.length ? " Of the other " + X.held.length + ", " + moved : " The other " + X.held.length + " stay on hold.")
              : "All " + X.held.length + " were put on hold by A. Okafor." + (repl.length ? " " + moved : "")) +
            " The history stays readable.",
        fixB: live && G("links") > 0,
        fixGo: () => {
          if (may(["RL"], "B", "repair the links between records"))
            did(
              "B",
              "Repaired the links between records. The trace finds " + R.affected(R.NODES, "DS-044").ids.length + " records again.",
              { ix: "ok" },
            );
        },
        lateB: live && G("late") > 0,
        lateGo: () => {
          if (may(["AO"], "B", "put a record on hold"))
            did("B", "Put RPT-0048 on hold. It now needs an answer and a correction too.", { h48: true });
        },
        wsO: s.ws,
        wsT: s.ws ? "shown" : "hidden",
        wsP: tf(s.ws),
        wsF: () => set({ ws: !s.ws }),
        safe: li([
          "PRJ-019, the control project: RUN-2327 and RPT-0047 use the same method but another file, DS-030.",
          "RPT-0042: rests on RUN-2301 and RUN-2302, reviewed under REV-0118.",
          "RPT-0039: rests on ASM-0007 v3, a valid older version.",
        ]),
        wo: s.wo,
        setWo: (e) => set({ wo: e.target.value }),
        woT: wx,
        clT: answered.length + " of " + X.held.length + " answered, " + (s.oc ? "shown" : "hidden"),
        clP: tf(s.oc),
        clO: s.oc,
        clF: () => set({ oc: !s.oc }),
        cy: s.cy,
        setCy: ty("cy", "cy"),
        eCy: s.er.cy || "",
        clB: live && answered.length < X.held.length,
        clN: pl(X.held.length - answered.length, "open record"),
        clAll: () => {
          if (!may(["MH"], "C", "answer for the records")) return;
          const o = { ...s.cl };
          X.held.forEach((i) => {
            if (!o[i]) o[i] = { v: pv(i), why: PROP[i] };
          });
          const ys = X.held.filter((i) => o[i].v === "yes").length;
          did("C", "Recorded the proposed answers. In all: " + ys + " yes, " + (X.held.length - ys) + " no.", { cl: o, cy: "" });
        },
        cls: [
          "RUN-2330",
          "REV-0140",
          "RPT-0045",
          "RPT-0046",
          "RPT-0048",
          "FND-003",
          "SCH-011",
          "CPY-0021",
          "CPY-0022",
          "CPY-0023",
          "CPY-0024",
        ]
          .filter((i) => X.held.includes(i))
          .map((i) => {
            const a = s.cl[i],
              go_ = (v) => () => {
                if (!may(["MH"], "C", "answer for the records")) return;
                const w = s.cy.trim();
                if (v === "no" && i === "RUN-2330") {
                  no("C", "RUN-2330 read file DS-044 in the wrong unit, so the only possible answer is yes.");
                  return;
                }
                if (v === "no" && X.done(i)) {
                  no("C", i + " has an approved correction, so it did use the wrong figure.");
                  return;
                }
                if (a && a.v === v && (!w || w === a.why)) {
                  same("C", i + " already has this answer. Nothing changed.");
                  return;
                }
                if (v !== pv(i) && !w) {
                  bad("cy", "cy", "Give a reason: this answer for " + i + " differs from the proposal.");
                  return;
                }
                did("C", "Answered " + v + " for " + i + ": “" + (w || PROP[i]) + "”.", {
                  cl: { ...s.cl, [i]: { v, why: w || PROP[i] } },
                  cy: "",
                });
              };
            return {
              id: i,
              p: (pv(i) === "yes" ? "Yes. " : "No. ") + PROP[i],
              a: a ? (a.v === "yes" ? "Yes" : "No") + ", M. Haddad. “" + a.why + "” 15 Dec, 11:00" : "Not answered",
              live,
              nb: live && i !== "RUN-2330",
              ob: live && i === "RUN-2330",
              yes: go_("yes"),
              no: go_("no"),
            };
          }),
        hasA: limA.length > 0,
        limA: li(limA),
        hasW: limW.length > 0,
        limW: li(limW),
        figs: ["payroll", "spent", "remaining"].map((f) => ({ a: R.FIG[f].split(",")[0], b: U(F0[f]), c: U(F1[f]), d: DU(F1[f] - F0[f]) })),
        lines: F0.rows.map(([mo_, c], i) => ({ a: mo_, b: R.FEED[i][1], c: U(c), d: U(F1.rows[i][1]), e: DU(F1.rows[i][1] - c) })),
        tlO: s.tl,
        tlT: yn(s.tl),
        tlP: tf(s.tl),
        tlF: () => set({ tl: !s.tl }),
        bars: [
          ["Spent, as issued", F0.spent, "var(--prit)"],
          ["Spent, corrected", F1.spent, AM],
        ].map(([t, v, c]) => ({ t, v: U(v), w: bw(v), c })),
        bl: bw(R.BUDGET),
        barAlt:
          "Bar chart. Spent as issued " +
          U(F0.spent) +
          ". Spent as corrected " +
          U(F1.spent) +
          ". Budget " +
          U(R.BUDGET) +
          ". Budget left changes from " +
          U(F0.remaining) +
          " to minus " +
          U(-F1.remaining) +
          " (USD).",
        d0: R.decision(F0.remaining) + ".",
        d1: R.decision(F1.remaining) + "." + (X.done("RUN-2330") ? " Approved by M. Haddad." : " Not approved yet."),
        ledT:
          "The general ledger shows " +
          U(R.LEDGER) +
          " of contractor payroll. The run differed by " +
          U(F0.payroll - R.LEDGER) +
          " before and by " +
          U(F1.payroll - R.LEDGER) +
          " after.",
        coT:
          okd.length +
          " of " +
          need.length +
          " approved." +
          (back.length ? " Returned: " + and(back) + "." : "") +
          (need.length - okd.length - back.length
            ? " " +
              (need.length - okd.length - back.length) +
              (need.length - okd.length - back.length === 1 ? " waits" : " wait") +
              " for M. Haddad."
            : ""),
        whyC: R.draft("RUN-2330").reason,
        cors: fix.map((i) => {
          const d = R.draft(i),
            c = s.cr[i],
            w = !c || c.st === "wait",
            mk = marked(i),
            b = c && c.st === "back",
            f = b ? "an" : "rt",
            eid = "e-" + f + i + "1556";
          return Object.assign(ex(i, s.co, "c" + i + "1556"), {
            t: v1(i) + " to " + R.NEXT[i],
            n: R.NEXT[i],
            s:
              d.changes.length === 3
                ? "Payroll, spent and budget left change"
                : d.changes.length === 2
                  ? "Payroll and spent change"
                  : "Budget left changes",
            r: mk
              ? "Not required, marked not affected"
              : X.done(i)
                ? "Approved"
                : b
                  ? "Returned"
                  : early(i)
                    ? "Waits for RUN-2331"
                    : "Waits for M. Haddad",
            col: X.done(i) ? GN : AM,
            tog: () => set({ co: s.co === i ? "" : i, rt: "", an: "", er: {} }),
            f: kv(
              d.changes
                .map((x) => [R.FIG[x.figureId], U(x.original) + " → " + U(x.revised) + " (change " + DU(x.revised - x.original) + ")"])
                .concat(
                  [
                    ["Decision before", d.originalDecision],
                    ["Decision after", d.revisedDecision],
                    ["Prepared by", "R. Lindqvist"],
                    [
                      "Approval",
                      X.done(i)
                        ? "M. Haddad, " + WH
                        : mk
                          ? "Not required while the record is marked not affected"
                          : b
                            ? "Returned. R. Lindqvist must answer before it can be approved"
                            : early(i)
                              ? "Waiting for approval of RUN-2331, then of this version"
                              : "Waiting. Someone other than the preparer must approve",
                    ],
                    ["Content label (demo)", d.originalDigest + " → " + d.revisedDigest],
                  ],
                  talk(i),
                ),
            ),
            erl: live && w && !mk && early(i),
            can: live && w && !mk,
            ask: live && !!b && !mk,
            fid: f + i + "1556",
            eid,
            bad: tf(!!s.er[f]),
            isBad: !!s.er[f],
            err: s.er[f] || "",
            ok: () => {
              if (!live) {
                may([], "D", "");
                return;
              }
              const q = R.correct({ ...d, approvedBy: HY[s.who] }, X.holds);
              if (q.refused) {
                no(
                  "D",
                  q.refused === "approval_not_independent"
                    ? "R. Lindqvist prepared this correction, so cannot approve it. M. Haddad can."
                    : "This correction cannot be approved now.",
                );
                return;
              }
              if (!may(["MH"], "D", "approve corrections")) return;
              if (early(i)) {
                no(
                  "D",
                  R.NEXT[i] +
                    " rests on RUN-2331, which is not approved. " +
                    (back.includes("RUN-2330") ? "R. Lindqvist must first answer why it was returned." : "Approve RUN-2331 first."),
                );
                return;
              }
              const cr = { ...s.cr, [i]: { ...(c || {}), st: "ok", c: q.ok } },
                left = need.filter((x) => x !== i && !(cr[x] && cr[x].st === "ok"));
              did("D", "Correction approved: " + R.NEXT[i] + ".", { cr, co: left[0] || "", rt: "", an: "" });
            },
            ret: () => {
              if (!may(["MH"], "D", "return a correction")) return;
              const t = s.rt.trim();
              if (!t) {
                bad("rt", "rt" + i, "Say what must change. The reason is kept with the correction.");
                return;
              }
              did("D", "Returned " + R.NEXT[i] + ": “" + t + "”.", {
                cr: { ...s.cr, [i]: { st: "back", hx: [...((c || {}).hx || []), { why: t }] } },
                rt: "",
              });
            },
            req: () => {
              if (!may(["RL"], "D", "answer a returned correction")) return;
              const t = s.an.trim();
              if (!t) {
                bad("an", "an" + i, "Answer the reason first. M. Haddad reads it with the correction.");
                return;
              }
              did("D", "Requested re-review of " + R.NEXT[i] + ": “" + t + "”.", {
                cr: { ...s.cr, [i]: { st: "wait", hx: c.hx.map((x, j, l) => (j === l.length - 1 ? { ...x, ans: t } : x)) } },
                an: "",
              });
            },
          });
        }),
        rt: s.rt,
        setRt: ty("rt", "rt"),
        an: s.an,
        setAn: ty("an", "an"),
        cmp: [
          ["Built on", "RUN-2330 and file DS-044", "RUN-2270 and ASM-0007 v3"],
          ["Right then?", "No. The file gave thousands", "Yes. v3 was in use"],
          ["Changed later", "The file was read again", "v4 revised the growth"],
          ["In GeFi", st("RPT-0045").st, "Readable, with a label"],
          ["Notices", s.cd.no === "yes" ? "Yes" : "No, by decision", "No"],
        ].map(([a, b, c]) => ({ a, b, c })),
        rv: s.rv,
        setRv: (e) => set({ rv: e.target.value }),
        rvS: rdr[0],
        rvT: rdr[1],
        ntT:
          acks +
          " of " +
          R.COPIES.length +
          " recipients acknowledged. " +
          (un.length ? and(un) + (un.length === 1 ? " is" : " are") + " unresolved." : "No copy is unresolved."),
        cps: R.COPIES.map((c) => ({
          a: c.id,
          b: c.of + ", " + c.to,
          o: pl(c.opened, "time"),
          c: X.evs
            .filter((e) => e.recipientRef === c.to)
            .map(
              (e, j, l) =>
                (j && l[j - 1].at.slice(0, 10) === e.at.slice(0, 10) ? e.at.slice(11, 16) : tm(e.at)) +
                " " +
                EV[e.event] +
                (e.why ? " (“" + e.why + "”)" : ""),
            )
            .join("; "),
          d: nst(c.to) + (c.used ? "" : ". Costs were withheld"),
        })),
        hasF: live && fails.length > 0,
        uxO: live && fails.includes(s.uxr) && row(s.uxr).state === "delivery_failed",
        uxR: s.uxr,
        ux: s.ux,
        setUx: ty("ux", "ux"),
        eUx: s.er.ux || "",
        fails: fails.map((r) => ({
          id: r,
          un: row(r).state === "delivery_failed",
          again: () => {
            if (!may(["RL", "AO"], "E", "place a notice")) return;
            if (s.cd.no === "no") {
              no("E", "The decision is not to tell recipients. A. Okafor must change it first.");
              return;
            }
            did(
              "E",
              "Placed the notice for " + r + " in the test inbox again. This is not an answer: " + r + " must still acknowledge it.",
              { ev: [...s.ev, { noticeId: "N-" + r.slice(-1), recipientRef: r, at: R.NOW, event: "queued" }], ux: "", uxr: "" },
            );
          },
          unP: tf(s.uxr === r),
          unO: () => set({ uxr: s.uxr === r ? "" : r, ux: "", er: {} }),
        })),
        unre: () => {
          const r = s.uxr;
          if (!may(["AO"], "E", "record that a recipient cannot be reached")) return;
          const t = s.ux.trim();
          if (!t) {
            bad("ux", "ux", "Give a reason. It stays with " + cpy(r) + ".");
            return;
          }
          did("E", "Recorded that " + r + " cannot be reached: “" + t + "”. " + cpy(r) + " stays on the unresolved list.", {
            ev: [...s.ev, { noticeId: "N-" + r.slice(-1), recipientRef: r, at: R.NOW, event: "unreachable", why: t }],
            ux: "",
            uxr: "",
          });
        },
        hasB: limN.length > 0,
        limB: li(limN),
        fuT: s.fr ? "Answer: " + frT : "No answer yet. A. Okafor must choose one.",
        faO: live && s.fao,
        faS: s.fao ? "shown" : "hidden",
        faP: tf(s.fao),
        faF: () => set({ fao: !s.fao, fa: "", fy: "", er: {} }),
        fas: Object.keys(FA).map((v) => ch(s.fa === v, FA[v], () => set({ fa: v, er: s.er.fa ? {} : s.er }))),
        faW: s.fa === "no_change_needed",
        eFa: s.er.fa || "",
        fy: s.fy,
        setFy: ty("fy", "fy"),
        eFy: s.er.fy || "",
        faGo: () => {
          if (!may(["AO"], "F", "answer for FND-003")) return;
          const t = s.fy.trim();
          if (!s.fa) {
            bad("fa", "fg", "Choose amend, withdraw or no change needed.");
            return;
          }
          if (s.fr && s.fr.v === s.fa && (!t || t === s.fr.why)) {
            same("F", "This answer is already recorded. Nothing changed.");
            return;
          }
          if (!t) {
            bad("fy", "fy", "Give a reason. It is kept with the answer.");
            return;
          }
          did("F", "Recorded for FND-003: " + FL[s.fa] + ", because “" + t + "”. The funder was not told.", {
            fr: { v: s.fa, why: t, at: WH },
            fa: "",
            fy: "",
            fao: false,
          });
        },
        scT: ready
          ? "RUN-2331 and RPT-0046 v2 are approved, so the block can be lifted. That is for A. Okafor to do (proposed) and is unavailable here, so SCH-011 stays on hold."
          : marked("RPT-0046")
            ? "Blocked. M. Haddad marked RPT-0046 not affected, so no corrected version will come. SCH-011 stays blocked unless that answer changes."
            : "Blocked. It waits for an approved correction of " + and(["RUN-2330", "RPT-0046"].filter((i) => !X.done(i))) + ".",
        scP: "Never run. Due Thu 31 Dec 2026, 09:00 London time, then Fri 29 Jan 2027. Proposed rule: today a hold does not reach the scheduler.",
        opT:
          "Before the hold, recipients opened the four copies " +
          pl(opn(R.COPIES), "time") +
          ". " +
          (un.length ? opn(X.unres) + " of those openings belong to unresolved copies. " : "") +
          "The hold cannot reach any of them.",
        time: [
          ["1 Dec, 08:00", "File read in the wrong unit", RD],
          ["2 Dec", "RUN-2330 made", AM],
          ["3 Dec", "T. Weber, independent validator, approved REV-0140", AM],
          ["4 Dec", "Both reports issued", AM],
          ["7 Dec", "A. Okafor gave FND-003 to a funder", AM],
          ["14 Dec, 09:05", "R. Lindqvist found the error against the ledger", "var(--prit)"],
          ["14 Dec, 12:15", "A. Okafor put 10 records on hold", "var(--prit)"],
          ["14 Dec, 16:00", "File read again in thousands, RUN-2331 made", "var(--prit)"],
        ].map(([d, t, c]) => ({ d, t, c })),
        duT:
          "The error went unnoticed for " +
          R.span((Date.parse(R.CASE.discoveredAt) - Date.parse(R.CASE.occurredAt)) / 60000) +
          ". From finding it to the hold took " +
          X.as.minutes +
          " minutes.",
        maT:
          matT +
          " The change of " +
          U(Math.abs(F1.remaining - F0.remaining)) +
          " is " +
          pct(mm.share) +
          " of the budget. The proposed rule calls " +
          U(mm.limit) +
          " or more material (5%).",
        noT: noText,
        tmS: R.span(X.as.minutes) + " to containment. " + MA[s.cd.mat] + ". Tell recipients: " + s.cd.no,
        cdO: live && s.cdo,
        cdT: s.cdo ? "shown" : "hidden",
        cdP: tf(s.cdo),
        cdF: () => set({ cdo: !s.cdo, dm: s.cd.mat, dn: s.cd.no, dy: "", dz: "", er: {} }),
        dm: s.dm,
        setDm: ty("dm", "dz"),
        dn: s.dn,
        setDn: ty("dn", "dy"),
        dy: s.dy,
        setDy: ty("dy", "dy"),
        eDy: s.er.dy || "",
        dz: s.dz,
        setDz: ty("dz", "dz"),
        eDz: s.er.dz || "",
        mt: s.mt,
        setMt: ty("mt"),
        eMt: mt === null ? EA : "",
        mtT:
          mt === null
            ? "Not tested: the amount needs correcting."
            : "Test only: a change of " +
              U(mt) +
              " is " +
              (R.material(mt).over ? "material" : "not material") +
              " under the proposed rule.",
        cdGo: () => {
          if (!may(["AO"], "G", "record these decisions")) return;
          const z = s.dz.trim(),
            y = s.dy.trim(),
            cm = s.dm !== s.cd.mat || (!!z && z !== s.cd.mr.why),
            cn = s.dn !== s.cd.no || (!!y && y !== s.cd.nr.why);
          if (!cm && !cn) {
            same("G", "These decisions are already recorded. Nothing changed.");
            return;
          }
          if (cm && !z) {
            bad("dz", "dz", "Give a reason for the change on Material?");
            return;
          }
          if (cn && !y) {
            bad("dy", "dy", "Give a reason for the change on Tell recipients?");
            return;
          }
          did(
            "G",
            "Recorded: " +
              [
                cm && MA[s.dm].toLowerCase() + ", because “" + z + "”",
                cn && (s.dn === "yes" ? "tell recipients" : "do not tell recipients") + ", because “" + y + "”",
              ]
                .filter(Boolean)
                .join("; ") +
              ".",
            {
              cd: { mat: s.dm, no: s.dn, mr: cm ? { why: z, at: WH } : s.cd.mr, nr: cn ? { why: y, at: WH } : s.cd.nr },
              dy: "",
              dz: "",
              cdo: false,
            },
          );
        },
        steps: steps.filter((x) => x.n),
        hasS: X.n > 0,
        doneT: ((d) => (d.length ? "Settled: " + and(d) + "." : ""))(steps.filter((x) => !x.n).map((x) => lc(x.a) + " (" + lc(x.b) + ")")),
        stT: "Closing lifts no hold. " + (live ? "These stay on hold after it: " : "Still on hold: ") + and(still) + ".",
        lkO: live && s.lko,
        lkT: s.lko ? "shown" : "hidden",
        lkP: tf(s.lko),
        lkF: () => set({ lko: !s.lko }),
        ls: s.ls,
        setLs: ty("ls", "ls"),
        eLs: ln === null ? EA : s.er.ls || "",
        lsT:
          (ln === null
            ? "Not compared: the amount needs correcting."
            : X.run +
              " shows " +
              U(cur.payroll) +
              ". Difference " +
              U(cur.payroll - ln) +
              ": " +
              (cur.payroll === ln && ln === R.LEDGER ? "reconciled." : "not reconciled.") +
              (ln === R.LEDGER ? "" : " This is a test: the ledger figure in this case is " + U(R.LEDGER) + ".")) +
          (X.run === "RUN-2330" ? " The check can be recorded once RUN-2331 is approved." : "") +
          (s.lg ? " Recorded: " + U(s.lg.val) + " against " + s.lg.run + ", difference " + U(s.lg.diff) + "." : " Not recorded yet."),
        lsGo: () => {
          if (!may(["RL"], "H", "record the ledger check")) return;
          if (X.run === "RUN-2330") {
            no(
              "H",
              "RUN-2331 is not approved, so there is no corrected run to reconcile. " +
                (back.includes("RUN-2330")
                  ? "R. Lindqvist must first answer why it was returned, then M. Haddad approves it."
                  : "M. Haddad approves it."),
            );
            return;
          }
          if (ln === null) {
            foc("ls1556");
            return;
          }
          if (ln !== R.LEDGER) {
            bad(
              "ls",
              "ls",
              "Not recorded. " +
                U(ln) +
                " is a test amount. Only the ledger figure of this case, " +
                U(R.LEDGER) +
                ", can be recorded." +
                (X.ledOk ? " The recorded check stays." : ""),
            );
            return;
          }
          const d = cur.payroll - ln;
          if (s.lg && s.lg.run === X.run && s.lg.val === ln) {
            same("H", "This ledger check is already recorded. Nothing changed.");
            return;
          }
          did(
            "H",
            "Recorded the ledger check of " + X.run + ": difference " + U(d) + ", " + (d === 0 ? "reconciled." : "not reconciled."),
            { lg: { run: X.run, val: ln, diff: d } },
          );
        },
        rg: s.rg,
        setRg: ty("rg"),
        eRg: rn === null ? EA : "",
        rgT:
          "The check stops a file whose total differs from the ledger by more than 1%. " +
          (rn === null
            ? "Not tested: the amount needs correcting."
            : "Test: " +
              U(rn) +
              " " +
              (R.unitsCheck(rn).pass ? "passes." : "is stopped.") +
              (rn === F0.payroll ? " It would have stopped this error on 1 Dec." : "")) +
          (s.rg_ ? " REG-009 is kept with the case." : ""),
        rgB: !s.rg_,
        rgGo: () => {
          if (may(["RL"], "H", "keep the check"))
            did("H", "Kept REG-009. It stops " + U(F0.payroll) + " and passes " + U(F1.payroll) + " (proposed rule).", { rg_: true });
        },
        irL: s.ir ? (X.irOk ? "Save the impact report again" : "Save impact report version " + (s.ir.v + 1)) : "Save the impact report",
        irGo: () => {
          if (!may(["RL"], "H", "write the impact report")) return;
          if (X.irOk) {
            same("H", "Version " + s.ir.v + " is current. Nothing was saved again.");
            return;
          }
          const w = [
            G("unclassified") && pl(G("unclassified"), "record") + " without an answer",
            G("uncorrected") && pl(G("uncorrected"), "correction") + " not approved",
            G("application_response_missing") && "no answer for FND-003",
            (G("late") || G("links")) && "a trace that does not match",
          ].filter(Boolean);
          if (w.length) {
            no("H", "The impact report would be incomplete: " + and(w) + ".");
            return;
          }
          const v = s.irs.length + 1,
            ys = X.held.filter((i) => s.cl[i].v === "yes").length,
            r = {
              v,
              by: nm,
              sn: X.sn,
              f: kv([
                ["Records", X.held.length + ": " + ys + " used the wrong figure, " + (X.held.length - ys) + " did not"],
                ["Not affected", and(X.held.filter((i) => s.cl[i].v === "no").map((i) => i + " (“" + s.cl[i].why + "”)")) || "None"],
                ["Budget left", U(F0.remaining) + " → " + U(F1.remaining)],
                ["Corrected", and(X.corr.map((c) => R.NEXT[c.nodeId])) || "None"],
                ["FND-003", frT],
                ["Material?", matT],
                ["Tell recipients?", noText],
                ["Warnings", limK.join(" ") || "None"],
                ["Notices", "Followed in the case, not in this report"],
              ]),
            };
          did("H", "Saved the impact report, version " + v + ".", { ir: r, irs: [...s.irs, r] });
        },
        owB: !s.ow,
        owGo: () => {
          if (!may(["AO"], "H", "confirm the revised decision")) return;
          if (!X.done("RUN-2330")) {
            no(
              "H",
              "RUN-2331 is not approved, so there is no revised decision yet. " +
                (back.includes("RUN-2330")
                  ? "R. Lindqvist must first answer why it was returned, then M. Haddad approves it."
                  : "M. Haddad approves it."),
            );
            return;
          }
          did("H", "Confirmed the revised decision: " + R.decision(F1.remaining).toLowerCase() + ".", { ow: true });
        },
        czGo: () => {
          if (!may(["AO"], "H", "close the case")) return;
          if (X.n) {
            no(
              "H",
              pl(X.n, "item") +
                (X.n === 1 ? " is" : " are") +
                " open: " +
                steps
                  .filter((x) => x.n)
                  .map((x) => lc(x.a) + " (" + x.n + ")")
                  .join(", ") +
                ".",
            );
            return;
          }
          const r = {
            ro: "",
            f: kv([
              [
                "Corrections",
                and(X.corr.map((c) => R.NEXT[c.nodeId])) + (X.corr.length ? ", prepared by R. Lindqvist, approved by M. Haddad" : "None"),
              ],
              ...fix
                .filter((i) => talk(i).length)
                .map((i) => [
                  R.NEXT[i] + ", returned",
                  talk(i)
                    .map((x) => x[0] + ": " + x[1])
                    .join(" "),
                ]),
              ["Still on hold", and(still)],
              ["Answers by M. Haddad, " + WH, X.held.map((i) => i + " " + s.cl[i].v + " (“" + s.cl[i].why + "”)").join("; ")],
              ["Notices", X.rows.map((x) => x.recipientRef + " " + lc(nst(x.recipientRef))).join("; ")],
              ["Unresolved copies", and(un) || "None"],
              ["FND-003", frT],
              ["Ledger", "Difference " + U(s.lg.diff) + " against " + s.lg.run],
              ["Material?", matT],
              ["Tell recipients?", noText],
              ["Impact report", "Version " + s.ir.v],
              ["Repeat check", "REG-009"],
              ["Warnings", [...limK, ...limN].join(" ") || "None"],
              ["History at closing", s.hs.length ? s.hs.join(" | ") : "No action on this page"],
            ]),
          };
          did("H", "Closed COR-0009. Every original, answer, notice and refusal is kept.", { ks: [...s.ks, r], cdo: false });
        },
        ro: s.ro,
        setRo: ty("ro", "ro"),
        eRo: s.er.ro || "",
        roGo: () => {
          if (s.who !== "AO") {
            no("H", "Only A. Okafor can reopen the case.");
            return;
          }
          const t = s.ro.trim();
          if (!t) {
            bad("ro", "ro", "Give a reason for reopening.");
            return;
          }
          did("H", "Reopened COR-0009: “" + t + "”. The closing record stays.", {
            ks: s.ks.map((r, i) => (i === s.ks.length - 1 ? { ...r, ro: t } : r)),
            ro: "",
          });
        },
        hasK: kept.length > 0,
        kep: kept.map((r, i) => Object.assign(ex(i, s.kp, "k" + i + "1556"), r, { col: GN, tog: () => set({ kp: s.kp === i ? -1 : i }) })),
        hiT: s.hi ? "shown" : "hidden",
        hiP: tf(s.hi),
        hiO: s.hi,
        hiF: () => set({ hi: !s.hi }),
        hist: li([
          "1 to 7 Dec 2026: the error, the review, the issue and the funding package. See Timing and who decided.",
          "14 Dec 2026, 09:05 UTC, R. Lindqvist: found the error against the ledger.",
          "14 Dec 2026, 12:15 UTC, A. Okafor: put 10 records on hold. Decided: material, and tell recipients: “Two reports show too much budget left”.",
          "14 Dec 2026, 16:00 UTC, R. Lindqvist: prepared the corrections and requested the re-review.",
          ...s.hs,
        ]),
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who)
            set({
              who: e.target.value,
              msg: null,
              er: {},
              cy: "",
              rt: "",
              an: "",
              fa: "",
              fy: "",
              ux: "",
              uxr: "",
              dy: "",
              dz: "",
              ro: "",
              dm: s.cd.mat,
              dn: s.cd.no,
            });
        },
        ix: s.ix,
        setIx: (e) => {
          const v = e.target.value;
          if (v === s.ix) return;
          if (!live) {
            no("I", "COR-0009 is closed. A. Okafor must reopen it before the links change.");
            return;
          }
          const cl = { ...s.cl },
            cr = { ...s.cr },
            o = { ix: v, msg: null, er: {} };
          if (s.h48) {
            delete cl["RPT-0048"];
            delete cr["RPT-0048"];
            Object.assign(o, { h48: false, cl, cr, co: s.co === "RPT-0048" ? "" : s.co });
          }
          act("Demo condition: links between records changed." + (s.h48 ? " RPT-0048 is no longer in the demo." : ""), o);
        },
        pr: s.pr,
        setPr: (e) => set({ pr: e.target.value }),
        pe: s.pe,
        setPe: (e) => set({ pe: e.target.value }),
        peGo: () => {
          if (!live) {
            no("I", "COR-0009 is closed. A. Okafor must reopen it first.");
            return;
          }
          const x = { noticeId: "N-" + s.pr.slice(-1), recipientRef: s.pr, at: R.NOW, event: s.pe };
          if (R.notices([...X.evs, x]).refused) {
            same("I", s.pr + " is not a recipient in this case, so the answer was refused. Nothing changed.");
            return;
          }
          const r = row(s.pr);
          if (s.pe === "offline_copy_reported") {
            if (r.offlineCopy) {
              same("I", s.pr + " already reported an offline copy. Nothing changed.");
              return;
            }
          } else if (r.state === "acknowledged") {
            same("I", s.pr + " has already acknowledged. That stays. Nothing changed.");
            return;
          } else if (r.state !== "queued") {
            same("I", "The last notice did not reach " + s.pr + ". Place it again first. Nothing changed.");
            return;
          }
          did("I", s.pr + ": " + EV[s.pe] + ".", { ev: [...s.ev, x] }, "Test inbox");
        },
        back: {
          next: this.back({ who: "MH" }, "co1556"),
          empty: this.back({ wo: "RPT-0039", ws: true }, "wo1556"),
          denied: this.back({ who: "JP" }, "x1556"),
          stale: this.back({ who: "AO", ix: "late" }, "tr1556"),
          rec: this.back({}, "nt1556"),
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
