// #1527 Service operations report: delivery and cost per result: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const R = (() => {
  const at = (day, hm) => Date.UTC(2026, 11, day, ...hm.split(":").map(Number)),
    NOW = at(15, "11:00"),
    READ = at(15, "10:00");
  const WINDOW = { from: at(7, "00:00"), until: at(14, "00:00") },
    WINDOW51 = { from: at(14, "00:00"), until: at(21, "00:00") };
  const GROUPS = ["ORG-A", "ORG-B", "ORG-C", "ORG-D"],
    GROUP_NAME = {
      "ORG-A": "Test organisation A",
      "ORG-B": "Test organisation B",
      "ORG-C": "Test organisation C",
      "ORG-D": "Test organisation D",
    };
  const CURRENCIES = ["EUR", "USD"],
    ALLOWANCE = { USD: "4000", EUR: "1000" };
  const OBJECTIVE = {
    journey: "demo-backtest",
    cohort: "COH-W50",
    revision: 1,
    deadlineSeconds: 600,
    acceptanceRule: "published_receipt",
    target: 9000,
  };
  const OBJECTIVE2 = { ...OBJECTIVE, cohort: "COH-W51", revision: 2, deadlineSeconds: 300 };
  const PER_DAY = [14, 14, 14, 15, 15, 14, 14],
    TRACES_LOST = [at(10, "14:00"), at(10, "15:30")],
    ENTRIES_LOST = [at(11, "08:30"), at(11, "11:30")];
  const SECOND_TRY = [455, 655, 480, 430, 700, 520, 645, 560, 600, 720, 470, 540, 690, 505, 625, 585, 450, 810, 530, 610];
  const FIRST = { USD: 15, EUR: 15 },
    GOOD = { USD: 28, EUR: 26 };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const fp = (v) => {
    let a = 0x811c9dc5,
      b = 0x1234567;
    for (const c of JSON.stringify(v)) {
      a = Math.imul(a ^ c.charCodeAt(0), 16777619);
      b = Math.imul(b ^ c.charCodeAt(0), 2246822519) ^ (b >>> 13);
    }
    return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
  };
  const entry = (stage, t, revision, reason) => ({ stage, at: t, reason: reason || null, revision });
  function week() {
    const out = [];
    let n = 0;
    PER_DAY.forEach((count, d) => {
      for (let k = 0; k < count; k++, n++) {
        const admitted = at(7 + d, "08:45") + k * 1800e3,
          retried = n % 5 === 0,
          currency = n % 4 === 3 ? "EUR" : "USD",
          queue = n === 36 ? 500 : 10 + ((n * 7) % 50),
          s = (x) => admitted + x * 1000;
        const end = retried ? SECOND_TRY[n / 5] : queue + 60 + ((n * 37) % 180),
          steps = [
            ["queued", 0],
            ["preparing", queue],
          ];
        if (retried) steps.push(["queued", queue + 320, "lease_expired"], ["preparing", queue + 330]);
        steps.push(["evaluating", end - 20], ["publishing", end - 5], ["completed", end]);
        out.push({
          id: "OP-" + String(n + 1).padStart(3, "0"),
          group: GROUPS[n % 4],
          day: 7 + d,
          admittedAt: admitted,
          frozen: { objective: OBJECTIVE, admittedAt: admitted, deadline: s(OBJECTIVE.deadlineSeconds) },
          events: steps.map(([stage, x, reason], r) => entry(stage, s(x), r, reason)),
          revision: steps.length - 1,
          attempts: retried ? 2 : 1,
          starts: retried ? [s(queue), s(queue + 330)] : [s(queue)],
          receiptPresent: true,
          customerCancelled: false,
          cost: { currency, minor: String(GOOD[currency] + (retried ? FIRST[currency] : 0)) },
        });
      }
    });
    return out;
  }
  const lost = (range, t) => t >= range[0] && t < range[1];
  const copy = (ops) => ops.map((o) => ({ ...o, events: o.events.filter((e) => !lost(ENTRIES_LOST, e.at)) }));
  const tracesOf = (ops) => {
    const starts = ops.flatMap((o) => o.starts);
    return { expected: starts.length, received: starts.filter((t) => !lost(TRACES_LOST, t)).length };
  };
  const DONE = ["completed", "failed", "canceled"];
  function outcomeOf(o, asOf) {
    const deadline = o.frozen ? o.frozen.deadline : null;
    if (deadline === null) return { outcome: "unknown", reason: "objective_missing" };
    if (o.events.length !== o.revision + 1 || o.events.some((e, n) => e.revision !== n))
      return { outcome: "unknown", reason: "events_missing" };
    const end = o.events.find((e) => DONE.includes(e.stage)),
      cancel = o.events.find((e) => e.stage === "cancel_requested" || e.stage === "canceled");
    if (o.customerCancelled && cancel && cancel.at < deadline && (!end || end.revision >= cancel.revision))
      return { outcome: "excluded", reason: "customer_cancelled" };
    if (!end)
      return asOf >= deadline
        ? { outcome: "overdue", reason: "stuck_in_" + o.events[o.events.length - 1].stage }
        : { outcome: "open", reason: "not_due" };
    if (end.stage !== "completed") return { outcome: "failed", reason: end.reason || end.stage };
    if (end.at > deadline) return { outcome: "late", reason: "completed_late" };
    return o.receiptPresent ? { outcome: "on_time", reason: "accepted" } : { outcome: "unknown", reason: "receipt_missing" };
  }
  const tally = (a) => {
    const r = {};
    for (const x of [...new Set(a)].sort()) r[x] = a.filter((y) => y === x).length;
    return r;
  };
  const percentiles = (v) => {
    const s = [...v].sort((a, b) => a - b),
      p = (q) => (s.length ? s[Math.ceil((s.length * q) / 100) - 1] : null);
    return { sample: s.length, p50: p(50), p95: p(95) };
  };
  const FAIL = ["late", "failed", "overdue"],
    sum = (jobs) => String(jobs.reduce((s, o) => s + BigInt(o.cost.minor), 0n));
  function report(input) {
    const {
      window: { from, until },
      asOf,
      expected,
      parts,
    } = input;
    if (from >= until) return { refused: "invalid_window" };
    if (new Set(parts.map((p) => p.id)).size !== parts.length) return { refused: "duplicate_partition" };
    if (parts.some((p) => new Set(p.operations.map((o) => o.id)).size !== p.operations.length)) return { refused: "duplicate_operation" };
    const missing = expected.filter((id) => !parts.some((p) => p.id === id && p.readAt !== null)),
      unexpected = parts.map((p) => p.id).filter((id) => !expected.includes(id));
    const early = parts.filter((p) => p.readAt !== null && p.readAt < Math.min(until, asOf)).map((p) => p.id);
    const ops = parts
      .filter((p) => p.readAt !== null)
      .flatMap((p) => p.operations)
      .filter((o) => o.admittedAt >= from && o.admittedAt < until);
    const noObjective = ops.filter((o) => !o.frozen).length,
      known = !missing.length && !early.length && !unexpected.length && !noObjective;
    const key = (o) => [o.frozen.objective.journey, o.frozen.objective.cohort, o.frozen.objective.revision].join(" ");
    const groups = [...new Set(ops.filter((o) => o.frozen).map(key))].sort().map((name) => {
      const m = ops.filter((o) => o.frozen && key(o) === name),
        objective = m[0].frozen.objective,
        res = m.map((o) => ({ o, ...outcomeOf(o, asOf) })),
        count = (...k) => res.filter((r) => k.includes(r.outcome)).length;
      const onTime = count("on_time"),
        unknown = count("unknown"),
        failures = count(...FAIL),
        due = onTime + unknown + failures,
        reach = (g) => g * 10000 >= objective.target * due;
      const range = known && due > 0 ? { low: onTime, high: onTime + unknown, of: due } : null,
        paid = m.filter((o) => o.attempts > 0),
        costUnknown = paid.filter((o) => !o.cost).length;
      const begun = (o) => (o.events.find((e) => e.stage === "preparing") || {}).at,
        ended = (o) => (o.events.find((e) => DONE.includes(e.stage)) || {}).at,
        span = (a, b) => percentiles(m.flatMap((o) => (a(o) !== undefined && b(o) !== undefined ? [b(o) - a(o)] : [])));
      const reasons = tally(res.filter((r) => FAIL.includes(r.outcome)).map((r) => r.reason)),
        worst = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0];
      const cost = {},
        perReceipt = {},
        spent = {};
      for (const c of input.currencies) {
        const k = paid.filter((o) => o.cost && o.cost.currency === c),
          n = k.filter((o) => ["on_time", "late"].includes(res.find((r) => r.o === o).outcome)).length,
          r = k.filter((o) => o.receiptPresent).length;
        spent[c] = costUnknown ? null : sum(k);
        cost[c] = costUnknown || !n ? null : { minor: sum(k), results: n };
        perReceipt[c] = !known || costUnknown || !r ? null : { minor: sum(k), results: r };
      }
      return {
        objective,
        admitted: m.length,
        due,
        onTime,
        failures,
        unknown,
        late: count("late"),
        failed: count("failed"),
        overdue: count("overdue"),
        open: count("open"),
        excluded: count("excluded"),
        attempts: m.reduce((s, o) => s + o.attempts, 0),
        receipts: m.filter((o) => o.receiptPresent).length,
        range,
        target: !range ? "undetermined" : reach(range.low) ? "met" : reach(range.high) ? "undetermined" : "missed",
        reasons,
        unknownReasons: tally(res.filter((r) => r.outcome === "unknown").map((r) => r.reason)),
        queueMs: span((o) => o.admittedAt, begun),
        executionMs: span(begun, ended),
        cost,
        perReceipt,
        spent,
        nextAction: !known ? "restore_missing_sources" : unknown ? "find_missing_outcomes" : worst ? "investigate_" + worst[0] : "none",
      };
    });
    return {
      window: input.window,
      asOf,
      known,
      groups,
      sources: { missing, early, unexpected },
      checks: {
        units: [...new Set(ops.flatMap((o) => (o.cost && !input.currencies.includes(o.cost.currency) ? [o.cost.currency] : [])))],
        nulls: { objective: noObjective, cost: ops.filter((o) => o.attempts > 0 && !o.cost).length },
      },
      traces: input.traces,
    };
  }
  const parts = (ops, readAt = READ) => GROUPS.map((id) => ({ id, readAt, operations: ops.filter((o) => o.group === id) }));
  const world = (example = "week") => {
    const truth = week();
    return {
      example,
      ops: example === "complete" ? truth : copy(truth),
      reads: READS.map((r) => ({ ...r })),
      inquiries: [],
      found: null,
      tracesLost: example !== "complete",
    };
  };
  function input(w) {
    if (w.example === "empty")
      return {
        window: WINDOW51,
        asOf: NOW,
        expected: GROUPS,
        parts: parts([], NOW),
        currencies: CURRENCIES,
        traces: { expected: 0, received: 0 },
      };
    const ops = w.ops.map((o) => ({ ...o })),
      p = parts(ops),
      set = (id, change) =>
        Object.assign(
          ops.find((o) => o.id === id),
          change,
        );
    if (w.example === "no_cost") set("OP-002", { cost: null });
    if (w.example === "wrong_unit") set("OP-002", { cost: { currency: "GBP", minor: "28" } });
    if (w.example === "no_objective") set("OP-002", { frozen: null });
    if (w.example === "missing") {
      p[2].readAt = null;
      p[2].operations = [];
    }
    if (w.example === "early") {
      p[2].readAt = at(13, "23:59");
    }
    const t = tracesOf(w.example === "missing" ? ops.filter((o) => o.group !== "ORG-C") : ops);
    return {
      window: WINDOW,
      asOf: NOW,
      expected: GROUPS,
      parts: p,
      currencies: CURRENCIES,
      traces: w.tracesLost ? t : { expected: t.expected, received: t.expected },
    };
  }
  const run = (w) => report(input(w));
  const seen = (w) =>
    input(w)
      .parts.filter((p) => p.readAt !== null)
      .flatMap((p) => p.operations);
  const group = (r) => r.groups[0] || null;
  const noRate = (r) =>
    r.sources.missing.length
      ? "missing_part"
      : r.sources.early.length
        ? "read_too_early"
        : r.sources.unexpected.length
          ? "unexpected_part"
          : r.checks.nulls.objective
            ? "no_objective"
            : !group(r) || !group(r).due
              ? "nothing_due"
              : "";
  const readsOf = (w) => {
    const ids = new Set(seen(w).map((o) => o.id));
    return w.reads.filter((x) => ids.has(x.id));
  };
  const partial = (r) => !!(r.sources.missing.length || r.sources.early.length || r.sources.unexpected.length);
  const spent = (w) => {
    const o = seen(w),
      r = {};
    for (const c of CURRENCIES) r[c] = o.some((x) => !x.cost) ? null : sum(o.filter((x) => x.cost.currency === c));
    return r;
  };
  function reconcile(w) {
    const o = seen(w),
      attempts = o.reduce((s, x) => s + x.attempts, 0),
      first = o.length,
      second = o.filter((x) => x.attempts === 2).length,
      receipts = o.filter((x) => x.receiptPresent).length;
    return {
      operations: first,
      first,
      second,
      attempts,
      silent: attempts - receipts,
      receipts,
      reads: readsOf(w).length,
      duplicateReceipts: 0,
      differences: [first + second - attempts, attempts - second - receipts, first - receipts],
    };
  }
  const daily = (w) =>
    PER_DAY.map((_, d) => {
      const res = seen(w)
          .filter((o) => o.day === 7 + d)
          .map((o) => outcomeOf(o, NOW)),
        noDeadline = res.filter((x) => x.reason === "objective_missing").length,
        m = res.map((x) => x.outcome);
      return {
        day: 7 + d,
        admitted: m.length,
        onTime: m.filter((x) => x === "on_time").length,
        unknown: m.filter((x) => x === "unknown").length - noDeadline,
        noDeadline,
        late: m.filter((x) => x === "late").length,
      };
    });
  const lateCauses = (w) => {
    const l = seen(w).filter((o) => outcomeOf(o, NOW).outcome === "late");
    return {
      secondAttempt: l.filter((o) => o.attempts > 1).length,
      longWait: l.filter((o) => o.attempts === 1).length,
      lateBySeconds: l.map((o) => (o.events.find((e) => e.stage === "completed").at - o.frozen.deadline) / 1000).sort((a, b) => a - b),
    };
  };
  const withDeadline = (w, seconds) =>
    report({ ...input(w), parts: parts(w.ops.map((o) => ({ ...o, frozen: { ...o.frozen, deadline: o.admittedAt + seconds * 1000 } }))) })
      .groups[0];
  const READS = [
    ["OP-004", at(7, "10:25")],
    ["OP-018", at(8, "10:55")],
    ["OP-047", at(10, "11:05")],
    ["OP-068", at(11, "14:30")],
    ["OP-091", at(13, "11:05")],
  ].map(([id, t]) => ({ id, at: t }));
  function readAgain(w, id, t = NOW) {
    const o = w.ops.find((x) => x.id === id);
    if (!o) return { refused: "not_found" };
    const before = reconcile(w),
      cost = o.cost && o.cost.minor;
    w.reads.push({ id, at: t });
    const after = reconcile(w);
    return {
      ok: true,
      receipt: "receipt of " + id,
      attemptsAdded: after.attempts - before.attempts,
      receiptsAdded: after.receipts - before.receipts,
      costAdded: o.cost && o.cost.minor === cost ? "0" : null,
    };
  }
  const missingEntries = (o) => outcomeOf(o, NOW).reason === "events_missing";
  const INQUIRY = { entries: "INQ-0031", traces: "INQ-0032" };
  function open(w, kind, who, t = NOW) {
    if (!["owner", "reliability"].includes(who)) return { refused: "not_allowed" };
    if (!INQUIRY[kind]) return { refused: "not_found" };
    if (kind === "entries" && !seen(w).some((o) => missingEntries(o)) && !w.inquiries.some((i) => i.kind === kind))
      return { refused: "nothing_missing" };
    const old = w.inquiries.find((i) => i.kind === kind);
    if (old) return { ok: true, repeat: true, id: old.id };
    w.inquiries.push({ id: INQUIRY[kind], kind, who, at: t });
    return { ok: true, id: INQUIRY[kind] };
  }
  function search(w, who) {
    if (!["owner", "reliability"].includes(who)) return { refused: "not_allowed" };
    if (!w.inquiries.some((i) => i.kind === "entries")) return { refused: "open_first" };
    const truth = week(),
      gaps = seen(w).filter(missingEntries);
    if (!gaps.length) return { refused: "nothing_missing" };
    w.found = gaps.map((o) => ({ id: o.id, events: truth.find((x) => x.id === o.id).events }));
    return { ok: true, operations: w.found.length, entries: w.found.reduce((s, f) => s + f.events.length, 0) };
  }
  function fits(o, f) {
    if (f.events.length !== o.revision + 1 || f.events.some((e, n) => e.revision !== n)) return "entries_incomplete";
    if (f.events[0].at !== o.admittedAt || f.events.some((e, n) => n && e.at < f.events[n - 1].at)) return "times_do_not_fit";
    if (o.events.some((e) => JSON.stringify(e) !== JSON.stringify(f.events[e.revision]))) return "contradicts_report";
    return (f.events[f.events.length - 1].stage === "completed") === o.receiptPresent ? "" : "contradicts_receipt";
  }
  function accept(w, who) {
    if (who !== "owner") return { refused: "owner_only" };
    if (!w.found) return { refused: "nothing_found" };
    for (const f of w.found) {
      const o = w.ops.find((x) => x.id === f.id),
        bad = o ? fits(o, f) : "not_found";
      if (bad) return { refused: bad, id: f.id };
    }
    const before = group(run(w));
    w.found.forEach((f) => {
      w.ops.find((x) => x.id === f.id).events = clone(f.events);
    });
    const n = w.found.length;
    w.found = null;
    return { ok: true, operations: n, before: before.range, after: group(run(w)).range };
  }
  function cancelCase({ verified, cancel, end = null, stage = "completed" }) {
    const t0 = at(9, "12:00"),
      ev = [
        ["queued", 0],
        ["preparing", 20],
      ];
    const asked = cancel !== null && (end === null || end >= cancel);
    if (asked) ev.push(["cancel_requested", cancel]);
    if (end !== null) ev.push([stage, end]);
    else if (asked) ev.push(["canceled", cancel + 30]);
    return outcomeOf(
      {
        id: "x",
        admittedAt: t0,
        frozen: { objective: OBJECTIVE, admittedAt: t0, deadline: t0 + 600e3 },
        events: ev.map(([s, x], n) => entry(s, t0 + x * 1000, n)),
        revision: ev.length - 1,
        attempts: 1,
        receiptPresent: end !== null && stage === "completed",
        customerCancelled: verified,
        cost: null,
      },
      NOW,
    );
  }
  const LISTS = {
    journeys: ["demo-backtest"],
    cohorts: ["COH-W50", "COH-W51", "COH-TEST", "COH-PROBE"],
    stages: ["queued", "preparing", "evaluating", "publishing", "completed"],
    outcomes: ["on_time", "late", "failed", "overdue", "unknown"],
    errors: ["lease_expired", "resource_limit_exceeded", "capacity_reserved"],
  };
  const METRICS = ["jobs_total", "queue_ms", "execution_ms"],
    SPANS = ["admit", "dispatch", "execute", "publish"],
    FIELDS = { journey: "journeys", cohort: "cohorts", stage: "stages", outcome: "outcomes" };
  function telemetry(calls) {
    let other = 0,
      dropped = 0;
    const out = [],
      listed = (v, a) => (typeof v === "string" && a.includes(v) ? v : (other++, "other")),
      number = (v) => (Number.isFinite(v) && v >= 0 ? v : (other++, 0));
    const fields = (f) => {
      dropped += Object.keys(f).filter((k) => !FIELDS[k]).length;
      const r = {};
      for (const k in FIELDS) if (f[k] !== undefined) r[k] = listed(f[k], LISTS[FIELDS[k]]);
      return r;
    };
    for (const c of calls) {
      const f = c.fields || {};
      if (c.kind === "metric" || c.kind === "span")
        out.push({ kind: c.kind, name: listed(c.name, c.kind === "metric" ? METRICS : SPANS), value: number(c.value), fields: fields(f) });
      else if (c.kind === "error") out.push({ kind: "error", name: listed(c.name, LISTS.errors), fields: fields(f) });
      else dropped++;
    }
    out.push({ kind: "metric", name: "telemetry_other_values", value: other, fields: {} });
    return { records: out, other, dropped };
  }
  const MARKER = "PRIVATE-7f3a",
    PLACES = ["log", "span", "error", "baggage", "exemplar", "metric"];
  const markerCalls = (m = MARKER, places = PLACES) =>
    places.map(
      (p) =>
        ({
          log: { kind: "log", name: "result saved for " + m },
          span: { kind: "span", name: "execute", value: 5, fields: { journey: "demo-backtest", stage: "preparing " + m } },
          error: { kind: "error", name: "failed for " + m, fields: { cohort: "COH-W50" } },
          baggage: { kind: "span", name: "dispatch", value: 5, fields: { journey: "demo-backtest", baggage: m } },
          exemplar: { kind: "metric", name: "execution_ms", value: 5, fields: { cohort: "COH-W50", exemplar: m } },
          metric: { kind: "metric", name: "jobs_total", value: 1, fields: { cohort: "COH-W50", outcome: m, account: m } },
        })[p],
    );
  const scan = (records, m = MARKER) => (m === "" ? null : records.filter((r) => JSON.stringify(r).includes(m)).length);
  const manyNames = (n) => {
    const t = telemetry(
      Array.from({ length: n }, (_, i) => ({ kind: "metric", name: "jobs_total", value: 1, fields: { cohort: "cohort-" + i } })),
    );
    return { tried: n, series: new Set(t.records.filter((r) => r.name === "jobs_total").map((r) => r.fields.cohort)).size, other: t.other };
  };
  const ESCALATE = 900e3,
    ALERT_OBJECTIVE = { ...OBJECTIVE, target: 9500 };
  const alerts = () => ({ open: [], sent: [] });
  const send = (a, step, x, t, works) => {
    if (works) a.sent.push({ step, journey: x.journey, cohort: x.cohort, cause: x.cause, at: t });
    return works;
  };
  function check(a, r, t, works = true) {
    const want = new Map();
    for (const g of r.groups) {
      const { journey, cohort } = g.objective;
      if (g.target === "missed") want.set(cohort + " target_missed", { journey, cohort, cause: "target_missed" });
      if (g.unknown || !r.known) want.set(cohort + " outcome_evidence_missing", { journey, cohort, cause: "outcome_evidence_missing" });
    }
    for (const [k, x] of want)
      if (!a.open.some((o) => o.key === k) && send(a, "raised", x, t, works))
        a.open.push({ key: k, ...x, raisedAt: t, acknowledged: false, escalated: false });
    for (const o of [...a.open]) {
      if (!want.has(o.key)) {
        if (r.known && send(a, "reset", o, t, works)) a.open = a.open.filter((x) => x !== o);
      } else if (!o.acknowledged && !o.escalated && t - o.raisedAt >= ESCALATE) o.escalated = send(a, "escalated", o, t, works);
    }
    return a;
  }
  function respond(a, cohort, cause, t, works = true) {
    const o = a.open.find((x) => x.cohort === cohort && x.cause === cause);
    if (!o) return { refused: "alert_not_open" };
    if (!o.acknowledged) o.acknowledged = send(a, "acknowledged", o, t, works);
    return { ok: true };
  }
  function rehearsal(hour, lose = "nothing") {
    const from = at(14, hour === 1 ? "14:00" : "15:00"),
      until = from + 3600e3,
      asOf = until + 300e3;
    const op = (cohort, n, bad) => {
      const t = from + n * (cohort === "COH-PROBE" ? 120e3 : 300e3),
        ev = [
          ["queued", 0],
          ["preparing", 15],
          [bad ? "failed" : "completed", bad ? 90 : 120],
        ];
      return {
        id: cohort + "-" + n,
        admittedAt: t,
        frozen: { objective: { ...ALERT_OBJECTIVE, cohort }, admittedAt: t, deadline: t + 600e3 },
        events: ev.map(([s, x], i) => entry(s, t + x * 1000, i, bad && i === 2 ? "resource_limit_exceeded" : null)),
        revision: 2,
        attempts: 1,
        receiptPresent: !bad,
        customerCancelled: false,
        cost: { currency: "USD", minor: "28" },
      };
    };
    const ops = [
      ...Array.from({ length: 30 }, (_, n) => op("COH-PROBE", n, false)),
      ...Array.from({ length: 10 }, (_, n) => op("COH-TEST", n, hour === 1 && n === 3)),
    ];
    if (lose === "entries") {
      const o = ops.find((x) => x.id === "COH-TEST-7");
      o.events = o.events.slice(0, 2);
    }
    return report({
      window: { from, until },
      asOf,
      expected: ["TEST-SETUP"],
      parts: [{ id: "TEST-SETUP", readAt: asOf, operations: ops }],
      currencies: ["USD"],
      traces: { expected: ops.length, received: lose === "traces" ? 0 : ops.length },
    });
  }
  const cohort = (r, name) => r.groups.find((g) => g.objective.cohort === name) || null;
  function review(w) {
    const r = run(w),
      g = group(r);
    if (!g) return { refused: "nothing_due" };
    const all = spent(w),
      budget = {};
    for (const c of CURRENCIES) {
      const used = all[c];
      budget[c] =
        used === null
          ? null
          : { used, allowed: ALLOWANCE[c], share: (Number(used) * 1000) / Number(ALLOWANCE[c]) / 10, atLeast: partial(r) };
    }
    const body = {
      cohort: g.objective.cohort,
      sample: reconcile(w).operations,
      range: g.range,
      target: g.target,
      noRate: noRate(r),
      reasons: g.reasons,
      silentFirst: reconcile(w).second,
      unknownReasons: g.unknownReasons,
      queueMs: g.queueMs,
      executionMs: g.executionMs,
      budget,
      costPerResult: g.perReceipt,
      causes: lateCauses(w),
      next: g.nextAction,
    };
    return { ...body, mark: fp(body) };
  }
  function noteProblem(text) {
    const t = String(text || "").trim();
    if (!t) return "empty";
    if (t.length > 240) return "too_long";
    return /\b(uptime|sla|slo|guarantee\w*|availability)\b/i.test(t) ? "claim" : "";
  }
  const money = (minor, c) => {
    const s = String(minor),
      neg = s.startsWith("-"),
      d = s.replace("-", "").padStart(3, "0");
    return c + " " + (neg ? "-" : "") + d.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ",") + "." + d.slice(-2);
  };
  const each = (x, c) => {
    if (!x) return null;
    const a = BigInt(x.minor),
      n = BigInt(x.results);
    return { text: money(String((2n * a + n) / (2n * n)), c), exact: a % n === 0n, total: money(x.minor, c), results: x.results };
  };
  const pct = (k, n, up) => {
    const t = up ? Math.ceil((k * 1000) / n) : Math.floor((k * 1000) / n);
    return t % 10 ? (t / 10).toFixed(1) : String(t / 10);
  };
  const rangeText = (x) =>
    !x
      ? null
      : x.low === x.high
        ? pct(x.low, x.of) + "%" + ((x.low * 1000) % x.of ? " (rounded down)" : "")
        : pct(x.low, x.of) + "% to " + pct(x.high, x.of, true) + "%";
  const duration = (ms) => {
    if (ms === null) return "none";
    const s = Math.round(ms / 1000);
    return s < 60 ? s + " s" : Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s";
  };
  return {
    FIRST,
    NOW,
    READ,
    WINDOW,
    WINDOW51,
    GROUPS,
    GROUP_NAME,
    CURRENCIES,
    ALLOWANCE,
    OBJECTIVE,
    OBJECTIVE2,
    TRACES_LOST,
    ENTRIES_LOST,
    READS,
    LISTS,
    MARKER,
    PLACES,
    ESCALATE,
    at,
    fp,
    week,
    copy,
    outcomeOf,
    percentiles,
    report,
    world,
    input,
    run,
    group,
    noRate,
    seen,
    partial,
    readsOf,
    spent,
    reconcile,
    daily,
    lateCauses,
    withDeadline,
    readAgain,
    open,
    search,
    fits,
    accept,
    cancelCase,
    telemetry,
    markerCalls,
    scan,
    manyNames,
    alerts,
    check,
    respond,
    rehearsal,
    cohort,
    review,
    noteProblem,
    money,
    each,
    pct,
    rangeText,
    duration,
  };
})();
const DAY = "15 Dec 2026",
  HM = (t) => new Date(t).toISOString().slice(11, 16),
  DM = (t) => new Date(t).getUTCDate() + " Dec 2026",
  ON = (t) => DM(t) + ", " + HM(t);
const PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  kv = (a) => a.map(([k, v]) => ({ k, v })),
  BLU = "var(--prit)",
  AMB = "var(--wa)",
  RED = "var(--bad)",
  GRY = "var(--mu)";
const LOOK = {
  on: BLU,
  unk: "repeating-linear-gradient(135deg, var(--wa) 0px, var(--wa) 3px, var(--bg) 3px, var(--bg) 8px)",
  late: RED,
  nd: GRY,
};
const WHO = { owner: "Service owner", reliability: "Reliability role", okafor: "A. Okafor", park: "J. Park" };
const bend = (w, f) => {
  if (!w.found || !f || f === "ok") return;
  const x = w.found[w.found.length - 1];
  if (f === "gap") x.events = x.events.filter((e, i) => i !== 1);
  if (f === "time") x.events = x.events.map((e, i) => (i === 2 ? { ...e, at: e.at - 864e5 } : e));
  if (f === "open") x.events = x.events.map((e, i) => (i === x.events.length - 1 ? { ...e, stage: "publishing" } : e));
};
const DOIT = (w, a) =>
  a.k === "open"
    ? R.open(w, a.v, a.who)
    : a.k === "search"
      ? R.search(w, a.who)
      : a.k === "accept"
        ? (bend(w, a.v), R.accept(w, a.who))
        : a.k === "read"
          ? R.readAgain(w, "OP-004")
          : a.k === "src"
            ? ["missing", "early", "no_objective", "no_cost"].includes(w.example)
              ? ((w.example = "week"), { ok: true })
              : { refused: "nothing_to_read" }
            : { refused: "x" };
const WLD = (x, acts) => {
  const w = R.world(x);
  acts.forEach((a) => DOIT(w, a));
  return w;
};
const sOps_ = (w) => R.seen(w).filter((o) => o.cost && !R.CURRENCIES.includes(o.cost.currency)).length;
const gapsOf = (w) => R.seen(w).filter((o) => R.outcomeOf(o, R.NOW).reason === "events_missing").length;
const WHY = {
  missing_part: ["Test organisation C could not be read", "organisation C is missing"],
  read_too_early: ["Test organisation C was read before the week had closed", "organisation C was read too early"],
  no_objective: ["One operation has no stored deadline", "one operation has no stored deadline"],
  nothing_due: ["Nothing is due yet", "nothing is due yet"],
  unexpected_part: ["A part arrived that nobody expected", "an unexpected part arrived"],
};
const TGT = { met: "reached", missed: "not reached", undetermined: "cannot be judged yet" };
const rateOf = (r, g) => (R.noRate(r) || !g ? null : R.rangeText(g.range));
const costOf = (r, g, c) =>
  R.noRate(r)
    ? "Not shown, because " + WHY[R.noRate(r)][1]
    : g.spent[c] === null
      ? "Not known, one cost is missing"
      : g.perReceipt[c]
        ? R.each(g.perReceipt[c], c).text
        : "No successful result";
const budOf = (rv, c) => {
  const b = rv.budget[c];
  return !b
    ? "Not known, one cost is missing"
    : (b.atLeast ? "At least " : "") + Math.round(b.share * 10) / 10 + "% of " + R.money(b.allowed, c);
};
const lateT = (c) => {
  const a = [
    c.secondAttempt ? c.secondAttempt + " needed a second attempt" : "",
    c.longWait ? c.longWait + " waited too long before the first start" : "",
  ].filter(Boolean);
  return a.length ? a.join(", ") + "." : "None.";
};
const CASES = [
  ["missing", "Organisation C was not read", "Read it again"],
  ["early", "Organisation C was read before the week closed", "Read it again now that the week has closed"],
  ["no_objective", "One operation has no stored deadline", "Read its admission record again. Nobody may choose a deadline afterwards"],
  ["empty", "Week of 14 to 20 Dec, COH-W51, nothing due", "Wait. The week is still running"],
  ["no_cost", "One cost is missing", "Read the cost record again"],
  ["wrong_unit", "One cost is in GBP, which nobody expected", "The service owner checks the original cost record. Nothing is converted"],
].map(([x, a, d]) => {
  const r = R.run(R.world(x)),
    g = R.group(r),
    t = rateOf(r, g);
  return {
    a,
    c: t || "Not shown",
    e: !g
      ? "Not shown"
      : R.noRate(r)
        ? "Not shown"
        : g.spent.USD === null
          ? "Not known"
          : R.CURRENCIES.slice()
              .reverse()
              .map((c) => costOf(r, g, c))
              .join(", ") + (x === "wrong_unit" ? ", 1 result left out" : ""),
    d,
  };
});
const CXT = { "": null, 120: 120, 599: 599, 600: 600 },
  ENDS = { none: [null, "completed"], a90: [90, "completed"], f90: [90, "failed"], a600: [600, "completed"], a601: [601, "completed"] };
const CXR = (ver, c, e) => {
  const [end, stage] = ENDS[e],
    cancel = CXT[c],
    x = R.cancelCase({ verified: ver === "yes", cancel, end, stage }),
    before = cancel !== null && end !== null && end < cancel,
    no =
      cancel === null
        ? ""
        : cancel >= 600
          ? " The cancellation was not asked for before the deadline, so it changes nothing."
          : ver !== "yes"
            ? " The cancellation was not checked, so it changes nothing."
            : "";
  if (x.outcome === "excluded")
    return (
      "It leaves the count. The cancellation was checked and was asked for before the deadline and before any end." +
      (end !== null ? " The result that still came is not counted." : "")
    );
  if (x.outcome === "on_time")
    return (
      "It stays in the count as on time." +
      (end === 600 ? " Exactly at the deadline is still on time." : "") +
      (before ? " The result was already accepted when the cancellation was asked for." : no)
    );
  if (x.outcome === "late") return "It counts as late, which is a failure against the deadline." + no;
  if (x.outcome === "overdue") return "It counts as overdue, which is a failure. There is no result and the deadline has passed.";
  if (cancel !== null && !before)
    return (
      "It counts as a failure. " +
      (cancel >= 600
        ? "The cancellation was not asked for before the deadline."
        : "The cancellation was not checked, so nobody can say that the customer asked for it.")
    );
  return "It counts as a failure and stays one." + (cancel !== null ? " It had already failed when the cancellation was asked for." : "");
};
const CAU = { target_missed: "Internal target missed", outcome_evidence_missing: "Outcome evidence is missing" },
  H14 = (x) => R.at(14, x);
const REH = (h, l) => {
  const r = R.rehearsal(+h, l),
    u = R.cohort(r, "COH-TEST"),
    k = R.cohort(r, "COH-PROBE"),
    lo = u.onTime + k.onTime,
    hi = lo + u.unknown + k.unknown,
    n = u.due + k.due,
    sent = R.check(R.alerts(), r, r.asOf).sent;
  return { u, k, lo, hi, n, tr: r.traces, al: sent.map((x) => CAU[x.cause]) };
};
const ALS = {
  real: [
    "As rehearsed",
    [
      ["15:05", 1],
      ["15:10", 1],
      ["15:19", 1],
      ["15:20", 1],
      ["15:27", "a"],
      ["15:30", "m"],
      ["16:05", 2],
      ["16:10", "a"],
    ],
  ],
  lost: [
    "Test inbox refuses the first message",
    [
      ["15:05", 1, 1],
      ["15:06", 1],
      ["15:21", 1],
      ["15:27", "a"],
      ["16:05", 2],
      ["16:10", "a"],
    ],
  ],
  quick: [
    "Answered at once",
    [
      ["15:05", 1],
      ["15:06", "a"],
      ["15:20", 1],
      ["16:05", 2],
      ["16:10", "a"],
    ],
  ],
};
const STW = {
  raised: "Alert raised, received in the test inbox",
  escalated: "No answer for 15 minutes. Escalated, received in the test inbox",
  acknowledged: "Answered. It will not be escalated again",
  reset: "Back to normal. The alert is closed",
};
const AR = (q) => {
  const a = R.alerts(),
    h1 = R.rehearsal(1),
    h2 = R.rehearsal(2);
  let sent = 0;
  const rows = ALS[q][1].map(([t, x, no]) => {
    const n = a.sent.length;
    let res = {};
    if (x === "a") res = R.respond(a, "COH-TEST", "target_missed", H14(t));
    else R.check(a, x === 1 ? h1 : x === 2 ? h2 : { ...h2, known: false, groups: [] }, H14(t), !no);
    const got = a.sent
      .slice(n)
      .filter((y) => y.cause === "target_missed")
      .map((y) => STW[y.step]);
    sent = a.sent.length;
    return {
      a: t,
      b:
        x === "a"
          ? "Somebody answers the alert"
          : x === 1
            ? "Report of hour 1 is checked"
            : x === 2
              ? "Report of hour 2 is checked"
              : "A report arrives with a part missing",
      c: res.refused
        ? "Refused. This alert is not open"
        : got.join(". ") ||
          (no
            ? "The inbox did not take the message. No alert is open, and the next check tries again"
            : x === "m"
              ? "Nothing is closed while a part is missing"
              : "Already known. Not sent again"),
    };
  });
  return { rows, sent };
};
const PTX = {
  log: ["Log line", "Not exported at all"],
  span: ["Trace step", "Unlisted text replaced by “other”"],
  error: ["Error", "Unlisted text replaced by “other”"],
  baggage: ["Extra text sent along with a trace", "Dropped"],
  exemplar: ["Example attached to a figure", "Dropped"],
  metric: ["Figure with labels", "Label replaced by “other”, account field dropped"],
};
const PV = (() => {
  const c = R.markerCalls(),
    t = R.telemetry(c),
    n = R.manyNames(40);
  return {
    tried: c.length,
    raw: R.scan(c),
    recs: t.records.length,
    found: R.scan(t.records),
    other: t.other,
    dropped: t.dropped,
    n,
    rows: R.PLACES.map((q) => ({ a: PTX[q][0], b: PTX[q][1], c: String(R.scan(R.telemetry(R.markerCalls(R.MARKER, [q])).records)) })),
  };
})();
const NOTE = {
  empty: "Write what should be done next. One to 240 characters.",
  too_long: "This is too long. Use at most 240 characters.",
  claim: "Keep promises to customers out of this internal review. Remove words such as uptime, SLA, SLO, guarantee or availability.",
};
const JOB = {
  source: ["Read organisation C again", "Read organisation C again"],
  deadline: ["Find the missing deadline", "Find the stored deadline of one operation"],
  cost: ["Find the missing cost", "Find the missing cost"],
};
const FOUND = {
  missing: "Organisation C was read again (simulated). The report now covers all four parts.",
  early: "Organisation C was read again (simulated), now after the week had closed.",
  no_objective: "The stored deadline was found in the admission record of organisation B (simulated).",
  no_cost: "The missing cost was found in the cost record of organisation B (simulated). The cost per result is now known.",
};
const foundT = (x, w) => {
  const n = gapsOf(w);
  return (
    FOUND[x] +
    (x === "no_objective"
      ? " All " +
        R.seen(w).length +
        " operations now have a stored deadline." +
        (n ? " " + n + " still " + (n === 1 ? "has" : "have") + " no record of when " + (n === 1 ? "it" : "they") + " finished." : "")
      : "")
  );
};
const inqT = (open, gaps, fd, added, more) =>
  !open
    ? "Not opened yet."
    : !gaps
      ? more
        ? "INQ-0031: the " +
          PL(added, "missing record") +
          " known so far " +
          (added === 1 ? "was" : "were") +
          " found and accepted (simulated). " +
          more
        : "INQ-0031: all missing records were found and accepted (simulated)."
      : "INQ-0031 is open. " +
        (added ? PL(added, "record was", "records were") + " accepted. " : "") +
        (fd
          ? "Records for " +
            fd +
            " of " +
            PL(gaps, "operation") +
            " were found and wait for the service owner." +
            (gaps > fd ? " The other " + (gaps - fd) + " " + (gaps - fd === 1 ? "has" : "have") + " not been searched for yet." : "")
          : added
            ? gaps +
              " more " +
              (gaps === 1 ? "is" : "are") +
              " missing and " +
              (gaps === 1 ? "has" : "have") +
              " not been searched for yet."
            : "The missing records have not been searched for yet.");
const RDORG = { missing: "ORG-C", early: "ORG-C", no_objective: "ORG-B", no_cost: "ORG-B" };
const START = () =>
  Object.assign({
    who: "owner",
    wk: "50",
    xm: "week",
    acts: [],
    flt: "ok",
    revs: [],
    rvO: 0,
    note: "",
    ne: "",
    oc: false,
    li: false,
    rl: false,
    ca: false,
    dy: false,
    dq: false,
    am: false,
    px: false,
    cn: false,
    cv: "yes",
    cc: "599",
    ce: "none",
    hr: "1",
    ls: "nothing",
    sc: "real",
    mg: {},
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

    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const full = ["owner", "reliability"].includes(s.who),
      w51 = full && s.wk === "51",
      ok = full && !w51,
      me = WHO[s.who];
    const W = WLD(s.xm, s.acts),
      r = R.run(W),
      gr = R.group(r),
      why = R.noRate(r),
      rt = rateOf(r, gr),
      gaps = gapsOf(W),
      rc = R.reconcile(W),
      un = gr.unknown,
      fd = W.found ? W.found.length : 0;
    const iE = W.inquiries.find((i) => i.kind === "entries"),
      iT = W.inquiries.find((i) => i.kind === "traces"),
      rv = R.review(W),
      lc = R.lateCauses(W),
      tr = r.traces,
      trL = tr.expected - tr.received,
      sp = R.spent(W),
      part = R.partial(r),
      nd = r.checks.nulls.objective,
      all = rc.operations,
      unit = r.checks.units,
      gb = sOps_(W),
      again = s.acts.some((a) => a.k === "src");
    const mg = s.mg || {},
      say_ = (q) => (mg.at === q ? mg.t : ""),
      tell = (at, id, t, o) => {
        this.lastF = id + "1527";
        set(Object.assign({ mg: { at, t } }, o || {}));
        foc(id + "1527");
      },
      logd = (x) => [...(this.state.log || []), { t: DAY + ": " + x }];
    // every button works on the stored steps again before it changes anything
    // the second click of a double click does nothing, also when another button has moved to the same place
    const once = (f) => (e) => {
      if (e && e.detail > 1) {
        if (this.lastF) foc(this.lastF);
        return;
      }
      f();
    };
    const step = (a, at, id, f) => {
      this.lastF = id + "1527";
      const q = this.state;
      if (!["owner", "reliability"].includes(q.who)) return;
      const w0 = WLD(q.xm, q.acts),
        g0 = R.group(R.run(w0)),
        b0 = { on: g0.onTime, late: g0.late, rt: rateOf(R.run(w0), g0) },
        z = { ...a, who: q.who },
        x = DOIT(w0, z);
      if (x.repeat) {
        foc(id + "1527");
        return;
      }
      const y = f(x, w0, b0);
      if (x.refused) return tell(at, id, y.t);
      set({ acts: [...q.acts, z], flt: "ok", mg: { at, t: y.t }, log: logd(y.l) });
      foc(id + "1527");
    };
    const srcGo = once(() =>
      step({ k: "src" }, "A", "hd", (x, w) =>
        x.refused ? { t: "There is nothing to read again." } : { t: foundT(s.xm, w), l: me + " read the source again. " + foundT(s.xm, w) },
      ),
    );
    const openE = once(() =>
      step({ k: "open", v: "entries" }, "I", "is", (x) =>
        x.refused
          ? { t: "No records are missing, so there is nothing to investigate." }
          : {
              t: x.id + " is open. No figure has changed. Next, read the original job list again.",
              l: me + " opened " + x.id + " for the missing records (simulated).",
            },
      ),
    );
    const openT = once(() =>
      step({ k: "open", v: "traces" }, "T", "ts", (x) =>
        x.refused
          ? { t: "This cannot be opened." }
          : {
              t: x.id + " is open. No figure has changed, and none will.",
              l: me + " opened " + x.id + " for the lost traces (simulated).",
            },
      ),
    );
    const seaGo = once(() =>
      step({ k: "search" }, "I", "is", (x) =>
        x.refused
          ? { t: x.refused === "open_first" ? "Open the investigation first." : "Nothing is missing any more." }
          : {
              t:
                "Found: " +
                PL(x.entries, "entry", "entries") +
                " for " +
                PL(x.operations, "operation") +
                " (simulated). The report has not changed yet.",
              l: me + " read the original job list again: " + PL(x.operations, "operation") + " found (simulated).",
            },
      ),
    );
    const accGo = once(() =>
      step({ k: "accept", v: s.flt }, "I", "is", (x, w, b0) => {
        if (x.refused)
          return {
            t:
              {
                owner_only: "Refused. Only the service owner can put records into the report. Nothing changed.",
                nothing_found: "Read the original job list first.",
                entries_incomplete:
                  "Refused. One operation has a gap in its entries. None of the records was used, and the report is unchanged.",
                times_do_not_fit:
                  "Refused. The times of one operation are out of order. None of the records was used, and the report is unchanged.",
                contradicts_receipt:
                  "Refused. One operation has a receipt, but its record says that it did not finish. None of the records was used, and the report is unchanged.",
              }[x.refused] || "Refused. A record does not agree with the report. None was used, and the report is unchanged.",
          };
        const r1 = R.run(w),
          g1 = R.group(r1),
          n1 = rateOf(r1, g1),
          t =
            PL(x.operations, "record") +
            " accepted: " +
            (g1.onTime - b0.on) +
            " on time, " +
            (g1.late - b0.late) +
            " late. " +
            (n1
              ? "On time was " + b0.rt + " and is now " + n1 + "."
              : "The rate is still not shown, because " + WHY[R.noRate(r1)][1] + ".");
        return { t, l: me + " accepted the found records (simulated). " + t };
      }),
    );
    const reaGo = once(() =>
      step({ k: "read" }, "D", "rd", (x) => ({
        t:
          "The same receipt came back. Added: " +
          x.attemptsAdded +
          " attempts, " +
          x.receiptsAdded +
          " receipts, " +
          (x.costAdded === "0" ? "no cost" : "cost not known") +
          ".",
        l: me + " read one receipt again (simulated). Nothing was added.",
      })),
    );
    // when the sources were read, one sentence for the first card and the review
    const added = gapsOf(R.world("week")) - W.ops.filter((o) => R.outcomeOf(o, R.NOW).reason === "events_missing").length,
      rd = " read on 15 Dec 2026, 10:00, after the week had closed.";
    const fresh =
      (again
        ? "Three sources" +
          rd +
          " " +
          R.GROUP_NAME[RDORG[s.xm]].replace("Test o", "O") +
          " was read again on 15 Dec 2026, after 11:00 (simulated)."
        : why === "missing_part"
          ? "Three sources" + rd + " Organisation C could not be read."
          : why === "read_too_early"
            ? "Three sources" + rd + " Organisation C was read on 13 Dec 2026, 23:59, too early."
            : "Four sources" + rd) + (added ? " " + PL(added, "missing record") + " added since (simulated)." : "");
    const more = !part
      ? ""
      : why === "missing_part"
        ? "Organisation C is not read yet, so more may be missing."
        : why === "read_too_early"
          ? "Organisation C was read too early, so more may be missing."
          : WHY[why][0] + ".";
    const left = unit.length ? PL(gb, "result") + " in " + unit.join(", ") + " left out, " + (all - gb) + " of " + all + " costed" : "";
    // ---- headline, reason and next step from the same report
    const N_ = gr.due,
      ndT = nd ? ", " + nd + " without a stored deadline" : "",
      known =
        PL(all, "operation") +
        (part ? " known so far: " : " read: ") +
        gr.onTime +
        " on time, " +
        un +
        " without evidence, " +
        gr.late +
        " late" +
        ndT +
        ".",
      so = part ? " (known so far, " + WHY[why][1] + ")" : "",
      can = s.xm !== "wrong_unit" && W.example !== "week" && W.example !== "wrong_unit";
    const hT = why
      ? "This cannot be stated. " + WHY[why][0] + "."
      : gr.range.low < gr.range.high
        ? "Between " + rt.replace(" to ", " and ") + " were on time. One exact figure cannot be stated."
        : rt + " were on time. All " + N_ + " results have evidence.";
    const hP = why
      ? ({
          missing_part: "Without it, nobody knows how many operations count, so any rate would be a guess. ",
          read_too_early: "Later results of that week may be missing, so any rate would be a guess. ",
          no_objective: "On time can only be judged against a deadline that was fixed at the request. ",
        }[why] || "") + known
      : un
        ? PL(un, "result has", "results have") +
          " a receipt but no record of when " +
          (un === 1 ? "it" : "they") +
          " finished. " +
          (gr.target === "undetermined"
            ? "The internal target of 90% lies inside this range, so nobody can say yet whether it was reached."
            : "The internal target of 90% was " + TGT[gr.target] + " in either case.")
        : "The internal target of 90% was " +
          TGT[gr.target] +
          " in this test week. " +
          PL(gr.late, "result was", "results were") +
          " late.";
    const cur = s.revs.length ? s.revs[s.revs.length - 1] : null,
      curOk = !!cur && cur.mark === rv.mark;
    const job = can ? (why === "no_objective" ? "deadline" : why ? "source" : "cost") : gaps ? "records" : unit.length ? "unit" : "late";
    const nxt = JOB[job]
      ? JOB[job][1]
      : job === "records"
        ? "Find the " + PL(gaps, "missing outcome") + " (INQ-0031)"
        : job === "unit"
          ? "The service owner checks the original record of the cost in " + unit.join(", ")
          : lc.secondAttempt +
            " of the " +
            gr.late +
            " late results needed a second attempt. Shorten the time before a silent worker is replaced.";
    const NX = w51
      ? {
          h: "Look at the week that has closed",
          p: "Nothing is due yet in the week of 14 to 20 Dec 2026, so there is nothing to judge.",
          b: "Go to the week of 7 to 13 Dec 2026",
          id: "hd",
        }
      : can
        ? {
            h: JOB[job][0],
            p: why
              ? WHY[why][0] + ". No rate is shown until " + (nd ? "it has been found." : "it has been read again.")
              : "The cost per result is not known while one cost is missing. The rate does not depend on it.",
            b: "Go to “Read the source again”",
            id: "nb",
            t: "Read the source again (simulated)",
            f: srcGo,
          }
        : gaps && !iE
          ? {
              h: "Investigate the " + PL(gaps, "missing record"),
              p: "They decide whether the internal target of 90% was reached. Opening the investigation changes no figure.",
              b: "Go to the investigation",
              id: "nb",
              t: "Investigate the " + PL(gaps, "missing record"),
              f: openE,
            }
          : gaps && !fd
            ? {
                h: "Read the original job list again",
                p: "INQ-0031 is open. The original list should still hold the entries that did not arrive. Reading it is simulated and starts no job.",
                b: "Go to INQ-0031",
                id: "is",
                t: "Go to INQ-0031",
              }
            : gaps
              ? {
                  h: "Accept the records that were found",
                  p:
                    "The service owner decides whether they go into the report." +
                    (s.who === "owner" ? "" : " The reliability role cannot do this."),
                  b: "Go to INQ-0031",
                  id: "is",
                  t: "Go to INQ-0031",
                }
              : job === "unit"
                ? {
                    h: "Check the cost in " + unit.join(", "),
                    p:
                      left +
                      ". The service owner checks the original cost record. That cannot be done on this page, and nothing is converted." +
                      (curOk ? " Version " + cur.n + " of the review says what was left out." : ""),
                    b: "See the cost per result",
                    id: "ct",
                    t: "See the cost per result",
                    i2: "ct",
                  }
                : curOk
                  ? {
                      h: "Nothing is left to do on this page",
                      p: "Version " + cur.n + " of the review matches the current figures. It has not been sent to anyone.",
                      b: "Go to the review",
                      id: "rh",
                      t: "See why results were late",
                      i2: "lt",
                    }
                  : {
                      h: "Look into the " + PL(gr.late, "late result"),
                      p: lateT(lc) + " Then prepare the weekly review.",
                      b: "See why results were late",
                      id: "lt",
                      t: "See why results were late",
                    };
    const seg = why
      ? []
      : [
          ["on", gr.onTime],
          ["unk", un],
          ["late", gr.late + gr.failed + gr.overdue],
        ]
          .filter((x) => x[1])
          .map(([q, n]) => ({ w: (n * 100) / N_ + "%", f: LOOK[q] }));
    const LO = 80,
      zx = (v) => Math.max(0, Math.min(100, ((v - LO) * 100) / (100 - LO))) + "%",
      lo = why ? 0 : (gr.range.low * 100) / N_,
      hi = why ? 0 : (gr.range.high * 100) / N_,
      one = lo === hi;
    const leg = [
      ["on", gr.onTime, "on time", ""],
      ["unk", un, "no evidence", "Receipt there, time unknown"],
      ["late", gr.late, "late", "Accepted after the deadline"],
      ...(nd ? [["nd", nd, "without a deadline", "No stored deadline, cannot be judged"]] : []),
    ].map(([q, n, a, b]) => ({ f: LOOK[q], n: String(n), a, b }));
    const altR = why
      ? "Rate not shown, because " + WHY[why][1] + ". " + known
      : "On time " +
        (one ? rt : "between " + rt.replace(" to ", " and ")) +
        " of " +
        PL(N_, "operation") +
        ": " +
        gr.onTime +
        " on time, " +
        un +
        " without evidence, " +
        gr.late +
        " late. Internal target 90%.";
    const OUTC = [
      ["On time", gr.onTime, "Accepted within 10 minutes", "On time"],
      ["No evidence", un, "Receipt there, but no record of when it finished", "Low end no, high end yes"],
      ["Late", gr.late, "Accepted, but after the deadline", "Failure against the deadline"],
      ["Failed", gr.failed, "Ended without a result", "Failure against the deadline"],
      ["Overdue", gr.overdue, "Deadline passed and still no result", "Failure against the deadline"],
      ["Cancelled by the customer in time", gr.excluded, "Checked, and asked for before the deadline", "Not counted"],
      ...(nd ? [["No stored deadline", nd, "Read, but cannot be judged", "Not judged, so no rate is shown"]] : []),
    ].map(([a, b, c, d]) => ({ a, b: String(b), c, d }));
    // ---- attempts
    const bw = (n) => (n * 100) / Math.max(120, rc.attempts) + "%",
      BR = [
        ["Operations asked for", rc.operations, [[rc.first, "on"]], ""],
        [
          "Attempts",
          rc.attempts,
          [
            [rc.first, "on"],
            [rc.second, "unk"],
          ],
          rc.first + " first and " + rc.second + " second attempts, because " + PL(rc.silent, "first worker") + " went silent",
        ],
        ["Accepted receipts", rc.receipts, [[rc.receipts, "on"]], ""],
        ["Repeated reads", rc.reads, [[rc.reads, "line"]], "Not operations: an answer was lost and asked for again"],
      ].map(([a, n, q, b], i) => ({
        a,
        n: String(n),
        b,
        x: !!b,
        q: q.map(([v, f]) => ({
          w: bw(v),
          f:
            f === "line"
              ? "transparent"
              : f === "unk"
                ? "repeating-linear-gradient(135deg, var(--prit) 0px, var(--prit) 3px, var(--bg) 3px, var(--bg) 8px)"
                : LOOK[f],
          b: "2px solid var(--prit)",
        })),
        i,
      }));
    const df = rc.differences.every((x) => x === 0);
    // ---- cost
    const inp = R.input(W),
      sl = (c) => {
        const n = inp.parts
          .flatMap((p) => (p.readAt !== null ? p.operations : []))
          .filter((o) => o.attempts === 2 && o.cost && o.cost.currency === c).length;
        return R.money(String(n * R.FIRST[c]), c);
      };
    const CT = ["USD", "EUR"].map((c) => ({
      a: c,
      b: sp[c] === null ? "Not known, one cost is missing" : (part ? "At least " : "") + R.money(sp[c], c),
      c: gr.perReceipt[c] ? String(gr.perReceipt[c].results) : why ? "Not shown" : "Not known",
      d: why ? "Not shown" : sp[c] === null ? "Not known" : costOf(r, gr, c),
      e: budOf(rv, c),
    }));
    const cK = why ? "Not shown" : sp.USD === null ? "Not known" : ["USD", "EUR"].map((c) => costOf(r, gr, c)).join(" and "),
      altC =
        !why && un && gr.cost.USD
          ? "If only results with a known time counted (" +
            gr.cost.USD.results +
            " and " +
            gr.cost.EUR.results +
            "), it would be " +
            R.each(gr.cost.USD, "USD").text +
            " and " +
            R.each(gr.cost.EUR, "EUR").text +
            ". The proposed code counts that way. The rule is to divide by the results that finished successfully. This page counts a result when its receipt was accepted, also a late one" +
            (unit.length ? " with a cost in USD or EUR" : "") +
            "."
          : "";
    // ---- sources
    const PT = inp.parts.map((q) => ({
      a: R.GROUP_NAME[q.id].replace("Test o", "O"),
      b: q.readAt === null ? "Not known" : String(q.operations.length),
      c:
        q.readAt === null
          ? "Not read"
          : again && q.id === RDORG[s.xm]
            ? "15 Dec, after 11:00 (simulated)"
            : new Date(q.readAt).getUTCDate() + " Dec, " + HM(q.readAt),
      d: r.sources.missing.includes(q.id) ? "Missing" : r.sources.early.includes(q.id) ? "Too early, before 14 Dec, 00:00" : "Complete",
    }));
    // ---- days and times
    const DY = R.daily(W).map((d) => ({
      a: d.day + " Dec",
      n: String(d.day),
      b: String(d.admitted),
      c: String(d.onTime),
      d: String(d.unknown),
      e: String(d.late),
      f: String(d.noDeadline),
      q: [
        ["nd", d.noDeadline],
        ["late", d.late],
        ["unk", d.unknown],
        ["on", d.onTime],
      ]
        .filter((x) => x[1])
        .map(([f, v]) => ({ h: v * 8 + "px", f: LOOK[f] })),
    }));
    const ql = gr.queueMs,
      el = gr.executionMs,
      tm = (x) => "half within " + R.duration(x.p50) + ", 95 of 100 within " + R.duration(x.p95);
    // ---- review
    const rvGo = once(() => {
      this.lastF = "rm1527";
      const q = this.state;
      if (!["owner", "reliability"].includes(q.who)) return;
      const pr = R.noteProblem(q.note);
      if (pr) {
        this.lastF = "nt1527";
        set({ ne: NOTE[pr], mg: {} });
        foc("nt1527");
        return;
      }
      const n = q.note.trim(),
        old = q.revs.find((v) => v.mark === rv.mark && v.note === n);
      if (old)
        return tell("R", "rm", "Version " + old.n + " already holds the same figures and the same note. Nothing was added.", {
          ne: "",
          rvO: old.n,
        });
      const k = q.revs.length + 1,
        L = [
          ["What is counted", "Test backtests on demo data, 7 to 13 Dec 2026, COH-W50, version 1"],
          ["Sources", fresh],
          ["Operations", part ? all + so : String(all)],
          ...(nd ? [["No stored deadline", String(nd) + ", so no rate is shown"]] : []),
          ["On time", rt || "Not shown, because " + WHY[why][1]],
          ["Internal target", "90% within 10 minutes: " + TGT[gr.target]],
          ["No evidence", un + so],
          ["Late, failed, overdue", gr.late + ", " + gr.failed + ", " + gr.overdue + so],
          ["Why late", lateT(lc) + so],
          ["Second attempts", rc.second + so],
          ["Waiting time", tm(ql) + " (from " + ql.sample + ")" + so],
          ["Calculation time", tm(el) + " (from " + el.sample + ")" + so],
          [
            "Test budget used",
            sp.USD === null
              ? budOf(rv, "USD")
              : budOf(rv, "USD") + " and " + budOf(rv, "EUR").toLowerCase().replace("eur", "EUR") + (left ? ". " + left : ""),
          ],
          [
            "Cost per result",
            why || sp.USD === null
              ? costOf(r, gr, "USD")
              : costOf(r, gr, "USD") + " and " + costOf(r, gr, "EUR") + (left ? ". " + left : ""),
          ],
          ["Next step", nxt],
          ["Note", n],
          ["Demo fingerprint", rv.mark],
        ];
      set({
        revs: [...q.revs, { n: k, mark: rv.mark, note: n, who: me, L }],
        rvO: k,
        note: "",
        ne: "",
        mg: { at: "R", t: "Version " + k + " of the review is kept on this page. It was not sent to anyone." },
        log: logd(me + " prepared version " + k + " of the weekly review (on this page only)."),
      });
      foc("rm1527");
    });
    const RV = s.revs
      .slice()
      .reverse()
      .map((v) => ({
        ...ex(v.n, s.rvO, "v" + v.n + "1527"),
        tog: () => set({ rvO: this.state.rvO === v.n ? 0 : v.n }),
        a: "Version " + v.n,
        b: v.who + ", " + DAY,
        c: v.mark === rv.mark ? "Matches the current figures" : "Older than the current figures",
        col: v.mark === rv.mark ? BLU : AMB,
        L: kv(v.L),
      }));
    const rh = REH(s.hr, s.ls),
      al = AR(s.sc),
      uT = R.rangeText(rh.u.range),
      kT = R.rangeText(rh.k.range),
      toT = rh.lo === rh.hi ? rh.lo + " of " + rh.n + ", " + R.pct(rh.lo, rh.n) + "%" : rh.lo + " to " + rh.hi + " of " + rh.n;
    const TG = (k, t) => ({
      [k + "T"]: (s[k] ? "Hide " : "Show ") + t,
      [k + "F"]: () => set({ [k]: !this.state[k] }),
      [k + "P"]: s[k] ? "true" : "false",
      [k + "O"]: !!s[k],
    });
    if (!full && s.tab !== "primary")
      Object.keys(base.is).forEach((q) => {
        base.is[q] = q === "denied";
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
        full,
        ok,
        w51,
        none: !full,
        org: full ? "GeFi service, internal (demo)" : "Northwind Analytics (demo)",
        crumb: full ? "/admin/operations (proposed page)" : "",
        h1T: full ? "Results of the service, week by week" : "Service report",
        h1P: full
          ? "One operation is one requested test backtest on demo data, however many attempts it needs. All are invented tests of the whole service, not records of Northwind or of any customer. Internal report, no promise to customers. Demo clock: 15 Dec 2026, 11:00 UTC. All times are UTC."
          : "This page belongs to the operators of the service.",
        wks: [
          ch(s.wk === "50", "7 to 13 Dec 2026, COH-W50", () => set({ wk: "50", mg: {} })),
          ch(s.wk === "51", "14 to 20 Dec 2026, COH-W51, still running", () => set({ wk: "51", mg: {} })),
        ],
        k1: rt || "Not shown",
        k1s: rt ? (un ? "For " + PL(un, "result") + " the time is not known" : "Every result has evidence") : "Because " + WHY[why][1],
        k2: rc.receipts + " of " + all + (part ? " known" : ""),
        k2s: "Accepted says nothing about when",
        k3: rc.attempts + (part ? " known" : ""),
        k3s: rc.first + " first, " + rc.second + " second. " + PL(rc.reads, "repeated read") + " added none",
        k4: cK.replace(/ (?=\d)/g, "\u00a0"),
        k4s: why
          ? "Because " + WHY[why][1]
          : sp.USD === null
            ? "One cost is missing"
            : "All attempts included" + (unit.length ? ". 1 result in " + unit.join(", ") + " left out" : ""),
        hT,
        hP,
        rs: !why,
        zt: one ? "translateX(-50%)" : "translateX(-100%)",
        niA: why
          ? "A missing rate does not mean a bad rate."
          : one
            ? rt + " is not a rate for customers."
            : rt.split(" to ")[1] + " is not a likely value.",
        niB: why
          ? part
            ? "It only means that the sources are not complete."
            : "It only means that one operation cannot be judged without its deadline."
          : one
            ? "It describes invented test operations only."
            : "It is what the rate would be if every result without evidence was on time.",
        noR: !!why,
        noT: "Rate not shown, because " + (why ? WHY[why][1] : "") + ".",
        altR,
        seg,
        z1: zx(lo),
        zw: one ? "4px" : "calc(" + zx(hi) + " - " + zx(lo) + ")",
        zb: one ? BLU : AMB,
        zf: one ? BLU : LOOK.unk,
        zl: zx(lo),
        zr: zx(hi),
        zlT: rt && !one ? rt.split(" to ")[0] : rt || "",
        zrT: one ? "" : rt ? rt.split(" to ")[1] : "",
        two_: !why && !one,
        tg: zx(90),
        leg,
        fresh,
        nbT: NX.t || "",
        nbF: NX.f || (() => foc((NX.i2 || NX.id) + "1527")),
        mA: say_("A"),
        ...TG("oc", "every outcome"),
        OUTC,
        isT: inqT(!!iE, gaps, fd, added, more),
        enP: gaps
          ? (added
              ? "Some entries of 11 Dec 2026, 08:30 to 11:30, are still missing."
              : "The entries of 11 Dec 2026, 08:30 to 11:30, did not reach this report.") +
            " They say when " +
            PL(gaps, "operation") +
            " finished. This changes the answer."
          : "The entries of 11 Dec 2026, 08:30 to 11:30, had not reached this report. " +
            (part ? "Those known so far have been added." : "They have been added."),
        enK: (part ? "Known so far: " : "") + PL(gaps, "outcome") + " open",
        mI: say_("I"),
        i1: !iE && gaps > 0 && !can,
        i1L: !iE && gaps > 0 && can,
        i1T: "Open INQ-0031 for the " + PL(gaps, "missing record"),
        i1F: openE,
        i2: !!iE && gaps > 0 && !fd,
        i2F: seaGo,
        i3: !!iE && fd > 0,
        i3O: s.who === "owner",
        i3R: s.who !== "owner",
        i3T: "Accept " + PL(fd, "found record") + " (simulated)",
        i3F: accGo,
        flt: s.flt,
        setFlt: (e) => set({ flt: e.target.value, mg: {} }),
        trP_: "Traces of 10 Dec 2026, 14:00 to 15:30, were lost. They help to find technical faults. They are not results. This changes no figure.",
        trK: "0 outcomes changed",
        tsT: iT
          ? "INQ-0032 is open: find out why the traces were not received. Lost traces cannot be brought back."
          : "Not opened yet. " + trL + " of " + tr.expected + (part ? " known" : "") + " attempts have no trace.",
        mT: say_("T"),
        t1: !iT,
        t1F: openT,
        ...TG("li", "the limits of the proposed calculation"),
        BR,
        brT: df
          ? (part ? "Known so far: " : "") +
            PL(rc.first, "operation") +
            " needed " +
            PL(rc.attempts, "attempt") +
            " and gave " +
            PL(rc.receipts, "accepted receipt") +
            "."
          : "Attempts and receipts do not fit together.",
        brP:
          rc.attempts +
          " attempts less " +
          PL(rc.silent, "silent first worker") +
          " leaves " +
          rc.receipts +
          " receipts." +
          (df ? "" : " The difference must be explained first."),
        rdT: PL(rc.reads, "repeated read") + " added 0 attempts, 0 receipts and no cost.",
        mD: say_("D"),
        reaGo,
        ...TG("rl", "the repeated reads"),
        RL: R.readsOf(W).map((x) => ({
          a: x.at < R.READ ? ON(x.at) : DAY + " (simulated)",
          b: "The same receipt",
          c: "0 attempts, no cost",
        })),
        CT,
        ctT: why
          ? "Not shown, because " + WHY[why][1] + "."
          : sp.USD === null
            ? "Not known, because one cost is missing. A missing cost is not zero."
            : ["USD", "EUR"].map((c) => costOf(r, gr, c)).join(" and ") +
              " for each result that finished successfully" +
              (unit.length ? " with a cost in USD or EUR" : "") +
              ".",
        ctP:
          (sp.USD === null
            ? ""
            : (part ? "In the part that was read, the silent first attempts cost " : "The silent first attempts are included: ") +
              sl("USD") +
              " and " +
              sl("EUR") +
              ". ") +
          "Failed and cancelled operations are included too. Currencies are never added together." +
          (unit.length ? " One result in " + unit.join(", ") + " is left out of both lines." : ""),
        altC,
        PT,
        ptT:
          why === "missing_part"
            ? "Three of four sources were read."
            : why === "read_too_early"
              ? "One source was read too early."
              : "All four sources were read after the week had closed" + (nd ? ", but one operation has no stored deadline" : "") + ".",
        unT: unit.length
          ? "Unit check: 1 cost in " + unit.join(", ") + ", which nobody expected."
          : "Unit check: only USD and EUR, as expected.",
        nuT: "Missing-value check: " + PL(r.checks.nulls.objective, "deadline") + " and " + PL(r.checks.nulls.cost, "cost") + " missing.",
        ...TG("ca", "six cases with and without a rate"),
        CASES,
        DY,
        dyC: "Operations by day of request" + (part ? ", known so far" : ""),
        dyA:
          "Operations by day of request" +
          (part ? ", known so far" : "") +
          ". " +
          DY.map(
            (d) =>
              d.a +
              ": " +
              d.c +
              " on time, " +
              d.d +
              " without evidence, " +
              d.e +
              " late" +
              (d.f === "0" ? "" : ", " + d.f + " without a stored deadline"),
          ).join(". ") +
          ".",
        ltT: PL(gr.late, "result was", "results were") + " late" + (part ? " in the part that was read" : "") + ". " + lateT(lc),
        ltP:
          "Late by between " +
          R.duration(lc.lateBySeconds[0] * 1000) +
          " and " +
          R.duration(lc.lateBySeconds[lc.lateBySeconds.length - 1] * 1000) +
          ". Waiting before the first start: " +
          tm(ql) +
          ". Calculation with pauses: " +
          tm(el) +
          ". Both from " +
          PL(ql.sample, "operation") +
          (ql.sample < all
            ? ". Left out: " +
              [un ? PL(un, "operation") + " without a record of the times" : "", nd ? nd + " without a stored deadline" : ""]
                .filter(Boolean)
                .join(", ")
            : "") +
          ".",
        nd1: !!nd,
        nd0: !nd,
        ...TG("dy", "the days as a table"),
        ...TG("cn", "a cancellation test"),
        ...TG("dq", "other deadlines"),
        DQ:
          s.dq && !why
            ? [300, 480, 600, 900].map((q) => {
                const y = R.withDeadline(W, q);
                return {
                  a: q / 60 + " minutes" + (q === 600 ? ", the fixed deadline" : ""),
                  b: String(y.onTime),
                  c: String(y.unknown),
                  d: String(y.failures),
                };
              })
            : [],
        dqY: !!s.dq && !why,
        dqN: !!s.dq && !!why,
        dqW: "Not shown, because " + (why ? WHY[why][1] : "") + ".",
        cv: s.cv,
        setCv: (e) => set({ cv: e.target.value }),
        cc: s.cc,
        setCc: (e) => set({ cc: e.target.value }),
        ce: s.ce,
        setCe: (e) => set({ ce: e.target.value }),
        cxT: CXR(s.cv, s.cc, s.ce),
        hr: s.hr,
        setHr: (e) => set({ hr: e.target.value }),
        ls: s.ls,
        setLs: (e) => set({ ls: e.target.value }),
        rhT: "Users: " + uT + " on time. Automatic checks: " + kT + ".",
        rhL: kv([
          [
            "User operations",
            rh.u.onTime +
              " of " +
              rh.u.due +
              " on time" +
              (rh.u.failed ? ", " + rh.u.failed + " failed" : "") +
              (rh.u.unknown ? ", " + rh.u.unknown + " without evidence" : ""),
          ],
          ["Target of 95%", TGT[rh.u.target][0].toUpperCase() + TGT[rh.u.target].slice(1)],
          ["Automatic checks", rh.k.onTime + " of " + rh.k.due + " on time"],
          ["Mixed together", toT + ". Not used"],
          ["Traces received", rh.tr.received + " of " + rh.tr.expected],
          ["Alert", rh.al.length ? rh.al.join(". ") : "None"],
        ]),
        scs: Object.keys(ALS).map((q) => ch(s.sc === q, ALS[q][0], () => set({ sc: q }))),
        AL: al.rows,
        alC: "Alert for the failed hour, 14 Dec 2026: " + PL(al.sent, "message") + " in the test inbox",
        ...TG("am", "the alert step by step"),
        pvT: PV.found + " of " + PV.recs + " exported records contain the private text.",
        pvP:
          "A made-up private text was hidden in " +
          PV.tried +
          " places. Before the filter, " +
          PV.raw +
          " of " +
          PV.tried +
          " contained it. The filter replaced " +
          PV.other +
          " values and dropped " +
          PV.dropped +
          " fields or lines.",
        pvN:
          PV.n.tried +
          " invented week names became " +
          PV.n.series +
          " name, “other”, and all " +
          PV.n.other +
          " were counted, so an overflow stays visible.",
        PVR: PV.rows,
        ...TG("px", "the six places"),
        rhH: !cur
          ? "No review has been prepared yet."
          : curOk
            ? "Version " + cur.n + " matches the current figures."
            : "Version " + cur.n + " is older than the current figures. Prepare a new one.",
        rvP: "Next corrective action, from the figures: " + nxt + (/\.$/.test(nxt) ? "" : "."),
        note: s.note,
        setNote: (e) => set({ note: e.target.value, ne: "", mg: mg.at === "R" ? {} : mg }),
        ne: s.ne,
        rvGo,
        mR: say_("R"),
        RV,
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who) set({ who: e.target.value, mg: {}, note: "", ne: "", flt: "ok" });
        },
        exv: "",
        setEx: (e) => {
          const v = e.target.value;
          if (!v) return;
          set({
            xm: v,
            acts: [],
            revs: [],
            rvO: 0,
            wk: "50",
            mg: {},
            flt: "ok",
            note: "",
            ne: "",
            log: [{ t: DAY + ": Loaded an example. Investigations, kept reviews and earlier entries of this list were cleared." }],
          });
          foc("hd1527");
        },
        w50: () => {
          set({ wk: "50", mg: {} });
          foc("hd1527");
        },
        nxH: NX.h,
        nxP: NX.p,
        nxB: NX.b,
        dnH: "This report is not open to you",
        dnP: full
          ? "This is what a person without access reads: “This report is about the whole service. Only its operators can open it.” The administrator of one organisation is not an operator of the service. The button resets the demo and opens the page as A. Okafor."
          : "This report is about the whole service. Only its operators can open it.",
        dnB: full ? "See the page as A. Okafor" : "Back to the page",
        back: {
          next: () => {
            set({ tab: "primary", ...(w51 ? { wk: "50", mg: {} } : {}) });
            foc(NX.id + "1527");
          },
          empty: this.back({ wk: "51" }, "em1527"),
          denied: full
            ? this.back({ who: "okafor" }, "dn1527")
            : () => {
                set({ tab: "primary" });
                foc("dn1527");
              },
          stale: this.back({ xm: "early" }, "hd1527"),
          rec: this.back({ xm: "missing" }, "hd1527"),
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
