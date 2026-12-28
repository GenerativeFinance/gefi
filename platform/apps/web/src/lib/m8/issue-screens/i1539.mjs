// #1539 Read-only connector setup and reconciliation: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    ms = (t) => Date.parse(t);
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
  const hash = (s) => {
    let a = 0x811c9dc5,
      b = 0x1b873593;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ (c + i), 2246822519) >>> 0;
    }
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  };
  const fp = (v) => hash(canon(v));
  const NOW = "2026-12-15T11:00:00Z",
    CONNECTION = "CON-003",
    SCHEMA = "receivables-connector-v1",
    LIMIT = 500;
  const FIELDS = ["entry_id", "type", "date", "party", "invoice", "currency", "minor", "reverses"]; // [#1882] CONTRACT.fields

  const r = (no, revision, issued, posted, customer, amount, voided = "") => ({ no, revision, issued, posted, customer, amount, voided });
  const PAGES = [
    // through = every source change up to this time is on this page or an earlier one
    {
      n: 1,
      through: "2026-12-03T23:59:59Z",
      recs: [
        r("INV-1201", 1, "2026-12-01", "2026-12-01", "CUS-21", "1240.00"),
        r("INV-1202", 1, "2026-12-01", "2026-12-02", "CUS-22", "860.50"),
        r("INV-1203", 1, "2026-12-02", "2026-12-02", "CUS-23", "2315.00"),
        r("INV-1204", 1, "2026-12-03", "2026-12-03", "CUS-21", "475.25"),
      ],
    },
    {
      n: 2,
      through: "2026-12-06T23:59:59Z",
      recs: [
        r("INV-1205", 1, "2026-12-04", "2026-12-04", "CUS-24", "3080.00"),
        r("INV-1206", 1, "2026-12-04", "2026-12-04", "CUS-22", "640.00"),
        r("INV-1207", 1, "2026-12-04", "2026-12-04", "CUS-23", "1125.75"),
        r("INV-1208", 1, "2026-12-04", "2026-12-04", "CUS-21", "990.00"),
      ],
    },
    {
      n: 3,
      through: "2026-12-09T23:59:59Z",
      recs: [
        r("INV-1209", 1, "2026-12-07", "2026-12-08", "CUS-24", "1760.40"),
        r("INV-1210", 1, "2026-12-08", "2026-12-08", "CUS-22", "528.00"),
        r("INV-1211", 1, "2026-12-08", "2026-12-09", "CUS-23", "2050.00"),
        r("INV-1212", 1, "2026-12-09", "2026-12-09", "CUS-21", "315.10"),
      ],
    },
    {
      n: 4,
      through: "2026-12-11T23:59:59Z",
      recs: [
        r("INV-1213", 1, "2026-12-10", "2026-12-11", "CUS-24", "1430.00"),
        r("INV-1203", 2, "2026-12-02", "2026-12-10", "CUS-23", "2135.00"),
        r("INV-1206", 2, "", "", "", "", "2026-12-10T13:20:00Z"),
      ],
    },
    { n: 5, through: "2026-12-15T12:40:00Z", recs: [r("INV-1209", 2, "2026-12-07", "2026-12-15", "CUS-24", "1706.40")] },
  ]; // simulated, after the demo clock
  const f = (no, date, party, minor) => ({ entry_id: no, type: "invoice", date, party, invoice: no, currency: "USD", minor, reverses: "" });
  const F45 = [
    f("INV-1201", "2026-12-01", "CUS-21", 124000),
    f("INV-1202", "2026-12-01", "CUS-22", 86050),
    f("INV-1203", "2026-12-02", "CUS-23", 213500),
    f("INV-1204", "2026-12-03", "CUS-21", 47525),
    f("INV-1205", "2026-12-04", "CUS-24", 308000),
    f("INV-1207", "2026-12-04", "CUS-23", 112575),
    f("INV-1208", "2026-12-04", "CUS-21", 99000),
    f("INV-1209", "2026-12-07", "CUS-24", 176040),
    f("INV-1210", "2026-12-08", "CUS-22", 52800),
    f("INV-1211", "2026-12-08", "CUS-23", 205000),
    f("INV-1212", "2026-12-09", "CUS-21", 31510),
    f("INV-1213", "2026-12-10", "CUS-24", 143000),
  ];
  const FILES = { "FILE-0045": F45, "FILE-0046": F45.map((x) => (x.entry_id === "INV-1209" ? { ...x, minor: 170640 } : x)) };

  const LAYOUT = {
    1: ["invoice_no", "invoice_date", "customer_ref", "amount_due", "currency", "revision", "voided_at"],
    2: ["invoice_no", "issued_on", "posted_on", "customer_ref", "amount_due", "currency", "revision", "voided_at"],
  };
  const layoutChange = () => ({
    gone: LAYOUT[1].filter((x) => !LAYOUT[2].includes(x)),
    added: LAYOUT[2].filter((x) => !LAYOUT[1].includes(x)),
  });
  const sourceRow = (x, layout) => ({
    invoice_no: x.no,
    ...(layout === 1 ? { invoice_date: x.issued } : { issued_on: x.issued, posted_on: x.posted }),
    customer_ref: x.customer,
    amount_due: x.amount,
    currency: x.voided ? "" : "USD",
    revision: x.revision,
    voided_at: x.voided,
  });
  const realDate = (t) =>
    /^\d{4}-\d\d-\d\d$/.test(t) && !isNaN(ms(t + "T00:00:00Z")) && new Date(ms(t + "T00:00:00Z")).toISOString().slice(0, 10) === t;
  const toMinor = (t) => {
    const m = /^(\d{1,12})\.(\d\d)$/.exec(t);
    return m ? Number(m[1] + m[2]) : null;
  }; // exactly two decimals, never rounded
  function toBatch(page, layout, maps, sync) {
    const col = maps[layout],
      records = page.recs.map((x) => {
        const s = sourceRow(x, layout);
        if (s.voided_at) return { id: s.invoice_no, revision: s.revision, deleted: true, value: null };
        return {
          id: s.invoice_no,
          revision: s.revision,
          deleted: false,
          value: {
            entry_id: s.invoice_no,
            type: "invoice",
            date: realDate(s[col] || "") ? s[col] : null,
            party: s.customer_ref,
            invoice: s.invoice_no,
            currency: s.currency,
            minor: toMinor(s.amount_due),
            reverses: "",
          },
        };
      });
    return {
      connection: CONNECTION,
      schema: col && LAYOUT[layout].includes(col) ? SCHEMA : "source layout " + layout,
      sequence: page.n,
      batch_id: sync + "-P" + page.n,
      final: !!page.final,
      records,
    };
  }

  const newSync = (connection = CONNECTION, schema = SCHEMA) => ({
    connection,
    schema,
    active: true,
    watermark: 0,
    final: false,
    gaps: [],
    batches: {},
    records: {},
  });
  const BATCH = ["batch_id", "connection", "final", "records", "schema", "sequence"].join(),
    REC = ["deleted", "id", "revision", "value"].join(),
    VAL = [...FIELDS].sort().join();
  const keys = (o) => Object.keys(o).sort().join(),
    has = (o, k) => Object.prototype.hasOwnProperty.call(o, k),
    isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
  function stage(all, x) {
    if (!isObj(x) || keys(x) !== REC || !Number.isInteger(x.revision) || x.revision < 1) return "record_invalid";
    const v = x.value;
    if ((v === null) !== (x.deleted === true)) return "record_invalid";
    if (v !== null && (keys(v) !== VAL || v.entry_id !== x.id || !Number.isSafeInteger(v.minor) || v.minor < 0 || !realDate(v.date || "")))
      return "record_invalid"; // the date check is [demo]
    const old = has(all, x.id) ? all[x.id] : null;
    if (old && x.revision === old.revision && canon(x) !== canon(old)) return "record_conflict";
    if (!old || x.revision > old.revision) all[x.id] = x;
    return null;
  }
  function apply(sync, b) {
    // -> {sync, result} or {sync, refused}
    const no = (refused) => ({ sync, refused });
    if (!sync.active) return no("connection_removed");
    if (!isObj(b) || keys(b) !== BATCH || b.connection !== sync.connection) return no("batch_invalid");
    if (b.schema !== sync.schema) return no("schema_incompatible");
    if (!Array.isArray(b.records) || b.records.length > LIMIT) return no("batch_invalid");
    const seen = fp(b);
    if (has(sync.batches, b.batch_id)) return sync.batches[b.batch_id] === seen ? { sync, result: "duplicate" } : no("batch_conflict");
    if (!Number.isInteger(b.sequence) || b.sequence <= sync.watermark || sync.final) return no("batch_conflict");
    if (b.sequence !== sync.watermark + 1) {
      const g = [sync.watermark + 1, b.sequence - 1];
      return { sync: sync.gaps.some((x) => x[0] === g[0] && x[1] === g[1]) ? sync : { ...sync, gaps: [...sync.gaps, g] }, refused: "gap" };
    }
    const all = { ...sync.records };
    for (const x of b.records) {
      const bad = stage(all, x);
      if (bad) return no(bad);
    }
    return {
      sync: { ...sync, records: all, batches: { ...sync.batches, [b.batch_id]: seen }, watermark: b.sequence, final: b.final === true },
      result: "applied",
    };
  }
  const disconnect = (sync) => ({ ...sync, active: false });
  const rows = (sync) =>
    Object.keys(sync.records)
      .sort(cmp)
      .map((k) => sync.records[k].value)
      .filter((v) => v !== null);
  const openGaps = (sync) => sync.gaps.filter((g) => g[1] > sync.watermark); // a filled gap stays in sync.gaps
  const totals = (list) => ({ count: list.length, minor: list.reduce((a, x) => a + x.minor, 0) });
  function compare(sync, file) {
    const ours = new Map(rows(sync).map((x) => [x.entry_id, x])),
      theirs = new Map(file.map((x) => [x.entry_id, x])),
      diff = [];
    for (const k of [...new Set([...ours.keys(), ...theirs.keys()])].sort(cmp)) {
      const a = ours.get(k),
        b = theirs.get(k);
      if (!b) diff.push({ kind: "only_in_connector", id: k, connector: a, file: null });
      else if (!a) diff.push({ kind: "only_in_file", id: k, connector: null, file: b });
      else if (canon(a) !== canon(b))
        diff.push({ kind: "changed", id: k, connector: a, file: b, fields: FIELDS.filter((x) => a[x] !== b[x]) });
    }
    const problems = [
      ...(sync.final ? [] : ["incomplete"]),
      ...(sync.active ? [] : ["connection_removed"]),
      ...(openGaps(sync).length ? ["gap"] : []),
      ...(theirs.size !== file.length ? ["file_duplicate"] : []),
    ];
    const c = totals([...ours.values()]),
      t = totals([...theirs.values()]);
    return {
      usable: !diff.length && !problems.length,
      problems,
      differences: diff,
      matched: [...ours.keys()].filter((k) => theirs.has(k)).length - diff.filter((d) => d.kind === "changed").length,
      connector: c,
      file: t,
      difference: { count: c.count - t.count, minor: c.minor - t.minor },
      totalsEqual: c.count === t.count && c.minor === t.minor,
      fingerprint: fp({ schema: sync.schema, rows: rows(sync) }),
    };
  }

  const HISTORY = [
    ["2026-12-12T03:02:00Z", 1, 1],
    ["2026-12-12T03:06:00Z", 2, 1],
    ["2026-12-12T03:07:00Z", 0, 0],
    ["2026-12-12T03:10:00Z", 2, 1],
    ["2026-12-12T03:12:00Z", 4, 1],
    ["2026-12-12T03:14:00Z", 3, 2],
  ]; // time, page (0 = connection dropped), layout
  const START = {
    proposed: "issued_on",
    map: null,
    resumed: false,
    redo: null,
    late: 0,
    disconnected: false,
    file: "FILE-0045",
    admitted: [],
  };
  function read(st) {
    const log = [],
      pages = (last, k) => ({ ...PAGES[k - 1], final: k === last });
    let s = newSync(),
      no = 57,
      last = 4;
    const name = () => "SYNC-00" + no;
    const go = (at, k, layout, field) => {
      const x = apply(s, toBatch(pages(last, k), layout, { 1: "invoice_date", ...(field ? { 2: field } : {}) }, name()));
      s = x.sync;
      log.push({ at, sync: name(), page: k, layout, outcome: x.result || x.refused, applied: x.result === "applied" });
    };
    const again = (at, n) => {
      s = newSync();
      no += 1;
      last = n;
      for (let k = 1; k <= n; k++) go(at, k, 2, st.map);
    }; // a new reading starts at page 1
    for (const [at, k, layout] of HISTORY)
      if (k) go(at, k, layout, null);
      else log.push({ at, sync: name(), page: null, layout: null, outcome: "interrupted", applied: false });
    const first = st.redo || (st.resumed ? st.map : null);
    if (first) for (const k of [3, 4]) go(NOW, k, 2, first);
    if (st.redo && st.resumed) again(NOW, 4);
    if (st.late === 2 && st.resumed) again("2026-12-15T12:45:00Z", 5);
    if (st.disconnected) s = disconnect(s);
    return { sync: s, id: name(), last, log, cutoff: s.watermark ? PAGES[s.watermark - 1].through : null };
  }
  function board(st) {
    const x = read(st),
      c = compare(x.sync, FILES[st.file]),
      snapshot = st.late === 2 && st.resumed ? "SNAP-0082-v2" : "SNAP-0082-v1";
    const mine = st.admitted.find((a) => a.snapshot === snapshot && a.fingerprint === c.fingerprint);
    const status = st.disconnected
      ? "disconnected"
      : st.map && !st.resumed
        ? "ready_to_resume"
        : !x.sync.final
          ? "paused"
          : st.late === 1
            ? "stale"
            : c.differences.length || c.problems.length
              ? "differs"
              : mine
                ? "admitted"
                : "waiting";
    const cause =
      status !== "differs"
        ? null
        : c.differences.length && c.differences.every((d) => d.kind === "changed" && d.fields.join() === "date")
          ? "mapping"
          : "file"; // what to look at first
    return {
      ...x,
      compare: c,
      snapshot,
      status,
      cause,
      usable: status === "admitted",
      run2350: status === "admitted" && TERMS.uses.length ? "ready" : "blocked",
      kept: st.admitted.map((a) => a.snapshot),
    };
  }
  const ROLE = {
    "A. Okafor": ["approve_mapping", "withdraw_approval", "resume", "disconnect", "read_again", "compare"],
    "M. Haddad": ["admit", "compare"],
    "R. Lindqvist": ["propose_mapping", "compare"],
    "J. Park": [],
  };
  const WHO = {
    propose_mapping: "R. Lindqvist",
    approve_mapping: "A. Okafor",
    withdraw_approval: "A. Okafor",
    resume: "A. Okafor",
    disconnect: "A. Okafor",
    read_again: "A. Okafor",
    admit: "M. Haddad",
  };
  const WHEN = {
    propose_mapping: ["paused", "differs"],
    approve_mapping: ["paused", "differs"],
    withdraw_approval: ["ready_to_resume"],
    resume: ["ready_to_resume"],
    admit: ["waiting"],
    read_again: ["stale"],
    disconnect: ["paused", "ready_to_resume", "differs", "waiting", "admitted", "stale"],
  };
  const MAPPING = ["propose_mapping", "approve_mapping"];
  function can(person, action, st) {
    if (!(ROLE[person] || []).includes(action))
      return { refused: "not_allowed", ask: (ROLE[person] || []).length ? WHO[action] || null : null };
    const b = board(st);
    if (
      (WHEN[action] && !WHEN[action].includes(b.status)) ||
      (b.status === "differs" && MAPPING.includes(action) && b.cause !== "mapping") ||
      (action === "approve_mapping" && (!st.proposed || st.proposed === st.map))
    )
      return { refused: "not_now", status: b.status };
    return { ok: true };
  }

  const exportSnapshot = (sync) => canon({ schema: sync.schema, rows: rows(sync) });
  function readSnapshot(text, expected) {
    if (hash(text) !== expected) return { refused: "snapshot_changed" };
    const v = JSON.parse(text);
    return v.schema === SCHEMA ? { rows: v.rows } : { refused: "schema_incompatible" };
  }

  const IDENTITY = {
    id: "SVC-026",
    organisation: "Northwind Analytics (demo)",
    environment: "sandbox",
    dataset: "DS-082",
    rights: ["read_rows", "create_job", "read_result"],
    ends: "2027-03-31T23:59:59Z",
    revoked: false,
  };
  const TERMS = { dataset: "DS-082", uses: [] }; // no permitted use is recorded: a named use is refused, and a run is blocked (owner decision)
  function permit(who, want, now, terms = TERMS) {
    if (who.revoked) return { refused: "identity_revoked" };
    if (ms(now) >= ms(who.ends)) return { refused: "identity_expired" };
    for (const k of ["organisation", "environment", "dataset"]) if (want[k] !== who[k]) return { refused: k + "_not_covered" };
    if (!who.rights.includes(want.right)) return { refused: "right_not_covered" };
    if (want.right === "create_job" && !terms.uses.length) return { refused: "uses_not_recorded" };
    return want.use === undefined || terms.uses.includes(want.use) ? { ok: true } : { refused: "use_not_stated" };
  }
  const API = { version: "1", state: "draft", pageDefault: 25, pageMax: 50, retryLimit: 3, waitSeconds: [30, 120], noticeDays: 90 };
  function page(list, after, limit) {
    if (!Number.isInteger(limit) || limit < 1 || limit > API.pageMax) return { refused: "page_size_invalid" };
    const at = after === null ? -1 : list.findIndex((x) => x.entry_id === after);
    if (after !== null && at < 0) return { refused: "not_found" };
    const items = list.slice(at + 1, at + 1 + limit);
    return { items, next: at + 1 + items.length < list.length ? items[items.length - 1].entry_id : null };
  }
  function createJob(jobs, key, body) {
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) return { jobs, refused: "idempotency_key_required" };
    const old = jobs.find((j) => j.key === key);
    if (old) return old.input === fp(body) ? { jobs, job: old, replayed: true } : { jobs, refused: "idempotency_conflict" };
    const job = { id: "JOB-" + String(201 + jobs.length).padStart(4, "0"), key, input: fp(body) };
    return { jobs: [...jobs, job], job, replayed: false };
  }
  const endDate = (announced, days = API.noticeDays) => new Date(ms(announced + "T00:00:00Z") + days * 864e5).toISOString().slice(0, 10);
  const versionState = (ends, day) => (ends === null ? "current" : day < ends ? "ending" : "ended"); // refused from the end date on
  function client(st, who = IDENTITY, now = NOW, limit = 5, terms = TERMS) {
    const b = board(st),
      steps = [],
      want = (right) => ({ organisation: IDENTITY.organisation, environment: "sandbox", dataset: "DS-082", right }),
      add = (step, outcome, detail) => {
        steps.push({ step, outcome, detail });
      };
    const stop = (step, why) => {
      add(step, "refused", why);
      return { steps, done: false };
    };
    let p = permit(who, want("read_rows"), now);
    if (p.refused) return stop("identity", p.refused);
    add("identity", "accepted", who.id);
    if (!b.usable) return stop("snapshot", "snapshot_not_usable");
    add("snapshot", "accepted", b.snapshot);
    const list = rows(b.sync),
      got = [];
    let after = null;
    do {
      const g = page(list, after, limit);
      if (g.refused) return stop("rows", g.refused);
      got.push(...g.items);
      add("rows", "ok", { got: g.items.length, total: got.length, next: g.next });
      after = g.next;
    } while (after !== null);
    p = permit(who, want("create_job"), now, terms);
    if (p.refused) return stop("job", p.refused);
    const body = { snapshot: b.snapshot, fingerprint: b.compare.fingerprint, kind: "reconciliation summary" },
      one = createJob([], "recon-0082-1", body);
    add("job", "created", one.job.id);
    const two = createJob(one.jobs, "recon-0082-1", body);
    add("job again", two.replayed ? "same job" : "error", two.job.id);
    const three = createJob(two.jobs, "recon-0082-1", { ...body, kind: "other" });
    add("same key, other content", "refused", three.refused);
    const w = retry(["busy", "ok"]);
    add("progress", w.delivered ? "finished" : "failed", w.attempts);
    p = permit(who, want("read_result"), now);
    if (p.refused) return stop("result", p.refused);
    add("result", "ok", totals(got));
    const same = fp({ schema: SCHEMA, rows: got }) === b.compare.fingerprint;
    add("compare", same ? "identical" : "different", b.compare.fingerprint);
    return { steps, done: same, jobs: three.jobs.length };
  }

  const sign = (key, id, reference, expires_at) => {
    const body = { id, reference, expires_at };
    return { body, signature: fp({ key, body }) };
  }; // stands in for a real signature
  function receive(seen, key, m, now) {
    if (fp({ key, body: m.body }) !== m.signature) return { seen, refused: "signature_invalid" };
    if (ms(now) >= ms(m.body.expires_at)) return { seen, refused: "notification_expired" };
    if (has(seen, m.body.id))
      return canon(seen[m.body.id]) === canon(m.body) ? { seen, result: "duplicate" } : { seen, refused: "notification_conflict" };
    return { seen: { ...seen, [m.body.id]: m.body }, result: "received" };
  }
  function retry(outcomes, limit = API.retryLimit) {
    const attempts = [];
    for (const o of outcomes.slice(0, limit)) {
      attempts.push(o);
      if (o === "ok") return { delivered: true, attempts };
    }
    return { delivered: false, attempts };
  }
  const usd = (c) => {
    const a = Math.abs(c),
      w = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return "USD " + (c < 0 ? "\u2212" : "") + w + "." + String(a % 100).padStart(2, "0");
  };
  return {
    NOW,
    CONNECTION,
    SCHEMA,
    LIMIT,
    FIELDS,
    PAGES,
    FILES,
    LAYOUT,
    layoutChange,
    sourceRow,
    realDate,
    toMinor,
    toBatch,
    newSync,
    apply,
    disconnect,
    rows,
    openGaps,
    totals,
    compare,
    HISTORY,
    START,
    read,
    board,
    can,
    exportSnapshot,
    readSnapshot,
    IDENTITY,
    permit,
    API,
    page,
    createJob,
    endDate,
    versionState,
    client,
    sign,
    receive,
    retry,
    usd,
    fp,
    hash,
    canon,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v }));
const PP = { ao: "A. Okafor", rl: "R. Lindqvist", mh: "M. Haddad", jp: "J. Park" },
  AMB = "var(--wa)",
  BLU = "var(--prit)",
  GRY = "var(--mu)",
  FGC = "var(--tx)",
  LIN = "var(--control-border)";
const DAY = (d) => +d.slice(8, 10) + " " + MO[+d.slice(5, 7) - 1] + " " + d.slice(0, 4),
  DT = (t) => DAY(t) + ", " + t.slice(11, 16) + " UTC",
  DS = (t) => +t.slice(8, 10) + " " + MO[+t.slice(5, 7) - 1] + ", " + t.slice(11, 16);
const U = R.usd,
  U0 = (c) => U(c).replace("USD ", ""),
  DF = (c) => (c > 0 ? "+" + U0(c) : U0(c)),
  PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  dot = (t) => (/[.?!]$/.test(t) ? t : t + ".");
const FW_ = { issued_on: "Issued on", posted_on: "Posted on" },
  FM = { issued_on: "the day written on the invoice", posted_on: "the day the source entered it in its books" };
const CAN = (w, a, st) => R.can(PP[w], a, st);
// the one reading of where things stand: the number of the next step, and who takes it
const TRM = "Permitted uses, retention and outside sharing of DS-082 are not recorded yet (#1537).";
// one sentence about the missing permitted use, for the contract, the practice reader and RUN-2350
const USE =
  "No permitted use of DS-082 is recorded, so a run on it is blocked. A use that is not stated is refused too (#1537). What to record for DS-082 is still open.";
// the step after the acceptance: this page cannot take it
const USES = ["The permitted uses of DS-082 are recorded.", null, "uses"];
// the approved field that really produced the rows shown; a newer approved field may not have read anything yet
const USED = (st) => (st.resumed ? st.map : st.redo);
// facts that stay true whatever the status is: a correction not read again, and rows with another invoice date than the file
const O9 = R.toMinor(R.PAGES[2].recs[0].amount),
  N9 = R.toMinor(R.PAGES[4].recs[0].amount);
const ACC = (st, b) => st.admitted.some((a) => a.snapshot === b.snapshot && a.fingerprint === b.compare.fingerprint);
const FACT = (st, b) => ({
  late: st.late === 1,
  again: st.late === 2,
  kept: ACC(st, b),
  dates: b.compare.differences.filter((d) => d.kind === "changed" && d.fields.includes("date")).length,
});
const STEP = (st) => {
  const b = R.board(st),
    L = st.late > 0,
    ap = CAN("ao", "approve_mapping", st).ok;
  const re = !!st.redo || (b.status === "differs" && b.cause === "mapping");
  const L0 = [
    ["R. Lindqvist proposes " + (re ? "another" : "a") + " field for the invoice date.", "rl", "propose"],
    ["A. Okafor approves the mapping.", "ao", "approve"],
    [re ? "A. Okafor reads again from page 1." : "A. Okafor resumes the reading.", "ao", "resume"],
    ["M. Haddad accepts the rows, once all match.", "mh", "admit"],
    USES,
  ];
  const L1 = [
    ["The source corrects INV-1209.", null, "late"],
    ["A. Okafor reads again from page 1.", "ao", "again"],
    ["The institution writes a newer file.", null, "file"],
    ["M. Haddad accepts the new rows, once all match.", "mh", "admit"],
    USES,
  ];
  const i =
      b.status === "disconnected"
        ? -1
        : b.status === "admitted"
          ? 4
          : b.status === "waiting"
            ? 3
            : L
              ? b.status === "stale"
                ? 1
                : 2
              : b.status === "ready_to_resume"
                ? 2
                : ap
                  ? 1
                  : 0,
    list = L ? L1 : L0;
  return { b, i, list, at: i >= 0 ? list[i] : null };
};
const NX = (st) => {
  const q = STEP(st);
  return q.at
    ? "Next: " + q.at[0].replace(/^The /, "the ") + (q.i === 4 ? " Until then RUN-2350 stays blocked." : "")
    : "Way on: the file route (#1536, proposed), or a new connection, approved and read from page 1.";
};
// steps after the demo clock are simulated and never dated before the event they follow
const WHEN_ = (st) => "15 Dec, after " + (st.file === "FILE-0046" ? "13:00" : st.late === 2 ? "12:45" : st.late === 1 ? "12:40" : "11:00");
const CAUSE = (b) =>
  b.cause === "mapping"
    ? "The totals agree to the cent, but " +
      PL(b.compare.differences.length, "row has", "rows have") +
      " another invoice date than the file."
    : PL(b.compare.differences.length, "row differs", "rows differ") + ". " + "The file is older than the reading.";
const HEAD = (st) => {
  const b = R.board(st),
    c = b.compare,
    k = st.admitted.length,
    fa = FACT(st, b);
  return {
    paused: () => [
      "No. " + c.connector.count + " invoices are read and the file has " + c.file.count + ".",
      "The source renamed its invoice date field, so page 3 of 4 was refused on 12 Dec 2026 and the reading paused.",
    ],
    ready_to_resume: () =>
      st.redo
        ? [
            "Not yet. The new mapping is approved, but nothing is read again.",
            "The rows below still carry the wrong dates of “" + FW_[st.redo] + "”.",
          ]
        : [
            "Not yet. The mapping is approved, but the reading has not resumed.",
            c.connector.count + " invoices are read and the file has " + c.file.count + ".",
          ],
    differs: () => [
      "No. " + CAUSE(b),
      b.cause === "mapping"
        ? "“Posted on” was used as the invoice date. Equal counts and equal money did not show it. Only the row by row comparison did."
        : "FILE-0045 was written on 12 Dec 2026. The correction came on 15 Dec 2026, 12:40 UTC.",
    ],
    waiting: () => [
      "Not yet. All " + c.matched + " rows match, but nobody has accepted them.",
      "Matching rows are not enough. A second person has to accept exactly these rows.",
    ],
    admitted: () => [
      "Not yet. All " + c.matched + " rows match, and M. Haddad accepted them, but no permitted use is recorded.",
      "A run on DS-082 is blocked until its permitted uses are recorded. " +
        TRM +
        " The dataset page in GeFi today accepts only snapshots with one row.",
    ],
    stale: () => [
      "No longer. The source corrected INV-1209 after the acceptance.",
      "SNAP-0082-v1 stays right for what was known up to 11 Dec 2026 and stays readable. New use stops until the source is read again.",
    ],
    disconnected: () => [
      "No. CON-003 is disconnected, so new use stops.",
      (fa.late
        ? "INV-1209 was corrected to " + U(N9) + " on 15 Dec 2026, 12:40 UTC, and never read again. "
        : fa.again
          ? (fa.kept
              ? b.snapshot + " holds the correction of INV-1209 to " + U(N9) + ". "
              : "INV-1209 was corrected to " +
                U(N9) +
                " on 15 Dec 2026, 12:40 UTC, and read again as " +
                b.id +
                ", but those rows were never accepted as " +
                b.snapshot +
                ". ") +
            "SNAP-0082-v1 keeps " +
            U(O9) +
            ". "
          : "") +
        (fa.dates ? PL(fa.dates, "row still has", "rows still have") + " a wrong invoice date, taken from “" + FW_[USED(st)] + "”. " : "") +
        (k
          ? LST(st.admitted.map((a) => a.snapshot)) + (k > 1 ? " stay" : " stays") + " readable."
          : "The " + c.connector.count + " invoices read so far stay readable, but they never became a snapshot."),
    ],
  }[b.status]();
};
const KIND = (d) =>
  d.kind === "only_in_file" ? "file" : d.kind === "only_in_connector" ? "conn" : d.fields.includes("minor") ? "minor" : "other";
const NRD = (off) => (off ? "Never read" : "Not read yet");
const WHAT = (d, fin, off) =>
  d.kind === "only_in_file"
    ? fin
      ? "Only in the file"
      : "Only in the file. " + NRD(off)
    : d.kind === "only_in_connector"
      ? "Only in the connection"
      : d.fields
          .map((f) =>
            f === "minor"
              ? "Amount"
              : f === "date"
                ? "Invoice date: " + DAY(d.connector.date) + " here, " + DAY(d.file.date) + " in the file"
                : "Other field",
          )
          .join(". ");
const OUTC = {
  applied: (x) => "Page " + x.page + " read and counted.",
  interrupted: () => "The connection dropped between two pages. Nothing was lost.",
  duplicate: (x) => "Page " + x.page + " came again with the same content. Counted once.",
  gap: () => "Page 4 came before page 3. Not used. Missing page 3 recorded.",
  schema_incompatible: (x) => "Page " + x.page + " came in a new layout. Refused, and the reading paused.",
};
const PWORD = {
  applied: "Read and counted",
  duplicate: "Read, came twice, counted once",
  gap: "Came too early, not used",
  schema_incompatible: "Refused: new layout",
};
const BASEL = [
  ["2026-12-10T09:00:00Z", "A. Okafor chose CON-003."],
  ["2026-12-10T15:00:00Z", "A. Okafor approved mapping 1 (invoice_date), proposed by R. Lindqvist."],
  ["2026-12-12T03:00:00Z", "Reading SYNC-0057 started."],
  ...R.board(R.START).log.map((x) => [x.at, OUTC[x.outcome](x)]),
  ["2026-12-12T08:00:00Z", "The institution wrote FILE-0045, with invoices of 1 to 11 Dec 2026."],
  ["2026-12-14T10:00:00Z", "R. Lindqvist proposed mapping 2: use “Issued on”."],
].sort((a, b) => (a[0] < b[0] ? -1 : 1));
const FULL = R.board({ ...R.START, map: "issued_on", resumed: true }).sync,
  F45 = R.FILES["FILE-0045"];
const EQT = {
  dates: () => [R.board({ ...R.START, map: "posted_on", resumed: true }).sync, F45],
  swap: () => [
    FULL,
    F45.map((x) =>
      x.entry_id === "INV-1201" ? { ...x, minor: F45[1].minor } : x.entry_id === "INV-1202" ? { ...x, minor: F45[0].minor } : x,
    ),
  ],
  cent: () => [FULL, F45.map((x) => (x.entry_id === "INV-1212" ? { ...x, minor: x.minor + 1 } : x))],
  twice: () => [FULL, [...F45, F45[0]]],
  none: () => [R.newSync(), F45],
};
// the file as it really is: every row counted and added, also a repeated one
const EQR = (k) => {
  const [sy, f] = EQT[k](),
    x = R.compare(sy, f),
    t = R.totals(f),
    c = x.connector;
  return {
    ...x,
    file: t,
    difference: { count: c.count - t.count, minor: c.minor - t.minor },
    totalsEqual: c.count === t.count && c.minor === t.minor,
    rep: f.filter((r, i) => f.findIndex((y) => y.entry_id === r.entry_id) < i),
  };
};
const EQN = [
  ["dates", "Wrong date field"],
  ["swap", "Two amounts swapped"],
  ["cent", "One cent more in the file"],
  ["twice", "A row twice in the file"],
  ["none", "Nothing read yet"],
];
// one page tried against a reading that holds page 1
const PRT = (k) => {
  const pg = (n, l, mp) => R.toBatch({ ...R.PAGES[n - 1], final: n === 4 }, l || 1, mp || { 1: "invoice_date" }, "SYNC-0057"),
    s1 = R.apply(R.newSync(), pg(1)).sync,
    p2 = pg(2),
    v = (o) => ({ ...p2, records: [{ ...p2.records[0], value: { ...p2.records[0].value, ...o } }] }),
    r1 = pg(1).records[0];
  const [sy, b, w] = {
    again: () => [s1, pg(1), "The content is the same, so it counts once."],
    other: () => [s1, { ...pg(1), records: [] }, "A page that is already read cannot come back with other content."],
    early: () => [s1, pg(3), "Page 2 is recorded as missing. Page 3 has to come again after it."],
    layout: () => [s1, pg(2, 2), "The reading pauses until a mapping is approved."],
    conn: () => [s1, { ...p2, connection: "CON-004" }, "It belongs to another connection."],
    big: () => [s1, { ...p2, records: Array(R.LIMIT + 1).fill(p2.records[0]) }, "A page holds at most " + R.LIMIT + " rows."],
    neg: () => [s1, v({ minor: -500 }), "Nothing of that page is kept."],
    day: () => [s1, v({ date: "2026-02-30" }), "That day does not exist. Nothing of that page is kept."],
    same: () => [
      s1,
      { ...p2, records: [{ ...r1, value: { ...r1.value, minor: 1 } }] },
      "A changed amount needs the next correction number.",
    ],
    last: () => [FULL, { ...pg(1), sequence: 5, batch_id: "SYNC-0057-P5" }, "A later correction needs a new reading from page 1."],
    off: () => [R.disconnect(s1), p2, "The connection is gone."],
  }[k]();
  const x = R.apply(sy, b);
  return (x.result === "duplicate" ? "Ignored. " : x.result ? "Read. " : x.refused === "gap" ? "Not used. " : "Refused. ") + w;
};
const LMT = (k) => {
  const I = R.IDENTITY,
    w = { organisation: I.organisation, environment: "sandbox", dataset: "DS-082", right: "read_rows" },
    c = {
      ok: [{}, {}],
      prod: [{}, { environment: "production" }],
      org: [{}, { organisation: "Other" }],
      ds: [{}, { dataset: "DS-031" }],
      write: [{}, { right: "write_source" }],
      rev: [{ revoked: true }, {}],
      use: [{}, { use: "bank_report" }],
      sec: [{}, {}, "2027-03-31T23:59:58Z"],
      end: [{}, {}, "2027-03-31T23:59:59Z"],
    }[k],
    x = R.permit({ ...I, ...c[0] }, { ...w, ...c[1] }, c[2] || R.NOW);
  return x.ok
    ? "Reading rows is allowed by these limits, once the snapshot is accepted. " + USE
    : "Refused. " +
        {
          identity_revoked: "The right was withdrawn.",
          identity_expired: "The right ends at this moment: 31 Mar 2027, 23:59:59 UTC.",
          organisation_not_covered: "Only Northwind Analytics (demo) is covered.",
          environment_not_covered: "Only the sandbox is covered.",
          dataset_not_covered: "Only DS-082 is covered. DS-031 has its own terms (#1537).",
          right_not_covered: "It may read rows, create a job and read its result. It may not write.",
          use_not_stated:
            "A report to a bank is an outside use. Outside sharing of DS-082 is not recorded, and a use that is not stated is refused (#1537).",
        }[x.refused];
};
const NTF = ["NTF-0061", "SNAP-0082-v1", "2026-12-16T12:00:00Z"];
const NTS = () => {
  const K_ = "demo key",
    E_ = NTF[2],
    n = R.sign(K_, ...NTF),
    a = R.receive({}, K_, n, "2026-12-15T12:00:00Z"),
    q = (s, m, t, k2) => {
      const x = R.receive(s, k2 || K_, m, t);
      return x.result === "received"
        ? "Received"
        : x.result === "duplicate"
          ? "Already received, counted once"
          : "Refused: " +
            {
              signature_invalid: "the check on origin fails",
              notification_expired: "it has ended",
              notification_conflict: "the number is used for something else",
            }[x.refused];
    };
  const r1 = R.retry(["timeout", "ok"]),
    r2 = R.retry(["timeout", "timeout", "timeout", "ok"]),
    pw = R.permit({ ...R.IDENTITY, revoked: true }, {}, R.NOW);
  return [
    ["First time, 15 Dec 2026, 12:00 UTC", q({}, n, "2026-12-15T12:00:00Z")],
    ["The same one again", q(a.seen, n, "2026-12-15T12:05:00Z")],
    ["16 Dec 2026, 11:59:59 UTC", q({}, n, "2026-12-16T11:59:59Z")],
    ["16 Dec 2026, 12:00:00 UTC", q({}, n, E_)],
    ["Again, after the end", q(a.seen, n, "2026-12-16T12:00:01Z")],
    ["With the reference altered to SNAP-0082-v2", q({}, { ...n, body: { ...n.body, reference: "SNAP-0082-v2" } }, R.NOW)],
    ["From an unknown origin", q({}, n, R.NOW, "other")],
    ["Same number, sent for SNAP-0082-v2", q(a.seen, R.sign(K_, "NTF-0061", "SNAP-0082-v2", E_), "2026-12-15T12:10:00Z")],
    [
      "A good notice, but the right to read was withdrawn",
      q({}, n, "2026-12-15T12:00:00Z") + (pw.refused ? ", but the data are refused" : ""),
    ],
    ["One timeout, then it works", r1.delivered ? "Delivered at try " + r1.attempts.length : "Not delivered"],
    [
      "Three timeouts",
      r2.delivered ? "Delivered" : "Not delivered after " + r2.attempts.length + " tries, shown to A. Okafor. No fourth try",
    ],
  ];
};
const REC_ = (st, by, why) => {
  const b = R.board(st);
  return {
    snapshot: b.snapshot,
    fingerprint: b.compare.fingerprint,
    text: R.exportSnapshot(b.sync),
    file: st.file,
    cutoff: b.cutoff,
    sync: b.id,
    map: st.map,
    when: WHEN_(st),
    by,
    why,
  };
};
const ST0 = () => ({ ...R.START, admitted: [] }),
  ST1 = () => ({ ...ST0(), map: "issued_on", resumed: true }),
  ST2 = () => ({ ...ST1(), admitted: [REC_(ST1(), "M. Haddad", "All rows match the file")] });
const HX = (n) => [
  { d: "15 Dec, after 11:00", t: "A. Okafor approved mapping 2 (“Issued on”). Reason: It is the day written on the invoice." },
  { d: "15 Dec, after 11:00", t: "A. Okafor resumed SYNC-0057. Pages 3 and 4 were read, and missing page 3 was filled." },
  ...(n > 1
    ? [
        { d: "15 Dec, after 11:00", t: "M. Haddad accepted SNAP-0082-v1. Reason: All rows match the file." },
        {
          d: "15 Dec, 12:40",
          t:
            "The source corrected INV-1209 from " +
            U(R.toMinor(R.PAGES[2].recs[0].amount)) +
            " to " +
            U(R.toMinor(R.PAGES[4].recs[0].amount)) +
            ".",
        },
      ]
    : []),
];
const F0 = () => ({ ra: "", rm: "", rd: "", fd: "", dcq: false, err: {}, mg: {} });

const START = () =>
  Object.assign(
    {
      who: "ao",
      R: ST0(),
      mn: 2,
      ma: 0,
      pm: 0,
      hist: [],
      emp: false,
      flt: "diff",
      iv: "INV-1203",
      te: "dates",
      pr: "again",
      lm: "ok",
      am: "1240.00",
      kp: "",
      cp: "same",
      cl: "ok",
      op: {},
      log: [],
    },
    F0(),
  );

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
    const st = s.R,
      jp = s.who === "jp",
      shut = jp || s.tab === "denied",
      emp = !jp && s.emp === true,
      pv = !jp && s.emp === "pv",
      ok = !jp && !s.emp,
      nm = PP[s.who],
      err = s.err || {},
      mg = s.mg || {};
    const Q = STEP(st),
      b = Q.b,
      c = b.compare,
      fin = b.sync.final,
      off = b.status === "disconnected",
      hd = HEAD(st),
      fa = FACT(st, b);
    const say_ = (at) => (mg.at === at ? mg.t : "");
    const tell = (at, id, t) => {
      set({ err: {}, mg: { at, t } });
      foc(id + "1539");
    };
    const bad = (k, t, id) => {
      set({ err: { [k]: t }, mg: {} });
      foc((id || k) + "1539");
    };
    const ed = (k) => (e) => set({ [k]: e.target.value, mg: {}, err: err[k] ? {} : err });
    // every action asks the same rule first; a refusal changes nothing but its message
    const no = (a, at, id) => {
      if (this.state.R !== st) return true;
      const x = CAN(s.who, a, st);
      if (x.ok) return false;
      tell(
        at,
        id,
        (x.refused === "not_allowed"
          ? x.ask
            ? "Only " + x.ask + " can do this."
            : "You cannot do this."
          : "This is not possible now. " + NX(st)) + " Nothing changed.",
      );
      return true;
    };
    const step = (at, id, nst, h, msg, o, d) => {
      act(
        nm + " " + h,
        Object.assign({ R: nst, hist: [...s.hist, { d: d || WHEN_(nst), t: nm + " " + h }], err: {}, mg: { at, t: msg } }, o || {}),
      );
      foc(id + "1539");
    };
    const event = (at, id, nst, d, h, msg) => {
      if (this.state.R !== st) return;
      act(h + " (rehearsed)", { R: nst, hist: [...s.hist, { d, t: h }], err: {}, mg: { at, t: msg } });
      foc(id + "1539");
    };
    const ask = (w, t, id) =>
      !w || w === s.who
        ? { no: false, yes: true, t: "", b: "", sw: () => {} }
        : {
            no: true,
            yes: false,
            t,
            b: "Continue as " + PP[w] + " (demo)",
            sw: () => {
              set(Object.assign(F0(), { who: w }));
              foc(id + "1539");
            },
          };
    const togg = (k, t) => {
      const o = !!s.op[k];
      return { o, p: o ? "true" : "false", t: (o ? "Hide " : "Show ") + t, f: () => set({ op: { ...s.op, [k]: !o } }) };
    };
    // ---- rows
    const file = R.FILES[st.file],
      ours = R.rows(b.sync),
      ids = [...new Set([...ours, ...file].map((x) => x.entry_id))].sort(),
      dif = Object.fromEntries(c.differences.map((d) => [d.id, d])),
      nd = c.differences.length;
    const all = ids
      .map((id) => {
        const a = ours.find((x) => x.entry_id === id),
          f = file.find((x) => x.entry_id === id),
          d = dif[id];
        return {
          d,
          a: id,
          b: a ? U0(a.minor) : fin ? "Not there" : NRD(off),
          c: f ? U0(f.minor) : "Not in the file",
          dd: (a ? a.minor : 0) - (f ? f.minor : 0),
          e: d ? WHAT(d, fin, off) : "Matches",
        };
      })
      .map((r) => ({ d: DF(r.dd), a: r.a, b: r.b, c: r.c, e: r.e, x: !!r.d, col: r.d ? AMB : FGC }));
    const shown = s.flt === "all" ? all : all.filter((r) => r.x),
      rows = shown.length
        ? [
            ...shown,
            {
              a: "All rows",
              b: U0(c.connector.minor),
              c: U0(c.file.minor),
              d: DF(c.difference.minor),
              e: PL(c.matched, "row matches", "rows match") + ", " + PL(nd, "differs", "differ"),
              col: FGC,
            },
          ]
        : [];
    const grp = { minor: [0, 0], other: [0, 0], conn: [0, 0], file: [0, 0] };
    c.differences.forEach((d) => {
      const g = grp[KIND(d)];
      g[0] += 1;
      g[1] += (d.connector ? d.connector.minor : 0) - (d.file ? d.file.minor : 0);
    });
    const eqP = [
      grp.minor[0] ? "another amount in " + PL(grp.minor[0], "row") + " (" + DF(grp.minor[1]) + ")" : "",
      grp.conn[0] ? PL(grp.conn[0], "row") + " only in the connection (" + DF(grp.conn[1]) + ")" : "",
      grp.file[0] ? PL(grp.file[0], "row") + " only in the file (" + DF(grp.file[1]) + ")" : "",
    ].filter(Boolean);
    const dm = c.difference.minor,
      eqT =
        (dm
          ? "The connection is " + U(Math.abs(dm)) + (dm < 0 ? " below" : " above") + " the file. It is made of " + LST(eqP) + "."
          : "The totals are equal: " +
            U(c.connector.minor) +
            " and " +
            PL(c.connector.count, "invoice") +
            " on both sides." +
            (nd ? " That does not help, because " + PL(nd, "row differs", "rows differ") + "." : "")) +
        " Difference always means connection minus file." +
        (fin
          ? ""
          : " Why INV-1203 and INV-1206 differ " +
            (off ? "stays unknown, because pages 3 and 4 were never read." : "is not known until every page is read."));
    const lastOf = (n) => {
      const l = b.log.filter((x) => x.sync === b.id && x.page === n);
      return l.some((x) => x.outcome === "duplicate")
        ? "duplicate"
        : l.some((x) => x.applied)
          ? "applied"
          : l.length
            ? l[l.length - 1].outcome
            : "";
    };
    const pgs = Array.from({ length: b.last }, (_, i) => {
      const o = lastOf(i + 1),
        y = o === "applied" || o === "duplicate";
      return {
        a: "Page " + (i + 1) + (y ? ", up to " + (i === 4 ? DS(R.PAGES[i].through) : DAY(R.PAGES[i].through).slice(0, -5)) : ""),
        b: PWORD[o] || "Not read yet",
        c: y ? BLU : AMB,
      };
    });
    // ---- one invoice
    const ia = ours.find((x) => x.entry_id === s.iv),
      fi = file.find((x) => x.entry_id === s.iv),
      rec = b.sync.records[s.iv],
      gone = rec && rec.deleted,
      ivd = dif[s.iv],
      fv = (x, k, f) =>
        !x
          ? f
            ? "Not in the file"
            : fin || gone
              ? "Not there"
              : NRD(off)
          : k === "minor"
            ? U(x.minor)
            : k === "date"
              ? DAY(x.date)
              : x[k];
    const ivT =
      !ia && !fi
        ? s.iv + " was removed at the source on 10 Dec 2026, 13:20 UTC. It is in neither list, so there is nothing to compare."
        : ivd
          ? s.iv +
            " does not match. " +
            (ivd.kind === "changed"
              ? "What differs: " +
                LST(ivd.fields.map((f) => (f === "minor" ? "the amount" : f === "date" ? "the invoice date" : "another field"))) +
                "."
              : dot(WHAT(ivd, fin, off)))
          : s.iv + " matches in every field.";
    const ivs = [
      ["Invoice date", "date"],
      ["Amount", "minor"],
      ["Currency", "currency"],
      ["Customer reference", "party"],
    ]
      .map(([a, k]) => ({ a, b: fv(ia, k), c: fv(fi, k, 1), col: ia && fi && ia[k] !== fi[k] ? AMB : FGC }))
      .concat([{ a: "Correction number", b: rec ? String(rec.revision) : fv(null), c: "Not in the file", col: FGC }]);
    // ---- mapping
    const canA = CAN("ao", "approve_mapping", st).ok,
      canR = CAN("ao", "resume", st).ok,
      canP = CAN("rl", "propose_mapping", st).ok,
      wrong = b.status === "differs" && b.cause === "mapping";
    const fd = s.fd || (canA ? st.proposed : "");
    const mpD = kv([
      ["Issued on", "issued_on: " + FM.issued_on],
      ["Posted on", "posted_on: " + FM.posted_on],
      ...(st.redo && !st.resumed ? [["Used for these rows", "Mapping " + s.pm + ", “" + FW_[st.redo] + "”"]] : []),
      ...(st.map
        ? [
            [
              st.resumed ? "Approved" : off ? "Approved, never used" : "Approved, not used yet",
              "Mapping " + s.ma + ", “" + FW_[st.map] + "”, proposed by R. Lindqvist, approved by A. Okafor",
            ],
          ]
        : []),
      ...(canA
        ? [["Proposed", "Mapping " + s.mn + ", “" + FW_[st.proposed] + "”, by R. Lindqvist" + (s.mn === 2 ? " on 14 Dec 2026" : "")]]
        : []),
      ...(canA && st.proposed === "posted_on"
        ? [["Check first", "“Posted on” is a real date, but it has another meaning than the invoice date"]]
        : []),
      ...(s.why ? [["Returned", "“" + s.why + "”"]] : []),
    ]);
    const prGo = () => {
      if (no("propose_mapping", "B", "mb")) return;
      if (!s.fd && !canA) {
        bad("fd", "Choose one of the two fields.", "fg");
        return;
      }
      if (fd === st.proposed && canA) {
        tell("B", "mb", "“" + FW_[fd] + "” is already the proposal that waits for A. Okafor. Nothing changed.");
        return;
      }
      if (fd === st.map) {
        tell("B", "mb", "“" + FW_[fd] + "” is the approved field now, and it gives wrong dates. Choose the other one. Nothing changed.");
        return;
      }
      const n = s.mn + 1;
      step(
        "B",
        "mb",
        { ...st, proposed: fd },
        "proposed mapping " + n + ": use “" + FW_[fd] + "”.",
        "Mapping " +
          n +
          " waits for A. Okafor." +
          (canA ? " Mapping " + s.mn + " is replaced and can no longer be approved." : "") +
          " You cannot approve your own proposal.",
        { mn: n, fd: "", why: "" },
      );
    };
    const apGo = () => {
      if (no("approve_mapping", "B", "mb")) return;
      if (!s.ra.trim()) {
        bad("ra", "Give a reason. It is kept with the decision.");
        return;
      }
      step(
        "B",
        "mb",
        { ...st, redo: wrong ? st.map : st.redo, map: st.proposed, resumed: false },
        "approved mapping " + s.mn + " (“" + FW_[st.proposed] + "”). Reason: " + dot(s.ra.trim()),
        "Mapping " + s.mn + " is approved. Nothing is read yet. Next: " + (wrong ? "read again from page 1." : "resume the reading."),
        { ma: s.mn, pm: s.ma, ra: "", fd: "" },
      );
    };
    const wdGo = () => {
      if (no("withdraw_approval", "B", "mb")) return;
      if (!s.ra.trim()) {
        bad("rw", "Give a reason. It is kept with the decision.");
        return;
      }
      step(
        "B",
        "mb",
        { ...st, map: st.redo, redo: null, resumed: !!st.redo },
        "withdrew the approval of mapping " + s.ma + ". Reason: " + dot(s.ra.trim()),
        "The approval of mapping " +
          s.ma +
          " is withdrawn before anything was read with it. Return it, or R. Lindqvist changes the proposal.",
        { ma: s.pm, pm: 0, ra: "", fd: "" },
      );
    };
    const rtGo = () => {
      if (no("approve_mapping", "B", "mb")) return;
      if (!s.ra.trim()) {
        bad("ra", "Say what has to change. R. Lindqvist sees this reason.");
        return;
      }
      step(
        "B",
        "mb",
        { ...st, proposed: wrong ? st.map : null },
        "returned mapping " + s.mn + ". Reason: " + dot(s.ra.trim()),
        "Mapping " + s.mn + " is returned. R. Lindqvist proposes a field again.",
        { why: s.ra.trim(), ra: "", fd: "" },
      );
    };
    const rsGo = () => {
      if (no("resume", "B", "mb")) return;
      const n = { ...st, resumed: true },
        x = STEP(n),
        y = x.b.compare;
      step(
        "B",
        "mb",
        n,
        st.redo
          ? "read again from page 1 as " + x.b.id + "."
          : "resumed " + x.b.id + ". Pages 3 and 4 were read, and missing page 3 was filled.",
        (st.redo
          ? "All 4 pages are read again as " + x.b.id + "."
          : "Pages 3 and 4 are read. INV-1203 was corrected and INV-1206 was removed at the source.") +
          " " +
          y.matched +
          " of " +
          y.file.count +
          " rows match. " +
          NX(n),
      );
    };
    const g0 = b.sync.gaps.length,
      go_ = R.openGaps(b.sync).length,
      gpT = go_
        ? "Missing page 3: recorded 12 Dec 2026, 03:12 UTC, " + (off ? "and never filled." : "and still open.")
        : g0
          ? "Missing page 3: recorded 12 Dec 2026, 03:12 UTC, filled 15 Dec 2026 (simulated). The record stays."
          : "Reading " + b.id + " has no missing page. The missing page 3 of SYNC-0057 stays in this history.";
    const bdT = off
      ? "CON-003 is disconnected, so no reading can go on." +
        (fa.dates ? " “" + FW_[USED(st)] + "” gave wrong dates, and they stay wrong." : "")
      : b.status === "paused"
        ? canA
          ? "A renamed date field stopped it. A. Okafor approves the mapping that R. Lindqvist proposed."
          : "A renamed date field stopped it. R. Lindqvist proposes a mapping first."
        : canR
          ? "Mapping " + s.ma + " is approved. A. Okafor " + (st.redo ? "reads again from page 1." : "resumes at page 3.")
          : wrong
            ? canA
              ? "“" + FW_[st.map] + "” gives wrong dates. A. Okafor decides on the replacement."
              : "“" + FW_[st.map] + "” gives wrong dates. R. Lindqvist proposes the other one."
            : "The reading is complete with mapping " + s.ma + ", “" + FW_[st.map] + "”.";
    // ---- acceptance
    const canM = CAN("mh", "admit", st).ok,
      acGo = () => {
        if (no("admit", "A", "ma")) return;
        if (!s.rm.trim()) {
          bad("rm", "Give a reason. It is kept with the snapshot.");
          return;
        }
        const why = s.rm.trim(),
          r = REC_(st, "M. Haddad", why);
        step(
          "A",
          "ma",
          { ...st, admitted: [...st.admitted, r] },
          "accepted " + b.snapshot + ". Reason: " + dot(why),
          b.snapshot +
            " is accepted: " +
            PL(c.matched, "row") +
            ", " +
            U(c.connector.minor) +
            ". That answers completeness and matching only. RUN-2350 stays blocked until the permitted uses of DS-082 are recorded.",
          { rm: "" },
        );
      };
    // ---- totals test
    const e = EQR(s.te),
      en = e.differences.length,
      nr = s.te === "none",
      teT = nr
        ? "No data is not zero. Nothing can be used."
        : e.rep.length
          ? "The file is refused because a row is repeated. Its total is " + U(-e.difference.minor) + " too high."
          : e.totalsEqual
            ? "No. Both sides show " + U(e.file.minor) + ", and the data are still wrong."
            : "No. The difference is only " + U(e.difference.minor) + ", and the data are still refused.";
    const teD = kv([
      ["Connection", nr ? "No data" : PL(e.connector.count, "invoice") + ", " + U(e.connector.minor)],
      ["File", (e.rep.length ? PL(e.file.count, "row") : PL(e.file.count, "invoice")) + ", " + U(e.file.minor)],
      ["Difference", nr ? "Not known" : U(e.difference.minor)],
      [
        "Rows that match",
        nr
          ? "Not known"
          : e.matched + " of " + e.file.count + (e.rep.length ? ". The second " + e.rep[0].entry_id + " has no partner" : ""),
      ],
    ]);
    const teL = nr
      ? "The connection has not delivered a page, so no total and no difference is shown."
      : e.rep.length
        ? e.rep[0].entry_id +
          " (" +
          U(e.rep[0].minor) +
          ") is twice in the file. A file with a repeated row is refused, whatever the totals say."
        : PL(en, "row differs", "rows differ") +
          ": " +
          e.differences
            .map(
              (d) =>
                d.id +
                (d.fields.includes("date")
                  ? " (" + DAY(d.connector.date).slice(0, -5) + ", file " + DAY(d.file.date).slice(0, -5) + ")"
                  : " (" + U0(d.connector.minor) + ", file " + U0(d.file.minor) + ")"),
            )
            .join("; ") +
          ".";
    // ---- fields
    const fldR = [
      ["invoice_no", "Invoice number", "Identifies the row. Never used again for another invoice"],
      [
        pv
          ? "invoice_date"
          : "invoice_date until 12 Dec, then " +
            (USED(st) || (st.map ? st.map + ", approved but " + (off ? "never used" : "not used yet") : "not decided")),
        "Invoice date",
        "A calendar day, kept as written. No time zone",
      ],
      ["customer_ref", "Customer reference", "Reference only. Names are not read"],
      ["amount_due, currency", "Amount and currency", "USD only, exactly two decimals, never rounded"],
      ["revision", "Correction number", "Same invoice, next number. The highest wins"],
      ["voided_at", "Removed at the source", "UTC. The invoice leaves the list, the record stays"],
    ].map(([a, b_, c_]) => ({ a, b: b_, c: c_ }));
    const am = R.toMinor(String(s.am).trim()),
      amT =
        am === null
          ? "Refused. Write digits, a point and exactly two decimals, such as 1240.00. No sign, comma or blank."
          : "Read as " + U(am) + ".";
    // ---- corrections
    const first = (id) => R.PAGES[0].recs.concat(R.PAGES[1].recs, R.PAGES[2].recs).find((x) => x.no === id),
      crs = Object.values(b.sync.records)
        .filter((x) => x.revision > 1)
        .map((x) => {
          const a = R.toMinor(first(x.id).amount);
          return {
            a: x.id,
            b: U0(a),
            c: x.deleted ? "Removed at the source" : U0(x.value.minor),
            d: DF((x.deleted ? 0 : x.value.minor) - a),
          };
        })
        .sort((x, y) => (x.a < y.a ? -1 : 1));
    const n9 = N9,
      o9 = O9,
      adm = b.status === "admitted",
      v2 = st.late === 2;
    const coT = off
      ? fa.late
        ? "INV-1209 went from " + U(o9) + " to " + U(n9) + ", " + U(n9 - o9) + ". It was never read again."
        : fa.again
          ? "INV-1209 went from " +
            U(o9) +
            " to " +
            U(n9) +
            ", " +
            U(n9 - o9) +
            ". " +
            (fa.kept ? "The correction is in " + b.snapshot + "." : "It was read again, but never accepted.")
          : "GeFi would not learn of it. A disconnected source reports nothing."
      : b.status === "stale"
        ? "INV-1209 went from " + U(o9) + " to " + U(n9) + ", " + U(n9 - o9) + ". New use stops."
        : v2
          ? adm
            ? "The correction is read, matched and accepted."
            : b.status === "waiting"
              ? "The correction is read and matches the new file. M. Haddad has not accepted it."
              : "The correction is read, but the file does not have it yet."
          : adm
            ? "New use would stop until the source is read again."
            : "The accepted snapshot would stay as it is, and new use would stop.";
    const coP = off
      ? fa.late
        ? "Reported 15 Dec 2026, 12:40 UTC (simulated), before the disconnect. SNAP-0082-v1 still holds the earlier amount."
        : fa.again
          ? "SNAP-0082-v1 keeps " +
            U(o9) +
            "." +
            (fa.kept
              ? " Both snapshots stay readable."
              : " " + b.snapshot + " does not exist. " + st.file + (nd ? " still has the earlier amount." : " has the corrected amount."))
          : st.admitted.length
            ? "Snapshots accepted before stay readable."
            : "No snapshot was accepted."
      : b.status === "stale"
        ? "Reported 15 Dec 2026, 12:40 UTC (simulated). A finished reading takes no more pages, so a new reading starts at page 1."
        : v2 && b.status === "differs"
          ? "Next: the institution writes a newer file. Until then the row for INV-1209 differs by " + U(n9 - o9) + "."
          : v2
            ? "SNAP-0082-v1 is not changed. The new rows " + (adm ? "are" : "would become") + " SNAP-0082-v2."
            : adm
              ? "This rehearsal corrects one invoice after the acceptance."
              : "A correction keeps the invoice number and takes the next correction number. The rehearsal can start after M. Haddad accepts SNAP-0082-v1.";
    const rgGo = () => {
      if (no("read_again", "E", "me")) return;
      const n = { ...st, late: 2 },
        x = R.board(n);
      step(
        "E",
        "me",
        n,
        "read again from page 1 as " + x.id + ".",
        "All 5 pages are read as " +
          x.id +
          ". " +
          x.compare.matched +
          " of " +
          x.compare.file.count +
          " rows match " +
          st.file +
          ". " +
          NX(n),
        {},
        "15 Dec, 12:45",
      );
    };
    const kps = st.admitted
      .slice()
      .reverse()
      .map((a) => {
        const id = "k" + a.snapshot.slice(-2) + "1539",
          v = R.readSnapshot(a.text, a.fingerprint).rows,
          cur = adm && a.snapshot === b.snapshot,
          t = R.totals(v);
        return {
          ...ex(id, s.kp, id),
          t: a.snapshot,
          s: "Accepted by " + a.by + ", " + a.when + " UTC (simulated)",
          st: cur ? "Current, no run allowed yet" : "Readable, no new use",
          col: cur ? BLU : AMB,
          tog: () => set({ kp: s.kp === id ? "" : id }),
          d: kv([
            ["Content", PL(t.count, "invoice") + ", " + U(t.minor)],
            ["Reliable up to", DT(a.cutoff)],
            ["Matched with", a.file + ", every row"],
            ["Reading", a.sync + ", invoice date from “" + FW_[a.map] + "”"],
            ["Reason", a.why],
            ...(st.late && a.snapshot === "SNAP-0082-v1"
              ? [["Corrected later", "INV-1209 is " + U(n9) + " at the source since 15 Dec 2026, 12:40 UTC. This snapshot keeps " + U(o9)]]
              : []),
            ["Content label", a.fingerprint],
          ]),
          l: "Rows: " + v.map((x) => x.entry_id + " " + U0(x.minor)).join("; ") + ".",
        };
      });
    const ka = st.admitted[st.admitted.length - 1],
      cpx = ka
        ? {
            same: ka.text,
            digit: ka.text.replace(/"minor":(\d*)(\d)/, (q, x, y) => '"minor":' + x + ((+y + 1) % 10)),
            space: ka.text + " ",
          }[s.cp]
        : "",
      cpr = ka ? R.readSnapshot(cpx, ka.fingerprint) : null;
    const cpT = !ka
      ? ""
      : cpr.rows
        ? "Read back identical: " +
          PL(cpr.rows.length, "row") +
          ", " +
          U(R.totals(cpr.rows).minor) +
          ", " +
          ka.text.length.toLocaleString("en-US") +
          " characters. The copy stays inside the organisation."
        : "Refused. The content is not the same as " + ka.snapshot + ", so nothing is loaded.";
    // ---- runs
    const r5 = [
      "Blocked",
      off
        ? "The connection is gone"
        : b.status === "stale"
          ? "A correction came after the acceptance"
          : b.status === "waiting"
            ? "M. Haddad has not accepted the rows"
            : b.status === "admitted"
              ? "The rows match and are accepted, but no permitted use of DS-082 is recorded"
              : "The rows do not match the file yet",
    ];
    const runs = [
      {
        a: "RUN-2350, draft, PRJ-026.",
        s: r5[0],
        d: dot(r5[1]),
        c: AMB,
        col: AMB,
      },
      ...["RUN-2291", "RUN-2292"].map((a) => ({
        a: a + ", PRJ-014.",
        s: "Not affected",
        d: "Another project. It never reads this connection.",
        c: LIN,
        col: FGC,
      })),
    ];
    const LI = (a) => a.map(([t, x]) => ({ t, c: x || LIN })),
      kpN = st.admitted.length ? LST(st.admitted.map((a) => a.snapshot)) : "";
    const dcGo = () => {
        if (no("disconnect", "D", "md")) return;
        if (!s.rd.trim()) {
          bad("rd", "Give a reason. It is kept with the decision.");
          return;
        }
        step(
          "D",
          "md",
          { ...st, disconnected: true },
          "disconnected CON-003. Reason: " + dot(s.rd.trim()),
          "CON-003 is disconnected. Nothing was deleted. " +
            (kpN
              ? kpN + (st.admitted.length > 1 ? " stay" : " stays") + " readable, but no new use is possible."
              : "The rows read so far stay readable."),
          F0OUT,
        );
      },
      F0OUT = { rd: "", dcq: false, ra: "", rm: "", fd: "" };
    // ---- practice reader
    const cx = R.client(
        st,
        s.cl === "rev" ? { ...R.IDENTITY, revoked: true } : undefined,
        undefined,
        undefined,
        s.cl === "uses" ? { uses: ["reconciliation"] } : undefined,
      ),
      clS = cx.steps.map((x) => {
        const y = x.detail;
        return {
          c: x.outcome === "refused" && x.step !== "same key, other content" ? AMB : BLU,
          t:
            x.step === "identity"
              ? x.outcome === "accepted"
                ? "Reader SVC-026 is accepted."
                : "Stopped. The right of SVC-026 was withdrawn."
              : x.step === "snapshot"
                ? x.outcome === "accepted"
                  ? b.snapshot + " is accepted and current."
                  : "Stopped. " + hd[0].replace(/^(No longer|Not yet|No)\. /, "")
                : x.step === "rows"
                  ? "Read " + PL(y.got, "row") + ", " + y.total + " so far."
                  : x.step === "job"
                    ? x.outcome === "refused"
                      ? "Stopped. No permitted use of DS-082 is recorded, so no job is created."
                      : y + " is created."
                    : x.step === "job again"
                      ? "The same request again gives " + y + ". Still " + PL(cx.jobs, "job") + "."
                      : x.step === "same key, other content"
                        ? "The same key with other content is refused."
                        : x.step === "progress"
                          ? "The job is busy, then finished."
                          : x.step === "result"
                            ? "Result: " + PL(y.count, "invoice") + ", " + U(y.minor) + "."
                            : "Content label " + (x.outcome === "identical" ? "is identical: " : "differs: ") + y + ".",
        };
      });
    const A_ = R.API,
      ed_ = R.endDate("2027-01-15"),
      lastD = new Date(Date.parse(ed_) - 864e5).toISOString().slice(0, 10);
    const aM = ask(
      "mh",
      PP.ao === nm
        ? "Only M. Haddad can accept. You approved the mapping, so you cannot."
        : "Only M. Haddad can accept. You proposed the mapping, so you cannot.",
      "rm",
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
        ok,
        shut: jp,
        emp,
        noS: !jp,
        is: jp ? { primary: s.tab === "primary", denied: s.tab !== "primary" } : base.is,
        pv,
        dY: ok || pv,
        trm: TRM + " " + (pv ? "This page would answer" : "This page answers") + " completeness and matching only.",
        hdP: !shut && s.tab !== "loading",
        crumb: shut
          ? "Data"
          : "Data / Register a dataset / " + (emp || pv || s.tab === "empty" ? "Connection" : "Connection CON-003 (proposed)"),
        h1T: shut ? "Data" : "Connect a read-only receivables source",
        h1P: shut
          ? ""
          : "Compare what a demo connection reads with the institution’s own file, row by row, before anything may use it. The demo clock is 15 Dec 2026, 11:00 UTC. All data is fictional.",
        k1: PL(c.connector.count, "invoice"),
        k1s: U(c.connector.minor) + ". " + (fin ? "All " + b.last + " pages" : "Pages 1 and 2 of 4, incomplete"),
        k2: PL(c.file.count, "invoice"),
        k2s: U(c.file.minor) + ". " + st.file,
        k3: c.matched + " of " + c.file.count,
        k3s: nd
          ? nd + " of " + all.length + " compared rows " + (nd === 1 ? "differs" : "differ")
          : fa.late
            ? "Equal to the file. INV-1209 changed later"
            : off && !fa.kept
              ? "Every row is equal, but never accepted"
              : "Every row is equal",
        k4: DAY(b.cutoff),
        k4s:
          b.cutoff.slice(11, 16) +
          " UTC, end of page " +
          b.sync.watermark +
          (fa.late ? ". INV-1209 changed since" : fa.again ? ", with the INV-1209 correction" : fa.dates ? ". Its dates are wrong" : ""),
        snap: b.snapshot,
        hT: hd[0],
        hP:
          hd[1] +
          " " +
          NX(st) +
          (st.admitted.some((a) => a.snapshot === b.snapshot) || off
            ? ""
            : " These rows would become " + b.snapshot + " of dataset DS-082."),
        pgs,
        flt: [
          ch(s.flt === "diff", "Rows that differ: " + nd, () => set({ flt: "diff" })),
          ch(s.flt === "all", "All rows: " + all.length, () => set({ flt: "all" })),
        ],
        rows,
        rowY: rows.length > 0,
        rowN: rows.length ? "" : "No row differs, so this list is empty. Choose “All rows” to see all " + all.length + ".",
        tbC: "Connection against " + st.file + ", in USD",
        eqT,
        stps: off
          ? LI([["Nothing more happens on this connection."]]).map((x) => ({ ...x, s: "" }))
          : Q.list.map(([t], i) => ({ t, s: i < Q.i ? "Done" : i === Q.i ? "Next" : "Later", c: i < Q.i ? BLU : i === Q.i ? AMB : GRY })),
        acO: canM,
        acP:
          "It covers exactly these " +
          c.connector.count +
          " rows, content label " +
          c.fingerprint.slice(0, 8) +
          ". Other rows would need a new acceptance. RUN-2350 also needs recorded uses of DS-082.",
        acB: "Accept as " + b.snapshot + " (simulated)",
        aM,
        acGo,
        rm: s.rm,
        setRm: ed("rm"),
        mA: say_("A"),
        tIV: togg("iv", "one invoice, field by field"),
        iv: s.iv,
        setIv: (e) => set({ iv: e.target.value }),
        ivT,
        ivY: !!(ia || fi),
        ivC: s.iv + " on both sides",
        ivs,
        bdT,
        tl: [
          ...BASEL.map(([d, t]) => ({ d: DS(d), t, c: /Refused|Not used|dropped|again/.test(t) ? AMB : LIN })),
          ...s.hist.map((x) => ({ d: x.d + " (simulated)", t: x.t, c: BLU })),
        ],
        gpT,
        mpH: off
          ? "Field mapping, as it was"
          : canA
            ? "Mapping " + s.mn + " waits for a decision"
            : canR
              ? "Mapping " + s.ma + " is approved"
              : canP
                ? "A mapping is needed"
                : "Mapping " + s.ma + " is in use",
        mpD,
        mpA: canA && s.who !== "rl",
        mpR: canR,
        mpN: canP && !canA && s.who !== "rl",
        mpF: canP && s.who === "rl",
        aP: ask("ao", "Only A. Okafor can approve it. R. Lindqvist proposed it, and you review the rows later.", "ra"),
        aR: ask("ao", "Only A. Okafor can " + (st.redo ? "start the new reading." : "resume."), "bd"),
        aN: ask("rl", "Only R. Lindqvist proposes a mapping.", "bd"),
        rsB: st.redo ? "Read again from page 1 (simulated)" : "Resume from page 3 (simulated)",
        fds: ["issued_on", "posted_on"].map((f) => ch(fd === f, "Use “" + FW_[f] + "”", () => set({ fd: f, err: {}, mg: {} }))),
        prB: canA ? "Change the proposal (simulated)" : "Propose this field (simulated)",
        prGo,
        apGo,
        rtGo,
        rsGo,
        wdGo,
        ra: s.ra,
        setRa: ed("ra"),
        setRw: (e) => set({ ra: e.target.value, mg: {}, err: err.rw ? {} : err }),
        err,
        mB: say_("B"),
        tPR: togg("pr", "what happens to a faulty page"),
        pr: s.pr,
        setPr: (e) => set({ pr: e.target.value }),
        prT: "Test: " + PRT(s.pr).charAt(0).toLowerCase() + PRT(s.pr).slice(1),
        teT,
        teD,
        teL,
        tes: EQN.map(([k, t]) => ch(s.te === k, t, () => set({ te: k }))),
        fldR,
        tWY: togg("wy", pv ? "the scope and limits" : "why it was chosen and its limits"),
        tLM: togg("lm", "who may read the result"),
        tAM: togg("am", "an amount test"),
        lm: s.lm,
        setLm: (e) => set({ lm: e.target.value }),
        lmT: LMT(s.lm),
        am: s.am,
        setAm: (e) => set({ am: e.target.value }),
        amT,
        wyD: kv(
          [
            [
              "Why chosen",
              "Receivables decide when customer cash arrives. The source can write the same period to a file, so every row can be checked. Read-only access is enough.",
            ],
            ["Chosen by", "A. Okafor, 10 Dec 2026, 09:00 UTC. A demo choice: no design partner has chosen a connection yet"],
            ["Scope", "PRJ-026, Northwind Field Services Ltd (demo), sandbox only, invoices of 1 to 11 Dec 2026, no opening balance"],
            ["Source terms", TRM],
            ["Permissions", "Read only. A. Okafor manages it"],
            ["Type", "Always “invoice”. Nothing in this example cancels another entry"],
            ["Limits", "At most " + R.LIMIT + " rows a page, in page order"],
            ["Credential", "None exists, and none can be entered here"],
          ].filter((x) => !pv || !["Why chosen", "Chosen by"].includes(x[0])),
        ),
        coT,
        coP,
        crY: crs.length > 0,
        crs,
        coA: adm && st.late === 0,
        coB: CAN("ao", "read_again", st).ok,
        coC: b.status === "differs" && st.late === 2,
        coGo: () =>
          event(
            "E",
            "me",
            { ...st, late: 1 },
            "15 Dec, 12:40",
            "The source corrected INV-1209 from " + U(o9) + " to " + U(n9) + ".",
            "INV-1209 is corrected at the source. " + NX({ ...st, late: 1 }),
          ),
        flGo: () =>
          event(
            "E",
            "me",
            { ...st, file: "FILE-0046" },
            "15 Dec, 13:00",
            "The institution wrote FILE-0046.",
            "FILE-0046 is here. " +
              R.board({ ...st, file: "FILE-0046" }).compare.matched +
              " rows match. " +
              NX({ ...st, file: "FILE-0046" }),
          ),
        aG: ask("ao", "Only A. Okafor can read the source again.", "co"),
        rgGo,
        mE: say_("E"),
        kpY: kps.length > 0,
        kps,
        tCP: togg("cp", "the stored copy check"),
        cps: [
          ["same", "Unchanged"],
          ["digit", "One digit changed"],
          ["space", "One space added"],
        ].map(([k, t]) => ch(s.cp === k, t, () => set({ cp: k }))),
        cpT,
        rnT: "Only RUN-2350. It is blocked.",
        runs,
        dcT: off
          ? "CON-003 is disconnected. History stays, new use has stopped."
          : "History would stay. New use would stop, and RUN-2350 would stay blocked.",
        keH: off ? "Kept" : "Would be kept",
        spH: off ? "Stopped" : "Would stop",
        kes: LI([
          [PL(c.connector.count, "invoice") + " read, and the history of decisions"],
          [kpN ? kpN + ", readable with every row" : "No snapshot exists yet, so none is kept"],
          ["For the life of the project plus 90 days, or until a deletion request. Decided by the owner on 23 Dec 2026 (#1257), not built, not reviewed by counsel"],
        ]),
        sps: LI([
          ["Reading from the source"],
          ["New use of its data, also of a complete reading"],
          ["Access of GeFi to the source. No real credential exists"],
        ]),
        dcY: !off,
        aD: ask("ao", "Only A. Okafor can disconnect.", "dc"),
        dcN: !s.dcq,
        dcC: s.dcq,
        dcOp: () => {
          if (no("disconnect", "D", "md")) return;
          set({ dcq: true, mg: {}, err: {} });
          foc("dq1539");
        },
        dcCl: () => {
          set({ dcq: false, rd: "", err: {}, mg: {} });
          foc("dc1539");
        },
        dcGo,
        rd: s.rd,
        setRd: ed("rd"),
        mD: say_("D"),
        tCT: togg("ct", "the draft contract"),
        tNT: togg("nt", "the notification design"),
        ctD: kv([
          ["Requests", "Read rows, create a job, read its result"],
          [
            "Row fields",
            "Eight: row number, type, invoice date (calendar day), customer reference, invoice number, currency (USD), amount (whole US cents), and the entry it cancels (always empty here)",
          ],
          [
            "References",
            "Dataset DS-082, snapshot number with content label, and job number. A report reference is still missing from this draft",
          ],
          [
            "Refusals",
            "Right withdrawn, ended or not covered; a job on a dataset without recorded uses; a named use that is not recorded; snapshot not usable; page size outside 1 to " +
              A_.pageMax +
              "; unknown starting invoice; same key with other content",
          ],
          ["Permitted use", USE],
          ["Pages", A_.pageDefault + " rows, at most " + A_.pageMax + ". The next page starts after the last invoice number"],
          [
            "Try again",
            "Only when busy or timed out: at most " +
              A_.retryLimit +
              " tries, after " +
              A_.waitSeconds.join(" and ") +
              " seconds. Never after a refusal",
          ],
          ["Same request twice", "Each request carries its own key. Same key and same content gives the same job, never a second one"],
          ["Reader", "SVC-026: sandbox and DS-082 only, ends 31 Mar 2027, 23:59:59 UTC"],
          [
            "End of a version",
            "At least " +
              A_.noticeDays +
              " days after notice. Announced on 15 Jan 2027, it would work to " +
              DAY(lastD) +
              " and be refused from " +
              DAY(ed_) +
              ". Version 1 has no end date",
          ],
        ]),
        cls: [
          ["ok", "Right is valid"],
          ["rev", "Right is withdrawn"],
          ["uses", "What if a permitted use were recorded"],
        ].map(([k, t]) => ch(s.cl === k, t, () => set({ cl: k }))),
        clS,
        use: USE,
        clT: cx.done
          ? "Practice only: the reader got the same rows as the accepted snapshot."
          : cx.steps.some((x) => x.step === "rows")
            ? "Practice only: the reader got the rows, but no job and no result."
            : "Practice only: the reader got no rows.",
        ntD: kv([
          ["Recipient", "One address of Northwind Analytics (demo). None is set up"],
          ["Purpose", "Say that a snapshot was accepted, or that its use has stopped"],
          ["Fields", "Its number, the snapshot number and the end time. No rows, amounts, counts or customers"],
          ["Example", NTF[0] + ", " + NTF[1] + ", ends " + DT(NTF[2])],
          ["Location", "Not decided (#1520)"],
          ["Kept", "Receipt numbers, at least until the end time"],
          ["Withdrawal", "Disconnect, or remove the recipient"],
          ["Receipt", "Recorded once for each number"],
          ["Ends", "24 hours after it is written"],
          ["Tries", "At most " + A_.retryLimit + ", after " + A_.waitSeconds.join(" and ") + " seconds"],
          ["Origin", "The design asks for a signature. None is made here"],
          ["Available", "No"],
        ]),
        nts: NTS().map(([a, b_]) => ({ a, b: b_ })),
        emGo: () => {
          set({ emp: "pv" });
          foc("pv1539");
        },
        pvGo: () => {
          set({ emp: false, op: {} });
          foc("hd1539");
        },
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who) set(Object.assign(F0(), { who: e.target.value }));
        },
        back: {
          next: this.back({ who: "mh", R: ST1(), ma: 2, hist: HX(1) }, "hd1539"),
          empty: this.back({ emp: true }, "em1539"),
          denied: this.back({ who: "jp" }, "dn1539"),
          stale: this.back({ R: { ...ST2(), late: 1 }, ma: 2, hist: HX(3) }, "co1539"),
          rec: this.back({}, "lg1539"),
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
