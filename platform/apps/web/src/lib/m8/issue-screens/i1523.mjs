// #1523 Pre-run cost sheet with cap and settlement: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const B = BigInt,
    no = (refused, more) => ({ refused, ...more }),
    sum = (a) => a.reduce((t, x) => t + B(x), 0n),
    up = (v, by) => (v + by - 1n) / by;
  const at = (day, time) => Date.parse("2026-12-" + String(day).padStart(2, "0") + "T" + (time.length === 5 ? time + ":00" : time) + "Z");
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
  const mark = (v) => {
    const s = canon(v);
    let a = 0x811c9dc5,
      b = 0x1b873593;
    for (let i = 0; i < s.length; i++) {
      a = Math.imul(a ^ s.charCodeAt(i), 16777619);
      b = Math.imul(b ^ s.charCodeAt(i), 2246822519) ^ (b >>> 13);
    }
    return [a, b].map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
  };
  const usd = (c, cur = "USD") => {
    if (c === null || c === undefined) return "Not known";
    const n = B(c),
      p = (n < 0n ? -n : n).toString().padStart(3, "0");
    return cur + " " + (n < 0n ? "\u2212" : "") + p.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ",") + "." + p.slice(-2);
  };
  const micros = (m) => {
    const n = B(m);
    return n % 10000n === 0n ? usd(n / 10000n) : "USD " + n / 1000000n + "." + String(n % 1000000n).padStart(6, "0");
  };
  const cents = (t) => {
    const m = /^(?:USD\s*)?(\d{1,3}(?:,\d{3})+|\d{1,12})(?:\.(\d{1,2}))?$/i.exec(String(t ?? "").trim());
    return m ? String(B(m[1].replace(/,/g, "")) * 100n + B((m[2] || "").padEnd(2, "0"))) : null;
  };

  const PARTS = ["compute", "storage", "transfer", "coordination", "data_rights", "fee"];
  const NAMES = {
    compute: "Compute",
    storage: "Storage",
    transfer: "Transfer",
    coordination: "Coordination",
    data_rights: "Data rights",
    fee: "Service fee",
  };
  const UNITS = {
    compute: "CPU second",
    storage: "million bytes",
    transfer: "million bytes",
    coordination: "attempt",
    data_rights: "run",
    fee: "run",
  };
  const rate = (micros, perUnits, evidence) => ({ micros, perUnits, evidence });
  const CARDS = [
    {
      id: "RC-SYN-03",
      revision: 1,
      region: "US",
      currency: "USD",
      digits: 2,
      from: at(1, "00:00"),
      until: at(16, "00:00"),
      rates: {
        compute: rate("10000", 1, "EV-1"),
        storage: rate("300000", 1000000, "EV-2"),
        transfer: rate("100000", 1000000, "EV-3"),
        coordination: rate("150000", 1, "EV-4"),
        data_rights: rate("500000", 1, "EV-5"),
        fee: rate("250000", 1, "EV-6"),
      },
    },
    {
      id: "RC-SYN-03",
      revision: 2,
      region: "US",
      currency: "USD",
      digits: 2,
      from: at(16, "00:00"),
      until: Date.parse("2027-01-01T00:00:00Z"),
      rates: {
        compute: rate("10000", 1, "EV-7"),
        storage: rate("300000", 1000000, "EV-8"),
        transfer: rate(null, 1000000, null),
        coordination: rate("150000", 1, "EV-9"),
        data_rights: rate("500000", 1, "EV-10"),
        fee: rate("250000", 1, "EV-11"),
      },
    },
  ];
  const cardAt = (t) => CARDS.find((c) => t >= c.from && t < c.until) || null;
  const SPEC = {
    run: "RUN-2361",
    project: "PRJ-014",
    model: "MDL-0007 v1.3",
    data: "DS-031 v3",
    snapshot: "SNAP-0031-v3",
    purpose: "synthetic evaluation",
    cpuSeconds: 1100,
    artifactBytes: 6000000,
    inputBytes: 1000000,
    maxAttempts: 2,
    memoryBytes: 2000000000,
    wallMinutes: 60,
    slots: 1,
    capMicros: "15000000",
  };
  const EXPECTED = { compute: "900", storage: "5000000", transfer: "6000000", coordination: "1", data_rights: "1", fee: "1" };
  const VALID = 10 * 3600000,
    LEASE = 300000;

  const maximum = (s) => ({
    compute: String(Math.ceil(s.cpuSeconds)),
    storage: String(s.artifactBytes),
    transfer: String(B(s.inputBytes) * B(s.maxAttempts) + B(s.artifactBytes)),
    coordination: String(s.maxAttempts),
    data_rights: "1",
    fee: "1",
  });
  function price(spec, expected, card, t, valid = VALID) {
    if (!card || t < card.from || t >= card.until) return no("rate_card_unavailable");
    const most = maximum(spec),
      lines = [];
    for (const part of PARTS) {
      const r = card.rates[part];
      if (r.micros === null || r.evidence === null) return no("rate_unavailable", { part });
      if (B(expected[part]) > B(most[part])) return no("estimate_exceeds_ceiling", { part });
      const cost = (u) => String(up(B(u) * B(r.micros), B(r.perUnits)));
      lines.push({ part, units: expected[part], most: most[part], estimate: cost(expected[part]), maximum: cost(most[part]) });
    }
    const per = 10n ** B(6 - card.digits),
      cap = B(spec.capMicros),
      total = (f) => up(sum(lines.map((l) => l[f])), per);
    if (cap === 0n || cap % per !== 0n) return no("cap_not_in_minor_units");
    if (total("estimate") * per > cap) return no("estimate_exceeds_cap");
    return {
      spec: { ...spec },
      specMark: mark(spec),
      card: { id: card.id, revision: card.revision, from: card.from, mark: mark(card) },
      region: card.region,
      currency: card.currency,
      lines,
      estimate: String(total("estimate")),
      maximum: String(total("maximum")),
      cap: String(cap / per),
      issued: t,
      expires: Math.min(t + valid, card.until),
    };
  }

  const RIGHTS = {
    lindqvist: ["write", "read"],
    okafor: ["read"],
    haddad: ["read"],
    weber: [],
    park: [],
    service: ["work", "recover", "read"],
  };
  const can = (who, right) => (RIGHTS[who] || []).includes(right);
  const world = (o) => ({
    spec: { ...SPEC },
    quotes: [],
    asked: [],
    approvals: [],
    job: null,
    held: null,
    costs: [],
    adjusted: [],
    settled: null,
    budget: "50000",
    others: "0",
    slots: 1,
    slotsUsed: 0,
    log: [],
    ...o,
  });
  const note = (w, t, who, k, more) => {
    w.log.push({ t, who, k, ...more });
    return { ok: true, ...more };
  };
  const live = (q, t) => t < q.expires;
  const current = (w) => w.quotes[w.quotes.length - 1] || null;
  const approvedFor = (w, t) =>
    w.quotes.find((q) => q.specMark === mark(w.spec) && w.approvals.some((a) => a.n === q.n) && live(q, t)) || null;
  const late = (w) => String(sum(w.adjusted.map((e) => e.amount)));
  const committed = (w) => String(B(w.others) + (w.held ? (w.settled ? B(w.settled.cost) + B(late(w)) : B(w.held.cap)) : 0n));
  const fits = (budget, used, cap) => budget !== null && B(used) + B(cap) <= B(budget);

  function quote(w, who, t, expected = EXPECTED, card = cardAt(t)) {
    if (!can(who, "write")) return no("not_found");
    const q = price(w.spec, expected, card, t);
    if (q.refused) return q;
    const m = mark(q),
      old = w.quotes.find((x) => x.content === m);
    if (old) return { ok: true, repeat: true, n: old.n }; // the same quote at the same moment is one quote
    q.content = m;
    q.n = w.quotes.length + 1;
    q.id = "QT-0158";
    q.mark = mark(q);
    w.quotes.push(q);
    return note(w, t, who, "quoted", { n: q.n });
  }
  function ask(w, who, t, n) {
    if (!can(who, "write")) return no("not_found");
    const q = w.quotes.find((q) => q.n === n);
    if (!q) return no("not_found");
    if (!live(q, t)) return no("quote_expired");
    if (w.asked.some((a) => a.n === n)) return { ok: true, repeat: true };
    w.asked.push({ n, t, who });
    return note(w, t, who, "asked", { n });
  }
  function approve(w, who, t, n, capCents, currency = "USD") {
    if (!can(who, "read")) return no("not_found");
    const q = w.quotes.find((q) => q.n === n);
    if (!q) return no("not_found");
    if (who !== "okafor") return no("budget_owner_required");
    if (!live(q, t)) return no("quote_expired");
    if (capCents !== q.cap || currency !== q.currency) return no("cap_mismatch");
    if (w.approvals.some((a) => a.n === n)) return { ok: true, repeat: true };
    w.approvals.push({ n, t, who, cap: q.cap });
    return note(w, t, who, "approved", { n });
  }
  function allowed(w, t) {
    if (w.held) return w.settled ? no("settled") : { ok: true, quote: w.held.n };
    if (w.job && w.job.stage !== "waiting") return no("job_not_reservable");
    const q = approvedFor(w, t);
    if (!q) return no("no_valid_approval");
    if (w.budget === null) return no("budget_unknown");
    if (!fits(w.budget, committed(w), q.cap)) return no("budget_too_small");
    return { ok: true, quote: q.n };
  }
  function start(w, who, t) {
    if (!can(who, "write")) return no("not_found");
    if (w.job) return { ok: true, repeat: true };
    const a = allowed(w, t);
    if (a.refused) return a;
    w.job = { stage: "waiting", specMark: mark(w.spec), attempts: [], leaseUntil: null, stopped: false };
    return note(w, t, who, "started");
  }
  function claim(w, t) {
    const j = w.job;
    if (!j || j.stage !== "waiting" || j.attempts.length >= w.spec.maxAttempts) return no("job_not_reservable");
    const a = allowed(w, t);
    if (a.refused) return a;
    if (w.slotsUsed + 1 > w.slots) return no("capacity_reserved");
    if (!w.held) w.held = { id: "RES-0158", n: a.quote, cap: w.quotes.find((q) => q.n === a.quote).cap, t };
    w.slotsUsed++;
    j.attempts.push({ n: j.attempts.length + 1, from: t, to: null, end: null });
    j.stage = "running";
    j.leaseUntil = t + LEASE;
    j.stopped = false;
    return note(w, t, "service", "claimed", { attempt: j.attempts.length });
  }
  const over = (w, t, end) => {
    const j = w.job,
      a = j.attempts[j.attempts.length - 1];
    a.to = t;
    a.end = end;
    j.leaseUntil = null;
    w.slotsUsed--;
  };
  const renew = (w, t) => {
    const j = w.job;
    if (!j || !j.leaseUntil || t >= j.leaseUntil || j.stage !== "running") return no("stale_worker_lease");
    j.leaseUntil = t + LEASE;
    return { ok: true };
  };
  const confirmStop = (w, t) => {
    if (!w.job || !w.job.leaseUntil) return no("nothing_running");
    if (w.job.stopped) return { ok: true, repeat: true };
    w.job.stopped = true;
    return note(w, t, "service", "stop_proved");
  };
  function takeBack(w, t) {
    const j = w.job;
    if (!j) return no("not_found");
    if (!j.leaseUntil || t < j.leaseUntil) return no("lease_not_expired");
    if (!j.stopped) return no("worker_stop_unconfirmed");
    over(w, t, "cancelled in start-up");
    j.stage = j.stage === "stopping" ? "cancelled" : j.attempts.length >= w.spec.maxAttempts ? "failed" : "waiting";
    return note(w, t, "service", "taken_back", { stage: j.stage });
  }
  function cancel(w, who, t) {
    if (!can(who, "write")) return no("not_found");
    const j = w.job;
    if (!j) return no("not_found");
    if (!["waiting", "running"].includes(j.stage)) return { ok: true, repeat: true };
    j.stage = j.leaseUntil ? "stopping" : "cancelled";
    return note(w, t, who, "cancel_asked");
  }
  function finishCancel(w, t) {
    const j = w.job;
    if (!j || !j.leaseUntil || t >= j.leaseUntil) return no("stale_worker_lease");
    if (j.stage !== "stopping") return no("cancellation_not_requested");
    if (!j.stopped) return no("worker_stop_unconfirmed");
    over(w, t, "cancelled by a person");
    j.stage = "cancelled";
    return note(w, t, "service", "cancelled");
  }
  function complete(w, t) {
    const j = w.job;
    if (!j || !j.leaseUntil || t >= j.leaseUntil) return no("stale_worker_lease");
    if (j.stage !== "running") return no("cancellation_requested");
    if (!j.stopped) return no("worker_stop_unconfirmed");
    over(w, t, "completed");
    j.stage = "completed";
    return note(w, t, "service", "completed");
  }

  const same = (a, b) => ["ref", "attempt", "currency", "amount", "amends"].every((k) => a[k] === b[k]);
  function cost(w, who, t, e) {
    e = { amends: null, currency: "USD", ...e };
    if (!/^(0|-?[1-9][0-9]*)$/.test(e.amount) || !/^[A-Z]{3}$/.test(e.currency)) return no("invalid_entry");
    if (e.amends === null && e.amount[0] === "-") return no("negative_cost");
    if (!can(who, "recover")) return no("not_found");
    if (!w.held || !w.job.attempts.some((a) => a.n === e.attempt)) return no("not_found");
    const known = [...w.costs, ...w.adjusted],
      old = known.find((x) => x.ref === e.ref);
    if (old) return same(old, e) ? { ok: true, repeat: true } : no("cost_conflict");
    if (e.currency !== w.quotes.find((q) => q.n === w.held.n).currency) return no("currency_mismatch");
    if (e.amends !== null) {
      if (!known.some((x) => x.ref === e.amends && x.amends === null && x.attempt === e.attempt)) return no("amended_cost_unknown");
      if (sum(known.filter((x) => x.ref === e.amends || x.amends === e.amends).map((x) => x.amount)) + B(e.amount) < 0n)
        return no("negative_cost");
    }
    (w.settled ? w.adjusted : w.costs).push({ ...e, t });
    return note(w, t, who, w.settled ? "adjusted" : "cost", { ref: e.ref });
  }
  function settle(w, who, t) {
    if (!can(who, "recover")) return no("not_found");
    if (!w.job || !w.held) return no("not_found");
    if (w.settled) return { ok: true, repeat: true, settled: w.settled };
    if (!["completed", "failed", "cancelled"].includes(w.job.stage) || w.job.leaseUntil) return no("worker_stop_unconfirmed");
    const open = w.job.attempts.filter((a) => !w.costs.some((e) => e.attempt === a.n)).map((a) => a.n);
    if (open.length) return no("cost_unknown", { attempts: open });
    const c = sum(w.costs.map((e) => e.amount)),
      cap = B(w.held.cap),
      more = c > cap ? c - cap : 0n;
    w.settled = { id: "SET-0158", cost: String(c), released: String(more > 0n ? 0n : cap - c), over: String(more), currency: "USD", t };
    return note(w, t, who, "settled", { settled: w.settled });
  }
  function summary(w) {
    const q = w.held
      ? w.quotes.find((q) => q.n === w.held.n)
      : [...w.quotes].reverse().find((q) => w.approvals.some((a) => a.n === q.n)) || current(w);
    if (!q) return null;
    return {
      n: q.n,
      estimate: q.estimate,
      proposedCap: q.cap,
      cap: w.approvals.some((a) => a.n === q.n) ? q.cap : null,
      reserved: w.held && !w.settled ? w.held.cap : "0",
      cost: w.settled ? w.settled.cost : null,
      adjustments: w.settled ? late(w) : null,
      after: w.settled ? String(B(w.settled.cost) + B(late(w))) : null,
    };
  }
  function compare(w, lines) {
    if (new Set(lines.map((l) => l.ref)).size !== lines.length) return no("duplicate_invoice_line");
    const known = [...w.costs, ...w.adjusted],
      ours = (ref) => {
        const e = known.filter((x) => x.ref === ref || x.amends === ref);
        return e.length ? { amount: String(sum(e.map((x) => x.amount))), currency: e[0].currency } : null;
      };
    const diffs = [...new Set([...lines.map((l) => l.ref), ...known.filter((e) => e.amends === null).map((e) => e.ref)])].flatMap((ref) => {
      const l = lines.find((x) => x.ref === ref),
        o = ours(ref);
      return l && o && l.currency === o.currency && B(l.amount) === B(o.amount)
        ? []
        : [{ ref, invoiced: l ? { amount: l.amount, currency: l.currency } : null, recorded: o }];
    });
    return { matches: !diffs.length, diffs };
  }
  const totals = (lines) => lines.reduce((o, l) => ({ ...o, [l.currency]: String(B(o[l.currency] || 0) + B(l.amount)) }), {});
  const byPart = (lines) => Object.fromEntries(PARTS.map((p) => [p, String(sum(lines.filter((l) => l.part === p).map((l) => l.amount)))]));
  function perResult(jobs) {
    const n = jobs.filter((j) => j.accepted).length;
    return n === 0 || jobs.some((j) => j.cost === null) ? null : { cost: String(sum(jobs.map((j) => j.cost))), results: n };
  }
  const perResultText = (jobs) => {
    const r = perResult(jobs),
      n = jobs.filter((j) => j.accepted).length;
    if (!r)
      return n
        ? ((k) => "Not known: the cost of " + k + (k === 1 ? " run is missing" : " runs is missing"))(
            jobs.filter((j) => j.cost === null).length,
          )
        : "Not defined: no result finished successfully";
    const c = B(r.cost),
      k = B(r.results);
    return usd((c * 2n + k) / (2n * k)) + (c % k ? " (rounded from " + usd(c) + " / " + k + ")" : "");
  };

  const line = (ref, attempt, part, amount) => ({ ref, attempt, part, currency: "USD", amount, amends: null });
  const COSTS = [
    line("CL-01", 1, "compute", "115"),
    line("CL-02", 1, "coordination", "15"),
    line("CL-03", 2, "compute", "550"),
    line("CL-04", 2, "storage", "120"),
    line("CL-05", 2, "transfer", "50"),
    line("CL-06", 2, "coordination", "15"),
    line("CL-07", 2, "data_rights", "50"),
    line("CL-08", 2, "fee", "25"),
  ];
  const INVOICE = COSTS.map(({ ref, part, currency, amount }) => ({ ref, part, currency, amount }));
  const AMENDED = INVOICE.map((l) => (l.ref === "CL-03" ? { ...l, amount: "510" } : l)).concat({
    ref: "CL-09",
    part: "storage",
    currency: "USD",
    amount: "25",
  });
  const FOREIGN = AMENDED.concat({ ref: "CL-10", part: "transfer", currency: "EUR", amount: "30" });
  const ADJUST = [
    { ref: "ADJ-01", attempt: 2, part: "compute", currency: "USD", amount: "-40", amends: "CL-03" },
    { ref: "CL-09", attempt: 1, part: "storage", currency: "USD", amount: "25", amends: null },
  ];

  const STEPS = [
    [at(14, "08:00"), "Quote version 1 made", (w, t) => quote(w, "lindqvist", t)],
    [at(14, "08:10"), "Approval requested for version 1", (w, t) => ask(w, "lindqvist", t, 1)],
    [at(14, "18:00"), "Version 1 expired, nobody had approved it", (w, t) => note(w, t, "service", "expired", { n: 1 })],
    [at(15, "08:00"), "Quote version 2 made", (w, t) => quote(w, "lindqvist", t)],
    [at(15, "08:10"), "Approval requested for version 2", (w, t) => ask(w, "lindqvist", t, 2)],
    [at(15, "08:25"), "Cap of USD 15.00 approved", (w, t) => approve(w, "okafor", t, 2, "1500")],
    [at(15, "08:30"), "Run started", (w, t) => start(w, "lindqvist", t)],
    [at(15, "08:31"), "Attempt 1: funds and slot reserved together", claim],
    [at(15, "08:36:20"), "Proof that attempt 1 has stopped", confirmStop],
    [at(15, "08:36:30"), "Attempt 1 cancelled in start-up, its cost is kept", takeBack],
    [at(15, "08:37"), "Attempt 2 started, same funds", claim],
    [at(15, "08:41"), "Attempt 2 still working", renew],
    [at(15, "08:45"), "Attempt 2 still working", renew],
    [at(15, "08:47"), "Proof that attempt 2 has stopped", confirmStop],
    [at(15, "08:47:10"), "Run completed", complete],
    [
      at(15, "08:55"),
      "Eight cost lines recorded",
      (w, t) => COSTS.map((c) => cost(w, "service", t, c)).find((r) => r.refused) || { ok: true },
    ],
    [at(15, "09:05"), "Settled once: SET-0158", (w, t) => settle(w, "service", t)],
  ];
  function story(until = at(15, "11:00")) {
    const w = world();
    for (const [t, , f] of STEPS)
      if (t <= until) {
        const r = f(w, t);
        if (r.refused) throw new Error(r.refused);
      }
    return w;
  }

  function race(caps, budget, slots, used = "0") {
    let sumUsed = B(used),
      n = 0;
    return caps.map((cap, i) => {
      const r =
        budget === null
          ? "budget_unknown"
          : !fits(budget, String(sumUsed), cap)
            ? "budget_too_small"
            : n + 1 > slots
              ? "capacity_reserved"
              : "reserved";
      if (r === "reserved") {
        sumUsed += B(cap);
        n++;
      }
      return { id: "TQ-" + (i + 1), cap, answer: r, funds: r === "reserved" ? cap : "0" };
    });
  }

  const WEIGHTS = { A: 2, B: 1, C: 1 };
  function fairQueue(weights) {
    const scale = Object.values(weights).reduce((p, x) => p * B(x), 1n),
      done = {},
      wait = [],
      seen = new Set();
    let now = 0n;
    return {
      add(j) {
        if (!Object.hasOwn(weights, j.inst)) throw new Error("institution_unknown");
        if (!Number.isSafeInteger(j.work) || j.work < 1) throw new Error("invalid_work");
        if (seen.has(j.id)) throw new Error("job_exists");
        seen.add(j.id);
        const last = done[j.inst] ?? 0n,
          s = last > now ? last : now;
        done[j.inst] = s + B(j.work) * (scale / B(weights[j.inst]));
        wait.push({ j, s });
      },
      next() {
        if (!wait.length) return null;
        let k = 0;
        wait.forEach((e, i) => {
          if (e.s < wait[k].s) k = i;
        });
        const [e] = wait.splice(k, 1);
        now = e.s;
        return e.j;
      },
      size: () => wait.length,
    };
  }
  const MIX = [
    ...Array.from({ length: 10 }, (_, n) => ({ id: "A" + (n + 1), inst: "A", work: 60, at: 0 })),
    ...["B", "C"].flatMap((inst, k) => Array.from({ length: 10 }, (_, n) => ({ id: inst + (n + 1), inst, work: 5, at: 1 + k + n * 10 }))),
  ];
  function replay(jobs = MIX, slots = 2, fair = true, weights = WEIGHTS) {
    const q = fairQueue(weights),
      row = [],
      come = [...jobs].sort((a, b) => a.at - b.at),
      served = [],
      run = [];
    let most = 0;
    for (let t = 0; come.length || (fair ? q.size() : row.length);) {
      while (come[0] && come[0].at <= t) {
        const j = come.shift();
        if (fair) q.add(j);
        else row.push(j);
      }
      for (let i = run.length - 1; i >= 0; i--) if (run[i].end <= t) run.splice(i, 1);
      while (run.length < slots) {
        const j = fair ? q.next() : row.shift();
        if (!j) break;
        const slot = [1, 2, 3, 4, 5, 6, 7, 8].find((s) => !run.some((r) => r.slot === s)),
          e = { ...j, slot, start: t, end: t + j.work, wait: t - j.at };
        served.push(e);
        run.push(e);
      }
      most = Math.max(most, run.length);
      t = Math.min(...run.map((r) => r.end), come[0] ? come[0].at : Infinity);
    }
    return { served, most, end: Math.max(...served.map((s) => s.end)) };
  }
  const pct = (v, p) => [...v].sort((a, b) => a - b)[Math.ceil((v.length * p) / 100) - 1];
  const waits = (r, inst) => {
    const v = r.served.filter((s) => s.inst === inst).map((s) => s.wait);
    return { jobs: v.length, p50: pct(v, 50), p95: pct(v, 95), max: Math.max(...v) };
  };
  const bound = (jobs, weights, a, b) => {
    const big = (i) => Math.max(...jobs.filter((j) => j.inst === i).map((j) => j.work)) / weights[i];
    return big(a) + big(b);
  };
  function drift(r, jobs, weights, a, b) {
    let sa = 0,
      sb = 0,
      most = 0;
    const waiting = (i, s, k) => jobs.some((j) => j.inst === i && j.at <= s.start && r.served.findIndex((x) => x.id === j.id) >= k);
    r.served.forEach((s, k) => {
      if (waiting(a, s, k) && waiting(b, s, k)) {
        if (s.inst === a) sa += s.work;
        if (s.inst === b) sb += s.work;
        most = Math.max(most, Math.abs(sa / weights[a] - sb / weights[b]));
      } else sa = sb = 0;
    });
    return most;
  }
  return {
    at,
    mark,
    usd,
    micros,
    cents,
    PARTS,
    NAMES,
    UNITS,
    CARDS,
    cardAt,
    SPEC,
    EXPECTED,
    VALID,
    LEASE,
    maximum,
    price,
    RIGHTS,
    can,
    world,
    live,
    current,
    approvedFor,
    committed,
    fits,
    quote,
    ask,
    approve,
    allowed,
    start,
    claim,
    renew,
    confirmStop,
    takeBack,
    cancel,
    finishCancel,
    complete,
    cost,
    settle,
    summary,
    compare,
    totals,
    byPart,
    perResult,
    perResultText,
    COSTS,
    INVOICE,
    AMENDED,
    FOREIGN,
    ADJUST,
    STEPS,
    story,
    race,
    WEIGHTS,
    fairQueue,
    MIX,
    replay,
    pct,
    waits,
    bound,
    drift,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v }));
const PP = { lindqvist: "R. Lindqvist", okafor: "A. Okafor", haddad: "M. Haddad", park: "J. Park", service: "The service" },
  FGC = "var(--tx)",
  AMB = "var(--wa)",
  BLU = "var(--prit)",
  REDC = "var(--bad)",
  GRY = "var(--control-border)",
  TEA = "var(--ok)";
const D15 = (h) => R.at(15, h),
  U = (c) => R.usd(c),
  PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  N0 = (n) => Number(n).toLocaleString("en-US");
const HM = (t) => {
    const x = new Date(t).toISOString().slice(11, 19);
    return x.endsWith(":00") ? x.slice(0, 5) : x;
  },
  DY = (t) => {
    const d = new Date(t);
    return d.getUTCDate() + " " + MO[d.getUTCMonth()] + " " + d.getUTCFullYear();
  },
  DT = (t) => DY(t) + ", " + HM(t) + " UTC";
// the time of a step: its recorded time of day if that is less than an hour ahead, otherwise one minute from now
const TM = (t, h) => {
  const x = R.at(new Date(t).getUTCDate(), h);
  return x > t && x - t < 3600000 ? x : t + 60000;
};
// the proposed code lets the analyst ask to cancel; that the budget owner may ask too is a rule of this board
const CANCEL = (w, who, t) => {
  const r = R.cancel(w, who === "okafor" ? "lindqvist" : who, t);
  if (!r.refused && !r.repeat) w.log[w.log.length - 1].who = who;
  return r;
};
const ASKER = (w) => PP[(w.log.find((e) => e.k === "cancel_asked") || {}).who] || "";
const FINAL = () => R.story().settled;
const F0 = () => ({ err: {}, mg: {}, amt: "", tst: "" });
const MOM = [
  ["08:20", "before"],
  ["08:25", "approved"],
  ["08:31", "attempt 1"],
  ["08:37", "attempt 2"],
  ["08:47:10", "ended"],
  ["08:55", "costs"],
  ["09:05", "settled"],
];
const REC = (h) => ({ w: R.story(D15(h)), t: D15(h) });
// one function per question: which quote counts, what the state is
const MATCH = (w) => [...w.quotes].reverse().find((q) => q.specMark === R.mark(w.spec)) || null;
const QOF = (w, t) => (w.held ? w.quotes.find((q) => q.n === w.held.n) : R.approvedFor(w, t) || MATCH(w) || R.current(w));
const OKD = (w, n) => w.approvals.find((a) => a.n === n) || null;
// of these versions, the one approved most recently (not the one with the highest number)
const LASTA = (w, qs) => {
  for (const a of [...w.approvals].reverse()) {
    const q = qs.find((x) => x.n === a.n);
    if (q) return q;
  }
  return null;
};
function ST(w, t) {
  const j = w.job;
  if (w.settled) return "settled";
  if (j && j.stage === "cancelled" && !w.held) return "void";
  if (j && ["completed", "cancelled", "failed"].includes(j.stage)) return w.costs.length ? "costs" : "ended";
  if (j && j.stage === "stopping") return "stopping";
  if (j && j.stage === "running") return j.attempts.length === 1 ? "a1" : "a2";
  if (!w.quotes.length) return "none";
  if (R.approvedFor(w, t)) return j ? "waiting" : "approved";
  const q = MATCH(w);
  if (q && R.live(q, t)) return w.asked.some((a) => a.n === q.n) ? "await" : "quoted";
  if (R.price(w.spec, R.EXPECTED, R.cardAt(t), t).refused) return "noprice";
  return q ? "expired" : "revised";
}
const CONDS = { free: {}, slot: { slotsUsed: 1 }, nobudget: { budget: null }, short: { others: "48501" } };
const CNDT = {
  free: "the worker slot is free and the budget has room",
  slot: "another run holds the only slot",
  nobudget: "no budget is set",
  short: "the budget is one cent too small",
};
// a budget is changed only by a new approved revision of its package
const BUDN =
  "a new approved revision of the budget package. No page can make one yet, not even the Budget page (#1576). Here, change it under Demo conditions.";
const CND = (w, c) => (w.held ? w : Object.assign(w, { slotsUsed: 0, budget: "50000", others: "0" }, CONDS[c]));
const copy = (w) => structuredClone(w);
// is the path on the page the recorded one?
const OWN = (w, t) => {
  const r = R.story(t);
  return R.mark([w.log, w.spec]) !== R.mark([r.log, r.spec]);
};
// the next service step, with the time distances of the recorded run
function ADV(w, t) {
  w = copy(w);
  const j = w.job,
    k = ST(w, t),
    c = j && j.attempts.length ? j.attempts[j.attempts.length - 1].from : t,
    X = (r) => {
      if (r.refused) throw new Error(r.refused);
      return r;
    };
  if (k === "a1") {
    X(R.confirmStop(w, c + 320000));
    X(R.takeBack(w, c + 330000));
    X(R.claim(w, c + 360000));
    return { w, t: c + 360000 };
  }
  if (k === "a2") {
    X(R.renew(w, c + 240000));
    X(R.renew(w, c + 480000));
    X(R.confirmStop(w, c + 600000));
    X(R.complete(w, c + 610000));
    return { w, t: c + 610000 };
  }
  if (k === "stopping") {
    X(R.confirmStop(w, t + 20000));
    X(R.finishCancel(w, t + 30000));
    return { w, t: t + 30000 };
  }
  if (k === "ended") {
    const e = t + 470000;
    R.COSTS.filter((x) => x.attempt <= j.attempts.length).forEach((x) => X(R.cost(w, "service", e, x)));
    return { w, t: e };
  }
  if (k === "costs") {
    X(R.settle(w, "service", t + 600000));
    return { w, t: t + 600000 };
  }
  return null;
}
const LATE = (w, t) => {
  w = copy(w);
  const q = MATCH(w),
    e = q.expires + 300000;
  w.quotes
    .filter((x) => x.expires > t && x.expires <= e)
    .sort((a, b) => a.expires - b.expires)
    .forEach((x) => w.log.push({ t: x.expires, who: "service", k: "expired", n: x.n }));
  return { w, t: e };
};
const WHY = {
  not_found: "Refused. This person has no right to do that here. Nothing changed.",
  budget_unknown: "Refused. No budget is set. That means no money, not unlimited money. USD 0.00 was held.",
  budget_too_small: "Refused. The budget has no room for this cap, not even by one cent. USD 0.00 was held.",
  capacity_reserved: "No worker slot was free, so no money was held either. RUN-2361 waits.",
  no_valid_approval: "Refused. No approval covers this set-up at this time. Nothing was held.",
  quote_expired: "Refused. This version has expired. Nothing changed.",
  budget_owner_required: "Refused. Only the budget owner, A. Okafor, can approve the cap. Nothing changed.",
};
const PNM = (p) => R.NAMES[p].toLowerCase();
const HIST = (w) => {
  const o = [];
  w.log.forEach((e) => {
    const L = o[o.length - 1];
    if ((e.k === "cost" || e.k === "adjusted") && L && L.k === e.k && L.t === e.t) {
      L.n++;
      L.refs.push(e.ref);
      return;
    }
    o.push({ ...e, n: e.n || 1, refs: [e.ref] });
  });
  return o.map((e) => {
    const a = e.attempt,
      q = "version " + e.n,
      T = {
        quoted: "R. Lindqvist made " + q + ".",
        asked: "R. Lindqvist asked A. Okafor to approve " + q + ".",
        expired: "Quote expired: " + q + (OKD(w, e.n) ? ", approved but no money was held." : ", nobody had approved it."),
        approved: "A. Okafor approved a cap of " + U((OKD(w, e.n) || {}).cap) + " for " + q + ".",
        started: "R. Lindqvist started RUN-2361.",
        claimed:
          a === 1
            ? U(w.held && w.held.cap) + " (RES-0158) and slot 1 of 1 were taken together. Attempt 1 began."
            : "Attempt " + a + " began with the same money.",
        stop_proved: "Proof came in that the attempt had stopped.",
        taken_back: "The service cancelled attempt 1 in start-up. Its cost is kept.",
        cancel_asked: PP[e.who] + (w.held ? " asked to cancel the run." : " cancelled the run before any attempt."),
        cancelled: "The run ended. It counts as cancelled from here.",
        completed: "The run completed.",
        cost: PL(e.n, "cost line") + " recorded.",
        adjusted: PL(e.n, "adjustment") + " booked: " + e.refs.join(", ") + ".",
        settled: "Settled once: SET-0158, " + U(e.settled && e.settled.cost) + ".",
      };
    return {
      at: DY(e.t).slice(0, -5) + ", " + HM(e.t),
      t: T[e.k] || "",
      c: ["taken_back", "expired", "cancel_asked"].includes(e.k) ? AMB : GRY,
    };
  });
};
const USE = {
  compute: [" CPU seconds"],
  storage: [" bytes"],
  transfer: [" bytes"],
  coordination: [" attempt"],
  data_rights: [" run"],
  fee: [" run"],
};
const UW = (p, n) => N0(n) + USE[p][0] + (["coordination", "data_rights", "fee"].includes(p) && Number(n) !== 1 ? "s" : "");
const RW = (p, r) => (r.micros === null ? "Not known" : R.micros(r.micros) + " per " + (p === "compute" ? "second" : R.UNITS[p]));
// what stops a quote: each case is priced live
const CASES = {
  c16: ["Priced on 16 Dec 2026", () => [R.SPEC, R.EXPECTED, D15("08:00") + 86400000]],
  c30: ["Priced on 30 Nov 2026", () => [R.SPEC, R.EXPECTED, Date.parse("2026-11-30T08:00:00Z")]],
  cpu: ["1,101 CPU seconds expected, 1,100 allowed", () => [R.SPEC, { ...R.EXPECTED, compute: "1101" }, D15("08:00")]],
  low: ["A cap of USD 11.99", () => [{ ...R.SPEC, capMicros: "11990000" }, R.EXPECTED, D15("08:00")]],
  eq: ["A cap of USD 12.00, equal to the estimate", () => [{ ...R.SPEC, capMicros: "12000000" }, R.EXPECTED, D15("08:00")]],
  part: ["A cap with a part of a cent", () => [{ ...R.SPEC, capMicros: "15000001" }, R.EXPECTED, D15("08:00")]],
  zero: [
    "A service fee shown to be zero",
    () => [R.SPEC, R.EXPECTED, D15("08:00"), { fee: { micros: "0", perUnits: 1, evidence: "shown" } }],
  ],
  zno: [
    "A service fee of zero that nobody has shown",
    () => [R.SPEC, R.EXPECTED, D15("08:00"), { fee: { micros: "0", perUnits: 1, evidence: null } }],
  ],
  byte: ["One byte more storage", () => [R.SPEC, { ...R.EXPECTED, storage: "5000001" }, D15("08:00")]],
};
const CASE = (k) => {
  const [sp, ex_, t, rt] = CASES[k][1](),
    cd = R.cardAt(t),
    q = R.price(sp, ex_, rt ? { ...cd, rates: { ...cd.rates, ...rt } } : cd, t);
  if (!q.refused)
    return {
      ok: true,
      t:
        "Quoted at " +
        U(q.estimate) +
        (k === "byte"
          ? ". The total is rounded up once, to the next cent."
          : k === "zero"
            ? ". A zero with evidence is a price."
            : ". The cap may equal the estimate."),
    };
  return {
    ok: false,
    t:
      "No quote. " +
      ({
        rate_unavailable: "Nobody has shown a price for " + PNM(q.part || "fee") + ". No total is given, not even a partial one.",
        rate_card_unavailable: "No price list was valid on that day.",
        estimate_exceeds_ceiling: "The expected use is above the limit of the run.",
        estimate_exceeds_cap: "The cap is below the estimate of " + U(R.price(R.SPEC, R.EXPECTED, R.cardAt(t), t).estimate) + ".",
        cap_not_in_minor_units: "The cap must be whole cents and more than zero.",
      }[q.refused] || ""),
  };
};
const RACES = {
  a: ["Budget USD 44.99, 4 slots", "4499", 4],
  b: ["Budget USD 45.00, 4 slots", "4500", 4],
  c: ["Budget USD 100.00, 1 slot", "10000", 1],
  d: ["Budget not set, 4 slots", null, 4],
};
const J_ = (c, a) => ({ cost: c, accepted: a }),
  PRS = {
    one: ["RUN-2361 as recorded", [J_("940", true)]],
    fail: ["RUN-2361 as recorded and one cancelled test run", [J_("940", true), J_("130", false)]],
    zero: ["Three cancelled test runs", [J_("130", false), J_("130", false), J_("130", false)]],
    four: ["Four runs, one of them cancelled", [J_("940", true), J_("130", false), J_("900", true), J_("800", true)]],
    miss: ["One cost is missing", [J_("940", true), J_(null, true)]],
  };
const DUPI = R.INVOICE.concat(R.INVOICE[0]);
const INVS = {
  first: ["First invoice", R.INVOICE],
  amended: ["Amended invoice", R.AMENDED],
  foreign: ["Amended, with a line in EUR", R.FOREIGN],
  dup: ["The same line twice", DUPI],
};
// a worked example above the cap, on a copy
const ABOVE = () => {
  const w = R.story(D15("08:47:10")),
    t = D15("08:55");
  [
    ["X1", 1, "130"],
    ["X2", 2, "1570"],
  ].forEach(([ref, attempt, amount]) => R.cost(w, "service", t, { ref, attempt, amount }));
  R.settle(w, "service", t);
  return w.settled;
};
const WAITW = () => {
  const w = CND(R.story(D15("08:30")), "slot"),
    t = D15("08:31");
  R.claim(w, t);
  return { w: CND(w, "free"), t: D15("08:34") };
};
// limit 1: jobs of one other institution started between the arrival of a job with nothing of its own waiting and its own start
const AHEAD = (r) => {
  let most = 0;
  r.served.forEach((e, i) => {
    if (
      r.served.some((x, k) => x.inst === e.inst && x.at <= e.at && x.id !== e.id && k > i) ||
      r.served.some((x, k) => x.inst === e.inst && x.id !== e.id && x.at <= e.at && k < i && x.start > e.at)
    )
      return;
    Object.keys(R.WEIGHTS)
      .filter((z) => z !== e.inst)
      .forEach((z) => {
        most = Math.max(most, r.served.filter((x, k) => k < i && x.inst === z && x.start >= e.at).length);
      });
  });
  return most;
};

const START = () =>
  Object.assign(
    {
      who: "okafor",
      cond: "free",
      pd: "",
      ck: "c16",
      iv: "amended",
      rc: "a",
      pr: "zero",
      fs: false,
      fq: "fair",
      ti: false,
      ts: false,
      hi: false,
      li: false,
      mr: false,
      log: [],
    },
    REC("08:20"),
    F0(),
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

    const jp = s.who === "park",
      neu = jp || ["denied", "loading"].includes(s.tab),
      nm = PP[s.who],
      w = CND(copy(s.w), s.cond),
      t = s.t,
      err = s.err || {},
      mg = s.mg || {};
    const k_ = ST(w, t),
      q = QOF(w, t),
      fit = MATCH(w),
      j = w.job,
      al = R.allowed(w, t),
      apv = q && (w.held || R.approvedFor(w, t)) ? OKD(w, q.n) : null,
      dep = s.cond !== "free" && !w.held && k_ !== "void",
      own = dep || OWN(s.w, t),
      SM = w.settled,
      vN = "version " + (q ? q.n : 1),
      nxV = w.quotes.length + 1;
    const cs = String(w.costs.reduce((a, e) => a + Number(e.amount), 0)),
      aft = SM ? String(Number(SM.cost) + w.adjusted.reduce((a, e) => a + Number(e.amount), 0)) : null;
    const once = (f) => (e) => {
      if (!e || !(e.detail > 1)) f(e);
    };
    const flip = (a, on, off) => ({
      [a + "O"]: s[a],
      [a + "P"]: s[a] ? "true" : "false",
      [a + "T"]: s[a] ? off : on,
      [a + "F"]: () => set({ [a]: !s[a] }),
    });
    const go_ = (z, at, msg, logT, o) => {
      act(logT, Object.assign({ w: z.w, t: z.t, pd: "", err: {}, mg: { at, t: msg } }, o || {}));
      foc("mg" + at + "1523");
    };
    const no_ = (at, r) => {
      set({ err: {}, mg: { at, t: WHY[r.refused] || "Refused. Nothing changed." } });
      foc("mg" + at + "1523");
    };
    const ask = (p_, why, id) =>
      s.who === p_
        ? { yes: true, no: false, t: "", b: "", sw: () => {} }
        : {
            yes: false,
            no: true,
            t: why,
            b: "Continue as " + PP[p_] + " (demo)",
            sw: once(() => {
              set(Object.assign(F0(), { who: p_ }));
              foc(id + "1523");
            }),
          };
    const sayA = (at) => (mg.at === at ? mg.t : "");
    const till = (x) => HM(x.expires) + " UTC" + (DY(x.expires) === DY(t) ? " today" : " on " + DY(x.expires));
    // ---- answer and next step, from the one state function
    const over_ = q && BigInt(q.maximum) > BigInt(q.cap),
      most = q
        ? over_
          ? "Its limits allow up to " + U(q.maximum) + ". It stops when the measured cost passes the cap of " + U(q.cap) + "."
          : "The most it can cost at these limits and prices is " + U(q.maximum) + "."
        : "",
      est = q ? "The estimate is " + U(q.estimate) + ". " : "";
    const bud = al.refused && al.refused.startsWith("budget_"),
      stuck = s.cond === "slot" && !w.held;
    // a known later refusal is said before the approval, not after it
    const budX =
      w.budget === null
        ? "no budget is set"
        : !R.fits(w.budget, R.committed(w), fit ? fit.cap : String(w.spec.capMicros / 10000))
          ? "the budget has no room for this cap"
          : "";
    const later_ = !["none", "revised", "expired", "quoted", "await"].includes(k_)
      ? ""
      : budX
        ? " Even after approval it could not start: " + budX + ". That needs " + BUDN
        : stuck
          ? " Even after approval it would wait: another run holds the only worker slot."
          : "";
    const lives = w.quotes.filter((x) => R.live(x, t)),
      apO = LASTA(
        w,
        lives.filter((x) => x.specMark !== R.mark(w.spec)),
      ),
      apN = w.approvals.length,
      apL = apO || LASTA(w, w.quotes),
      wasA = w.asked.some((a) => q && a.n === q.n);
    const H_ = {
      none: [
        "No. RUN-2361 has no quote yet.",
        "A quote names the estimate, the cap and the expiry before anything runs.",
        "R. Lindqvist gets a quote.",
      ],
      noprice: [
        "No. Nobody has shown a price for transfer from 16 Dec 2026.",
        "So there is no quote and no total. The missing price is not counted as zero.",
        "Whoever keeps the price list must show that price. No person on this page can.",
      ],
      revised: [
        apN > 1
          ? "No. The approvals were for other set-ups."
          : apN
            ? "No. The approval was for another set-up."
            : "No. There is no quote for this set-up.",
        "RUN-2361 now allows " +
          N0(w.spec.cpuSeconds) +
          " CPU seconds." +
          (apL
            ? " Version " +
              apL.n +
              (apN > 1 && apL.n === w.approvals[apN - 1].n ? ", approved last, was for " : ", which was approved, was for ") +
              N0(apL.spec.cpuSeconds) +
              "."
            : q
              ? " Version " + q.n + " was for " + N0(q.spec.cpuSeconds) + "."
              : ""),
        "R. Lindqvist makes a new version. A. Okafor must then approve it.",
      ],
      expired: [
        "No. Version " + (fit ? fit.n : "") + " has expired.",
        fit
          ? "It ended on " +
            DT(fit.expires) +
            ". " +
            (OKD(w, fit.n) ? "Its approval ended too, because no money was held yet." : "Nobody had approved it.")
          : "",
        "R. Lindqvist makes a new version. It needs its own approval.",
      ],
      quoted: ["Not yet. Nobody has been asked to approve " + vN + ".", est + most, "R. Lindqvist asks A. Okafor for approval."],
      await: [
        "Not yet. A. Okafor has not approved the " + U(q && q.cap) + " cap.",
        est + most + (q ? " The quote expires at " + till(q) + "." : ""),
        "A. Okafor approves exactly this cap, or lets the quote expire.",
      ],
      approved: [
        bud
          ? "Not now. " + (al.refused === "budget_unknown" ? "No budget is set." : "The budget has no room for this cap.")
          : "Yes. A. Okafor approved up to " + U(q && q.cap) + " for exactly this run.",
        est + most + (q ? " It must start before " + till(q) + "." : ""),
        bud
          ? "The run needs " + BUDN
          : stuck
            ? "R. Lindqvist can start it, but another run holds the only worker slot, so it would wait."
            : "R. Lindqvist starts the run.",
      ],
      waiting: [
        "Not yet. The run waits for a worker slot.",
        bud
          ? "Now the budget would refuse it too. Nothing is held."
          : "No slot was free, so no money was held either. The approval is valid until " + (q ? till(q) : "") + ".",
        bud
          ? "The run needs " + BUDN
          : stuck
            ? "Another run still holds the slot. Here, free it under Demo conditions."
            : "The slot is free again. The service can try once more.",
      ],
      a1: [
        "It has started. Attempt 1 is running.",
        U(q && q.cap) + " and the worker slot are held together. " + most,
        "Move the replay on, or ask to cancel the run as R. Lindqvist or A. Okafor.",
      ],
      a2: [
        "It is running again. Attempt 1 was cancelled in start-up.",
        "Attempt 1 hung, so the service cancelled it. Its cost is kept, but not known yet. Attempt 2 uses the same " + U(q && q.cap) + ".",
        "Move the replay on.",
      ],
      stopping: [
        ASKER(w) + " asked to cancel it. It is not cancelled yet.",
        "The " + U(q && q.cap) + " stays held until there is proof that attempt 1 has stopped.",
        "Move the replay on.",
      ],
      ended: [
        j && j.stage === "completed"
          ? "It ran and completed. Its cost is not known yet."
          : "It was cancelled, as " + ASKER(w) + " asked. Its cost is not known yet.",
        "The " + U(q && q.cap) + " stays held until every attempt has a cost. Not known is never shown as zero.",
        "The service records the costs.",
      ],
      costs: [
        "It has ended, and its costs are in. It is not settled.",
        PL(w.costs.length, "cost line") + " add up to " + U(cs) + ". The " + U(q && q.cap) + " stays held until settlement.",
        "The service settles once.",
      ],
      settled: [
        (j && j.stage === "completed" ? "It ran and is settled at " : "It was cancelled and is settled at ") + U(SM && SM.cost) + ".",
        U(SM && SM.released) +
          " of the " +
          U(q && q.cap) +
          " was released. " +
          (w.adjusted.length ? "Later adjustments of " + U(String(Number(aft) - Number(SM.cost))) + " are kept apart. " : "") +
          (j && j.stage === "completed"
            ? "The service accepted the result receipt. Nobody has reviewed the result."
            : "There is no result. What the run used up to the stop counts against the budget. The rest of the reservation was released. The Budget page (#1576) counts it the same way."),
        "Nothing is left to decide here. No payment was made.",
      ],
      void: [
        "No. The run was cancelled before any attempt.",
        "No money was held, so there is nothing to settle and no cost.",
        "Nothing is left to do. Choose a recorded moment to go back.",
      ],
    }[k_];
    // ---- the amounts, kept apart
    const zz = ["none", "revised", "noprice"].includes(k_),
      live_ = q && !zz,
      xq = k_ === "noprice" && !!q && q === fit,
      xp = k_ === "expired" || (k_ === "void" && !!q && !R.live(q, t));
    const big = live_ && !xp ? Math.max(...[q.estimate, q.maximum, q.cap, SM ? SM.cost : "0"].map(Number)) : 1,
      bar = (n, v, d, c, dash) => ({
        n,
        v: v === null ? "Not yet" : typeof v === "string" && /^\d+$/.test(v) ? U(v) : v,
        d,
        w: (v !== null && /^\d+$/.test(v) ? ((100 * Number(v)) / big).toFixed(1) : "0") + "%",
        bg: dash ? "transparent" : c,
        bd: v !== null && /^[1-9]\d*$/.test(v) ? (dash ? "2px dashed " + c : "2px solid " + c) : "0",
      });
    const resv = w.held && !SM ? w.held.cap : "0",
      NQ = zz ? (k_ === "none" ? "No quote yet" : "No valid quote") : "Expired";
    const bars = [
      bar("Estimate", live_ && !xp ? q.estimate : NQ, "What we expect it to cost", BLU),
      bar("Highest possible", live_ && !xp ? q.maximum : NQ, "If it uses all it is allowed to use", AMB),
      bar(
        "Cap",
        live_ && !xp ? q.cap : NQ,
        k_ === "void"
          ? "Not used, the run was cancelled"
          : live_ && !xp
            ? apv
              ? "Approved by A. Okafor for the whole run"
              : wasA
                ? "Asked for, not approved"
                : "In the quote, approval not asked for"
            : apO
              ? "No approval covers this set-up"
              : "Nothing is approved for now",
        FGC,
        !apv || k_ === "void",
      ),
      bar(
        "Reserved now",
        resv,
        SM ? "Nothing is held after settlement" : w.held ? "Held since attempt 1 began" : "Nothing is held before attempt 1",
        TEA,
      ),
      bar(
        "Final cost",
        SM ? SM.cost : k_ === "void" ? "None" : null,
        SM
          ? "Settled " + HM(SM.t) + " UTC, all attempts"
          : k_ === "void"
            ? "No attempt ran"
            : k_ === "costs"
              ? "Lines so far " + U(cs) + ", not settled"
              : "Known when it is settled",
        BLU,
      ),
      bar(
        "Released",
        SM ? SM.released : k_ === "void" ? "None" : null,
        SM ? "Freed on settlement" : k_ === "void" ? "Nothing had been held" : "Freed on settlement, not before",
        GRY,
      ),
    ];
    // ---- actions
    const doQuote = () => {
      const z = copy(w),
        T = TM(t, "08:00"),
        r = R.quote(z, s.who, T);
      if (r.refused) {
        no_("A", r);
        return;
      }
      const n = r.n,
        x = z.quotes[n - 1];
      go_(
        { w: z, t: T },
        "A",
        "Version " + n + " is made: estimate " + U(x.estimate) + ", expires " + DT(x.expires) + ". Nobody has approved it.",
        nm + " made QT-0158 version " + n + " (simulated).",
      );
    };
    const doAsk = () => {
      const z = copy(w),
        T = TM(t, "08:10"),
        r = R.ask(z, s.who, T, fit.n);
      if (r.refused) {
        no_("A", r);
        return;
      }
      go_(
        { w: z, t: T },
        "A",
        "Request noted for A. Okafor. Nothing was sent.",
        nm + " asked for approval of version " + fit.n + " (simulated).",
      );
    };
    const doOk = () => {
      const x = s.amt.trim(),
        c = R.cents(x),
        bad = (m_) => {
          set({ err: { am: m_ }, mg: {} });
          foc("am1523");
        };
      if (/^(?!USD)[A-Z]{3}\b/i.test(x) && R.cents(x.slice(3)) !== null) {
        bad("The quote is in USD. Another currency is not converted. Nothing changed.");
        return;
      }
      if (c === null) {
        bad("Write the amount in USD with at most two decimals, for example 15.00. Nothing changed.");
        return;
      }
      if (c !== fit.cap) {
        bad(U(c) + " is not the cap in version " + fit.n + ". Type exactly " + U(fit.cap) + ", or do not approve. Nothing changed.");
        return;
      }
      const z = copy(w),
        T = TM(t, "08:25"),
        r = R.approve(z, s.who, T, fit.n, c);
      if (r.refused) {
        no_("A", r);
        return;
      }
      go_(
        { w: z, t: T },
        "A",
        "Approval recorded. Cap " + U(c) + ". No money is held yet.",
        nm + " approved a cap of " + U(c) + " for version " + fit.n + " (simulated).",
        { amt: "" },
      );
    };
    const claim_ = (z, T, lg) => {
      const r = R.claim(z, T);
      if (r.refused) go_({ w: z, t: T }, "A", WHY[r.refused] || WHY.no_valid_approval, lg + " No slot was free.");
      else go_({ w: z, t: T }, "A", "Attempt 1 began. " + U(z.held.cap) + " and slot 1 of 1 were taken together.", lg);
    };
    const doStart = () => {
      const z = copy(w),
        T = TM(t, "08:30"),
        r = R.start(z, s.who, T);
      if (r.refused) {
        no_("A", r);
        return;
      }
      claim_(z, T + 60000, nm + " started RUN-2361 (simulated).");
    };
    const doTry = () => {
      const z = copy(w),
        r = R.claim(z, t + 60000);
      if (r.refused) {
        no_("A", r);
        return;
      }
      claim_(copy(w), t + 60000, "The service tried again (simulated).");
    };
    const doCancel = () => {
      const z = copy(w),
        T = Math.min(TM(t, "08:33"), j.leaseUntil ? j.leaseUntil - 60000 : Infinity),
        r = CANCEL(z, s.who, T);
      if (r.refused) {
        no_("A", r);
        return;
      }
      go_(
        { w: z, t: T },
        "A",
        ST(z, T) === "void"
          ? "Cancelled. No money had been held."
          : "Asked to cancel. The money stays held until there is proof that attempt 1 has stopped.",
        nm + (ST(z, T) === "void" ? " cancelled the run before any attempt (simulated)." : " asked to cancel the run (simulated)."),
      );
    };
    const adv = ["a1", "a2", "stopping", "ended", "costs"].includes(k_) ? ADV(w, t) : null;
    const AV = {
      a1: [
        "attempt 1 hangs, attempt 2 begins",
        "The service cancelled attempt 1 after its time limit and proof that it had stopped. Attempt 2 began with the same money.",
      ],
      a2: ["the run completes", "The run completed. The money stays held until its cost is known."],
      stopping: ["attempt 1 has stopped", "There is proof that attempt 1 stopped. The run ended. There is no second attempt."],
      ended: ["the costs come in", "The cost lines are in. Every attempt has a cost."],
      costs: ["settle once", "Settled once. The rest of the money is released."],
    }[k_];
    const doAdv = () => {
      const z = ADV(w, t);
      if (z) go_(z, "A", AV[1], "Moved to " + HM(z.t) + " UTC: " + AV[0] + ".");
    };
    const canL = !w.held && k_ !== "void" && fit && R.live(fit, t),
      lt = canL ? LATE(w, t) : null,
      doLate = () => {
        const z = LATE(w, t);
        go_(z, "L", "Quote expired: version " + fit.n + ". Nothing was held.", "What if: nobody acts before " + DT(z.t) + ".", { amt: "" });
      };
    const jump = (h) =>
      once(() => act("Opened the recorded moment " + h.slice(0, 5) + " UTC.", Object.assign(F0(), REC(h), { cond: "free", pd: "" })));
    const doCpu = (e) => {
      const v = Number(e.target.value);
      if (!R.can(s.who, "write") || w.job || ![1000, 1100, 1200].includes(v) || v === w.spec.cpuSeconds) return;
      const z = copy(w);
      z.spec.cpuSeconds = v;
      const k2 = ST(z, t);
      act(nm + " set the limit to " + N0(v) + " CPU seconds (simulated).", {
        w: z,
        err: {},
        mg: {
          at: "L",
          t:
            "The limit is " +
            N0(v) +
            " CPU seconds. " +
            (k2 === "approved"
              ? "The approval of version " + R.approvedFor(z, t).n + " covers this set-up."
              : k2 === "revised"
                ? "No version covers this set-up" + (z.approvals.length ? ", and the approval was for another one" : "") + "."
                : k2 === "await"
                  ? "Version " + MATCH(z).n + " covers it and waits for approval."
                  : k2 === "quoted"
                    ? "Version " + MATCH(z).n + " covers it. Approval has not been asked for."
                    : "No quote is valid now."),
        },
      });
    };
    // ---- estimate
    const pd = s.pd || (t >= R.CARDS[1].from ? "16" : "15"),
      cd = R.CARDS[pd === "16" ? 1 : 0],
      p16 = pd === "16",
      by = SM ? R.byPart([...w.costs]) : null;
    const parts = !q
      ? []
      : [
          ...R.PARTS.map((p_) => {
            const l = q.lines.find((x) => x.part === p_),
              u = cd.rates[p_].micros === null;
            return {
              a: R.NAMES[p_],
              b: N0(l.units) + ", at most " + UW(p_, l.most),
              c: RW(p_, cd.rates[p_]),
              d: p16 ? (u ? "Price not known" : "No quote") : R.micros(l.estimate),
              e: p16 ? (u ? "Price not known" : "No quote") : R.micros(l.maximum),
              f: by ? (w.costs.some((e) => e.part === p_) ? U(by[p_]) : "No line recorded") : "",
              col: p16 && u ? REDC : FGC,
            };
          }),
          {
            a: "Total",
            b: "All six parts",
            c: p16 ? "One price is missing" : "Rounded up once, to a cent",
            d: p16 ? "No total" : U(q.estimate),
            e: p16 ? "No total" : U(q.maximum),
            f: by ? U(SM.cost) : "",
            col: p16 ? REDC : FGC,
          },
        ];
    // ---- versions
    const vers = w.quotes.map((x) => {
      const a = OKD(w, x.n),
        used = w.held && w.held.n === x.n,
        lv = R.live(x, t),
        sp = x.specMark === R.mark(w.spec);
      return {
        a: "Version " + x.n,
        b: DT(x.issued).replace(" UTC", ""),
        c: N0(x.spec.cpuSeconds) + " CPU seconds",
        d: U(x.estimate) + " / " + U(x.cap),
        e: DT(x.expires).replace(" UTC", ""),
        f: used
          ? "Used by the run"
          : !lv
            ? a
              ? "Expired, approval ended"
              : "Expired, never approved"
            : k_ === "void" && sp
              ? "Not used, run cancelled"
              : !sp
                ? a
                  ? "Approved, for another set-up"
                  : "For another set-up"
                : a
                  ? "Approved " + HM(a.t)
                  : w.asked.some((z) => z.n === x.n)
                    ? "Waits for A. Okafor"
                    : "Approval not asked for",
        col: used || (a && lv && sp) ? BLU : !lv ? REDC : AMB,
      };
    });
    // ---- attempts, cost lines, tests that change nothing
    const lines = [...w.costs, ...w.adjusted],
      atts = (j ? j.attempts : []).map((a) => {
        const l = w.costs.filter((e) => e.attempt === a.n),
          c = String(l.reduce((z, e) => z + Number(e.amount), 0)),
          end = a.end || (j.stage === "stopping" ? "asked to cancel, not stopped yet" : "running");
        return {
          n: "Attempt " + a.n + ": " + end,
          v: l.length ? U(c) : "Cost not known yet",
          d:
            (a.to ? "" : "Since ") +
            HM(a.from) +
            (a.to ? " to " + HM(a.to) : "") +
            " UTC" +
            (l.length
              ? ". " +
                R.PARTS.filter((p_) => l.some((e) => e.part === p_))
                  .map((p_) => R.NAMES[p_] + " " + R.usd(l.find((e) => e.part === p_).amount).slice(4))
                  .join(", ")
              : ""),
          c: a.end && a.end !== "completed" ? AMB : GRY,
        };
      });
    const test = (f, m_) =>
      once(() => {
        const z = copy(w),
          r = f(z);
        set({ err: {}, mg: { at: "T", t: m_(r) + " This test changed nothing." } });
        foc("mgT1523");
      });
    const T1 = t + 1000,
      tests = [
        ...(["a1", "a2"].includes(k_)
          ? [
              [
                "Ask for the slot again",
                test(
                  (z) => R.claim(z, T1),
                  (r) =>
                    r.refused
                      ? "The answer was lost and the request came twice. There is still one slot and " + U(w.held.cap) + ", held once."
                      : "",
                ),
              ],
            ]
          : []),
        ...(["a1", "a2", "stopping", "ended"].includes(k_)
          ? [
              [
                "Try to settle now",
                test(
                  (z) => R.settle(z, "service", T1),
                  (r) =>
                    r.refused === "cost_unknown"
                      ? "Refused. The cost of " +
                        (r.attempts.length > 1 ? "attempts " + r.attempts.join(" and ") : "attempt " + r.attempts[0]) +
                        " is not known. It is not counted as zero."
                      : "Refused. There is no proof yet that the run has stopped.",
                ),
              ],
            ]
          : []),
        ...(w.costs.length
          ? [
              [
                "Send CL-01 again",
                test(
                  (z) => R.cost(z, "service", T1, R.COSTS[0]),
                  (r) => (r.repeat ? "CL-01 is already there. Nothing was added." : ""),
                ),
              ],
              [
                "Send CL-01 with USD 1.16",
                test(
                  (z) => R.cost(z, "service", T1, { ...R.COSTS[0], amount: "116" }),
                  (r) => (r.refused === "cost_conflict" ? "Refused. CL-01 is already recorded with " + U(R.COSTS[0].amount) + "." : ""),
                ),
              ],
            ]
          : []),
        ...(SM
          ? [
              [
                "Settle again",
                test(
                  (z) => R.settle(z, "service", T1),
                  (r) => (r.repeat ? "The same SET-0158 came back, with the same " + U(r.settled.cost) + ". There is one settlement." : ""),
                ),
              ],
            ]
          : []),
      ].map(([t_, go]) => ({ t: t_, go }));
    const ab = ABOVE();
    // ---- invoice
    const ivOk = !!SM && j.stage === "completed",
      IV = INVS[s.iv][1],
      cmp = ivOk ? R.compare(w, IV) : null,
      tot = R.totals(IV),
      totT = Object.keys(tot)
        .map((c) => R.usd(tot[c], c))
        .join(" and "),
      bk = w.adjusted.length > 0,
      adj = String(w.adjusted.reduce((a, e) => a + Number(e.amount), 0)),
      firstAt = SM ? SM.t + 1500000 : t,
      later = SM ? SM.t + 8700000 : t,
      IH = (x) => HM(x) + (SM && DY(x) !== DY(SM.t) ? " on " + DY(x) : ""),
      ivL = {
        first: "First invoice, " + IH(firstAt),
        amended: "Amended invoice, " + IH(later),
        foreign: INVS.foreign[0],
        dup: INVS.dup[0],
      };
    const ivT = !ivOk
      ? ""
      : ivL[s.iv] +
        (s.iv === "first" ? "" : " (simulated)") +
        ": " +
        (cmp.refused
          ? "Refused. CL-01 is on this invoice twice. Nothing was compared."
          : cmp.matches
            ? "It matches our records: " + PL(IV.length, "line") + ", " + totT + "."
            : PL(cmp.diffs.length, "line differs", "lines differ") +
              ". The invoice says " +
              totT +
              ". We recorded " +
              U(aft) +
              (bk ? " with the adjustments" : "") +
              ".");
    const ivR =
      cmp && cmp.diffs
        ? cmp.diffs.map((d) => {
            const l = IV.find((x) => x.ref === d.ref) || lines.find((x) => x.ref === d.ref);
            return {
              a: d.ref,
              b: R.NAMES[l.part],
              c: d.recorded ? R.usd(d.recorded.amount, d.recorded.currency) : "No line recorded",
              d: d.invoiced ? R.usd(d.invoiced.amount, d.invoiced.currency) : "Not on the invoice",
              e:
                d.invoiced && d.invoiced.currency !== "USD"
                  ? "Stays open, never added to USD"
                  : d.recorded && d.invoiced
                    ? R.usd(String(Number(d.invoiced.amount) - Number(d.recorded.amount)))
                    : d.invoiced
                      ? R.usd(d.invoiced.amount)
                      : "Line is missing",
            };
          })
        : [];
    const doBook = () => {
      const z = copy(w);
      for (const e of R.ADJUST) {
        const r = R.cost(z, "service", later, e);
        if (r.refused) {
          no_("I", r);
          return;
        }
      }
      go_(
        { w: z, t: later },
        "I",
        PL(z.adjusted.length, "adjustment") +
          " booked: " +
          z.adjusted.map((e) => e.ref + " " + U(e.amount)).join(" and ") +
          ". Together " +
          U(String(z.adjusted.reduce((a, e) => a + Number(e.amount), 0))) +
          ". The settlement did not change.",
        "What if: the service booked the amended invoice as separate adjustments.",
        { iv: s.iv === "foreign" ? "foreign" : "amended" },
      );
    };
    const left = String(550 + w.adjusted.filter((e) => e.amends === "CL-03").reduce((a, e) => a + Number(e.amount), 0)),
      more = String(Number(left) + 1);
    // ---- requests at once, cost per result
    const rc = RACES[s.rc],
      rr = R.race(["1500", "1500", "1500", "1500"], rc[1], rc[2]),
      rn = rr.filter((x) => x.answer === "reserved").length,
      left_ = rc[1] === null ? "" : U(String(Number(rc[1]) - 1500 * rn)),
      AW = {
        reserved: "Both held",
        budget_too_small: left_ + " left, 15.00 needed",
        capacity_reserved: "No slot free",
        budget_unknown: "Budget not set",
      };
    const pr = PRS[s.pr],
      prT = R.perResultText(pr[1]),
      prN = pr[1].filter((x) => x.accepted).length;
    // ---- fair share
    const fA = s.fq === "fair",
      rp = s.fs ? R.replay(R.MIX, 2, fA) : null,
      oth = s.fs ? R.replay(R.MIX, 2, !fA) : null,
      IN = { A: "A, Northwind", B: "Institution B (demo)", C: "Institution C (demo)" },
      IC = { A: BLU, B: TEA, C: AMB },
      BD = (a, b) => R.bound(R.MIX, R.WEIGHTS, a, b);
    const wt = rp
        ? ["A", "B", "C"].map((i) => {
            const x = R.waits(rp, i);
            return { a: IN[i], b: String(x.jobs), c: x.p50 + " s", d: x.p95 + " s", e: x.max + " s", mx: x.max };
          })
        : [],
      drs = rp
        ? [
            ["A", "B"],
            ["A", "C"],
            ["B", "C"],
          ].map(([a, b]) => ({
            a: a + " and " + b,
            b: String(BD(a, b)),
            c:
              String(R.drift(rp, R.MIX, R.WEIGHTS, a, b)) +
              (R.drift(rp, R.MIX, R.WEIGHTS, a, b) > BD(a, b) ? ", breaks it" : ", within it"),
            col: R.drift(rp, R.MIX, R.WEIGHTS, a, b) > BD(a, b) ? REDC : BLU,
          }))
        : [];
    const slots = rp
      ? [1, 2].map((n) => ({
          n: "Slot " + n,
          x: rp.served
            .filter((e) => e.slot === n)
            .map((e) => ({
              l: ((100 * e.start) / 370).toFixed(3) + "%",
              w: ((100 * e.work) / 370).toFixed(3) + "%",
              c: IC[e.inst],
              t: e.inst === "A" ? "A" : "",
              h: e.inst === "A" ? "100%" : e.inst === "B" ? "66%" : "36%",
            })),
        }))
      : [];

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
      Object.assign(
        flip("ti", "Show what the quote is tied to", "Hide what the quote is tied to"),
        flip("ts", "Test what stops a quote", "Hide the quote tests"),
        flip("hi", "Show the history", "Hide the history"),
        flip("li", "Show the cost lines", "Hide the cost lines"),
        flip("mr", "Show who sees this and the open limits", "Hide who sees this and the open limits"),
        {
          is: jp ? m((a) => a === "primary") : base.is,
          ok: !jp,
          shut: jp,
          hdP: !neu,
          crumb: neu ? "/workspace" : "/workspace (cost sheet before a run, proposed)",
          h1T: neu ? "Workspace" : "Cost sheet for RUN-2361, a test on demo data",
          h1P: neu
            ? "The demo clock is 15 Dec 2026, 11:00 UTC. All data is fictional."
            : (t > D15("11:00")
                ? "This is a what if at " + DT(t) + ", after the demo clock of 11:00. The recorded run has finished at "
                : dep
                  ? "What if " + CNDT[s.cond] + ", at " + DT(t) + ". The recorded run has finished at "
                  : own
                    ? "Your own path, at " + DT(t) + ". The recorded run has finished at "
                    : "Replay of " + DT(t) + ". It is now 11:00 and this run has finished at ") +
              U(FINAL().cost) +
              ". All prices are invented (simulated).",
          rcB: !neu && s.tab === "primary" && (own || k_ !== "settled"),
          rcGo: once(() => {
            jump("09:05")();
            foc("hd1523");
          }),
          pathT: own
            ? "This differs from the recorded run (simulated). Choose a moment to go back to the record of 15 Dec 2026, UTC."
            : "Recorded demo run, 15 Dec 2026, UTC. " + "Choose a moment.",
          k1: zz ? NQ : xp ? "Expired" : U(q.estimate),
          k1s: zz
            ? xq
              ? "Version " + q.n + " has expired"
              : q
                ? "Version " + q.n + " does not cover this set-up"
                : "Nothing is priced"
            : xp
              ? "Version " + q.n + " said " + U(q.estimate)
              : "Simulated prices, version " + q.n,
          k2:
            k_ === "void"
              ? "Not used"
              : apv
                ? U(apv.cap)
                : apO && (zz || xp)
                  ? "Not for this set-up"
                  : zz || xp
                    ? w.approvals.length
                      ? "No longer valid"
                      : "Not approved"
                    : "Not approved yet",
          k2s:
            k_ === "void"
              ? "The run was cancelled"
              : apv
                ? "A. Okafor, " + HM(apv.t) + " UTC"
                : apO && (zz || xp)
                  ? "Version " + apO.n + " is approved until " + till(apO) + ", for another set-up"
                  : zz || xp
                    ? w.approvals.length
                      ? "An earlier approval does not count"
                      : "Nothing can be approved now"
                    : (wasA ? "Cap asked for: " : "Cap in the quote: ") + U(q.cap) + " (simulated)",
          k3: U(resv),
          k3s: w.held && !SM ? "RES-0158, held until settlement" : SM ? "Nothing is held any more" : "Nothing is held yet",
          k4: SM ? U(SM.cost) : k_ === "void" ? "None" : "Not yet",
          k4s: SM
            ? U(SM.released) + " released (simulated)" + (bk ? ", later adjustments " + U(adj) : "")
            : k_ === "void"
              ? "No attempt ran"
              : k_ === "costs"
                ? "Costs so far " + U(cs) + ", not settled"
                : "Not at " + HM(t) + ". Known after settlement",
          hT: H_[0],
          hP: H_[1] + later_,
          nx: H_[2],
          pTag:
            t > D15("11:00")
              ? "What if, simulated"
              : dep
                ? "What if: " + CNDT[s.cond] + ", simulated"
                : own
                  ? "Your own path, simulated"
                  : "Recorded demo data, " + HM(t) + " UTC",
          moms: MOM.map(([h, x]) => ch(!own && t === D15(h), h.slice(0, 5) + " " + x, jump(h))),
          bars,
          aQ: ["none", "expired", "revised"].includes(k_),
          qQ: ask("lindqvist", "Only R. Lindqvist, the analyst, makes quotes for this run.", "nx"),
          doQuote: once(doQuote),
          qB: nxV === 1 ? "Get a quote (simulated)" : "Make version " + nxV + " (simulated)",
          aK: k_ === "quoted",
          qK: ask("lindqvist", "Only R. Lindqvist asks for approval of this run.", "nx"),
          doAsk: once(doAsk),
          aO: k_ === "await",
          qO: ask(
            "okafor",
            "Only the budget owner, A. Okafor, can approve the cap." + (s.who === "lindqvist" ? " R. Lindqvist asked for it." : ""),
            "am",
          ),
          amt: s.amt,
          setAmt: (e) => set({ amt: e.target.value, mg: {}, err: {} }),
          doOk: once(doOk),
          err,
          aS: k_ === "approved" && !bud,
          qS: ask(
            "lindqvist",
            (s.who === "okafor" ? "A. Okafor approves but does not start runs. " : "") + "R. Lindqvist, the analyst, starts it.",
            "nx",
          ),
          doStart: once(doStart),
          aW: k_ === "waiting" && !bud,
          twM: !stuck,
          twL: stuck,
          doTry: once(doTry),
          aV: !!adv,
          avB: adv ? "Go to " + HM(adv.t) + ": " + AV[0] : "",
          doAdv: once(doAdv),
          aC: k_ === "a1" || (!!j && j.stage === "waiting"),
          cnB: k_ === "a1" ? "Ask to cancel the run (simulated)" : "Cancel the run before it starts (simulated)",
          qC: ask(
            s.who === "okafor" ? "okafor" : "lindqvist",
            "R. Lindqvist or A. Okafor can " + (k_ === "a1" ? "ask to cancel this run." : "cancel this run before it starts."),
            "nx",
          ),
          doCancel: once(doCancel),
          aC2: k_ === "a2",
          mA: sayA("A"),
          mL: sayA("L"),
          mT: sayA("T"),
          mI: sayA("I"),
          qYes: !!q,
          qNo: !q,
          q16: p16,
          esT: !q
            ? "Nothing is priced yet. Get a quote first."
            : p16
              ? "No quote on 16 Dec 2026. Nobody has shown a price for transfer."
              : (xp || xq ? "Expired version " + q.n + ": six" : zz ? "Version " + q.n + ", not valid for this: six" : "Six") +
                " parts, together " +
                U(q.estimate) +
                ". Compute is " +
                R.micros(q.lines[0].estimate) +
                " of it.",
          esP: !q
            ? ""
            : p16
              ? "The other five prices are known. A partial total would look like the full cost, so none is shown."
              : "The estimate expects one attempt. The highest possible is what the limits allow for the whole run. The " +
                N0(q.spec.cpuSeconds) +
                " CPU seconds and " +
                N0(q.spec.artifactBytes) +
                " bytes of output cover all attempts together. The input of " +
                N0(q.spec.inputBytes) +
                " bytes and the coordination count again for each of up to " +
                q.spec.maxAttempts +
                " attempts. A supplier can still report more later.",
          pds: [
            ["15", "Prices on 15 Dec 2026"],
            ["16", "Prices on 16 Dec 2026"],
          ].map(([a, b]) => ch(pd === a, b, () => set({ pd: a }))),
          parts,
          capP:
            q && p16
              ? "Same use, prices of 16 Dec 2026: no quote"
              : q
                ? "QT-0158 version " + q.n + ", simulated prices in USD, " + N0(q.spec.cpuSeconds) + " CPU seconds allowed"
                : "",
          fY: !!by && !p16,
          fN: !by || p16,
          tie: q
            ? kv([
                ["Run", "RUN-2361 in PRJ-014, Atlas Runway Plan"],
                ["Model", "MDL-0007 v1.3"],
                ["Dataset", "DS-031 v3, snapshot SNAP-0031-v3"],
                ["Purpose", "Synthetic evaluation, a test on demo data"],
                ["Region", q.region + ". The data terms allow only the US. The proposed code does not compare the two"],
                [
                  "Limits, whole run",
                  N0(q.spec.cpuSeconds) +
                    " CPU seconds, " +
                    N0(q.spec.artifactBytes) +
                    " bytes out, " +
                    q.spec.maxAttempts +
                    " attempts, " +
                    q.spec.wallMinutes +
                    " minutes",
                ],
                ["Limits, each attempt", N0(q.spec.inputBytes) + " bytes in, 1 slot, 2 GB memory (not priced)"],
                [
                  "Price list",
                  q.card.id +
                    " revision " +
                    q.card.revision +
                    ", valid from " +
                    DY(q.card.from) +
                    " to " +
                    DT(R.CARDS[q.card.revision - 1].until),
                ],
                ["Currency, cap", q.currency + ", " + U(q.cap)],
                ["Made, expires", DT(q.issued) + " to " + DT(q.expires)],
                ["Demo fingerprint", q.mark + " (a short label, not a security function)"],
              ])
            : [],
          ck: s.ck,
          setCk: (e) => set({ ck: e.target.value }),
          ckT: CASE(s.ck).t,
          ckC: CASE(s.ck).ok ? BLU : REDC,
          vers,
          vN0: !vers.length,
          vYes: vers.length > 0,
          cpA: !j && w.quotes.length > 0 && k_ !== "noprice",
          qL: ask("lindqvist", "R. Lindqvist sets the limits of the run.", "cp"),
          cpu: String(w.spec.cpuSeconds),
          setCpu: doCpu,
          cpN: !!j,
          ltY: canL,
          ltB: lt ? "What if nobody acts before " + DT(lt.t) + "?" : "",
          doLate: once(doLate),
          ltN: SM
            ? "The run is settled. The expiry of this version changes nothing any more."
            : w.held
              ? "This version expires " +
                DT(q.expires) +
                ". The run already holds its money, so " +
                (k_ === "a1" ? "a second attempt could still use it after that." : "the expiry changes nothing for it.")
              : k_ === "void"
                ? "The run was cancelled. Nothing more can expire."
                : lives.length
                  ? (lives.length > 1
                      ? "Versions " + lives.map((x) => x.n).join(" and ") + " are still running but do"
                      : "Version " + lives[0].n + " runs until " + till(lives[0]) + " but does") + " not cover this set-up."
                  : "No version is valid, so nothing can expire now.",
          ltX: !canL && !!q,
          hist: HIST(w),
          opA: k_ !== "void" && !atts.length,
          opB: k_ === "void" || atts.length > 0,
          atV: k_ === "void",
          atY: atts.length > 0,
          atts,
          atT: !atts.length
            ? k_ === "void"
              ? "No attempt ran, so there is no cost."
              : "Nothing has run at this moment, so there is no cost to show."
            : SM
              ? U(SM.cost) +
                " for " +
                PL(atts.length, "attempt") +
                ". " +
                (atts.length > 1 ? "The cancelled one is included." : "The cancelled attempt still costs money.")
              : w.costs.length
                ? U(cs) + " for " + PL(atts.length, "attempt") + ", not settled yet."
                : "No cost is known yet.",
          ivGo: once(() => {
            jump("09:05")();
            foc("iv1523");
          }),
          go905: once(() => {
            jump("09:05")();
            foc("at1523");
          }),
          stl: SM
            ? kv([
                ["Settlement", "SET-0158, " + DT(SM.t) + ", written once"],
                ["Reserved before", U(w.held.cap)],
                ["Final cost", U(SM.cost)],
                ["Released", U(SM.released)],
                ["Above the cap", U(SM.over)],
              ])
            : [],
          stY: !!SM,
          abT:
            "If the cost lines came to " +
            U(ab.cost) +
            ", the settlement would release " +
            U(ab.released) +
            " and show " +
            U(ab.over) +
            " above the cap. It would not hide it.",
          liY: lines.length > 0,
          lrs: lines.map((e) => ({
            a: e.ref,
            b: "Attempt " + e.attempt,
            c: R.NAMES[e.part] + (e.amends ? ", corrects " + e.amends : ""),
            d: U(e.amount),
            e: w.costs.includes(e) ? "In the settlement" : "Later adjustment",
          })),
          tests,
          tsY: tests.length > 0,
          ivY: ivOk,
          ivN: !ivOk,
          ivs: Object.keys(INVS).map((a) => ch(s.iv === a, ivL[a], () => set({ iv: a, mg: {} }))),
          ivAt: IH(later),
          ivT,
          ivR,
          ivD: ivR.length > 0,
          bkA: ivOk && !bk && ["amended", "foreign"].includes(s.iv),
          doBook: once(doBook),
          bkY: bk,
          ivF: s.iv === "foreign" && ivOk,
          kept: ivOk
            ? kv([
                ["Estimate", U(q.estimate) + ", version " + q.n + " unchanged"],
                ["Approved cap", U(apv.cap) + ", unchanged"],
                ["Settled", U(SM.cost) + ", unchanged"],
                ["Adjustments", bk ? U(adj) + " (simulated)" : "None"],
                ["After adjustments", U(aft)],
              ])
            : [],
          credGo: once(() => {
            const z = copy(w),
              x = R.cost(z, "service", t + 1000, { ref: "TEST", attempt: 2, amount: "-" + more, amends: "CL-03" });
            set({
              err: {},
              mg: {
                at: "I",
                t:
                  x.refused === "negative_cost"
                    ? "Refused. Only " + U(left) + " is left on CL-03, so " + U(more) + " cannot be credited. This test changed nothing."
                    : "",
              },
            });
            foc("mgI1523");
          }),
          credB: "Test a credit of " + U(more) + " on CL-03",
          rcs: Object.keys(RACES).map((a) => ch(s.rc === a, RACES[a][0], () => set({ rc: a }))),
          rcT:
            rn +
            " of 4 get money and a slot. " +
            (rn === 4
              ? ""
              : rc[1] === null
                ? "An unset budget means no money, not unlimited money."
                : rr.some((x) => x.answer === "capacity_reserved")
                  ? "Without a slot, no money is held either."
                  : rn === 2
                    ? "The third is one cent short."
                    : "The fourth finds no money left."),
          rrs: rr.map((x) => ({ a: x.id, b: U(x.cap), c: AW[x.answer], d: U(x.funds), col: x.answer === "reserved" ? BLU : REDC })),
          pr: s.pr,
          setPr: (e) => set({ pr: e.target.value }),
          prT,
          prP:
            pr[1].map((x) => (x.cost === null ? "not known" : U(x.cost))).join(" + ") +
            ", for " +
            PL(prN, "result") +
            " finished successfully.",
          fsN: !s.fs,
          fsY: !!s.fs,
          fsGo: once(() => {
            act("Replayed 30 test jobs on two slots.", { fs: true });
            foc("fa1523");
          }),
          fqs: [
            ["fair", "Fair share"],
            ["row", "First come, first served"],
          ].map(([a, b]) => ch(s.fq === a, b, () => set({ fq: a }))),
          bds: "A and B: " + BD("A", "B") + " seconds. A and C: " + BD("A", "C") + " seconds. B and C: " + BD("B", "C") + " seconds.",
          faT: rp
            ? fA
              ? "Everyone gets a turn. B and C wait at most " + Math.max(wt[1].mx, wt[2].mx) + " s."
              : "B and C wait up to " + Math.max(wt[1].mx, wt[2].mx) + " s behind Northwind’s long jobs."
            : "",
          faP: rp
            ? rp.served.length +
              " of 30 jobs served once, never more than " +
              rp.most +
              " slots in use. All done after " +
              rp.end +
              " s (" +
              (fA ? "first come: " : "fair share: ") +
              oth.end +
              " s). " +
              (fA
                ? "Fairness has a price: it takes " +
                  (rp.end - oth.end) +
                  " s longer in all, and Northwind waits up to " +
                  wt[0].mx +
                  " s instead of " +
                  R.waits(oth, "A").max +
                  " s."
                : "It is " + (oth.end - rp.end) + " s faster in all, but it breaks both limits.")
            : "",
          slots,
          wt,
          drs,
          l1T: rp
            ? "Limit 1: a new arrival waited for at most " +
              PL(AHEAD(rp), "job") +
              " of any one other institution. " +
              (AHEAD(rp) > 1 ? "That breaks the limit of 1." : "That is within the limit of 1.")
            : "",
          cond: s.cond,
          setCond: (e) => {
            const v = e.target.value;
            if (CONDS[v] && v !== s.cond) act("Demo condition: " + CNDT[v] + ".", { cond: v, mg: {}, err: {} });
          },
          cdY: !w.held && k_ !== "void",
          cdN: !!w.held || k_ === "void",
          who: s.who,
          setWho: (e) => {
            const v = e.target.value;
            if (v === s.who || !PP[v]) return;
            const d = e.target.getRootNode();
            set(Object.assign(F0(), { who: v }));
            if (s.tab !== "primary")
              setTimeout(() => {
                const x = d.querySelector("[data-state-button][aria-pressed=true]");
                if (x) x.focus();
              }, 80);
          },
          tN: (() => {
            const x = REC("09:05").w.settled;
            return { h: "The run is settled at " + U(x.cost), r: U(x.released) };
          })(),
          back: {
            next: this.back(REC("09:05"), "hd1523"),
            empty: this.back({ who: "lindqvist", w: R.world(), t: R.at(14, "07:55") }, "hd1523"),
            denied: this.back({ who: "park" }, "dn1523"),
            stale: this.back({ who: "lindqvist", w: R.story(D15("07:55")), t: D15("07:55") }, "hd1523"),
            rec: this.back({ who: "lindqvist", ...WAITW() }, "hd1523"),
          },
        },
      ),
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
