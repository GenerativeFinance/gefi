// #1576 Institution budget and usage statement: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const NOW = "2026-12-15T11:00:00Z",
    clone = (x) => structuredClone(x),
    sum = (a, f = (x) => x) => a.reduce((n, x) => n + f(x), 0);
  const canon = (v) =>
    Array.isArray(v)
      ? "[" + v.map(canon).join() + "]"
      : v && typeof v === "object"
        ? "{" +
          Object.keys(v)
            .sort()
            .filter((k) => v[k] !== undefined)
            .map((k) => JSON.stringify(k) + ":" + canon(v[k]))
            .join() +
          "}"
        : JSON.stringify(v);
  const fp = (v) => {
    const s = canon(v);
    let a = 0x811c9dc5,
      b = 0x9e3779b9;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = Math.imul(b ^ c ^ (a >>> 15), 2246822519);
    }
    const h = (n) => (n >>> 0).toString(16).padStart(8, "0");
    return h(a) + h(b);
  };
  const usd = (c) =>
    c === null || c === undefined
      ? "Not known"
      : (c < 0 ? "USD \u2212" : "USD ") +
        String(Math.floor(Math.abs(c) / 100)).replace(/\B(?=(\d{3})+$)/g, ",") +
        "." +
        String(Math.abs(c) % 100).padStart(2, "0");
  const cents = (t) => {
    const m = /^(?:USD\s*)?(\d{1,7})(?:\.(\d{1,2}))?$/.exec(String(t).trim());
    return m ? Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0")) : null;
  };

  const PKG = {
    id: "PKG-02",
    revision: 3,
    approvedBy: "A. Okafor",
    approvedOn: "2026-11-30",
    currency: "USD",
    from: "2026-12-01",
    to: "2026-12-31",
    allowance: 50000,
    tenantCap: 50000,
    seats: 12,
    callsPerDay: 1000,
    caps: { "PRJ-014": 25000, "PRJ-019": 15000 },
    addOns: [{ id: "DAD-01", name: "Sample market data (demo)", licence: "Synthetic data, use inside only", minimum: 2000 }],
    rule: { succeeded: "charge", failed: "charge", cancelled: "charge" }, // owner decision: measured use up to the stop counts, the rest is released
    afterDowngrade: "keep",
  };
  const DRAFT = {
    ...PKG,
    revision: 4,
    approvedBy: null,
    approvedOn: null,
    from: "2027-01-01",
    to: "2027-01-31",
    allowance: 30000,
    tenantCap: 30000,
    seats: 8,
    callsPerDay: 500,
    caps: { "PRJ-014": 18000, "PRJ-019": 8000 },
  };
  const IN_USE = { seats: 9, callsToday: 214 };
  const PROJECTS = { "PRJ-014": "Atlas Runway Plan", "PRJ-019": "Control project" };
  const A = "A. Okafor",
    W = [
      [
        "RUN-2272",
        "PRJ-014",
        2,
        9000,
        [8400],
        "10:50",
        [
          ["reserved", "09:00:00"],
          ["started", "09:00:00"],
          ["succeeded", "10:40:00"],
        ],
      ],
      [
        "RUN-2273",
        "PRJ-019",
        3,
        7000,
        [6010],
        "15:10",
        [
          ["reserved", "14:00:00"],
          ["started", "14:00:00"],
          ["succeeded", "15:00:00"],
        ],
      ],
      [
        "RUN-2274",
        "PRJ-014",
        7,
        6000,
        [5160],
        "10:20",
        [
          ["reserved", "09:10:00"],
          ["started", "09:10:00"],
          ["succeeded", "10:10:00"],
        ],
      ],
      [
        "RUN-2275",
        "PRJ-014",
        9,
        600,
        [240],
        "13:20",
        [
          ["reserved", "13:00:00"],
          ["started", "13:00:00"],
          ["failed", "13:12:00"],
        ],
      ],
      [
        "RUN-2276",
        "PRJ-014",
        10,
        500,
        [110, 210],
        "09:50",
        [
          ["reserved", "09:00:00"],
          ["started", "09:00:00"],
          ["failed", "09:06:00"],
          ["retry", "09:30:00", A],
          ["started", "09:31:00"],
          ["succeeded", "09:38:00"],
        ],
      ],
      [
        "RUN-2277",
        "PRJ-019",
        11,
        1500,
        [],
        null,
        [
          ["reserved", "11:00:00"],
          ["cancelled", "11:02:00"],
        ],
      ],
      [
        "RUN-2278",
        "PRJ-019",
        11,
        500,
        [410],
        "15:30",
        [
          ["reserved", "15:00:00"],
          ["started", "15:00:00"],
          ["succeeded", "15:20:00"],
        ],
      ],
      [
        "RUN-2294",
        "PRJ-019",
        14,
        1500,
        null,
        null,
        [
          ["reserved", "16:00:00"],
          ["started", "16:00:00"],
          ["unconfirmed", "16:10:00"],
        ],
      ],
      [
        "RUN-2361",
        "PRJ-014",
        15,
        1500,
        [130, 810],
        "09:05",
        [
          ["reserved", "08:31:00"],
          ["started", "08:31:00"],
          ["failed", "08:36:30"],
          ["retry", "08:36:30", A],
          ["started", "08:37:00"],
          ["succeeded", "08:47:10"],
        ],
        "SET-0158",
      ],
      [
        "RUN-2360",
        "PRJ-014",
        15,
        1500,
        null,
        null,
        [
          ["reserved", "10:48:02"],
          ["started", "10:48:02"],
          ["failed", "10:53:30"],
          ["retry", "10:53:30", A],
          ["started", "10:53:45"],
        ],
      ],
      ["RUN-2362", "PRJ-019", 15, 1500, null, null, [["reserved", "10:55:00"]]],
    ];
  const at = (d, t) => "2026-12-" + String(d).padStart(2, "0") + "T" + (t.length === 5 ? t + ":00" : t) + "Z";
  const RETRY = [
    [1, "09:00:02"],
    [2, "09:00:03"],
    [3, "09:06:02"],
    [6, "09:38:05"],
    [4, "09:38:20"],
    [5, "09:38:21"],
    [6, "09:41:00"],
    [3, "09:42:00"],
  ];
  const start = () => {
    const events = W.flatMap(([run, project, d, , , , ev]) => {
      const all = ev.map(([kind, t, by], i) => ({
        id: run.replace("RUN", "E") + "-" + (i + 1),
        run,
        project,
        seq: i + 1,
        kind,
        at: at(d, t),
        by: by || null,
        got: at(d, t),
      }));
      return run === "RUN-2276" ? RETRY.map(([n, t]) => ({ ...all[n - 1], got: at(d, t) })) : all;
    });
    return {
      pkg: clone(PKG),
      caps: Object.fromEntries(W.map((x) => [x[0], x[3]])),
      events,
      settled: W.filter((x) => x[4] && x[4].length).map((x) => ({ run: x[0], id: x[7] || null, attempts: x[4], at: at(x[2], x[5]) })),
      disputes: [
        {
          id: "DPT-007",
          run: "RUN-2278",
          raisedBy: "okafor",
          at: at(14, "10:00"),
          reason: "This run was started in PRJ-019 by mistake.",
          status: "open",
          credit: 0,
          decidedBy: null,
          decidedAt: null,
          why: null,
        },
      ],
    };
  };

  const text = (v) => typeof v === "string" && v.trim() !== "";
  const approved = (p) => text(p.approvedBy) && !!p.approvedOn;
  const NEXT = {
    "": ["reserved"],
    reserved: ["started", "cancelled"],
    started: ["succeeded", "failed", "cancelled", "unconfirmed"],
    failed: ["retry"],
    retry: ["started", "cancelled"],
    unconfirmed: ["succeeded", "failed", "cancelled"],
    succeeded: [],
    cancelled: [],
  };
  const group = (events) => {
    const kept = new Map();
    let repeats = 0;
    for (const { got, ...e } of events) {
      const old = kept.get(e.id);
      if (old) {
        if (canon(old) !== canon(e)) return { refused: "changed_repeat", id: e.id };
        repeats++;
      } else kept.set(e.id, e);
    }
    const jobs = {};
    for (const e of kept.values()) (jobs[e.run] ||= []).push(e);
    for (const k in jobs) jobs[k].sort((a, b) => a.seq - b.seq);
    return { jobs, repeats };
  };
  const outcome = (rows, p) => {
    if (rows.some((e, i) => e.seq !== i + 1)) return ["exception", "missing"];
    if (rows.some((e) => e.project !== rows[0].project)) return ["exception", "two_projects"];
    let before = "",
      last = "";
    for (const e of rows) {
      if (!NEXT[before].includes(e.kind)) return ["exception", "order"];
      if (e.kind === "retry" && !text(e.by)) return ["exception", "retry_not_approved"];
      if (last && e.at < last) return ["exception", "backwards"];
      const day = e.at.slice(0, 10);
      if (day < p.from || day > p.to) return ["exception", "outside_period"];
      before = e.kind;
      last = e.at;
    }
    return ["succeeded", "cancelled", "failed", "reserved"].includes(before) ? [before, null] : ["exception", "not_confirmed"];
  };
  const book = (w, o = {}) => {
    const p = w.pkg;
    if (!approved(p)) return { refused: "no_approved_offer" };
    const until = o.until || w.now || NOW,
      g = group(w.events.filter((e) => (e.got || e.at) <= until && !(o.missing || []).includes(e.id)));
    if (g.refused) return g;
    const lines = Object.keys(g.jobs)
      .sort((a, b) => {
        const x = g.jobs[a].at(-1).at,
          y = g.jobs[b].at(-1).at;
        return x < y ? -1 : x > y ? 1 : a < b ? -1 : 1;
      })
      .map((run) => {
        const rows = g.jobs[run],
          [state, why] = outcome(rows, p),
          cap = w.caps[run],
          s = w.settled.find((x) => x.run === run && x.at <= until),
          attempts = rows.filter((e) => e.kind === "started").length;
        const ended = ["succeeded", "failed", "cancelled"].includes(state),
          cost = !ended ? null : s ? sum(s.attempts) : attempts ? null : 0,
          done = ended && cost !== null;
        const charged = done && p.rule[state] === "charge" ? cost : 0;
        const stage = done
          ? state === "cancelled"
            ? "cancelled"
            : state === "failed"
              ? "failed"
              : "charged"
          : ended
            ? "cost_missing"
            : state === "reserved"
              ? "waiting"
              : why === "not_confirmed" &&
                  ["started", "retry"].includes(rows.at(-1).kind) &&
                  !w.events.some((e) => e.run === run && (o.missing || []).includes(e.id))
                ? "running"
                : "person";
        const ds = w.disputes.filter((d) => d.run === run && d.at <= until);
        return {
          run,
          project: rows[0].project,
          state,
          why,
          stage,
          attempts,
          cap,
          cost,
          perAttempt: done && s ? s.attempts : [],
          settlement: s ? s.id : null,
          charged,
          notCharged: done ? cost - charged : 0,
          reserved: done ? 0 : cap,
          released: done ? Math.max(0, cap - charged) : 0,
          over: done ? Math.max(0, cost - cap) : 0,
          disputed: ds.some((d) => d.status === "open"),
          credit: sum(
            ds.filter((d) => d.status === "upheld" && d.decidedAt <= until),
            (d) => d.credit,
          ),
          last: rows.at(-1).at,
        };
      });
    const names = [...new Set([...Object.keys(p.caps), ...lines.map((l) => l.project)])].sort(),
      minimum = sum(p.addOns, (a) => a.minimum);
    const row = (id, cap, ls, extra = 0) => {
      const used = sum(ls, (l) => l.charged) + extra,
        credit = sum(ls, (l) => l.credit),
        reserved = sum(ls, (l) => l.reserved);
      return { id, cap, used, credit, reserved, available: cap - used + credit - reserved };
    };
    const rows = names.map((n) =>
      row(
        n,
        p.caps[n] || 0,
        lines.filter((l) => l.project === n),
      ),
    );
    rows.push(row("reserve", p.allowance - sum(Object.values(p.caps)), [], minimum));
    const usage = sum(lines, (l) => l.charged),
      credits = sum(lines, (l) => l.credit);
    const total = { cap: p.allowance, usage, minimum, used: usage + minimum, credit: credits, reserved: sum(lines, (l) => l.reserved) };
    total.available = total.cap - total.used + total.credit - total.reserved;
    const breaches = rows
      .filter(
        (r) =>
          r.id !== "reserve" &&
          sum(
            lines.filter((l) => l.project === r.id),
            (l) => l.charged,
          ) > r.cap,
      )
      .map((r) => "project " + r.id);
    if (total.used > p.tenantCap) breaches.push("organisation");
    const n = (s) => lines.filter((l) => l.stage === s).length;
    const holds = [
      until.slice(0, 10) <= p.to ? "period_open" : "",
      ...["running", "waiting", "person", "cost_missing"].map((s) => (n(s) ? s : "")),
      breaches.length ? "cap" : "",
    ].filter(Boolean);
    return {
      until,
      lines,
      rows,
      total,
      repeats: g.repeats,
      breaches,
      holds,
      person: n("person") + n("cost_missing"),
      open: lines.filter((l) => l.reserved > 0).length,
      disputes: lines.filter((l) => l.disputed).length,
      allCosts: sum(lines, (l) => l.cost || 0),
      notCharged: sum(lines, (l) => l.notCharged),
    };
  };
  const allow = (p, stage, f) => {
    if (!approved(p)) return "no_approved_offer";
    if (!f) return "nothing_asked";
    if (stage === "download") return f.revision === p.revision || p.afterDowngrade === "keep" ? "ok" : "record_not_kept_after_downgrade";
    if (f.on < p.from || f.on > p.to) return "outside_package_period";
    if (stage === "enrollment") return f.seats < p.seats ? "ok" : "seat_limit";
    if (stage === "execution") return f.reserved ? "ok" : "not_reserved";
    if (f.calls >= p.callsPerDay) return "api_limit";
    if (!(f.project in p.caps)) return "project_not_in_package";
    if (f.projectCommitted + f.amount > p.caps[f.project]) return "project_cap";
    return f.allCommitted + f.amount > p.tenantCap ? "tenant_cap" : "ok";
  };
  const facts = (w, project, amount, o) => {
    const b = book(w, o);
    if (b.refused) return null;
    const r = b.rows.find((x) => x.id === project) || { used: 0, credit: 0, reserved: 0 };
    return {
      on: b.until.slice(0, 10),
      calls: IN_USE.callsToday,
      project,
      amount,
      projectCommitted: r.used - r.credit + r.reserved,
      allCommitted: b.total.used - b.total.credit + b.total.reserved,
    };
  };

  const TEST = { "RUN-2272": 8400, "RUN-2275": 240, "RUN-2276": 320, "RUN-2277": 0, "RUN-2278": 410 };
  const test = (w, how = "asDelivered") => {
    let ev = w.events.filter((e) => e.run in TEST).map((e) => ({ ...e, got: undefined }));
    if (how === "reversed") ev = ev.reverse();
    if (how === "twice") ev = [...ev, ...ev];
    if (how === "altered") ev = [...ev, { ...ev.find((e) => e.id === "E-2276-6"), kind: "failed" }];
    if (how === "missing") ev = ev.filter((e) => e.id !== "E-2276-5");
    const b = book({ ...w, events: ev, disputes: [] });
    if (b.refused) return b;
    const lines = b.lines
      .map((l) => ({
        run: l.run,
        stage: l.stage,
        why: l.why,
        attempts: l.attempts,
        expected: TEST[l.run],
        charged: l.charged,
        ok: l.charged === TEST[l.run],
      }))
      .sort((x, y) => (x.run < y.run ? -1 : 1));
    return {
      lines,
      events: ev.length,
      repeats: b.repeats,
      expected: sum(Object.values(TEST)),
      charged: b.total.usage,
      ok: lines.every((l) => l.ok),
      person: b.person,
    };
  };

  const NAMES = {
    okafor: "A. Okafor",
    haddad: "M. Haddad",
    lindqvist: "R. Lindqvist",
    weber: "T. Weber",
    osei: "K. Osei",
    park: "J. Park",
  };
  const RIGHTS = {
    okafor: ["all", "dispute", "decide", "cancel", "export"],
    haddad: ["all", "dispute", "decide", "evidence", "export"],
    lindqvist: ["PRJ-014", "export"],
    weber: [],
    osei: [],
    park: [],
  };
  const can = (who, what) => (RIGHTS[who] || []).includes(what);
  const sees = (who, project) => can(who, "all") || can(who, project);
  const tick = (w, t) => {
    if (!w.now || w.now < t) w.now = t;
  };
  const lineOf = (w, run) => {
    const b = book(w);
    return b.refused ? null : b.lines.find((l) => l.run === run) || null;
  };
  const raise = (w, who, run, reason, t) => {
    if (!can(who, "dispute")) return { refused: "not_permitted" };
    const l = lineOf(w, run);
    if (!l) return { refused: "unknown_run" };
    if (l.charged - l.credit <= 0) return { refused: "nothing_charged" };
    if (l.disputed) return { refused: "already_open" };
    if (!text(reason)) return { refused: "reason_needed" };
    const d = {
      id: "DPT-" + String(7 + w.disputes.length).padStart(3, "0"),
      run,
      raisedBy: who,
      at: t,
      reason: reason.trim(),
      status: "open",
      credit: 0,
      decidedBy: null,
      decidedAt: null,
      why: null,
    };
    w.disputes.push(d);
    tick(w, t);
    return { ok: d };
  };
  const decide = (w, who, id, status, credit, why, t) => {
    if (!can(who, "decide")) return { refused: "not_permitted" };
    const d = w.disputes.find((x) => x.id === id);
    if (!d) return { refused: "unknown_dispute" };
    if (d.status !== "open") return { refused: "already_decided" };
    if (d.raisedBy === who) return { refused: "own_dispute" };
    if (!["upheld", "rejected"].includes(status)) return { refused: "choose" };
    const l = lineOf(w, d.run);
    if (!l) return { refused: "unknown_run" };
    if (status === "upheld" && !(Number.isInteger(credit) && credit > 0)) return { refused: "credit_needed" };
    if (status === "upheld" && credit > l.charged - l.credit) return { refused: "credit_too_high", most: l.charged - l.credit };
    if (!text(why)) return { refused: "reason_needed" };
    Object.assign(d, { status, credit: status === "upheld" ? credit : 0, decidedBy: who, decidedAt: t, why: why.trim() });
    tick(w, t);
    return { ok: d };
  };
  const add = (w, run, kind, by, t) => {
    const rows = group(w.events).jobs[run];
    w.events.push({
      id: run.replace("RUN", "E") + "-" + (rows.length + 1),
      run,
      project: rows[0].project,
      seq: rows.length + 1,
      kind,
      at: t,
      by,
      got: t,
    });
    tick(w, t);
  };
  const PROOF = { stopped: ["cancelled", 180], finished: ["succeeded", 630] };
  const evidence = (w, who, run, what, t) => {
    if (!can(who, "evidence")) return { refused: "not_permitted" };
    const l = lineOf(w, run);
    if (!l || l.stage !== "person" || l.why !== "not_confirmed") return { refused: "nothing_open" };
    if (!PROOF[what]) return { refused: "choose" };
    add(w, run, PROOF[what][0], null, t);
    w.settled.push({ run, id: null, attempts: [PROOF[what][1]], at: t });
    return { ok: lineOf(w, run) };
  };
  const cancelWaiting = (w, who, run, t) => {
    if (!can(who, "cancel")) return { refused: "not_permitted" };
    const l = lineOf(w, run);
    if (!l || l.stage !== "waiting") return { refused: "not_waiting" };
    add(w, run, "cancelled", null, t);
    return { ok: lineOf(w, run) };
  };

  const slim = (l) => ({
    run: l.run,
    project: l.project,
    stage: l.stage,
    attempts: l.attempts,
    cost: l.cost,
    charged: l.charged,
    reserved: l.reserved,
    credit: l.credit,
    disputed: l.disputed,
  });
  const adjustments = (w, project, until) => {
    const runs = new Set(w.events.filter((e) => e.project === project).map((e) => e.run));
    return sum(
      w.disputes.filter((d) => runs.has(d.run) && d.status === "upheld" && d.decidedAt <= until),
      (d) => d.credit,
    );
  };
  const adjusted = (b, project, n) => {
    const f = (r) => ({ ...r, credit: r.credit + n, available: r.available + n });
    return !n ? b : { ...b, rows: b.rows.map((r) => (r.id === project ? f(r) : r)), total: f(b.total) };
  };
  const forProject = (w, project, o = {}) => {
    const c = w.pkg.caps[project],
      b = book(
        {
          ...w,
          events: w.events.filter((e) => e.project === project),
          disputes: [],
          pkg: { ...w.pkg, caps: { [project]: c }, allowance: c, tenantCap: c, addOns: [] },
        },
        o,
      );
    return b.refused ? b : adjusted({ ...b, rows: b.rows.filter((r) => r.id === project) }, project, adjustments(w, project, b.until));
  };
  const figures = (inp, project) => {
    let b = book(
      project ? { ...inp, pkg: { ...inp.pkg, allowance: inp.pkg.caps[project], tenantCap: inp.pkg.caps[project], addOns: [] } } : inp,
      { until: inp.until },
    );
    if (!b.refused && project) b = adjusted(b, project, inp.adjustments || 0);
    return b.refused
      ? b
      : {
          lines: b.lines.map(slim),
          rows: project ? b.rows.filter((r) => r.id === project) : b.rows,
          total: project ? null : b.total,
          holds: b.holds,
          repeats: b.repeats,
        };
  };
  const statement = (w, who) => {
    if (!can(who, "export")) return { refused: "not_permitted" };
    const until = w.now || NOW,
      only = can(who, "all") ? null : RIGHTS[who].find((x) => x.startsWith("PRJ-")),
      mine = (x) => !only || x.project === only;
    if (!approved(w.pkg)) return { refused: "no_approved_offer" };
    const events = clone(w.events.filter(mine)),
      runs = new Set(events.map((e) => e.run)),
      of = (x) => runs.has(x.run),
      { allowance, tenantCap, addOns, seats, callsPerDay, ...p } = clone(w.pkg);
    const inputs = {
      until,
      pkg: only ? { ...p, caps: { [only]: p.caps[only] } } : clone(w.pkg),
      caps: Object.fromEntries(Object.entries(w.caps).filter(([k]) => runs.has(k))),
      events,
      settled: clone(w.settled.filter(of)),
      disputes: only ? [] : clone(w.disputes.filter(of)),
      adjustments: (only && adjustments(w, only, until)) || undefined,
    };
    const f = figures(inputs, only);
    if (f.refused) return f;
    const body = {
      id: "UST-2026-12",
      kind: f.holds.length ? "interim" : "complete",
      madeFor: NAMES[who],
      only,
      origin: "synthetic",
      inputs,
      figures: f,
    };
    return { ...body, mark: fp(body) };
  };
  const outdated = (made, now) => {
    const f = (s) => fp([s.figures, s.inputs.disputes]);
    return f(made) !== f(now);
  };
  const verify = (s) => {
    const { mark, ...body } = s;
    if (mark !== fp(body)) return "mark_differs";
    const f = figures(body.inputs, body.only);
    return f.refused || canon(f) !== canon(body.figures) ? "figures_do_not_follow" : "ok";
  };

  const KINDS = ["attempts", "data_minimum", "support", "validation", "onboarding"];
  const perWorkflow = (costs, reviewed) => {
    const missing = KINDS.filter((k) => !costs.some((c) => c.kind === k)),
      total = sum(costs, (c) => c.amount),
      estimated = sum(
        costs.filter((c) => c.basis === "estimate"),
        (c) => c.amount,
      ),
      known = reviewed > 0 && !missing.length;
    return {
      status: !known ? "unavailable" : costs.some((c) => c.basis === "estimate") ? "estimate" : "observed",
      missing,
      total,
      estimated,
      reviewed,
      each: known ? Math.floor((2 * total + reviewed) / (2 * reviewed)) : null,
      rounded: known && total % reviewed !== 0,
    };
  };
  const REVIEWED = ["RUN-2272", "RUN-2273", "RUN-2274", "RUN-2276"];
  const cases = (w) => {
    const b = book(w);
    if (b.refused) return null;
    const c = (a, d, s, v, o) => KINDS.map((kind, i) => ({ kind, amount: [a, d, s, v, o][i][0], basis: [a, d, s, v, o][i][1] })),
      O = "observed",
      E = "estimate",
      all = b.allCosts,
      min = b.total.minimum;
    return {
      observed: { reviewed: 4, costs: c([all, O], [min, O], [6000, O], [12000, O], [18000, E]) },
      lowUse: { reviewed: 2, costs: c([Math.round(all / 2), E], [min, O], [6000, E], [6000, E], [18000, E]) },
      highSupport: { reviewed: 4, costs: c([all, O], [min, O], [24000, E], [12000, O], [18000, E]) },
    };
  };

  return {
    NOW,
    at,
    fp,
    usd,
    cents,
    PKG,
    DRAFT,
    IN_USE,
    PROJECTS,
    start,
    approved,
    book,
    forProject,
    allow,
    facts,
    TEST,
    test,
    NAMES,
    RIGHTS,
    can,
    sees,
    raise,
    decide,
    evidence,
    cancelWaiting,
    statement,
    outdated,
    verify,
    KINDS,
    REVIEWED,
    perWorkflow,
    cases,
  };
})();

const U = R.usd,
  W0 = R.start(),
  BLU = "var(--prit)",
  AMB = "var(--wa)",
  GRY = "var(--mu)",
  P14 = "PRJ-014";
const kv = (a) => a.map(([k, v]) => ({ k, v })),
  LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  dot = (t) => (/[.?!]$/.test(t) ? t : t + "."),
  cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const NUM = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"],
  nw = (n) => NUM[n] || String(n);
const day = (t) => +t.slice(8, 10) + " " + MO[+t.slice(5, 7) - 1],
  hm = (t) => {
    const x = t.slice(11, 19);
    return x.endsWith(":00") ? x.slice(0, 5) : x;
  },
  when = (t) => day(t) + " 2026, " + hm(t) + " UTC";
const NM = R.NAMES,
  JN = (id) => (id === P14 ? "PRJ-014 Atlas Runway Plan" : id === "PRJ-019" ? "PRJ-019, control project" : "Not assigned to a project");
const LATE = ["E-2276-5", "E-2276-6"];
const SW = {
  charged: "Finished, charged",
  failed: "Failed, use up to the stop charged",
  cancelled: "Cancelled, use up to the stop charged",
  running: "Running",
  waiting: "Waiting to start",
  person: "Needs a person",
  cost_missing: "Finished, cost not in yet",
};

// a run cancelled before its first attempt used nothing
const swd = (l) => (l.stage === "cancelled" && !l.cost ? "Cancelled before it started, nothing used" : SW[l.stage]);

// what one person may see. Every figure on the page comes from here
const view = (w, who, o) => {
  if (R.can(who, "all")) return R.book(w, o);
  return R.forProject(w, P14, o);
};
// what new runs can really reserve: the unassigned part of the allowance is open to no run
const free = (b) =>
  Math.min(
    b.total.available,
    b.rows.filter((r) => r.id !== "reserve").reduce((n, r) => n + Math.max(0, r.available), 0),
  );
// a double click counts once: its second click neither presses the button that has taken the place of the first nor moves the focus
const single = (frame) => {
  let b = false;
  const at = (e) => !!(e.target.closest && e.target.closest("button"));
  frame?.addEventListener(
    "mousedown",
    (e) => {
      if (e.detail > 1 && b) e.preventDefault();
    },
    true,
  );
  frame?.addEventListener(
    "click",
    (e) => {
      if (e.detail < 2) b = at(e);
      else if (b && at(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
};
const other = (who) => (who === "haddad" ? "okafor" : "haddad"),
  STEP = (n) => new Date(Date.parse("2026-12-15T11:05:00Z") + n * 60000).toISOString().slice(0, 19) + "Z";
const F0 = () => ({ pf: "", dv: "", dc: "", dr: "", rzo: false, rz: "", rr: "", ck: "", err: {}, mg: {} });

const START = () =>
  Object.assign(
    {
      who: "okafor",
      w: R.start(),
      n: 0,
      late: false,
      nop: false,
      bad: {},
      docs: {},
      ru: false,
      xo: "",
      sl: false,
      tp: "PRJ-014",
      ta: "80.00",
      sit: "now",
      sm: false,
      kp: "keep",
      ts: "asDelivered",
      tq: false,
      wq: false,
      wc: "all",
      log: [],
    },
    F0(),
  );

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
    const attach = this.rootRef;
    this.rootRef = (el) => {
      attach(el);
      if (el && !this.counted) {
        this.counted = true;
        single(el.closest("[data-screen-frame]"));
      }
    };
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
    const w = s.w,
      who = s.who,
      nm = NM[who],
      err = s.err || {},
      mg = s.mg || {},
      den = !(R.RIGHTS[who] || []).length,
      all = R.can(who, "all"),
      only = !all,
      nop = !den && s.nop,
      ok = !den && !nop,
      bad = !!s.bad[who];
    const o_ = s.late ? { missing: LATE } : {},
      b = view(w, who, o_),
      t = b.total,
      run = (r) => b.lines.find((l) => l.run === r),
      some = b.lines.length > 0;
    const say_ = (at) => (mg.at === at ? mg.t : ""),
      edf = (k) => (e) => set({ [k]: e.target.value, mg: {}, err: err[k] ? { ...err, [k]: "" } : err }),
      pck = (k, v) => () => set({ [k]: v, mg: {}, err: err[k] ? { ...err, [k]: "" } : err }),
      wrong = (k, x, id) => {
        set({ err: { [k]: x }, mg: {} });
        foc((id || k) + "1576");
      };
    const rec = (t, o) => act(t, { ...o, log: [...(this.state.log || []), { t, by: who }] }),
      lg_ = (s.log || []).filter((l) => all || !l.by || l.by === who);
    // one step that changes the record: works on a copy, a refusal changes nothing
    const step = (f, line, at, id, x) => {
      const q = structuredClone(this.state.w),
        T = STEP(this.state.n),
        r = f(q, T);
      if (r.refused) return r;
      rec(when(T) + ": " + nm + " " + line(r.ok, q), Object.assign(F0(), { w: q, n: this.state.n + 1, mg: { at, t: x(r.ok, q) } }));
      foc(id + "1576");
      return r;
    };
    const T = STEP(s.n),
      trial = (f) => {
        const q = structuredClone(w);
        const r = f(q);
        return r.refused ? null : { q, l: r.ok, b: view(q, who, o_) };
      };
    // ---- what needs a person: the one list behind the KPI, headline, next step and tab
    const pl = b.lines.filter((l) => l.stage === "person" || l.stage === "cost_missing"),
      proof = pl.find((l) => l.run === "RUN-2294"),
      lateL = pl.filter((l) => s.late && l.run === "RUN-2276");
    const opD = all ? w.disputes.filter((d) => d.status === "open") : [],
      cd = opD.find((d) => d.raisedBy !== who) || opD[0] || null,
      odo = opD.filter((d) => d !== cd);
    const need = [
      ...(proof ? [["RUN-2294", "needs proof of what happened", "proof"]] : []),
      ...opD.map((d) => [d.id, "needs a decision", "a decision"]),
    ];
    const doc = s.docs[who] || null,
      cur = ok && !s.late ? R.statement(w, who) : null,
      old = !!doc && !!cur && !cur.refused && R.outdated(doc, cur);
    const chg = (only ? "figures" : "figures or disputes") + " changed",
      nx = s.late ? "late" : bad ? "make" : all && proof ? "proof" : cd ? "dispute" : !doc || old ? "make" : "none",
      ddr = cd ? NM[other(cd.raisedBy)] : "";
    const NXT = {
      late: [
        "Two messages are late",
        "Next: let the two late events arrive. Until then no statement is made.",
        "Go to the late events",
        "lt",
      ],
      proof: [
        "RUN-2294 needs proof",
        "Next: M. Haddad records the proof for RUN-2294. " + (cd ? ddr + " then decides " + cd.id + "." : ""),
        "Go to the proof",
        "pr",
      ],
      dispute: [cd ? cd.id + " needs a decision" : "", "Next: " + ddr + " decides " + (cd ? cd.id : "") + ".", "Go to the dispute", "dp"],
      make: [
        "The interim statement can be " + (doc ? "made again" : "made"),
        "Next: " +
          (bad
            ? "make the statement again, because it could not be made"
            : doc
              ? "make the statement again, because " + chg
              : "make the interim statement") +
          ". It is not sent to anyone.",
        "Go to the statement",
        "sq",
      ],
      none: [
        "Nothing more to do today",
        "Your interim statement is up to date. It was made, not sent. It stays interim at least until 31 Dec 2026.",
        "Open the statement",
        "ds",
      ],
    }[nx];
    // ---- headline and bar
    const fits = b.rows.filter((r) => r.id !== "reserve"),
      una = b.rows.find((r) => r.id === "reserve"),
      net = t.used - t.credit,
      pc = (n, m_) => Math.max(0, Math.min(100, (n / m_) * 100)).toFixed(2) + "%",
      opn = b.lines.filter((l) => l.reserved > 0);
    const forRuns = free(b),
      adj = only ? "adjustments" : "credit",
      bE =
        U(net) +
        (t.credit ? " used after " + adj : " used") +
        " + " +
        U(t.reserved) +
        " reserved + " +
        U(t.available) +
        " available = " +
        U(t.cap) +
        (only ? ", the cap of PRJ-014." : ", the allowance.");
    const hT =
      U(forRuns) +
      " can still be reserved " +
      (only ? "in PRJ-014" : "for new runs") +
      ". " +
      (need.length
        ? need.length > 3
          ? nw(need.length) + " things need a person."
          : need.map((x) => x[0] + " " + x[1]).join(", and ") + "."
        : !some
          ? "No run has started yet."
          : only
            ? "No run here needs proof."
            : "Nothing waits for a decision.") +
      (lateL.length ? " RUN-2276 waits for two late events." : "");
    const hP = only
      ? "In this package you can see PRJ-014 only. What is available already includes adjustments that are not itemised for you."
      : "That is at most " +
        LST(fits.map((r) => U(r.available) + " in " + r.id)) +
        ". In all " +
        U(t.available) +
        " of the allowance is available, but " +
        U(una.available) +
        " of it is not assigned to a project. Using that part takes a new package revision.";
    const ltT = s.late
      ? "Two messages about RUN-2276 are not in yet: the start of its second attempt and its end. Until they arrive nothing is charged for it and its cap stays reserved. RUN-2276 can add at most " +
        U(lateL.length ? lateL[0].cap : 0) +
        " to Used."
      : "";
    // ---- step 1, the proof
    const who2 = (w_, x, id, m_) => {
      const y = who === w_;
      return {
        no: !y,
        yes: y,
        t: x,
        sb: !y,
        b: "Continue as " + NM[w_] + " (demo)",
        m: m_,
        l: !m_,
        sw: () => {
          set(Object.assign(F0(), { who: w_ }));
          foc(id + "1576");
        },
      };
    };
    const l94 = run("RUN-2294"),
      prv = (k) => trial((q) => R.evidence(q, "haddad", "RUN-2294", k, T)),
      pA = all && proof ? prv("stopped") : null,
      pB = all && proof ? prv("finished") : null,
      pSel = s.pf === "stopped" ? pA : s.pf === "finished" ? pB : null;
    const av = (x) => U(x.total.available) + " available",
      nr = (x) => (only ? "" : ". New runs can reserve " + U(free(x))),
      res = (x) => av(x) + ", " + U(x.total.reserved) + " reserved" + nr(x);
    const pfGo = () => {
      const k = this.state.pf;
      if (!k) {
        wrong("pf", "Choose what the proof shows. A run cannot be closed without proof.", "pr");
        return;
      }
      step(
        (q, T_) => R.evidence(q, who, "RUN-2294", k, T_),
        (l) =>
          "recorded proof for RUN-2294: it had " +
          (k === "stopped" ? "stopped" : "finished") +
          ", cost " +
          U(l.cost) +
          ", charged " +
          U(l.charged) +
          ".",
        "P",
        "mp",
        (l, q) => "Proof recorded (simulated). " + U(l.released) + " was released to PRJ-019. Now " + res(view(q, who, o_)) + ".",
      );
    };
    // ---- step 2, the dispute
    const cl = cd ? run(cd.run) : null,
      most = cl ? cl.charged - cl.credit : 0,
      dAmt = R.cents(s.dc),
      dSel = !cd || !s.dv ? null : trial((q) => R.decide(q, other(cd.raisedBy), cd.id, s.dv, dAmt, "x", T));
    const dvGo = () => {
      const z = this.state;
      const r = step(
        (q, T_) => R.decide(q, who, cd.id, z.dv, R.cents(z.dc), z.dr, T_),
        (d) =>
          (d.status === "upheld" ? "upheld " : "rejected ") +
          d.id +
          (d.credit ? ", credit " + U(d.credit) : ", no credit") +
          ". Reason: " +
          dot(d.why),
        "D",
        "md",
        (d, q) =>
          (d.status === "upheld"
            ? "Credit " + U(d.credit) + " recorded (simulated) for " + d.run + ". No money is paid out."
            : d.id + " was rejected (simulated). The charge stays.") +
          " Now " +
          res(view(q, who, o_)) +
          ".",
      );
      if (!r.refused) return;
      if (r.refused === "choose") wrong("dv", "Choose uphold or reject.", "dp");
      else if (r.refused === "credit_needed") wrong("dc", "Enter an amount above zero, such as 4.10. At most " + U(most) + ".");
      else if (r.refused === "credit_too_high")
        wrong(
          "dc",
          "At most " +
            U(r.most) +
            " can be credited. That is what is charged for " +
            cd.run +
            (cl.credit ? " after earlier credits" : "") +
            ".",
        );
      else if (r.refused === "reason_needed") wrong("dr", "Give a reason. It stays with the dispute.");
    };
    const rzl = all ? b.lines.filter((l) => l.charged - l.credit > 0 && !l.disputed) : [];
    const rzGo = () => {
      const z = this.state;
      if (!z.rz || !rzl.some((l) => l.run === z.rz)) {
        wrong("rz", "Choose the charged line.", "rzb");
        return;
      }
      const r = step(
        (q, T_) => R.raise(q, who, z.rz, z.rr, T_),
        (d) => "raised " + d.id + " on " + d.run + ". Reason: " + dot(d.reason),
        "C",
        "mc",
        (d) => d.id + " is open (simulated). The charge still counts. " + NM[other(who)] + " decides, because you raised it.",
      );
      if (r.refused === "reason_needed") wrong("rr", "Say why the charge is wrong.");
    };
    const lastD = [...w.disputes].filter((d) => d.status !== "open").sort((x, y) => (x.decidedAt < y.decidedAt ? 1 : -1))[0];
    // ---- projects, reserved amounts, runs
    const rows = b.rows.concat(only ? [] : [{ id: "T", ...t }]).map((r) => ({
      n: r.id === "T" ? "Total" : JN(r.id),
      a: U(r.cap),
      b: U(r.used),
      c: U(r.credit),
      d: U(r.reserved),
      e: U(r.available),
      u: pc(r.used - r.credit, r.cap),
      v: pc(r.reserved, r.cap),
    }));
    const rv = opn.map((l) => {
      const wt = l.stage === "waiting";
      return {
        n: l.run + ", " + U(l.reserved),
        s: l.run === "RUN-2276" ? "Two messages are late" : l.stage === "running" ? "Running, attempt " + l.attempts : swd(l),
        c: l.stage === "person" || l.stage === "cost_missing" ? AMB : BLU,
        w:
          l.stage === "running"
            ? "Waits for the run to end and its cost to arrive."
            : wt
              ? "Waits for its turn to start. Nothing has been spent on it."
              : l.run === "RUN-2276"
                ? "Waits for the end of its second attempt to be reported."
                : "Waits for proof. It stopped answering " + when(l.last) + ". Its cost is not known.",
        q:
          l.project +
          ". " +
          (l.stage === "running"
            ? "A. Okafor and R. Lindqvist can ask to stop it on its run page, not here."
            : wt
              ? who === "okafor"
                ? "You can cancel it. The full amount is then released."
                : "Only A. Okafor can cancel it here."
              : l.run === "RUN-2276"
                ? "Nobody has to act yet."
                : "M. Haddad records the proof above."),
        can: wt && who === "okafor",
        b: "Cancel " + l.run + " (simulated)",
        go: () =>
          step(
            (q, T_) => R.cancelWaiting(q, who, l.run, T_),
            () => "cancelled " + l.run + " before it started. Cost " + U(0) + ", " + U(l.cap) + " released.",
            "C",
            "mc",
            (x, q) =>
              l.run +
              " was cancelled before it started (simulated). " +
              U(l.cap) +
              " was released to " +
              l.project +
              ". Now " +
              res(view(q, who, o_)) +
              ".",
          ),
      };
    });
    const stW = (l) =>
      (s.late && l.run === "RUN-2276"
        ? "Two messages are late"
        : l.stage === "charged" && l.attempts > 1
          ? "Finished after " + PL(l.attempts, "attempt") + ", charged once"
          : swd(l)) +
      (l.disputed ? ". Disputed, still counted" : "") +
      (l.credit ? ". Credit " + U(l.credit) : "");
    const runs = b.lines.map((l) => ({
      n: l.run,
      s: l.project + ", " + day(w.events.find((e) => e.run === l.run).at) + ", " + PL(l.attempts, "attempt"),
      a: stW(l),
      b: U(l.cost),
      c: U(l.charged),
      d: U(l.reserved),
      e: U(l.released),
    }));
    // ---- three lines explained
    const evOf = (r) => {
      const m_ = new Map();
      w.events.filter((e) => e.run === r && !(s.late && LATE.includes(e.id))).forEach((e) => m_.set(e.id, e));
      return [...m_.values()].sort((x, y) => x.seq - y.seq);
    };
    const trail = (r) => {
      let n = 0;
      const l = run(r),
        se = w.settled.find((x) => x.run === r);
      return kv(
        evOf(r)
          .map((e) => {
            if (e.kind === "started") n++;
            const auto = r === "RUN-2361" && e.kind === "retry";
            return [
              hm(e.at) + " UTC",
              e.kind === "reserved"
                ? U(l.cap) + " reserved"
                : e.kind === "started"
                  ? "Attempt " + n + " started"
                  : e.kind === "retry"
                    ? auto
                      ? "Second attempt, covered by the cap A. Okafor approved"
                      : "A. Okafor approved a retry"
                    : e.kind === "failed"
                      ? "Attempt " +
                        n +
                        (r === "RUN-2361"
                          ? " cancelled by the service in start-up, its cost of " + U(l.perAttempt[0]) + " is kept"
                          : " failed, short fault")
                      : "Attempt " + n + " finished",
            ];
          })
          .concat(r === "RUN-2361" && l && l.cost !== null ? [["08:55 UTC", "8 cost lines recorded, " + U(l.cost)]] : [])
          .concat(
            l && l.cost !== null && se
              ? [
                  [
                    hm(se.at) + " UTC",
                    (se.id ? "Cost settled, " + se.id + ": " : "Cost in: ") + l.perAttempt.map(U).join(" + ") + " = " + U(l.cost),
                  ],
                ]
              : [],
          ),
      );
    };
    const l76 = run("RUN-2276"),
      l61 = run("RUN-2361"),
      xs = (k, o) => ({ ...ex(k, s.xo, k + "1576"), tog: () => set({ xo: s.xo === k ? "" : k }), ...o });
    const got = w.events.filter((e) => e.run === "RUN-2276").map((e) => e.seq),
      seen = new Set(),
      ord = got.map((n) => {
        const d = seen.has(n);
        seen.add(n);
        return n + (d ? " again" : "");
      });
    const x1 = xs("x1", {
      t: "A retry, charged once: RUN-2276",
      s: !l76
        ? ""
        : l76.cost === null
          ? "Not complete: two messages are late"
          : U(l76.perAttempt[0]) + " for the failed attempt and " + U(l76.perAttempt[1]) + " for the second",
      st: l76 ? U(l76.charged) + " charged" : "",
      col: GRY,
      d: l76 && s.xo === "x1" ? trail("RUN-2276") : [],
      p: s.late
        ? "Two of its messages are not in yet, so nothing is charged."
        : "One run is one charge, however many attempts it took. " +
          nw(got.length) +
          " messages arrived for " +
          seen.size +
          " events, in the order " +
          LST(ord) +
          ". They were put in order by number, and the " +
          (got.length - seen.size) +
          " identical repeats were dropped.",
    });
    const x2 = xs("x2", {
      t: "A released reservation: RUN-2361",
      s: l61
        ? "Cap " +
          U(l61.cap) +
          ", cost " +
          U(l61.cost) +
          " (" +
          l61.settlement +
          "). The rest went back to PRJ-014 when the cost was settled"
        : "",
      st: l61 ? U(l61.released) + " released" : "",
      col: GRY,
      d: l61 && s.xo === "x2" ? trail("RUN-2361") : [],
    });
    const x2r =
      l61 && s.xo === "x2"
        ? [
            ["08:30", "before it was reserved"],
            ["08:31", "reserved"],
            ["09:00", "finished, costs in, not settled"],
            ["09:05", "cost settled"],
          ].map(([h, x]) => {
            const q = view(w, who, { ...o_, until: R.at(15, h) }).total;
            return { a: h + ", " + x, b: U(q.used), c: U(q.reserved), d: U(q.available) };
          })
        : [];
    const ST_ = { open: "Open, still counted", upheld: "Upheld", rejected: "Rejected, charge stays" },
      d7 = w.disputes[0],
      l78 = run("RUN-2278");
    const x3 =
      all && some
        ? xs("x3", {
            t: w.disputes.length > 1 ? PL(w.disputes.length, "disputed line") : "A disputed line: " + d7.id + " on " + d7.run,
            s:
              w.disputes.length > 1
                ? w.disputes.map((d) => d.id + " " + d.status).join(", ")
                : U(l78.charged) +
                  " charged. " +
                  (opD.length
                    ? "It stays counted until the dispute is decided"
                    : d7.credit
                      ? U(d7.credit) + " credited"
                      : "No credit was given"),
            st: opD.length ? PL(opD.length, "dispute") + " open" : "All decided",
            col: opD.length ? AMB : GRY,
          })
        : {};
    const dRows = (ds, of) =>
        ds.map((d) => ({
          h: d.id + " on " + d.run,
          d: kv([
            ["Raised", when(d.at) + " by " + NM[d.raisedBy]],
            ["Reason", d.reason],
            ["Charge", U(of(d.run).charged)],
            ["State", ST_[d.status] + (d.credit ? ", credit " + U(d.credit) : "")],
            ...(d.decidedAt
              ? [
                  ["Decided", when(d.decidedAt) + " by " + NM[d.decidedBy] + " (simulated)"],
                  ["Why", d.why],
                ]
              : [["Who decides", NM[other(d.raisedBy)] + ". The person who raised it may not"]]),
          ]),
        })),
      dps = all && some && s.xo === "x3" ? dRows(w.disputes, run) : [];
    // ---- statement
    const HW = {
      period_open: "December is not over",
      running: LST(b.lines.filter((l) => l.stage === "running").map((l) => l.run)) + " is still running",
      waiting: LST(b.lines.filter((l) => l.stage === "waiting").map((l) => l.run)) + " is waiting to start",
      person: pl.map((l) => l.run + (l.run === "RUN-2276" ? " waits for late messages" : " needs proof")).join(", "),
      cost_missing: "a cost is not in",
      cap: "a cap is exceeded",
    };
    const mkGo = () => {
      const z = this.state;
      if (z.late) {
        set({
          err: {},
          mg: { at: "S", t: "No statement was made. Two messages are late. Let them arrive first, at the top of this page." },
        });
        foc("ms1576");
        return;
      }
      const d = R.statement(z.w, who),
        o = z.docs[who];
      if (d.refused) return;
      if (!z.bad[who] && o && !R.outdated(o, d)) {
        set({ err: {}, mg: { at: "S", t: "Nothing changed. Your statement is still up to date." } });
        foc("ms1576");
        return;
      }
      rec(
        when(z.w.now || R.NOW) +
          ": " +
          nm +
          " made the interim statement " +
          d.id +
          (only ? " for PRJ-014" : "") +
          ", fingerprint " +
          d.mark +
          ". Not sent.",
        {
          docs: { ...z.docs, [who]: d },
          bad: { ...z.bad, [who]: false },
          ck: "",
          err: {},
          mg: { at: "S", t: "Statement made, not sent" + (o ? ". It replaces the earlier one" : "") + ". It is " + d.kind + "." },
        },
      );
      foc("ms1576");
    };
    const df = doc ? doc.figures : null,
      dr0 = df ? df.total || df.rows[0] : null,
      dq = doc ? doc.inputs.disputes : [];
    // the lines add up to the summary: runs, then the data minimum, then each project and the total
    const slr = () => {
      const tot = (n, s_, ls, r) => ({
          n,
          s: s_,
          a: "Total",
          b: ls.some((l) => l.cost === null) ? "Not known" : U(ls.reduce((q, l) => q + l.cost, 0)),
          c: U(r.used),
          d: U(r.reserved),
          e: U(r.credit),
        }),
        ad = doc.inputs.pkg.addOns || [];
      return [
        ...df.lines.map((l) => ({
          n: l.run,
          s: l.project + ", " + PL(l.attempts, "attempt"),
          a: stW(l),
          b: U(l.cost),
          c: U(l.charged),
          d: U(l.reserved),
          e: doc.only ? "Not itemised" : U(l.credit),
        })),
        ...ad.map((x) => ({
          n: x.id,
          s: "Not assigned to a project",
          a: "Data minimum of the add-on",
          b: "Not a run",
          c: U(x.minimum),
          d: U(0),
          e: U(0),
        })),
        ...df.rows
          .filter((r) => r.id !== "reserve")
          .map((r) => {
            const ls = df.lines.filter((l) => l.project === r.id);
            return tot(r.id, PL(ls.length, "run"), ls, r);
          }),
        ...(doc.only ? [] : [tot("All", "Runs and data minimum", df.lines, df.total)]),
      ];
    };
    const tam = (k) => {
      const x = structuredClone(doc);
      (x.figures.total || x.figures.rows[0]).used += 100;
      if (k === "mark") {
        const { mark, ...body } = x;
        x.mark = R.fp(body);
      }
      return R.verify(x);
    };
    const CK = {
      ok: (x) => (x === "ok" ? "It holds. Its figures follow from the runs and events inside it." : "It does not hold."),
      total: (x) =>
        x === "mark_differs" ? "Noticed. USD 1.00 was added to Used in a copy, and its fingerprint no longer fits." : "Not noticed.",
      mark: (x) =>
        x === "figures_do_not_follow"
          ? "Noticed. The copy got a new fingerprint, but its figures do not follow from its own events."
          : "Not noticed.",
    };
    const ckT =
      !doc || !s.ck ? "Choose a check. Your statement itself is never changed." : CK[s.ck](s.ck === "ok" ? R.verify(doc) : tam(s.ck));
    // ---- package and checks
    const pg = w.pkg,
      ta = R.cents(s.ta),
      tp = only ? P14 : s.tp,
      taE = ta === null || ta === 0 ? "Enter an amount above zero in dollars and cents, such as 80.00." : "",
      sit = only ? "now" : s.sit,
      pView = only ? { ...pg, caps: { [P14]: pg.caps[P14] }, tenantCap: pg.caps[P14] } : pg;
    const tr = b.rows.find((r) => r.id === tp),
      on = sit === "jan" ? "2027-01-01" : "2026-12-15",
      net2 = (r) => (r ? r.used - r.credit + r.reserved : 0),
      fx = {
        on,
        calls: sit === "calls" ? pg.callsPerDay : R.IN_USE.callsToday,
        project: tp,
        amount: ta || 0,
        projectCommitted: net2(tr),
        allCommitted: net2(t),
      };
    const RW = {
      project_cap: "No. " + (tr ? tp + " has " + U(tr.available) + " left." : ""),
      tenant_cap: "No. The organisation has " + U(t.available) + " left.",
      api_limit: "No. Today’s " + pg.callsPerDay.toLocaleString("en-US") + " calls are used.",
      project_not_in_package: "No. " + tp + " is not in this package.",
      outside_package_period: "No. The package covers 1 to 31 Dec 2026.",
      seat_limit: "No seat is left (" + pg.seats + " of " + pg.seats + ").",
      not_reserved: "No. Nothing is reserved",
    };
    const ans = (c, y) => (c === "ok" ? y : RW[c] || "No."),
      al = taE ? null : R.allow(pView, "reservation", fx),
      seats = sit === "full" ? pg.seats : R.IN_USE.seats,
      l62 = run("RUN-2362") || run("RUN-2360") || (s.w.events.some((e) => e.run === "RUN-2362") ? { run: "RUN-2362", reserved: 0 } : null);
    const trT = taE
      ? "No answer yet. Correct the amount."
      : al === "ok"
        ? "Yes. " + U(ta) + " could be reserved in " + tp + ". " + U(tr.available - ta) + " would be left there."
        : RW[al];
    const chk = [
      ...(only
        ? []
        : [
            {
              a: "Adding a person",
              b: "Free seat, date in the period",
              c: ans(R.allow(pg, "enrollment", { on, seats }), "Yes. " + seats + " of " + pg.seats + " seats are used."),
            },
          ]),
      {
        a: "Reserving money",
        b: only ? "Date in the period, project cap" : "Period, calls, project and organisation cap",
        c: taE ? "No answer yet" : al === "ok" ? "Yes, " + U(ta) + " in " + tp : RW[al],
      },
      {
        a: "Starting a run",
        b: "Money reserved, date in the period",
        c: l62
          ? ans(R.allow(pView, "execution", { on, reserved: l62.reserved > 0 }), "Yes, " + l62.run + " has " + U(l62.reserved)) +
            (l62.reserved > 0 || sit === "jan" ? "" : " for " + l62.run + ".")
          : "No run is waiting",
      },
      {
        a: "Opening a record",
        b: "Access under the package",
        c: R.allow(pView, "download", { revision: pg.revision }) === "ok" ? "Yes, records of revision " + pg.revision : "No",
      },
    ];
    const DR = R.DRAFT,
      dA = { ...DR, approvedBy: "x", approvedOn: "x", afterDowngrade: s.kp },
      kpOk = R.allow(dA, "download", { revision: pg.revision }) === "ok",
      n0 = (n) => n.toLocaleString("en-US");

    // ---- test of five runs, always on its own fresh copy
    const ts = R.test(W0, s.ts),
      TW = {
        "RUN-2272": "Finished",
        "RUN-2275": "Failed, not retried",
        "RUN-2276": "Failed, approved retry, finished",
        "RUN-2277": "Cancelled before it started",
        "RUN-2278": "Finished, disputed later",
      },
      TN = {
        asDelivered: "As they arrived",
        reversed: "Last one first",
        twice: "Everything twice",
        altered: "A repeat with other content",
        missing: "One message lost",
      };
    const tsT = ts.refused
      ? "Refused. One message came twice with different content."
      : ts.ok
        ? "No. " + U(ts.charged) + " charged, as expected, and nothing twice."
        : "No, but one run waits for a person.";
    const tsP = ts.refused
      ? "The second copy of the last message of RUN-2276 says failed, the first said finished. The whole test stops, and no total is shown."
      : ts.ok
        ? ts.events + " messages, " + ts.repeats + " identical repeats dropped. The expected amounts were written down before the test."
        : "The fifth message of RUN-2276 is missing. Nothing is charged for that run until a person has settled it: " +
          U(ts.charged) +
          " instead of " +
          U(ts.expected) +
          ".";
    // ---- cost per reviewed workflow
    const wcY = some && !s.late,
      cs = all && wcY ? R.cases(w) : null,
      CC = cs
        ? ["observed", "lowUse", "highSupport"].map((k) => {
            const c = s.wc === "nosup" ? cs[k].costs.filter((x) => x.kind !== "support") : cs[k].costs,
              r = s.wc === "none" ? 0 : cs[k].reviewed;
            return { c, r, q: R.perWorkflow(c, r) };
          })
        : [],
      KN = {
        attempts: "All attempts",
        data_minimum: "Data minimum",
        support: "Support",
        validation: "Validation",
        onboarding: "Onboarding",
      };
    const wrow = (a, f) => {
        const x = CC.map(f);
        return { a, b: x[0], c: x[1], d: x[2] };
      },
      wfR = cs
        ? [
            ...R.KINDS.map((k) =>
              wrow(KN[k], (z) => {
                const c = z.c.find((x) => x.kind === k);
                return c ? U(c.amount) + ", " + (c.basis === "estimate" ? "estimate" : "observed") : "Not recorded";
              }),
            ),
            wrow("Total", (z) => (z.q.missing.length ? "Not known" : U(z.q.total))),
            wrow("of which estimated", (z) => (z.q.missing.length ? "Not known" : U(z.q.estimated))),
            wrow("Reviewed workflows", (z) => String(z.r)),
            wrow("Cost of each", (z) => (z.q.each === null ? "Not available" : U(z.q.each))),
          ]
        : [];
    // owner decision: the cost of every run, failed and cancelled ones too, divided by the results that finished successfully
    const fin_ = b.refused ? 0 : b.lines.filter((l) => l.stage === "charged").length,
      perRes = fin_
        ? "The cost per result is another figure. It takes the cost of every ended run, failed and cancelled ones too: " +
          U(b.allCosts) +
          " for " +
          PL(fin_, "result") +
          " that finished successfully, " +
          U(Math.round(b.allCosts / fin_)) +
          " each" +
          (b.allCosts % fin_ ? ", rounded." : ".")
        : "";
    const wfT = !wcY
      ? "Not shown yet. " + (s.late ? "Two messages are late, so one cost is not complete." : "No run has been reviewed.")
      : CC[0]
        ? CC[0].q.each === null
          ? "Not available. " + (s.wc === "nosup" ? "Support cost is missing, and missing is not zero." : "No workflow has been reviewed.")
          : U(CC[0].q.each) +
            " for each of " +
            CC[0].r +
            " so far, partly estimated. With low use " +
            U(CC[1].q.each) +
            ", with high support " +
            U(CC[2].q.each) +
            "."
        : "";
    if (den && s.tab !== "primary")
      Object.keys(base.is).forEach((q) => {
        base.is[q] = q === "denied";
      });
    const noT = nop
        ? {
            h: "No approved package",
            p:
              "No amount is shown until a package is approved. Go back to the approved demo package first." +
              (s.tab === "loading" ? "" : " Nothing is loaded or cleared by the button."),
            b: "Go to the page",
            on: () => {
              set({ tab: "primary" });
              foc("no1576");
            },
          }
        : null,
      tb = (h, p_, b_) => noT || { h, p: p_, b: b_ };
    const neu = den || s.tab === "denied",
      keep = (o) => this.back({ who, ...o[0] }, o[1]),
      v0 = ok ? view(W0, who, { missing: LATE }) : null,
      ve = ok ? view({ ...W0, events: [], settled: [], disputes: [] }, who) : null,
      XA = " This is an example. The button loads it and clears what you did here.";
    const go_ = () => {
      set({ tab: "primary" });
      foc(NXT[3] + "1576");
    };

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
        den,
        nden: !den,
        nop,
        full: ok && all,
        only: ok && only,
        some: ok && some,
        big: ok && all && some,
        late: ok && s.late,
        bad: ok && bad,
        nbad: !bad,
        crH: only ? "Adjustments" : "Credit",
        crumb: "Administration / Budget (proposed page)",
        h1T: neu || nop ? "Budget" : only ? "Budget of PRJ-014, December 2026" : "Budget, December 2026",
        h1P: neu
          ? "Northwind Analytics (demo). All data is fictional."
          : "Northwind Analytics (demo). " +
            (nop ? "" : "The demo clock is 15 Dec 2026, 11:00 UTC. ") +
            "All amounts are invented. Nothing on this page buys, pays or sends anything.",
        kaL: only ? "Can be reserved in PRJ-014" : "Can be reserved now",
        ka: U(t && forRuns),
        kaS: t
          ? only
            ? "of " + U(t.cap) + ", the project cap"
            : U(t.available) + " is available, " + U(una.available) + " of it not assigned to a project"
          : "",
        ku: U(t && t.used),
        kuS: t
          ? (only ? "By runs of PRJ-014" : "Runs " + U(t.usage) + ", data minimum " + U(t.minimum)) +
            (t.credit ? ". Less " + U(t.credit) + " " + adj : "")
          : "",
        kr: U(t && t.reserved),
        krS: opn.length ? "For " + PL(opn.length, "open run") : "No open run",
        kn: need.length ? String(need.length) : "Nothing",
        knS: need.length
          ? need.map((x) => x[0] + ": " + x[2]).join(". ")
          : only
            ? "No run of PRJ-014 needs proof"
            : "No proof or decision is missing",
        hT,
        hP,
        ltT,
        mL: say_("L"),
        ltGo: () => {
          if (!this.state.late) return;
          const y = view(w, who),
            x = y.total;
          set({
            late: false,
            err: {},
            mg: {
              at: "L",
              t:
                "Both messages arrived (simulated). RUN-2276 is charged " +
                U(y.lines.find((l) => l.run === "RUN-2276").charged) +
                " once. Now " +
                U(x.used) +
                " used, " +
                U(x.reserved) +
                " reserved, " +
                U(x.available) +
                " available" +
                nr(y) +
                ".",
            },
          });
          foc("ml1576");
        },
        bA: "Bar. " + bE,
        bz: { u: pc(net, t.cap), v: pc(t.reserved, t.cap) },
        buL: t.credit ? "Used, after " + adj : "Used",
        bu: U(net),
        buS: t.credit
          ? U(t.used) + " less " + U(t.credit) + " " + adj
          : only
            ? "By runs"
            : "Runs " + U(t.usage) + " and data minimum " + U(t.minimum),
        br: U(t.reserved),
        brS: opn.length ? "Highest cost of " + PL(opn.length, "open run") : "No open run",
        ba: U(t.available),
        baS: only
          ? pc(t.available, t.cap).replace(/\.?0+%$/, "%") + " of the cap"
          : U(forRuns) + " for runs, " + U(una.available) + " not assigned",
        bE,
        nxL: NXT[1],
        pfH: "Proof for RUN-2294",
        pfT: !l94
          ? "No run is waiting for proof."
          : proof
            ? "It started " +
              when(evOf("RUN-2294").find((e) => e.kind === "started").at) +
              " and stopped answering at " +
              hm(l94.last) +
              ". Nobody knows yet whether it finished. Nothing is charged, and " +
              U(l94.reserved) +
              " stays reserved."
            : "Settled. It had " +
              (l94.stage === "charged" ? "finished" : "stopped") +
              ": cost " +
              U(l94.cost) +
              ", charged " +
              U(l94.charged) +
              ", released " +
              U(l94.released) +
              ".",
        pfO: !!proof,
        aP: who2("haddad", "M. Haddad, the reviewer, records what the proof shows. You cannot do it.", "pr", nx === "proof"),
        pfs:
          pA && pB
            ? [
                ch(s.pf === "stopped", "It had stopped, cost " + U(pA.l.cost), pck("pf", "stopped")),
                ch(s.pf === "finished", "It had finished, cost " + U(pB.l.cost), pck("pf", "finished")),
              ]
            : [],
        pfW: pSel
          ? "If recorded: " + U(pSel.l.charged) + " charged, " + U(pSel.l.released) + " released. Then " + res(pSel.b) + "."
          : "The proof decides, not the person. A stopped run counts with what it used up to the stop, a finished one with its full cost. The rest is released.",
        pfGo,
        mP: say_("P"),
        dpH: cd ? "Dispute " + cd.id + " on " + cd.run : "Disputes",
        dpT:
          cd && cl
            ? NM[cd.raisedBy] +
              " disputes the charge of " +
              U(cl.charged) +
              ": “" +
              cd.reason +
              "” It still counts until it is decided." +
              (odo.length ? " Also open: " + LST(odo.map((d) => d.id + ", for " + NM[other(d.raisedBy)] + " to decide")) + "." : "")
            : lastD
              ? lastD.id +
                " was " +
                lastD.status +
                " by " +
                NM[lastD.decidedBy] +
                (lastD.credit ? ", credit " + U(lastD.credit) : ", no credit") +
                ". No dispute is open."
              : "No line is disputed.",
        dpO: !!cd && !!cl,
        aD: who2(
          cd ? other(cd.raisedBy) : "haddad",
          cd && who === cd.raisedBy ? "You raised this dispute, so you may not decide it. " + ddr + " can." : ddr + " decides.",
          "dp",
          nx === "dispute",
        ),
        dvs: [
          ch(s.dv === "upheld", "Uphold, give a credit", pck("dv", "upheld")),
          ch(s.dv === "rejected", "Reject, the charge stays", pck("dv", "rejected")),
        ],
        dvU: s.dv === "upheld",
        dc: s.dc,
        setDc: edf("dc"),
        dr: s.dr,
        setDr: edf("dr"),
        dvW: dSel
          ? "If recorded: " +
            (dSel.l.credit ? "credit " + U(dSel.l.credit) : "no credit") +
            ". Then " +
            av(dSel.b) +
            nr(dSel.b) +
            ". Used stays " +
            U(dSel.b.total.used) +
            "."
          : "A credit is at most " + U(most) + ". It raises what is available. No money is paid out.",
        dvGo,
        mD: say_("D"),
        rzO: s.rzo && some,
        rzP: s.rzo ? "true" : "false",
        rzT: s.rzo ? "Close the new dispute" : "Dispute a charge",
        rzF: () => set({ rzo: !s.rzo, rz: "", rr: "", err: {}, mg: {} }),
        rzN: !rzl.length,
        rzY: rzl.length > 0,
        rzs: rzl.map((l) => ch(s.rz === l.run, l.run + ", " + U(l.charged - l.credit), pck("rz", l.run))),
        rr: s.rr,
        setRr: edf("rr"),
        rzGo,
        err: { pf: "", dv: "", dc: "", dr: "", rz: "", rr: "", ...err },
        pjT: fits.map((r) => r.id + " has " + U(r.available) + " left").join(", ") + ".",
        ptC: "December 2026, simulated USD. Available = cap less used" + ", plus " + adj + ", less reserved",
        rows,
        hid: "Other amounts are hidden: in this package you can see PRJ-014 only. Adjustments count in what is available, but the entries behind them are not shown to you.",
        rvH: opn.length ? U(t.reserved) + " is reserved. What it waits for" : "Nothing is reserved",
        rv,
        mC: say_("C"),
        ruO: s.ru && some,
        ruP: s.ru ? "true" : "false",
        ruT: (s.ru ? "Hide" : "Show") + " " + (b.lines.length === 1 ? "the run" : "all " + b.lines.length + " runs"),
        ruF: () => set({ ru: !s.ru }),
        ruC: "Every run " + (only ? "of PRJ-014 " : "") + "in December so far, simulated USD",
        runs,
        exH: all ? "Three lines explained: a retry, a release and a dispute" : "Two lines explained: a retry and a release",
        x1,
        x2,
        x3,
        x2r,
        x2C: only ? "What this did to PRJ-014, simulated USD" : "What this did to the budget, simulated USD",
        dps,
        sqT:
          "Not yet. " +
          (b.holds.length === 1 && b.holds[0] === "period_open" ? "December is not over." : "It can only be an interim statement today."),
        sqP:
          "It stays interim because " +
          LST(b.holds.map((h) => HW[h].replace(/^December/, "December"))) +
          ". No button here closes it: it stays interim until 31 Dec 2026 has passed." +
          (only ? "" : opD.length ? " The open dispute is listed in it but does not hold it." : ""),
        mk: { m: nx === "make", l: nx !== "make" },
        mkB: doc ? "Make the statement again" : "Make the interim statement (simulated)",
        mkGo,
        mS: say_("S"),
        doc: ok && !!doc,
        dcH: doc ? doc.id + ", " + doc.kind + " usage statement" : "",
        dcS: old ? "Out of date. " + cap1(chg) + " since it was made. Make it again." : "Up to date. It was made, not sent.",
        dcD: doc
          ? kv([
              ["Made for", doc.madeFor + (doc.only ? ", " + doc.only + " only" : "")],
              ["Covers", "1 Dec to " + when(doc.inputs.until)],
              ["Package", doc.inputs.pkg.id + " revision " + doc.inputs.pkg.revision],
              ["Runs", String(df.lines.length)],
              [doc.only ? "Cap of PRJ-014" : "Allowance", U(dr0.cap)],
              ["Used", U(dr0.used) + (doc.only ? ", by runs" : " = runs " + U(dr0.usage) + " + data minimum " + U(dr0.minimum))],
              [doc.only ? "Adjustments" : "Credit", U(dr0.credit) + (doc.only ? ". The entries behind them are not shown to you" : "")],
              ["Reserved", U(dr0.reserved)],
              [
                "Available",
                U(dr0.available) +
                  " = " +
                  (doc.only ? "cap" : "allowance") +
                  " less used, plus " +
                  (doc.only ? "adjustments" : "credit") +
                  ", less reserved",
              ],
              ...(doc.only
                ? []
                : [["Disputes", dq.length ? LST(dq.map((d) => d.id + " " + d.status)) + ". Listed below the lines" : "None"]]),
              ["Fingerprint", doc.mark],
            ])
          : [],
        cks: [
          ["ok", "Check my statement"],
          ["total", "Change a total in a copy"],
          ["mark", "Change it and renew the fingerprint"],
        ].map(([a, z]) => ch(s.ck === a, z, () => set({ ck: a }))),
        ckT,
        slO: s.sl,
        slP: s.sl ? "true" : "false",
        slT: (s.sl ? "Hide" : "Show") + " the lines of the statement",
        slF: () => set({ sl: !s.sl }),
        slC: "Lines in UST-2026-12, simulated USD",
        slr: df && s.sl ? slr() : [],
        slD: dq.length > 0,
        sld: df && s.sl ? dRows(dq, (r) => df.lines.find((l) => l.run === r)) : [],
        stD: all ? ", and the disputes with their reasons and names" : "",
        pkT: "The limits are written down. The product checks none of them today.",
        pkH: pg.id + " revision " + pg.revision,
        pkD: kv([
          ["Approved", "30 Nov 2026 by A. Okafor, in this demo"],
          ["Period, currency", "1 to 31 Dec 2026, USD"],
          ...(only
            ? [["PRJ-014 cap", U(pg.caps[P14])]]
            : [
                ["Allowance", U(pg.allowance) + ". The organisation cap is the same"],
                ["Project caps", "PRJ-014 " + U(pg.caps[P14]) + ", PRJ-019 " + U(pg.caps["PRJ-019"])],
                ["Seats", R.IN_USE.seats + " of " + pg.seats + " used"],
                ["Calls a day", R.IN_USE.callsToday + " of " + n0(pg.callsPerDay) + " used today"],
                [
                  "Data add-on",
                  pg.addOns[0].id + " " + pg.addOns[0].name + ", at least " + U(pg.addOns[0].minimum) + " a month. " + pg.addOns[0].licence,
                ],
              ]),
          [
            "Charging",
            "A finished run at its settled cost. A failed or cancelled run at the measured compute used up to the stop. The rest of its reservation is released",
          ],
          ["To change it", "A new approved revision, not here"],
        ]),
        tp: s.tp,
        setTp: (e) => set({ tp: e.target.value }),
        ta: s.ta,
        setTa: (e) => set({ ta: e.target.value }),
        taE,
        sit: s.sit,
        setSit: (e) => set({ sit: e.target.value }),
        trT,
        trN:
          "Tried here, nothing is reserved. Amounts already reserved count as spent." +
          (only
            ? ""
            : " The project caps and the unassigned part add up to the allowance, so the organisation cap never stops a run first."),
        ckC: (only ? "Three" : "Four") + " checks the server should make",
        ckH: sit === "now" ? "Answer for this demo" : "Answer in this what-if",
        chk,
        smO: s.sm,
        smP: s.sm ? "true" : "false",
        smT: (s.sm ? "Hide" : "Show") + " a smaller package",
        smF: () => set({ sm: !s.sm }),
        smH: "What if a smaller package followed in January?",
        smC: "Revision " + DR.revision + " is a draft that nobody approved",
        smR: [
          ...(only ? [] : [["Allowance", U(pg.allowance), U(DR.allowance)]]),
          ["Cap of PRJ-014", U(pg.caps[P14]), U(DR.caps[P14])],
          ...(only
            ? []
            : [
                ["Cap of PRJ-019", U(pg.caps["PRJ-019"]), U(DR.caps["PRJ-019"])],
                ["Seats", String(pg.seats), String(DR.seats)],
                ["Calls a day", n0(pg.callsPerDay), n0(DR.callsPerDay)],
              ]),
        ].map(([a, x, y]) => ({ a, b: x, c: y })),
        kps: [
          ch(s.kp === "keep", "Keep December records readable", () => set({ kp: "keep" })),
          ch(s.kp === "refuse", "Refuse access to them", () => set({ kp: "refuse" })),
        ],
        kpT:
          (kpOk ? "December records stay readable." : "Under this other choice nobody could open the December records.") +
          " The December figures do not change." +
          (only
            ? ""
            : " " +
              R.IN_USE.seats +
              " people on " +
              DR.seats +
              " seats: " +
              (R.allow(dA, "enrollment", { on: "2027-01-04", seats: R.IN_USE.seats }) === "ok"
                ? "one more could join."
                : "nobody could be added. What happens to the ninth person is not decided.")),

        tsT,
        tsP,
        tsY: !ts.refused,
        tsO: !ts.refused && s.tq,
        tqP: s.tq ? "true" : "false",
        tqT: (s.tq ? "Hide" : "Show") + " the five runs",
        tqF: () => set({ tq: !s.tq }),
        tsC: ts.refused ? "" : "Five runs, simulated USD. Expected " + U(ts.expected) + ", charged " + U(ts.charged),
        tsR: ts.refused
          ? []
          : ts.lines.map((l) => ({
              a: l.run,
              b: TW[l.run] + (l.stage === "person" ? ". One message missing" : ""),
              c: U(l.expected),
              d: U(l.charged),
              e: l.ok ? "Yes" : "No, needs a person",
            })),
        tss: Object.keys(TN).map((k) => ch(s.ts === k, TN[k], () => set({ ts: k }))),
        wfT,
        wfR,
        wcY,
        wfO2: wcY && s.wq,
        wqP: s.wq ? "true" : "false",
        wqT: (s.wq ? "Hide" : "Show") + " the costs",
        wqF: () => set({ wq: !s.wq }),
        wfs: [
          ["all", "As recorded"],
          ["nosup", "Without a support cost"],
          ["none", "Nothing reviewed yet"],
        ].map(([a, z]) => ch(s.wc === a, z, () => set({ wc: a }))),
        wfP: wcY
          ? "Internal effort, not a price or a bill. " +
            (s.wc === "none"
              ? "What-if: nothing is reviewed."
              : (s.wc === "nosup" ? "What-if: no support cost is recorded. " : "") + "Reviewed so far: " + LST(R.REVIEWED) + ".") +
            " “Observed” means recorded in this demo. The costs of open runs are not in yet. " +
            perRes
          : "It appears when every cost is in.",
        noOn: () => {
          set({ nop: true, err: {}, mg: {} });
          foc("no1576");
        },
        noGo: () => {
          set({ nop: false });
          foc("hd1576");
        },
        who,
        setWho: (e) => {
          if (e.target.value !== s.who) set(Object.assign(F0(), { who: e.target.value }));
        },
        prj: "Administration",
        hdP: true,
        log: nop ? [] : lg_,
        logNone: nop || !lg_.length,
        lgN: nop
          ? "What you did is kept but not listed now, because entries can hold amounts. It is listed again once you go back to the approved demo package."
          : "Nothing yet. Proof, decisions, disputes, cancellations and statements are listed here. Looking and trying are not.",
        nxt: tb(NXT[0], NXT[1] + " Nothing is loaded or cleared by the button.", NXT[2]),
        recT: tb(
          "The statement could not be made",
          "No part of it was kept. The figures did not change." + XA + " You can then make the statement again.",
          "Go to the failed statement",
        ),
        ldT: noT || {
          h: "Putting the messages in order",
          p: "This is an example of the short wait. Messages about runs can come late, twice or in another order. They are sorted by number and repeats are dropped. No amount is shown until that is done.",
        },
        empT: tb(
          "No runs yet in December",
          ve
            ? U(free(ve)) +
                " can be reserved " +
                (only
                  ? "in PRJ-014. No run of PRJ-014 has started."
                  : "for runs, of " +
                    U(ve.total.cap) +
                    ". The data minimum of " +
                    U(ve.total.minimum) +
                    " counts from 1 Dec, also without runs. " +
                    U(ve.total.available - free(ve)) +
                    " is not assigned to a project.") +
                XA
            : "",
          "See the page without runs",
        ),
        staT: tb(
          "Two messages are not in yet",
          v0
            ? "The start of the second attempt of RUN-2276 and its end are not in yet. " +
                U(v0.total.used) +
                " used, " +
                U(v0.total.reserved) +
                " reserved, " +
                av(v0) +
                nr(v0) +
                ". RUN-2276 can add at most " +
                U(W0.caps["RUN-2276"]) +
                " to Used." +
                XA
            : "",
          "See the page with two late messages",
        ),
        dnX: den ? "" : " This is what J. Park sees. The button switches to J. Park and keeps what you did.",
        dnB: den ? "Go to the page" : "See the page as J. Park",
        back: {
          next: nop ? noT.on : go_,
          empty: nop ? noT.on : keep([{ w: { ...R.start(), events: [], settled: [], disputes: [] } }, "hd1576"]),
          denied: () => {
            set(den ? { tab: "primary" } : Object.assign(F0(), { tab: "primary", who: "park" }));
            foc("dn1576");
          },
          stale: nop ? noT.on : keep([{ late: true }, "lt1576"]),
          rec: nop ? noT.on : keep([{ bad: { [who]: true } }, "bd1576"]),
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
