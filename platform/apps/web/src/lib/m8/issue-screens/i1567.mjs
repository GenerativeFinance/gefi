// #1567 Official notice drawer and freshness: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const R = (() => {
  const ms = (t) => Date.parse(t),
    HOUR = 3600000,
    NY = "America/New_York",
    BX = "Europe/Brussels";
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
        : JSON.stringify(v ?? null);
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
  const no = (code) => {
    throw Object.assign(new Error(code), { code });
  };
  const NOW = ms("2026-12-15T11:00:00Z"),
    MAX_AGE = 24 * HOUR; // 24 hours: used in main's tests, a demo policy value here
  const MAX_ROWS = 5000,
    MAX_PAGES = 100; // [main]

  const fmts = {};
  const utcOf = (y, mo, ...r) => {
    return y > 99 ? Date.UTC(y, mo, ...r) : Date.UTC(y + 400, mo, ...r) - 146097 * 24 * HOUR;
  }; // Date.UTC reads years 0 to 99 as 1900 to 1999
  function wall(t, zone) {
    // local clock reading at instant t, written as if it were UTC
    const f =
      fmts[zone] ||
      (fmts[zone] = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      }));
    const p = {};
    for (const x of f.formatToParts(new Date(t))) p[x.type] = Number(x.value);
    return utcOf(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  const offset = (t, zone) => wall(t, zone) - t;
  const zoneOk = (z) => {
    try {
      wall(0, z);
      return true;
    } catch {
      return false;
    }
  };
  function sourceDate(text, zone) {
    const out = (instant, uncertainty) => ({ text: text ?? null, zone: zone ?? null, instant, uncertainty });
    if (text == null) return out(null, "date_missing");
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?)?$/.exec(text);
    if (!m) return out(null, "date_invalid");
    const [y, mo, d, h, mi, s] = m.slice(1, 7).map((x) => Number(x || 0)),
      local = utcOf(y, mo - 1, d, h, mi, s),
      c = new Date(local);
    const valid = y > 0 && c.getUTCMonth() === mo - 1 && c.getUTCDate() === d && h < 24 && mi < 60 && s < 60;
    if (m[4] === undefined) return out(null, valid ? "date_only" : "date_invalid");
    if (!valid) return out(null, "date_invalid");
    const off =
      m[7] === undefined
        ? null
        : m[7] === "Z"
          ? 0
          : (m[7][0] === "-" ? -1 : 1) * (Number(m[7].slice(1, 3)) * 60 + Number(m[7].slice(4))) * 60000;
    if (off !== null && Math.abs(off) >= 24 * HOUR) return out(null, "date_invalid");
    if (!zone) return off === null ? out(null, "timezone_missing") : out(local - off, null);
    if (!zoneOk(zone)) return out(null, "timezone_unknown");
    if (off !== null) return offset(local - off, zone) === off ? out(local - off, null) : out(null, "timezone_offset_conflict");
    const hits = [...new Set([-26, 26].map((k) => local - offset(local + k * HOUR, zone)))].filter((t) => wall(t, zone) === local);
    return hits.length === 1 ? out(hits[0], null) : out(null, hits.length ? "ambiguous_local_time" : "nonexistent_local_time");
  }

  const HOSTS = { us: "us-notices.example", eu: "eu-notices.example" }; // main allows only the official hosts of the two real sites
  const text = (v, code, need, limit = 240) =>
    v == null && !need ? null : typeof v === "string" && v.trim() && v.length <= limit ? v : no(code);
  const pick = (v, list, code) => (list.includes(v) ? v : no(code));
  const list = (v, code) =>
    v == null ? null : Array.isArray(v) && v.length <= 100 ? [...new Set(v.map((x) => text(x, code, true)))].sort() : no(code);
  function award(v) {
    if (v == null) return { currency: null, digits: null, min: null, max: null };
    const { currency = null, minorDigits: digits = null, minimumMinor: min = null, maximumMinor: max = null } = v;
    if (currency !== null && !/^[A-Z]{3}$/.test(currency)) no("award_currency");
    if (digits !== null && !(Number.isInteger(digits) && digits >= 0 && digits <= 4)) no("award_minor_digits");
    for (const a of [min, max]) if (a !== null && !(typeof a === "string" && /^(0|[1-9][0-9]{0,17})$/.test(a))) no("award_amount");
    if (min !== null && max !== null && BigInt(min) > BigInt(max)) no("award_range");
    return { currency, digits, min, max };
  }
  function project(feed, row) {
    pick(feed, Object.keys(HOSTS), "source");
    const url = text(row.canonicalUrl, "notice_url", true, 1500);
    if (!url.startsWith("https://" + HOSTS[feed] + "/") || /[\u0000-\u0020?#]/.test(url)) no("notice_url");
    const match = row.matchingBps ?? null;
    if (match !== null && !(Number.isInteger(match) && match >= 0 && match <= 10000)) no("matching_bps");
    const revisedAt = ms(row.revisedAt);
    if (!/(Z|[+-]\d{2}:\d{2})$/.test(row.revisedAt || "") || Number.isNaN(revisedAt)) no("revision_time");
    return {
      feed,
      id: text(row.id, "notice_id", true, 128),
      revision: text(row.revision, "notice_revision", true, 128),
      revisedAt,
      url,
      sponsor: text(row.sponsor, "sponsor"),
      kind: pick(row.opportunity, ["call", "tender"], "opportunity"),
      instrument: text(row.instrument, "instrument"),
      status: pick(row.status, ["forecast", "open", "closed", "withdrawn"], "notice_status"),
      geography: list(row.geography, "geography"),
      applicants: list(row.applicantTypes, "applicant_types"),
      match,
      award: award(row.award),
      opens: sourceDate(row.opens, row.sourceTimeZone),
      closes: sourceDate(row.closes, row.sourceTimeZone),
    };
  }

  const EMPTY = { history: {}, checked: {}, refreshes: {} };
  const same = (a, b) => canon(a) === canon(b);
  function apply(cat, feed, at, pages, complete) {
    pick(feed, Object.keys(HOSTS), "source");
    const prev = cat.refreshes[feed];
    if (prev && at < prev.at) no("refresh_out_of_order");
    const got = new Map();
    let n = 0;
    pages.forEach((page, i) => {
      if (i >= MAX_PAGES) no("refresh_limit");
      n += page.length;
      if (n > MAX_ROWS) no("refresh_limit");
      for (const row of page) {
        const x = project(feed, row);
        if (x.revisedAt > at) no("future_notice_revision");
        const key = feed + "|" + x.id,
          g = got.get(key) || new Map();
        got.set(key, g);
        if (g.has(x.revision) && !same(g.get(x.revision), x)) no("conflicting_notice_revision");
        g.set(x.revision, x);
      }
    });
    const history = { ...cat.history },
      checked = { ...cat.checked },
      exact = !!prev && at === prev.at;
    for (const [key, revs] of got) {
      const all = new Map((history[key] || []).map((x) => [x.revision, x]));
      for (const [r, x] of revs) {
        if (all.has(r) && !same(all.get(r), x)) no("conflicting_notice_revision");
        if (exact && !all.has(r)) no("conflicting_refresh");
        all.set(r, x);
      }
      const order = [...all.values()].sort((a, b) => a.revisedAt - b.revisedAt);
      if (new Set(order.map((x) => x.revisedAt)).size !== order.length) no("ambiguous_revision_order");
      history[key] = order;
      if (complete && revs.has(order.at(-1).revision)) {
        if (exact && checked[key] !== at) no("conflicting_refresh");
        checked[key] = at;
      }
    }
    if (exact) {
      const was = Object.keys(checked)
          .filter((k) => k.startsWith(feed + "|") && checked[k] === at)
          .sort(),
        is = [...got.keys()].filter((k) => complete && got.get(k).has(history[k].at(-1).revision)).sort();
      if (prev.complete !== complete || !same(was, is)) no("conflicting_refresh");
    }
    return {
      history,
      checked,
      refreshes: { ...cat.refreshes, [feed]: { at, lastSuccess: complete ? at : prev ? prev.lastSuccess : null, complete } },
    };
  }
  function state(cat, feed, id, now, maxAge = MAX_AGE) {
    const key = feed + "|" + id,
      h = cat.history[key],
      f = cat.refreshes[feed];
    if (!h || !h.length || !f) return "notice_missing";
    if (f.at > now) return "refresh_after_cutoff";
    const x = h.at(-1),
      c = cat.checked[key];
    if (x.kind !== "call") return "wrong_instrument";
    if (x.status !== "open") return x.status;
    if (!f.complete) return "refresh_incomplete";
    if (c === undefined || c !== f.lastSuccess || now - c > maxAge) return "notice_stale";
    if (x.opens.instant === null || x.closes.instant === null) return "uncertain_application_window";
    if (x.opens.instant >= x.closes.instant) return "invalid_application_window";
    return now < x.opens.instant ? "before_open" : now >= x.closes.instant ? "deadline_elapsed" : "current_open_notice";
  }
  function refresh(world, feed, at, pages, complete) {
    try {
      return {
        cat: apply(world.cat, feed, at, pages, complete),
        refused: { ...world.refused, [feed]: null },
        result: complete ? "complete" : "incomplete",
        got: { ...world.got, [feed]: { at, pages, complete, bad: false } },
      };
    } catch (e) {
      if (!e.code) throw e;
      return {
        cat: world.cat,
        refused: { ...world.refused, [feed]: { at, code: e.code } },
        result: "refused",
        got: { ...world.got, [feed]: { at, pages, complete, bad: true } },
      };
    }
  }
  function status(world, feed, id, now) {
    const s = state(world.cat, feed, id, now);
    return s === "current_open_notice" && world.refused[feed] ? "refresh_refused" : s;
  }
  const exportCheck = (world, feed, id, now) => {
    const s = status(world, feed, id, now);
    return { fresh: s === "current_open_notice", reason: s, allowedByPolicy: false, canExport: false };
  };

  const row = (feed, id, revision, revisedAt, x) => ({
    id,
    revision,
    revisedAt,
    canonicalUrl: `https://${HOSTS[feed]}/${id}`,
    opportunity: "call",
    instrument: "grant",
    ...x,
  });
  const usd = (min, max) => ({ currency: "USD", minorDigits: 2, minimumMinor: min, maximumMinor: max }),
    eur = (min, max) => ({ ...usd(min, max), currency: "EUR" });
  const TITLES = { "NTC-0912": "Applied Climate Data Call (demo)" }; // main keeps no title for a notice; the others go by id and issuer
  const TWO = ["Research body", "Small company"];
  const A = {
    sponsor: "Regional Resilience Fund (demo)",
    status: "open",
    geography: ["US"],
    applicantTypes: ["Research body"],
    matchingBps: null,
    award: usd("5000000", "15000000"),
    opens: "2026-11-03T09:00:00",
    closes: "2027-03-12T17:00:00",
    sourceTimeZone: NY,
  };
  const W = {
    sponsor: "Coastal Research Council (demo)",
    status: "open",
    geography: ["US"],
    applicantTypes: TWO,
    matchingBps: 0,
    award: usd("2000000", "6000000"),
    opens: "2026-11-09T09:00:00",
    closes: "2027-01-29T17:00:00",
    sourceTimeZone: NY,
  };
  const Z = {
    sponsor: "State Water Innovation Office (demo)",
    status: "open",
    geography: ["US"],
    applicantTypes: ["Small company"],
    matchingBps: null,
    award: usd(null, "7500000"),
    opens: "2026-11-16T09:00:00",
    closes: "2027-01-31T17:00:00",
    sourceTimeZone: null,
  };
  const E = {
    sponsor: "European Methods Programme (demo)",
    status: "open",
    geography: ["EEA"],
    applicantTypes: null,
    matchingBps: null,
    award: null,
    opens: "2026-12-01T09:00:00",
    sourceTimeZone: BX,
  };
  const ROW = {
    a1: row("us", "NTC-0912", "1", "2026-11-02T14:00:00Z", A),
    a2: row("us", "NTC-0912", "2", "2026-11-23T15:00:00Z", { ...A, applicantTypes: TWO }),
    a3: row("us", "NTC-0912", "3", "2026-12-07T15:00:00Z", { ...A, applicantTypes: TWO, matchingBps: 2000, closes: "2027-02-26T17:00:00" }),
    z1: row("us", "NTC-0930", "1", "2026-11-16T14:00:00Z", Z),
    w1: row("us", "NTC-0877", "1", "2026-11-09T14:00:00Z", W),
    w2: row("us", "NTC-0877", "2", "2026-12-09T14:00:00Z", { ...W, status: "withdrawn" }),
    t1: row("us", "NTC-0948", "1", "2026-11-20T14:00:00Z", {
      sponsor: "Port Services Authority (demo)",
      opportunity: "tender",
      instrument: "services contract",
      status: "open",
      geography: ["US"],
      applicantTypes: null,
      matchingBps: null,
      award: null,
      opens: "2026-11-20T09:00:00",
      closes: "2027-01-22T17:00:00",
      sourceTimeZone: NY,
    }),
    e1: row("eu", "NTC-0955", "1", "2026-11-24T09:00:00Z", {
      ...E,
      applicantTypes: ["Research body"],
      matchingBps: 0,
      award: eur("4000000", "8000000"),
      closes: "2027-04-13T17:00:00",
    }),
    d1: row("eu", "NTC-0941", "1", "2026-11-25T09:00:00Z", { ...E, sponsor: "Open Rivers Programme (demo)", closes: "2027-03-30" }),
    f1: row("eu", "NTC-0962", "1", "2026-11-26T09:00:00Z", { ...E, status: "forecast", opens: null, closes: "2027-09-15" }),
  };
  Object.assign(ROW, {
    // later steps, simulated only
    a4: { ...ROW.a3, revision: "4", revisedAt: "2026-12-15T20:00:00Z", award: usd("5000000", "5500000") },
    a3bad: { ...ROW.a3, award: usd("5000000", "14000000") },
    a3twin: { ...ROW.a3, revision: "3b", award: usd("5000000", "14000000") },
    z2: { ...ROW.z1, revision: "2", revisedAt: "2026-12-15T21:00:00Z", sourceTimeZone: NY },
    w3: { ...ROW.w1, revision: "3", revisedAt: "2026-12-15T19:00:00Z", closes: "2027-02-05T17:00:00" },
  });
  const pages = (s) => s.split(" ").map((k) => [ROW[k]]); // demo pages hold one record each
  const US9 = "a3 z1 w2 a3 t1 a1 w1 a2 t1",
    EU3 = "e1 d1 f1"; // 9 pages: 7 revisions of 4 notices, 2 repeats, older ones after newer ones
  const REFRESHES = [
    ["us", "2026-12-01T06:00:00Z", "a2 a1 z1 w1 t1"],
    ["eu", "2026-12-01T06:05:00Z", EU3],
    ["us", "2026-12-08T06:00:00Z", "a3 a2 z1 w1 t1"],
    ["us", "2026-12-10T06:00:00Z", "a3 z1 w2 t1"],
    ["us", "2026-12-15T06:00:00Z", US9],
    ["eu", "2026-12-15T06:05:00Z", EU3],
  ]; // daily; shown are the days that brought something new, and the last one
  const START = REFRESHES.reduce((w, [f, at, p]) => refresh(w, f, ms(at), pages(p), true), { cat: EMPTY, refused: {} });

  const JOB = { group: 3, spacing: 3, waits: [30, 60, 120], resumeWithin: 1800 };
  function read(feed, total, failing = {}, from = 1) {
    // failing: page -> how many tries fail
    const log = [];
    let t = 0,
      position = from - 1;
    for (let page = from; page <= total; page++) {
      for (let attempt = 1; ; attempt++) {
        const ok = attempt > (failing[page] || 0);
        log.push({ feed, page, group: Math.ceil(page / JOB.group), attempt, second: t, ok });
        if (ok) {
          position = page;
          break;
        }
        if (attempt > JOB.waits.length) return { complete: false, position, failedPage: page, seconds: t, log };
        t += JOB.waits[attempt - 1];
      }
      if (page < total) t += JOB.spacing;
    }
    return { complete: true, position, failedPage: null, seconds: t, log };
  }
  const canResume = (stopped, now) => now >= stopped && now - stopped <= JOB.resumeWithin * 1000; // later than that, start again at page 1
  const JOB_FIELDS = ["attempt", "feed", "page", "position"];
  const jobCheck = (job) => {
    const extra = Object.keys(job).filter((k) => !JOB_FIELDS.includes(k));
    return extra.length ? { ok: false, extra: extra.length } : { ok: true, extra: 0 };
  };

  const from9 = (n, swap = {}) =>
    pages(
      US9.split(" ")
        .slice(0, n)
        .map((k) => swap[k] || k)
        .join(" "),
    );
  const T = {
    half: ms("2026-12-15T10:55:00Z"),
    resume: ms("2026-12-15T11:05:00Z"),
    next: ms("2026-12-16T06:00:00Z"),
    last: ms("2027-02-26T06:00:00Z"),
  };
  const plus = (extra, drop = "") =>
    pages([...extra.split(" ").filter(Boolean), ...US9.split(" ").filter((k) => !drop.split(" ").includes(k))].join(" "));
  const CASES = {
    now: () => [START, NOW],
    incomplete: () => [refresh(START, "us", T.half, from9(4), false), NOW],
    outage: () => [refresh(START, "us", T.half, [], false), NOW],
    resumed: () => [refresh(CASES.incomplete()[0], "us", T.resume, from9(9), true), ms("2026-12-15T11:06:00Z")],
    absent: () => [refresh(START, "us", T.next, plus("", "a1 a2 a3"), true), T.next],
    old: () => [START, T.next + 1000],
    revision4: () => [refresh(START, "us", T.next, plus("a4"), true), T.next],
    lateOld: () => [refresh(START, "us", T.next, plus("a2", "a1 a3"), true), T.next],
    conflict: () => [refresh(START, "us", T.next, plus("a3bad", "a3"), true), T.next],
    sameTime: () => [refresh(START, "us", T.next, plus("a3twin"), true), T.next],
    zoneAdded: () => [refresh(START, "us", T.next, plus("z2"), true), T.next],
    reopened: () => [refresh(START, "us", T.next, plus("w3"), true), T.next],
    lastSecond: () => [
      refresh(refresh(START, "us", T.last, from9(9), true), "eu", T.last + 300000, pages(EU3), true),
      ms("2027-02-26T21:59:59Z"),
    ],
    deadline: () => [CASES.lastSecond()[0], ms("2027-02-26T22:00:00Z")],
  };

  const notices = (world) =>
    Object.values(world.cat.history)
      .map((h) => h.at(-1))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  const revisions = (world, feed, id) => world.cat.history[feed + "|" + id] || [];
  const GROUP = {
    current_open_notice: "current",
    forecast: "forecast",
    wrong_instrument: "tender",
    withdrawn: "withdrawn",
    closed: "closed",
    deadline_elapsed: "closed",
    before_open: "not_open_yet",
  };
  const counts = (world, now) => {
    const c = {};
    for (const x of notices(world)) {
      const g = GROUP[status(world, x.feed, x.id, now)] || "held";
      c[g] = (c[g] || 0) + 1;
    }
    return c;
  };
  const FIELDS = ["status", "opens", "closes", "match", "min", "max", "currency", "applicants", "geography", "instrument", "sponsor"];
  const value = (x, f) => (f === "min" || f === "max" || f === "currency" ? x.award[f] : x[f]);
  const zoneNew = (v, w) => !!v && !!w && !!v.text && v.text === w.text && v.zone === null && w.zone !== null,
    dayOf = (d) => ms(d.text.slice(0, 10) + "T00:00:00Z");
  function compare(a, b) {
    return FIELDS.map((f) => {
      const v = value(a, f),
        w = value(b, f),
        blank = (u) => u === null || (u && u.text === null);
      const eq = f === "closes" || f === "opens" ? v.text === w.text && v.zone === w.zone : same(v, w),
        r = {
          field: f,
          before: v,
          after: w,
          change: eq ? "same" : blank(v) || zoneNew(v, w) ? "stated" : blank(w) || zoneNew(w, v) ? "removed" : "changed",
        };
      if (f === "closes")
        r.days = v.instant === null || w.instant === null || v.zone !== w.zone ? null : (dayOf(w) - dayOf(v)) / (24 * HOUR);
      return r;
    });
  }
  const compared = (note, x) => !!note && note.id === x.id && note.revision === x.revision && note.fingerprint === fp(x);
  const RIGHTS = ["terms", "retention", "attribution", "reuse"];
  const feedGate = (checks) => {
    const open = RIGHTS.filter((k) => checks[k] !== "approved");
    return { open, on: false, ready: open.length === 0 };
  }; // [demo] never turned on here

  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    two = (n) => String(n).padStart(2, "0");
  const day = (t) => {
    const d = new Date(t);
    return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  };
  const clock = (t) => {
    const d = new Date(t);
    return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` + (d.getUTCSeconds() ? ":" + two(d.getUTCSeconds()) : "");
  };
  const utc = (t) => (t == null ? "UTC time not known" : `${day(t)}, ${clock(t)} UTC`);
  const zoneName = (z) =>
    z === NY ? "New York time" : z === BX ? "Brussels time" : z ? "time zone not recognised" : "time zone not given";
  const issuer = (d) => {
    if (d.text === null) return "Not given";
    const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(d.text),
      base = day(ms(m[1] + "T00:00:00Z"));
    return m[2] ? `${base}, ${m[2]} ${zoneName(d.zone)}` : `${base}, no time given`;
  };
  const money = (m, cur) =>
    m === null
      ? "Not stated"
      : `${cur || "Currency not stated"} ${(BigInt(m) / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ",")}` +
        (m.length > 1 && m.slice(-2) !== "00" ? "." + m.slice(-2) : "");
  const range = (a) =>
    a.min === null && a.max === null
      ? "Not stated"
      : a.min === null
        ? `Up to ${money(a.max, a.currency)}, minimum not stated`
        : a.max === null
          ? `From ${money(a.min, a.currency)}, maximum not stated`
          : `${money(a.min, a.currency)} to ${money(a.max, a.currency).replace(a.currency + " ", "")}`;
  const pct = (b) => (b === null ? "Not stated" : b === 0 ? "None required" : `${b / 100}% of the amount requested`);
  const left = (t, now) => {
    const h = Math.floor((t - now) / HOUR);
    return h < 0 ? null : { days: Math.floor(h / 24), hours: h % 24 };
  };
  const WORDS = {
    current_open_notice: "Current and open",
    refresh_incomplete: "On hold: the last refresh did not finish",
    notice_stale: "On hold: not confirmed by the last complete refresh in the past 24 hours",
    refresh_refused: "On hold: the last refresh was refused",
    uncertain_application_window: "On hold: the closing time is not certain",
    invalid_application_window: "On hold: it opens after it closes",
    before_open: "Not open yet",
    deadline_elapsed: "Closed: the deadline has passed",
    forecast: "Forecast: not open for applications",
    wrong_instrument: "Tender: not a call for grant proposals",
    withdrawn: "Withdrawn by the issuer",
    closed: "Closed by the issuer",
    notice_missing: "No such notice here",
    refresh_after_cutoff: "The refresh is later than the time checked",
  };
  const DATE_WORDS = {
    date_missing: "No date given",
    date_only: "Only a date is given, no time",
    timezone_missing: "No time zone given",
    timezone_unknown: "Time zone not recognised",
    timezone_offset_conflict: "The offset and the time zone disagree",
    ambiguous_local_time: "This time happens twice, because clocks go back",
    nonexistent_local_time: "This time does not exist, because clocks go forward",
    date_invalid: "Not a valid date",
  };
  const REFUSED = {
    conflicting_notice_revision: "The same revision number came with different content",
    ambiguous_revision_order: "Two revisions have the same issue time, so their order is not known",
    conflicting_refresh: "A second, different refresh has the same time",
    refresh_out_of_order: "This refresh is older than the last one",
    refresh_limit: "The refresh is larger than the limit",
    future_notice_revision: "A revision is dated after the refresh",
    notice_url: "The notice address is not on the official site",
  };
  return {
    NY,
    BX,
    NOW,
    MAX_AGE,
    HOUR,
    ms,
    fp,
    canon,
    wall,
    sourceDate,
    project,
    EMPTY,
    apply,
    state,
    refresh,
    status,
    exportCheck,
    ROW,
    pages,
    US9,
    EU3,
    TITLES,
    REFRESHES,
    START,
    JOB,
    read,
    canResume,
    jobCheck,
    CASES,
    T,
    notices,
    revisions,
    counts,
    compare,
    compared,
    feedGate,
    RIGHTS,
    day,
    utc,
    issuer,
    money,
    range,
    pct,
    left,
    zoneName,
    WORDS,
    DATE_WORDS,
    REFUSED,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v })),
  PPL = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", JP: "J. Park" },
  FEED = { us: "US notice source (demo)", eu: "EU notice source (demo)" };
const RED = "var(--bad)",
  AMB = "var(--wa)",
  GRN = "var(--ok)",
  MUT = "var(--mu)",
  AC_ = "var(--prit)",
  POLEND = R.ms("2027-04-01T04:00:00Z"),
  TOTAL = 9;
const LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  PL = (n, o, t) => n + " " + (n === 1 ? o : t),
  NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"],
  low = (t) => t.charAt(0).toLowerCase() + t.slice(1),
  up = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const dur = (x) => {
  const q = Math.floor(x / 1000),
    h = Math.floor(q / 3600),
    mi = Math.floor((q % 3600) / 60),
    se = q % 60,
    a = [h ? PL(h, "hour", "hours") : "", mi ? PL(mi, "minute", "minutes") : "", se ? PL(se, "second", "seconds") : ""].filter(Boolean);
  return a.length ? LST(a) : "";
};
const ISS = (d) => R.issuer(d).replace(/(\d\d:\d\d) (time zone)/, "$1, $2"),
  WROTE = (d) => {
    const t = R.issuer(d);
    return d.text === null
      ? "The issuer gave no date."
      : d.uncertainty === "date_only"
        ? "The issuer wrote “" + t.split(",")[0] + "” and gave no time."
        : d.uncertainty === "timezone_missing"
          ? "The issuer wrote “" + t.replace(" time zone not given", "") + "” and gave no time zone."
          : "The issuer wrote “" + t + "”.";
  };
const ago = (x) => (dur(x) ? dur(x) + " ago" : "just now"),
  tm = (t) => R.utc(t).split(", ")[1];
// two more demo steps next to the tested cases
R.CASES.noeu = () => [
  R.REFRESHES.filter((r) => r[0] === "us").reduce((w, [f, at, q]) => R.refresh(w, f, R.ms(at), R.pages(q), true), {
    cat: R.EMPTY,
    refused: {},
  }),
  R.NOW,
];
const LATER = R.ms("2026-12-16T07:00:00Z"),
  FIXES = ["absent", "old", "lateOld", "conflict", "sameTime"];
const memo = {},
  world = (cs, fr) => {
    const key = cs + "|" + (cs === "cleared" || cs === "resumed" ? fr : "");
    if (memo[key]) return memo[key];
    let r;
    if (cs === "cleared") {
      const w = R.CASES[FIXES.includes(fr) ? fr : "conflict"]()[0];
      r = [R.refresh(R.refresh(w, "eu", R.ms("2026-12-16T06:05:00Z"), R.pages(R.EU3), true), "us", LATER, R.pages(R.US9), true), LATER];
    } else if (cs === "resumed" && fr === "outage")
      r = [R.refresh(R.CASES.outage()[0], "us", R.T.resume, R.pages(R.US9), true), R.ms("2026-12-15T11:06:00Z")];
    else r = R.CASES[cs]();
    return (memo[key] = r);
  };
const STOP = (k) => R.read("us", TOTAL, k === "outage" ? { 1: 9 } : { 5: 9 }),
  stopAt = (k) => R.T.half + STOP(k).seconds * 1000;
const newest = (w, id) => R.notices(w).find((x) => x.id === id) || null,
  revsOf = (w, x) => R.revisions(w, x.feed, x.id);
const FN = {
  status: "Status",
  opens: "Opens",
  closes: "Closes",
  match: "Co-financing",
  min: "Award minimum",
  max: "Award maximum",
  currency: "Currency",
  applicants: "Who may apply",
  geography: "Place",
  instrument: "Type of funding",
  sponsor: "Issuer",
};
const STW = { open: "Open", withdrawn: "Withdrawn by the issuer", forecast: "Forecast, not open", closed: "Closed by the issuer" };
const val = (x, f) =>
  f === "status"
    ? STW[x.status]
    : f === "opens" || f === "closes"
      ? ISS(x[f])
      : f === "match"
        ? R.pct(x.match)
        : f === "min" || f === "max"
          ? R.money(x.award[f], x.award.currency)
          : f === "currency"
            ? x.award.currency || "Not stated"
            : f === "applicants" || f === "geography"
              ? x[f]
                ? x[f].join(", ")
                : "Not stated"
              : f === "instrument"
                ? up(x.instrument || "Not stated")
                : x.sponsor || "Not stated";
const missing = (x) => {
  const a = [];
  if (x.award.min === null && x.award.max === null) a.push("award range");
  else {
    if (x.award.min === null) a.push("award minimum");
    if (x.award.max === null) a.push("award maximum");
  }
  if (x.match === null) a.push("co-financing");
  if (!x.applicants) a.push("who may apply");
  if (x.opens.text === null) a.push("opening date");
  return a;
};
// what one changed field means, once for the table and once for the sentence
const chWord = (r, a, b) => {
  const v = r.before,
    w = r.after;
  if (r.change === "same") return "Same";
  if (r.field === "closes" && r.days) return PL(Math.abs(r.days), "day", "days") + (r.days < 0 ? " earlier" : " later");
  if (r.field === "status") return w === "withdrawn" ? "Withdrawn" : v === "withdrawn" && w === "open" ? "Reopened" : "Changed";
  if ((r.field === "opens" || r.field === "closes") && r.change === "stated")
    return v.text === null ? "Date given for the first time" : "Time zone stated for the first time";
  if (r.change === "stated") return "Stated for the first time";
  if (r.change === "removed") return "No longer stated";
  if (r.field === "min" || r.field === "max") {
    const d = BigInt(w) - BigInt(v);
    return R.money(String(d < 0n ? -d : d), b.award.currency) + (d < 0n ? " lower" : " higher");
  }
  if (r.field === "applicants") {
    const pl = w.filter((q) => !v.includes(q)),
      mi = v.filter((q) => !w.includes(q));
    return [pl.length ? LST(pl) + " added" : "", mi.length ? LST(mi) + " removed" : ""].filter(Boolean).join(", ");
  }
  return "Changed";
};
const chSay = (r, a, b) => {
  const t = chWord(r, a, b);
  if (r.field === "closes" && r.days) return "closes " + t;
  if (r.field === "match" && r.change === "stated")
    return r.after
      ? "asks for co-financing of " + R.pct(r.after) + ", which was not stated before"
      : "says that no co-financing is required, which was not stated before";
  if (r.field === "status") return t === "Withdrawn" ? "withdraws the call" : t === "Reopened" ? "reopens the call" : "changes the status";
  if (r.field === "opens" || r.field === "closes")
    return r.change === "stated"
      ? "gives a time zone for the " + (r.field === "opens" ? "opening" : "closing") + " time"
      : "changes when it " + FN[r.field].toLowerCase();
  if (r.field === "min" || r.field === "max") return "sets the " + FN[r.field].toLowerCase() + " " + t + ", at " + val(b, r.field);
  if (r.field === "applicants") return "changes who may apply (" + low(t) + ")";
  return "changes the " + FN[r.field].toLowerCase();
};
const chText = (a, b) => {
  const q = R.compare(a, b),
    c = q.filter((r) => r.change !== "same"),
    n = q.length - c.length;
  return c.length
    ? "Revision " +
        b.revision +
        " " +
        LST(c.map((r) => chSay(r, a, b))).replace("not stated before and", "not stated before, and") +
        ". " +
        (n === 1 ? "The other compared field is" : "The other " + NUM[n] + " compared fields are") +
        " the same."
    : "No compared field changed.";
};
const seenAt = (w, x) => {
  const h = R.REFRESHES.find(([f, , q]) => f === x.feed && R.pages(q).some(([r]) => r.id === x.id && r.revision === x.revision));
  return h ? R.ms(h[1]) : w.got[x.feed].at;
};
// an uncertain date is over only when it has passed in the last time zone on earth, 12 hours behind UTC; a date without a time runs to the end of its day
const gone = (d, now) => {
  const m = d.instant === null && d.uncertainty !== "date_invalid" && /^(\d{4}-\d\d-\d\d)(T\d\d:\d\d(?::\d\d)?)?/.exec(d.text || "");
  return !!m && now >= R.ms(m[1] + (m[2] || "T00:00") + "Z") + (m[2] ? 12 : 36) * R.HOUR;
};
const GONE = "The written date has passed in every time zone.";
// THE answer for one notice; headline, lock 1, KPI, list, drawer and texts read it
const judge = (w, x, now) => {
  const st = R.status(w, x.feed, x.id, now),
    f = w.cat.refreshes[x.feed],
    c = w.cat.checked[x.feed + "|" + x.id],
    rf = w.refused[x.feed],
    nm = x.id + " revision " + x.revision,
    L = f.lastSuccess,
    late = c !== L || now - L > R.MAX_AGE,
    all = R.revisions(w, x.feed, x.id);
  const T = {
    current_open_notice: () => [
      "Yes. " + nm + " is current and open.",
      "The " + FEED[x.feed].replace(" (demo)", "") + " confirmed it on " + R.utc(c) + ", " + ago(now - c) + ".",
    ],
    refresh_incomplete: () => [
      "Not now. The last refresh did not finish, so " + nm + " is not confirmed.",
      "It is not cancelled. The last complete refresh is still the one of " + R.utc(L) + ".",
    ],
    refresh_refused: () => [
      "Not now. The last refresh was refused, so " + nm + " is not confirmed.",
      (R.REFUSED[rf && rf.code] || "One record is not valid") + ". Nothing from that refresh was kept.",
    ],
    notice_stale: () =>
      c !== L
        ? [
            "Not now. The last complete refresh did not confirm " + nm + ".",
            "The refresh of " + R.utc(L) + " did not include this revision. That does not mean the call is withdrawn.",
          ]
        : [
            "Not now. " + nm + " was last confirmed more than 24 hours ago.",
            "The last complete refresh was on " + R.utc(L) + ", " + ago(now - L) + ". The demo limit is 24 hours.",
          ],
    uncertain_application_window: () => [
      "No. The closing time of " + x.id + " is not certain.",
      x.closes.instant === null ? WROTE(x.closes) + " So no UTC time can be given." : "Its opening time is not certain. " + WROTE(x.opens),
    ],
    withdrawn: () => [
      "No. The issuer withdrew " + x.id + " on " + R.day(x.revisedAt) + ".",
      "The withdrawal is the issuer’s own revision " +
        x.revision +
        ". " +
        (all.length === 2 ? "Both" : "All " + NUM[all.length]) +
        " revisions stay readable.",
    ],
    forecast: () => [
      "No. " + x.id + " is a forecast, not an open call.",
      "The issuer has announced it. It takes no applications yet, and its dates can still change.",
    ],
    wrong_instrument: () => [
      "No. " + x.id + " is a tender, not a call for grant proposals.",
      "It buys a service. It is kept apart, so it is never counted as a grant.",
    ],
    deadline_elapsed: () => [
      "No. " + x.id + " closed on " + R.utc(x.closes.instant) + ".",
      "The deadline has passed. The notice and its history stay readable.",
    ],
    closed: () => ["No. The issuer closed " + x.id + ".", "Its history stays readable."],
    before_open: () => ["Not yet. " + x.id + " opens later.", "It opens on " + ISS(x.opens) + "."],
  };
  const [h, why] = (T[st] || (() => ["No. " + R.WORDS[st] + ".", ""]))(),
    ok = st === "current_open_notice",
    also = [];
  if (st !== "refresh_incomplete" && !f.complete)
    also.push("The last refresh of this source did not finish, so a later change may be missing.");
  if (st !== "refresh_refused" && rf) also.push("The last refresh of this source was refused, so a later change may be missing.");
  if (!["refresh_incomplete", "notice_stale", "current_open_notice", "refresh_refused"].includes(st) && late)
    also.push("It was not confirmed in the past 24 hours.");
  if (st !== "uncertain_application_window" && x.status !== "withdrawn" && x.closes.instant === null)
    also.push("Its closing time is not certain either: " + low(R.DATE_WORDS[x.closes.uncertainty]) + ".");
  const over = x.kind === "call" && x.status === "open" && gone(x.closes, now);
  if (over) also.push(GONE + " The call takes no applications on any reading.");
  return {
    st,
    ok,
    h,
    why,
    also,
    over,
    left: c !== L,
    unc: !f.complete || !!rf || late,
    held: !ok && !["forecast", "wrong_instrument", "withdrawn", "closed", "deadline_elapsed", "before_open"].includes(st),
  };
};
const ANS = (j) =>
  j.st !== "notice_stale"
    ? R.WORDS[j.st]
    : j.left
      ? "On hold: missing from the last complete refresh"
      : "On hold: last confirmed more than 24 hours ago";
const colOf = (j) => (j.ok ? GRN : j.held ? AMB : MUT);
const leftText = (t, now) => {
  const l = R.left(t, now);
  return !l || t <= now
    ? "passed"
    : l.days || l.hours
      ? LST([l.days ? PL(l.days, "day", "days") : "", l.hours ? PL(l.hours, "hour", "hours") : ""].filter(Boolean)) + " left"
      : "less than 1 hour left";
};
// what can end an uncertain closing time; the headline and the drawer read it
const ENDS = (j) =>
  j.over ? "Only a new revision with a later date could open this call again." : "Only a new revision with a certain time ends this hold.";
const next = (w, x, j, read) => {
  const sh = { "NTC-0912": "3", "NTC-0955": "1" }[x.id];
  if (j.ok && x.id === "NTC-0955" && x.revision === sh)
    return "Whether it fits is a separate question. Shortlist SHL-0003 in #1569 already checked revision 1: the call admits research bodies only, and PRJ-023 belongs to a for-profit company, so it does not fit. Next: look at another call for PRJ-023.";
  if (j.over && j.st === "uncertain_application_window") return "Next: look for another call. " + ENDS(j);
  if (j.ok)
    return (
      (read ? "Next: compare it" : "Next: read it, then compare it") +
      " with the project’s need in #1569. " +
      (!sh
        ? ""
        : x.revision === sh
          ? "Shortlist SHL-0003 there already uses revision " + sh + "."
          : "Shortlist SHL-0003 there was checked against revision " + sh + ", so that check no longer counts.")
    );
  return (
    {
      refresh_incomplete: "Next: wait for a complete refresh. Do not plan on this date or amount until then.",
      refresh_refused: "Next: wait for a refresh that is accepted. Do not plan on this date or amount until then.",
      notice_stale: "Next: wait for a complete refresh that confirms it again. Do not plan on this date or amount until then.",
      uncertain_application_window: "Next: wait for the issuer. " + ENDS(j),
      withdrawn: "Next: do not plan on this call. If the issuer reopens it, a new revision shows it here.",
      forecast: "Next: nothing yet. It moves to the open calls when the issuer opens it.",
      wrong_instrument: "Next: leave it out of the funding plan.",
      deadline_elapsed: "Next: look for another call.",
    }[j.st] || ""
  );
};
const GRP = {
    current_open_notice: "current",
    withdrawn: "withdrawn",
    forecast: "forecast",
    wrong_instrument: "tender",
    deadline_elapsed: "closed",
    closed: "closed",
  },
  GN = [
    ["all", "All"],
    ["current", "Current"],
    ["held", "On hold"],
    ["forecast", "Forecast"],
    ["tender", "Tender"],
    ["withdrawn", "Withdrawn"],
    ["closed", "Closed"],
  ],
  ORD = ["current", "held", "withdrawn", "forecast", "tender", "closed"];
const NOTE = (w, x, by, at) => ({ by, at, id: x.id, revision: x.revision, fingerprint: R.fp(x) });
// what a refresh brought, page by page
const strip = (w) => {
  const g = w.got.us,
    out = [],
    seen = {},
    now0 = w.cat.history;
  let rep = 0,
    late = 0;
  const ids = new Set(),
    top = {};
  g.pages.forEach((pg, i) =>
    pg.forEach((r) => {
      const k = r.id + "|" + r.revision,
        old = (R.START.cat.history["us|" + r.id] || []).find((y) => y.revision === r.revision),
        x = R.project("us", r),
        hist = now0["us|" + r.id] || [],
        nw = hist[hist.length - 1];
      let t = "Already known",
        c = MUT;
      ids.add(r.id);
      if (seen[k]) {
        t = "The same record again";
        rep++;
      } else {
        if (top[r.id] > x.revisedAt) late++;
        top[r.id] = Math.max(top[r.id] || 0, x.revisedAt);
        if (old && R.canon(old) !== R.canon(x)) {
          t = "Same number, other content";
          c = RED;
        } else if (!old && g.bad) {
          t = "Same issue time as revision " + hist.find((y) => y.revisedAt === x.revisedAt).revision;
          c = RED;
        } else if (!old) {
          t = "New";
          c = GRN;
        } else if (nw && nw.revision !== r.revision) t = "Older revision, kept in order";
      }
      seen[k] = 1;
      out.push({ p: "Page " + (i + 1) + ", " + r.id, r: "Revision " + r.revision, s: t, c, b: "solid " + (c === RED ? RED : "var(--ln)") });
    }),
  );
  const recs = out.length;
  if (!g.complete)
    for (let i = g.pages.length + 1; i <= TOTAL; i++) {
      const bad = i === g.pages.length + 1;
      out.push({
        p: "Page " + i,
        r: bad ? "Failed" : "Not read",
        s: bad ? "4 tries, on the failed-pages list" : "Nothing is known about it",
        c: bad ? RED : MUT,
        b: "dashed " + (bad ? RED : "var(--control-border)"),
      });
    }
  return { out, recs, rep, late, revs: Object.keys(seen).length, ids: ids.size, at: g.at, g };
};
const story = (cs, fr, w, now, z) => {
  const st = STOP(cs),
    hh = (t) => tm(t),
    n9 = newest(w, "NTC-0912");
  return {
    now: () => [
      "Nothing new arrived. Repeats and late pages changed nothing.",
      "The US refresh brought " +
        PL(z.recs, "record", "records") +
        ": " +
        z.revs +
        " different revisions of " +
        z.ids +
        " notices and " +
        PL(z.rep, "repeat", "repeats") +
        ". " +
        up(NUM[z.late]) +
        " older revisions came after newer ones. Order follows the time the issuer published, not the time of arrival. NTC-0877 is withdrawn because the issuer published a revision that says so.",
    ],
    incomplete: () => [
      "The refresh stopped after page " + st.position + " of " + TOTAL + ". No call was cancelled.",
      "It started at " +
        hh(R.T.half) +
        " and stopped at " +
        hh(stopAt(cs)) +
        ", after four tries on page " +
        st.failedPage +
        ". Every open call of the US source is on hold, also those already read. The last complete refresh is still the one of " +
        hh(w.cat.refreshes.us.lastSuccess) +
        ".",
    ],
    outage: () => [
      "The source did not answer. No call was cancelled.",
      "It started at " +
        hh(R.T.half) +
        " and stopped at " +
        hh(stopAt(cs)) +
        ", after four tries on page 1. No page was read. The stored revisions are kept, but every open call of the US source is on hold.",
    ],
    resumed: () => {
      const o = fr === "outage",
        r = R.read("us", TOTAL, {}, o ? 1 : 5);
      return [
        "The refresh finished. The hold ended.",
        (o
          ? "No page had been read, so it started again at page 1: "
          : "It continued at page 5, " + dur(R.T.resume - stopAt("incomplete")) + " after the stop: ") +
          r.log.length +
          " requests in " +
          r.seconds +
          " seconds. The refresh is dated " +
          hh(w.cat.refreshes.us.lastSuccess) +
          (o ? "." : ", although pages 1 to 4 were read from " + hh(R.T.half) + "."),
      ];
    },
    absent: () => [
      "NTC-0912 is missing from a complete refresh. It is on hold, not withdrawn.",
      "The source gave no reason. Revisions 1 to " + n9.revision + " are kept. A later refresh that includes it ends the hold.",
    ],
    old: () => [
      "The last refresh is too old by " + dur(now - w.cat.refreshes.us.lastSuccess - R.MAX_AGE) + ".",
      "A notice confirmed exactly 24 hours ago still passes. After that, every open call of the US source is on hold until the next complete refresh.",
    ],
    revision4: () => [
      "Revision 4 replaces revision 3. A note on revision 3 no longer counts.",
      chText(...revsOf(w, n9).slice(-2)) + " Revision 3 stays readable.",
    ],
    lateOld: () => [
      "An old revision arrived. Revision " + n9.revision + " stays the newest.",
      "The refresh brought revision 2 of NTC-0912, but not revision " +
        n9.revision +
        ". The history does not change, and NTC-0912 is on hold until revision " +
        n9.revision +
        " or a newer one is confirmed.",
    ],
    conflict: () => [
      "Refused. Revision 3 came again with other content.",
      "The new copy gives a maximum of " +
        R.money(R.ROW.a3bad.award.maximumMinor, "USD") +
        ", the stored one " +
        R.money(n9.award.max, "USD") +
        ". GeFi cannot tell which is right, so nothing from this refresh was kept.",
    ],
    sameTime: () => [
      "Refused. Two revisions carry the same issue time.",
      "“Revision 3b” has the same issue time as revision 3, " +
        R.utc(n9.revisedAt) +
        ". Their order is not known, so nothing from this refresh was kept.",
    ],
    zoneAdded: () => {
      const q = newest(w, "NTC-0930");
      return [
        "NTC-0930 now has a certain closing time.",
        "The issuer published revision " +
          q.revision +
          " with a time zone. It closes on " +
          ISS(q.closes) +
          ", which is " +
          R.utc(q.closes.instant) +
          ". The hold ended.",
      ];
    },
    reopened: () => {
      const q = newest(w, "NTC-0877");
      return [
        "The issuer reopened NTC-0877.",
        "Revision " + q.revision + " opens the call again until " + ISS(q.closes) + ". The withdrawal, revision 2, stays in the history.",
      ];
    },
    cleared: () => [
      "A good refresh was accepted. The hold ended.",
      "The refresh of " +
        R.utc(w.cat.refreshes.us.lastSuccess) +
        " is complete and includes revision " +
        n9.revision +
        " of NTC-0912. The EU source had its daily refresh at 06:05 UTC.",
    ],
    noeu: () => ["No notices have been read from the EU source yet.", "That does not mean it has none. The US source is not affected."],
    lastSecond: () => [
      "NTC-0912 is still open for one second.",
      "It closes at " + R.utc(n9.closes.instant) + ". Both sources were refreshed that morning.",
    ],
    deadline: () => [
      "NTC-0912 is closed from this second.",
      "At the exact closing time the answer changes from open to closed, although the refresh of that morning still counts.",
    ],
  }[cs]();
};
const TITLE = {
  incomplete: "the refresh stops after page 4 of 9",
  outage: "the source does not answer",
  resumed: "the stopped refresh is continued and finishes",
  absent: "a complete refresh leaves out NTC-0912",
  old: "no new refresh for more than 24 hours",
  revision4: "the issuer publishes revision 4 of NTC-0912",
  lateOld: "only the old revision 2 of NTC-0912 arrives",
  conflict: "revision 3 comes again with another maximum",
  sameTime: "two revisions carry the same issue time",
  zoneAdded: "the issuer adds a time zone to NTC-0930",
  reopened: "the issuer reopens NTC-0877",
  cleared: "a good refresh follows a problem",
  noeu: "the EU source has not been read yet",
  lastSecond: "one second before NTC-0912 closes",
  deadline: "the moment NTC-0912 closes",
};
// dates typed by hand: 14 Mar 2027, 02:30 or 2027-03-14 02:30, with or without a time or an offset
const MN = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"],
  p2 = (v) => String(v).padStart(2, "0");
const isoOf = (t) => {
  t = String(t || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!t) return null;
  const T_ = "(?:(?:T|,? )(\\d{1,2}):(\\d{2})(?::(\\d{2}))?\\s?(Z|UTC|[+-]\\d{2}:\\d{2})?)?$";
  let q = new RegExp("^(\\d{4})-(\\d{1,2})-(\\d{1,2})" + T_, "i").exec(t),
    y,
    mo,
    d;
  if (q) [y, mo, d] = q.slice(1, 4);
  else {
    q = new RegExp("^(\\d{1,2}) ([a-z]{3,9})\\.? (\\d{4})" + T_, "i").exec(t);
    if (!q) return t;
    const i = MN.indexOf(q[2].slice(0, 3).toLowerCase());
    if (
      i < 0 ||
      !"january february march april may june july august september october november december".split(" ")[i].startsWith(q[2].toLowerCase())
    )
      return t;
    d = q[1];
    mo = i + 1;
    y = q[3];
  }
  return (
    y +
    "-" +
    p2(mo) +
    "-" +
    p2(d) +
    (q[4] === undefined
      ? ""
      : "T" + p2(q[4]) + ":" + q[5] + (q[6] ? ":" + q[6] : "") + (q[7] ? (/^(z|utc)$/i.test(q[7]) ? "Z" : q[7]) : ""))
  );
};
// a typed date the screen can read; bad says what is wrong with it
const typed = (t) => {
  const iso = isoOf(t),
    y = /^(\d{4})-\d\d-\d\d(?:T|$)/.exec(iso || ""),
    o = /T.*[+-](\d\d):(\d\d)$/.exec(iso || ""),
    bad =
      iso === null
        ? ""
        : y && (+y[1] < 2000 || +y[1] > 2100)
          ? "The year must be from 2000 to 2100."
          : o && (+o[2] > 59 || +o[1] * 60 + +o[2] > 840)
            ? "The offset from UTC must be at most 14 hours, with minutes from 00 to 59."
            : R.sourceDate(iso, null).uncertainty === "date_invalid"
              ? "Not a valid date. Write it as 14 Mar 2027, 02:30 or 2027-03-14 02:30. A date without a time is also read."
              : "";
  return { iso, bad };
};
const ZN = { NY: R.NY, BX: R.BX, no: null, xx: "No/Such_Zone" };
const twice = (t, z) => {
  const l = R.ms(t + "Z");
  return [
    ...new Set(
      [-26, 26].map((k) => {
        const u = l + k * R.HOUR;
        return l - (R.wall(u, z) - u);
      }),
    ),
  ].sort((a, b) => a - b);
};
const dateSay = (t, z) => {
  const d = R.sourceDate(t, z);
  return d.instant !== null ? R.utc(d.instant) : R.DATE_WORDS[d.uncertainty];
};
const CLK = [
  ["2027-03-12T17:00:00", R.NY],
  ["2027-03-15T17:00:00", R.NY],
  ["2027-03-14T02:30:00", R.NY],
  ["2027-11-07T01:30:00", R.NY],
  ["2027-03-26T17:00:00", R.BX],
  ["2027-03-29T17:00:00", R.BX],
  ["2027-03-28T02:30:00", R.BX],
  ["2027-10-31T02:30:00", R.BX],
];
const RUNS = { ok: [{}], two: [{ 5: 2 }], four: [{ 5: 9 }], out: [{ 1: 9 }], cont: [{}, 5] };
const BADW = {
  notice_url: "the address is not a plain address on the source’s own site",
  award_range: "the minimum is above the maximum",
  award_amount: "an award must be a whole number of cents, not negative",
  matching_bps: "co-financing must be between 0% and 100%",
  future_notice_revision: "the revision is dated after the refresh",
  refresh_out_of_order: "it is older than the last refresh",
};
const badTest = (k) => {
  const usd_ = (a, b) => ({ currency: "USD", minorDigits: 2, minimumMinor: a, maximumMinor: b });
  if (k === "job" || k === "jobx") {
    const r = R.jobCheck(
      k === "job" ? { feed: "us", page: 5, attempt: 1, position: 4 } : { feed: "us", page: 5, projectId: "x", searchWords: "x", key: "x" },
    );
    return r.ok
      ? ["Accepted.", "A job may carry these four fields and nothing else."]
      : [
          "Refused. " + PL(r.extra, "field is", "fields are") + " not allowed.",
          "The job does not run. Its content is not repeated here or in any log.",
        ];
  }
  if (k === "app") {
    const r = R.project("us", { ...R.ROW.a3, applicantProfile: "x" }),
      kept = Object.keys(r).includes("applicantProfile");
    return kept
      ? ["Accepted.", ""]
      : ["The extra field is dropped.", "The notice is kept without it. Only the listed public fields are read."];
  }
  const X = {
    url: { canonicalUrl: R.ROW.a3.canonicalUrl + "?project=1" },
    site: { canonicalUrl: "https://other.example/x" },
    rng: { award: usd_("200", "100") },
    neg: { award: usd_("-1", null) },
    dec: { award: usd_(null, "1.5") },
    bps: { matchingBps: 10001 },
    fut: { revision: "9", revisedAt: "2027-01-01T00:00:00Z" },
  }[k];
  const w =
      k === "dup"
        ? R.refresh(R.START, "us", R.START.cat.refreshes.us.at, R.pages(R.US9), true)
        : k === "older"
          ? R.refresh(R.START, "us", R.ms("2026-12-14T06:00:00Z"), R.pages(R.US9), true)
          : R.refresh(R.START, "us", R.T.next, [[{ ...R.ROW.a3, ...X }]], true),
    bad = w.refused.us;
  return bad
    ? [
        "Refused: " + (BADW[bad.code] || "one record is not valid") + ".",
        "Nothing from that refresh is kept. One bad record refuses the whole refresh.",
      ]
    : [
        R.canon(w.cat) === R.canon(R.START.cat) ? "Accepted. Nothing changed." : "Accepted.",
        "The same refresh can be sent again without counting anything twice.",
      ];
};

const START = () => ({
  who: "RL",
  cs: "now",
  fr: "",
  sid: "NTC-0912",
  dr: true,
  fl: "all",
  cp: "",
  same: false,
  ho: "",
  notes: [],
  ck: false,
  pg: null,
  rj: false,
  rc: false,
  dt: "14 Mar 2027, 02:30",
  dz: "NY",
  li: false,
  rd: "four",
  bd: "jobx",
  log: [],
});
const narrowNow = (b) => !!b.narrow;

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

    const ok = s.who !== "JP",
      [w, now] = world(s.cs, s.fr),
      x = newest(w, s.sid) || newest(w, "NTC-0912"),
      sid = x.id,
      lostT = (id, w2) => (newest(w2, id) ? "" : " " + id + " is not in the list at this moment, so NTC-0912 is shown instead."),
      hist = revsOf(w, x),
      j = judge(w, x, now),
      f = w.cat.refreshes[x.feed],
      rf = w.refused[x.feed],
      n_ = (N) => N + "1567";
    const mine = s.notes.filter((q) => q.id === sid),
      meRead = mine.some((q) => q.by === s.who && R.compared(q, x));
    const toCase = (cs, fr, id, why) => {
      if (cs === s.cs && (fr || "") === (s.fr || "")) return;
      const [w2, t2] = world(cs, fr),
        keep = s.notes.filter((q) => q.at <= t2 && revNow(w2, q)),
        ended = s.notes.length - keep.length;
      act(
        (why || (cs === "now" ? "Went back to 15 Dec 2026, 11:00 UTC." : "Simulated: " + TITLE[cs] + ". Time " + R.utc(t2) + ".")) +
          lostT(s.sid, w2) +
          (ended
            ? " " +
              PL(ended, "reading note", "reading notes") +
              " ended, because this moment is earlier or the revision does not exist in it."
            : ""),
        { cs, fr: fr || "", pg: null, notes: keep, cp: "", ho: "" },
      );
      if (id) foc(id);
    };
    const revNow = (w2, q) => {
      const y = newest(w2, q.id);
      return !!y && revsOf(w2, y).some((z) => R.compared(q, z));
    };
    const open = (id, to) => () => {
      set({ sid: id, dr: true, cp: "", same: false, ho: "" });
      foc(n_(to || "dh"));
    };
    const all = R.notices(w)
        .map((y) => {
          const q = judge(w, y, now);
          return { y, q, g: GRP[q.st] || "held" };
        })
        .sort((a, b) => ORD.indexOf(a.g) - ORD.indexOf(b.g) || (a.y.id < b.y.id ? -1 : 1)),
      cnt = (k) => (k === "all" ? all.length : all.filter((a) => a.g === k).length),
      shown = all.filter((a) => s.fl === "all" || a.g === s.fl);
    const closeD = () => {
      set({ dr: false });
      foc(shown.some((a) => a.y.id === sid) ? "n-" + sid : n_("lh"));
    };
    // comparison
    const pairs = hist.flatMap((b, i) => hist.slice(0, i).map((a) => [a, b])),
      pk = ([a, b]) => a.revision + "|" + b.revision,
      pr = pairs.find((q) => pk(q) === s.cp) || [hist[hist.length - 2], hist[hist.length - 1]],
      many = hist.length > 1,
      rows = many ? R.compare(pr[0], pr[1]) : [],
      diff = rows.filter((r) => r.change !== "same"),
      nSame = rows.length - diff.length;
    const lastCh = many ? R.compare(hist[hist.length - 2], x).filter((r) => r.change !== "same").length : 0,
      mis = missing(x),
      wd = x.status === "withdrawn";
    const certain = x.closes.instant !== null,
      U = certain ? R.utc(x.closes.instant) : "",
      live = j.ok || j.held;
    // no zone given: each zone states its own reading; hours apart only when both moments are certain
    const zoneIf = (d) => {
      const a = [
          ["New York", R.NY],
          ["Brussels", R.BX],
        ].map(([n, z]) => {
          const q = R.sourceDate(d.text, z),
            u = q.uncertainty === "ambiguous_local_time";
          return { n, u, at: q.instant !== null ? [q.instant] : u ? twice(d.text, z) : [] };
        }),
        full = a.some((q) => q.at.some((t) => R.ms(d.text.slice(0, 10) + "T00:00:00Z") !== Math.floor(t / (24 * R.HOUR)) * 24 * R.HOUR)),
        T = (t) => (full ? R.utc(t) : tm(t));
      return (
        a
          .map(
            (q) =>
              "If " +
              (q.n === "New York" ? "the issuer meant " : "") +
              q.n +
              " time, " +
              (q.u
                ? "this time happens twice, at " + q.at.map(T).join(" or ")
                : q.at.length
                  ? "it is " + T(q.at[0])
                  : "this time does not exist, because clocks go forward") +
              ".",
          )
          .join(" ") +
        (a.every((q) => q.at.length === 1)
          ? " These are " + Math.abs(a[0].at[0] - a[1].at[0]) / R.HOUR + " hours apart, so GeFi does not choose."
          : " GeFi does not choose between them.")
      );
    };
    const whyZone = (d) =>
      [
        d.uncertainty === "timezone_missing"
          ? zoneIf(d)
          : d.uncertainty === "date_only"
            ? "GeFi does not assume midnight or the end of the day."
            : "",
        gone(d, now) ? GONE : "",
      ]
        .filter(Boolean)
        .join(" ");
    // what the award tile may claim while the notice is not confirmed
    const lastOk = w.cat.checked[x.feed + "|" + sid],
      other = (w.got[x.feed] && w.got[x.feed].bad ? w.got[x.feed].pages.flat() : [])
        .map((r) => r.id === sid && r.award && r.award.maximumMinor)
        .find((v) => v && v !== x.award.max && !hist.some((y) => y.award.max === v));
    const z = strip(w, s.cs),
      sty = story(s.cs, s.fr, w, now, z),
      fixT =
        { incomplete: "Continue the demo refresh", outage: "Continue the demo refresh" }[s.cs] ||
        (FIXES.includes(s.cs) ? "Run one more good demo refresh" : "");
    const mainSt = R.state(w.cat, "us", "NTC-0912", now),
      dSt = R.status(w, "us", "NTC-0912", now);
    const chg = all
      .map(({ y, q }) => {
        const o = newest(R.START, y.id),
          oj = o && judge(R.START, o, R.NOW),
          S = (v, u) => ANS(u) + ", revision " + v.revision;
        return { a: y.id, b: o ? S(o, oj) : "Not known", c: S(y, q) };
      })
      .filter((r) => r.b !== r.c)
      .concat(
        R.notices(R.START)
          .filter((o) => !newest(w, o.id))
          .map((o) => ({ a: o.id, b: ANS(judge(R.START, o, R.NOW)) + ", revision " + o.revision, c: "Not read yet" })),
      );
    const feedRow = (k) => {
      const r = w.cat.refreshes[k],
        b = w.refused[k];
      if (!r)
        return {
          id: "f" + k + "1567",
          t: FEED[k],
          a: "No notices have been read from this source yet.",
          b: "That does not mean it has none.",
          bO: true,
        };
      const late = now - r.lastSuccess > R.MAX_AGE,
        t = b
          ? "The refresh of " + R.utc(b.at) + " was refused. Nothing from it was kept."
          : !r.complete
            ? w.got[k].pages.length
              ? "A later refresh, started at " + tm(r.at) + ", stopped after page " + w.got[k].pages.length + " of " + TOTAL + "."
              : "A later refresh, started at " + tm(r.at) + ", read no page."
            : late
              ? "That is more than 24 hours ago."
              : "";
      return {
        id: "f" + k + "1567",
        t: FEED[k],
        a: "Last complete refresh: " + R.utc(r.lastSuccess) + ", " + ago(now - r.lastSuccess) + ".",
        b: t,
        bO: !!t,
      };
    };
    // date test
    const { iso, bad: dBad } = typed(s.dt),
      zz = ZN[s.dz],
      sd = dBad ? { text: iso, zone: null, instant: null, uncertainty: "date_invalid" } : R.sourceDate(iso, zz),
      dPast = sd.instant !== null && now >= sd.instant,
      amb = sd.uncertainty === "ambiguous_local_time" ? twice(iso, zz) : [];
    const run = R.read("us", TOTAL, ...RUNS[s.rd]),
      bt = badTest(s.bd),
      gate = R.feedGate({});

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
        okO: ok,
        den: !ok,
        rsD: () => {
          set(Object.assign({ wf: false }, START()));
          foc(n_("who"));
        },
        sid,
        who: s.who,
        setWho: (e) => {
          const v = e.target.value;
          if (v === s.who) return;
          act(PPL[v] + " is now looking at this page.", { who: v });
        },
        simO: s.cs !== "now",
        simT: s.cs === "now" ? "" : "Simulated: " + TITLE[s.cs] + ". Time shown: " + R.utc(now) + "." + lostT(s.sid, w),
        simX: () => toCase("now", "", n_("out")),
        k1: ISS(x.closes),
        k1s:
          sid +
          ". " +
          (wd
            ? "No longer applies: withdrawn by the issuer."
            : certain
              ? U + ", " + leftText(x.closes.instant, now) + (j.unc ? ". Not confirmed." : ".")
              : "UTC time not known. " +
                R.DATE_WORDS[x.closes.uncertainty] +
                "." +
                (j.over ? " Passed in every time zone." : "") +
                (j.unc ? " Not confirmed." : "")),
        k2: R.range(x.award),
        k2s:
          (x.match === null
            ? "Co-financing not stated."
            : x.match === 0
              ? "No co-financing required."
              : "Co-financing: " + R.pct(x.match) + ".") +
          (j.unc
            ? " Range and co-financing not confirmed." +
              (other ? " Another maximum, " + R.money(other, x.award.currency) + ", came with the refused refresh." : "")
            : ""),
        k3: R.utc(f.lastSuccess),
        k3s:
          ago(now - f.lastSuccess) +
          ", " +
          FEED[x.feed] +
          (rf
            ? ". A later one was refused."
            : !f.complete
              ? ". A later one did not finish."
              : j.left
                ? ". " +
                  sid +
                  " revision " +
                  x.revision +
                  " was not in it. " +
                  (lastOk ? "Last confirmed " + R.utc(lastOk) + "." : "It was never confirmed.")
                : now - f.lastSuccess > R.MAX_AGE
                  ? ". Older than the 24-hour limit."
                  : "."),
        k4: x.revision + " of " + hist.length,
        k4s: many
          ? PL(lastCh, "field", "fields") +
            " changed since revision " +
            hist[hist.length - 2].revision +
            ". Issued " +
            R.day(x.revisedAt) +
            "."
          : "First revision. Issued " + R.day(x.revisedAt) + ".",
        oH: j.ok && !mis.length ? j.h.replace("is current and open.", "is current and complete enough to rely on.") : j.h,
        oP:
          j.why +
          (j.ok
            ? mis.length
              ? " Not stated by the issuer: " + LST(mis) + ". Do not assume a value."
              : " It is open, and the issuer gives every field we compare."
            : ""),
        oCO: many && (j.ok || j.held),
        oC: many ? chText(hist[hist.length - 2], x) : "",
        oBO: j.also.length > 0,
        oB: j.also.join(" "),
        oN: next(w, x, j, meRead),
        qT: "Can we rely on " + sid + (s.cs === "now" ? " today?" : " at this moment?"),
        l1a: j.ok ? "Unlocked: the notice passes" : "Locked: the notice does not pass",
        l1b: ANS(j) + ".",
        l1c: j.ok ? GRN : AMB,
        l2a: "Locked for every notice",
        l2b: "POL-FUND r3 (demo) allows reading and reviewing demo notices. It allows no export. Unlocking the first lock never unlocks this one.",
        l2c: AMB,
        xWhy: j.ok ? "The notice itself passes, so only the policy lock holds the export." : "The freshness lock holds it as well.",
        cols: !narrowNow(base) && s.dr ? "minmax(0, 5fr) minmax(0, 8fr)" : "minmax(0, 1fr)",
        lO: !(narrowNow(base) && s.dr),
        dO: s.dr,
        lsT: PL(all.length, "notice", "notices") + " at " + R.utc(now) + ". Calls, forecasts and tenders are kept apart.",
        fls: GN.filter(([k]) => k === "all" || k === s.fl || cnt(k)).map(([k, t]) =>
          ch(s.fl === k, t + " " + cnt(k), () => set({ fl: k })),
        ),
        lsNo: !shown.length,
        lsNoT: "No notice is in this group now. Choose All to see the " + NUM[all.length] + " notices.",
        lsHid: s.dr && !shown.some((a) => a.y.id === sid),
        ns: shown.map(({ y, q }) => ({
          id: "n-" + y.id,
          t: y.id + (R.TITLES[y.id] ? " " + R.TITLES[y.id] : ""),
          s: (y.sponsor || "Issuer not stated") + (q.st === "withdrawn" ? ". Closing time was " : ". Closes ") + ISS(y.closes) + ".",
          st: ANS(q),
          c: colOf(q),
          on: s.dr && y.id === sid ? "true" : "false",
          bd: s.dr && y.id === sid ? "2px solid var(--prit)" : "1px solid var(--ln)",
          bg: s.dr && y.id === sid ? "var(--s3)" : "transparent",
          go: open(y.id),
        })),
        feeds: ["us", "eu"].map(feedRow),
        dEsc: (e) => {
          if (e.key === "Escape") {
            e.stopPropagation?.();
            closeD();
          }
        },
        dClose: closeD,
        dT: sid + (R.TITLES[sid] ? " " + R.TITLES[sid] : ""),
        dS: x.sponsor + ". Revision " + x.revision + " of " + hist.length + ". " + ANS(j) + ".",
        dlC: certain && j.ok ? AC_ : wd || !live ? MUT : AMB,
        dlL: wd ? "Closing time before the withdrawal" : "Closes, as the issuer wrote it",
        dlA: ISS(x.closes),
        dlB: certain ? U : "UTC time not known",
        dlN: certain
          ? wd
            ? "The call no longer takes applications."
            : up(leftText(x.closes.instant, now)) + (j.unc ? ", but not confirmed." : ".")
          : R.DATE_WORDS[x.closes.uncertainty] + ". " + whyZone(x.closes) + (j.unc ? " Not confirmed." : ""),
        zO: j.st === "uncertain_application_window",
        zW: ENDS(j),
        polO: certain && !wd && x.closes.instant >= POLEND,
        polT: "It closes after the last day of POL-FUND r3, 31 Mar 2027. Reading it in April needs a new policy decision.",
        d1: kv([
          ["Issuer", x.sponsor],
          ["Who may apply", val(x, "applicants")],
          ["Co-financing", val(x, "match")],
          ["Award, currency", R.range(x.award)],
          ["Opens", ISS(x.opens) + (x.opens.instant !== null ? " (" + R.utc(x.opens.instant) + ")" : "")],
          ["Source time zone", up(R.zoneName(x.closes.zone))],
        ]),
        d2: kv([
          ["Source", FEED[x.feed]],
          ["Original ID", x.id],
          ["Address", x.url.replace("https://", "") + " (text only, not a link)"],
          ["Kind", (x.kind === "call" ? "Call for proposals" : "Tender") + ", " + (x.instrument || "type not stated")],
          ["Place", val(x, "geography")],
          ["Issued", R.utc(x.revisedAt)],
          ["Last confirmed", w.cat.checked[x.feed + "|" + sid] ? R.utc(w.cat.checked[x.feed + "|" + sid]) : "Never"],
        ]),
        misO: mis.length > 0,
        misT: "Not stated by the issuer: " + LST(mis) + ". This does not put the notice on hold, but an unknown is not zero.",
        cmO: many,
        cmNo: !many,
        cpMany: hist.length > 2,
        cpP: pairs.map((q) => ch(q === pr || pk(q) === pk(pr), q[0].revision + " and " + q[1].revision, () => set({ cp: pk(q) }))),
        cpS: many ? chText(pr[0], pr[1]) : "",
        cpC: many ? "Revision " + pr[0].revision + " and revision " + pr[1].revision + " of " + sid : "",
        cpA: pr[0] ? pr[0].revision : "",
        cpB: pr[1] ? pr[1].revision : "",
        cps: (s.same ? [...diff, ...rows.filter((r) => r.change === "same")] : diff).map((r) => ({
          a: FN[r.field],
          b: val(pr[0], r.field),
          c: val(pr[1], r.field),
          d: chWord(r, pr[0], pr[1]),
        })),
        sameT: s.same ? "Hide the fields that are the same" : "Show the " + NUM[nSame] + " fields that are the same",
        sameP: s.same ? "true" : "false",
        sameF: () => set({ same: !s.same }),
        ntO: mine.length > 0,
        nts: mine.map((q) => ({
          t:
            PPL[q.by] +
            " read revision " +
            q.revision +
            " on " +
            R.utc(q.at) +
            ". " +
            (R.compared(q, x)
              ? "The note counts for exactly this content."
              : "Revision " + x.revision + " has arrived since, so the note no longer counts."),
        })),
        ntB: !meRead,
        ntBT: many ? "I have read what changed in revision " + x.revision : "I have read revision " + x.revision,
        ntGo: () => {
          if (!ok || meRead) return;
          act(PPL[s.who] + " noted: read revision " + x.revision + " of " + sid + ", at " + R.utc(now) + ". Simulated.", {
            notes: [...s.notes, NOTE(w, x, s.who, now)],
          });
          foc(n_("nt"));
        },
        hs: [...hist].reverse().map((v, i) => {
          const k = v.id + v.revision,
            nx = hist[hist.length - i];
          return {
            t: "Revision " + v.revision,
            s: "Issued " + R.utc(v.revisedAt),
            r: v.status === "withdrawn" ? (i ? "Withdrawal, now replaced" : "Withdrawal, newest") : i ? "Replaced" : "Newest",
            col: i ? MUT : AC_,
            ...ex(k, s.ho, "h-" + k),
            tog: () => set({ ho: s.ho === k ? "" : k }),
            d: kv([
              ["First read here", R.utc(seenAt(w, v))],
              ...(i ? [["Replaced by", "Revision " + nx.revision]] : []),
              ["Status", STW[v.status]],
              ["Closes", ISS(v.closes) + (v.closes.instant !== null ? " (" + R.utc(v.closes.instant) + ")" : "")],
              ["Award range", R.range(v.award)],
              ["Co-financing", val(v, "match")],
              ["Who may apply", val(v, "applicants")],
              ["Content check", R.fp(v) + " (demo fingerprint, changes with the content)"],
            ]),
          };
        }),
        unc: all
          .filter(({ y }) => y.kind === "call" && y.status === "open" && y.closes.instant === null)
          .map(({ y }) => ({
            id: y.id,
            t: y.id + ": " + low(R.DATE_WORDS[y.closes.uncertainty]),
            a: WROTE(y.closes),
            b: whyZone(y.closes),
            go: open(y.id),
          })),
        ckC: "Around the days when clocks change, " + (s.ck ? "Brussels" : "New York") + " time",
        cks: CLK.filter((q) => (q[1] === R.BX) === s.ck).map(([t, q]) => ({
          a: ISS(R.sourceDate(t, q)).replace(/ (New York|Brussels) time/, ""),
          b:
            { ambiguous_local_time: "Happens twice: clocks go back", nonexistent_local_time: "Does not exist: clocks go forward" }[
              R.sourceDate(t, q).uncertainty
            ] || dateSay(t, q),
        })),
        ckT: s.ck ? "Show the New York examples" : "Show the Brussels examples",
        ckF: () => set({ ck: !s.ck }),
        dt: s.dt,
        setDt: (e) => set({ dt: e.target.value }),
        dz: s.dz,
        setDz: (e) => set({ dz: e.target.value }),
        eD: dBad,
        dtA: sd.instant !== null ? (dPast ? "Closed " : "Closes ") + R.utc(sd.instant) : "On hold: " + low(R.DATE_WORDS[sd.uncertainty]),
        dtB:
          sd.instant !== null
            ? "There is exactly one such moment, so " +
              (dPast
                ? "the time is certain. It has passed at the time shown, " + R.utc(now) + ", so a notice with it would already be closed."
                : "this date can pass.")
            : [amb.length ? "It could be " + amb.map(R.utc).join(" or ") + ". The issuer would have to say which." : "", whyZone(sd)]
                .filter(Boolean)
                .join(" ") || "No UTC time can be given, so a notice with this date stays on hold.",
        cs: s.cs,
        setCs: (e) => toCase(e.target.value, e.target.value === "resumed" ? "incomplete" : e.target.value === "cleared" ? "conflict" : ""),
        cxH: sty[0],
        cxP: sty[1],
        cxMO: mainSt !== dSt,
        cxM: "The hold is a proposed rule. The offline rule would still call NTC-0912 current here, until 24 hours have passed.",
        fixO: !!fixT,
        fixT,
        fixGo: () => {
          if (fixT) toCase(s.cs === "incomplete" || s.cs === "outage" ? "resumed" : "cleared", s.cs, n_("cx"));
        },
        tlO: s.pg === null ? s.cs !== "now" : s.pg,
        tlP: (s.pg === null ? s.cs !== "now" : s.pg) ? "true" : "false",
        tlF: () => set({ pg: !(s.pg === null ? s.cs !== "now" : s.pg) }),
        tlB: (s.pg === null ? s.cs !== "now" : s.pg) ? "Hide the pages" : "Show the pages of this refresh",
        tlH: "Pages of the " + (z.g.bad ? "refused" : z.g.complete ? "last" : "unfinished") + " US refresh, " + R.utc(z.at),
        tl: z.out,
        chO: s.cs !== "now" && chg.length > 0,
        chNo: s.cs !== "now" && !chg.length,
        chs: chg,
        liT: s.li ? "Hide the limits" : "What this check cannot tell you",
        liP: s.li ? "true" : "false",
        liF: () => set({ li: !s.li }),
        liO: s.li,
        rd: s.rd,
        setRd: (e) => set({ rd: e.target.value }),
        rdA: run.complete
          ? "Complete after " + run.seconds + " seconds and " + PL(run.log.length, "request", "requests") + "."
          : "Stopped after " +
            run.seconds +
            " seconds (" +
            dur(run.seconds * 1000) +
            ") and " +
            PL(run.log.length, "request", "requests") +
            ".",
        rdB: run.complete
          ? "Saved position: page " + run.position + ". The failed-pages list is empty."
          : "Saved position: " +
            (run.position ? "page " + run.position : "none, no page was read") +
            ". Page " +
            run.failedPage +
            " is on the failed-pages list. The refresh does not count as complete.",
        bd: s.bd,
        setBd: (e) => set({ bd: e.target.value }),
        bdA: bt[0],
        bdB: bt[1],
        rgA:
          "It does not run. " +
          (R.RIGHTS.length - gate.open.length) +
          " of " +
          R.RIGHTS.length +
          " checks are decided for each of the two sources.",
        rgB: "Before a source is switched on, its terms, storage time, attribution and reuse must be decided and on file. Even then it stays off until the pilot review chooses a first market.",
        rgs: R.RIGHTS.map((k) => {
          const v = gate.open.includes(k) ? "Not decided" : "Approved";
          return {
            a: { terms: "Terms of use", retention: "How long we may keep it", attribution: "How to name the source", reuse: "Reuse" }[k],
            b: v,
            c: v,
          };
        }),
        rcO: s.rc,
        rcP: s.rc ? "true" : "false",
        rcF: () => set({ rc: !s.rc }),
        rcT: s.rc ? "Hide the four checks" : "Show the four checks",
        rjO: s.rj,
        rjP: s.rj ? "true" : "false",
        rjF: () => set({ rj: !s.rj }),
        rjT: s.rj ? "Hide the tests" : "Test the page reader and bad input",
        tb: Object.assign(Object.fromEntries(["next", "empty", "loading", "stale", "recovery"].map((k) => [k, ok && s.tab === k])), {
          denied: s.tab === "denied" || (!ok && s.tab !== "primary"),
        }),
        back: {
          next: this.back({ notes: [NOTE(R.START, newest(R.START, "NTC-0912"), "RL", R.NOW)] }, "nt1567"),
          emp: this.back({ cs: "noeu", dr: false }, "feu1567"),
          den: this.back({ who: "JP" }, "den1567"),
          stale: this.back({ cs: "incomplete" }, "out1567"),
          rec: this.back({ cs: "outage" }, "go1567"),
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
