// #1557 Auditor activity export and sequence verification: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const AU = (() => {
  const HEX = (s, h) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 15;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 13;
    return (h >>> 0).toString(16).padStart(8, "0");
  };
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
  const fp = (domain, v) => {
    const s = domain + "|" + canon(v);
    return HEX(s, 2166136261) + HEX(s, 3735928559);
  };
  const short = (d) => d.slice(0, 4) + "…" + d.slice(-4);
  const ORG = "northwind-demo",
    ZERO = "0".repeat(16),
    MARK = 251,
    T0 = Date.UTC(2026, 11, 1);
  const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + "Z";
  const HELD = "CASE-090",
    HELD_AT = [43, 44, 128, 219],
    ZF = (n, w) => String(n).padStart(w, "0");
  const ROLES = { analyst: "Analyst", reviewer: "Reviewer", owner: "Owner", read_only: "Read-only member", auditor: "Auditor" };
  const KINDS = {
    "run.opened": "Opened a run",
    "review.opened": "Opened a review",
    "review.decided": "Decided a review",
    "report.opened": "Opened a report",
    "report.export_requested": "Asked to export a report",
    "schedule.opened": "Opened a schedule",
    "dataset.opened": "Opened a data source",
    "billing.opened": "Opened billing",
    "case.updated": "Updated a case",
    "copy.opened": "Opened a copy record",
    "correction.opened": "Opened a correction",
    "case.opened": "Opened a case",
    "audit.export_created": "Made an audit export",
    "audit.export_read": "Asked for an export page",
  };
  const RESULTS = {
    recorded: "Done",
    denied: "Denied",
    served: "Shown",
    revoked: "Denied, access withdrawn",
    expired: "Denied, access period over",
    not_found: "Denied, no access",
    policy_changed: "Denied, rules changed",
    hold_changed: "Denied, a record is now protected",
    request_invalid: "Denied, page not valid",
  };
  function base(n) {
    const b = Math.floor((n - 1) / 10) + 1,
      rev = "REV-02" + ZF(b, 2),
      d = n % 10;
    if (HELD_AT.includes(n)) return ["owner", "case.updated", "case", HELD, "recorded"];
    if (n % 25 === 0) return ["owner", "billing.opened", "billing", "BIL-0012", "recorded"];
    return [
      ["reviewer", "report.opened", "report", "RPT-0061", "recorded"],
      ["analyst", "run.opened", "run", "RUN-2291", "recorded"],
      ["reviewer", "review.opened", "review", rev, "recorded"],
      ["analyst", "report.opened", "report", "RPT-0061", "recorded"],
      ["read_only", "report.export_requested", "report", "RPT-0061", "denied"],
      ["owner", "schedule.opened", "schedule", "SCH-021", "recorded"],
      b % 5 === 0 ? ["analyst", "review.decided", "review", rev, "denied"] : ["reviewer", "review.decided", "review", rev, "recorded"],
      ["analyst", "run.opened", "run", when(n) < "2026-12-13" ? "RUN-2270" : "RUN-2292", "recorded"],
      ["read_only", "report.opened", "report", "RPT-0061", "recorded"],
      ["analyst", "dataset.opened", "dataset", "DS-031", "recorded"],
    ][d];
  }
  const when = (n) => iso(T0 + (n * 80 + ((n * 37) % 60)) * 60000);
  const hashOf = (e) => {
    const { hash, ...body } = e;
    return fp("event", body);
  };
  function append(list, [actorRole, kind, subjectType, subjectId, result], createdAt) {
    const last = list[list.length - 1],
      e = {
        organizationId: ORG,
        sequence: last ? last.sequence + 1 : 1,
        previousHash: last ? last.hash : ZERO,
        actorRole,
        kind,
        subjectType,
        subjectId,
        result,
        createdAt,
      };
    e.hash = hashOf(e);
    return list.concat(e);
  }
  function history(n = MARK) {
    let l = [];
    for (let i = 1; i <= n; i++) {
      const last = l[l.length - 1],
        [actorRole, kind, subjectType, subjectId, result] = base(i),
        e = {
          organizationId: ORG,
          sequence: i,
          previousHash: last ? last.hash : ZERO,
          actorRole,
          kind,
          subjectType,
          subjectId,
          result,
          createdAt: when(i),
        };
      e.hash = hashOf(e);
      l.push(e);
    }
    return l;
  }
  const LATER = [
    [["auditor", "audit.export_created", "audit_export", "EXP-0021", "recorded"], "2026-12-15T09:00:00Z"],
    [["reviewer", "report.opened", "report", "RPT-0042", "recorded"], "2026-12-15T09:05:00Z"],
    [["owner", "review.opened", "review", "REV-0131", "recorded"], "2026-12-15T09:20:00Z"],
    [["owner", "schedule.opened", "schedule", "SCH-007", "recorded"], "2026-12-15T09:35:00Z"],
    [["analyst", "correction.opened", "correction", "COR-0009", "recorded"], "2026-12-15T09:50:00Z"],
    [["owner", "case.opened", "case", "CASE-031", "recorded"], "2026-12-15T10:05:00Z"],
    [["owner", "copy.opened", "copy", "CPY-0006", "recorded"], "2026-12-15T10:20:00Z"],
  ];
  const later = (list) => LATER.reduce((l, [r, t]) => append(l, r, t), list);
  const GRANT = {
    grantId: "AGR-002",
    auditorId: "P. Renner",
    organizationId: ORG,
    policyRevision: "AUDP-r2",
    from: "2026-12-10T00:00:00Z",
    until: "2027-02-01T00:00:00Z",
    revokedAt: null,
    subjectTypes: ["run", "review", "report", "schedule", "dataset", "copy", "correction", "case"],
    pageLimit: 100,
  };
  const ALL = { from: null, until: null, actorRoles: null, kinds: null, subjectTypes: null, results: null };
  const RANGE = { ...ALL, from: "2026-12-01T00:00:00Z", until: "2026-12-15T00:00:00Z" };
  const P = Date.parse;
  const grantState = (g, who, org, now) =>
    !g || g.auditorId !== who || g.organizationId !== org
      ? "not_found"
      : g.revokedAt !== null && P(now) >= P(g.revokedAt)
        ? "revoked"
        : P(now) < P(g.from) || P(now) >= P(g.until)
          ? "expired"
          : "active";
  function checkSource(list, head) {
    const c = list.slice().sort((a, b) => a.sequence - b.sequence);
    let h = null;
    const bad = (sequence, reason) => ({ ok: false, intactThrough: h ? h.sequence : 0, sequence, reason });
    for (let i = 0; i < c.length; i++) {
      const e = c[i],
        n = i + 1;
      if (e.sequence !== n) return bad(n, "event_missing");
      if (e.hash !== hashOf(e)) return bad(n, "event_changed");
      if (e.previousHash !== (h ? h.hash : ZERO)) return bad(n, "previous_hash_mismatch");
      if (head && head.sequence === n && head.hash !== e.hash) return bad(n, "head_changed");
      h = { sequence: n, hash: e.hash };
    }
    if (head && head.sequence > (h ? h.sequence : 0)) return bad((h ? h.sequence : 0) + 1, "head_missing");
    return { ok: true, intactThrough: h ? h.sequence : 0, head: h, sequence: null, reason: null };
  }
  function leftOut(e, g, f, held) {
    const t = P(e.createdAt),
      k = (l, v) => l === null || l.includes(v);
    return !g.subjectTypes.includes(e.subjectType)
      ? "outside_grant"
      : held.includes(e.subjectId)
        ? "protected_record"
        : (f.from !== null && t < P(f.from)) ||
            (f.until !== null && t >= P(f.until)) ||
            !k(f.actorRoles, e.actorRole) ||
            !k(f.kinds, e.kind) ||
            !k(f.subjectTypes, e.subjectType) ||
            !k(f.results, e.result)
          ? "filtered"
          : null;
  }
  function freeze(list, o) {
    // o:{exportId,auditorId,org,now,filter,grant,held}
    const org = o.org || ORG,
      st = grantState(o.grant, o.auditorId, org, o.now);
    if (st !== "active") return { ok: false, code: "grant_" + st };
    const ev = list.filter((e) => e.organizationId === org).sort((a, b) => a.sequence - b.sequence);
    for (let i = 0; i < ev.length; i++)
      if (ev[i].sequence !== i + 1 || (i > 0 && ev[i].previousHash !== ev[i - 1].hash))
        return { ok: false, code: "source_gap", before: ev[i].sequence };
    const count = { outside_grant: 0, protected_record: 0, filtered: 0 },
      chosen = [];
    ev.forEach((e) => {
      const r = leftOut(e, o.grant, o.filter, o.held);
      if (r) count[r]++;
      else chosen.push(e);
    });
    const start = fp("audit-export-start", { exportId: o.exportId, organizationId: org });
    let previous = start;
    const rows = chosen.map((e, i) => {
      const body = {
        position: i + 1,
        kind: e.kind,
        subjectType: e.subjectType,
        subjectRef: fp("audit-subject", { exportId: o.exportId, type: e.subjectType, id: e.subjectId }),
        actorRole: e.actorRole,
        result: e.result,
        createdAt: e.createdAt,
        previous,
      };
      previous = fp("audit-export-row", body);
      return { ...body, digest: previous };
    });
    const full = ev.length > 0 && chosen.length === ev.length,
      manifest = {
        schema: "gefi-audit-export-v1",
        exportId: o.exportId,
        organizationId: org,
        policyRevision: o.grant.policyRevision,
        timeBasis: "event createdAt, UTC",
        frozenAt: o.now,
        filter: o.filter,
        coverage: full ? "full_history" : "authorized_subset",
        source: full ? { firstSequence: 1, lastSequence: ev.length, startHash: ev[0].previousHash, endHash: ev[ev.length - 1].hash } : null,
        exclusions: Object.keys(count)
          .filter((k) => count[k])
          .sort(),
        rows: rows.length,
        start,
        end: previous,
      };
    // owner: kept for the owner only, never part of the exported file.
    return {
      ok: true,
      manifest,
      rows,
      manifestDigest: fp("audit-export-manifest", manifest),
      owner: {
        mark: ev.length,
        held: o.held.slice(),
        types: o.grant.subjectTypes.slice(),
        auditorId: o.auditorId,
        count,
        seq: chosen.map((e) => e.sequence),
      },
    };
  }
  function readPage(x, q, g, held) {
    // q:{auditorId,org,now,after,limit}
    const org = q.org || ORG,
      st = grantState(g, q.auditorId, org, q.now),
      n = x.rows.length,
      int = Number.isInteger;
    const outcome =
      x.manifest.organizationId !== org || st === "not_found"
        ? "not_found"
        : st !== "active"
          ? st
          : g.policyRevision !== x.manifest.policyRevision
            ? "policy_changed"
            : // Two board rules that the reference does not have: an export belongs to one auditor, and new holds or narrower access end it.
              x.owner.auditorId !== q.auditorId
              ? "not_found"
              : (held && held.some((h) => !x.owner.held.includes(h))) || x.owner.types.some((t) => !g.subjectTypes.includes(t))
                ? "hold_changed"
                : !int(q.after) || q.after < 0 || q.after > n || !int(q.limit) || q.limit < 1 || q.limit > g.pageLimit
                  ? "request_invalid"
                  : "served";
    const access = { exportId: x.manifest.exportId, auditorId: q.auditorId, at: q.now, outcome };
    if (outcome !== "served") return { page: null, access };
    const end = Math.min(q.after + q.limit, n);
    return { page: { rows: x.rows.slice(q.after, end), next: end < n ? end : null }, access };
  }
  const pages = (n, size) =>
    Array.from({ length: Math.max(1, Math.ceil(n / size)) }, (_, i) => ({
      page: i + 1,
      after: i * size,
      from: n ? i * size + 1 : 0,
      to: Math.min(n, (i + 1) * size),
    }));
  function verify(manifest, rows, expected) {
    const problems = [];
    if (fp("audit-export-manifest", manifest) !== expected) problems.push({ code: "manifest_changed", at: null });
    let prev = manifest.start;
    for (let i = 0; i < rows.length; i++) {
      const { digest, ...body } = rows[i];
      if (body.position !== i + 1) {
        problems.push({ code: "position", at: i + 1 });
        break;
      }
      if (body.previous !== prev) {
        problems.push({ code: "sequence", at: i + 1 });
        break;
      }
      if (fp("audit-export-row", body) !== digest) {
        problems.push({ code: "row_changed", at: i + 1 });
        break;
      }
      prev = digest;
    }
    if (!problems.length && (rows.length !== manifest.rows || prev !== manifest.end)) problems.push({ code: "end_mismatch", at: null });
    return { ok: !problems.length, problems, coverage: manifest.coverage };
  }
  const relink = (m, rows) => {
    let previous = m.start;
    return rows.map((r, i) => {
      const { digest, ...b } = r,
        body = { ...b, position: i + 1, previous };
      previous = fp("audit-export-row", body);
      return { ...body, digest: previous };
    });
  };
  const TAMPER = {
    none: (m, r) => ({ manifest: m, rows: r }),
    remove: (m, r, at) => ({ manifest: m, rows: r.filter((x) => x.position !== at) }),
    renumber: (m, r, at) => ({ manifest: m, rows: r.filter((x) => x.position !== at).map((x, i) => ({ ...x, position: i + 1 })) }),
    reorder: (m, r, at) => {
      const c = r.slice();
      [c[at - 1], c[at]] = [c[at], c[at - 1]];
      return { manifest: m, rows: c };
    },
    alter: (m, r, at) => ({
      manifest: m,
      rows: r.map((x) => (x.position === at ? { ...x, result: x.result === "denied" ? "recorded" : "denied" } : x)),
    }),
    duplicate: (m, r, at) => ({ manifest: m, rows: r.slice(0, at).concat(r.slice(at - 1)) }),
    cut: (m, r) => ({ manifest: m, rows: r.slice(0, -1) }),
    relink: (m, r, at) => ({
      manifest: m,
      rows: relink(
        m,
        r.filter((x) => x.position !== at),
      ),
    }),
    relabel: (m, r) => ({ manifest: { ...m, coverage: "full_history" }, rows: r }),
  };
  function sinkAccept(sink, batch) {
    // returns {rows, sent, error}
    const rows = sink.slice();
    for (const r of batch) {
      const k = rows[r.position - 1];
      if (k) {
        if (canon(k) !== canon(r)) return { rows, error: "sink_conflict" };
        continue;
      }
      if (r.position !== rows.length + 1 || (rows.length && r.previous !== rows[rows.length - 1].digest))
        return { rows, error: "sink_gap" };
      rows.push(r);
    }
    return { rows, error: null };
  }
  function push(x, sink, o) {
    // o:{from,batch,attempts,mode}
    const n = x.rows.length,
      int = Number.isInteger;
    if (!int(o.from) || o.from < 0 || o.from > n || !int(o.batch) || o.batch < 1 || !int(o.attempts) || o.attempts < 1)
      return { state: "refused", acknowledged: null, failures: [], sink, suppressed: 0, calls: 0 };
    let ack = o.from,
      calls = 0,
      suppressed = 0;
    const failures = [];
    while (ack < n) {
      const b = x.rows.slice(ack, ack + o.batch);
      let next = null;
      for (let i = 0; i < o.attempts && next === null; i++) {
        calls++;
        const m = o.mode(calls, ack + 1);
        let err = null;
        if (m === "down") err = "unavailable";
        else {
          const had = b.filter((r) => sink[r.position - 1]).length,
            a = sinkAccept(sink, b);
          sink = a.rows;
          if (a.error) err = a.error;
          else {
            suppressed += had;
            if (m === "lost") err = "acknowledgment_lost";
            else if (m === "wrong" || sink.length !== ack + b.length) err = "checkpoint_invalid";
          }
        }
        if (err) failures.push({ first: ack + 1, code: err });
        else next = ack + b.length;
      }
      if (next === null) return { state: "stopped", acknowledged: ack, failures, sink, suppressed, calls };
      ack = next;
    }
    return { state: "complete", acknowledged: ack, failures, sink, suppressed, calls };
  }
  const day = (t) => {
    const s = String(t).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const v = P(s + "T00:00:00Z");
    return Number.isFinite(v) && iso(v).slice(0, 10) === s ? v : null;
  };
  function range(a, b) {
    const x = day(a),
      y = day(b);
    return x === null
      ? { ok: false, field: "from", code: "date_invalid" }
      : y === null
        ? { ok: false, field: "until", code: "date_invalid" }
        : x > y
          ? { ok: false, field: "until", code: "date_order" }
          : { ok: true, from: iso(x), until: iso(y + 864e5) };
  }
  return {
    fp,
    short,
    canon,
    ORG,
    MARK,
    HELD,
    ROLES,
    KINDS,
    RESULTS,
    GRANT,
    ALL,
    RANGE,
    LATER,
    history,
    append,
    later,
    hashOf,
    grantState,
    checkSource,
    leftOut,
    freeze,
    readPage,
    pages,
    verify,
    TAMPER,
    sinkAccept,
    push,
    range,
    when,
  };
})();

const CLK = "2026-12-15T11:00:00Z",
  H0 = AU.history(),
  L0 = AU.later(H0),
  NEWH = "REV-0209";
const X0 = AU.freeze(H0, {
  exportId: "EXP-0021",
  auditorId: "P. Renner",
  now: "2026-12-15T09:00:00Z",
  filter: AU.RANGE,
  grant: AU.GRANT,
  held: [AU.HELD],
});
const FU = AU.freeze(H0, {
  exportId: "EXP-0022",
  auditorId: "P. Renner",
  now: "2026-12-15T09:00:00Z",
  filter: AU.ALL,
  grant: { ...AU.GRANT, subjectTypes: [...AU.GRANT.subjectTypes, "billing"] },
  held: [],
});
const M0 = AU.push(X0, [], { from: 0, batch: 50, attempts: 3, mode: (c, f) => (f >= 101 ? "down" : c === 2 ? "lost" : "ok") });
const D = (t) => Number(t.slice(8, 10)) + " " + MO[Number(t.slice(5, 7)) - 1] + " " + t.slice(0, 4),
  DT = (t) => D(t) + ", " + t.slice(11, 16),
  N0 = (n) => n.toLocaleString("en-US"),
  pl = (n, w) => N0(n) + " " + w + (n === 1 ? "" : "s");
const LAST = (t) => D(new Date(Date.parse(t) - 1000).toISOString()),
  RR = (a, b) => (a === b ? "Row " + a : "Rows " + a + " to " + b),
  rr = (a, b) => RR(a, b).toLowerCase();
const READ0 = ["auditor", "audit.export_read", "audit_export", "EXP-0021", "served"],
  T0R = "2026-12-15T10:25:00Z";
const yn_ = (b) => (b ? "on" : "off"),
  tf_ = (b) => (b ? "true" : "false"),
  kv = (a) => a.map(([k, v]) => ({ k, v }));
const NM = { PR: "P. Renner", AO: "A. Okafor", JP: "J. Park" };
const OUT = Object.assign({}, AU.RESULTS, {
  waits: "Refused, waits for A. Okafor",
  recorded: "Made",
  served: "Shown",
  source: "Refused, activity record not complete",
});
const OUTA = Object.assign({}, OUT, { hold_changed: OUT.policy_changed });
const NOW = "none can be made until the activity record is complete.";
const GAPA = "The export cannot be made because the activity record is not complete. A. Okafor, the owner, must resolve it.";
const TC = [
  ["none", "No change"],
  ["remove", "Remove a row"],
  ["renumber", "Remove a row and renumber the rest"],
  ["reorder", "Swap a row with the next"],
  ["alter", "Change a result"],
  ["duplicate", "Repeat a row"],
  ["cut", "Cut the last row"],
  ["relink", "Remove a row and recalculate all later fingerprints"],
  ["relabel", "Call it the complete history"],
];
const TR = ["remove", "renumber", "reorder", "alter", "duplicate", "relink"];
const FE = {
  unavailable: "the system was not available",
  acknowledgment_lost: "the confirmation was lost",
  checkpoint_invalid: "it confirmed a wrong row number",
};
const tab = (a) => a.map((r) => Object.fromEntries(r.map((v, i) => ["abcdef"[i], String(v)]))),
  TL = (a) => a.map((t) => ({ t }));
const SRC = {
  ok: (l) => l,
  miss: (l) => l.filter((e) => e.sequence !== 86),
  edit: (l) => l.map((e) => (e.sequence === 86 ? { ...e, result: "denied" } : e)),
  swap: (l) => l.map((e) => (e.sequence === 86 ? { ...l[86], sequence: 86 } : e.sequence === 87 ? { ...l[85], sequence: 87 } : e)),
  dup: (l) => [...l, l[85]].sort((a, b) => a.sequence - b.sequence),
  cut: (l) => l.slice(0, 250),
};
let MEM = {};
const memo = (k, f) => {
  if (!(k in MEM)) {
    if (Object.keys(MEM).length > 60) MEM = {};
    MEM[k] = f();
  }
  return MEM[k];
};
const FL0 = { fr: "2026-12-01", to: "2026-12-14", fRo: "", fAc: "", fOb: "", fRe: "" };
const START = () =>
  Object.assign(
    {
      who: "PR",
      cond: "ok",
      src: "ok",
      rvAt: "2026-12-15T10:30:00Z",
      ev: [[READ0, T0R]],
      late: false,
      xs: [X0],
      cur: 0,
      pg: 0,
      rd: { "EXP-0021": [0] },
      rx: false,
      tc: "none",
      tr: "81",
      at: [
        { x: "EXP-0021", w: "PR", t: "2026-12-15T09:00:00Z", k: "mk", o: "recorded" },
        { x: "EXP-0021", w: "PR", t: T0R, k: "rd", o: "served" },
      ],
      ata: false,
      fu: false,
      lv: false,
      mon: { r: M0, from: 0 },
      mr: "",
      mh: ["15 Dec 2026, 09:40 UTC: first run. Rows 1 to " + M0.acknowledged + " confirmed, then it stopped."],
      md: "ok",
      rf: false,
      am: "",
      mm: "",
      jm: "",
      dm: "",
      log: [],
    },
    FL0,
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

    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });

    const isA = s.who === "PR",
      isO = s.who === "AO",
      isJ = s.who === "JP",
      clean = { am: "", mm: "", jm: "", dm: "", mr: "" };
    const A = (t, o, w) => set(Object.assign({}, clean, o || {}, { log: [...(s.log || []), { t, w: w === undefined ? s.who : w }] }));
    // access that applies now. One place for every use.
    const gr = {
        ...AU.GRANT,
        revokedAt: s.cond === "rev" ? s.rvAt : null,
        until: s.cond === "exp" ? CLK : AU.GRANT.until,
        policyRevision: s.cond === "pol" ? "AUDP-r3" : AU.GRANT.policyRevision,
      },
      held = s.cond === "hold" ? [AU.HELD, NEWH] : [AU.HELD],
      gs = AU.grantState(gr, "P. Renner", AU.ORG, CLK),
      may = gs === "active",
      canMk = may && s.cond !== "hold";
    const full = s.ev.reduce((l, [r, t]) => AU.append(l, r, t), L0),
      hasH = (x) => x.owner.seq.some((q) => full[q - 1].subjectId === NEWH);
    const X = s.xs[s.cur],
      xi = X.manifest.exportId,
      n = X.rows.length,
      mark = X.owner.mark;
    const stOf = (x) => AU.readPage(x, { auditorId: "P. Renner", now: CLK, after: 0, limit: 100 }, gr, held).access.outcome,
      xo = stOf(X),
      isOpen = xo === "served";
    // rows of EXP-0021 are sent only while it is open. The same rule sets the answer, the next step, the card and the button.
    const so = stOf(X0),
      sendOk = so === "served",
      WY = (o, x) =>
        ({
          revoked: "access was withdrawn on " + DT(s.rvAt) + " UTC",
          expired: "the access period ended on " + DT(gr.until) + " UTC",
          policy_changed: "the access rules changed from " + x.manifest.policyRevision + " to " + gr.policyRevision,
          hold_changed: hasH(x)
            ? "a record in it, " + NEWH + ", is now protected"
            : NEWH +
              " became protected after it was made. This export has no row about " +
              NEWH +
              ", but every earlier export closes until you decide",
        })[o] || "";
    const live = SRC[s.src](full),
      upto = live.filter((e) => e.sequence <= mark),
      head = { sequence: mark, hash: full[mark - 1].hash };
    const C = memo("c" + [s.src, mark, s.ev.length, s.late].join(), () => AU.checkSource(upto, head)),
      bad = !C.ok,
      present = new Set(upto.map((e) => e.sequence)).size;
    const V0 = memo("v" + X.manifestDigest, () => AU.verify(X.manifest, X.rows, X.manifestDigest));
    // a new export: access first, then the record check, then the rules
    const r1 = AU.range(s.fr, s.fr),
      r2 = AU.range(s.to, s.to),
      rg = AU.range(s.fr, s.to),
      eD = "Enter a real date, such as 2026-12-01.",
      fut = r1.ok && Date.parse(r1.from) > Date.parse(CLK),
      eFr = !r1.ok ? eD : fut ? "This date has not started yet. Choose " + D(CLK) + " or earlier." : "",
      eTo = !r2.ok ? eD : r1.ok && !fut && !rg.ok ? "The end date is before the start date. Choose " + D(r1.from) + " or later." : "";
    const nid = "EXP-00" + (22 + s.xs.length),
      flt =
        rg.ok && !fut
          ? {
              from: rg.from,
              until: rg.until,
              actorRoles: s.fRo ? [s.fRo] : null,
              kinds: s.fAc ? [s.fAc] : null,
              subjectTypes: s.fOb ? [s.fOb] : null,
              results: s.fRe ? [s.fRe] : null,
            }
          : null;
    const mk = () =>
      !canMk
        ? { ok: false, code: may ? "waits" : gs }
        : !flt
          ? { ok: false, code: "date" }
          : bad
            ? { ok: false, code: "source" }
            : memo("m" + JSON.stringify([nid, flt, s.cond, s.ev]), () =>
                AU.freeze(live, { exportId: nid, auditorId: "P. Renner", now: CLK, filter: flt, grant: gr, held }),
              );
    const NW = isA ? mk() : { ok: false },
      key = (x) => AU.canon([x.manifest.filter, x.manifest.policyRevision, x.owner.held, x.owner.seq]),
      twin = NW.ok ? s.xs.find((x) => key(x) === key(NW)) : null,
      twO = twin && stOf(twin) === "served";
    const evA = (role, kind, id, o) => [...s.ev, [[role, kind, "audit_export", id, o], CLK]],
      ask = (id, w, kn, o) => [...s.at, { x: id, w, t: CLK, k: kn, o }];
    const whyShut =
      {
        revoked: "Your access to audit exports was withdrawn on " + DT(s.rvAt) + " UTC.",
        expired: "Your access period ended on " + DT(gr.until) + " UTC.",
        policy_changed: "The access rules changed from " + X.manifest.policyRevision + " to " + gr.policyRevision + " after it was made.",
        hold_changed: "The rules for this export changed after it was made.",
      }[xo] || "";
    // what to do about a closed export. The refusal message, the next step and the owner's text all use it.
    const opn = s.xs.filter((x) => stOf(x) === "served"),
      inc = (y, x) => {
        const h = new Set(y.owner.seq);
        return x.owner.seq.every((q) => h.has(q));
      },
      cutOf = (x) => Math.min(Date.parse(x.manifest.filter.until), Date.parse(x.manifest.frozenAt));
    // the smallest open export with every row of x. An empty export says something only about its own dates and filters.
    const cover = (x) =>
      opn
        .filter((y) => inc(y, x) && (x.rows.length || AU.canon(y.manifest.filter) === AU.canon(x.manifest.filter)))
        .sort((a, b) => a.rows.length - b.rows.length)[0] || null;
    const same = isOpen ? null : cover(X),
      more = same ? same.owner.seq.filter((q) => !X.owner.seq.includes(q)) : [],
      useS = same
        ? same.manifest.exportId +
          ", which is open under the current rules and " +
          (!n
            ? "has the same dates and filters."
            : "holds the same events" +
              (!more.length ? "." : more.every((q) => Date.parse(full[q - 1].createdAt) >= cutOf(X)) ? " and newer ones." : " and others."))
        : "";
    const fixS = !may
      ? "A. Okafor, the owner, decides on access. Contact them to ask for it again."
      : !canMk
        ? "A. Okafor, the owner, must first decide whether a new export can be made. Contact them."
        : same
          ? "Use " + useS
          : bad
            ? GAPA
            : "Make a new export below. It follows the current rules.";
    // newer events for an open export: up to now, with its other filters. null: none to add. in: the export that already holds them.
    // It gives no time: the other export has its own end date and its own time of making.
    // The first card, the message after Make the export and the owner's text all use it.
    const newer = (x) => {
        if (bad || stOf(x) !== "served") return null;
        const u = memo("u" + JSON.stringify([x.manifestDigest, s.cond, s.ev]), () =>
          AU.freeze(live, {
            exportId: "EXP-0000",
            auditorId: "P. Renner",
            now: CLK,
            filter: { ...x.manifest.filter, until: "2026-12-16T00:00:00Z" },
            grant: gr,
            held,
          }),
        );
        if (!u.ok || inc(x, u)) return null;
        const t = cover(u);
        return { in: t && t.manifest.exportId, x };
      },
      nwX = newer(X),
      hasN = (w) =>
        " " +
        w.in +
        " already holds every newer event " +
        (isO ? "P. Renner" : "you") +
        " may see" +
        (FI(w.x.manifest.filter) === "None" ? "" : " that matches the other filters of " + w.x.manifest.exportId) +
        ".";
    const openPg = (i) => () => {
      if (!isA || (s.pg === i && isOpen)) return;
      const q = AU.readPage(X, { auditorId: "P. Renner", now: CLK, after: i * 100, limit: 100 }, gr, held),
        o = q.access.outcome,
        x = { ev: evA("auditor", "audit.export_read", xi, o), at: ask(xi, "PR", "rd", o) };
      if (o !== "served") {
        A("Asked for a page of " + xi + ". Refused.", Object.assign(x, { am: "Refused." }));
        return;
      }
      A(
        "Opened page " + (i + 1) + " of " + xi + ".",
        Object.assign(x, { pg: i, rx: false, rd: Object.assign({}, s.rd, { [xi]: [...new Set([...(s.rd[xi] || []), i])] }) }),
      );
    };
    const PG = AU.pages(n, 100),
      got = (s.rd[xi] || []).filter((i) => PG[i]),
      pos = got.flatMap((i) => X.rows.slice(PG[i].after, PG[i].to).map((r) => r.position)),
      uq = new Set(pos).size;
    const cp = s.pg !== null && PG[s.pg] && n ? PG[s.pg] : null,
      prw = cp ? X.rows.slice(cp.after, cp.to) : [],
      shortP = prw.length > 6,
      vis = shortP && !s.rx ? [...prw.slice(0, 3), ...prw.slice(-2)] : prw;
    const rT = (r) => [r.position, DT(r.createdAt), AU.ROLES[r.actorRole], AU.KINDS[r.kind], AU.RESULTS[r.result], AU.short(r.subjectRef)];
    // copy check on a test copy
    const tn = /^\d{1,4}$/.test(s.tr.trim()) ? Number(s.tr) : 0,
      usesR = TR.includes(s.tc),
      topR = s.tc === "reorder" ? n - 1 : n,
      cant = (usesR && topR < 1) || (s.tc === "cut" && n < 1),
      eTr = usesR && !cant && !(tn >= 1 && tn <= topR) ? "Enter a whole row number from 1 to " + topR + "." : "";
    const tst = s.tc !== "none",
      T =
        cant || eTr
          ? null
          : memo("t" + [X.manifestDigest, s.tc, usesR ? tn : 0].join(), () => {
              const c = AU.TAMPER[s.tc](X.manifest, X.rows, tn);
              return { c, v: AU.verify(c.manifest, c.rows, X.manifestDigest) };
            });
    const say1 = (c, q) => {
      const k = q.at,
        w = {
          manifest_changed: "The export details were changed",
          position:
            k > c.manifest.rows
              ? "There is an extra row at place " + k
              : c.rows.some((r) => r.position === k)
                ? "Row " + k + " is out of place"
                : "Row " + k + " is missing",
          sequence: k === 1 ? "Row 1 does not follow the start fingerprint" : "Row " + k + " does not follow row " + (k - 1),
          row_changed: "Row " + k + " was changed",
          end_mismatch: "The end does not match: " + pl(c.rows.length, "row") + ", " + N0(c.manifest.rows) + " expected",
        };
      return w[q.code] + ".";
    };
    const pb = T && !T.v.ok ? T.v.problems[0] : null,
      cr = T ? T.c.rows : [],
      fk = pb && pb.at ? pb.at : cr.length,
      v1 = Math.max(0, fk - 3),
      vt = cr
        .slice(v1, pb && pb.at ? fk + 1 : fk)
        .map((r, i) => [
          v1 + i + 1,
          r.position,
          DT(r.createdAt),
          AU.KINDS[r.kind],
          AU.RESULTS[r.result],
          pb && pb.at ? (v1 + i + 1 < pb.at ? "Matches" : v1 + i + 1 === pb.at ? "First problem" : "Not checked") : "Matches",
        ]);
    // the record around a problem, owner only
    const bq = C.sequence,
      WB = !bad
        ? ""
        : s.src === "cut"
          ? "Event " + bq + " and everything after it are gone"
          : C.reason === "event_missing" && s.src === "dup"
            ? "A second event " + (bq - 1) + " stands where event " + bq + " should be"
            : C.reason === "event_missing"
              ? "Event " + bq + " is missing"
              : "Event " + bq + " does not match its own fingerprint, so it was changed or moved";
    const srt = [];
    if (bad) {
      upto.forEach((e, i) => {
        if (e.sequence >= bq - 2 && e.sequence <= bq + 1)
          srt.push([
            e.sequence,
            DT(e.createdAt),
            AU.KINDS[e.kind],
            e.subjectId,
            s.src === "dup"
              ? e.sequence === bq - 1 && i && upto[i - 1].sequence === e.sequence
                ? "First problem: a repeat"
                : e.sequence >= bq
                  ? "Not checked"
                  : "Matches"
              : e.sequence < bq
                ? "Matches"
                : e.sequence === bq && C.reason !== "event_missing"
                  ? "First problem"
                  : "Not checked",
          ]);
      });
      if (!upto.some((e) => e.sequence === bq))
        srt.splice(srt.filter((r) => r[0] < bq).length, 0, [bq, "Not in the record", "Not in the record", "Not in the record", "Missing"]);
    }
    const xr = bad && s.src !== "dup" ? X.owner.seq.indexOf(bq) + 1 : 0,
      aft = live.filter((e) => e.sequence > mark),
      cnt = X.owner.count,
      left = cnt.outside_grant + cnt.protected_record + cnt.filtered;
    // sending to the test system, always EXP-0021
    const mR = s.mon.r,
      ack = mR.acknowledged,
      mAll = X0.rows.length,
      mDone = mR.state === "complete",
      mHeld = mR.sink.length,
      mEnd = !mDone && !sendOk,
      mCan = !mDone && sendOk,
      mPr = so === "hold_changed" ? X0.owner.seq.slice(0, mHeld).filter((q) => H0[q - 1].subjectId === NEWH).length : 0,
      mPrT = mPr
        ? " The test system already holds " +
          pl(mPr, "row") +
          " about " +
          NEWH +
          ". You must decide what happens to " +
          (mPr === 1 ? "it" : "them") +
          "; nothing here removes a row."
        : "";
    const mb = [];
    for (let f = s.mon.from + 1; f <= mAll && !(mb.length && f > ack && mb[mb.length - 1].x); f += 50) {
      const e = Math.min(f + 49, mAll),
        fl = mR.failures.filter((q) => q.first === f),
        okk = f <= ack;
      mb.push({
        v: [
          RR(f, e),
          fl.length + (okk ? 1 : 0),
          okk
            ? fl.length
              ? "Arrived, but " + FE[fl[0].code] + ". Sent again and confirmed. One copy kept."
              : "Confirmed"
            : "Stopped after " + pl(fl.length, "failed try").replace("trys", "tries") + ": " + FE[fl[0].code] + ".",
        ],
        x: !okk,
        e,
      });
    }
    if (mb.length && mb[mb.length - 1].x && mb[mb.length - 1].e < mAll)
      mb.push({ v: [RR(mb[mb.length - 1].e + 1, mAll), 0, mEnd ? "Not sent. Sending has ended." : "Not sent yet"] });
    const resume = () => {
      if (!isO || !mCan) return;
      const md = s.md,
        r = AU.push(X0, mR.sink, {
          from: ack,
          batch: 50,
          attempts: 3,
          mode: (c, f) => (md === "ok" ? "ok" : md === "down" ? "down" : f === ack + 1 ? md : "ok"),
        }),
        dn = r.state === "complete";
      const t = dn
        ? "Complete. " +
          RR(ack + 1, mAll) +
          " " +
          (ack + 1 === mAll ? "is" : "are") +
          " confirmed. The test system holds " +
          N0(r.sink.length) +
          " rows, one copy each." +
          (r.suppressed ? " " + N0(r.suppressed) + " repeated rows were ignored." : "")
        : "Stopped again after " +
          pl(r.failures.length, "try").replace("trys", "tries") +
          ", because " +
          FE[r.failures[0].code] +
          ". The last confirmed row is still " +
          r.acknowledged +
          ".";
      A("Resumed sending from row " + (ack + 1) + ". " + (dn ? "Complete." : "Stopped again."), {
        mon: { r, from: ack },
        mr: t,
        mh: [
          ...s.mh,
          "15 Dec 2026, 11:00 UTC, A. Okafor: resumed from row " +
            (ack + 1) +
            ". " +
            (dn ? "All " + N0(mAll) + " rows confirmed." : "Stopped, last confirmed row " + r.acknowledged + "."),
        ],
      });
      foc("mr1557");
    };
    const gapT = mHeld + 50 < mAll ? AU.push(X0, mR.sink, { from: mHeld + 50, batch: 50, attempts: 3, mode: () => "ok" }) : null,
      cfT = AU.sinkAccept(mR.sink, AU.TAMPER.alter(X0.manifest, X0.rows, 81).rows.slice(80, 81)).error;
    const atA = s.at.filter((a) => isO || a.w === s.who),
      atS = s.ata ? atA : atA.slice(-5);
    const cn = { rev: "withdrawn", exp: "period over", pol: "rules have a new version", ok: "current" },
      sn = {
        ok: "complete",
        miss: "one event is missing",
        edit: "one event was edited",
        swap: "two events changed places",
        dup: "one event is stored twice",
        cut: "the newest events were cut off",
      };
    const sf = (k) => (e) => set(Object.assign({}, clean, { [k]: e.target.value }));
    // the tabs describe EXP-0021, so they also close while that export is closed to the auditor
    const rfT = s.tab !== "primary" && (isJ || (isA && (!isOpen || !sendOk)));
    const covW = (x) => (x.manifest.coverage === "full_history" ? "Complete history" : "Part of the history, not all of it");
    const FI = (f) =>
      [
        f.actorRoles && "role " + AU.ROLES[f.actorRoles[0]],
        f.kinds && "action " + AU.KINDS[f.kinds[0]],
        f.subjectTypes &&
          "record type " +
            {
              run: "Runs",
              review: "Reviews",
              report: "Reports",
              schedule: "Schedules",
              dataset: "Data sources",
              copy: "Recipient copies",
              correction: "Corrections",
              case: "Cases",
            }[f.subjectTypes[0]],
        f.results && "result " + AU.RESULTS[f.results[0]],
      ]
        .filter(Boolean)
        .join(", ") || "None";
    const KA = ["Events in this export", "Order and content", "Coverage", "Your access"],
      KO = ["Event numbers present", "In the export", "Left out", "Monitoring, last confirmed row"],
      kl = isO ? KO : KA;
    const kv4 = isO
      ? [
          [N0(present) + " of " + N0(mark), bad ? WB : "numbers 1 to " + N0(mark) + ", none missing or changed"],
          [N0(n), xi + (isOpen ? ", made for P. Renner" : ", now closed to P. Renner")],
          [
            N0(left),
            N0(cnt.outside_grant) +
              " outside access, " +
              N0(cnt.protected_record) +
              " protected" +
              (cnt.filtered ? ", " + N0(cnt.filtered) + " by filters" : ""),
          ],
          [
            N0(ack) + " of " + N0(mAll),
            mDone ? "EXP-0021, all confirmed" : mEnd ? "EXP-0021, sending has ended" : "EXP-0021, sending stopped",
          ],
        ]
      : isJ
        ? KA.map(() => ["Not shown", "not available to you"])
        : !isOpen
          ? [
              ["Not shown", "the export is closed to you"],
              ["Not shown", "the export is closed to you"],
              ["Not shown", "the export is closed to you"],
              [
                may ? "Until " + LAST(gr.until) : gs === "revoked" ? "Withdrawn" : "Period over",
                may ? "AGR-002, but " + xi + " is closed" : "AGR-002, " + DT(gs === "revoked" ? s.rvAt : gr.until) + " UTC",
              ],
            ]
          : [
              [N0(n), xi + ", frozen " + DT(X.manifest.frozenAt) + " UTC"],
              [V0.ok ? "Unchanged" : "Changed", "the check passes against the noted fingerprint"],
              ["Part of the history", "some events were left out; see why below"],
              ["Until " + LAST(gr.until), "AGR-002, checked again at every page"],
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
        noAcc: rfT,
        is: rfT ? m(() => false) : base.is,
        hdP: !rfT && !["denied", "loading"].includes(s.tab),
        naH: isJ
          ? "No audit export is available to you"
          : gs === "revoked"
            ? "Your access has been withdrawn"
            : gs === "expired"
              ? "Your access period is over"
              : "This export is closed to you",
        naP: isJ
          ? "This answer is the same whether or not an export exists. An export opens only for the auditor it was made for. A. Okafor, the owner, decides who gets access."
          : may
            ? "The rules changed after it was made. No page, row or figure of it is shown. Open Primary decision to see what you can do next."
            : "No page, row or figure of an export is shown. A. Okafor, the owner, decides on access.",
        isA,
        isO,
        isJ,
        noJ: !isJ,
        may: isA && canMk,
        shutN: !canMk,
        xi,
        many: s.xs.length > 1 && (isO || canMk),
        k1l: kl[0],
        k2l: kl[1],
        k3l: kl[2],
        k4l: kl[3],
        k1: kv4[0][0],
        k1s: kv4[0][1],
        k2: kv4[1][0],
        k2s: kv4[1][1],
        k3: kv4[2][0],
        k3s: kv4[2][1],
        k4: kv4[3][0],
        k4s: kv4[3][1],
        exl: s.xs.map((x, i) =>
          ch(
            i === s.cur,
            x.manifest.exportId + ", frozen " + x.manifest.frozenAt.slice(11, 16) + (isA && stOf(x) !== "served" ? ", closed" : ""),
            () => {
              if (i !== s.cur)
                A("Chose " + x.manifest.exportId + ".", {
                  cur: i,
                  pg: null,
                  rx: false,
                  tc: "none",
                  tr: String(Math.max(1, Math.min(81, x.rows.length))),
                  lv: false,
                });
            },
          ),
        ),
        open_: isOpen,
        shut: !isOpen,
        aT: isO
          ? (bad
              ? xi + " is unchanged, but the activity record is not complete now. " + WB + ". No new export can be made."
              : "Yes. Events 1 to " +
                N0(mark) +
                " are all present and unchanged. P. Renner’s export " +
                xi +
                " holds " +
                N0(n) +
                " of them.") + (isOpen ? "" : " It is now closed to P. Renner, because " + WY(xo, X) + ".")
          : isOpen
            ? "Yes, for the events you may see. " +
              xi +
              " has " +
              pl(n, "event") +
              (n ? ", each once and in order." : ".") +
              " It is part of the history, not all of it."
            : may
              ? xi + " is closed to you."
              : gs === "revoked"
                ? "Your access has been withdrawn."
                : "Your access period is over.",
        aP: isO
          ? (bad
              ? xi +
                " was made before this problem. It still holds " +
                pl(n, "row") +
                ", passes its own check and " +
                (isOpen ? "stays readable for P. Renner." : "is now closed to P. Renner.")
              : (left ? N0(left) + (left === 1 ? " event was" : " events were") + " left out by rule, not lost. " : "") +
                "Monitoring has confirmed " +
                (mDone
                  ? "all " + N0(mAll) + " rows of EXP-0021."
                  : "rows 1 to " +
                    ack +
                    " of EXP-0021. " +
                    (mEnd
                      ? "The other " + N0(mAll - ack) + " will not be sent, because EXP-0021 is closed."
                      : "It stopped and is not connected."))) + mPrT
          : isOpen
            ? "The copy check passes against the fingerprint noted when the export was made on " +
              DT(X.manifest.frozenAt) +
              " UTC. The activity record had no missing event at that time."
            : whyShut + " No row or figure from it is shown.",
        nc: TL([
          ...(X.manifest.exclusions.includes("outside_grant") ? ["Events outside your access."] : []),
          ...(X.manifest.exclusions.includes("protected_record") ? ["Events about protected records."] : []),
          ...(X.manifest.exclusions.includes("filtered") ? ["Events outside the dates or filters chosen for it."] : []),
          "Events " +
            (cutOf(X) < Date.parse(X.manifest.frozenAt) ? "dated after " + LAST(X.manifest.filter.until) + ", and any " : "") +
            "that arrived after it was made on " +
            DT(X.manifest.frozenAt) +
            " UTC. Newer events may exist." +
            (!nwX ? "" : nwX.in ? hasN(nwX) : " To include them, make a new export that ends on " + D(CLK) + "."),
        ]),
        ncP: "The number of events left out is not shown to you. A. Okafor, the owner, can see it.",
        am: s.am,
        askA: () => {
          if (!isA || isOpen) return;
          A("Asked for a page of " + xi + ". Refused.", {
            ev: evA("auditor", "audit.export_read", xi, xo),
            at: ask(xi, "PR", "rd", xo),
            am: "Refused. No page was shown, and the request is listed below. " + fixS,
          });
          foc("am1557");
        },
        askN: () => {
          if (!isA || canMk) return;
          A("Asked for a new export. Refused.", {
            ev: evA("auditor", "audit.export_created", "None made", "denied"),
            at: ask("None made", "PR", "mk", mk().code),
            am: "Refused. No export was made, and the request is listed below. " + fixS,
          });
          foc("am1557");
        },
        nx: isO
          ? bad
            ? "Next step: find out why. You are the owner, so this is yours to resolve. Nothing on this page fills a gap or changes an event."
            : !isOpen
              ? {
                  revoked: "Next step: decide whether P. Renner gets access again. Until then they cannot open or make an export.",
                  expired: "Next step: decide whether P. Renner gets a new access period. Until then they cannot open or make an export.",
                  policy_changed:
                    "Next step: P. Renner " +
                    (same ? "uses " + useS : "makes a new export under " + gr.policyRevision + ".") +
                    " You need to do nothing for that.",
                  hold_changed:
                    "Next step: decide whether P. Renner may make a new export. It waits for you, because comparing it with an earlier copy would show which events became protected.",
                }[may && !canMk ? "hold_changed" : xo] + (mCan ? " You can also resume sending EXP-0021 from row " + (ack + 1) + "." : "")
              : mCan
                ? "Next step: resume sending from row " + (ack + 1) + " under Monitoring connection."
                : "Nothing to do now." + (!nwX ? "" : nwX.in ? hasN(nwX) : " P. Renner makes a new export if they need newer events.")
          : !isOpen
            ? "Next step: " + fixS
            : bad
              ? "A new export cannot be made now, because the activity record is no longer complete. A. Okafor, the owner, must resolve it. " +
                xi +
                " was made before that."
              : !n
                ? "Next step: change the filters below if you expected events."
                : got.length < PG.length
                  ? "Next step: " +
                    (got.length
                      ? "read the " + (PG.length - got.length === 1 ? "last page" : "other " + (PG.length - got.length) + " pages")
                      : "open page 1") +
                    ", then check your saved copy."
                  : "Next step: check your saved copy before you rely on it.",
        hasR: n > 0,
        noR: !n,
        pgP: "The rows were fixed when the export was made. Events that arrive while you read do not move, add or remove a row. Rows follow the order in which events entered the activity record, so a late event can have an earlier time than the row before it.",
        pgl: PG.map((q, i) => ch(s.pg === i, "Page " + (i + 1) + ": " + rr(q.from, q.to) + (got.includes(i) ? ", opened" : ""), openPg(i))),
        rdT: !got.length
          ? "No page is open yet. Choose a page."
          : (got.length === PG.length
              ? "You have opened " +
                (PG.length === 1 ? "the only page" : "all " + PG.length + " pages") +
                ": " +
                pl(pos.length, "row") +
                ", " +
                N0(uq) +
                " different, none missing."
              : "You have opened " + got.length + " of " + PG.length + " pages: " + N0(uq) + " of " + pl(n, "row") + ", none twice.") +
            (s.pg === null ? " Choose a page to see its rows." : ""),
        pgO: !!cp,
        rxN: !s.rx,
        rxO: s.rx,
        rxB: shortP,
        rxT: yn_(s.rx),
        rxP: tf_(s.rx),
        rxF: () => set({ rx: !s.rx }),
        rxS: s.rx
          ? "All " + prw.length + " rows are in the box above."
          : cp
            ? rr(prw[0].position + 3, prw[prw.length - 1].position - 2).replace("rows", "Rows") + " are on this page but not drawn."
            : "",
        rwC: cp ? xi + ", page " + (s.pg + 1) + " of " + PG.length + (shortP && !s.rx ? ", first and last rows" : "") : "",
        rows: tab(vis.map(rT)),
        mfS: AU.short(X.manifestDigest),
        tcl: TC.map(([v, t]) =>
          ch(s.tc === v, t, () => {
            if (isA && isOpen && s.tc !== v) set(Object.assign({}, clean, { tc: v }));
          }),
        ),
        tcR: usesR && !cant,
        tr: s.tr,
        setTr: (e) => set(Object.assign({}, clean, { tr: e.target.value })),
        eTr,
        vrT: cant
          ? "This test needs more rows. " + xi + " has " + pl(n, "row") + "."
          : eTr
            ? "Not checked. Correct the row number first."
            : !tst
              ? "Unchanged. " +
                (n ? "All " + pl(n, "row") + " and the export details match." : "It has no rows, and the export details match.")
              : "In this test copy: " + say1(T.c, pb),
        vrO: !!T && vt.length > 0,
        vtC: tst ? "Test copy, where the check stopped" : xi + ", last rows",
        vt: tab(vt),
        dtT: xi + " is " + (X.manifest.coverage === "full_history" ? "the complete history." : "part of the history, not all of it."),
        det: kv([
          ["Format", X.manifest.schema],
          ["Made for", "P. Renner, audit request AUD-002"],
          ["Frozen at", DT(X.manifest.frozenAt) + " UTC"],
          ["Event dates", D(X.manifest.filter.from) + " to " + LAST(X.manifest.filter.until) + ", by event time in UTC"],
          ["Other filters", FI(X.manifest.filter)],
          ["Access rules", X.manifest.policyRevision],
          ["Coverage", covW(X)],
          [
            "Left out",
            X.manifest.exclusions
              .map(
                (k) =>
                  ({
                    outside_grant: "outside your access",
                    protected_record: "protected records",
                    filtered: "outside the dates or filters",
                  })[k],
              )
              .join("; "),
          ],
          ["Event numbers", "Not given. They would show how much was left out"],
          ["Rows", N0(n)],
          ["Start and end", AU.short(X.manifest.start) + " and " + AU.short(X.manifest.end) + " (demo fingerprints)"],
          ["Details fingerprint", AU.short(X.manifestDigest) + " (demo fingerprint)"],
        ]),
        xiL: xi + (isOpen ? " stays as it is." : " stays closed."),
        fr: s.fr,
        to: s.to,
        setFr: sf("fr"),
        setTo: sf("to"),
        dwT:
          rg.ok && !fut
            ? (rg.from.slice(0, 10) === s.to.trim()
                ? "Chosen: " + D(rg.from) + " only."
                : "Chosen: " + D(rg.from) + " to " + LAST(rg.until) + ", both days included.") + " Times are in UTC."
            : "",
        eFr: isA ? eFr : "",
        eTo: isA ? eTo : "",
        fRo: s.fRo,
        fAc: s.fAc,
        fOb: s.fOb,
        fRe: s.fRe,
        setRo: sf("fRo"),
        setAc: sf("fAc"),
        setOb: sf("fOb"),
        setRe: sf("fRe"),
        pvT: NW.ok
          ? NW.rows.length
            ? "A new export would have " + pl(NW.rows.length, "row") + "."
            : "No event matches. A new export would have 0 rows."
          : NW.code === "source"
            ? GAPA
            : fut
              ? "These dates have not started yet, so there is nothing to export."
              : "Not calculated. Correct the date marked above.",
        pvP: NW.ok
          ? (twin && twO
              ? "These are the same events as in " + twin.manifest.exportId + "."
              : !NW.rows.length
                ? "Clear the filters or choose other dates. An export with no rows is allowed, but it holds nothing."
                : "It would be frozen at " + DT(CLK) + " UTC, over the events you may see.") +
            (Date.parse(flt.until) > Date.parse(CLK)
              ? " The last day chosen is not over, so events after " + DT(CLK).slice(-5) + " UTC on " + D(CLK) + " would be missing."
              : "")
          : NW.code === "source"
            ? "No other export is affected by this refusal."
            : "Dates use UTC. The end day is included.",
        mm: s.mm,
        clr: () => {
          set(Object.assign({}, clean, FL0, { mm: "Filters cleared. The dates are 1 to 14 Dec 2026 again." }));
          foc("mm1557");
        },
        mkGo: () => {
          if (!isA) return;
          const r = mk();
          if (!r.ok) {
            if (r.code === "date") {
              foc(eFr ? "fr1557" : "to1557");
              return;
            }
            if (r.code === "source") {
              A("Asked for a new export. Refused, activity record not complete.", {
                at: ask("None made", "PR", "mk", "source"),
                ev: evA("auditor", "audit.export_created", "None made", "denied"),
                mm: "Refused. Nothing was made, and the request is recorded. " + GAPA,
              });
              foc("mm1557");
            }
            return;
          }
          if (twO) {
            const w = newer(twin);
            set(
              Object.assign({}, clean, {
                mm:
                  "Nothing new was made. " +
                  twin.manifest.exportId +
                  " already holds exactly these " +
                  pl(r.rows.length, "event") +
                  " under the same dates, filters and rules." +
                  (!w ? "" : w.in ? hasN(w) : " To include newer events, choose " + D(CLK) + " as the end date."),
              }),
            );
            foc("mm1557");
            return;
          }
          A("Made " + nid + " with " + pl(r.rows.length, "row") + " (simulated).", {
            xs: [...s.xs, r],
            cur: s.xs.length,
            pg: null,
            rx: false,
            tc: "none",
            tr: String(Math.max(1, Math.min(81, r.rows.length))),
            lv: false,
            at: ask(nid, "PR", "mk", "recorded"),
            ev: evA("auditor", "audit.export_created", nid, "recorded"),
            mm:
              nid +
              " is made, with " +
              pl(r.rows.length, "row") +
              " (simulated). Note its fingerprint " +
              AU.short(r.manifestDigest) +
              " apart from the copy. The page now shows " +
              nid +
              "; earlier exports are unchanged.",
          });
          foc("mm1557");
        },
        gT: isO
          ? "P. Renner’s access AGR-002: " +
            (gs === "revoked"
              ? "withdrawn on " + DT(s.rvAt) + " UTC"
              : gs === "expired"
                ? "ended on " + DT(gr.until) + " UTC"
                : "current until " + LAST(gr.until)) +
            ". Rules " +
            gr.policyRevision +
            ". " +
            (isOpen
              ? "P. Renner can open " + xi + "."
              : "P. Renner cannot open " +
                xi +
                ": " +
                {
                  revoked: "access is withdrawn.",
                  expired: "the access period is over.",
                  policy_changed:
                    "it was made under " +
                    X.manifest.policyRevision +
                    ". " +
                    (same ? "They can use " + useS : "They need a new export" + (bad && canMk ? ", but " + NOW : ".")) +
                    (canMk ? "" : " It waits for your decision, because " + NEWH + " has been protected" + (bad ? ", and " + NOW : ".")),
                  hold_changed:
                    NEWH +
                    " has been protected since. They are told only that the rules changed. " +
                    (hasH(X) ? "" : "This export has no row about it. ") +
                    "A new export waits for your decision" +
                    (bad ? ", and " + NOW : "."),
                }[xo]) +
            " Access is checked when an export is made and again at every page."
          : gs === "revoked"
            ? "Access AGR-002 was withdrawn on " + DT(s.rvAt) + " UTC. It was checked at each request below."
            : gs === "expired"
              ? "Access AGR-002 ended on " + DT(gr.until) + " UTC. It was checked at each request below."
              : "Access AGR-002 runs from " +
                D(gr.from) +
                " to " +
                LAST(gr.until) +
                " under rules " +
                gr.policyRevision +
                ". It covers runs, reviews, reports, schedules, data sources, recipient copies, corrections and cases. It is checked when an export is made and again at every page.",
        atl: tab(
          atS.map((a) => [
            DT(a.t),
            a.x,
            (isO ? NM[a.w] + ", " : "") + (a.k === "mk" ? (isO ? "a new export" : "A new export") : isO ? "a page" : "A page"),
            (isO ? OUT : OUTA)[a.o],
          ]),
        ),
        atM: atA.length > 5,
        atN: String(atA.length),
        atT: yn_(s.ata),
        atP: tf_(s.ata),
        atF: () => set({ ata: !s.ata }),
        jm: s.jm,
        askJ: () => {
          if (!isJ) return;
          A("Asked for an audit export. Refused.", {
            ev: evA("read_only", "audit.export_read", "EXP-0021", "not_found"),
            at: ask("EXP-0021", "JP", "rd", "not_found"),
            jm: "No audit export is available to you. The request is recorded.",
          });
          foc("jm1557");
        },
        b1: String(n),
        b2: String(cnt.outside_grant),
        b3: String(cnt.protected_record),
        b4: String(cnt.filtered),
        b2y: cnt.outside_grant > 0,
        b3y: cnt.protected_record > 0,
        b4y: cnt.filtered > 0,
        covA: isO
          ? "Bar of " +
            N0(mark) +
            " events: " +
            N0(n) +
            " in the export, " +
            N0(cnt.outside_grant) +
            " outside access, " +
            N0(cnt.protected_record) +
            " protected, " +
            N0(cnt.filtered) +
            " outside the dates or filters."
          : "",
        cvC: isO ? "Events 1 to " + N0(mark) + " when " + xi + " was made" : "",
        cov: isO
          ? tab([
              ["In the export", N0(n), "Allowed by AGR-002 and its filters"],
              ["Outside access", N0(cnt.outside_grant), "Billing" + (mark > 251 ? ", and records of audit exports" : "")],
              [
                "Protected",
                N0(cnt.protected_record),
                X.owner.held
                  .map((h) =>
                    h === AU.HELD
                      ? "CASE-090 is under legal hold HLD-01 and is not shown to this auditor"
                      : h + " is protected in this demo",
                  )
                  .join(". "),
              ],
              ...(cnt.filtered ? [["Outside dates or filters", N0(cnt.filtered), "Chosen by P. Renner"]] : []),
              ["Total", N0(n + left), "Every event number once"],
            ])
          : [],
        fuT: yn_(s.fu),
        fuP: tf_(s.fu),
        fuO: s.fu,
        fuF: () => set({ fu: !s.fu }),
        fuX: isO
          ? FU.manifest.exportId +
            " would hold " +
            N0(FU.rows.length) +
            " rows on pages of " +
            AU.pages(FU.rows.length, 100)
              .map((q) => q.to - q.from + 1)
              .join(", ")
              .replace(/, (\d+)$/, " and $1") +
            ". Only then may the file say complete history and give event numbers " +
            FU.manifest.source.firstSequence +
            " to " +
            FU.manifest.source.lastSequence +
            "."
          : "",
        srT: !isO
          ? ""
          : bad
            ? WB + ". The record is intact through event " + C.intactThrough + "."
            : "Yes. It is intact through event " + N0(C.intactThrough) + ".",
        srA: !isO
          ? ""
          : bad
            ? "Bar: events 1 to " + C.intactThrough + " are intact. From event " + bq + " to " + N0(mark) + " the record is not confirmed."
            : "Bar: events 1 to " + N0(mark) + " are all intact.",
        s1: String(C.intactThrough),
        s2: String(Math.max(1, mark - C.intactThrough)),
        s2y: bad,
        srP: !isO
          ? ""
          : bad
            ? "The check stops here, so later events are not confirmed." +
              (xr ? " Row " + xr + " of " + xi + " still holds a copy of event " + bq + ": its time, role, action and result." : "") +
              " No new export can be made until the record is complete."
            : "Every number from 1 to " + N0(mark) + " is there once, and each event matches its own fingerprint and the one before it.",
        srB: isO && bad,
        srt: isO ? tab(srt) : [],
        lvL:
          (aft.length ? pl(aft.length, "event") + " after " + xi + " was made, not in it: " : "Events after " + xi + " was made: ") +
          yn_(s.lv),
        lvP: tf_(s.lv),
        lvO: s.lv,
        lvF: () => set({ lv: !s.lv }),
        lvS: aft.length > 0 || s.src !== "cut",
        lvZ: !aft.length && s.src === "cut",
        lat: isO
          ? tab(
              aft.map((e) => [
                e.sequence,
                DT(e.createdAt),
                AU.ROLES[e.actorRole],
                e.kind === "audit.export_created" && e.result === "denied" ? "Was refused a new export" : AU.KINDS[e.kind],
                e.subjectId,
              ]),
            )
          : [],
        moT: !isO
          ? ""
          : mDone
            ? "All " + N0(mAll) + " rows of EXP-0021 are confirmed by the test system."
            : mEnd
              ? "Sending of EXP-0021 has ended, because " + WY(so, X0) + ". The last confirmed row is " + ack + " of " + N0(mAll) + "."
              : "Not available. The last confirmed row is " + ack + " of " + N0(mAll) + ".",
        moP: !isO
          ? ""
          : mDone
            ? "It holds " + N0(mHeld) + " rows, one copy each. Nothing is left to send." + mPrT
            : mEnd
              ? "EXP-0021 is closed, so its other " +
                (mAll - ack) +
                " rows will not be sent. The test system holds " +
                N0(mHeld) +
                " rows" +
                (mHeld > ack ? ", of which " + (mHeld - ack) + " are not confirmed" : "") +
                "." +
                mPrT +
                " A newer export needs its own empty test system."
              : "Sending stopped on 15 Dec 2026, 09:40 UTC" +
                (s.mh.length > 1 ? " and has not been completed since" : "") +
                ". " +
                (mAll - ack) +
                " rows wait. The test system holds " +
                N0(mHeld) +
                " rows" +
                (mHeld > ack
                  ? ", of which " + (mHeld - ack) + " are not confirmed. They will be sent again and ignored as repeats."
                  : ".") +
                " This stays visible until every row is confirmed." +
                (s.xs.length > 1 ? " It covers EXP-0021 only. A newer export needs its own empty test system." : ""),
        mbC: s.mon.from ? "Latest run, from row " + (s.mon.from + 1) : "First run",
        mb: isO ? tab(mb.map((q) => q.v)) : [],
        moS: isO && mCan,
        moE: isO && mEnd,
        moN: String(ack + 1),
        md: s.md,
        setMd: (e) => set(Object.assign({}, clean, { md: e.target.value })),
        moGo: resume,
        mr: s.mr,
        mh: isO ? TL((s.mh.length > 5 ? ["Runs before these: " + (s.mh.length - 5) + "."] : []).concat(s.mh.slice(-5))) : [],
        rfT: yn_(s.rf),
        rfP: tf_(s.rf),
        rfO: s.rf,
        rfF: () => set({ rf: !s.rf }),
        rfl: isO
          ? TL(
              [
                gapT && gapT.failures.some((f) => f.code === "sink_gap")
                  ? "Starting at row " +
                    (mHeld + 51) +
                    ": refused " +
                    gapT.calls +
                    " times. " +
                    RR(mHeld + 1, mHeld + 50) +
                    " would be skipped."
                  : "Skipping rows: not possible now, because too few rows are left to skip a full batch.",
                cfT === "sink_conflict"
                  ? "A changed row 81: refused. The test system already holds another row 81, and nothing is overwritten."
                  : "",
                "A start below row 1 or after row " + N0(mAll) + ": refused before anything is sent.",
              ].filter(Boolean),
            )
          : [],
        who: s.who,
        setWho: (e) => {
          const w = e.target.value;
          if (w !== s.who)
            set(
              Object.assign({}, clean, FL0, {
                who: w,
                ata: false,
                pg: null,
                rx: false,
                log: [...(s.log || []), { t: "Acting as " + NM[w] + ".", w }],
              }),
            );
        },
        cond: s.cond,
        setCond: (e) => {
          const c = e.target.value;
          if (c === s.cond) return;
          const seen = s.mh.length > START().mh.length || s.at.some((a) => a.w === "PR" && a.t === CLK && a.o !== "revoked");
          A(
            "Demo condition: " + (c === "hold" ? "the rules for the export changed." : "access of the auditor is now " + cn[c] + "."),
            { cond: c, pg: null, rx: false, rvAt: seen ? CLK : "2026-12-15T10:30:00Z" },
            null,
          );
        },
        src: s.src,
        setSrc: (e) => {
          const c = e.target.value;
          if (c !== s.src) A("Demo condition: activity record, " + sn[c] + ".", { src: c }, null);
        },
        dm: s.dm,
        lateN: !s.late,
        evN: () => {
          if (isJ) return;
          A(
            "Demo condition: a new event arrived.",
            {
              ev: [...s.ev, [["owner", "schedule.opened", "schedule", "SCH-007", "recorded"], CLK]],
              dm:
                "A new event arrived. " +
                (isO
                  ? xi + " still has " + N0(n) + " rows and the same end fingerprint."
                  : "An export that is already made does not change."),
            },
            null,
          );
          foc("dm1557");
        },
        evL: () => {
          if (isJ || s.late) return;
          A(
            "Demo condition: a late event arrived, dated 14 Dec.",
            {
              late: true,
              ev: [...s.ev, [["reviewer", "review.decided", "review", "REV-0226", "recorded"], "2026-12-14T23:50:00Z"]],
              dm: "An event dated 14 Dec 2026, 23:50 UTC arrived late. It is not in an export that was already made, although its date fits. A new export that covers 14 Dec can include it.",
            },
            null,
          );
          foc("dm1557");
        },
        evO: () => {
          if (isJ) return;
          const o = {
              exportId: "EXP-0021",
              auditorId: "P. Renner",
              now: "2026-12-15T09:00:00Z",
              filter: AU.RANGE,
              grant: AU.GRANT,
              held: [AU.HELD],
            },
            f = AU.freeze([...H0, ...AU.history(7).map((q) => ({ ...q, organizationId: "other-demo" }))], o);
          A(
            "Demo condition: mixed in events of another organization.",
            {
              dm:
                "Test: seven events of another organization were mixed in and EXP-0021 was made again. " +
                (f.manifestDigest === X0.manifestDigest
                  ? "The fingerprint is the same, so none of them got in."
                  : "The fingerprint differs."),
            },
            null,
          );
          foc("dm1557");
        },
        log: (s.log || []).filter((l) => !l.w || l.w === s.who),
        logNone: !(s.log || []).filter((l) => !l.w || l.w === s.who).length,
        back: {
          next: this.back({}, "det1557"),
          empty: this.back({ fRo: "owner", fRe: "denied" }, "pv1557"),
          denied: this.back(
            {
              cond: "rev",
              pg: null,
              at: [...START().at, { x: "EXP-0021", w: "PR", t: CLK, k: "rd", o: "revoked" }],
              ev: [
                [READ0, T0R],
                [["auditor", "audit.export_read", "audit_export", "EXP-0021", "revoked"], CLK],
              ],
            },
            "ans1557",
          ),
          stale: this.back({ who: "AO", lv: true }, "src1557"),
          rec: this.back({ who: "AO", src: "miss" }, "src1557"),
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
