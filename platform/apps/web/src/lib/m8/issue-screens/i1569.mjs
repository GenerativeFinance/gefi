// #1569 Grant discovery and private shortlist: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const c2 = (c) => {
  const a = Math.abs(c),
    d = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  return (c < 0 ? "\u2212" : "") + d;
};
const kv = (a) => a.map(([k, v]) => ({ k, v }));
// Board 1569, compare two calls and keep a private shortlist. Fictional data. Synchronous, no imports, no crypto. Money is whole cents (Number).
// [main] matches grant_notice_reference.py and grant_eligibility_reference.py (or project_funding_gap.py) on main. [#1896] matches funding-lifecycle.ts. [demo] is proposed and exists only here.
const R = (() => {
  const ms = (t) => Date.parse(t),
    HOUR = 3600000,
    DAY = 24 * HOUR,
    cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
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
  const usd = (c) =>
    (c < 0 ? "-" : "") +
    String(Math.floor(Math.abs(c) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
    "." +
    String(Math.abs(c) % 100).padStart(2, "0");
  // [demo] typed amount to cents. Blank is null (not known), never zero.
  function money(text) {
    const t = String(text == null ? "" : text).trim();
    if (t === "") return { cents: null };
    const m = /^(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/.exec(t);
    if (!m) return { error: "Enter an amount such as 12,000 or 12,000.50, without a minus sign." };
    return { cents: Number(m[1].replace(/,/g, "")) * 100 + Number((m[2] || "").padEnd(2, "0")) };
  }

  // ---- demo times
  const NOW = "2026-12-15T11:00:00Z",
    LATER = "2026-12-16T06:00:00Z",
    LATE = "2026-12-16T06:00:01Z",
    MAX_AGE = 24 * HOUR;

  // ---- notices. Each list is oldest first. closes.at null means the closing moment is not certain.
  // Board 1567 owns the notice data; this list follows it (ids, issuers, dates, amounts, legal forms, places). Added here: programme, sectors, roles, startFrom, firstPayment.
  const nt = (id, rev, source, programme, revisedAt, x) =>
    Object.assign(
      {
        id,
        rev,
        source,
        title: null,
        programme,
        revisedAt,
        status: "open",
        kind: "call",
        instrument: "grant",
        opens: null,
        legalForms: null,
        sectors: null,
        roles: null,
        startFrom: null,
        currency: null,
        min: null,
        max: null,
        matchBps: null,
        firstPayment: null,
      },
      x,
    );
  const at = (at, text, zone) => ({ at, text, zone }),
    NY = "America/New_York",
    BX = "Europe/Brussels",
    EMP = "European Methods Programme (demo)",
    TWO = ["Research body", "Small company"],
    EO = "2026-12-01T08:00:00Z";
  const A = {
    title: "Applied Climate Data Call (demo)",
    issuer: "Regional Resilience Fund (demo)",
    opens: "2026-11-03T14:00:00Z",
    geography: ["US"],
    legalForms: TWO,
    sectors: ["Climate and flood data"],
    roles: ["Lead applicant"],
    startFrom: "2027-05-01",
    currency: "USD",
    min: 5000000,
    max: 15000000,
    matchBps: 2000,
    firstPayment: "2027-04-30",
    closes: at("2027-02-26T22:00:00Z", "2027-02-26T17:00:00", NY),
  };
  const n912 = (rev, on, x) => nt("NTC-0912", rev, "US", "Climate data", on, Object.assign({}, A, x));
  const W = {
    issuer: "Coastal Research Council (demo)",
    opens: "2026-11-09T14:00:00Z",
    geography: ["US"],
    legalForms: TWO,
    currency: "USD",
    min: 2000000,
    max: 6000000,
    matchBps: 0,
    closes: at("2027-01-29T22:00:00Z", "2027-01-29T17:00:00", NY),
  };
  const NOTICES = {
    "NTC-0912": [
      n912(2, "2026-11-23T15:00:00Z", { matchBps: null, closes: at("2027-03-12T22:00:00Z", "2027-03-12T17:00:00", NY) }),
      n912(3, "2026-12-07T15:00:00Z"),
    ],
    "NTC-0955": [
      nt("NTC-0955", 1, "EU", "Climate methods", "2026-11-24T09:00:00Z", {
        issuer: EMP,
        opens: EO,
        geography: ["EEA"],
        legalForms: ["Research body"],
        sectors: ["Climate and flood data"],
        roles: ["Lead applicant", "Partner"],
        currency: "EUR",
        min: 4000000,
        max: 8000000,
        matchBps: 0,
        closes: at("2027-04-13T15:00:00Z", "2027-04-13T17:00:00", BX),
      }),
    ],
    "NTC-0930": [
      nt("NTC-0930", 1, "US", "Water", "2026-11-16T14:00:00Z", {
        issuer: "State Water Innovation Office (demo)",
        geography: ["US"],
        legalForms: ["Small company"],
        currency: "USD",
        max: 7500000,
        closes: at(null, "2027-01-31T17:00:00", null),
      }),
    ],
    "NTC-0877": [
      nt("NTC-0877", 1, "US", "Coastal research", "2026-11-09T14:00:00Z", W),
      nt("NTC-0877", 2, "US", "Coastal research", "2026-12-09T14:00:00Z", Object.assign({}, W, { status: "withdrawn" })),
    ],
    "NTC-0948": [
      nt("NTC-0948", 1, "US", "Port services", "2026-11-20T14:00:00Z", {
        issuer: "Port Services Authority (demo)",
        kind: "tender",
        instrument: "services contract",
        opens: "2026-11-20T14:00:00Z",
        geography: ["US"],
        closes: at("2027-01-22T22:00:00Z", "2027-01-22T17:00:00", NY),
      }),
    ],
    "NTC-0941": [
      nt("NTC-0941", 1, "EU", "Rivers", "2026-11-25T09:00:00Z", {
        issuer: "Open Rivers Programme (demo)",
        opens: EO,
        geography: ["EEA"],
        closes: at(null, "2027-03-30", BX),
      }),
    ],
    "NTC-0962": [
      nt("NTC-0962", 1, "EU", "Climate methods", "2026-11-26T09:00:00Z", {
        issuer: EMP,
        status: "forecast",
        geography: ["EEA"],
        closes: at(null, "2027-09-15", BX),
      }),
    ],
  };
  const R4 = n912(4, "2026-12-15T20:00:00Z", { max: 5500000 });
  // exact clause shown behind each row
  const CLAUSES = {
    "NTC-0912": {
      form: ["2.1", "Research bodies and small companies may apply."],
      place: ["2.2", "The applicant is established in the United States."],
      sector: ["2.3", "The project uses climate or flood data."],
      role: ["2.4", "One lead applicant signs for the project."],
      start: ["3.1", "Funded work starts on or after 1 May 2027."],
      award: ["4.1", "Awards are between USD 50,000 and USD 150,000."],
      match: ["4.3", "The applicant contributes at least 20% of the amount requested."],
      pay: ["5.2", "The first payment is expected on 30 April 2027."],
    },
    "NTC-0955": {
      form: ["2.1", "Only research bodies may apply."],
      place: ["2.2", "The applicant is established in the European Economic Area."],
      sector: ["2.3", "The project uses climate or flood data."],
      role: ["2.4", "Lead applicants and partners may apply."],
      start: null,
      award: ["4.1", "Awards are between EUR 40,000 and EUR 80,000."],
      match: ["4.2", "No co-financing is required."],
      pay: null,
    },
  };
  const clause = (id, rev, key) => {
    const c = (CLAUSES[id] || {})[key];
    if (!c || (id === "NTC-0912" && rev === 2 && key === "match")) return null;
    return id === "NTC-0912" && rev === 4 && key === "award" ? ["4.1", "Awards are between USD 50,000 and USD 55,000."] : c;
  };

  // ---- project profile. Only these facts may be used. [demo]
  const FACTS = ["form", "place", "sector", "role", "start", "currency", "request", "match"];
  const P = {
    projectId: "PRJ-023",
    form: "Small company",
    place: "US",
    sector: "Climate and flood data",
    role: "Lead applicant",
    start: "2027-05-03",
    currency: "USD",
    request: 6000000,
  };
  const PROFILES = [
    Object.assign({ rev: 1, at: "2026-12-07T10:00:00Z", by: "R. Lindqvist" }, P, { match: 1200000 }),
    Object.assign({ rev: 2, at: "2026-12-14T13:00:00Z", by: "R. Lindqvist" }, P, { match: null }),
  ];
  const extraFacts = (p) => Object.keys(p).filter((k) => !FACTS.includes(k) && !["projectId", "rev", "at", "by"].includes(k)); // not empty -> refuse the profile
  const withMatch = (cents, by, at = NOW) => Object.assign({}, PROFILES[1], { rev: 3, at, by, match: cents }); // the answer makes version 3

  // ---- the world the screen looks at: ok (now), partial (10:55 refresh stopped at page 4 of 9), old (next morning, the US refresh is one second overdue), next (16 Dec 2026, revision 4 has arrived)
  function world(mode = "ok", profile = PROFILES[1]) {
    const f = (t, complete = true, last = t) => ({ attempted: t, lastSuccess: last, complete }),
      us = "2026-12-15T06:00:00Z";
    const notices = mode === "next" ? Object.assign({}, NOTICES, { "NTC-0912": NOTICES["NTC-0912"].concat(R4) }) : NOTICES;
    return {
      mode,
      now: mode === "next" ? LATER : mode === "old" ? LATE : NOW,
      notices,
      profile,
      feeds: {
        EU: f("2026-12-15T06:05:00Z"),
        US: mode === "partial" ? f("2026-12-15T10:55:00Z", false, us) : mode === "next" ? f(LATER) : f(us),
      },
    };
  }
  const latest = (w, id) => {
    const l = w.notices[id];
    return l && l.length ? l[l.length - 1] : null;
  };
  // [main] application_source_state. checked (optional per notice) defaults to the last full refresh of its source
  function state(w, id) {
    const n = latest(w, id),
      f = n && w.feeds[n.source];
    if (!n || !f) return "notice_missing";
    if (ms(f.attempted) > ms(w.now)) return "refresh_after_cutoff";
    if (n.kind !== "call") return "wrong_instrument";
    if (n.status !== "open") return n.status;
    if (!f.complete) return "refresh_incomplete";
    const checked = f.checked && f.checked[id] !== undefined ? f.checked[id] : f.lastSuccess;
    if (!checked || checked !== f.lastSuccess || ms(w.now) - ms(checked) > MAX_AGE) return "notice_stale";
    if (!n.opens || !n.closes.at) return "uncertain_application_window";
    if (ms(n.opens) >= ms(n.closes.at)) return "invalid_application_window";
    if (ms(w.now) < ms(n.opens)) return "before_open";
    if (ms(w.now) >= ms(n.closes.at)) return "deadline_elapsed";
    return "current_open_notice";
  }
  const SAY = {
    notice_missing: "Notice not found",
    refresh_after_cutoff: "Not known at this time",
    wrong_instrument: "A tender, not a grant call",
    forecast: "Announced, not open yet",
    closed: "Closed",
    withdrawn: "Withdrawn by the issuer",
    refresh_incomplete: "The last refresh did not finish",
    notice_stale: "The notice was last checked too long ago",
    uncertain_application_window: "Closing time not certain",
    invalid_application_window: "Opening and closing dates conflict",
    before_open: "Not open yet",
    deadline_elapsed: "Deadline passed",
    current_open_notice: "Open",
    superseded_notice: "A newer revision of this notice exists",
  };

  // ---- search. [main] geography, instrument and order; [demo] programme and deadline range
  function search(w, f = {}) {
    const undated = [],
      rows = [];
    for (const id of Object.keys(w.notices)) {
      const n = latest(w, id),
        st = state(w, id);
      if (!n || n.kind !== "call" || st === "refresh_after_cutoff") continue;
      if (
        (f.geography && !(n.geography || []).includes(f.geography)) ||
        (f.instrument && n.instrument !== f.instrument) ||
        (f.programme && n.programme !== f.programme)
      )
        continue;
      if (f.from || f.to) {
        if (!n.closes.at) {
          undated.push(id);
          continue;
        }
        const d = n.closes.text.slice(0, 10);
        if ((f.from && d < f.from) || (f.to && d > f.to)) continue;
      } // the issuer's own calendar day
      rows.push({ id, rev: n.rev, state: st, closesAt: n.closes.at, source: n.source });
    }
    const far = 8.64e15;
    rows.sort(
      (a, b) => (a.closesAt ? ms(a.closesAt) : far) - (b.closesAt ? ms(b.closesAt) : far) || cmp(a.source, b.source) || cmp(a.id, b.id),
    );
    return { rows, undated };
  }

  // ---- conditions. Outcomes: met, unmet, unknown
  const res = (key, outcome, why, excluded = false) => ({ key, outcome, why, excluded });
  function member(key, list, fact, clear) {
    // [main] geography and applicant type; [demo] sector and role
    if (!list || !list.length) return res(key, "unknown", "The notice does not say.");
    if (fact == null) return res(key, "unknown", "The project profile does not say.");
    return list.includes(fact) ? res(key, "met", "The notice lists it.") : res(key, "unmet", clear, true);
  }
  // [main] matching rule, on whole cents and basis points. base = the amount requested (clause 4.3)
  function matching(bps, base, match, sameCurrency) {
    if (bps == null) return res("match", "unknown", "The notice does not say whether co-financing is needed.");
    if (bps === 0) return res("match", "met", "The notice says none is required.");
    if (!sameCurrency || !base || match == null)
      return res(
        "match",
        "unknown",
        !sameCurrency
          ? "The currencies differ."
          : !base
            ? "The amount requested is not stated."
            : "The profile does not state the co-financing.",
      );
    if (match > base) return res("match", "unknown", "The co-financing is larger than the request. Check both figures.");
    return match * 10000 < base * bps
      ? res("match", "unmet", "The co-financing is below the minimum.")
      : res("match", "met", "The co-financing reaches the minimum.");
  }
  const needMatch = (request, bps) => Math.ceil((request * bps) / 10000);
  function award(n, p) {
    // currency [main]; range [demo]
    if (!n.currency || !p.currency) return res("award", "unknown", "The currency is not stated.");
    if (n.currency !== p.currency)
      return res(
        "award",
        "unknown",
        "The award is in " + n.currency + " and the project counts in " + p.currency + ". No reviewed exchange rate is on record.",
      );
    if (p.request == null || n.min == null || n.max == null) return res("award", "unknown", "An amount is missing.");
    return p.request > n.max
      ? res("award", "unmet", "The request is above the most this call awards.")
      : p.request < n.min
        ? res("award", "unmet", "The request is below the least this call awards.")
        : res("award", "met", "The request is inside the range.");
  }
  // disputes: list of condition keys a reviewer disputes. A disputed "met" counts as unknown; an "unmet" stays unmet. [demo]
  function assess(w, id, rev, p = w.profile, disputes = []) {
    let st = state(w, id);
    const n = latest(w, id);
    if (n && st !== "refresh_after_cutoff" && n.rev !== rev) st = "superseded_notice";
    const out = { id, rev, profileRev: p.rev, state: st, outcome: "unknown", rows: [], count: { met: 0, unmet: 0, unknown: 0 } };
    if (st !== "current_open_notice") return out;
    const rows = [
      member("form", n.legalForms, p.form, "The notice admits only: " + (n.legalForms || []).join(", ").toLowerCase() + "."),
      member("place", n.geography, p.place, "The project is outside the listed area."),
      member("sector", n.sectors, p.sector, "The sector is not listed."),
      member("role", n.roles, p.role, "The role is not listed."),
      !n.startFrom
        ? res("start", "unknown", "The notice does not say.")
        : !p.start
          ? res("start", "unknown", "The project profile does not say.")
          : p.start >= n.startFrom
            ? res("start", "met", "The planned start is late enough.")
            : res("start", "unmet", "The planned start is too early."),
      award(n, p),
      matching(n.matchBps, p.request, p.match, !!n.currency && n.currency === p.currency),
    ]
      .map((r) => Object.assign(r, { clause: clause(id, rev, r.key), disputed: disputes.includes(r.key) }))
      .map((r) => (r.disputed && r.outcome === "met" ? Object.assign(r, { outcome: "unknown", why: "A reviewer disputes this." }) : r));
    rows.forEach((r) => out.count[r.outcome]++);
    out.rows = rows;
    out.outcome = out.count.unmet ? "unmet" : out.count.unknown ? "unknown" : "met";
    return out;
  }
  // why a kept check no longer counts; empty = still current. [main] notice revision and state; [demo] profile version
  function ended(w, check) {
    const out = [],
      n = latest(w, check.id),
      st = state(w, check.id);
    if (!n) return ["notice_missing"];
    if (n.rev !== check.rev) out.push("superseded_notice");
    else if (st !== "current_open_notice") out.push(st);
    if (w.profile.rev !== check.profileRev) out.push("profile_changed");
    return out;
  }
  // changed terms between two revisions of one notice
  function changes(a, b) {
    return [
      "closes",
      "matchBps",
      "min",
      "max",
      "currency",
      "firstPayment",
      "startFrom",
      "legalForms",
      "geography",
      "sectors",
      "roles",
      "status",
    ]
      .filter((k) => canon(a[k]) !== canon(b[k]))
      .map((k) => ({ key: k, before: a[k], after: b[k] }));
  }
  const days = (a, b) => Math.round((ms(b.slice(0, 10) + "T00:00:00Z") - ms(a.slice(0, 10) + "T00:00:00Z")) / DAY);

  // ---- the gap. [main] same ladder as project_funding_gap.py. The order inside the payroll day is not known [demo, same rule as board 1568]
  const GAP = {
    id: "CALC-0118",
    opening: 1500000,
    reserve: 1000000,
    from: "2027-02-01",
    to: "2027-05-02",
    payroll: { on: "2027-02-12", cents: 5000000 },
    receipts: { on: "2027-02-22", cents: 12000000 },
  };
  function gap(extra, place = "after") {
    // extra = {on, cents}: a payment assumed to arrive, never a forecast; place: before or after the other movement of that day
    if (extra && (extra.on < GAP.from || extra.on > GAP.to)) return { refused: "outside_period" };
    const ev = [
      { on: GAP.payroll.on, o: 1, cents: -GAP.payroll.cents, what: "payroll" },
      { on: GAP.receipts.on, o: 1, cents: GAP.receipts.cents, what: "receipts" },
    ]
      .concat(extra && extra.cents ? [{ on: extra.on, o: place === "before" ? 0 : 2, cents: extra.cents, what: "assumed" }] : [])
      .sort((a, b) => cmp(a.on, b.on) || a.o - b.o);
    let bal = GAP.opening,
      min = bal,
      breach = null;
    const steps = ev.map((e) => {
      bal += e.cents;
      if (bal < min) min = bal;
      if (!breach && bal < GAP.reserve) breach = { on: e.on, short: GAP.reserve - bal };
      return { on: e.on, what: e.what, cents: e.cents, balance: bal };
    });
    return { steps, close: bal, min, breach, needed: Math.max(0, GAP.reserve - min) };
  }
  // [demo] days on which money settles, with the sentences of board 1568
  const say = (d) =>
    Number(d.slice(8)) +
    " " +
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(d.slice(5, 7)) - 1] +
    " " +
    d.slice(0, 4);
  function bankDay(d) {
    if (!d) return { error: "Enter a day." };
    if (d < GAP.from || d > GAP.to) return { error: "Enter a day from " + say(GAP.from) + " to " + say(GAP.to) + "." };
    const wk = new Date(d + "T00:00:00Z").getUTCDay();
    return wk === 0 || wk === 6
      ? { error: say(d) + " is a " + (wk ? "Saturday" : "Sunday") + ". Money does not settle on that day." }
      : d === "2027-02-15"
        ? { error: say(d) + " is a US bank holiday. Money does not settle on that day." }
        : { ok: true };
  }
  // an assumed payment. On payroll day the order is not known, so the answer is a range (open)
  function whatIf(on, cents) {
    const b = bankDay(on);
    if (b.error) return { refused: b.error };
    const after = gap({ on, cents }),
      before = gap({ on, cents }, "before"),
      open = on === GAP.payroll.on && before.needed !== after.needed;
    return { after, before, open, lo: before.needed, hi: after.needed };
  }
  // does a call help before payroll? date and amount are separate questions
  function timing(n) {
    const need = gap().needed,
      by = GAP.payroll.on;
    return {
      need,
      by,
      on: n.firstPayment,
      late: n.firstPayment ? days(by, n.firstPayment) : null,
      when: !n.firstPayment ? "not_stated" : n.firstPayment < by ? "before" : n.firstPayment === by ? "same_day" : "after",
      amount: n.currency !== "USD" ? "not_compared" : n.min == null ? "not_stated" : n.min >= need ? "enough" : "may_be_short",
      stillNeeded: need,
    };
  }
  // [demo] an exchange rate typed by a person is an assumption: it needs a source and a day, and never turns "unknown" into "met"
  function convert(min, max, rateText, source, on, today = NOW.slice(0, 10)) {
    const m = /^(\d{1,3})(?:\.(\d{1,6}))?$/.exec(String(rateText).trim()),
      err = {};
    const rate = m ? Number(m[1]) * 1000000 + Number((m[2] || "").padEnd(6, "0")) : 0;
    if (!rate) err.rate = "Enter US dollars for one euro, above zero, with up to 6 decimals.";
    if (!String(source || "").trim()) err.source = "Say where the rate comes from.";
    if (!/^\d{4}-\d\d-\d\d$/.test(on || "") || on < "1999-01-01" || on > today)
      err.on = "Give the day of the rate, today or earlier, and not before 1 Jan 1999.";
    if (Object.keys(err).length) return { err };
    const c = (x) => Math.floor((x * rate + 500000) / 1000000);
    return { min: c(min), max: c(max), coversNeed: c(min) >= gap().needed ? "yes" : c(max) >= gap().needed ? "part" : "no" };
  }

  // ---- people and access. [main] a grant works only while not ended and not expired. No access, another project and no such record give one answer.
  const TEAM = { "R. Lindqvist": "write", "A. Okafor": "lead", "M. Haddad": "review", "J. Park": "read-only" };
  const NOTHING = "There is nothing to show here.";
  function open(who, project, endedFor = []) {
    const t = TEAM[who];
    return project === "PRJ-023" && t && t !== "read-only" && !endedFor.includes(who) ? { ok: true, may: t } : { refused: NOTHING };
  } // PRJ-032 has no shortlist for anyone here
  const grantActive = (g, now) => g.revokedAt == null && (g.expiresAt == null || ms(g.expiresAt) > ms(now));
  const MAY = { save: ["write"], ask: ["write"], check: ["write"], answer: ["lead"], decide: ["lead"], dispute: ["review"] };
  const WHO = {
    save: "R. Lindqvist",
    ask: "R. Lindqvist",
    check: "R. Lindqvist",
    answer: "A. Okafor",
    decide: "A. Okafor",
    dispute: "M. Haddad",
  };
  function may(who, action, endedFor = []) {
    const a = open(who, "PRJ-023", endedFor);
    return !a.ok ? { refused: NOTHING } : MAY[action].includes(a.may) ? { ok: true } : { refused: "Only " + WHO[action] + " can do this." };
  }

  // ---- question, decision, saved search
  function due(on, w = world()) {
    const n = latest(w, "NTC-0912"),
      today = w.now.slice(0, 10),
      last = n.closes.text.slice(0, 10);
    return !/^\d{4}-\d\d-\d\d$/.test(on || "") || new Date(on + "T00:00:00Z").toISOString().slice(0, 10) !== on
      ? { error: "Choose a due date." }
      : on < today
        ? { error: "The due date has passed." }
        : on > last
          ? { error: "The call closes before this date." }
          : { ok: true, daysLeft: days(today, on), daysToClose: days(on, last) };
  }
  const overdue = (q, today) => q.status === "open" && today > q.due;
  // choice: pursue, hold, drop. Pursue needs a current check with every condition met. A reason is always needed.
  function decide(who, choice, reason, w, check, disputes = [], endedFor = []) {
    const m = may(who, "decide", endedFor);
    if (m.refused) return m;
    if (!["pursue", "hold", "drop"].includes(choice)) return { refused: "Choose pursue, hold or drop." };
    if (!String(reason || "").trim()) return { refused: "Give a reason." };
    if (choice === "pursue") {
      if (ended(w, check).length) return { refused: "The check is out of date. Check the call again first." };
      const a = assess(w, check.id, check.rev, w.profile, disputes);
      if (a.outcome !== "met")
        return {
          refused: a.count.unmet ? "A condition is not met." : "A condition is still unknown.",
          open: a.rows.filter((r) => r.outcome !== "met").map((r) => r.key),
        };
    }
    return { ok: true, choice, reason: String(reason).trim() };
  }
  const SEARCH = {
    id: "QRY-0007",
    by: "R. Lindqvist",
    at: "2026-12-07T14:00:00Z",
    profileRev: 1,
    filters: { geography: "US", instrument: "grant", to: "2027-03-31" },
    results: ["NTC-0877 r1 current_open_notice", "NTC-0912 r2 current_open_notice"],
  };
  function rerun(w, s = SEARCH) {
    const q = search(w, s.filters),
      now = q.rows.map((r) => r.id + " r" + r.rev + " " + r.state);
    return { now, undated: q.undated, same: canon(now) === canon(s.results), profileChanged: s.profileRev !== w.profile.rev };
  }

  // ---- records at the demo clock
  const CHECKS = [
    {
      check: "ELG-0011",
      at: "2026-12-07T13:30:00Z",
      id: "NTC-0912",
      rev: 2,
      profileRev: 1,
      met: 6,
      unmet: 0,
      unknown: 1,
      outcome: "unknown",
      endedAt: "2026-12-08T06:00:00Z",
      why: "superseded_notice",
    },
    {
      check: "ELG-0012",
      at: "2026-12-08T09:00:00Z",
      id: "NTC-0912",
      rev: 3,
      profileRev: 1,
      met: 7,
      unmet: 0,
      unknown: 0,
      outcome: "met",
      endedAt: "2026-12-14T13:00:00Z",
      why: "profile_changed",
    },
    {
      check: "ELG-0013",
      at: "2026-12-14T14:00:00Z",
      id: "NTC-0912",
      rev: 3,
      profileRev: 2,
      met: 6,
      unmet: 0,
      unknown: 1,
      outcome: "unknown",
    },
    {
      check: "ELG-0014",
      at: "2026-12-14T14:05:00Z",
      id: "NTC-0955",
      rev: 1,
      profileRev: 2,
      met: 3,
      unmet: 2,
      unknown: 2,
      outcome: "unmet",
    },
  ];
  const QUESTION = {
    id: "QST-0011",
    about: "NTC-0912",
    key: "match",
    text: "Where does the USD 12,000 of co-financing come from, and is it confirmed?",
    by: "R. Lindqvist",
    at: "2026-12-14T14:10:00Z",
    to: "A. Okafor",
    due: "2027-01-08",
    status: "open",
  };
  const SHORTLIST = {
    id: "SHL-0003",
    version: 2,
    projectId: "PRJ-023",
    owner: "R. Lindqvist",
    at: "2026-12-14T14:20:00Z",
    entries: [
      { id: "NTC-0912", check: "ELG-0013", decision: "undecided", note: "Fits except for co-financing. Pays after payroll." },
      { id: "NTC-0955", check: "ELG-0014", decision: "undecided", note: "Admits research bodies only." },
    ],
    question: "QST-0011",
    calc: "CALC-0118",
  };
  return {
    fp,
    usd,
    money,
    NOW,
    LATER,
    LATE,
    MAX_AGE,
    NOTICES,
    R4,
    CLAUSES,
    clause,
    FACTS,
    PROFILES,
    extraFacts,
    withMatch,
    world,
    latest,
    state,
    SAY,
    search,
    matching,
    needMatch,
    assess,
    ended,
    changes,
    days,
    GAP,
    gap,
    bankDay,
    whatIf,
    timing,
    convert,
    TEAM,
    NOTHING,
    open,
    grantActive,
    may,
    due,
    overdue,
    decide,
    SEARCH,
    rerun,
    CHECKS,
    QUESTION,
    SHORTLIST,
  };
})();

const IDS = ["NTC-0912", "NTC-0955"],
  KW = {
    form: "Legal form",
    place: "Place",
    sector: "Sector",
    role: "Applicant role",
    start: "Start date",
    award: "Award range",
    match: "Co-financing",
  },
  NM = { RL: "R. Lindqvist", AO: "A. Okafor", MH: "M. Haddad", JP: "J. Park" };
const fd = (d) => (d ? Number(d.slice(8, 10)) + " " + MO[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4) : ""),
  ft = (t) => fd(t) + ", " + t.slice(11, 16) + " UTC",
  U = (c) => "USD " + c2(c),
  eq = (a, b) => R.fp(a) === R.fp(b);
const and_ = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  low = (t) => t.charAt(0).toLowerCase() + t.slice(1),
  up = (t) => t.charAt(0).toUpperCase() + t.slice(1),
  dot = (t) => (/[.?!]$/.test(t) ? t : t + "."),
  plu = (n, a) => n + " " + a + (n === 1 ? "" : "s"),
  tidy = (t) =>
    String(t || "")
      .trim()
      .replace(/\s+/g, " ");
const ZN = { "America/New_York": "New York", "Europe/Brussels": "Brussels" },
  PLC = { US: "United States", EEA: "European Economic Area" };
const clo = (n) =>
  !n.closes.at
    ? fd(n.closes.text) + ", time not certain"
    : fd(n.closes.text) + ", " + n.closes.text.slice(11, 16) + " " + ZN[n.closes.zone] + " (" + n.closes.at.slice(11, 16) + " UTC)";
const CUR = (c, x) => x + " " + Math.floor(c / 100).toLocaleString("en-US"),
  rng = (n) =>
    n.max == null && n.min == null
      ? "Not stated"
      : n.min == null
        ? "Up to " + CUR(n.max, n.currency)
        : CUR(n.min, n.currency) + " to " + CUR(n.max, n.currency);
const cnt = (c) => c.met + " met, " + c.unknown + " unknown, " + c.unmet + " not met";
const SAY = (r) => (r === "profile_changed" ? "The project profile has a new version" : R.SAY[r]);
const PERM = ["superseded_notice", "profile_changed", "withdrawn", "closed", "deadline_elapsed"];
const wOf = (S) => R.world(S.mode, S.profs[S.profs.length - 1]);
// the rows of a check at the time it was made
const snap = (id, rev, prof, at) => {
  const w = R.world("next", prof),
    l = w.notices[id].filter((n) => n.rev <= rev),
    f = { attempted: at, lastSuccess: at, complete: true };
  return R.assess({ mode: "ok", now: at, notices: { [id]: l }, profile: prof, feeds: { US: f, EU: f } }, id, rev, prof);
};
const settle = (S) => {
  const w = wOf(S);
  return Object.assign({}, S, {
    checks: S.checks.map((c) => {
      const r = c.endedAt ? [] : R.ended(w, c).filter((x) => PERM.includes(x));
      return r.length ? Object.assign({}, c, { endedAt: w.now, why: r[0] }) : c;
    }),
  });
};
const lastC = (S, id) => S.checks.filter((c) => c.id === id).pop();
const need = (S, id) => R.ended(wOf(S), lastC(S, id)).length > 0,
  canC = (S, id) => R.state(wOf(S), id) === "current_open_notice";
const recheck = (S) => {
  const w = wOf(S);
  let c = S.checks.slice();
  IDS.filter((id) => need(S, id) && canC(S, id)).forEach((id) => {
    const n = R.latest(w, id),
      a = R.assess(w, id, n.rev);
    c.push({
      check: "ELG-" + String(Number(c[c.length - 1].check.slice(4)) + 1).padStart(4, "0"),
      at: w.now,
      id,
      rev: n.rev,
      profileRev: w.profile.rev,
      met: a.count.met,
      unmet: a.count.unmet,
      unknown: a.count.unknown,
      outcome: a.outcome,
    });
  });
  return Object.assign({}, S, { checks: c });
};
const newProf = (S, x, by) => {
  const p = S.profs[S.profs.length - 1];
  return settle(Object.assign({}, S, { profs: S.profs.concat(Object.assign({}, p, x, { rev: p.rev + 1, at: wOf(S).now, by })) }));
};
const answer = (S, cents, src) => {
  const w = wOf(S),
    at = w.now,
    T = w.profile.match === cents ? Object.assign({}, S) : newProf(S, { match: cents }, NM.AO);
  return Object.assign(T, {
    q: Object.assign({}, S.q, {
      n: S.q.n + 1,
      status: "answered",
      ans: { cents, src, at },
      hist: S.q.hist.concat({ t: ft(at) + ", A. Okafor answered: " + U(cents) + ". " + dot(src) }),
    }),
  });
};
const dOn = (S, id) => S.disp.filter((d) => d.id === id && !d.off);
// status of the question, live or kept in a version: open, again (asked again: whatever the last answer was, it does not count) or answered. Headline, figures, steps, rows, card and versions read it
const qSt = (q, day) => {
  const open = q.status === "open",
    again = open && !!q.ans;
  return {
    k: again ? "again" : open ? "open" : "answered",
    open,
    again,
    late: open && day > q.due,
    left: R.days(day || q.due, q.due),
    last: q.ans ? U(q.ans.cents) + (q.ans.src ? ", " + q.ans.src : "") : "",
  };
};
const qOf = (S) => qSt(S.q, wOf(S).now.slice(0, 10));
// state of one kept check: cur, held (kept, not used until the refresh finishes) or end
const ckS = (S, c) => {
  const l = R.ended(wOf(S), c);
  return !l.length ? { k: "cur" } : c.endedAt ? { k: "end", r: c.why } : { k: "held", r: l[0] };
};
// state of one call; the headline, figures, lists, saved versions and refusals all read it
const status = (S, id) => {
  const w = wOf(S),
    n = R.latest(w, id),
    c = lastC(S, id),
    why = R.ended(w, c),
    blk = R.state(w, id) !== "current_open_notice",
    ds = dOn(S, id),
    re = id === "NTC-0912" && qOf(S).again,
    keys = ds.map((d) => d.key),
    pr = re ? Object.assign({}, w.profile, { match: null }) : w.profile,
    a = why.length ? null : R.assess(w, id, c.rev, pr, keys);
  if (a && re)
    a.rows.forEach((r) => {
      if (r.key === "match" && r.outcome === "unknown")
        r.why = "QST-0011 is open again. The last answer does not count until it is confirmed.";
    });
  const miss = a ? a.rows.filter((r) => r.outcome !== "met") : [],
    l = (o) => miss.filter((r) => r.outcome === o).map((r) => low(KW[r.key]));
  return {
    id,
    n,
    c,
    why,
    a,
    ds,
    re,
    keys,
    pr,
    prof: w.profile.rev,
    ex: !!a && a.rows.some((r) => r.excluded && r.outcome === "unmet"),
    k: blk ? "none" : why.length ? "old" : a.outcome,
    unk: l("unknown"),
    un: l("unmet"),
  };
};
const whyT = (x) =>
  x.why
    .map((r) =>
      r === "superseded_notice"
        ? "revision " + x.n.rev + " of the notice has arrived"
        : r === "profile_changed"
          ? "the project profile is now version " + x.prof
          : low(SAY(r)),
    )
    .join(" and ");
const heldT = (x) => [x.ds.length ? plu(x.ds.length, "dispute") : "", x.re ? "QST-0011 open again" : ""].filter(Boolean).join(" and ");
const shown = (x) =>
  x.a
    ? cnt(x.a.count) + (heldT(x) ? ", with " + heldT(x) : "")
    : x.k === "none"
      ? "no result, because " + whyT(x) + ". The check said " + cnt(x.c) + " and was not used"
      : cnt(x.c) + ". Out of date when saved, because " + whyT(x);
const basis = (S, id) => {
  const w = wOf(S);
  return {
    rev: R.latest(w, id).rev,
    prof: w.profile.rev,
    q: id === "NTC-0912" ? S.q.n : 0,
    disp: S.disp.filter((d) => d.id === id).map((d) => d.n + (d.off ? "x" : "")),
  };
};
const lastD = (S, id) => S.decs.filter((d) => d.id === id).pop() || null;
const onC = (c) => "The last check, " + c.check + ", used revision " + c.rev + " and profile version " + c.profileRev;
const DW = { pursue: "Pursue", hold: "Hold", drop: "Drop" };
// one function for the state of a decision
const decS = (S, id) => {
  const d = lastD(S, id);
  if (!d) return { k: "none", t: "undecided.", s: "" };
  const b = basis(S, id);
  if (!eq(b, d.basis)) {
    return {
      k: "ended",
      d,
      t: "undecided again.",
      s:
        "“" +
        DW[d.choice] +
        "” of " +
        fd(d.at) +
        " ended, because " +
        (b.rev !== d.basis.rev
          ? "the notice is now revision " + b.rev
          : b.prof !== d.basis.prof
            ? "the profile is now version " + b.prof
            : !eq(b.disp, d.basis.disp)
              ? "a dispute was recorded or withdrawn"
              : "QST-0011 was " + (qOf(S).open ? "asked" : "answered") + " again") +
        ".",
    };
  }
  return {
    k: d.choice === "pursue" && need(S, id) ? "wait" : "now",
    d,
    t: DW[d.choice] + ".",
    s:
      "A. Okafor, " +
      ft(d.at) +
      ". Reason: " +
      dot(d.reason) +
      (d.choice === "pursue" && need(S, id)
        ? " Do not rely on it until the refresh has finished."
        : d.choice === "pursue"
          ? " Go on with the draft APP-0021. This does not apply and does not close the gap."
          : ""),
  };
};
const live = (S, id) => ["now", "wait"].includes(decS(S, id).k),
  dropped = (S, id) => live(S, id) && lastD(S, id).choice === "drop";
// decisions that a step from S to T ended
const endT = (S, T) => {
  const l = IDS.filter((id) => live(S, id) && !live(T, id));
  return l.length ? " The decision on " + and_(l) + " ended." : "";
};
// everything one shortlist version keeps
const content = (S, notes) => {
  const w = wOf(S);
  return {
    profile: w.profile.rev,
    entries: IDS.map((id, i) => {
      const c = lastC(S, id),
        x = decS(S, id);
      const y = status(S, id);
      return {
        id,
        rev: R.latest(w, id).rev,
        check: c.check,
        crev: c.rev,
        cprof: c.profileRev,
        shown: shown(y),
        st: y.a ? "" : y.k === "none" ? "held" : whyT(y),
        old: !!c.endedAt,
        note: tidy(notes[i]),
        decision: x.k === "none" || x.k === "ended" ? "undecided" : x.d.choice,
        reason: x.k === "none" || x.k === "ended" ? "" : x.d.reason,
      };
    }),
    question: { status: S.q.status, due: S.q.due, ans: S.q.ans ? { cents: S.q.ans.cents, src: S.q.ans.src } : null },
    disputes: S.disp.filter((d) => !d.off).map((d) => ({ id: d.id, key: d.key, why: d.why })),
    calc: "CALC-0118",
  };
};
const lastV = (S) => S.vers[S.vers.length - 1];
// a is the saved version, b is now. A result that is only held back by a stopped refresh is nothing new to save; its return is
const diffC = (a, b) => {
  const o = [];
  if (
    !eq(
      a.entries.map((e) => e.note),
      b.entries.map((e) => e.note),
    )
  )
    o.push("notes");
  if (
    !eq(
      a.entries.map((e) => [e.rev, e.check, e.old]),
      b.entries.map((e) => [e.rev, e.check, e.old]),
    ) ||
    a.entries.some((e, i) => e.st !== b.entries[i].st && b.entries[i].st !== "held")
  )
    o.push("checks");
  if (
    !eq(
      a.entries.map((e) => [e.decision, e.reason]),
      b.entries.map((e) => [e.decision, e.reason]),
    )
  )
    o.push("decisions");
  if (!eq(a.question, b.question)) o.push("question");
  if (a.profile !== b.profile) o.push("project profile");
  if (!eq(a.disputes, b.disputes)) o.push("disputes");
  return o;
};
const REC = () => {
  const S = {
    mode: "ok",
    profs: R.PROFILES.slice(),
    checks: R.CHECKS.slice(),
    disp: [],
    decs: [],
    q: {
      n: 1,
      status: "open",
      due: R.QUESTION.due,
      ans: null,
      hist: [{ t: ft(R.QUESTION.at) + ", R. Lindqvist asked A. Okafor. Answer due " + fd(R.QUESTION.due) + "." }],
    },
    vers: [],
  };
  S.vers = [
    {
      v: R.SHORTLIST.version,
      at: R.SHORTLIST.at,
      by: R.SHORTLIST.owner,
      c: content(
        S,
        R.SHORTLIST.entries.map((e) => e.note),
      ),
    },
  ];
  return S;
};
const PICKS = ["mode", "profs", "checks", "disp", "decs", "q", "vers"],
  pickS = (s) => Object.fromEntries(PICKS.map((k) => [k, s[k]]));
const F0 = () => ({ an: "", as: "", qd: null, dk: "", dr: "", dc: "NTC-0912", xc: "NTC-0912", xh: "", xr: "", rq: null, err: {}, mg: {} });
const NEXT = () => recheck(answer(REC(), 1200000, "Staff time that the project pays, confirmed by the treasurer"));
const MORN = (S) => settle(Object.assign({}, S, { mode: "next" }));
// rule checks, expected against actual, always on the demo data of 15 Dec
const TESTS = (() => {
  const w = R.world("ok"),
    st = (m, id) => R.SAY[R.state(R.world(m), id)],
    ls = (x) => x.rows.map((r) => r.id).join(", ") || "No call",
    all = R.search(w, {}).rows.map((r) => r.id);
  const rev = {};
  Object.keys(w.notices)
    .reverse()
    .forEach((k) => {
      rev[k] = w.notices[k].map((n) => Object.assign({}, n, { issuer: "Another name", promoted: true }));
    });
  const tie = Object.assign({}, w, {
      notices: Object.assign({}, w.notices, { "NTC-0900": [Object.assign({}, R.latest(w, "NTC-0912"), { id: "NTC-0900", rev: 1 })] }),
    }),
    tr = R.search(tie, { geography: "US", to: "2027-02-26", from: "2027-02-26" });
  const at24 = Object.assign({}, R.world("old"), { now: R.LATER }),
    mt = (c) => R.assess(R.world("ok", R.withMatch(c, NM.AO)), "NTC-0912", 3).rows.find((r) => r.key === "match").outcome,
    OW = { met: "Met", unmet: "Not met", unknown: "Unknown" },
    rr = R.rerun(w),
    q = R.QUESTION;
  const same = [R.open("J. Park", "PRJ-023"), R.open("R. Lindqvist", "PRJ-032"), R.open("M. Haddad", "PRJ-023", ["M. Haddad"])].map(
    (x) => x.refused || "opened",
  );
  return [
    ["Open call, NTC-0912", "Open", st("ok", "NTC-0912")],
    ["Co-financing not stated", "Unknown", OW[mt(null)]],
    ["Co-financing one cent short", "Not met", OW[mt(1199999)]],
    ["Co-financing at the exact minimum", "Met", OW[mt(1200000)]],
    ["Withdrawn call, NTC-0877", "Withdrawn by the issuer", st("ok", "NTC-0877")],
    ["US, closes by 31 Dec 2026", "No call", ls(R.search(w, { geography: "US", to: "2026-12-31" }))],
    ["Refresh stopped at page 4 of 9", "The last refresh did not finish", st("partial", "NTC-0912")],
    ["Last refresh exactly 24 hours ago", "Open", R.SAY[R.state(at24, "NTC-0912")]],
    ["Last refresh 24 hours and one second ago", "The notice was last checked too long ago", st("old", "NTC-0912")],
    [
      "Saved search after a new profile version",
      "Results changed, profile changed",
      (rr.same ? "Same results" : "Results changed") + (rr.profileChanged ? ", profile changed" : ", same profile"),
    ],
    [
      "List reversed, issuers renamed, all marked as paying",
      "Same order",
      R.search(Object.assign({}, w, { notices: rev }), {})
        .rows.map((r) => r.id)
        .join() === all.join()
        ? "Same order"
        : "Other order",
    ],
    ["Two calls with the same closing time", "NTC-0900, NTC-0912", ls(tr)],
    [
      "Read-only member, other project, ended access",
      "One answer: " + R.NOTHING,
      [...new Set(same)].length === 1 ? "One answer: " + same[0] : "Different answers",
    ],
    [
      "A bank balance in the profile",
      "Refused",
      R.extraFacts(Object.assign({ bankBalance: 1 }, w.profile)).length ? "Refused" : "Accepted",
    ],
    [
      "Question due 8 Jan 2027, on 8 and 9 Jan",
      "Not overdue, overdue",
      (R.overdue(q, "2027-01-08") ? "Overdue" : "Not overdue") + ", " + (R.overdue(q, "2027-01-09") ? "overdue" : "not overdue"),
    ],
  ];
})();

const START = () =>
  Object.assign(
    {
      who: "RL",
      pj: "PRJ-023",
      ended: [],
      n1: null,
      n2: null,
      co: "",
      vo: "",
      ko: "",
      ro: "",
      quO: false,
      vsO: false,
      dsO: false,
      pfO: false,
      wiO: false,
      rtO: false,
      trO: false,
      qrO: false,
      f1: "",
      f2: "",
      f3: "",
      f4: "",
      f5: "",
      wa: null,
      wd: null,
      ra: "",
      rs: "",
      rd: "",
      rt: null,
      log: [],
    },
    REC(),
    F0(),
  );

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
    const attach = this.rootRef;
    this.rootRef = (el) => {
      attach(el);
      if (!el || this.guarded === el) return;
      this.guarded = el;
      el.addEventListener("mousedown", (e) => {
        const c = !!e.target.closest("button,a,input,select,textarea");
        if (e.detail < 2) this.dn = c;
        else if (this.dn && !c) e.preventDefault();
      });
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
    const S = pickS(s),
      w = wOf(S),
      prof = w.profile,
      nm = NM[s.who],
      acc = R.open(nm, s.pj, s.ended),
      ok = !!acc.ok,
      err = s.err || {},
      mg = s.mg || {},
      day = w.now.slice(0, 10),
      GP = R.gap(),
      n12 = R.latest(w, "NTC-0912"),
      n55 = R.latest(w, "NTC-0955");
    if (!ok && s.tab !== "primary")
      Object.keys(base.is).forEach((k) => {
        base.is[k] = k === "denied";
      }); // without access every state tab is the denied card
    const bad = (e, id) => {
      set({ err: e, mg: {} });
      foc(id + "1569");
    };
    const tell = (at, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc("m" + at + "1569");
    };
    const rec = (at, t, msg, o) => {
      act(ft(w.now) + ", " + nm + ": " + t, Object.assign({ err: {}, mg: { at, t: msg } }, o || {}));
      foc("m" + at + "1569");
    };
    const ed = (f) => (e) => {
      const q = Object.assign({}, err);
      delete q[f];
      set({ [f]: e.target.value, mg: {}, err: q });
    };
    const one = (f) => (e) => {
      if (!(e && e.detail > 1)) f(e);
    }; // the second click of a double click does nothing
    const swp = (x, id) => {
      set(Object.assign(F0(), { who: x }));
      if (id) foc(id + "1569");
    };
    const MHx = s.ended.includes(NM.MH),
      guard = (a) => {
        const r = R.may(nm, a, s.ended);
        return r.refused && ok ? r.refused : "";
      };
    const asp_ = (a, x, id) => {
      const r = guard(a),
        off = x === "MH" && MHx;
      return {
        may: !r,
        no: !!r,
        t: off ? "M. Haddad’s access has ended in this demo, so nobody can do this now." : r,
        can: !off,
        b: "Continue as " + NM[x] + " (demo)",
        sw: one(() => swp(x, id)),
      };
    };
    const deny = (a, at) => {
      const r = guard(a);
      if (!ok) return true;
      if (r) {
        tell(at, r + " Nothing changed.");
        return true;
      }
      return false;
    };
    // ---- one status per call; every card reads it
    const ST = Object.fromEntries(IDS.map((id) => [id, status(S, id)]));
    const CH = (k, ex, t) =>
      k === "met"
        ? { i: "✓", t: t || "Met", bd: "1px solid var(--prit)", rad: "99px", col: "var(--prit)" }
        : k === "unknown"
          ? { i: "?", t: t || "Unknown", bd: "2px dashed var(--wa)", rad: "8px", col: "var(--wa)" }
          : k === "unmet"
            ? {
                i: "✕",
                t: t || (ex ? "Not met: excluded by the notice" : "Not met"),
                bd: "2px solid var(--bad)",
                rad: "0px",
                col: "var(--bad)",
              }
            : {
                i: "–",
                t: t || (k === "none" ? "No result now" : "Check again"),
                bd: "1px dotted var(--mu)",
                rad: "4px",
                col: "var(--mu)",
              };
    const verd = (x) =>
      x.k === "none"
        ? CH("none", 0, "No result now")
        : x.k === "old"
          ? CH("old", 0, "Out of date, check again")
          : x.k === "unmet"
            ? CH("unmet", 0, x.ex ? "Excluded by the notice" : "Does not fit as it stands")
            : x.k === "unknown"
              ? CH("unknown", 0, "Not decided: " + (x.unk.length === 1 ? "one answer is missing" : x.unk.length + " answers are missing"))
              : CH("met", 0, "No condition against it so far");
    const DC = Object.fromEntries(IDS.map((id) => [id, decS(S, id)])),
      gone = (x) => dropped(S, x.id),
      decK = (x) => (live(S, x.id) ? { pursue: "Pursue", hold: "On hold", drop: "Dropped" }[DC[x.id].d.choice] : "");
    const headS = (x) =>
      gone(x)
        ? x.id + " was dropped by A. Okafor on " + fd(DC[x.id].d.at) + "."
        : condS(x) +
          (decK(x)
            ? " A. Okafor " +
              (DC[x.id].d.choice === "hold" ? "put it on hold" : "decided to pursue it") +
              " on " +
              fd(DC[x.id].d.at) +
              (DC[x.id].k === "wait" ? ", but do not rely on that yet" : "") +
              "."
            : "");
    const condS = (x) =>
      x.k === "none"
        ? x.id + " has no result now: " + whyT(x) + "."
        : x.k === "old"
          ? x.id + " must be checked again: " + whyT(x) + "."
          : x.k === "unmet"
            ? x.ex
              ? x.id + " excludes this company."
              : x.id + " does not fit as it stands: " + and_(x.un) + (x.un.length === 1 ? " is" : " are") + " not met."
            : x.k === "unknown"
              ? x.id + " may fit, but " + (x.unk.length === 1 ? "its " + x.unk[0] + " is" : and_(x.unk) + " are") + " unknown."
              : x.id + " has no condition against it so far.";
    const A9 = ST["NTC-0912"],
      B9 = ST["NTC-0955"],
      tA = R.timing(n12),
      tB = R.timing(n55),
      none = tA.when !== "before" && tB.when !== "before",
      QS = qOf(S),
      qo = QS.open,
      moot = gone(A9),
      late = QS.late,
      stale = IDS.filter((id) => ST[id].k === "old"),
      due_ = stale.filter((id) => !gone(ST[id]));
    const min = n12.matchBps ? R.needMatch(prof.request, n12.matchBps) : null,
      nts = (who) =>
        IDS.map((id, i) => {
          const v = s["n" + (i + 1)];
          return who === "RL" && v !== null ? v : lastV(S).c.entries[i].note;
        }),
      now_ = content(S, nts(s.who)),
      dif = diffC(lastV(S).c, now_),
      slT =
        "Version " +
        lastV(S).v +
        (dif.length ? ", with changes not saved: " + and_(dif) : s.who === "RL" ? ", nothing to save" : " is the latest saved version");
    // ---- who has to do what, in order
    const td = [],
      T_ = (x, t) => td.push({ w: x, t });
    if (s.mode === "partial" && !moot) T_("R. Lindqvist", "tries the refresh again. Until then NTC-0912 has no result.");
    if (due_.length)
      T_("R. Lindqvist", "checks " + and_(due_) + " again, because " + [...new Set(due_.map((id) => whyT(ST[id])))].join("; ") + ".");
    if (qo && !moot)
      T_(
        "A. Okafor",
        "answers QST-0011: where the co-financing comes from. Due " +
          fd(S.q.due) +
          (late ? ", overdue." : ", " + (QS.left === 0 ? "today." : plu(QS.left, "day") + " left.")),
      );
    if (!moot && A9.un.includes("award range"))
      T_(
        "R. Lindqvist",
        "changes the amount requested (" + U(prof.request) + "), because this call awards " + rng(n12) + ". Or A. Okafor drops the call.",
      );
    if (!moot && A9.un.includes("co-financing"))
      T_("A. Okafor", "confirms at least " + U(min) + " of co-financing, or drops the call. " + U(prof.match) + " is too little.");
    if (!moot && !QS.again && A9.unk.includes("co-financing") && prof.match != null && prof.match > prof.request)
      T_("A. Okafor", "checks both figures: the co-financing is larger than the amount requested.");
    IDS.filter((id) => !dropped(S, id)).forEach((id) =>
      dOn(S, id).forEach((d) =>
        T_(
          MHx ? "Nobody now" : "M. Haddad",
          MHx
            ? "can withdraw the dispute on " +
                low(KW[d.key]) +
                " of " +
                id +
                ", because the access of M. Haddad has ended. The dispute stays."
            : "keeps or withdraws the dispute on " + low(KW[d.key]) + " of " + id + ".",
        ),
      ),
    );
    const und = IDS.filter((id) => !live(S, id));
    if (und.length)
      T_(
        "A. Okafor",
        "decides on " +
          and_(und) +
          ": pursue, hold or drop." +
          (und.some((id) => ST[id].k !== "met") ? " Pursue is possible only when every condition is met." : ""),
      );
    if (dif.length) T_("R. Lindqvist", "saves the shortlist. Not saved yet: " + and_(dif) + ".");
    if (!td.length) T_("Nobody", "has an open step here. " + slT + ".");
    const kd = (x) => (gone(x) ? "By A. Okafor, " + fd(DC[x.id].d.at) + ". " : decK(x) ? decK(x) + ". " : "");
    // ---- comparison rows
    const chgK = (x) => {
      const o = {};
      if (!x.why.length) return o;
      const old = x.n.rev !== x.c.rev ? w.notices[x.id].find((n) => n.rev === x.c.rev) : null;
      if (old)
        R.changes(old, x.n).forEach((c) => {
          const k = ["min", "max", "currency"].includes(c.key) ? "award" : c.key === "matchBps" ? "match" : null;
          if (k) o[k] = "changed in revision " + x.n.rev;
        });
      const pr = S.profs.find((p) => p.rev === x.c.profileRev);
      if (pr.request !== prof.request) {
        o.award = o.award || "amount requested changed";
        o.match = o.match || "amount requested changed";
      }
      if (pr.match !== prof.match) o.match = "co-financing changed";
      return o;
    };
    const FACT = {
      form: prof.form,
      place: PLC[prof.place],
      sector: prof.sector,
      role: prof.role,
      start: "Planned start " + fd(prof.start),
      award: U(prof.request) + " requested",
      match: prof.match == null ? "Not stated" : U(prof.match) + (QS.again ? ", asked again," : ""),
    };
    const cellV = (x, k) => {
      const r = x.a && x.a.rows.find((q) => q.key === k),
        cl = R.clause(x.id, x.n.rev, k),
        cg = chgK(x)[k] || "",
        d = x.ds.find((q) => q.key === k),
        v = r ? CH(r.outcome, r.excluded) : CH(x.k);
      const L = [
        ["Project fact", FACT[k] + " (profile version " + prof.rev + ")"],
        ["Result", r ? v.t + ". " + r.why : x.k === "none" ? SAY(x.why[0]) + "." : "Not checked yet, because " + whyT(x) + "."],
      ];
      if (k === "match" && x.n.matchBps)
        L.push([
          "The minimum",
          x.n.matchBps / 100 + "% of the amount requested, " + U(prof.request) + ", is " + U(R.needMatch(prof.request, x.n.matchBps)),
        ]);
      if (d) L.push(["Dispute", "M. Haddad: " + dot(d.why)]);
      return Object.assign({}, v, {
        id: x.id,
        whyS: r
          ? r.outcome === "met"
            ? ""
            : k === "award" && x.n.currency !== prof.currency
              ? "In " + x.n.currency + ". No reviewed exchange rate."
              : r.why
          : "",
        why: r ? r.why : x.k === "none" ? "The refresh did not finish." : "The earlier result no longer counts.",
        chg: !!cg,
        chgT: up(cg),
        cn: cl ? "clause " + cl[0] + ", revision " + x.n.rev : "no clause",
        ct: cl ? "“" + cl[1] + "”" : "The notice does not say.",
        dl: kv(L),
      });
    };
    // the versions the last check used, then what has arrived since and is not checked
    const usedS = (x) => {
      const c = x.c,
        nw = [x.n.rev !== c.rev ? "revision " + x.n.rev : "", prof.rev !== c.profileRev ? "profile version " + prof.rev : ""].filter(
          Boolean,
        );
      return (
        x.id +
        ": " +
        (x.a ? "checked" : "last checked") +
        " on revision " +
        c.rev +
        " with profile version " +
        c.profileRev +
        " (" +
        c.check +
        ")." +
        (nw.length ? " Now " + and_(nw) + ", not checked yet." : "") +
        (ckS(S, c).k === "held"
          ? " Not used until the refresh finishes."
          : x.k === "none"
            ? " This check has ended. " + x.id + " can be checked again when the refresh finishes."
            : "")
      );
    };
    const payQ = (x) => {
      const c = R.clause(x.id, x.n.rev, "pay");
      return c ? "Clause " + c[0] + ", revision " + x.n.rev + ": “" + c[1] + "”" : "The notice does not say.";
    };
    const calls = [A9, B9].map((x) => {
      const t = R.timing(x.n),
        c = x.c;
      return {
        t: x.id + (x.n.title ? ", " + x.n.title : ""),
        s: x.n.issuer + ". Revision " + x.n.rev + ".",
        v: verd(x),
        bd: x.k === "unmet" ? "1px solid var(--bad)" : "1px solid var(--ln)",
        c: x.a
          ? shown(x) + ". " + c.check + ", " + ft(c.at) + "."
          : c.check +
            " of " +
            ft(c.at) +
            (ckS(S, c).k === "held" ? " is kept, but not used now." : " has ended. Its result is in “Checks, newest first”."),
        d: kv([
          ["Closes", clo(x.n)],
          ["Award range", rng(x.n)],
          ["First payment", (t.on ? fd(t.on) + ", " + t.late + " days after payroll. " : "") + payQ(x)],
          [
            "Against the gap",
            t.amount === "not_compared"
              ? "Not compared: euros, no reviewed rate"
              : (t.amount === "enough" ? "Lowest award is large enough" : "Lowest award may be too small") +
                (t.when === "before" ? "." : ", but too late"),
          ],
        ]),
      };
    });
    const undT = (l) => (l.length ? "Not listed, because the closing time is not certain: " + and_(l) + "." : "");
    // ---- question
    const qd = s.qd === null ? (S.q.due < day ? "" : S.q.due) : s.qd;
    // ---- decision
    const noP = (x) =>
        x.k === "met"
          ? ""
          : x.k === "none"
            ? "It has no result until the refresh finishes."
            : x.k === "old"
              ? "Its check is out of date. R. Lindqvist checks it again first."
              : [x.un.length ? "Not met: " + and_(x.un) + "." : "", x.unk.length ? "Unknown: " + and_(x.unk) + "." : ""]
                  .filter(Boolean)
                  .join(" "),
      xb = noP(ST[s.xc]);
    // ---- payment
    const wa = s.wa === null ? c2(n12.min) : s.wa,
      wd = s.wd === null ? n12.firstPayment : s.wd,
      wm = R.money(wa),
      we = wm.error ? wm.error : wm.cents === null ? "Enter an amount. Use 0 for no payment." : "",
      wde = R.bankDay(wd).error || "",
      WQ = s.wiO && !we && !wde ? R.whatIf(wd, wm.cents) : null,
      W = WQ && WQ.after,
      WO = !!WQ && WQ.open,
      dual = (e) => [W, WQ.before].map((G) => G.steps.find((q) => q.what === e.what).balance).sort((a, b) => a - b),
      two2 = (e) => dual(e).map(c2).join(" to ");
    const WL = WO ? { steps: W.steps.filter((e) => e.on === wd).concat(WQ.before.steps) } : W; // on payroll day the line shows both orders
    const SP = R.days(R.GAP.from, R.GAP.to),
      X = (d) => (R.days(R.GAP.from, d) * 100) / SP,
      lin = (G) => {
        const a = [[0, R.GAP.opening]];
        let b = R.GAP.opening;
        G.steps.forEach((e) => {
          a.push([X(e.on), b]);
          b = e.balance;
          a.push([X(e.on), b]);
        });
        a.push([100, b]);
        return a;
      },
      vals = [...lin(GP), ...(W ? lin(WL) : [])].map((q) => q[1]),
      hi = Math.max(...vals, 0) * 1.1,
      lo = Math.min(...vals, 0) * 1.25,
      Y = (v) => 100 - ((v - lo) * 100) / (hi - lo),
      PT = (G) =>
        lin(G)
          .map(([a, b]) => a.toFixed(2) + "," + Y(b).toFixed(2))
          .join(" ");
    const WH = { payroll: "Payroll", receipts: "Customer receipts", assumed: "Assumed payment, what if" },
      off = (d) => {
        const n = R.days(R.GAP.payroll.on, d);
        return n === 0 ? "" : n > 0 ? ", " + plu(n, "day") + " after payroll" : ", " + plu(-n, "day") + " before payroll";
      };
    const G0 = W || GP,
      balAt = (d) => {
        let b = R.GAP.opening;
        G0.steps.forEach((e) => {
          if (e.on <= d) b = e.balance;
        });
        return b;
      },
      dts = [
        { on: R.GAP.from, o: 0, b: "Opening balance", c: c2(R.GAP.opening), d: c2(R.GAP.opening) },
        ...G0.steps.map((e, i) => ({
          on: e.on,
          o: i + 1,
          b: WH[e.what] + (e.what === "payroll" ? ", first shortfall" : off(e.on)),
          c: (e.cents > 0 ? "+" : "") + c2(e.cents),
          d: WO && e.on === wd ? two2(e) : c2(e.balance),
        })),
        {
          on: n12.closes.text.slice(0, 10),
          o: 50,
          b: "NTC-0912 closes" + off(n12.closes.text),
          c: "No cash",
          d: c2(balAt(n12.closes.text.slice(0, 10))),
        },
        {
          on: n12.firstPayment,
          o: 51,
          b: "NTC-0912 first payment" + off(n12.firstPayment),
          c: "Not counted",
          d: c2(balAt(n12.firstPayment)),
        },
      ]
        .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.o - b.o))
        .map((r) => Object.assign(r, { a: fd(r.on) }));
    if (W && WQ.lo === 0)
      dts.forEach((r) => {
        r.b = r.b.replace(", first shortfall", WO ? ", shortfall possible" : "");
      });
    const wiO_ = WO
      ? "Between " +
        U(WQ.lo) +
        " and " +
        U(WQ.hi) +
        " is still needed. It is not known whether the money arrives before or after payroll on " +
        fd(wd) +
        "."
      : "";
    // ---- search
    const yr = (d) => (d && d < "1000" ? "Type the year with four digits. This date is not used yet." : ""),
      fE = { f4: yr(s.f4), f5: yr(s.f5) },
      rev = !fE.f4 && !fE.f5 && !!s.f4 && !!s.f5 && s.f4 > s.f5,
      noF = rev || !!fE.f4,
      noT = rev || !!fE.f5;
    if (rev) fE.f5 = "“Closes by” is before “Closes from”. Dates are ignored until this is corrected.";
    const flt = { geography: s.f1, programme: s.f2, instrument: s.f3, from: noF ? "" : s.f4, to: noT ? "" : s.f5 },
      sr = R.search(w, flt),
      tot = R.search(w, {}).rows.length,
      fon = !!(s.f1 || s.f2 || s.f3 || s.f4 || s.f5),
      setF = (f) => (e) => set({ [f]: e.target.value, mg: {} });
    const VAL = (k, v) =>
        k === "closes"
          ? fd(v.text)
          : k === "matchBps"
            ? v == null
              ? "Not stated"
              : v / 100 + "% of request"
            : ["min", "max"].includes(k)
              ? U(v)
              : String(v),
      CK = { closes: "Closing date", matchBps: "Co-financing", min: "Lowest award", max: "Highest award" };
    const rch = (a, b) =>
        R.changes(a, b).map((c) => ({
          a: CK[c.key] || c.key,
          b: VAL(c.key, c.before),
          c: VAL(c.key, c.after),
          d:
            c.key === "closes"
              ? plu(Math.abs(R.days(c.before.text, c.after.text)), "day") + (c.after.text < c.before.text ? " earlier" : " later")
              : c.key === "matchBps"
                ? "Own share needed"
                : c.key === "max"
                  ? prof.request > c.after
                    ? "The request of " + U(prof.request) + " is above it"
                    : "The request of " + U(prof.request) + " is inside the range"
                  : "Check again",
        })),
      L12 = w.notices["NTC-0912"];
    const rr = R.rerun(w),
      RN = (t) => t.replace(/(NTC-\d+) r(\d+) (\w+)/, (_, a, b, c) => a + " revision " + b + ": " + low(R.SAY[c]));
    const vT = (v) =>
      kv([
        ["Saved", ft(v.at) + " by " + v.by],
        [
          "Used by the checks",
          v.c.entries.map((e) => e.check + ": " + e.id + " revision " + e.crev + ", profile version " + e.cprof).join("; "),
        ],
        [
          "Current when saved",
          "Profile version " + v.c.profile + ", " + v.c.entries.map((e) => e.id + " revision " + e.rev).join(", ") + ", " + v.c.calc,
        ],
        ...v.c.entries.flatMap((e) => [
          [e.id + " check", e.check + ": " + e.shown],
          [e.id + " decision", up(e.decision) + (e.reason ? ". Reason: " + e.reason : "")],
          [e.id + " note", e.note || "No note"],
        ]),
        [
          "Question",
          "QST-0011, " +
            {
              open: "open, due " + fd(v.c.question.due),
              again: "open again, due " + fd(v.c.question.due) + ". The last answer did not count: ",
              answered: "answered, ",
            }[qSt(v.c.question).k] +
            qSt(v.c.question).last,
        ],
        ["Disputes", v.c.disputes.length ? v.c.disputes.map((d) => d.id + " " + low(KW[d.key]) + ": " + d.why).join("; ") : "None"],
      ]);
    const saveD = () => {
      const i = [0, 1].find((j) => tidy(nts("RL")[j]).length > 300);
      return i;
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
        den: !ok,
        h1T: ok && s.tab !== "denied" ? "Compare grant calls and keep a private shortlist" : "Grant calls",
        inT: ok && s.tab !== "denied" ? "Check a call against the facts of a project and the day its money is needed. " : "",
        hdP: ok && !["denied", "loading"].includes(s.tab),
        nothing: R.NOTHING,
        today: "Demo clock: " + ft(w.now),
        k1: U(GP.needed),
        k1s: "Before " + fd(R.GAP.payroll.on) + ": " + c2(-GP.min) + " below zero plus " + c2(R.GAP.reserve) + " reserve",
        k2: moot ? "Dropped" : A9.a ? A9.a.count.met + " of 7 met" : A9.k === "none" ? "No result" : "Check again",
        k2s: kd(A9) + (A9.a ? A9.a.count.unknown + " unknown, " + A9.a.count.unmet + " not met" : up(whyT(A9))),
        k3: gone(B9)
          ? "Dropped"
          : B9.a
            ? B9.ex
              ? "Excluded"
              : B9.a.count.met + " of 7 met"
            : B9.k === "none"
              ? "No result"
              : "Check again",
        k3s: kd(B9) + (B9.a ? B9.a.count.unmet + " not met, " + B9.a.count.unknown + " unknown" : up(whyT(B9))),
        k4: tA.late > 0 ? plu(tA.late, "day") + " late" : "In time",
        k4s: "Expected " + fd(tA.on),
        hT:
          headS(A9) +
          " " +
          headS(B9) +
          (none
            ? " Neither is shown to pay before payroll, so " + U(GP.needed) + " is still missing on " + fd(R.GAP.payroll.on) + "."
            : ""),
        hP:
          (A9.k === "unknown" || A9.k === "met" ? "NTC-0912: " + cnt(A9.a.count) + ". It" : "NTC-0912") +
          " expects its first payment on " +
          fd(tA.on) +
          ", " +
          tA.late +
          " days after payroll. " +
          (B9.a
            ? "NTC-0955 " + (B9.ex ? "admits research bodies in the European Economic Area only, and " : "") + "states no payment date."
            : "NTC-0955 states no payment date."),
        gapP: "The " + U(GP.needed) + " itself needs other money. Nobody is assigned to that on this screen.",
        todo: td,
        part: s.mode === "partial",
        ptT:
          "The US refresh of 15 Dec 2026, 10:55 UTC stopped at page 4 of 9 (simulated). " +
          (ckS(S, A9.c).k === "end"
            ? A9.c.check + " has ended, because " + low(SAY(A9.c.why)) + "."
            : A9.c.check + " is kept but not used.") +
          " NTC-0955 comes from the other source" +
          (B9.a ? " and keeps its result." : ", but must be checked again.") +
          " The stopped refresh did not change the shortlist, notes or question.",
        aR: asp_("check", "RL", "hd"),
        rfGo: () => {
          if (deny("check", "top")) return;
          rec(
            "top",
            "tried the refresh again. It finished.",
            "The refresh finished (simulated). NTC-0912 is still revision " +
              n12.rev +
              "." +
              (need(Object.assign({}, S, { mode: "ok" }), "NTC-0912")
                ? " It still has to be checked again."
                : " " + A9.c.check + " counts again."),
            { mode: "ok" },
          );
        },
        mTop: mg.at === "top" ? mg.t : "",
        used:
          A9.a && B9.a
            ? "Used: profile PRF-023 version " +
              A9.c.profileRev +
              ", NTC-0912 revision " +
              A9.c.rev +
              ", NTC-0955 revision " +
              B9.c.rev +
              "."
            : [A9, B9].map(usedS).join(" "),
        calls,
        reY: stale.length > 0,
        reT:
          stale.map((id) => id + " is out of date: " + whyT(ST[id]) + ".").join(" ") +
          (due_.length < stale.length
            ? " " +
              and_(stale.filter((id) => !due_.includes(id))) +
              (stale.length - due_.length > 1
                ? " were dropped, so checking them is optional."
                : " was dropped, so checking it is optional.")
            : "") +
          " Changed conditions are marked below.",
        reB: stale.length > 0,
        reL: "Check " + and_(stale) + " again",
        aC: asp_("check", "RL", "ck"),
        ckGo: () => {
          if (deny("check", "cmp")) return;
          const T = recheck(S),
            nw = T.checks.slice(S.checks.length);
          if (!nw.length) {
            tell("cmp", "Both checks are current. Nothing changed.");
            return;
          }
          const t = nw.map((c) => c.id + ": " + cnt(c) + " (" + c.check + ").").join(" ");
          rec(
            "cmp",
            "checked again. " + t,
            t +
              nw
                .map((c) => status(T, c.id))
                .filter((x) => heldT(x))
                .map((x) => " " + x.id + " counts now as " + shown(x) + ".")
                .join(""),
            { checks: T.checks },
          );
        },
        mCmp: mg.at === "cmp" ? mg.t : "",
        conds: Object.keys(KW).map((k) =>
          Object.assign(ex(k, s.co, "c-" + k), { t: KW[k], a: cellV(A9, k), b: cellV(B9, k), tog: () => set({ co: s.co === k ? "" : k }) }),
        ),
        dsO: s.dsO,
        dsP: s.dsO ? "true" : "false",
        dsT: s.dsO ? "Hide the dispute form" : "Dispute a condition",
        dsF: () => set({ dsO: !s.dsO, mg: {}, err: {} }),
        aD: asp_("dispute", "MH", "dk"),
        dcs: IDS.map((id) => ch(s.dc === id, id, () => set({ dc: id, mg: {} }))),
        dk: s.dk,
        setDk: ed("dk"),
        dr: s.dr,
        setDr: ed("dr"),
        dsGo: () => {
          if (deny("dispute", "dsp")) return;
          const t = tidy(s.dr),
            e = {};
          if (!s.dk) e.dk = "Choose a condition.";
          if (!t) e.dr = "Give a reason.";
          else if (t.length > 300) e.dr = "Use 300 characters or fewer.";
          if (e.dk || e.dr) {
            bad(e, e.dk ? "dk" : "dr");
            return;
          }
          if (S.disp.some((d) => !d.off && d.id === s.dc && d.key === s.dk)) {
            tell("dsp", KW[s.dk] + " of " + s.dc + " is already disputed. Nothing changed.");
            return;
          }
          const T = Object.assign({}, S, {
              disp: S.disp.concat({ n: S.disp.length + 1, id: s.dc, key: s.dk, why: t, at: w.now, rev: ST[s.dc].n.rev }),
            }),
            x = ST[s.dc],
            a = status(T, s.dc).a,
            o = x.a && x.a.rows.find((r) => r.key === s.dk).outcome;
          rec(
            "dsp",
            "disputed " + low(KW[s.dk]) + " of " + s.dc + ". " + dot(t),
            (o === "met"
              ? KW[s.dk] + " of " + s.dc + " now counts as unknown. "
              : o === "unmet"
                ? KW[s.dk] + " of " + s.dc + " stays not met. "
                : o
                  ? KW[s.dk] + " of " + s.dc + " stays unknown. "
                  : "The dispute is kept. It counts when " + s.dc + " has a result. ") +
              (a ? s.dc + ": " + cnt(a.count) + "." : "") +
              endT(S, T),
            { disp: T.disp, dk: "", dr: "" },
          );
        },
        dsl: S.disp.map((d) => ({
          t: "Disputed: " + low(KW[d.key]) + " of " + d.id,
          w:
            "M. Haddad, " +
            ft(d.at) +
            ", on revision " +
            d.rev +
            (d.rev !== ST[d.id].n.rev && !d.off ? " (now revision " + ST[d.id].n.rev + ", the dispute still counts)" : "") +
            ". " +
            dot(d.why),
          n: d.off
            ? "Withdrawn " + ft(d.off) + "."
            : MHx
              ? "It stays. Only M. Haddad could withdraw it, and that access has ended."
              : "Only M. Haddad can withdraw it.",
          b: !d.off && s.who === "MH",
          go: one(() => {
            if (deny("dispute", "dsp")) return;
            const T = Object.assign({}, S, { disp: S.disp.map((q) => (q.n === d.n ? Object.assign({}, q, { off: w.now }) : q)) });
            rec(
              "dsp",
              "withdrew the dispute on " + low(KW[d.key]) + " of " + d.id + ".",
              "The dispute on " + low(KW[d.key]) + " of " + d.id + " is withdrawn. It stays in the list." + endT(S, T),
              { disp: T.disp },
            );
          }),
        })),
        mDsp: mg.at === "dsp" ? mg.t : "",
        qS: qo
          ? moot
            ? "Open, but not needed while NTC-0912 is dropped"
            : (late ? "Open and overdue: A. Okafor, was due " + fd(S.q.due) : "Open: A. Okafor answers by " + fd(S.q.due)) +
              (QS.again ? ". Until A. Okafor answers, the last answer does not count" : "")
          : "Answered: " + U(S.q.ans.cents),
        qTx: R.QUESTION.text,
        qD: kv([
          ["First asked", ft(R.QUESTION.at) + " by " + R.QUESTION.by],
          ["Clause " + R.clause("NTC-0912", n12.rev, "match")[0], "“" + R.clause("NTC-0912", n12.rev, "match")[1] + "”"],
          ["For this request", n12.matchBps / 100 + "% of " + U(prof.request) + " is " + U(min)],
          ...(qo
            ? [
                [
                  "Time left",
                  late ? "None" : plu(QS.left, "day") + ", then " + plu(R.days(S.q.due, n12.closes.text), "day") + " to the closing date",
                ],
              ]
            : []),
          ...(S.q.ans ? [[qo ? "Last answer" : "Source", (qo ? U(S.q.ans.cents) + ". " : "") + S.q.ans.src]] : []),
        ]),
        aA: asp_("answer", "AO", "an"),
        aQ: asp_("ask", "RL", "qd"),
        quY: s.who === "RL" && s.quO,
        quT: s.quO ? "Hide this form" : qo ? "Change the due date" : "Ask again",
        quP: s.quO ? "true" : "false",
        quF: () => set({ quO: !s.quO, qd: null, mg: {}, err: {} }),
        qNo: s.who === "MH",
        qNoT: "Only A. Okafor can answer. Only R. Lindqvist can ask or change the due date.",
        swA: () => swp("AO", "an"),
        swR: () => {
          swp("RL", "qd");
          set({ quO: true });
        },
        anH: qo ? "Answer the question" : "Correct the answer",
        an: s.an,
        setAn: ed("an"),
        as: s.as,
        setAs: ed("as"),
        anGo: () => {
          if (deny("answer", "qst")) return;
          const v = R.money(s.an),
            t = tidy(s.as),
            e = {};
          if (v.error) e.an = v.error;
          else if (v.cents === null)
            e.an = "Blank means not known, and the condition stays unknown. Enter a confirmed amount, or leave the question open.";
          if (!t) e.as = "Say where it comes from, or why there is none.";
          else if (t.length > 200) e.as = "Use 200 characters or fewer.";
          if (e.an || e.as) {
            bad(e, e.an ? "an" : "as");
            return;
          }
          if (!qo && S.q.ans.cents === v.cents && S.q.ans.src === t) {
            tell("qst", "This is already the answer. Nothing changed.");
            return;
          }
          const sm = prof.match === v.cents,
            T = answer(S, v.cents, t);
          rec(
            "qst",
            "answered QST-0011: " + U(v.cents) + ". " + dot(t),
            sm
              ? "The answer is recorded. The amount is the same, so the profile stays at version " + prof.rev + "." + endT(S, T)
              : "The answer is recorded. The project profile is now version " +
                  (prof.rev + 1) +
                  ", so earlier checks no longer count. R. Lindqvist checks the calls again." +
                  endT(S, T),
            Object.assign(T, { an: "", as: "" }),
          );
        },
        asH: qo ? "Change due date" : "Ask again",
        asB: qo ? "Assign to A. Okafor with this date" : "Ask A. Okafor again",
        qd,
        setQd: ed("qd"),
        asGo: () => {
          if (deny("ask", "qst")) return;
          const r = R.due(qd, w);
          if (r.error) {
            bad({ qd: r.error + " Choose a day from " + fd(day) + " to " + fd(n12.closes.text) + "." }, "qd");
            return;
          }
          if (qo && qd === S.q.due) {
            tell("qst", "QST-0011 is already assigned to A. Okafor with this date. Nothing changed.");
            return;
          }
          const T = Object.assign({}, S, { q: Object.assign({}, S.q, { n: S.q.n + (qo ? 0 : 1), status: "open", due: qd }) });
          const t = (qo ? "moved the due date to " : "asked A. Okafor again. Answer due ") + fd(qd) + ".";
          rec(
            "qst",
            (qo ? "QST-0011: " : "QST-0011: ") + t,
            "QST-0011 is assigned to A. Okafor, due " +
              fd(qd) +
              ". " +
              plu(r.daysLeft, "day") +
              " left, then " +
              plu(r.daysToClose, "day") +
              " to the closing date." +
              (qo ? "" : " Until A. Okafor answers, the last answer does not count and co-financing counts as unknown.") +
              endT(S, T),
            { q: Object.assign({}, T.q, { hist: S.q.hist.concat({ t: ft(w.now) + ", R. Lindqvist " + t }) }), qd: null },
          );
        },
        qH: S.q.hist,
        qhY: S.q.hist.length > 1,
        mQst: mg.at === "qst" ? mg.t : "",
        dcl: IDS.map((id) => {
          const x = decS(S, id);
          return { id, t: up(x.t), s: x.s };
        }),
        aX: asp_("decide", "AO", "xr"),
        xcs: IDS.map((id) => ch(s.xc === id, id, () => set({ xc: id, mg: {}, err: {} }))),
        xch: Object.keys(DW).map((c) => ch(s.xh === c, DW[c], () => set({ xh: c, mg: {}, err: {} }))),
        xN: xb
          ? "Pursue is not possible for " + s.xc + " now. " + xb + " Hold and drop are possible."
          : "Pursue, hold and drop are possible for " + s.xc + ". Pursue means going on with the draft APP-0021. It does not apply.",
        xr: s.xr,
        setXr: ed("xr"),
        xGo: () => {
          if (deny("decide", "dec")) return;
          const t = tidy(s.xr),
            x = ST[s.xc];
          if (!s.xh) {
            bad({ xh: "Choose pursue, hold or drop." }, "xh");
            return;
          }
          if (!t) {
            bad({ xr: "Give a reason." }, "xr");
            return;
          }
          if (t.length > 300) {
            bad({ xr: "Use 300 characters or fewer." }, "xr");
            return;
          }
          const r = R.decide(nm, s.xh, t, Object.assign({}, w, { profile: x.pr }), x.c, x.keys, s.ended);
          if (r.refused) {
            tell("dec", "Pursue refused for " + s.xc + ". " + (noP(x) || r.refused) + " Nothing changed.");
            return;
          }
          const c = decS(S, s.xc);
          if (live(S, s.xc) && c.d.choice === r.choice && c.d.reason === r.reason) {
            tell("dec", "This decision is already recorded. Nothing changed.");
            return;
          }
          rec(
            "dec",
            "decided on " + s.xc + ": " + low(DW[r.choice]) + ". " + dot(r.reason),
            s.xc +
              ": " +
              low(DW[r.choice]) +
              ", recorded for revision " +
              x.n.rev +
              " and profile version " +
              prof.rev +
              "." +
              (x.a ? "" : " " + onC(x.c) + ".") +
              " A later change ends it.",
            {
              decs: S.decs.concat({
                id: s.xc,
                on: x.a ? "" : onC(x.c),
                choice: r.choice,
                reason: r.reason,
                at: w.now,
                basis: basis(S, s.xc),
              }),
              xh: "",
              xr: "",
            },
          );
        },
        mDec: mg.at === "dec" ? mg.t : "",
        xp: S.decs
          .filter((d) => lastD(S, d.id) !== d || decS(S, d.id).k === "ended")
          .map((d) => ({
            t:
              ft(d.at) +
              ", A. Okafor on " +
              d.id +
              ": " +
              low(DW[d.choice]) +
              ". " +
              dot(d.reason) +
              " Recorded for revision " +
              d.basis.rev +
              " and profile version " +
              d.basis.prof +
              "." +
              (d.on ? " " + d.on + "." : ""),
          })),
        xpY: S.decs.some((d) => lastD(S, d.id) !== d || decS(S, d.id).k === "ended"),
        slS: slT,
        slDue: fd(S.q.due) + (!qo ? " (answered)" : moot ? " (not needed now)" : ""),
        aS: asp_("save", "RL", "n1"),
        n1: nts("RL")[0],
        setN1: ed("n1"),
        n2: nts("RL")[1],
        setN2: ed("n2"),
        sn1: lastV(S).c.entries[0].note || "No note",
        sn2: lastV(S).c.entries[1].note || "No note",
        slGo: () => {
          if (deny("save", "sl")) return;
          const i = saveD();
          if (i !== undefined) {
            bad({ ["n" + (i + 1)]: "Use 300 characters or fewer." }, "n" + (i + 1));
            return;
          }
          if (!dif.length) {
            tell("sl", "Nothing has changed since version " + lastV(S).v + ". No new version was made.", { n1: null, n2: null });
            return;
          }
          const v = lastV(S).v + 1;
          rec(
            "sl",
            "saved SHL-0003 version " + v + " (simulated). Changed: " + and_(dif) + ".",
            "SHL-0003 version " + v + " is saved in this demo only. Changed: " + and_(dif) + ". Version " + (v - 1) + " stays readable.",
            { vers: S.vers.concat({ v, at: w.now, by: nm, c: now_ }), n1: null, n2: null },
          );
        },
        mSl: mg.at === "sl" ? mg.t : "",
        vsO: s.vsO,
        vsT: s.vsO ? "Hide saved versions" : "Show saved versions",
        vsP: s.vsO ? "true" : "false",
        vsF: () => set({ vsO: !s.vsO }),
        vers: S.vers
          .slice()
          .reverse()
          .map((v) =>
            Object.assign(ex(v.v, s.vo, "v-" + v.v), {
              t: "Version " + v.v,
              s: ft(v.at) + ", " + v.by,
              st: v === lastV(S) ? "Latest" : "Replaced, kept",
              col: v === lastV(S) ? "var(--prit)" : "var(--mu)",
              d: vT(v),
              tog: () => set({ vo: s.vo === v.v ? "" : v.v }),
            }),
          ),
        pyT:
          "NTC-0912 expects its first payment on " +
          fd(tA.on) +
          ", " +
          tA.late +
          " days after payroll. " +
          U(GP.needed) +
          " is still missing.",
        needT:
          c2(-GP.min) +
          " below zero on " +
          fd(R.GAP.payroll.on) +
          " plus the reserve of " +
          c2(R.GAP.reserve) +
          " is " +
          c2(GP.needed) +
          ". A shortfall is a balance below the reserve.",
        payC: payQ(A9) + " " + payQ(B9).replace("The notice does", "The notice of NTC-0955 does"),
        payD: fd(R.GAP.payroll.on),
        fpD: fd(tA.on),
        resT: U(R.GAP.reserve),
        x0: fd(R.GAP.from),
        x1: fd(R.GAP.to),
        zy: Y(0).toFixed(2),
        ry: Y(R.GAP.reserve).toFixed(2),
        px: X(R.GAP.payroll.on).toFixed(2),
        fx: X(tA.on).toFixed(2),
        ptB: PT(GP),
        ptW: W ? PT(WL) : "",
        wiL: !!W,
        dtC: W ? ", with the what-if payment (an assumption)" : "",
        dts,
        chartAlt:
          "Balance in USD from " +
          fd(R.GAP.from) +
          " to " +
          fd(R.GAP.to) +
          ". Opening " +
          c2(R.GAP.opening) +
          ". " +
          GP.steps.map((e) => WH[e.what] + " on " + fd(e.on) + " brings it to " + c2(e.balance)).join(". ") +
          ". Reserve " +
          c2(R.GAP.reserve) +
          ". NTC-0912 expects its first payment on " +
          fd(tA.on) +
          "." +
          (W
            ? " What if: " +
              (WO ? wiO_ + " " : "") +
              W.steps.map((e) => WH[e.what] + " on " + fd(e.on) + ", balance " + (WO && e.on === wd ? two2(e) : c2(e.balance))).join(". ") +
              "."
            : ""),
        wiO: s.wiO,
        wiP: s.wiO ? "true" : "false",
        wiT: s.wiO ? "Hide the what-if" : "Try an earlier payment (what if)",
        wiF: () => set({ wiO: !s.wiO, mg: {} }),
        wa,
        setWa: ed("wa"),
        wd,
        setWd: ed("wd"),
        wiR: WO
          ? "With " + U(wm.cents) + " on " + fd(wd) + ", " + low(wiO_) + " Balance on " + fd(R.GAP.to) + ": " + U(W.close) + "."
          : W
            ? "With " +
              U(wm.cents) +
              " on " +
              fd(wd) +
              " the balance on payroll day is " +
              c2(W.steps.find((e) => e.what === "payroll").balance) +
              " and the reserve is " +
              c2(R.GAP.reserve) +
              ". " +
              U(W.needed) +
              " would still be missing before payroll. " +
              (W.breach ? "First shortfall " + fd(W.breach.on) + "." : "No shortfall.") +
              " Balance on " +
              fd(R.GAP.to) +
              ": " +
              U(W.close) +
              "."
            : "No result until both fields are valid.",
        rtO: s.rtO,
        rtP: s.rtO ? "true" : "false",
        rtT: s.rtO ? "Hide the exchange rate" : "Try an exchange rate for NTC-0955",
        rtF: () => set({ rtO: !s.rtO, rt: null, err: {}, mg: {} }),
        ra: s.ra,
        rs: s.rs,
        rd: s.rd,
        ...Object.fromEntries(
          ["ra", "rs", "rd"].map((f) => [
            "set" + up(f),
            (e) => {
              const q = Object.assign({}, err);
              delete q[f];
              set({ [f]: e.target.value, rt: null, mg: {}, err: q });
            },
          ]),
        ),
        rtGo: () => {
          const r = R.convert(n55.min, n55.max, s.ra, s.rs, s.rd, day);
          if (r.err) {
            const e = { ra: r.err.rate || "", rs: r.err.source || "", rd: r.err.on || "" };
            bad(e, e.ra ? "ra" : e.rs ? "rs" : "rd");
            return;
          }
          set({ rt: Object.assign(r, { ra: s.ra.trim(), rs: tidy(s.rs), rd: s.rd }), err: {}, mg: {} });
          foc("rt1569");
        },
        rtR: s.rt
          ? "Assumption, " +
            s.rt.rs +
            ", " +
            fd(s.rt.rd) +
            ": at " +
            s.rt.ra +
            ", " +
            rng(n55) +
            " is " +
            U(s.rt.min) +
            " to " +
            U(s.rt.max) +
            ". " +
            {
              yes: "The whole range is at least " + U(GP.needed) + ".",
              part: "Only the upper part is at least " + U(GP.needed) + ".",
              no: "All of it is below " + U(GP.needed) + ".",
            }[s.rt.coversNeed] +
            " The notice states no payment date. The award range stays unknown" +
            (B9.ex ? " and NTC-0955 stays excluded." : ".")
          : "",
        f1: s.f1,
        f2: s.f2,
        f3: s.f3,
        f4: s.f4,
        f5: s.f5,
        setF1: setF("f1"),
        setF2: setF("f2"),
        setF3: setF("f3"),
        setF4: setF("f4"),
        setF5: setF("f5"),
        frT: !sr.rows.length
          ? "No call matches these filters. They hide all " +
            tot +
            " calls." +
            (s.f3 === "services contract" ? " Services contracts are tenders and are not listed here." : "")
          : fon
            ? "Showing " + sr.rows.length + " of " + tot + " calls." + (noF || noT ? " Not every date is used, see above." : "")
            : "All " + tot + " calls in the catalogue. A tender is not a call and is left out.",
        frU: undT(sr.undated),
        qrU: undT(rr.undated),
        frC: fon,
        frGo: () => {
          set({ f1: "", f2: "", f3: "", f4: "", f5: "", mg: {} });
          foc("fr1569");
        },
        res: sr.rows.map((r) => {
          const n = R.latest(w, r.id),
            cu = r.state === "current_open_notice";
          return Object.assign(ex(r.id, s.ro, "n-" + r.id), {
            t: r.id + ", " + n.programme,
            s: (n.closes.at ? "Closes " : "") + clo(n),
            st: r.state === "withdrawn" ? "Withdrawn" : r.state === "refresh_incomplete" ? "Refresh not finished" : R.SAY[r.state],
            col: cu ? "var(--prit)" : r.state === "withdrawn" ? "var(--bad)" : "var(--wa)",
            tog: () => set({ ro: s.ro === r.id ? "" : r.id }),
            d: kv([
              ["Issuer", n.issuer],
              ["Revision", n.rev + ", issued " + ft(n.revisedAt)],
              ["Place", (n.geography || []).map((g) => PLC[g]).join(", ")],
              ["Award range", rng(n)],
              ["Source", n.source + " catalogue"],
            ]),
            n: IDS.includes(r.id)
              ? "It is in the comparison above."
              : r.state === "withdrawn"
                ? "Withdrawn by the issuer on " + fd(n.revisedAt) + ". It can be read, not compared or added to the shortlist."
                : "It can be read. It is not compared: " + low(R.SAY[r.state]) + ".",
          });
        }),
        qrT:
          "Grants in the United States that close by " +
          fd(R.SEARCH.filters.to) +
          ". Saved with profile version " +
          R.SEARCH.profileRev +
          ". The profile is now version " +
          prof.rev +
          ".",
        qrO: s.qrO ? "Hide the new results" : "Run it again",
        qrP: s.qrO ? "true" : "false",
        qrF: () => set({ qrO: !s.qrO }),
        qrY: s.qrO,
        qrR:
          (rr.same ? "The results are the same." : "The results have changed.") +
          (rr.profileChanged ? " The profile has changed too. The search does not use it, but the checks do." : ""),
        qrs: [
          { a: "Saved " + fd(R.SEARCH.at), b: R.SEARCH.results.map(RN).join("; ") },
          { a: "Now, " + fd(w.now), b: rr.now.map(RN).join("; ") },
        ],
        r4Y: L12.length > 2,
        r34: L12.length > 2 ? rch(L12[1], L12[2]) : [],
        r23: rch(L12[0], L12[1]),
        cks: S.checks
          .slice()
          .reverse()
          .map((c) => {
            const a = snap(
                c.id,
                c.rev,
                S.profs.find((p) => p.rev === c.profileRev),
                c.at,
              ),
              q = ckS(S, c),
              cu = q.k === "cur",
              on = cu ? heldT(ST[c.id]) : "";
            return Object.assign(ex(c.check, s.ko, "k-" + c.check), {
              t: c.check + ", " + c.id,
              s: cnt(c) + ". Revision " + c.rev + ", profile " + c.profileRev,
              st: cu ? (on ? "Current, not all counts" : "Current") : q.k === "end" ? "Ended" : "Kept, not used now",
              col: cu ? "var(--prit)" : "var(--mu)",
              tog: () => set({ ko: s.ko === c.check ? "" : c.check }),
              d: kv([
                ["Checked", ft(c.at)],
                [
                  "State",
                  cu
                    ? on
                      ? "Current. With " + on + " it counts as " + cnt(ST[c.id].a.count)
                      : "Current"
                    : q.k === "end"
                      ? "Ended " + ft(c.endedAt) + ": " + low(SAY(q.r))
                      : SAY(q.r),
                ],
                ...a.rows.map((r) => [
                  KW[r.key],
                  { met: "Met", unmet: r.excluded ? "Not met, excluded by the notice" : "Not met", unknown: "Unknown" }[r.outcome] +
                    ". " +
                    r.why,
                ]),
              ]),
            });
          }),
        pv: prof.rev,
        pf: kv([
          ["Legal form", prof.form],
          ["Place", PLC[prof.place]],
          ["Sector", prof.sector],
          ["Applicant role", prof.role],
          ["Planned start", fd(prof.start)],
          ["Currency", prof.currency],
          ["Amount requested", U(prof.request)],
          ["Co-financing", prof.match == null ? "Not stated" : U(prof.match) + (QS.again ? ", asked again" : "")],
        ]),
        pfO: s.pfO,
        pfP: s.pfO ? "true" : "false",
        pfT: s.pfO ? "Hide versions and request" : "Show versions and request",
        pfF: () => set({ pfO: !s.pfO, rq: null, mg: {}, err: {} }),
        aP: asp_("check", "RL", "rq"),
        rq: s.rq === null ? c2(prof.request) : s.rq,
        setRq: ed("rq"),
        pfGo: () => {
          if (deny("check", "prf")) return;
          const v = R.money(s.rq === null ? c2(prof.request) : s.rq);
          if (v.error || !v.cents) {
            bad({ rq: v.error || "Enter an amount above zero." }, "rq");
            return;
          }
          if (v.cents === prof.request) {
            tell("prf", "Version " + prof.rev + " already states " + U(v.cents) + ". Nothing changed.");
            return;
          }
          const T = newProf(S, { request: v.cents }, nm);
          rec(
            "prf",
            "saved PRF-023 version " + (prof.rev + 1) + ". Amount requested " + U(v.cents) + ".",
            "PRF-023 version " +
              (prof.rev + 1) +
              " is saved in this demo. Earlier checks no longer count. Check both calls again." +
              endT(S, T),
            Object.assign(T, { rq: null }),
          );
        },
        mPrf: mg.at === "prf" ? mg.t : "",
        pvs: S.profs
          .slice()
          .reverse()
          .map((q) => ({
            t:
              "Version " +
              q.rev +
              ", " +
              ft(q.at) +
              ", " +
              q.by +
              ": requested " +
              U(q.request) +
              ", co-financing " +
              (q.match == null ? "not stated" : U(q.match)) +
              (q.rev === prof.rev ? " (current)." : "."),
          })),
        trT: TESTS.filter((t) => t[1] === t[2]).length + " of " + TESTS.length + " cases as expected.",
        trO: s.trO ? "Hide expected and actual" : "Show expected and actual",
        trP: s.trO ? "true" : "false",
        trY: s.trO,
        trF: () => set({ trO: !s.trO }),
        trs: TESTS.map((t) => ({ a: t[0], b: t[1], c: t[2], d: t[1] === t[2] ? "Same" : "Different" })),
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who) swp(e.target.value, "who");
        },
        pj: s.pj,
        setPj: (e) => {
          set(Object.assign(F0(), { pj: e.target.value }));
          foc("pj1569");
        },
        dmN: s.mode === "ok",
        dmE: !MHx,
        dmL:
          s.mode === "next"
            ? "The demo clock only moves forward. Use Reset demo to go back to 15 Dec 2026."
            : s.mode === "partial"
              ? "The refresh has stopped. Try it again in the first card."
              : "",
        dmNx: () => {
          tell(
            "dem",
            "It is now 16 Dec 2026, 06:00 UTC (simulated). Revision 4 of NTC-0912 has arrived, and " +
              (A9.c.endedAt ? "the call must be checked again." : A9.c.check + " ended.") +
              endT(S, MORN(S)),
            MORN(S),
          );
        },
        dmPt: () => {
          tell("dem", "The US refresh of 10:55 UTC stopped at page 4 of 9 (simulated). NTC-0912 has no result now.", { mode: "partial" });
        },
        dmEn: () => {
          tell(
            "dem",
            "The access of M. Haddad has ended (simulated). View the screen as M. Haddad to see what is left." +
              (s.who === "MH" ? " " : ""),
            { ended: [NM.MH] },
          );
          if (s.who === "MH") foc("den1569");
        },
        mDem: ok && mg.at === "dem" ? mg.t : "",
        dw: Object.fromEntries(
          [
            ["qd", qd],
            ["wd", wd],
            ["rd", s.rd],
            ["f4", s.f4],
            ["f5", s.f5],
          ].map(([a, b]) => [a, b && !yr(b) ? "(" + fd(b) + ")" : ""]),
        ),
        err: Object.assign({}, err, fE, s.wiO ? { wa: we, wd: wde } : {}),
        back: {
          next: this.back(Object.assign(NEXT(), { who: "AO" }), "hd1569"),
          emp: this.back({ f1: "US", f5: "2026-12-31" }, "fr1569"),
          den: this.back({ who: "JP" }, "den1569"),
          stale: this.back(Object.assign(MORN(REC()), { who: "RL", co: "award" }), "ck1569"),
          rec: this.back({ mode: "partial" }, "hd1569"),
        },
      },
    );
    Object.keys(out).forEach((k) => {
      if (/Go$|^sw[AR]$|^dm(Nx|Pt|En)$/.test(k)) out[k] = one(out[k]);
    });
    out.inv = {};
    Object.keys(out).forEach((k) => {
      const q = out[k];
      if (typeof q === "string") out.inv[k] = q && q !== "false" ? "true" : "false";
      else if (k === "err" && q) out.inv.err = Object.fromEntries(Object.keys(q).map((j) => [j, q[j] ? "true" : "false"]));
    });
    return out;
  }
}
