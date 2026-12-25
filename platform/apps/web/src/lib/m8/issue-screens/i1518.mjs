// #1518 Tenant exit and model retirement checklist: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const ms = (t) => Date.parse(t),
    cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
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
  const fpText = (s) => {
    let a = 0x811c9dc5,
      b = 0x1b873593;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ (c + i), 2246822519) >>> 0;
    }
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  };
  const fp = (v) => fpText(canon(v));
  const NOW = "2026-12-15T11:00:00Z",
    CUTOFF = "2026-12-15T09:30:00Z",
    READ_AT = "2026-12-15T09:45:00Z",
    DEADLINE = "2027-01-14",
    ORG = "Northwind Exit Rehearsal (demo)",
    PROJECT = "PRJ-036";
  const PHRASE = "PKX-0003",
    BLOCK = 256,
    STOP_BLOCKS = 10;
  const DATASETS = [
    // rows = may the original rows leave; results = may results made from it leave
    {
      id: "DS-091",
      name: "Cash plan extract (demo)",
      version: 1,
      stored: "2026-12-01T09:00:00Z",
      fields: [
        ["item", "text"],
        ["amount", "US cents"],
      ],
      terms: { from: "2026-12-01T00:00:00Z", end: "2027-04-01T00:00:00Z", rows: true, results: true },
    },
    {
      id: "DS-092",
      name: "Supplier rate card (demo)",
      version: 1,
      stored: "2026-12-01T09:10:00Z",
      fields: [
        ["service", "text"],
        ["monthly rate", "US cents"],
      ],
      terms: { from: "2026-12-01T00:00:00Z", end: "2027-04-01T00:00:00Z", rows: false, results: true },
    },
    {
      id: "DS-093",
      name: "Older bank extract (demo)",
      version: 1,
      stored: "2026-11-17T10:00:00Z",
      fields: [
        ["item", "text"],
        ["amount", "US cents"],
      ],
      terms: { from: "2026-11-17T00:00:00Z", end: "2026-12-01T00:00:00Z", rows: true, results: true },
    },
  ];
  const LEDGER = [
    ["Opening cash, 1 Jan 2027", 4000000],
    ["Customer receipts a month", 1200000],
  ];
  const MK = { "DS-092": "627e5d2a7f8288b6", "DS-093": "1d4816e06b81a21a" };
  const T = (opening, receipts, payments, growthPpm, delayDays) => ({
    start: "2027-01-01",
    months: 3,
    opening,
    receipts,
    payments,
    growthPpm,
    delayDays,
  });
  const PAY = 1500000;
  const RUNS = [
    {
      id: "RUN-2381",
      version: 1,
      from: ["DS-091", "DS-092"],
      by: "R. Lindqvist",
      at: "2026-12-02T10:00:00Z",
      terms: T(4000000, 1200000, PAY, 25000, 0),
    },
    {
      id: "RUN-2382",
      version: 1,
      from: ["DS-093"],
      by: "R. Lindqvist",
      at: "2026-11-20T10:00:00Z",
      terms: null,
      im: "7dcd9fff79c2e8ff",
      rm: "3aa0885992a21b4f",
    },
    {
      id: "RUN-2383",
      version: 1,
      from: ["DS-091", "DS-092"],
      by: "R. Lindqvist",
      at: "2026-12-15T09:36:00Z",
      job: "JOB-0301",
      terms: T(4000000, 1200000, PAY, 0, 0),
    },
  ];
  const VERSIONS = [
    { id: "MDL-0061 version 1", n: 1, at: "2026-11-18T10:00:00Z", delayDays: 0, lastDay: "2027-03-31" },
    { id: "MDL-0061 version 2", n: 2, at: "2026-12-04T10:00:00Z", delayDays: 15, lastDay: null },
  ];
  const REVIEWS = [
    { id: "REV-0152", run: "RUN-2382", by: "T. Weber", at: "2026-11-20T15:00:00Z", decision: "approved" },
    { id: "REV-0151", run: "RUN-2381", by: "T. Weber", at: "2026-12-03T11:00:00Z", decision: "approved" },
  ];
  const HOLDS = [
    {
      id: "HLD-02",
      record: "REV-0152",
      by: "A. Okafor",
      confirmedBy: "M. Haddad",
      reason: "Demo dispute about the older bank extract",
      placed: "2026-12-01T14:00:00Z",
      reviewBy: "2027-06-30",
      released: null,
    },
  ];
  const BACKUP = { id: "BKP-0014", at: "2026-12-14T02:00:00Z", planned: "2027-01-13", delayed: "2027-02-13" };
  const ACCESS = [
    { id: "R. Lindqvist", kind: "person", what: "Analyst", from: "2026-11-16T09:00:00Z", ends: null },
    { id: "M. Haddad", kind: "person", what: "Reviewer", from: "2026-11-16T09:00:00Z", ends: null },
    { id: "T. Weber", kind: "person", what: "Independent validator", from: "2026-11-16T09:00:00Z", ends: null },
    { id: "A. Okafor", kind: "person", what: "Owner, the only administrator", from: "2026-11-16T09:00:00Z", ends: null, last: true },
    {
      id: "SVC-031",
      kind: "service",
      what: "Read-only reporting connection (demo)",
      from: "2026-12-01T10:00:00Z",
      ends: "2027-04-01T00:00:00Z",
    },
    { id: "LNK-0081", kind: "share", what: "Link to the result of RUN-2381", from: "2026-12-04T12:00:00Z", ends: "2027-01-15T17:00:00Z" },
    {
      id: "LNK-0080",
      kind: "share",
      what: "Earlier link to the result of RUN-2381",
      from: "2026-12-02T12:00:00Z",
      ends: "2026-12-09T17:00:00Z",
    },
  ];
  const CHARGES = [
    { id: "RUN-2381", kind: "used", cents: 40, settled: true },
    { id: "RUN-2382", kind: "used", cents: 40, settled: true },
    { id: "RUN-2383", kind: "used", cents: 40, settled: false },
    { id: "JOB-0302", kind: "released", cents: 40, settled: true },
  ];
  const EXCEPTIONS = () => [
    { key: "hold", item: "HLD-02", what: "Legal hold on REV-0152, RUN-2382 and DS-093", owner: "A. Okafor", date: HOLDS[0].reviewBy },
    {
      key: "backup",
      item: BACKUP.id,
      what: "Backup of 14 Dec 2026, removal delayed from 13 Jan 2027",
      owner: "Service owner",
      date: BACKUP.delayed,
    },
    {
      key: "copy",
      item: "CPY-0041",
      what: "Offline copy of the RUN-2381 result, downloaded by T. Weber on 8 Dec 2026",
      owner: "A. Okafor",
      date: "2027-01-29",
    },
    { key: "logs", item: "Service logs", what: "Technical logs outside the records", owner: "Service owner", date: null },
  ];
  function halfEven(n, d) {
    const w = Math.floor(n / d),
      r = n - w * d;
    return w + (2 * r > d || (2 * r === d && w % 2 === 1) ? 1 : 0);
  }
  function cash(t) {
    const [y, m, d] = t.start.split("-").map(Number);
    if (d !== 1) return { refused: "cash_start_not_first_of_month" };
    const n = t.months,
      into = Array(n).fill(0);
    let later = 0,
      rec = t.receipts;
    for (let i = 0; i < n; i++) {
      const due = new Date(Date.UTC(y, m - 1 + i + 1, 0) + t.delayDays * 864e5),
        k = (due.getUTCFullYear() - y) * 12 + due.getUTCMonth() - (m - 1);
      if (k < n) into[k] += rec;
      else later += rec;
      if (!Number.isSafeInteger(rec * (1e6 + t.growthPpm))) return { refused: "amount_too_large" };
      rec = halfEven(rec * (1e6 + t.growthPpm), 1e6);
    }
    let bal = t.opening;
    const rows = into.map((x, i) => {
      const open = bal;
      bal = open + x - t.payments;
      return { month: new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7), open, into: x, out: t.payments, close: bal };
    });
    return { rows, close: bal, later };
  }
  const mayAsk = (at, cutoff) => (cutoff && ms(at) >= ms(cutoff) ? { refused: "after_cutoff" } : { ok: true });
  const JOBS = [
    { id: "JOB-0301", run: "RUN-2383", asked: "2026-12-15T09:27:00Z", started: "2026-12-15T09:28:00Z" },
    { id: "JOB-0302", run: "RUN-2384", asked: "2026-12-15T09:29:00Z", started: null },
    { id: "JOB-0303", run: null, asked: "2026-12-15T09:41:00Z", started: null },
  ];
  const MESSAGES = [
    { job: "JOB-0302", at: "2026-12-15T09:31:00Z", outcome: "stopped" },
    { job: "JOB-0301", at: "2026-12-15T09:36:00Z", outcome: "finished" },
    { job: "JOB-0301", at: "2026-12-15T09:37:00Z", outcome: "finished" },
  ];
  function settle(jobs, messages, cutoff) {
    // each accepted job gets exactly one outcome: the first message
    const rows = jobs.map((j) => ({
      ...j,
      ...(mayAsk(j.asked, cutoff).refused ? { outcome: "refused", at: j.asked } : { outcome: null, at: null }),
      repeats: 0,
    }));
    const unknown = [];
    for (const m of [...messages].sort((a, b) => ms(a.at) - ms(b.at))) {
      const j = rows.find((x) => x.id === m.job);
      if (!j) unknown.push(m.job);
      else if (j.outcome) j.repeats++;
      else {
        j.outcome = m.outcome;
        j.at = m.at;
      }
    }
    const open = rows.filter((j) => !j.outcome).map((j) => j.id),
      last =
        rows
          .filter((j) => j.outcome && j.outcome !== "refused")
          .map((j) => j.at)
          .sort()
          .pop() || cutoff;
    return { rows, open, unknown, last, done: open.length === 0 };
  }
  const readFresh = (readAt, cutoff, settled) =>
    !cutoff
      ? "no_cutoff"
      : ms(readAt) < ms(cutoff)
        ? "before_cutoff"
        : settled.open.length
          ? "work_open"
          : ms(readAt) < ms(settled.last)
            ? "before_settled"
            : "fresh";
  function mayLeave(ds, kind, at) {
    if (!ds || !ds.terms) return { ok: false, why: "terms_missing" };
    const t = ds.terms;
    if (ms(at) < ms(t.from)) return { ok: false, why: "terms_not_started" };
    if (ms(at) >= ms(t.end)) return { ok: false, why: "terms_ended" };
    return t[kind] ? { ok: true } : { ok: false, why: "terms_forbid" };
  }
  const runMayLeave = (run, sets, at) => {
    for (const id of run.from) {
      const x = mayLeave(
        sets.find((d) => d.id === id),
        "results",
        at,
      );
      if (!x.ok) return { ...x, by: id };
    }
    return { ok: true };
  };
  const EVENTS = [
    ["2026-11-16T09:00:00Z", "A. Okafor", "Rehearsal organisation created", ORG],
    ["2026-11-17T10:00:00Z", "R. Lindqvist", "Data stored", "DS-093"],
    ["2026-11-18T10:00:00Z", "R. Lindqvist", "Model version saved", "MDL-0061 version 1"],
    ["2026-11-20T10:00:00Z", "R. Lindqvist", "Run finished", "RUN-2382"],
    ["2026-11-20T15:00:00Z", "T. Weber", "Run approved", "REV-0152"],
    ["2026-12-01T09:00:00Z", "R. Lindqvist", "Data stored", "DS-091"],
    ["2026-12-01T09:10:00Z", "R. Lindqvist", "Data stored", "DS-092"],
    ["2026-12-01T14:00:00Z", "A. Okafor", "Legal hold placed, confirmed by M. Haddad", "HLD-02"],
    ["2026-12-02T10:00:00Z", "R. Lindqvist", "Run finished", "RUN-2381"],
    ["2026-12-03T11:00:00Z", "T. Weber", "Run approved", "REV-0151"],
    ["2026-12-04T10:00:00Z", "R. Lindqvist", "Model version saved", "MDL-0061 version 2"],
    ["2026-12-07T10:00:00Z", "A. Okafor", "End of support announced", "MDL-0061 version 1"],
    ["2026-12-08T14:00:00Z", "T. Weber", "Copy downloaded", "CPY-0041"],
    ["2026-12-15T09:30:00Z", "A. Okafor", "Cutoff recorded", "PKX-0003"],
    ["2026-12-15T09:31:00Z", "GeFi", "Waiting job stopped", "JOB-0302"],
    ["2026-12-15T09:36:00Z", "GeFi", "Run finished", "RUN-2383"],
  ];
  const link = (prev, e) => fpText(prev + canon({ at: e.at, by: e.by, no: e.no, subject: e.subject, what: e.what }));
  function history(events) {
    let prev = "0".repeat(16);
    return events.map(([at, by, what, subject], i) => {
      const e = { no: i + 1, at, by, what, subject, previous: prev };
      prev = e.mark = link(e.previous, e);
      return e;
    });
  }
  const lines = (rows) => rows.map((r) => canon(r) + "\n").join("");
  const GUIDE = [
    "How to check this package without GeFi (demo)",
    "1. Compare the fingerprint of the package list with the one you received by another route.",
    "2. Compare every part with the fingerprint in the package list.",
    "3. Follow the activity history from entry 1. Each entry names the one before.",
    "4. Calculate each month again: opening cash + receipts - payments = closing cash.",
    "   Receipts are booked at month end plus the delay in days. Growth is applied each month and rounded to whole cents, half to even.",
    "5. Read what was held back and use any other way to check it.",
    "",
  ].join("\n");
  const NAMES = [
    "Originals and field lists",
    "Runs, inputs and results",
    "Reviews, model versions and history",
    "Instructions",
    "Package list",
  ];
  function heldBack(sets, runs, at) {
    const out = [];
    for (const d of sets) {
      const x = mayLeave(d, "rows", at);
      if (!x.ok)
        out.push({
          item: d.id,
          what: "rows",
          why: x.why,
          other:
            x.why === "terms_forbid"
              ? "Compare the fingerprint with the licensor's own copy." +
                (mayLeave(d, "results", at).ok ? " The monthly total is in the inputs of RUN-2381." : "")
              : "Compare the fingerprint with the data owner's own copy.",
        });
    }
    for (const r of runs) {
      const x = runMayLeave(r, sets, at);
      if (!x.ok)
        out.push({
          item: r.id,
          what: "inputs and result",
          why: x.why,
          by: x.by,
          other: "Compare the fingerprints with a copy the data owner accepts.",
        });
    }
    out.push({ item: "Members", what: "contact and sign-in details", why: "personal", other: "None inside. A. Okafor can confirm." });
    return out;
  }
  function build(version, readAt, opt = {}) {
    const sets = opt.datasets || DATASETS,
      runs = (opt.runs || RUNS).filter((r) => ms(r.at) <= ms(readAt)),
      markOf = (id) => (id === "DS-091" ? fp(LEDGER) : MK[id]);
    const p1 = lines(
      sets.map((d) => {
        const base = { id: d.id, name: d.name, version: d.version, fields: d.fields, rowsMark: markOf(d.id) };
        return mayLeave(d, "rows", readAt).ok ? { ...base, rows: LEDGER } : base;
      }),
    );
    const p2 = lines(
      runs.map((r) => {
        const res = r.terms ? cash(r.terms) : null,
          base = {
            id: r.id,
            model: "MDL-0061 version " + r.version,
            from: r.from,
            at: r.at,
            inputsMark: r.im || fp(r.terms),
            resultMark: r.rm || fp(res),
          };
        return runMayLeave(r, sets, readAt).ok ? { ...base, inputs: r.terms, result: res } : base;
      }),
    );
    const h = history(EVENTS.filter((e) => ms(e[0]) <= ms(readAt))),
      p3rows = [
        ...REVIEWS.map((r) => ({ type: "review", ...r })),
        ...VERSIONS.map((v) => ({ type: "version", id: v.id, saved: v.at, delayDays: v.delayDays, lastDay: v.lastDay })),
        ...h.map((e) => ({ type: "history", ...e })),
      ],
      p3 = lines(p3rows);
    const texts = [p1, p2, p3, GUIDE],
      counts = [sets.length, runs.length, p3rows.length, 1];
    const list = {
      format: "demo exit list 1",
      package: "PKX-0003",
      version,
      organisation: ORG,
      cutoff: CUTOFF,
      readAt,
      parts: texts.map((t, i) => ({ no: i + 1, name: NAMES[i], items: counts[i], bytes: t.length, mark: fpText(t) })),
      historyHead: { no: h.length, mark: h[h.length - 1].mark },
      heldBack: heldBack(sets, runs, readAt),
      notInside: [
        "Backups and restored copies",
        "Files in object storage",
        "Copies already downloaded",
        "Records of payment and sign-in providers",
        "Service logs",
      ],
    };
    texts.push(canon(list) + "\n");
    return { version, readAt, texts, list, mark: fpText(texts[4]) };
  }
  const sizes = (pkg) => pkg.texts.map((t) => t.length);
  const fresh = (pkg) => ({ version: pkg.version, source: pkg.readAt, marks: pkg.texts.map(fpText), done: [0, 0, 0, 0, 0] });
  function atClock(pkg) {
    const x = fresh(pkg),
      s = sizes(pkg);
    x.done = [s[0], s[1], STOP_BLOCKS * BLOCK, 0, 0];
    return x;
  }
  function progress(pkg, x) {
    const s = sizes(pkg),
      parts = s.map((n, i) => ({
        no: i + 1,
        name: NAMES[i],
        bytes: i === 4 && x.done[4] < n ? null : n,
        done: x.done[i],
        percent: Math.floor((x.done[i] / n) * 100),
        state: x.done[i] >= n ? "ready" : x.done[i] > 0 ? "interrupted" : "waiting",
      }));
    const ready = parts.filter((p) => p.state === "ready");
    return {
      parts,
      ready: ready.length,
      complete: ready.length === 5,
      bytesDone: x.done.reduce((a, b) => a + b, 0),
      total: ready.length === 5 ? s.reduce((a, b) => a + b, 0) : null,
      knownFour: s.slice(0, 4).reduce((a, b) => a + b, 0),
      next: parts.find((p) => p.state !== "ready") || null,
    };
  }
  function resume(pkg, x) {
    // continues only if nothing written so far, and nothing it was made from, has changed
    if (progress(pkg, x).complete) return { refused: "already_complete" };
    if (x.version !== pkg.version || x.source !== pkg.readAt || x.marks.some((m, i) => m !== fpText(pkg.texts[i])))
      return { refused: "records_changed" };
    const s = sizes(pkg),
      from = x.done.findIndex((d, i) => d < s[i]);
    return {
      ok: true,
      from: from + 1,
      skipped: x.done.reduce((a, b) => a + b, 0),
      written: s.reduce((a, b) => a + b, 0) - x.done.reduce((a, b) => a + b, 0),
      export: { ...x, done: s },
    };
  }
  function reader(texts, separate) {
    const stop = (error) => ({ ok: false, error });
    const mark = fpText;
    if (texts.length !== 5 || texts.some((t) => typeof t !== "string")) return stop("part_missing");
    if (separate !== undefined && separate !== null && separate !== mark(texts[4])) return stop("list_differs");
    let list, parts;
    try {
      list = JSON.parse(texts[4]);
      if (list.format !== "demo exit list 1") return stop("format_unknown");
    } catch {
      return stop("unreadable");
    }
    for (const p of list.parts) if (mark(texts[p.no - 1]) !== p.mark) return stop("part_changed:" + p.no);
    try {
      parts = texts.slice(0, 3).map((t) =>
        t
          .split("\n")
          .filter(Boolean)
          .map((x) => JSON.parse(x)),
      );
    } catch {
      return stop("unreadable");
    }
    for (let i = 0; i < 3; i++) if (parts[i].length !== list.parts[i].items) return stop("count_differs:" + (i + 1));
    const held = (id, what) => list.heldBack.some((h) => h.item === id && h.what === what);
    for (const d of parts[0]) {
      if (held(d.id, "rows") !== !d.rows) return stop("held_back_differs:" + d.id);
      if (d.rows && fp(d.rows) !== d.rowsMark) return stop("original_changed:" + d.id);
    }
    let prev = "0".repeat(16),
      no = 0;
    for (const e of parts[2].filter((x) => x.type === "history")) {
      no++;
      if (e.no !== no) return stop("history_missing:" + no);
      if (e.previous !== prev || link(prev, e) !== e.mark) return stop("history_changed:" + no);
      prev = e.mark;
    }
    if (list.historyHead.no !== no || list.historyHead.mark !== prev) return stop("history_end_differs");
    const again = [],
      not = [];
    for (const r of parts[1]) {
      const h = held(r.id, "inputs and result");
      if (h !== !r.result || h !== !r.inputs) return stop("held_back_differs:" + r.id);
      if (h) {
        not.push({ run: r.id, why: "held back" });
        continue;
      }
      if (fp(r.inputs) !== r.inputsMark) return stop("inputs_changed:" + r.id);
      if (fp(r.result) !== r.resultMark) return stop("result_changed:" + r.id);
      const t = r.inputs,
        Y = +t.start.slice(0, 4),
        M = +t.start.slice(5, 7);
      let late = 0,
        x = BigInt(t.receipts),
        sum = BigInt(t.opening);
      const got = Array(t.months).fill(0n);
      for (let i = 0; i < t.months; i++) {
        const last = new Date(Date.UTC(Y, M + i, 0));
        last.setUTCDate(last.getUTCDate() + t.delayDays);
        const slot = last.getUTCFullYear() * 12 + last.getUTCMonth() - (Y * 12 + M - 1);
        if (slot < t.months) got[slot] += x;
        else late += Number(x);
        const n = x * BigInt(1000000 + t.growthPpm),
          q = n / 1000000n,
          z = 2n * (n % 1000000n);
        x = q + (z > 1000000n || (z === 1000000n && q % 2n === 1n) ? 1n : 0n);
      }
      for (let i = 0; i < t.months; i++) {
        sum += got[i] - BigInt(t.payments);
        if (Number(sum) !== r.result.rows[i].close || Number(got[i]) !== r.result.rows[i].into) return stop("result_differs:" + r.id);
      }
      if (late !== r.result.later || Number(sum) !== r.result.close) return stop("result_differs:" + r.id);
      again.push({ run: r.id, close: Number(sum) });
    }
    return { ok: true, compared: separate !== undefined && separate !== null, again, not, history: no, heldBack: list.heldBack.length };
  }
  const accessNow = (a, now) => ms(a.from) <= ms(now) && (a.ends === null || ms(now) < ms(a.ends));
  const endPreview = (now) => ACCESS.map((a) => ({ ...a, effect: !accessNow(a, now) ? "already_ended" : a.last ? "last" : "would_end" }));
  function endConfirmed(tries, now) {
    const due = endPreview(now).filter((a) => a.effect === "would_end"),
      refused = due.filter((a) => tries[a.id] === "refused"),
      open = due.filter((a) => tries[a.id] === "worked").map((a) => a.id),
      untried = due.filter((a) => !tries[a.id]).map((a) => a.id);
    return { need: due.length, refused: refused.length, open, untried, confirmed: refused.length === due.length };
  }
  function records(opt = {}) {
    const link2 = opt.sharedSource ? ["DS-093", "DS-091"] : ["DS-093"];
    return [
      ...DATASETS.map((d) => ({ id: d.id, at: d.stored, from: [], mark: d.id === "DS-091" ? fp(LEDGER) : MK[d.id] })),
      ...RUNS.map((r) => ({ id: r.id, at: r.at, from: r.id === "RUN-2382" ? link2 : r.from, mark: r.rm || fp(cash(r.terms)) })),
      ...REVIEWS.map((r) => ({ id: r.id, at: r.at, from: [r.run], mark: fp(r) })),
    ];
  }
  // owner decision: one authorized person places or releases a hold and a second one confirms; neither step counts alone
  const byTwo = (x) => !!x && !!x.by && !!x.confirmedBy && x.by !== x.confirmedBy;
  const holdActive = (h, now) => byTwo(h) && ms(h.placed) <= ms(now) && !(byTwo(h.released) && ms(now) >= ms(h.released.at));
  function group(recs, root) {
    const hit = new Set([root]);
    for (let n = 0; n !== hit.size;) {
      n = hit.size;
      for (const r of recs) if (r.from.some((f) => hit.has(f))) hit.add(r.id);
    }
    return recs.filter((r) => hit.has(r.id)).map((r) => r.id);
  }
  function plan(recs, holds, now) {
    // a request for every original; a hold stops each group it touches and every group sharing a record with it
    const groups = recs.filter((r) => !r.from.length).map((r) => group(recs, r.id)),
      stopped = new Set(recs.filter((r) => holds.some((h) => h.record === r.id && holdActive(h, now))).map((r) => r.id));
    for (let n = -1; n !== stopped.size;) {
      n = stopped.size;
      for (const g of groups) if (g.some((id) => stopped.has(id))) g.forEach((id) => stopped.add(id));
    }
    const steps = recs
        .map((r) => ({ id: r.id, action: stopped.has(r.id) ? "hold" : "delete", mark: r.mark }))
        .sort((a, b) => cmp(a.id, b.id)),
      left = new Set(steps.filter((s) => s.action === "hold").map((s) => s.id));
    const versions = VERSIONS.map((v) => {
      const need = RUNS.filter((r) => r.version === v.n && left.has(r.id)).map((r) => r.id);
      return { id: v.id, action: need.length ? "needed" : "delete", by: need, mark: fp(v) };
    });
    return { now, steps: [...steps, ...versions] };
  }
  const markers = (p) => p.steps.filter((s) => s.action === "delete").map((s) => ({ id: s.id, mark: s.mark, at: p.now, state: "deleted" }));
  const all = (opt) => [...records(opt), ...VERSIONS.map((v) => ({ id: v.id, at: v.at, from: [], mark: fp(v) }))];
  function restore(backupAt, marks, opt) {
    return all(opt).map((r) => {
      const gone = marks.find((m) => m.id === r.id),
        has = ms(r.at) <= ms(backupAt);
      return { id: r.id, inBackup: has, status: gone ? "deleted" : has ? "readable" : "not_found" };
    });
  }
  const restoreAccess = (backupAt, ended) =>
    ACCESS.filter((a) => accessNow(a, backupAt)).map((a) => ({ id: a.id, works: !ended.includes(a.id) }));
  function compare(run = RUNS[0]) {
    const a = cash(run.terms),
      b = cash({ ...run.terms, delayDays: VERSIONS[1].delayDays });
    return { run: run.id, one: a, two: b, change: b.close - a.close, explained: b.later - a.later };
  }
  function mayStart(version, at, s) {
    if (s.frozen) return { refused: "frozen" };
    if (version === 1) return ms(at) >= ms("2027-04-01T00:00:00Z") ? { refused: "support_ended" } : { ok: true };
    return s.consent === "yes" ? { ok: true } : { refused: s.consent === "no" ? "consent_declined" : "consent_missing" };
  }
  const costs = (c) => ({
    used: c.filter((x) => x.kind === "used").reduce((a, x) => a + x.cents, 0),
    settled: c.filter((x) => x.kind === "used" && x.settled).reduce((a, x) => a + x.cents, 0),
    released: c.filter((x) => x.kind === "released").reduce((a, x) => a + x.cents, 0),
    open: c.filter((x) => x.kind === "used" && !x.settled).reduce((a, x) => a + x.cents, 0),
  });
  function inventory(now) {
    const act = endPreview(now).filter((a) => a.effect !== "already_ended"),
      k = (kind, ids, note) => ({ kind, count: ids.length, ids, note });
    return [
      k(
        "Data",
        DATASETS.map((d) => d.id),
        "",
      ),
      k(
        "Model versions",
        VERSIONS.map((v) => v.id),
        "",
      ),
      k(
        "Runs",
        RUNS.map((r) => r.id),
        "",
      ),
      k("Approvals", REVIEWS.map((r) => r.id).sort(), ""),
      k(
        "Access in force",
        act.map((a) => a.id),
        "people, connections and links",
      ),
      k("Scheduled work", ["SCH-031"], "monthly cash plan, first due 31 Dec 2026, will not start while jobs are frozen"),
      k("Backups", [BACKUP.id], ""),
      k(
        "Duties to keep",
        HOLDS.filter((h) => holdActive(h, now)).map((h) => h.id),
        "",
      ),
      k("Subscriptions", ["SBN-01"], "demo plan, USD 0.00, not cancelled"),
      k("Copies held by recipients", ["CPY-0041"], ""),
    ];
  }
  const PEOPLE = ["A. Okafor", "M. Haddad", "R. Lindqvist", "T. Weber", "J. Park"];
  const RIGHTS = {
    "A. Okafor": ["see", "read_again", "resume", "check", "set_date", "record", "consent"],
    "M. Haddad": ["see", "check", "review_exceptions"],
  };
  const may = (who, what) => (RIGHTS[who] || []).includes(what);
  const AFTER = { backup: BACKUP.planned };
  function dateOk(text, now = NOW, key = "") {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(text || "").trim());
    if (!m) return { error: "Enter a full date." };
    if (m[0] <= now.slice(0, 10)) return { error: "Choose a day after today, 15 Dec 2026." };
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.toISOString().slice(0, 10) !== m[0]) return { error: "This date does not exist." };
    if (AFTER[key] && m[0] <= AFTER[key])
      return { error: "Choose a day after 13 Jan 2027. On that day the backup is removed anyway, so an earlier date is no delay." };
    if (m[0] > "2027-12-31") return { error: "Choose a day up to 31 Dec 2027." };
    return { date: m[0] };
  }
  const overdue = (x, now) => !!x.date && now.slice(0, 10) > x.date;
  const excMark = (list) => fp(list.map((x) => [x.key, x.owner, x.date]));
  const missing = (list) => list.filter((x) => !x.owner || !x.date);
  function reviewExceptions(list, who) {
    if (!may(who, "review_exceptions")) return { refused: "not_reviewer" };
    if (missing(list).length) return { refused: "date_missing", items: missing(list).map((x) => x.item) };
    return { ok: true, review: { by: who, mark: excMark(list) } };
  }
  function start() {
    const pkg = build(1, READ_AT);
    return {
      now: NOW,
      cutoff: CUTOFF,
      jobs: JOBS,
      messages: MESSAGES,
      readAt: READ_AT,
      pkg,
      exp: atClock(pkg),
      check: null,
      exceptions: EXCEPTIONS(),
      review: null,
      plan: null,
      consent: null,
      datasets: DATASETS,
    };
  }
  const empty = () => ({
    now: NOW,
    cutoff: null,
    jobs: [],
    messages: [],
    readAt: null,
    pkg: null,
    exp: null,
    check: null,
    exceptions: EXCEPTIONS(),
    review: null,
    plan: null,
    consent: null,
    datasets: DATASETS,
  });
  const stale = (at = "2026-12-15T09:25:00Z") => {
    const pkg = build(1, at);
    return { ...start(), readAt: at, pkg, exp: fresh(pkg) };
  };
  const planMark = (s) =>
    !s.pkg
      ? null
      : fp({
          package: s.pkg.mark,
          exceptions: excMark(s.exceptions),
          steps: plan(records(), HOLDS, s.now).steps.map((x) => [x.id, x.action]),
          access: endPreview(s.now).map((a) => [a.id, a.effect]),
        });
  function gate(s) {
    const st = settle(s.jobs, s.messages, s.cutoff),
      pr = s.pkg ? progress(s.pkg, s.exp) : { complete: false },
      c = s.check;
    return [
      { key: "cutoff", ok: !!s.cutoff },
      { key: "settled", ok: !!s.cutoff && st.done },
      { key: "fresh", ok: readFresh(s.readAt, s.cutoff, st) === "fresh" },
      { key: "package", ok: pr.complete },
      { key: "reader", ok: !!(c && c.ok && c.compared && c.again.length > 0 && c.mark === s.pkg.mark && pr.complete) },
      { key: "dates", ok: missing(s.exceptions).length === 0 && !s.exceptions.some((x) => overdue(x, s.now)) },
      { key: "review", ok: !!(s.review && s.review.mark === excMark(s.exceptions)) },
      { key: "plan", ok: !!(s.plan && s.plan.mark === planMark(s)) },
    ];
  }
  const termsChanged = (s) =>
    build(s.pkg.version, s.readAt, { datasets: s.datasets }).mark !== s.pkg.mark ||
    s.datasets.some((d) => ["rows", "results"].some((k) => mayLeave(d, k, s.now).ok !== mayLeave(d, k, s.readAt).ok));
  function doResume(s, who) {
    if (!may(who, "resume")) return { refused: "not_administrator" };
    if (!s.pkg) return { refused: "no_cutoff" };
    const f = readFresh(s.readAt, s.cutoff, settle(s.jobs, s.messages, s.cutoff));
    if (f !== "fresh") return { refused: f };
    if (progress(s.pkg, s.exp).complete) return { refused: "already_complete" };
    if (termsChanged(s)) return { refused: "records_changed" };
    const x = resume(s.pkg, s.exp);
    return x.refused ? x : { ok: true, from: x.from, skipped: x.skipped, written: x.written, state: { ...s, exp: x.export } };
  }
  function readAgain(s, who, at) {
    if (!may(who, "read_again")) return { refused: "not_administrator" };
    const f = readFresh(at, s.cutoff, settle(s.jobs, s.messages, s.cutoff));
    if (f !== "fresh") return { refused: f };
    const pkg = build(s.pkg.version + 1, at, { datasets: s.datasets });
    return { ok: true, state: { ...s, now: at, readAt: at, pkg, exp: fresh(pkg), check: null, plan: null } };
  }
  function runCheck(s, who, withSeparate) {
    if (!may(who, "check")) return { refused: "not_allowed" };
    if (!s.pkg || !progress(s.pkg, s.exp).complete) return { refused: "package_incomplete" };
    return { ok: true, state: { ...s, check: { ...reader(s.pkg.texts, withSeparate ? s.pkg.mark : null), mark: s.pkg.mark, by: who } } };
  }
  function setDate(s, who, key, text) {
    if (!may(who, "set_date")) return { refused: "not_administrator" };
    const d = dateOk(text, s.now, key);
    if (d.error) return { refused: "date", error: d.error };
    const old = s.exceptions.find((x) => x.key === key);
    if (!old) return { refused: "unknown" };
    if (old.date === d.date) return { same: true, state: s };
    return {
      ok: true,
      state: { ...s, exceptions: s.exceptions.map((x) => (x.key === key ? { ...x, date: d.date } : x)), review: null, plan: null },
    };
  }
  function decide(s, who, yes) {
    if (!may(who, "consent")) return { refused: "not_administrator" };
    const v = yes ? "yes" : "no";
    return s.consent && s.consent.value === v
      ? { same: true, state: s }
      : { ok: true, state: { ...s, consent: { value: v, by: who, mark: fp(compare()) } } };
  }
  const nextStep = (s) => (gate(s).find((g) => !g.ok) || { key: "held" }).key;
  function recordPlan(s, who, typed) {
    if (!may(who, "record")) return { refused: "not_administrator" };
    const open = gate(s)
      .filter((g) => g.key !== "plan" && !g.ok)
      .map((g) => g.key);
    if (open.length) return { refused: "not_ready", open };
    if (String(typed || "").trim() !== PHRASE) return { refused: "phrase_differs" };
    if (s.plan && s.plan.mark === planMark(s)) return { same: true, plan: s.plan };
    return { ok: true, plan: { by: who, mark: planMark(s) } };
  }
  function stages(s) {
    if (!s.pkg) return null;
    const p = progress(s.pkg, s.exp),
      a = endConfirmed({}, s.now),
      d = plan(records(), HOLDS, s.now);
    return {
      download: p.complete ? "ready" : "not_ready",
      ready: p.ready,
      accessWaiting: a.need,
      accessConfirmed: a.refused,
      deletionPending: d.steps.filter((x) => x.action === "delete").length,
      onHold: d.steps.filter((x) => x.action === "hold").length,
      needed: d.steps.filter((x) => x.action === "needed").length,
      confirmed: 0,
      lastDate: s.exceptions
        .map((x) => x.date)
        .filter(Boolean)
        .sort()
        .pop(),
    };
  }
  const usd = (c) => {
    const n = Math.abs(c),
      t =
        Math.floor(n / 100)
          .toString()
          .replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
        "." +
        String(n % 100).padStart(2, "0");
    return (c < 0 ? "USD \u2212" : "USD ") + t;
  };
  const daysTo = (date, now = NOW) => Math.round((ms(date + "T00:00:00Z") - ms(now.slice(0, 10) + "T00:00:00Z")) / 864e5);
  return {
    NOW,
    CUTOFF,
    READ_AT,
    DEADLINE,
    ORG,
    PROJECT,
    PHRASE,
    BLOCK,
    NAMES,
    DATASETS,
    LEDGER,
    RUNS,
    VERSIONS,
    REVIEWS,
    HOLDS,
    BACKUP,
    ACCESS,
    CHARGES,
    EXCEPTIONS,
    JOBS,
    MESSAGES,
    EVENTS,
    PEOPLE,
    GUIDE,
    canon,
    fp,
    fpText,
    halfEven,
    cash,
    mayAsk,
    settle,
    readFresh,
    mayLeave,
    runMayLeave,
    heldBack,
    history,
    build,
    sizes,
    fresh,
    atClock,
    progress,
    resume,
    reader,
    accessNow,
    endPreview,
    endConfirmed,
    records,
    holdActive,
    group,
    plan,
    markers,
    restore,
    restoreAccess,
    compare,
    mayStart,
    costs,
    inventory,
    may,
    dateOk,
    overdue,
    excMark,
    missing,
    reviewExceptions,
    start,
    empty,
    stale,
    termsChanged,
    doResume,
    readAgain,
    runCheck,
    setDate,
    decide,
    planMark,
    gate,
    nextStep,
    recordPlan,
    stages,
    usd,
    daysTo,
  };
})();
const kv = (a) => a.map(([k, v]) => ({ k, v })),
  MS = (t) => Date.parse(t),
  AMB = "var(--wa)",
  BLU = "var(--prit)",
  GRY = "var(--mu)";
const DL = (d) => +d.slice(8, 10) + " " + MO[+d.slice(5, 7) - 1] + " " + d.slice(0, 4),
  HM = (t) => t.slice(11, 16),
  UT = (t) => DL(t) + ", " + HM(t) + " UTC",
  LASTDAY = (t) => DL(new Date(MS(t) - 1).toISOString());
const LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  NN = (n) => n.toLocaleString("en-US"),
  low = (t) => t.charAt(0).toLowerCase() + t.slice(1);
const MEAN = { hold: "Review by ", backup: "Removal on ", copy: "T. Weber to confirm removal by ", logs: "Removal by " },
  USABLE = (r, at) => r.from.every((i) => MS(at) < MS(R.DATASETS.find((d) => d.id === i).terms.end));
// what a typed confirmation is for: exactly this package, these terms, dates, check and review
const PHK = (w) => (w.pkg ? R.fp([R.planMark(w), w.pkg.version, w.datasets.map((d) => d.terms), w.check || null, w.review || null]) : "");
const NM = { O: "A. Okafor", H: "M. Haddad", L: "R. Lindqvist", T: "T. Weber", P: "J. Park" },
  EX = " This is an example. The button resets the demo, continues as A. Okafor and shows ";
const F0 = () => ({ err: {}, mg: {}, dt: "", ph: "", px: "logs" });
const LIC = R.DATASETS.map((d) => (d.id === "DS-092" ? { ...d, terms: { ...d.terms, results: false } } : d));
const SET = (w) => R.settle(w.jobs, w.messages, w.cutoff),
  FRE = (w) => R.readFresh(w.readAt, w.cutoff, SET(w)),
  TCH = (w) => !!w.pkg && R.termsChanged(w),
  PRG = (w) => R.progress(w.pkg, w.exp);
// the one reading of the rehearsal. Headline, key figures, steps, next step and buttons all use it
// the package against the terms as they are now: what is inside and may no longer leave, or is held back without need
const PKS = (w) => {
  const pr = PRG(w),
    v = w.pkg.version,
    V = "Version " + v,
    nw = V.replace(v, v + 1).replace("V", "v"),
    any = pr.bytesDone > 0;
  if (!TCH(w))
    return {
      k: pr.ready + " of 5 parts ready",
      s: V + ", " + (pr.complete ? NN(pr.total) + " bytes" : "total size not known"),
      five: pr.complete ? "5 of 5 parts ready. No download exists" : pr.ready + " of 5 parts, not ready",
      t: pr.complete
        ? V + " is complete: " + NN(pr.total) + " bytes in 5 parts."
        : any
          ? V + " is not complete. " + NN(pr.bytesDone) + " of " + NN(pr.knownFour) + " bytes of parts 1 to 4 are written."
          : V + " has not been written yet.",
      p: pr.complete
        ? "Demo fingerprint of the package list: " + w.pkg.mark + ". It is received by a separate route and compared in the check."
        : "The total size is not known yet, because the package list is written last. An incomplete package cannot be checked or downloaded.",
    };
  const was = w.pkg.list.heldBack,
    now = R.heldBack(
      w.datasets,
      R.RUNS.filter((r) => MS(r.at) <= MS(w.readAt)),
      w.now,
    ),
    less = (a, b) => a.filter((x) => !b.some((y) => y.item === x.item && y.what === x.what)),
    out = less(now, was),
    diff = out.length ? out : less(was, now),
    ds = LST([...new Set(diff.map((x) => x.by || x.item))]),
    ids = LST(diff.map((x) => x.item)),
    bad = !pr.complete ? "cannot be continued" : out.length ? "may not be handed over" : "is out of date";
  return {
    bad,
    k: pr.ready + " of 5 parts written",
    s: V + " " + bad,
    five: (pr.complete ? "Written, but " + bad : pr.ready + " of 5 parts. It " + bad) + ". Make " + nw,
    t: V + (pr.complete ? " is written, but " + bad : " " + bad) + ". The terms of " + ds + " have changed.",
    p:
      (out.length
        ? ids + (out.length === 1 ? " belongs" : " belong") + " to part 2, and the terms no longer allow results to be passed on."
        : "It holds back " + ids + ", which the terms allow again.") +
      " Make " +
      nw +
      ".",
  };
};
const GT = (w) => {
  let all = true;
  const tc = TCH(w);
  return R.gate(w).map((x) => {
    const ok = x.ok && !(["fresh", "package", "reader"].includes(x.key) && tc) && (x.key !== "plan" || all);
    if (!ok) all = false;
    return { key: x.key, ok };
  });
};
const NX = (w) => (GT(w).find((x) => !x.ok) || { key: "held" }).key;
const NORES = (w) => w.pkg.list.heldBack.filter((x) => /^RUN/.test(x.item)).length === w.pkg.list.parts[1].items;
const STEP = {
  cutoff: "New jobs stopped at a recorded time",
  settled: "Open jobs settled once",
  fresh: "Records read after the last job",
  package: "Package complete",
  reader: "Package checked outside GeFi",
  dates: "Every exception has an owner and a date",
  review: "Exceptions reviewed by M. Haddad",
  plan: "Plan recorded by A. Okafor",
};
const LEFT = {
  fresh: "reading the records again",
  package: "the package",
  reader: "the check outside GeFi",
  dates: "a date for ",
  review: "M. Haddad’s review",
  plan: "the recorded plan",
};
const KN = {
  cutoff: "the cutoff",
  settled: "open jobs",
  fresh: "read the records again",
  package: "the package",
  reader: "the outside check",
  dates: "a missing date",
  review: "the review",
  plan: "the plan",
};
const REF = {
  not_administrator: "Only A. Okafor can do this. Nothing changed.",
  not_reviewer: "Only M. Haddad, the reviewer, can review the exceptions. Nothing changed.",
  not_allowed: "Only A. Okafor and M. Haddad can run the check. Nothing changed.",
  already_complete: "The package is already complete. Nothing was written again.",
  records_changed: "The terms of the data have changed since the records were read. Read them again to make a new version.",
  before_cutoff: "The records were read before the last job was settled. Read them again.",
  before_settled: "The records were read before the last job was settled. Read them again.",
  package_incomplete: "The package is not complete, so it cannot be checked. Nothing changed.",
  nothing_written: "Nothing has been written to this version yet, so there is no reason to read again.",
};
const WHYH = (x) =>
  x.why === "personal"
    ? "Personal details stay out until the privacy rules are decided."
    : x.why === "terms_ended"
      ? (x.by ? "The terms of " + x.by : "The terms") +
        " ended on " +
        LASTDAY(R.DATASETS.find((d) => d.id === (x.by || x.item)).terms.end) +
        "."
      : x.by
        ? "The licence of " + x.by + " does not allow results to be passed on."
        : "The licence does not allow the lines to be passed on.";

const TRY = {
  none: {},
  link: { "R. Lindqvist": "refused", "M. Haddad": "refused", "T. Weber": "refused", "SVC-031": "refused", "LNK-0081": "worked" },
  one: { "R. Lindqvist": "refused", "M. Haddad": "refused", "T. Weber": "refused", "LNK-0081": "refused" },
  all: { "R. Lindqvist": "refused", "M. Haddad": "refused", "T. Weber": "refused", "SVC-031": "refused", "LNK-0081": "refused" },
};
// changed copies of the package, for the test only
const RDW = (e, ok) => {
  const [c, n] = String(e).split(":");
  return ok
    ? "Accepted"
    : {
        part_changed: "Refused. Part " + n + " is not the one named in the package list.",
        history_missing: "Refused. Entry " + n + " of the history is missing.",
        list_differs: "Refused. The package list is not the one whose fingerprint you received separately. Do not use this package.",
        result_differs: "Refused. The result of " + n + " does not follow from its inputs.",
      }[c] || "Refused.";
};
const COPY = (w, k) => {
  const t = w.pkg.texts,
    put = (i, x) => t.map((y, j) => (j === i ? x : y)),
    relist = (u) => {
      const l = JSON.parse(u[4]);
      l.parts.forEach((q, i) => {
        q.mark = R.fpText(u[i]);
        q.bytes = u[i].length;
        q.items = i < 3 ? u[i].split("\n").filter(Boolean).length : 1;
      });
      u[4] = R.canon(l) + "\n";
      return u;
    };
  if (k === "entry")
    return relist(
      put(
        2,
        t[2]
          .split("\n")
          .filter((x) => !x.includes('"no":4,'))
          .join("\n"),
      ),
    );
  const rows = t[1]
      .split("\n")
      .filter(Boolean)
      .map((x) => JSON.parse(x)),
    r = rows.find((x) => x.result);
  if (!r) return null;
  if (k === "cent") {
    r.result.close++;
    return put(1, rows.map((x) => R.canon(x) + "\n").join(""));
  }
  if (k === "all") {
    r.inputs.opening += 100000;
    r.result = R.cash(r.inputs);
  } else r.result.close++;
  r.inputsMark = R.fp(r.inputs);
  r.resultMark = R.fp(r.result);
  return relist(put(1, rows.map((x) => R.canon(x) + "\n").join("")));
};

const START = () =>
  Object.assign(
    {
      who: "O",
      w: R.start(),
      old: [],
      plans: [],
      rvE: "",
      tc: false,
      tst: "no",
      acc: "none",
      wi: false,
      pv_: false,
      iv: false,
      jb: false,
      ed: false,
      al: false,
      hi: false,
      rs: false,
      oo: "",
      op_: "",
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

    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const no = !["O", "H"].includes(s.who),
      w = s.w,
      emp = !no && !w.pkg,
      ok = !no && !emp,
      err = s.err || {},
      mg = s.mg || {},
      ow = s.who === "O",
      rv = s.who === "H";
    const once = (f) => (e) => {
      if (e && e.detail > 1) return;
      f();
    }; // the second click of a double click does nothing
    const rec = (t, o) => {
      const x = this.state,
        n = (o && o.w) || x.w;
      set(
        Object.assign(
          { log: [...(x.log || []), { t: DL(n.now) + ", " + HM(n.now) + " UTC: " + t }], err: {} },
          PHK(n) === PHK(x.w) ? {} : { ph: "" },
          o || {},
        ),
      );
    };
    const tell = (at, t, o) => {
        set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
        foc("mg" + at + "1518");
      },
      msg = (at) => (ok && mg.at === at ? mg.t : "");
    const endP = (x, why, at) => x.plans.map((q) => (q.end ? q : { ...q, end: "Ended " + HM(at) + " UTC. " + why }));
    const flip = (q, a, b) => ({
      [q + "O"]: !!s[q],
      [q + "P"]: s[q] ? "true" : "false",
      [q + "T"]: (s[q] ? "Hide " : "Show ") + (s[q] && b ? b : a),
      [q + "F"]: () => set({ [q]: !s[q] }),
    });
    if (no && s.tab !== "primary")
      Object.keys(base.is).forEach((q) => {
        base.is[q] = q === "denied";
      }); // people without access get the same card in every tab
    const W = w.pkg ? w : R.start(); // without a package nothing of W is shown
    const st = SET(W),
      fr = FRE(W),
      tch = TCH(W),
      pr = PRG(W),
      ps = PKS(W),
      nx = NX(W),
      gt = GT(W),
      done = gt.filter((x) => x.ok).length,
      ver = W.pkg.version,
      pn = pr.next,
      hb = W.pkg.list.heldBack;
    const gok = (q) => gt.find((x) => x.key === q).ok,
      ck = W.check && W.check.mark === W.pkg.mark && pr.complete ? W.check : null,
      barren = NORES(W),
      willBarren = NORES({ pkg: R.build(ver + 1, W.now > W.readAt ? W.now : W.readAt, { datasets: W.datasets }) });
    const mis = R.missing(W.exceptions),
      misT = LST(mis.map((x) => x.item)),
      late = R.RUNS.filter((r) => MS(r.at) > MS(W.readAt)).map((r) => r.id);
    const lastRead = "Read " + UT(W.readAt).replace(", 1", ", 1");
    // ---- the eight steps
    const jf = st.rows.filter((j) => j.outcome === "finished"),
      js_ = st.rows.filter((j) => j.outcome === "stopped"),
      jx = st.rows.filter((j) => j.outcome === "refused"),
      rep = st.rows.reduce((a, j) => a + j.repeats, 0);
    const EV = {
      cutoff: UT(W.cutoff) + ", by A. Okafor. " + jx.map((j) => j.id + ", asked at " + HM(j.asked) + ", was refused.").join(" "),
      settled:
        [...jf.map((j) => j.id + " finished " + HM(j.at)), ...js_.map((j) => j.id + " stopped " + HM(j.at))].join(", ") +
        " UTC. " +
        PL(rep, "repeat", "repeats") +
        " not counted.",
      fresh:
        lastRead +
        (tch
          ? ". The terms of the data are no longer the same."
          : fr === "fresh"
            ? ", after the last job was settled at " + HM(st.last) + "."
            : ", but the last job was settled at " + HM(st.last) + ". " + LST(late) + " is missing."),
      package: ps.bad
        ? ps.t
        : "Version " +
          ver +
          ": " +
          pr.ready +
          " of 5 parts ready. " +
          (pr.complete
            ? NN(pr.total) + " bytes."
            : pn.state === "interrupted"
              ? "Part " + pn.no + " stopped at " + pn.percent + "%."
              : "Nothing written yet."),
      reader: ps.bad
        ? ck
          ? "Checked under the earlier terms. That no longer counts."
          : "Waits for version " + (ver + 1) + " of the package."
        : !pr.complete
          ? "Not possible before the package is complete."
          : !ck
            ? "Not run yet."
            : !ck.compared
              ? "Run without the separate fingerprint, so it does not count."
              : !ck.again.length
                ? "The package is intact, but no result can be rebuilt from it. This does not count."
                : PL(ck.again.length, "result") +
                  " rebuilt by " +
                  ck.by +
                  "’s check (simulated), " +
                  LST(ck.not.map((x) => x.run)) +
                  " held back.",
      dates:
        W.exceptions.length - mis.length + " of " + W.exceptions.length + " have both." + (mis.length ? " " + misT + " has no date." : ""),
      review: gok("review")
        ? "Reviewed " + HM(W.review.at) + " UTC (simulated)."
        : s.rvE
          ? s.rvE
          : mis.length
            ? "Possible once " + misT + " has a date."
            : "Waits for M. Haddad.",
      plan: gok("plan")
        ? "Recorded " + HM(W.plan.at) + " UTC (simulated). Nothing was deleted."
        : s.plans.length && s.plans[s.plans.length - 1].end
          ? "The last recorded plan has ended. It must be recorded again."
          : "Possible when the other steps are done. It deletes nothing.",
    };
    const jam = nx === "reader" && !!ck && ck.compared && !ck.again.length,
      steps = gt.map((x, i) => ({
        a: i + 1 + ". " + STEP[x.key],
        b: x.ok ? "✓ Done" : x.key === nx ? (jam ? "Blocked" : "→ Next") : "Open",
        c: x.ok ? BLU : x.key === nx ? AMB : GRY,
        d: EV[x.key],
      }));
    const rest = gt
        .filter((x) => !x.ok && x.key !== nx && !(nx === "package" && x.key === "reader"))
        .map((x) => LEFT[x.key] + (x.key === "dates" ? misT : "")),
      alsoT = rest.length ? " Also still open: " + LST(rest) + "." : "";
    const from = pn ? pn.no : 0,
      HT =
        nx === "fresh"
          ? [
              tch
                ? "No. The terms of the data have changed since the records were read."
                : "No. The records were read before the last job was settled.",
              (tch
                ? "The records were read at " + HM(W.readAt) + " UTC under other terms."
                : "They were read at " +
                  HM(W.readAt) +
                  " UTC" +
                  (fr === "before_cutoff" ? ", before the cutoff at " + HM(W.cutoff) : "") +
                  ". " +
                  LST(late) +
                  " is missing.") +
                " Read them again to make version " +
                (ver + 1) +
                ".",
            ]
          : nx === "package"
            ? [
                pn.state === "interrupted"
                  ? "No. The export stopped in part " + from + " of 5."
                  : "No. Version " + ver + " of the package has not been written yet.",
                (pn.state === "interrupted" ? "Finish it" : "Write it") + ", then have the package checked outside GeFi.",
              ]
            : nx === "reader"
              ? ck && ck.compared && !ck.again.length
                ? [
                    "No. The package is intact, but no result can be rebuilt from it.",
                    "The licence of DS-092 no longer allows results to be passed on, and RUN-2382 was held back already. No run is left to rebuild.",
                  ]
                : ck && !ck.compared
                  ? [
                      "No. The check outside GeFi was run without the separate fingerprint.",
                      "It shows only that the package agrees with itself.",
                    ]
                  : [
                      "No. The package is complete, but it has not been checked outside GeFi.",
                      "The check shows whether a result can be rebuilt without GeFi.",
                    ]
              : nx === "dates"
                ? ["No. " + misT + " has no date.", "Every exception needs an owner and a date before it can be reviewed."]
                : nx === "review"
                  ? ["No. M. Haddad has not reviewed the exceptions.", "All " + W.exceptions.length + " have an owner and a date."]
                  : nx === "plan"
                    ? [
                        "Almost. Only the recorded plan is missing.",
                        "A. Okafor fixes what was reviewed by typing " + R.PHRASE + ". This deletes nothing.",
                      ]
                    : [
                        "The rehearsal plan is recorded. The exit is not finished.",
                        "Ending access and erasing are not available, so nothing is confirmed as complete.",
                      ];
    // ---- next step
    const stuck = jam,
      licT = "Only the licensor of DS-092 can change this. New terms, then a new version, would be needed.";
    const N_ =
      nx === "fresh"
        ? {
            t: "Read the records again",
            p:
              "This starts version " +
              (ver + 1) +
              " from nothing." +
              (pr.bytesDone ? " The parts already written are not used again." : "") +
              (willBarren ? " It will hold back every run, so the check outside GeFi cannot count afterwards. " + licT : ""),
            b: "Read the records again (simulated)",
            o: 1,
          }
        : nx === "package"
          ? {
              t: pn.state === "interrupted" ? "Continue the export from part " + from : "Write version " + ver + " of the package",
              p:
                (pn.state === "interrupted"
                  ? "Parts already written are kept. The terms and the records are the same as before. Simulated here. The proposed code cannot continue: it starts again."
                  : "This writes all five parts from the start. Simulated here.") +
                (barren ? " Every run will be held back, so the check outside GeFi cannot count afterwards. " + licT : ""),
              b: pn.state === "interrupted" ? "Continue the export from part " + from + " (simulated)" : "Write the package (simulated)",
              o: 1,
            }
          : nx === "reader"
            ? stuck
              ? { t: "Wait for new terms", p: licT + " Nothing on this page can solve it.", b: "" }
              : {
                  t: "Run the check outside GeFi",
                  p: "It uses only the five parts and its own arithmetic, and compares the fingerprint received separately. No person outside GeFi has tried it.",
                  b: "Run the check outside GeFi (simulated)",
                  o: 2,
                }
            : nx === "dates"
              ? {
                  t: "Give " + misT + " a date",
                  p: "The owner is the service owner, a role without a name. A. Okafor enters the date.",
                  b: "Go to the date for " + misT,
                  o: 1,
                }
              : nx === "review"
                ? {
                    t: "Review the " + W.exceptions.length + " exceptions",
                    p: "M. Haddad owns none of them, so they can review all.",
                    b: "Go to the exceptions",
                    o: 3,
                  }
                : nx === "plan"
                  ? {
                      t: "Record the plan",
                      p:
                        "Type the package id to confirm on purpose. The plan fixes version " +
                        ver +
                        " of the package, these dates and this preview. It ends no access and deletes nothing.",
                      b: "",
                      o: 1,
                    }
                  : {
                      t: "Nothing more can be done here",
                      p: "The owner of GeFi decides about ending access and erasing, after the security review (#1287).",
                      b: "",
                    };
    const NOST = stuck || nx === "held",
      need = N_.o === 1 ? "O" : N_.o === 3 ? "H" : "",
      may = !need || need === s.who;
    const doRead = () => {
      const x = this.state,
        q = x.w;
      if (!q.pkg) return;
      if (x.who !== "O") return tell("A", REF.not_administrator);
      if (NX(q) !== "fresh" && !PRG(q).bytesDone) return tell("A", REF.nothing_written);
      const at = new Date(MS(q.now) + 3e5).toISOString().replace(".000", ""),
        r = R.readAgain(q, "A. Okafor", at);
      if (r.refused) return tell("A", REF[r.refused]);
      const v = r.state.pkg.version,
        pe = x.plans.some((z) => !z.end),
        oldV = { v: q.pkg.version, pkg: q.pkg, exp: q.exp, check: q.check, at };
      rec("A. Okafor read the records again. Version " + v + " started and replaced version " + (v - 1) + ".", {
        w: r.state,
        old: [...x.old, oldV],
        plans: endP(x, "Version " + v + " of the package started.", at),
        tst: "no",
      });
      tell(
        "A",
        "Records read again at " +
          HM(at) +
          " UTC (simulated). Version " +
          v +
          " starts with 0 of 5 parts." +
          (q.check ? " The check of version " + (v - 1) + " does not count for it." : "") +
          (pe ? " The recorded plan has ended." : ""),
      );
    };
    const doRes = () => {
      const x = this.state,
        r = x.w.pkg ? R.doResume(x.w, NM[x.who]) : { refused: "x" };
      if (r.refused) return tell("A", REF[r.refused] || "Nothing to write.");
      const v = x.w.pkg.version,
        all = r.from === 1;
      rec(
        all
          ? "A. Okafor wrote version " + v + " of the package."
          : "A. Okafor continued the export of version " + v + " from part " + r.from + ".",
        { w: r.state },
      );
      tell(
        "A",
        (all
          ? "Version " + v + " was written (simulated). "
          : "The export continued from part " +
            r.from +
            " (simulated). " +
            NN(r.skipped) +
            " bytes were kept and " +
            NN(r.written) +
            " written. ") +
          "5 of 5 parts are ready, " +
          NN(PRG(r.state).total) +
          " bytes. Nothing left GeFi.",
      );
    };
    const doChk = (sep, at) => () => {
      const x = this.state,
        q = x.w;
      if (!q.pkg) return;
      if (TCH(q)) return tell(at, REF.records_changed);
      const r = R.runCheck(q, NM[x.who], sep);
      if (r.refused) return tell(at, REF[r.refused]);
      const c = { ...r.state.check, at: q.now },
        h = q.check && q.check.mark === q.pkg.mark ? q.check : null;
      const line = !sep
        ? "Accepted, but only as far as the package agrees with itself. A package made up from start to end would pass too."
        : c.again.length
          ? "Accepted. " + PL(c.again.length, "result") + " rebuilt from the package alone, and the separate fingerprint matches."
          : "The package is intact, but no result can be rebuilt from it. The check does not count.";
      if (h && (h.compared || !sep))
        return tell(
          at,
          (h.compared === sep ? "Same answer as before: " : "A try only. The check with the separate fingerprint stays. ") + line,
        );
      rec(
        NM[x.who] +
          " ran the check outside GeFi on version " +
          q.pkg.version +
          (sep ? ", with" : ", without") +
          " the separate fingerprint.",
        { w: { ...q, check: c } },
      );
      tell(at, line + " (simulated)");
    };
    const goDate = () => {
        set({ ed: true, px: mis.length ? mis[0].key : "logs", dt: "", err: {}, mg: {} });
        foc("dt1518");
      },
      goRev = () => {
        foc("xh1518");
      };
    const doDate = () => {
      const x = this.state,
        q = x.w,
        r = R.setDate(q, NM[x.who], x.px, x.dt);
      if (r.refused === "date") {
        set({ err: { dt: r.error + (x.dt ? "" : " For example 29 Jan 2027.") }, mg: {} });
        return foc("dt1518");
      }
      if (r.refused) return tell("X", REF[r.refused] || "Nothing changed.");
      const e = r.state.exceptions.find((z) => z.key === x.px);
      if (r.same) return tell("X", e.item + " already has " + DL(e.date) + ". Nothing changed.");
      const old = q.exceptions.find((z) => z.key === x.px).date,
        pe = x.plans.some((z) => !z.end),
        re = !!q.review,
        why = "The date of " + e.item + " changed.";
      rec("A. Okafor set the date of " + e.item + " to " + DL(e.date) + (old ? " instead of " + DL(old) : "") + ".", {
        w: r.state,
        plans: endP(x, why, q.now),
        rvE: re ? "M. Haddad’s review ended: the date of " + e.item + " changed." : x.rvE,
        dt: "",
      });
      tell(
        "X",
        e.item +
          " now has " +
          DL(e.date) +
          " (simulated)." +
          (re || pe
            ? " " +
              LST([re ? "M. Haddad’s review" : "", pe ? "the recorded plan" : ""].filter(Boolean)) +
              " ended, because " +
              (re && pe ? "they" : "it") +
              " covered the earlier date."
            : ""),
      );
    };
    const doRev = () => {
      const x = this.state,
        q = x.w,
        r = R.reviewExceptions(q.exceptions, NM[x.who]);
      if (r.refused) return tell("X", REF[r.refused] || LST(r.items) + " has no date yet. Only A. Okafor can set it.");
      if (GT(q).find((z) => z.key === "review").ok) return tell("X", "M. Haddad has already reviewed exactly these exceptions.");
      rec("M. Haddad reviewed the " + q.exceptions.length + " exceptions with their owners and dates.", {
        w: { ...q, review: { ...r.review, at: q.now } },
        rvE: "",
      });
      tell(
        "X",
        "Review recorded (simulated). It covers these " +
          q.exceptions.length +
          " exceptions with these owners and dates. A new date ends it.",
      );
    };
    const doPlan = () => {
      const x = this.state,
        q = x.w,
        op = GT(q).find((z) => !z.ok && z.key !== "plan");
      if (!q.pkg || op) return tell("A", "The plan cannot be recorded yet. Still open: " + low(STEP[op ? op.key : "cutoff"]) + ".");
      const r = R.recordPlan(q, NM[x.who], x.ph);
      if (r.refused === "phrase_differs") {
        set({ err: { ph: "Type " + R.PHRASE + " exactly, in capital letters. Nothing was recorded." }, mg: {} });
        return foc("ph1518");
      }
      if (r.refused) return tell("A", REF[r.refused]);
      if (r.same) return tell("A", "This plan is already recorded.");
      const g_ = R.stages(q),
        p_ = { ...r.plan, at: q.now };
      rec("A. Okafor recorded the plan for version " + q.pkg.version + ".", {
        w: { ...q, plan: p_ },
        ph: "",
        plans: [
          ...x.plans,
          {
            n: x.plans.length + 1,
            v: q.pkg.version,
            at: q.now,
            mark: q.pkg.mark,
            ex: q.exceptions,
            rv: q.review,
            ck: q.check,
            g: g_,
            end: "",
          },
        ],
      });
      tell("A", "Plan recorded at " + HM(q.now) + " UTC (simulated). No access ended and nothing was deleted.");
    };
    const nxGo = once(
      nx === "fresh" ? doRead : nx === "package" ? doRes : nx === "reader" ? doChk(true, "A") : nx === "dates" ? goDate : goRev,
    );
    // ---- package
    const parts = pr.parts.map((x) => ({
      a: x.no + ". " + x.name,
      b: x.state === "ready" ? (ps.bad ? "Written" : "Ready") : x.state === "interrupted" ? "Stopped at " + x.percent + "%" : "Waiting",
      c: x.state === "ready" ? (ps.bad ? GRY : BLU) : x.state === "interrupted" ? AMB : GRY,
      w: x.percent + "%",
      d:
        x.bytes === null
          ? "Size not known yet"
          : x.done === x.bytes
            ? NN(x.bytes) + " bytes"
            : NN(x.done) + " of " + NN(x.bytes) + " bytes",
    }));
    const heldL = hb.map((x) => ({
      a: x.item + ", " + x.what,
      b: WHYH(x),
      c:
        x.why === "personal"
          ? "The package has no member list, and its history names only people who acted. Only A. Okafor can confirm the members."
          : x.other,
    }));
    const gdL = W.pkg.texts[3]
        .replace(/\n +/g, " ")
        .split("\n")
        .slice(1)
        .filter(Boolean)
        .map((t) => ({ t })),
      flL = W.pkg.texts[0]
        .split("\n")
        .filter(Boolean)
        .map((t) => {
          const d = JSON.parse(t);
          return { t: d.id + ", " + d.name + ": " + d.fields.map((f) => f[0] + " (" + f[1] + ")").join(", ") };
        });
    const dVer = (q) =>
      kv([
        ["Records read", UT(q.pkg.readAt)],
        ["Parts ready", PRG(q).ready + " of 5"],
        [
          "Runs inside",
          String(q.pkg.list.parts[1].items) + ", of which " + q.pkg.list.heldBack.filter((x) => /^RUN/.test(x.item)).length + " held back",
        ],
        ["Held back", q.pkg.list.heldBack.map((x) => x.item).join(", ")],
        [
          "Check outside GeFi",
          q.check
            ? q.check.compared && q.check.again.length
              ? PL(q.check.again.length, "result") + " rebuilt"
              : "Run, but did not count"
            : "Not run",
        ],
        ...(PRG(q).complete ? [["Demo fingerprint", q.pkg.mark]] : []),
      ]);
    const oldL = s.old.map((q) => {
      const id = "o" + q.v + "1518";
      return {
        ...ex(id, s.oo, id),
        t: "Version " + q.v,
        st: "Replaced " + HM(q.at) + " UTC",
        col: GRY,
        tog: () => set({ oo: s.oo === id ? "" : id }),
        d: dVer(q),
      };
    });
    const planL = s.plans.map((q) => {
      const id = "p" + q.n + "1518";
      return {
        ...ex(id, s.op_, id),
        t: "Plan " + q.n + ", package version " + q.v,
        st: q.end || "In force",
        col: q.end ? GRY : BLU,
        tog: () => set({ op_: s.op_ === id ? "" : id }),
        d: kv([
          ["Recorded", "A. Okafor, " + UT(q.at) + " (simulated)"],
          ["Package", "Version " + q.v + ", demo fingerprint " + q.mark],
          ["Rebuilt outside GeFi", q.ck.again.map((z) => z.run + " " + R.usd(z.close)).join(", ")],
          ["Exceptions", q.ex.map((z) => z.item + ": " + z.owner + ", " + DL(z.date)).join("; ")],
          ["Reviewed by", q.rv.by + ", " + HM(q.rv.at) + " UTC"],
          [
            "Preview",
            q.g.accessWaiting +
              " would lose access. " +
              q.g.deletionPending +
              " records would be deleted, " +
              q.g.onHold +
              " held, " +
              q.g.needed +
              " kept for a kept run.",
          ],
        ]),
      };
    });
    // ---- check outside GeFi
    const rb = ck
      ? [
          ...ck.again.map((x) => ({ a: x.run, b: "Rebuilt", c: "Closing cash " + R.usd(x.close) })),
          ...ck.not.map((x) => {
            const h_ = hb.find((z) => z.item === x.run);
            return { a: x.run, b: "Not rebuilt", c: "Held back. " + WHYH(h_) };
          }),
        ]
      : [];
    let tsT = "";
    if (s.tst !== "no" && pr.complete && !ps.bad) {
      const u = COPY(W, s.tst);
      tsT = u
        ? (() => {
            const a = R.reader(u, W.pkg.mark),
              b = R.reader(u, null);
            return (
              "Test only. With the separate fingerprint: " +
              RDW(a.error, a.ok) +
              (a.ok ? "." : "") +
              " Without it: " +
              (b.ok ? "accepted. That is why the separate fingerprint matters." : low(RDW(b.error))) +
              " The recorded check does not change."
            );
          })()
        : "Test only. This version holds no result, so there is nothing to change.";
    }
    // ---- work and inventory
    const jobs = st.rows.map((j) => ({
      a: j.id + (j.run ? " for " + j.run : ""),
      b: HM(j.asked) + (j.outcome === "refused" ? ", after the cutoff" : j.started ? ", running at the cutoff" : ", waiting at the cutoff"),
      c:
        j.outcome === "refused"
          ? "Refused"
          : (j.outcome === "finished" ? "Finished " : "Stopped ") +
            HM(j.at) +
            (j.outcome === "stopped" ? ", no result" : "") +
            (j.repeats ? ". The message came " + (j.repeats === 1 ? "twice" : j.repeats + 1 + " times") + " and counted once" : ""),
    }));
    const inv_ = R.inventory(W.now).map((x) =>
        x.kind === "Runs"
          ? {
              ...x,
              ids: x.ids.filter((i) => !late.includes(i)),
              note: late.length ? LST(late) + " was not finished when the records were read" : "",
            }
          : x,
      ),
      invL = inv_.map((x) => ({
        a: x.kind,
        b: String(x.ids.length),
        c: x.ids.join(", ") + (x.note ? ". " + x.note.charAt(0).toUpperCase() + x.note.slice(1) : ""),
      })),
      invN = inv_.reduce((a, x) => a + x.ids.length, 0);
    const hisL = R.EVENTS.map((e, i) => ({
      t: i + 1 + ". " + DL(e[0]) + ", " + HM(e[0]) + " UTC. " + e[1] + ": " + low(e[2]) + ", " + e[3],
    }));
    // ---- exceptions
    const excL = W.exceptions.map((x) => ({
      a: x.item,
      b:
        x.key === "hold"
          ? x.what +
            ". A. Okafor placed it and M. Haddad confirmed it. Its date is a review day. Only a release by one authorized person, confirmed by a second, ends it."
          : x.key === "copy"
            ? x.what.replace("the RUN-2381 result", "RUN-2381") + ". It cannot be erased from here."
            : x.what,
      c: x.owner + (x.key === "backup" || x.key === "logs" ? " (a role)" : ""),
      d: x.date ? MEAN[x.key] + DL(x.date) + ", " + PL(R.daysTo(x.date, W.now), "day") : "No date. This blocks the plan",
      e: x.date ? "var(--tx)" : AMB,
    }));
    const cx = W.exceptions.find((x) => x.key === s.px),
      good = /^\d{4}-\d\d-\d\d$/.test(s.dt) && !R.dateOk(s.dt, W.now, s.px).error,
      pxs = W.exceptions.map((x) =>
        ch(s.px === x.key, x.item + (x.date ? "" : ", no date"), () => set({ px: x.key, dt: x.date || "", err: {}, mg: {} })),
      );
    const revd = gok("review"),
      xhT =
        (mis.length
          ? PL(mis.length, "exception") + " of " + W.exceptions.length + " has no date: " + misT + "."
          : "All " + W.exceptions.length + " exceptions have an owner and a date.") +
        " " +
        (revd
          ? "M. Haddad reviewed them at " + HM(W.review.at) + " UTC (simulated)."
          : s.rvE
            ? s.rvE
            : "M. Haddad has not reviewed them yet.");
    // ---- access
    const tr = TRY[s.acc],
      wi = s.acc !== "none",
      ec = R.endConfirmed(tr, W.now),
      pv = R.endPreview(W.now),
      cnt = (q) => pv.filter((a) => a.effect === q).length,
      asked = wi ? ec.need : 0;
    const accL = pv.map((a) => ({
      a: a.id,
      b: a.what + (a.ends && a.effect !== "already_ended" ? ", to " + (HM(a.ends) === "00:00" ? LASTDAY(a.ends) : UT(a.ends)) : ""),
      c:
        a.effect === "already_ended"
          ? "Already ended " + UT(a.ends)
          : a.effect === "last"
            ? "Would end last, once another owner exists or everything else is done"
            : wi
              ? tr[a.id] === "refused"
                ? "What-if: refused when tried again"
                : tr[a.id] === "worked"
                  ? "What-if: still opens"
                  : "What-if: not tried again"
              : "Would end. Not asked yet",
    }));
    const acT =
        (wi ? "What-if: " : "") +
        ec.refused +
        " of " +
        ec.need +
        (ec.confirmed ? " confirmed ended." : " confirmed ended, so ending access is not confirmed."),
      ids_ = (q) =>
        pv
          .filter((a) => a.effect === q)
          .map((a) => a.id)
          .join(", "),
      acP = [
        ["Would end", ec.need, ids_("would_end")],
        ["Asked to end", asked, wi ? "All of them" : "Nobody yet"],
        [
          "Confirmed ended",
          ec.refused,
          wi
            ? pv
                .filter((a) => a.effect === "would_end" && tr[a.id] === "refused")
                .map((a) => a.id)
                .join(", ")
            : "Nobody",
        ],
        ["Would end last", cnt("last"), ids_("last")],
        ["Already ended", cnt("already_ended"), ids_("already_ended")],
      ].map(([a, b, c]) => ({ c, a: wi && /^(Asked|Confirmed)/.test(a) ? "What-if: " + low(a) : a, b: String(b) }));
    const acE =
      (wi ? "What-if: " : "") +
      (!wi
        ? "Nobody has been asked to leave. “Confirmed” needs a new try on each one that is refused."
        : ec.open.length
          ? LST(ec.open) + " still opens. Until a new try is refused, it counts as access."
          : ec.untried.length
            ? LST(ec.untried) + " was not tried again. Untried is not confirmed."
            : "Each of the " + ec.need + " was refused when tried again. A. Okafor still has access.");
    // ---- deletion preview
    const opt = { sharedSource: s.wi },
      pl = R.plan(R.records(opt), R.HOLDS, W.now),
      by = (a) => pl.steps.filter((x) => x.action === a),
      mk = R.markers(pl),
      r1 = R.restore(R.BACKUP.at, mk, opt),
      r0 = R.restore(R.BACKUP.at, [], opt),
      rd = (a) => a.filter((x) => x.status === "readable"),
      back = rd(r0).filter((x) => !rd(r1).some((y) => y.id === x.id));
    const need_ = by("needed"),
      delL = [
        {
          a: "Would be deleted, " + by("delete").length,
          b: by("delete")
            .map((x) => x.id)
            .join(", "),
          c: "No hold and no kept run needs them. A marker stays: name and fingerprint, no content.",
        },
        {
          a: "Held, " + by("hold").length,
          b: by("hold")
            .map((x) => x.id)
            .join(", "),
          c: s.wi
            ? "HLD-02 also stops every group that shares data with the held run."
            : "HLD-02 covers REV-0152, and with it the run it approves and the data of that run.",
        },
        {
          a: "Kept, " + need_.length,
          b: need_.map((x) => x.id).join(", "),
          c: need_.length ? LST(need_[0].by) + (need_[0].by.length === 1 ? " is kept and names it." : " are kept and name it.") : "",
        },
      ];
    const ended = pv.filter((a) => a.effect === "would_end").map((a) => a.id),
      wk = (x) => R.restoreAccess(R.BACKUP.at, x).filter((a) => a.works).length,
      resL = r1.map((x, i) => ({
        a: x.id,
        b: x.status === "deleted" ? "Stays deleted" : "Present",
        c:
          r0[i].status === "readable"
            ? x.status === "deleted"
              ? "Present again: a deleted record is back"
              : "Present"
            : "Not in the backup",
      }));
    const hd = W.exceptions.find((x) => x.key === "hold").date,
      nxt = new Date(MS(hd + "T12:00:00Z") + 864e5).toISOString(),
      lateH = R.plan(R.records(opt), R.HOLDS, nxt).steps.filter((x) => x.action === "hold").length,
      freeH = R.plan(
        R.records(opt),
        R.HOLDS.map((h) => ({ ...h, released: { at: nxt, by: "A. Okafor", confirmedBy: "M. Haddad" } })),
        nxt,
      ).steps.filter((x) => x.action === "delete").length;
    // ---- model
    const cp = R.compare(),
      co = R.costs(R.CHARGES),
      v1 = R.VERSIONS[0],
      v2 = R.VERSIONS[1],
      ann = R.EVENTS.find((e) => e[2] === "End of support announced"),
      cs = W.consent ? W.consent.value : "",
      mon = (x) => MO[+x.slice(5) - 1] + " " + x.slice(0, 4),
      cmpL = cp.one.rows.map((r, i) => ({
        a: mon(r.month),
        b: R.usd(r.into).slice(4),
        c: R.usd(r.close).slice(4),
        d: R.usd(cp.two.rows[i].into).slice(4),
        e: R.usd(cp.two.rows[i].close).slice(4),
      }));
    const used = R.CHARGES.filter((c) => c.kind === "used"),
      openC = used.filter((c) => !c.settled).map((c) => c.id),
      rel = R.CHARGES.filter((c) => c.kind === "released").map((c) => c.id),
      r31 = R.RUNS[0];
    const doCon = (y) =>
      once(() => {
        const x = this.state,
          r = R.decide(x.w, NM[x.who], y);
        if (r.refused) return tell("M", REF[r.refused]);
        if (r.same) return tell("M", "This decision is already recorded.");
        const o_ = x.w.consent;
        rec(
          "A. Okafor " +
            (y ? "agreed to move new runs to version 2" : "declined version 2") +
            (o_ ? ", replacing the earlier decision" : "") +
            ".",
          { w: { ...r.state, consent: { ...r.state.consent, at: x.w.now } } },
        );
        tell(
          "M",
          (y
            ? "Consent recorded (simulated). Version 2 may be used for new runs on data whose terms are in force, once jobs may start again."
            : "Refusal recorded (simulated). Version 1 stays until " + DL(v1.lastDay) + ". After that no new run can start.") +
            " Older results did not change.",
        );
      });
    const useR = R.RUNS.filter((r) => USABLE(r, W.now)).map((r) => r.id),
      shutR = R.RUNS.filter((r) => !USABLE(r, W.now)),
      aft = new Date(MS(v1.lastDay + "T00:00:00Z") + 864e5).toISOString(),
      lapR = R.RUNS.filter((r) => USABLE(r, W.now) && !USABLE(r, aft)),
      dEnd = (i) => R.DATASETS.find((d) => d.id === i).terms.end,
      endBy = (rs, at) => [...new Set(rs.flatMap((r) => r.from))].filter((i) => MS(at) >= MS(dEnd(i))),
      endD = endBy(shutR, W.now),
      lapD = endBy(lapR, aft),
      lapT = LASTDAY(lapD.map(dEnd).sort()[0]),
      exD = (q) => {
        const x = W.exceptions.find((z) => z.key === q);
        return x.date ? "until " + DL(x.date) : "no date yet";
      };
    const wiL = (t) => (s.wi ? "What-if: " + (/^(If|With|Without|Outcome|Records)\b/.test(t) ? low(t) : t) : t),
      neutral = no || s.tab === "denied",
      plain = emp || ["loading", "empty"].includes(s.tab);
    const sg = R.stages(W),
      five = [
        ["Download", ps.five, pr.complete && !ps.bad ? BLU : AMB],
        ["Access", "0 of " + sg.accessWaiting + " confirmed ended", GRY],
        ["Deletion", sg.deletionPending + " would be deleted, none started", GRY],
        ["Legal hold", sg.onHold + " kept by the hold, " + sg.needed + " more for a kept run", AMB],
        ["Completion", sg.confirmed + " confirmed. Not before " + DL(sg.lastDate) + ", and only if two people release the hold", GRY],
      ].map(([a, b, c]) => ({ a, b, c }));
    const SS = R.stale(),
      RS_ = PRG(R.start()),
      setW = (k) => (e) => set({ [k]: e.target.value, err: err[k] ? {} : err, mg: {} });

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
        flip("pv_", "recipient and storage"),
        flip("gd", "the instructions and fields"),
        flip("iv", "the ten kinds that were counted"),
        flip("jb", "the three jobs"),
        flip("ed", "the form to set a date"),
        flip("al", "each access"),
        flip("hi", "the activity history"),
        flip("rs", "each record after an older backup is restored"),
        {
          no,
          emp,
          ok,
          org: neutral ? "Northwind Analytics (demo)" : "Northwind Exit Rehearsal (demo) · PRJ-036",
          crumb: neutral ? "/admin" : "/admin/exit (proposed page)",
          h1T: neutral || plain ? "Exit checklist" : "Exit rehearsal: is it finished?",
          h1P: neutral
            ? "All data is fictional."
            : plain
              ? "Northwind Analytics is not leaving, and none of its records are touched. The demo clock is " +
                UT(W.now) +
                ". All data is fictional."
              : "This is a rehearsal in a separate organisation. Northwind Analytics is not leaving, and none of its records are touched. The demo clock is " +
                UT(W.now) +
                ". All data is fictional.",
          k1: ps.k,
          k1s: ps.s,
          k2: done + " of " + gt.length,
          k2s: nx === "held" ? "Ending access and erasing stay unavailable" : jam ? "Blocked: no result can be rebuilt" : "Next: " + KN[nx],
          k3: W.exceptions.length + (mis.length ? ", " + mis.length + " without a date" : ", all with a date"),
          k3s: revd ? "Reviewed by M. Haddad" : "Not reviewed yet",
          k4: DL(R.DEADLINE),
          k4s: R.daysTo(R.DEADLINE, W.now) + " days left. Proposed date",
          hT: HT[0],
          hP: HT[1] + alsoT,
          mA: msg("A"),
          mX: msg("X"),
          mC: msg("C"),
          mM: msg("M"),
          steps,
          five,
          nT: NOST ? N_.t : "Next step: " + low(N_.t),
          nP: N_.p,
          nBm: may && !!N_.b,
          nB: N_.b,
          nxGo,
          nSw: !may,
          nSt: need ? "Only " + NM[need] + " can do this." : "",
          nSb: need ? "Continue as " + NM[need] + " (demo)" : "",
          nSg: once(() => {
            if (!need) return;
            set(Object.assign(F0(), { who: need }));
            foc("nx1518");
          }),
          nPl: nx === "plan" && may,
          ph: s.ph,
          setPh: setW("ph"),
          doPlan: once(doPlan),
          err,
          planL,
          planO: planL.length > 0,
          parts,
          pkT: ps.t,
          pkP: ps.p,
          heldL,
          hbC: PL(hb.length, "entry", "entries") + " held back from version " + ver,
          fldT:
            "Field lists of all " +
            W.datasets.length +
            " originals are inside, held back or not." +
            (late.length ? " This version misses " + LST(late) + "." : ""),
          raO: ow && nx !== "fresh" && pr.bytesDone > 0,
          raW: !!W.check || s.plans.some((z) => !z.end),
          doRead: once(doRead),
          oldL,
          oldO: oldL.length > 0,
          ckT: ps.bad
            ? ck
              ? "Checked under the earlier terms. That no longer counts."
              : "Not now. " + "Version " + ver + " " + ps.bad + "."
            : !pr.complete
              ? "Not possible yet. The package is not complete."
              : !ck
                ? "Not run yet for version " + ver + "."
                : !ck.compared
                  ? "Accepted, but the package only agrees with itself. This does not count."
                  : !ck.again.length
                    ? "The package is intact, but no result can be rebuilt from it. This does not count."
                    : "Accepted (simulated). " + PL(ck.again.length, "result") + " rebuilt from the package alone.",
          ckP:
            "The reader uses only the five parts and its own arithmetic." +
            (ck
              ? " It read " +
                ck.history +
                " history entries and " +
                ck.heldBack +
                " held-back entries. Run by " +
                ck.by +
                " at " +
                HM(ck.at) +
                " UTC."
              : "") +
            " It cannot show that nothing was left out, or who made the package. No person outside GeFi has tried it.",
          rb,
          rbO: rb.length > 0,
          cpO: pr.complete && !ps.bad,
          gdL,
          flL,
          doWo: once(doChk(false, "C")),
          tst: s.tst,
          setTst: (e) => set({ tst: e.target.value }),
          tsT,
          jobs,
          wkP:
            "New jobs were refused from " +
            HM(W.cutoff) +
            " UTC on. The cutoff is simulated here. GeFi cannot stop new jobs for one organisation yet.",
          invL,
          invC: invN + " items in " + inv_.length + " kinds, read " + UT(W.readAt),
          hisL,
          excL,
          xhT,
          edB: ow,
          edO: ow && !!s.ed,
          nEd: !ow,
          pxs,
          cxT: "New date for " + cx.item,
          dt: s.dt,
          setDt: setW("dt"),
          dtW: s.dt
            ? good
              ? DL(s.dt)
              : "Not a date you can use yet"
            : (cx.key === "backup" ? "After " + DL(R.BACKUP.planned) + ", up" : "Up") + " to 31 Dec 2027",
          dtM: nx === "dates",
          dtL: nx !== "dates",
          doDate: once(doDate),
          sug: cx.key === "logs" && s.dt !== "2027-01-29",
          sugF: () => {
            set({ dt: "2027-01-29", err: {}, mg: {} });
            foc("dt1518");
          },
          svT: "Save the date for " + cx.item + " (simulated)",
          rvM: rv && !mis.length && !revd,
          rvT: "Review these " + W.exceptions.length + " exceptions (simulated)",
          doRev: once(doRev),
          rvN: rv && !!mis.length,
          rvP: rv
            ? mis.length
              ? "You can review once " + misT + " has a date. Only A. Okafor can set it."
              : revd
                ? "Your review covers exactly these owners and dates."
                : "You own none of them, so you can review all."
            : "",
          accL,
          acT,
          acP,
          acE,
          wiA: wi,
          delL,
          dlT:
            (s.wi ? "What-if: " : "Preview: ") +
            by("delete").length +
            " would be deleted, " +
            by("hold").length +
            " held, " +
            by("needed").length +
            " kept.",
          wiT: s.wi ? "Back to the records as they are" : "What if RUN-2382 had also used DS-091?",
          wiP: s.wi ? "true" : "false",
          wiF: () => set({ wi: !s.wi }),
          dlP: wiL(
            "If HLD-02 is not released and confirmed, " +
              PL(lateH, "record is", "records are") +
              " still held on " +
              DL(nxt) +
              ", and the review is overdue. After a release all " +
              freeH +
              " could be deleted." +
              (fr !== "fresh" ? " The preview uses the records as they are now, not as read at " + HM(W.readAt) + "." : ""),
          ),
          rsT0: wiL(
            "If backup BKP-0014 of " +
              DL(R.BACKUP.at) +
              " comes back without the list of deletions and ended access, " +
              PL(back.length, "deleted record") +
              " and " +
              PL(wk([]) - wk(ended), "ended access right") +
              " return.",
          ),
          rsT1: wiL(
            "With the list of deletions and of ended access applied again: " +
              rd(r1).length +
              " records are present and " +
              wk(ended) +
              " person has access.",
          ),
          rsT2: wiL(
            "Without it: " +
              rd(r0).length +
              " records are present, so " +
              PL(back.length, "deleted record is", "deleted records are") +
              " back, and " +
              wk([]) +
              " access rights work again.",
          ),
          resL,
          dlC: wiL("Outcome for each record"),
          rsC: wiL("Records after the restore"),
          moT:
            "Yes. No older result changes. " +
            LST(useR) +
            " stay readable until " +
            lapT +
            ", when the terms of " +
            LST(lapD) +
            " end. " +
            LST(shutR.map((r) => r.id)) +
            " is already closed.",
          cmpL,
          cmpC: "Calculated here for " + cp.run + ", USD, not a saved run",
          cpT: "Version 2 ends March " + R.usd(Math.abs(cp.change)) + (cp.change < 0 ? " lower" : " higher") + ".",
          cpP:
            "It books customer receipts " +
            v2.delayDays +
            " days later. " +
            (cp.explained === -cp.change ? "The whole difference is the receipt that arrives in April: later, not lost." : ""),
          moD: kv([
            [
              "End of support",
              "Announced " +
                DL(ann[0]) +
                " by " +
                ann[1] +
                ". Version 1 starts new runs until " +
                DL(v1.lastDay) +
                ", 23:59 UTC: " +
                R.daysTo(v1.lastDay, ann[0]) +
                " days of notice, " +
                R.daysTo(v1.lastDay, W.now) +
                " left",
            ],
            [
              "Costs",
              "Invented prices. " +
                used.length +
                " runs at " +
                R.usd(used[0].cents) +
                ": " +
                R.usd(co.used) +
                ", of which " +
                R.usd(co.open) +
                " is open (" +
                LST(openC) +
                "). " +
                R.usd(co.released) +
                " released (" +
                LST(rel) +
                ")",
            ],
            ["Stays readable", LST(useR) + " until " + lapT + ". Both versions after that day too. Nothing is changed or calculated again"],
            [
              "Kept, but closed",
              LST(shutR.map((r) => r.id)) +
                " now, because the terms of " +
                LST(endD) +
                " ended on " +
                LASTDAY(dEnd(endD[0])) +
                ". From " +
                DL(aft) +
                " also " +
                LST(lapR.map((r) => r.id)) +
                ", unless the terms of " +
                LST(lapD) +
                " are renewed. Nobody can open closed figures",
            ],
            [
              "After an exit",
              "GeFi would still hold " +
                (sg.onHold + sg.needed) +
                " kept records, " +
                sg.deletionPending +
                " markers, the history, " +
                R.BACKUP.id +
                " (" +
                exD("backup") +
                ") and the service logs (" +
                exD("logs") +
                "). The package and CPY-0041 are outside GeFi’s reach. Not decided yet: what happens to the subscription SBN-01 and the scheduled work SCH-031",
            ],
          ]),
          oldT:
            "Demo fingerprint of RUN-2381: " +
            R.fp(R.cash(r31.terms)) +
            ", " +
            (R.fp(R.cash(r31.terms)) === JSON.parse(R.start().pkg.texts[1].split("\n")[0]).resultMark
              ? "the same before and after this comparison"
              : "changed"),
          coT:
            cs === "yes"
              ? "A. Okafor agreed to version 2 at " + HM(W.consent.at) + " UTC (simulated)."
              : cs === "no"
                ? "A. Okafor declined version 2 at " + HM(W.consent.at) + " UTC (simulated)."
                : "A. Okafor has not decided about version 2.",
          coP:
            (cs === "yes"
              ? "Version 2 may be used for new runs on data whose terms are in force. "
              : cs === "no"
                ? "Version 1 stays until " + DL(v1.lastDay) + ", then no new run starts. "
                : "Without consent, version 2 may not be used, and after " + DL(v1.lastDay) + " no new run starts. ") +
            "New jobs are stopped for the rehearsal, so neither version starts now.",
          coY: ow && cs !== "yes",
          coN: ow && cs !== "no",
          coX: !ow,
          doY: doCon(true),
          doN: doCon(false),
          who: s.who,
          setWho: (e) => {
            const v = e.target.value;
            if (v !== s.who) set(Object.assign(F0(), { who: v }));
          },
          tc: s.tc ? "yes" : "no",
          setTc: (e) => {
            const y = e.target.value === "yes";
            if (y === s.tc) return;
            const pe = s.plans.some((z) => !z.end);
            rec(
              "Demo condition: the licensor of DS-092 " +
                (y ? "no longer allows results to be passed on" : "allows results again") +
                "." +
                (pe ? " The recorded plan ended." : ""),
              {
                tc: y,
                mg: {},
                tst: "no",
                w: { ...w, datasets: y ? LIC : R.DATASETS, plan: null },
                plans: endP(s, "The terms of DS-092 changed.", w.now),
              },
            );
          },
          acc: s.acc,
          setAcc: (e) => set({ acc: e.target.value }),
          emGo: once(() => {
            if (this.state.w.pkg) return;
            set({ w: R.start(), log: [...(this.state.log || []), { t: "Loaded the rehearsal example." }] });
            foc("hd1518");
          }),
          nxH: emp ? "Load the rehearsal example" : NOST ? N_.t : "Next step: " + low(N_.t),
          nxP: emp
            ? "No exit rehearsal has been started in this organisation. The button opens the page where you can load the example."
            : (may ? "" : "Only " + NM[need] + " can do this. ") +
              N_.p +
              (NOST ? " The button takes you to the page." : " The button only takes you there."),
          nxB: emp ? "Go to the start page" : NOST ? "Go to the page" : "Go to this step",
          stT:
            "The records were read at " +
            HM(SS.readAt) +
            " UTC, before the cutoff at " +
            HM(SS.cutoff) +
            ". " +
            R.RUNS.filter((r) => MS(r.at) > MS(SS.readAt))
              .map((r) => r.id)
              .join(", ") +
            " is missing." +
            EX +
            "the page with these old records.",
          rcT:
            "The export stopped in part " +
            RS_.next.no +
            " at 10:20 UTC, when the connection was lost. Parts 1 and 2 are complete. You can continue." +
            EX +
            "the step that continues it.",
          dnX: no ? "" : " This is an example. The button resets the demo and continues as J. Park.",
          dnB: no ? "Back to the page" : "See the page as J. Park",
          back: {
            next: () => {
              set({ tab: "primary" });
              foc(emp ? "em1518" : "nx1518");
            },
            empty: this.back({ w: R.empty() }, "em1518"),
            denied: no
              ? () => {
                  set({ tab: "primary" });
                  foc("dn1518");
                }
              : this.back({ who: "P" }, "dn1518"),
            stale: this.back({ w: R.stale() }, "hd1518"),
            rec: this.back({}, "nx1518"),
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
