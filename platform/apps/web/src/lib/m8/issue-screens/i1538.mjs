// #1538 Point-in-time input picker and dated study: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const NOW = "2026-12-15T11:00:00Z";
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

  const W = { "10-21": "+02:00", "10-28": "+01:00", "11-04": "+01:00", "11-18": "+01:00" };
  const row = (n, entityId, wk, rev, correctionOf, value, publishedAt, retrievedAt) => ({
    deliveryId: "DEL-" + String(n).padStart(2, "0"),
    entityId,
    period: "2026-" + wk,
    revisionId: rev,
    correctionOf,
    kind: value === null ? "retraction" : "value",
    value,
    unit: "USD-thousand",
    eventAt: "2026-" + wk + "T16:00:00" + W[wk],
    publishedAt,
    retrievedAt,
    timeZone: "Europe/Paris",
    transformationVersion: "clean-1",
  });
  const P1 = ["2026-10-22T09:00:00+02:00", "2026-10-22T07:10:00Z"],
    P2 = ["2026-10-29T09:00:00+01:00", "2026-10-29T08:10:00Z"],
    P3 = ["2026-11-05T09:00:00+01:00", "2026-11-05T08:10:00Z"],
    P4 = ["2026-11-19T09:00:00+01:00", "2026-11-19T08:10:00Z"];
  const TAPE = [
    row(1, "Aster", "10-21", "AST-1021-r1", null, "100", "2026-10-25T02:30:00+02:00", "2026-10-25T03:00:00Z"),
    row(2, "Aster", "10-21", "AST-1021-r2", "AST-1021-r1", "104", "2026-10-25T02:30:00+01:00", "2026-10-25T03:00:00Z"),
    row(3, "Briar", "10-21", "BRI-1021-r1", null, "200", ...P1),
    row(4, "Clove", "10-21", "CLO-1021-r1", null, "80", ...P1),
    row(5, "Dahlia", "10-21", "DAH-1021-x1", "DAH-1021-r1", null, "2026-10-23T09:00:00+02:00", "2026-10-23T07:10:00Z"),
    row(6, "Dahlia", "10-21", "DAH-1021-r1", null, "150", "2026-10-22T09:00:00+02:00", "2026-10-24T06:00:00Z"),
    row(7, "Fern", "10-21", "FER-1021-r1", null, "60", ...P1),
    row(8, "Aster", "10-28", "AST-1028-r1", null, "108", ...P2),
    row(9, "Briar", "10-28", "BRI-1028-r1", null, "206", ...P2),
    row(10, "Clove", "10-28", "CLO-1028-r1", null, "90", ...P2),
    row(11, "Clove", "10-28", "CLO-1028-r2", "CLO-1028-r1", "84", "2026-10-30T09:00:00+01:00", "2026-10-30T08:10:00Z"),
    row(12, "Clove", "10-28", "CLO-1028-r2", "CLO-1028-r1", "84", "2026-10-30T09:00:00+01:00", "2026-10-31T02:05:00Z"),
    row(13, "Aster", "11-04", "AST-1104-r1", null, "112", ...P3),
    row(14, "Briar", "11-04", "BRI-1104-r1", null, "212", ...P3),
    row(15, "Clove", "11-04", "CLO-1104-r1", null, "88", ...P3),
    row(16, "Dahlia", "11-04", "DAH-1104-r1", null, "160", ...P3),
    row(17, "Fern", "11-04", "FER-1104-r1", null, "58", ...P3),
    row(18, "Dahlia", "10-28", "DAH-1028-r1", null, "156", "2026-10-29T09:00:00+01:00", "2026-11-14T06:00:00Z"),
    row(19, "Briar", "11-04", "BRI-1104-r2", "BRI-1104-r1", "213", "2026-11-16T09:00:00+01:00", "2026-11-16T08:10:00Z"),
    row(20, "Aster", "11-18", "AST-1118-r1", null, "113", ...P4),
    row(21, "Briar", "11-18", "BRI-1118-r1", null, "211", ...P4),
    row(22, "Clove", "11-18", "CLO-1118-r1", null, "83", ...P4),
    row(23, "Briar", "11-18", "BRI-1118-r2", "BRI-1118-r1", "204", "2026-12-08T09:00:00+01:00", "2026-12-08T08:10:00Z"),
    row(24, "Briar", "11-18", "BRI-1118-r2", "BRI-1118-r1", "204", "2026-12-08T09:00:00+01:00", "2026-12-09T02:05:00Z"),
  ];
  const LATE = row(25, "Aster", "11-18", "AST-1118-r2", "AST-1118-r1", "114", "2026-12-15T09:30:00+01:00", "2026-12-15T10:50:00Z");
  const UNIVERSE = [
    { entityId: "Aster", from: "2026-01-01", to: null, toKnownAt: null },
    { entityId: "Briar", from: "2026-01-01", to: null, toKnownAt: null },
    { entityId: "Clove", from: "2026-01-01", to: null, toKnownAt: null },
    { entityId: "Dahlia", from: "2026-01-01", to: "2026-11-18", toKnownAt: "2026-11-16T15:00:00Z" },
    { entityId: "Fern", from: "2026-01-01", to: "2026-11-04", toKnownAt: "2026-10-30T16:00:00Z" },
  ];
  const CALENDAR = { id: "CAL-WOB-2026", closed: ["2026-11-11"] };
  const WEEKS = ["2026-10-21", "2026-10-28", "2026-11-04", "2026-11-11"],
    OUTCOME = "2026-11-18",
    MAXAGE = 14;
  const FIRST_OUTCOME = "2026-11-19T08:00:00Z"; // first publication of any outcome, in UTC
  const STUDY = {
    id: "STY-0440",
    cutoff: "2026-11-13T17:00:00Z",
    outcomeCutoff: "2026-11-19T17:00:00Z",
    savedAt: "2026-11-20T10:00:00Z",
    by: "R. Lindqvist",
  };
  const REVISED = { id: "STY-0441", cutoff: STUDY.cutoff, outcomeCutoff: "2026-12-11T17:00:00Z" };

  const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/,
    DEC = /^-?(0|[1-9][0-9]{0,30})(\.[0-9]{1,18})?$/,
    DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
  const INST = /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([01][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])(Z|[+-](0[0-9]|1[0-4]):[0-5][0-9])$/;
  const KEYS = [
    "correctionOf",
    "deliveryId",
    "entityId",
    "eventAt",
    "kind",
    "period",
    "publishedAt",
    "retrievedAt",
    "revisionId",
    "timeZone",
    "transformationVersion",
    "unit",
    "value",
  ];
  const fail = (code, field, at) => {
    throw { rule: 1, code, field, at: at || null };
  };
  const keys = (v, want, f) => {
    if (v === null || typeof v !== "object" || Array.isArray(v) || Object.keys(v).sort().join() !== [...want].sort().join())
      fail("INPUT_FIELDS", f);
  };
  const id = (v, f) => (typeof v === "string" && ID.test(v) ? v : fail("INVALID_IDENTITY", f));
  const day = (v, f) => {
    if (typeof v !== "string" || !DAY.test(v)) fail("INVALID_DATE", f);
    const d = new Date(v + "T00:00:00Z");
    return v >= "0001-01-01" && !isNaN(d) && d.toISOString().slice(0, 10) === v ? v : fail("INVALID_DATE", f);
  };
  const instant = (v, f) => {
    const p = typeof v === "string" ? INST.exec(v) : null;
    if (!p) fail("INVALID_INSTANT", f);
    day(p[1], f);
    return ms(v) / 1000;
  };
  const fmts = new Map();
  function offset(zone, sec, f) {
    let g = fmts.get(zone);
    if (!g) {
      if (!/^[A-Z][A-Za-z_]+(\/[A-Z][A-Za-z_]+)+$|^UTC$/.test(zone)) fail("INVALID_TIME_ZONE", f);
      try {
        g = new Intl.DateTimeFormat("en-US", {
          timeZone: zone,
          hourCycle: "h23",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
      } catch (e) {
        fail("INVALID_TIME_ZONE", f);
      }
      fmts.set(zone, g);
    }
    const p = Object.fromEntries(g.formatToParts(new Date(sec * 1000)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000 - sec;
  }
  function zoned(v, zone, f) {
    const sec = instant(v, f),
      sg = v.endsWith("Z") ? 0 : v[19] === "-" ? -1 : 1,
      wr = sg === 0 ? 0 : sg * (+v.slice(20, 22) * 3600 + +v.slice(23, 25) * 60);
    const real = offset(zone, sec, f); // also checks the zone name when the time ends in Z
    if (sg !== 0 && wr !== real) fail("OFFSET_ZONE_MISMATCH", f);
    return sec;
  }
  function parse(r) {
    try {
      keys(r, KEYS, "row");
      ["deliveryId", "entityId", "revisionId", "unit", "transformationVersion"].forEach((k) => id(r[k], k));
      day(r.period, "period");
      if (r.correctionOf !== null) id(r.correctionOf, "correctionOf");
      if (typeof r.timeZone !== "string") fail("INVALID_TIME_ZONE", "timeZone");
      if (r.kind === "value") {
        if (typeof r.value !== "string" || !DEC.test(r.value)) fail("INVALID_VALUE", "value");
        if (r.correctionOf === r.revisionId) fail("CORRECTION_CYCLE", "correctionOf");
      } else if (r.kind === "retraction") {
        if (r.value !== null) fail("INVALID_VALUE", "value");
        if (r.correctionOf === null) fail("RETRACTION_TARGET_REQUIRED", "correctionOf");
      } else fail("INVALID_KIND", "kind");
      zoned(r.eventAt, r.timeZone, "eventAt");
      const published = zoned(r.publishedAt, r.timeZone, "publishedAt"),
        retrieved = instant(r.retrievedAt, "retrievedAt");
      if (retrieved < published) fail("RETRIEVED_BEFORE_PUBLISHED", "retrievedAt");
      return { row: r, published, retrieved };
    } catch (e) {
      if (e && e.rule && !e.at) e.at = r && r.deliveryId;
      throw e;
    }
  }
  const content = (k) => canon({ ...k.row, deliveryId: null, retrievedAt: null });
  /** Returns the view, or {refused:{code,field,at}}. One bad row refuses the whole selection. `written` is the faulty reader of the recovery example. */
  function view(q, written) {
    try {
      keys(q, ["purpose", "cutoff", "maxAgeDays", "calendar", "universe", "periods", "rows"], "request");
      if (q.purpose !== "input" && q.purpose !== "target") fail("INVALID_PURPOSE", "purpose");
      const cut = instant(q.cutoff, "cutoff");
      if (!Number.isInteger(q.maxAgeDays) || q.maxAgeDays < 0 || q.maxAgeDays > 3660) fail("INVALID_INTEGER", "maxAgeDays");
      keys(q.calendar, ["id", "closed"], "calendar");
      id(q.calendar.id, "calendar.id");
      const closed = new Set(q.calendar.closed.map((d) => day(d, "calendar.closed"))),
        periods = [...new Set(q.periods.map((d) => day(d, "periods")))].sort(cmp);
      if (periods.length !== q.periods.length || !periods.length) fail("DUPLICATE_OR_EMPTY", "periods");
      const uni = new Map();
      for (const m of q.universe) {
        keys(m, ["entityId", "from", "to", "toKnownAt"], "universe");
        if (uni.has(id(m.entityId, "universe.entityId"))) fail("DUPLICATE_OR_EMPTY", "universe");
        day(m.from, "universe.from");
        if ((m.to === null) !== (m.toKnownAt === null)) fail("INPUT_FIELDS", "universe.toKnownAt");
        if (m.to !== null && day(m.to, "universe.to") <= m.from) fail("DATE_RANGE", "universe.to");
        uni.set(m.entityId, { from: m.from, to: m.to !== null && instant(m.toKnownAt, "universe.toKnownAt") <= cut ? m.to : null });
      }
      const member = (e, p) => {
        const m = uni.get(e);
        return !!m && m.from <= p && (m.to === null || p < m.to);
      };
      const all = q.rows.map(parse);
      if (new Set(all.map((k) => k.row.deliveryId)).size !== all.length) fail("DUPLICATE_OR_EMPTY", "deliveryId");
      all.sort((a, b) => a.retrieved - b.retrieved || cmp(a.row.deliveryId, b.row.deliveryId));
      const excluded = [],
        first = new Map(),
        out = (k, reason) => excluded.push({ deliveryId: k.row.deliveryId, reason });
      for (const k of all) {
        const e = first.get(k.row.revisionId);
        if (!e) first.set(k.row.revisionId, k);
        else if (content(e) !== content(k)) fail("REVISION_CONFLICT", "revisionId", k.row.deliveryId);
        else out(k, "duplicate_delivery");
      }
      for (const k of first.values()) {
        const t = k.row.correctionOf === null ? undefined : first.get(k.row.correctionOf),
          at = k.row.deliveryId;
        if (!t) continue;
        if (t.row.entityId !== k.row.entityId || t.row.period !== k.row.period) fail("CORRECTION_KEY_MISMATCH", "correctionOf", at);
        if (t.row.kind === "retraction") fail("CORRECTION_OF_RETRACTION", "correctionOf", at);
        if (k.published <= t.published) fail("CORRECTION_NOT_LATER", "publishedAt", at);
      }
      const ok = (k) => k.published <= cut && k.retrieved <= cut;
      const gone = new Set([...first.values()].filter((k) => k.row.kind === "retraction" && ok(k)).map((k) => k.row.correctionOf)),
        groups = new Map();
      for (const k of first.values()) {
        const { entityId: e, period: p, kind, revisionId } = k.row;
        if (!periods.includes(p)) {
          out(k, "period_not_requested");
          continue;
        }
        if (!member(e, p)) {
          out(k, "outside_universe");
          continue;
        }
        const g = groups.get(e + " " + p) || { live: [], late: false, retracted: false };
        groups.set(e + " " + p, g);
        if (!ok(k)) {
          out(k, k.published > cut ? "published_after_cutoff" : "retrieved_after_cutoff");
          if (kind === "value") g.late = true;
        } else if (kind === "retraction") out(k, "retraction_notice");
        else if (gone.has(revisionId)) {
          out(k, "retracted");
          g.retracted = true;
        } else g.live.push(k);
      }
      const selected = [],
        missing = [],
        stale = [],
        oldest = new Date((Math.floor(cut / 86400) - q.maxAgeDays) * 864e5).toISOString().slice(0, 10);
      for (const e of [...uni.keys()].sort(cmp)) {
        let last = null;
        for (const p of periods) {
          if (!member(e, p)) continue;
          const g = groups.get(e + " " + p),
            live = (g ? g.live : []).sort((a, b) =>
              written
                ? cmp(b.row.publishedAt.slice(0, 19), a.row.publishedAt.slice(0, 19)) || cmp(a.row.deliveryId, b.row.deliveryId)
                : b.published - a.published,
            );
          if (!written && live.length > 1 && live[0].published === live[1].published)
            fail("AMBIGUOUS_REVISION_ORDER", "publishedAt", live[1].row.deliveryId);
          live.slice(1).forEach((k) => out(k, "superseded"));
          if (live[0]) {
            last = p;
            const r = live[0].row;
            selected.push({
              entityId: e,
              period: p,
              revisionId: r.revisionId,
              value: r.value,
              unit: r.unit,
              deliveryId: r.deliveryId,
              mark: fp(r),
            });
          } else
            missing.push({
              entityId: e,
              period: p,
              reason: closed.has(p)
                ? "market_closed"
                : g && g.retracted
                  ? "retracted"
                  : g && g.late
                    ? "available_after_cutoff"
                    : "not_delivered",
            });
        }
        if (last === null || last < oldest) stale.push({ entityId: e, latestPeriod: last });
      }
      excluded.sort((a, b) => cmp(a.deliveryId, b.deliveryId));
      const v = {
        purpose: q.purpose,
        cutoff: new Date(cut * 1000).toISOString().replace(".000Z", "Z"),
        calendarId: q.calendar.id,
        selected,
        excluded,
        missing,
        stale,
      };
      return { ...v, rowsMark: fp(selected.map((x) => x.mark)), viewMark: fp(v) };
    } catch (e) {
      if (e && e.rule) return { refused: { code: e.code, field: e.field, at: e.at } };
      throw e;
    }
  }

  const heldBy = (rows, t) => rows.filter((r) => ms(r.retrievedAt) <= ms(t)); // deliveries that existed here at a moment
  const base = (rows) => ({ maxAgeDays: MAXAGE, calendar: CALENDAR, universe: UNIVERSE, rows });
  const inputView = (rows, cutoff, written) => view({ purpose: "input", cutoff, periods: WEEKS, ...base(rows) }, written);
  const outcomeView = (rows, cutoff) => view({ purpose: "target", cutoff, periods: [OUTCOME], ...base(rows) });

  const gcd = (a, b) => (b ? gcd(b, a % b) : a || 1),
    frac = (n, d) => {
      const g = gcd(Math.abs(n), d);
      return [n / g, d / g];
    };
  const add = (x, y) => frac(x[0] * y[1] + y[0] * x[1], x[1] * y[1]),
    lt = (x, y) => Math.sign(x[0] * y[1] - y[0] * x[1]);
  const num = (x, p = 2) => {
    const s = x[0] < 0,
      k = 10 ** p,
      n = Math.floor((Math.abs(x[0]) * k * 2 + x[1]) / (2 * x[1])),
      t = String(n).padStart(p + 1, "0");
    return (s && n ? "\u2212" : "") + t.slice(0, -p) + "." + t.slice(-p);
  };

  function forecasts(iv) {
    const known = {};
    iv.selected.forEach((s) => (known[s.entityId] = known[s.entityId] || []).push(s));
    const out = [];
    for (const m of UNIVERSE) {
      const e = m.entityId,
        exit = m.to !== null && ms(m.toKnownAt) <= ms(iv.cutoff) && m.to <= OUTCOME;
      const ks = known[e] || [],
        n = ks.length,
        sum = ks.reduce((a, k) => a + Number(k.value), 0);
      out.push({
        entityId: e,
        planned: !exit,
        weeks: n,
        stale: iv.stale.some((s) => s.entityId === e),
        A: !exit && n ? frac(Number(ks[n - 1].value), 1) : null,
        B: !exit && n ? frac(sum, n) : null,
      });
    }
    return out;
  }
  function score(rows, cutoff, outcomeCutoff, written) {
    const iv = inputView(rows, cutoff, written);
    if (iv.refused) return { refused: iv.refused };
    const ov = outcomeView(rows, outcomeCutoff);
    if (ov.refused) return { refused: ov.refused };
    const lines = forecasts(iv).map((f) => {
      const y = ov.selected.find((s) => s.entityId === f.entityId),
        miss = ov.missing.find((s) => s.entityId === f.entityId);
      const why = !f.planned
        ? "left_before_cutoff"
        : f.A === null
          ? "no_input"
          : y
            ? null
            : miss
              ? "outcome_" + miss.reason
              : "left_after_cutoff";
      const er = (x) => frac(Math.abs(x[0] - Number(y.value) * x[1]), x[1]);
      return {
        ...f,
        outcome: y ? Number(y.value) : null,
        outcomeRev: y ? y.revisionId : null,
        why,
        eA: why ? null : er(f.A),
        eB: why ? null : er(f.B),
      };
    });
    const used = lines.filter((l) => !l.why),
      n = used.length,
      mean = (k) => (n ? ((s) => frac(s[0], s[1] * n))(used.reduce((a, l) => add(a, l[k]), [0, 1])) : null);
    const A = mean("eA"),
      B = mean("eB"),
      d = n ? lt(A, B) : null;
    const winner = !n ? null : d < 0 ? "Method A" : d > 0 ? "Method B" : "tie";
    return {
      iv,
      ov,
      lines,
      planned: lines.filter((l) => l.planned).length,
      scored: n,
      A,
      B,
      winner,
      order: !n ? [] : d > 0 ? ["Method B", "Method A"] : ["Method A", "Method B"],
      mark: fp({
        input: iv.rowsMark,
        outcome: ov.rowsMark,
        cutoff: iv.cutoff,
        outcomeCutoff: ov.cutoff,
        lines: lines.map((l) => [l.entityId, l.A, l.B, l.outcome, l.why]),
      }),
    };
  }
  const original = () => score(heldBy(TAPE, STUDY.savedAt), STUDY.cutoff, STUDY.outcomeCutoff);

  function pick(kind, date, time) {
    const d = String(date || "").trim(),
      t = String(time || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(ms(d + "T00:00:00Z")) || new Date(d + "T00:00:00Z").toISOString().slice(0, 10) !== d)
      return { error: "Enter a real date, such as 2026-11-13.", field: "date" };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return { error: "Enter a time in UTC, such as 17:00.", field: "time" };
    const at = d + "T" + t + ":00Z";
    const near = (limit) => (d === limit.slice(0, 10) ? "time" : "date"); // right day, wrong time: the time is the field to correct
    if (ms(at) > ms(NOW))
      return { error: "This is later than now, 15 Dec 2026, 11:00 UTC. Nobody can know what arrives later.", field: near(NOW) };
    if (kind === "input" && d < WEEKS[0])
      return { error: "Choose 21 Oct 2026 or later. That is the first week in this source.", field: "date" };
    if (kind === "input" && ms(at) >= ms(FIRST_OUTCOME))
      return {
        error:
          "Choose a time before 19 Nov 2026, 08:00 UTC. The first outcomes were published then, so a later decision could use the answer.",
        field: near(FIRST_OUTCOME),
      };
    if (kind === "outcome" && ms(at) < ms(FIRST_OUTCOME))
      return { error: "Choose 19 Nov 2026, 08:00 UTC or later. No outcome was published before that.", field: near(FIRST_OUTCOME) };
    return { at };
  }

  const WHO = { L: "R. Lindqvist", H: "M. Haddad", O: "A. Okafor", P: "J. Park" };
  function draftRevised(rows, who, outcomeCutoff, reason, usesRecorded = true) {
    // owner decision: no run on a dataset before its permitted uses are recorded
    if (!usesRecorded) return { refused: "uses_not_recorded", text: "Blocked. No permitted use of DS-085 is recorded." };
    if (who !== "L") return { refused: "not_preparer", text: "Only R. Lindqvist, who prepares this study, can start a revised study." };
    if (!String(reason || "").trim()) return { refused: "reason_required", text: "Say why a revised study is needed." };
    if (ms(outcomeCutoff) <= ms(STUDY.outcomeCutoff))
      return { refused: "not_later", text: "Choose an outcome release later than the one in STY-0440, 19 Nov 2026, 17:00 UTC." };
    const o = original(),
      s = score(rows, STUDY.cutoff, outcomeCutoff);
    if (s.refused) return { refused: s.refused.code, text: "The deliveries cannot be read. Nothing was saved." };
    if (s.ov.rowsMark === o.ov.rowsMark)
      return { refused: "nothing_changed", text: "No outcome changed between the two releases. A revised study would repeat STY-0440." };
    return {
      ok: {
        id: REVISED.id,
        parent: STUDY.id,
        cutoff: STUDY.cutoff,
        outcomeCutoff,
        reason: String(reason).trim(),
        by: WHO.L,
        score: s,
        mark: s.mark,
      },
    };
  }
  function decide(draft, who, yes, reason, markNow) {
    if (!draft) return { refused: "no_draft", text: "There is no revised study to decide on." };
    if (WHO[who] === draft.by)
      return { refused: "own_work", text: "R. Lindqvist prepared this study, so cannot decide on it. M. Haddad can." };
    if (who !== "H") return { refused: "not_reviewer", text: "Only M. Haddad, the reviewer, can decide on this study." };
    if (!String(reason || "").trim()) return { refused: "reason_required", text: "Give a reason for the decision." };
    if (markNow !== draft.mark)
      return { refused: "content_changed", text: "The study changed after it was sent. R. Lindqvist must send it again." };
    return { ok: { state: yes ? "Accepted" : "Changes requested", by: WHO.H, reason: String(reason).trim(), mark: draft.mark } };
  }

  function compare(v, w) {
    const k = (x) => x.entityId + " " + x.period,
      a = new Map(v.selected.map((x) => [k(x), x])),
      b = new Map(w.selected.map((x) => [k(x), x])),
      diff = [];
    [...new Set([...a.keys(), ...b.keys()])].sort(cmp).forEach((c) => {
      const x = a.get(c),
        y = b.get(c);
      if (!x || !y || x.mark !== y.mark) diff.push({ cell: c, one: x ? x.revisionId : null, two: y ? y.revisionId : null });
    });
    return { same: !diff.length && v.rowsMark === w.rowsMark, diff };
  }
  const change = (n, o) => {
    const r = TAPE.find((x) => x.deliveryId === n);
    return { ...r, ...o };
  };
  const swap = (n, o) => TAPE.map((r) => (r.deliveryId === n ? change(n, o) : r));
  const PROBLEMS = {
    offset: { t: "The time zone offset is wrong for that day", rows: swap("DEL-09", { publishedAt: "2026-10-29T10:00:00+02:00" }) },
    nozone: { t: "The time has no offset", rows: swap("DEL-09", { publishedAt: "2026-10-29T09:00:00" }) },
    conflict: { t: "The same correction arrives twice with two values", rows: swap("DEL-12", { value: "85" }) },
    order: {
      t: "A correction is dated before its original",
      rows: swap("DEL-11", { publishedAt: "2026-10-28T18:00:00+01:00" }).map((r) =>
        r.deliveryId === "DEL-12" ? { ...r, publishedAt: "2026-10-28T18:00:00+01:00" } : r,
      ),
    },
    early: { t: "Received here before it was published", rows: swap("DEL-09", { retrievedAt: "2026-10-29T07:59:59Z" }) },
    notarget: { t: "A retraction does not say what it withdraws", rows: swap("DEL-05", { correctionOf: null }) },
    tie: {
      t: "Two different values with the same publication time",
      rows: [...TAPE, { ...change("DEL-09", {}), deliveryId: "DEL-26", revisionId: "BRI-1028-r9", value: "207" }],
    },
  };
  const REASON = {
    duplicate_delivery: "Same record delivered again",
    outside_universe: "The company had left the list, and this was known",
    period_not_requested: "Another week, not used in this view",
    published_after_cutoff: "Published after the cutoff",
    retrieved_after_cutoff: "Published in time, but received here after the cutoff",
    retracted: "Withdrawn by the source",
    retraction_notice: "The withdrawal notice itself, no value",
    superseded: "Replaced by a correction known at the cutoff",
    market_closed: "Closed that day, public holiday",
    available_after_cutoff: "Arrived after the cutoff",
    not_delivered: "Never delivered",
    left_before_cutoff: "Left the list, known at the cutoff: no forecast made",
    left_after_cutoff: "Forecast made, then the company left the list: not scored",
    no_input: "No value known at the cutoff: no forecast made",
    outcome_not_delivered: "Outcome not delivered",
    outcome_available_after_cutoff: "Outcome not yet received",
    outcome_retracted: "Outcome withdrawn",
    outcome_market_closed: "Closed that day",
  };
  const PROBLEM_TEXT = {
    OFFSET_ZONE_MISMATCH: "The offset does not match Paris time on that day.",
    INVALID_INSTANT: "The time has no offset, so the moment is unknown.",
    REVISION_CONFLICT: "One correction has two different contents.",
    CORRECTION_NOT_LATER: "The correction is not later than the value it corrects.",
    RETRIEVED_BEFORE_PUBLISHED: "It was received before it was published.",
    RETRACTION_TARGET_REQUIRED: "The withdrawal does not name a value.",
    AMBIGUOUS_REVISION_ORDER: "Two values have the same time, so the later one is unknown.",
  };
  return {
    NOW,
    TAPE,
    LATE,
    UNIVERSE,
    CALENDAR,
    WEEKS,
    OUTCOME,
    MAXAGE,
    STUDY,
    REVISED,
    WHO,
    REASON,
    PROBLEMS,
    PROBLEM_TEXT,
    FIRST_OUTCOME,
    fp,
    canon,
    view,
    heldBy,
    inputView,
    outcomeView,
    forecasts,
    score,
    original,
    pick,
    draftRevised,
    decide,
    compare,
    num,
    frac,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v })),
  MS = (t) => Date.parse(t),
  AMB = "var(--wa)",
  BLU = "var(--prit)",
  GRY = "var(--mu)",
  FGC = "var(--tx)";
const DS = (d) => +d.slice(8, 10) + " " + MO[+d.slice(5, 7) - 1],
  DL = (d) => DS(d) + " " + d.slice(0, 4),
  iso = (t) => new Date(MS(t)).toISOString();
const UT = (t) => {
    const z = iso(t);
    return DL(z) + ", " + z.slice(11, 16);
  },
  UTC = (t) => UT(t) + " UTC",
  PAR = (t) => DL(t) + ", " + t.slice(11, 16) + " Paris time (" + t.slice(19) + ")";
const PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  low = (t) => t.charAt(0).toLowerCase() + t.slice(1),
  dot = (t) => (/[.?!]$/.test(t) ? t : t + ".");
const SC = (x) => (x === null ? "" : R.num(x)),
  NW = (x) => (x[1] === 1 ? String(x[0]) : R.num(x));
const OLD = R.original(),
  RELEASE = "2026-12-11T17:00:00Z",
  LATEAT = "2026-11-16T17:00:00Z";
const rowsOf = (late) => (late ? [...R.TAPE, R.LATE] : R.TAPE),
  byRev = (rows, r) => rows.find((x) => x.revisionId === r);
const good = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !isNaN(MS(d + "T00:00:00Z")),
  wd = (d) => (good(d) ? DL(d) : "Choose a date");
// words for one delivery in one view
const RSN = (q, d) =>
  q === "period_not_requested" ? (d.period === R.OUTCOME ? "Outcome week, not an input" : "Another week, not an input") : R.REASON[q];
const SHORT = {
  market_closed: "Closed, holiday",
  retracted: "Withdrawn",
  available_after_cutoff: "Came too late",
  not_delivered: "Never delivered",
};
const res2 = (x) =>
  !x.scored
    ? "no result"
    : x.winner === "tie"
      ? "a tie, both " + SC(x.A)
      : x.winner + " first, " + SC(x.winner === "Method A" ? x.A : x.B) + " against " + SC(x.winner === "Method A" ? x.B : x.A);
const ord = (x) =>
  !x.scored
    ? "No result"
    : x.winner === "tie"
      ? "A tie: both " + SC(x.A)
      : x.order.map((o, i) => i + 1 + ". " + o + ", " + SC(o === "Method A" ? x.A : x.B)).join("; ");
// the one reading of STY-0441. Headline, KPI, box, buttons and next step all use it
const CUR = (vs) => (vs.length ? vs[vs.length - 1] : null);
const now0 = (v, late) => {
  const x = R.score(rowsOf(late), R.STUDY.cutoff, v.outcomeCutoff);
  return x.refused ? "" : x.mark;
};
const STAT = (vs, late) => {
  const v = CUR(vs);
  return !v ? "none" : now0(v, late) !== v.mark ? "outdated" : !v.dec ? "waiting" : v.dec.state === "Accepted" ? "accepted" : "changes";
};
const SW = {
  none: "Not started",
  waiting: "Waits for M. Haddad",
  accepted: "Accepted, simulated",
  changes: "Changes requested",
  outdated: "Out of date",
};
const EXA = " This is an example from the start of the demo. The button loads it and clears what you did here.";
const F0 = () => ({ rr: "", dr: "", err: {}, mg: {}, ed: false });

const START = () =>
  Object.assign(
    {
      who: "L",
      emp: false,
      late: false,
      bad: false,
      uo: true, // demo assumption: the permitted uses of DS-085 are recorded
      cd: "2026-11-13",
      ct: "17:00",
      od: "2026-11-19",
      ot: "17:00",
      rd: "2026-12-11",
      rt: "17:00",
      ev: false,
      mb: false,
      fl: "out",
      op: "",
      xo: "",
      vo: "",
      vs: [],
      lm: false,
      fk: "no",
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
    const jp = s.who === "P",
      emp = !jp && s.emp,
      ok = !jp && !emp,
      nm = R.WHO[s.who],
      err = s.err || {},
      mg = s.mg || {},
      S0 = R.STUDY,
      rows = rowsOf(s.late);
    const DAYL = DL(R.NOW) + ": ",
      rec = (t, o) => act(DAYL + t, o);
    const cur = CUR(s.vs),
      st = STAT(s.vs, s.late),
      old = st === "outdated",
      lateIn = !!cur && cur.score.ov.selected.some((x) => x.deliveryId === "DEL-25");
    const say_ = (at) => (mg.at === at ? mg.t : ""),
      tell = (at, id, t, o) => {
        set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
        foc(id + "1538");
      };
    const wrong = (k, t) => {
      set({ err: { [k]: t }, mg: {} });
      foc(k + "1538");
    };
    const edf = (k) => (e) => set({ [k]: e.target.value, mg: {}, err: err[k] ? {} : err });
    const ask = (w, t, id) =>
      w === s.who
        ? { no: false, yes: true, t: "", b: "", sw: () => {} }
        : {
            no: true,
            yes: false,
            t,
            b: "Continue as " + R.WHO[w] + " (demo)",
            sw: () => {
              set(Object.assign(F0(), { who: w }));
              foc(id + "1538");
            },
          };
    // ---- the cutoffs being tried. A wrong entry leaves the saved study on the screen
    const pc = R.pick("input", s.cd, s.ct),
      po = R.pick("outcome", s.od, s.ot),
      cdE = pc.error && pc.field === "date" ? pc.error : "",
      ctE = pc.error && pc.field === "time" ? pc.error : "",
      odE = po.error && po.field === "date" ? po.error : "",
      otE = po.error && po.field === "time" ? po.error : "";
    const valid = !pc.error && !po.error,
      pvO = pc.at !== S0.cutoff || po.at !== S0.outcomeCutoff,
      use = valid && pvO && !s.bad,
      cutC = use ? pc.at : S0.cutoff,
      cutO = use ? po.at : S0.outcomeCutoff;
    const sh = R.score(rows, cutC, cutO),
      iv = sh.iv,
      ov = sh.ov,
      byDel = (d) => rows.find((r) => r.deliveryId === d),
      notYet = (p) => MS((rows.find((r) => r.period === p) || { eventAt: p + "T16:00:00+01:00" }).eventAt) > MS(cutC),
      forW = use ? "Preview, not saved" : "STY-0440",
      cutW = "cutoff " + UTC(cutC);
    const sv = R.score(rows, S0.cutoff, S0.outcomeCutoff),
      NOR = "Withheld until both readers agree.";
    const rs = s.bad ? null : R.score(rows, S0.cutoff, cur ? cur.outcomeCutoff : RELEASE),
      li = s.bad ? null : R.score(rows, LATEAT, S0.outcomeCutoff);
    const d23 = byRev(rows, "BRI-1118-r2"),
      d21 = byRev(rows, d23.correctionOf);
    const pvT = s.bad
      ? "No preview result. The two readers disagree on one row, see “Five difficult cases in STY-0440” below."
      : !valid
        ? "No preview result. Correct the marked field. The page still shows STY-0440."
        : !pvO
          ? "These are the cutoffs of STY-0440: " + res2(sv) + ". " + sv.scored + " of " + sv.planned + " forecasts scored."
          : "Preview, nothing is saved. " +
            PL(iv.selected.length, "input row") +
            " used. " +
            (!sh.scored
              ? iv.selected.length
                ? "No result: no outcome had been received by then."
                : "No result: no input was known at this cutoff."
              : "Result: " +
                res2(sh) +
                ". " +
                sh.scored +
                " of " +
                sh.planned +
                " forecasts scored. " +
                (sh.winner === sv.winner
                  ? "The order is the same as in STY-0440."
                  : sh.winner === "tie"
                    ? "STY-0440 has " + sv.winner + " first."
                    : "The order is not the same as in STY-0440."));
    const setP = (k) => (e) => set({ [k]: e.target.value }),
      cq = (d, t, w) => ch(pc.at === d + "T" + t + ":00Z", w, () => set({ cd: d, ct: t })),
      oq = (d, t, w) => ch(po.at === d + "T" + t + ":00Z", w, () => set({ od: d, ot: t }));
    // ---- timeline
    const T0 = MS("2026-10-20T12:00:00Z"),
      T1 = MS("2026-12-16T12:00:00Z"),
      px = (t) => (((MS(t) - T0) / (T1 - T0)) * 100).toFixed(2) + "%",
      usedI = new Set(iv.selected.map((x) => x.deliveryId)),
      usedO = new Set(ov.selected.map((x) => x.deliveryId)),
      scoredE = new Set(sh.lines.filter((l) => !l.why).map((l) => l.entityId)),
      isSc = (r) => usedO.has(r.deliveryId) && scoredE.has(r.entityId),
      RS = (q, d) => (/after_cutoff/.test(q) && notYet(d.period) ? "Not yet: the week came after the cutoff" : RSN(q, d)),
      why = Object.fromEntries(iv.excluded.map((x) => [x.deliveryId, x.reason])),
      whyO = Object.fromEntries(ov.excluded.map((x) => [x.deliveryId, x.reason]));
    const stack = {},
      gD = [...rows]
        .sort((a, b) => MS(a.retrievedAt) - MS(b.retrievedAt))
        .map((r) => {
          const o = r.period === R.OUTCOME,
            key = (o ? "o" : "i") + iso(r.retrievedAt).slice(0, 10),
            n = (stack[key] = (stack[key] || 0) + 1),
            on = o ? isSc(r) : usedI.has(r.deliveryId),
            c = o ? AMB : on ? BLU : GRY;
          return {
            l: px(iso(r.retrievedAt).slice(0, 10) + "T12:00:00Z"),
            y: (o ? 264 : 184) - n * 14 + "px",
            r: o ? "2px" : "99px",
            f: on ? c : "transparent",
            c,
          };
        });
    const after = iv.excluded.filter((x) => /after_cutoff/.test(x.reason)),
      later = after.filter((x) => notYet(byDel(x.deliveryId).period)).length,
      tooLate = after.length - later,
      rel1 = cur ? cur.outcomeCutoff : RELEASE;
    const L = (t, b, y) => ({ l: px(t), b, y: y || "10px" }),
      gL = [
        L(S0.cutoff, "2px solid " + FGC),
        L(S0.outcomeCutoff, "2px solid " + AMB),
        L(rel1, "2px dashed " + AMB),
        ...(use && cutC !== S0.cutoff ? [L(cutC, "3px dotted " + FGC, "92px")] : []),
        ...(use && cutO !== S0.outcomeCutoff ? [L(cutO, "3px dotted " + FGC, "92px")] : []),
      ];
    const lb = (t, a, b, y, side, c) => ({
      l: "calc(" + px(t) + (side === "l" ? " - 8px" : " + 8px") + ")",
      tr: side === "l" ? "translateX(-100%)" : "none",
      al: side === "l" ? "right" : "left",
      a,
      b,
      y,
      c: c || FGC,
      bg: "var(--bg)",
    });
    const gT = [
      lb(S0.cutoff, "Decision cutoff", UT(S0.cutoff), "10px", "l"),
      lb(S0.outcomeCutoff, "Outcome release", "STY-0440, " + UT(S0.outcomeCutoff).replace(" 2026", ""), "10px", "r", AMB),
      lb(rel1, (cur ? "O" : "Proposed o") + "utcome release", "STY-0441, " + UT(rel1).replace(" 2026", ""), "42px", "l", AMB),
      lb(
        iso(d23.retrievedAt).slice(0, 10) + "T08:00:00Z",
        "Restated: " + d23.entityId + " " + d21.value + " to " + d23.value,
        DL(iso(d23.publishedAt)),
        "188px",
        "l",
      ),
      lb("2026-11-19T17:00:00Z", "First outcomes", DL(iso(R.FIRST_OUTCOME)), "224px", "r"),
      ...(tooLate || later
        ? [
            lb(
              "2026-11-19T17:00:00Z",
              tooLate ? PL(tooLate, "input") + " came too late" : PL(later, "input is", "inputs are") + " for later weeks",
              tooLate && later ? PL(later, "more is", "more are") + " for later weeks" : "for the cutoff shown",
              "142px",
              "r",
            ),
          ]
        : []),
    ];
    const gX = ["2026-10-21", "2026-10-28", "2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25", "2026-12-02", "2026-12-09"]
      .map((d) => ({ l: px(d + "T12:00:00Z"), t: DS(d) }))
      .concat([{ l: "97%", t: "Now" }]);
    const inS = sv.iv.selected.map((x) => rows.find((r) => r.deliveryId === x.deliveryId)),
      last = inS
        .map((r) => r.retrievedAt)
        .sort()
        .pop(),
      d18 = rows.find((r) => r.deliveryId === "DEL-18"),
      d19 = rows.find((r) => r.deliveryId === "DEL-19"),
      d14 = byRev(rows, d19.correctionOf);
    const evs = [
      [last, "Last input used in STY-0440 received", "Known at the cutoff", BLU],
      [S0.cutoff, "Decision cutoff of STY-0440" + (cur ? " and STY-0441" : ""), "Nothing published or received later may be an input", FGC],
      [
        d18.retrievedAt,
        "A " + DS(d18.period) + " value for " + d18.entityId + " received",
        "Published in time, received too late: left out",
        GRY,
      ],
      [
        d19.retrievedAt,
        "Correction of a " + DS(d19.period) + " input, " + d19.entityId + " " + d14.value + " to " + d19.value,
        "Published after the cutoff: left out",
        GRY,
      ],
      [d21.retrievedAt, "First outcomes received", "Published " + UT(d21.publishedAt), AMB],
      [S0.outcomeCutoff, "Outcome release of STY-0440", "Fixes the outcomes it is scored against", AMB],
      [S0.savedAt, "STY-0440 saved by " + S0.by, "It looks back at the cutoff", FGC],
      [d23.retrievedAt, "Outcome restated, " + d23.entityId + " " + d21.value + " to " + d23.value, "Does not change STY-0440", AMB],
      [
        rel1,
        "Outcome release of STY-0441" + (cur ? "" : ", proposed"),
        cur ? "Fixes the outcomes of the revised study" : "The study does not exist yet",
        AMB,
      ],
      ...(s.late
        ? [
            [
              R.LATE.retrievedAt,
              "Aster’s outcome corrected again, DEL-25",
              st === "outdated"
                ? "STY-0441 has to be sent again"
                : lateIn
                  ? "Used by STY-0441 version " + cur.v
                  : "Changes no study released before it",
              GRY,
            ],
          ]
        : []),
      ...(use && cutC !== S0.cutoff ? [[cutC, "Decision cutoff you are trying", "Preview, not saved", FGC]] : []),
      ...(use && cutO !== S0.outcomeCutoff ? [[cutO, "Outcome release you are trying", "Preview, not saved", FGC]] : []),
      [R.NOW, "Now", "Nothing later can be known", GRY],
    ]
      .sort((a, b) => MS(a[0]) - MS(b[0]))
      .map((e) => ({ a: UT(e[0]), b: e[1], d: e[2], c: e[3] }));
    const gA =
      "Timeline from 20 October to 16 December 2026. " +
      evs.map((e) => e.a + ": " + e.b).join(". ") +
      ". " +
      iv.selected.length +
      " of " +
      rows.length +
      " deliveries used as inputs for " +
      (use ? "the preview" : "STY-0440") +
      ".";
    // ---- deliveries
    const nU = iv.selected.length,
      nX = iv.excluded.length;
    const det = (r) => {
      const t = r.correctionOf ? byRev(rows, r.correctionOf) : null,
        af = rows.filter((x) => x.correctionOf === r.revisionId && x.revisionId !== r.revisionId),
        af1 = af.filter((x, i) => af.findIndex((y) => y.revisionId === x.revisionId) === i),
        o = r.period === R.OUTCOME;
      return kv([
        ["As an input", usedI.has(r.deliveryId) ? "Used" : "Left out. " + RS(why[r.deliveryId], r)],
        ...(o
          ? [
              [
                "As an outcome",
                isSc(r)
                  ? "Scored"
                  : usedO.has(r.deliveryId)
                    ? "Not scored. Available at the outcome release, but there is no forecast for this company"
                    : whyO[r.deliveryId] === "superseded"
                      ? "Not scored. Replaced by a correction known at the outcome release"
                      : whyO[r.deliveryId] === "duplicate_delivery"
                        ? "Not scored. " + R.REASON.duplicate_delivery
                        : whyO[r.deliveryId]
                          ? "Not scored. " +
                            (whyO[r.deliveryId] === "published_after_cutoff" ? "Published" : "Received") +
                            " after the outcome release"
                          : "Not scored",
              ],
            ]
          : []),
        ["Value", r.value === null ? "None. It withdraws a value" : r.value + " (" + r.unit.replace("-", " ") + ")"],
        ["Week, event time", DL(r.period) + ". " + PAR(r.eventAt)],
        ["Published", PAR(r.publishedAt) + " = " + UTC(r.publishedAt)],
        ["Received here", UTC(r.retrievedAt)],
        ["Version id", r.revisionId],
        [
          r.value === null ? "Withdraws" : "Corrects",
          t
            ? t.deliveryId + ", value " + t.value + ", " + t.revisionId + (t.value === null ? "" : ". Kept on file")
            : "Nothing. This is the first version",
        ],
        ...(af1.length
          ? [["Later versions", af1.map((x) => x.deliveryId + (x.value === null ? ", withdrawal" : ", value " + x.value)).join("; ")]]
          : []),
        ["Time zone", r.timeZone.replace("/", ", ")],
        ["Calendar", R.CALENDAR.id + ", closed on " + R.CALENDAR.closed.map(DL).join(", ")],
        ["Clean-up version", r.transformationVersion],
        ["Fingerprint", R.fp(r)],
      ]);
    };
    const dls = rows
      .filter((r) => s.fl === "all" || (s.fl === "used") === usedI.has(r.deliveryId))
      .map((r) => {
        const id = "d" + r.deliveryId.slice(4) + "1538",
          u = usedI.has(r.deliveryId),
          q = why[r.deliveryId],
          t = r.correctionOf ? byRev(rows, r.correctionOf) : null;
        return {
          ...ex(id, s.op, id),
          t: r.deliveryId + ", " + r.entityId + ", week of " + DS(r.period),
          s:
            (r.value === null ? "Withdraws " + (t ? t.value : "a value") : t ? t.value + " corrected to " + r.value : "Value " + r.value) +
            ". Received " +
            UT(r.retrievedAt).replace(" 2026", ""),
          st: u ? "Used" : RS(q, r),
          col: u ? BLU : /after_cutoff/.test(q) && !notYet(r.period) ? AMB : GRY,
          tog: () => set({ op: s.op === id ? "" : id }),
          d: s.op === id ? det(r) : [],
        };
      });
    // ---- companies
    const fc = Object.fromEntries(sh.lines.map((l) => [l.entityId, l])),
      cell = (e, p) => {
        const x = iv.selected.find((q) => q.entityId === e && q.period === p),
          z = iv.missing.find((q) => q.entityId === e && q.period === p);
        return x ? x.value : z ? (notYet(p) ? "Not yet: week after the cutoff" : SHORT[z.reason]) : "Not on the list";
      };
    const known = (m) => m.toKnownAt !== null && MS(m.toKnownAt) <= MS(cutC),
      grid = R.UNIVERSE.map((m) => ({
        a: m.entityId,
        b: cell(m.entityId, R.WEEKS[0]),
        c: cell(m.entityId, R.WEEKS[1]),
        d: cell(m.entityId, R.WEEKS[2]),
        e: cell(m.entityId, R.WEEKS[3]),
        f: known(m)
          ? (m.to > cutC.slice(0, 10) ? "Leaves " + DS(m.to) + ", announced" : "Left " + DS(m.to) + ", known") + ": no forecast"
          : "Yes, as far as was known",
      }));
    const LV = (e) => {
      const m = R.UNIVERSE.find((x) => x.entityId === e),
        l = fc[e];
      return (
        e +
        " left the list on " +
        DL(m.to) +
        ". This was announced on " +
        UTC(m.toKnownAt) +
        ", " +
        (known(m)
          ? "before the cutoff, so no forecast is made for it."
          : "after the cutoff, so it still counts as a member." +
            (l.A === null
              ? " No value was known, so there is no forecast."
              : " A forecast is made, but it has no outcome and is not scored."))
      );
    };
    const due = iv.missing.filter((x) => !notYet(x.period)).length;
    // ---- studies
    const wo = "Withheld",
      cmp = sv.lines
        .filter((l) => !l.why)
        .map((l) => {
          const q = rs && rs.lines.find((x) => x.entityId === l.entityId),
            e = (x) => (x.why ? "Not scored" : NW(x.eA) + ", " + NW(x.eB));
          return {
            a: l.entityId,
            b: l.A ? NW(l.A) : "None",
            c: l.B ? NW(l.B) : "None",
            d:
              l.outcome === null
                ? l.why === "left_before_cutoff"
                  ? "No forecast: left before the cutoff"
                  : "None: left the list"
                : String(l.outcome),
            e: e(l),
            f: !q ? wo : q.outcome === null ? "None" : String(q.outcome) + (q.outcome === l.outcome ? ", unchanged" : ""),
            g: !q ? wo : e(q),
          };
        });
    const moved = rs ? rs.lines.filter((l, i) => !l.why && l.outcome !== sv.lines[i].outcome).length : 0;
    const twT = s.bad
      ? "What later corrections change is withheld until both readers agree."
      : "Two late corrections, two effects. The input correction " +
        d19.deliveryId +
        " (" +
        d19.entityId +
        ", " +
        DS(d19.period) +
        ") would move the scores to " +
        SC(li.A) +
        " and " +
        SC(li.B) +
        ", and " +
        (li.winner === sv.winner ? "the order would stay." : "the order would change.") +
        " The restated outcome " +
        d23.deliveryId +
        " " +
        (R.score(rows, S0.cutoff, RELEASE).winner === sv.winner ? "leaves the order as it is." : "changes the order.");
    const FPS = (x) => [
      [
        "Input fingerprint",
        x.iv.rowsMark + (x === sv ? "" : x.iv.rowsMark === sv.iv.rowsMark ? ", as in STY-0440" : ", differs from STY-0440"),
      ],
      [
        "Outcome fingerprint",
        x.ov.rowsMark + (x === sv ? "" : x.ov.rowsMark === sv.ov.rowsMark ? ", as in STY-0440" : ", differs from STY-0440"),
      ],
    ];
    const WGT = ["Weight", "Exploratory: its outcomes are already known"]; // stays with every version of STY-0441
    const vD = (v) =>
      kv([
        ["Decision cutoff", UTC(v.cutoff) + ", as in STY-0440"],
        ["Outcome release", UTC(v.outcomeCutoff)],
        ["Result", ord(v.score)],
        WGT,
        ["Why", dot(v.reason)],
        ["Sent", DL(R.NOW) + " by " + v.by + " (simulated)"],
        [
          "Decision",
          v.dec
            ? v.dec.state +
              " by " +
              v.dec.by +
              ", " +
              DL(R.NOW) +
              ". Reason: " +
              dot(v.dec.reason) +
              (v !== cur ? " It covered this version only." : old ? " It covered the earlier content and ended when DEL-25 arrived." : "")
            : v === cur
              ? "None yet"
              : "None",
        ],
        ...FPS(v.score),
        ["Study fingerprint", v.mark],
      ]);
    const s1T =
      st === "none"
        ? s.bad
          ? "It cannot start yet. First settle the row the two readers disagree on, below."
          : !s.uo
            ? "Blocked. No study may start on DS-085 before its permitted uses are recorded."
            : "Does not exist yet. It would answer another question: what do the restated outcomes show?"
        : "Version " +
          cur.v +
          ": " +
          {
            waiting: "waits for a decision by M. Haddad.",
            accepted: "accepted by M. Haddad. It does not replace STY-0440.",
            changes: "M. Haddad asked for changes. R. Lindqvist sends a new version.",
            outdated:
              "a later delivery changed what it would show" +
              (cur.dec ? ", so the decision on it has ended" : "") +
              ". R. Lindqvist sends a new version.",
          }[st];
    const must = st === "none" || st === "changes" || st === "outdated",
      mayL = !s.bad && s.who === "L",
      snA = mayL && must && !s.ed,
      snC = mayL && !must && !s.ed,
      snX = mayL && s.ed,
      snO = snX || (!s.bad && must && s.who !== "L");
    const goT = (who, o, id) => () => {
      set(Object.assign(who && who !== s.who ? F0() : { err: {}, mg: {} }, { tab: "primary", emp: false }, who ? { who } : {}, o));
      foc(id + "1538");
    };
    const nx = s.bad
        ? {
            l: "read the deliveries again with the time zone offset, below.",
            h: "Settle the row two readers disagree on",
            p: "STY-0441 cannot start until both readers agree. STY-0440 is not affected.",
            b: "Open the difference",
            go: goT("", {}, "bd"),
          }
        : !s.uo && must
          ? {
              l: "the permitted uses of DS-085 are recorded. Until then no study may start on it.",
              h: "Record the permitted uses of DS-085 first",
              p: "No permitted use of DS-085 is recorded, so STY-0441 is blocked. STY-0440 stays as it was saved. On this page the record is switched under Demo conditions.",
              b: "Go to the demo condition",
              go: goT("", {}, "uo"),
            }
          : {
              none: {
                l: "R. Lindqvist can start the separate study STY-0441.",
                h: "Start the separate revised study",
                p:
                  "STY-0440 is saved and stays as it is. The outcome restated on " +
                  DL(d23.publishedAt) +
                  " belongs in a new study, STY-0441, which does not exist yet. R. Lindqvist gives a reason and starts it (simulated). M. Haddad then decides on exactly that content.",
                b: "Prepare STY-0441 as R. Lindqvist",
                w: "L",
                go: goT("L", { ed: true }, "rr"),
              },
              waiting: {
                l: "M. Haddad decides on STY-0441.",
                h: "Decide on the revised study",
                p:
                  cur &&
                  "STY-0441 version " +
                    cur.v +
                    " was sent by " +
                    cur.by +
                    " (simulated) and waits. M. Haddad gives a reason, then accepts it or asks for changes.",
                b: "Open the decision as M. Haddad",
                w: "H",
                go: goT("H", {}, "dr"),
              },
              accepted: {
                l: "nothing is waiting. Both studies stay listed, the original first.",
                h: "Nothing is waiting",
                p:
                  cur &&
                  "M. Haddad accepted STY-0441 version " +
                    cur.v +
                    " (simulated). It does not replace STY-0440. Both studies stay listed, the original first.",
                b: "Open STY-0441",
                go: goT("", {}, "rs"),
              },
              changes: {
                l: "R. Lindqvist changes STY-0441 and sends it again.",
                h: "Change the revised study and send it again",
                p:
                  cur &&
                  "M. Haddad asked for changes to STY-0441 version " +
                    cur.v +
                    ". R. Lindqvist sends a new version. The earlier one stays on file.",
                b: "Change STY-0441 as R. Lindqvist",
                w: "L",
                go: goT("L", { ed: true }, "rr"),
              },
              outdated: {
                l: "R. Lindqvist sends STY-0441 again.",
                h: "Send the revised study again",
                p:
                  cur &&
                  "Delivery DEL-25 changed what STY-0441 version " +
                    cur.v +
                    " would show" +
                    (cur.dec ? ", so the decision on it has ended" : "") +
                    ". R. Lindqvist sends a new version. The earlier one stays on file.",
                b: "Send STY-0441 again as R. Lindqvist",
                w: "L",
                go: goT("L", { ed: true }, "rr"),
              },
            }[st],
      NX = "Next: " + nx.l,
      KEEP =
        nx.w && nx.w !== s.who
          ? " The button continues this demo as " +
            R.WHO[nx.w] +
            ". Recorded steps stay. A reason you have not sent is cleared. A chosen outcome release stays in the form."
          : " The button continues this demo. Nothing is reset.";
    const snGo = () => {
      if (this.state.vs !== s.vs) return;
      const q = R.pick("outcome", s.rd, s.rt);
      if (s.who !== "L") {
        tell("S", "ms", "Only R. Lindqvist, who prepares this study, can do this. Nothing changed.");
        return;
      }
      if (q.error) {
        wrong(q.field === "time" ? "rt" : "rd", q.error);
        return;
      }
      const r = R.draftRevised(rows, s.who, q.at, s.rr, s.uo);
      if (r.refused === "uses_not_recorded") {
        tell("S", "ms", r.text + " Nothing was sent.");
        return;
      }
      if (r.refused) {
        wrong(
          r.refused === "reason_required"
            ? "rr"
            : s.rd === (r.refused === "not_later" ? S0.outcomeCutoff : iso(d23.retrievedAt)).slice(0, 10)
              ? "rt"
              : "rd",
          r.text,
        );
        return;
      }
      if (cur && cur.mark === r.ok.mark && cur.reason === r.ok.reason && cur.outcomeCutoff === r.ok.outcomeCutoff) {
        tell("S", "ms", "This is the same as version " + cur.v + ". Change the outcome release or the reason first. Nothing was sent.");
        return;
      }
      const v = s.vs.length + 1,
        had = cur && cur.dec && st !== "outdated";
      rec(
        nm +
          " " +
          (v === 1 ? "started STY-0441" : "sent STY-0441 version " + v) +
          " with outcome release " +
          UTC(q.at) +
          ". Reason: " +
          dot(r.ok.reason),
        Object.assign(F0(), {
          vs: [...s.vs, { ...r.ok, v, dec: null }],
          vo: "",
          mg: {
            at: "S",
            t:
              "STY-0441 version " +
              v +
              " is sent to M. Haddad (simulated). " +
              (had ? "The decision on version " + cur.v + " does not cover it. " : "") +
              "STY-0440 is unchanged.",
          },
        }),
      );
      foc("ms1538");
    };
    const dcD = (y) => () => {
      if (st !== "waiting" || this.state.vs !== s.vs) return;
      const r = R.decide(cur, s.who, y, s.dr, now0(cur, s.late));
      if (r.refused) {
        if (r.refused === "reason_required") wrong("dr", r.text);
        else tell("S", "ms", r.text + " Nothing changed.");
        return;
      }
      rec(
        nm + (y ? " accepted" : " asked for changes to") + " STY-0441 version " + cur.v + ". Reason: " + dot(r.ok.reason),
        Object.assign(F0(), {
          vs: s.vs.map((v) => (v === cur ? { ...v, dec: r.ok } : v)),
          mg: {
            at: "S",
            t: y
              ? "Accepted for exactly this content. STY-0440 keeps its place, its scores and its order."
              : "Changes requested. R. Lindqvist sends a new version. This one stays on file.",
          },
        }),
      );
      foc("ms1538");
    };
    const chGo = () => {
      if (s.bad) {
        tell("C", "mc", "Not now. The two readers disagree on one row. Read the deliveries again first, below.");
        return;
      }
      const h = R.heldBy(rows, S0.savedAt),
        a = OLD.iv,
        b = sv.iv,
        same = OLD.mark === sv.mark && R.compare(a, b).same,
        t =
          "Checked again: " +
          (same
            ? "the same " +
              b.selected.length +
              " rows, outcomes, scores and order as when it was saved. Input rows: fingerprint " +
              b.rowsMark +
              ". Study: fingerprint " +
              sv.mark +
              "."
            : "the result differs from the saved study.") +
          " " +
          h.length +
          " deliveries existed then, " +
          rows.length +
          " now. The later ones are only added to the list of those left out, " +
          a.excluded.length +
          " then and " +
          b.excluded.length +
          " now.",
        line = nm + " checked STY-0440 again with " + rows.length + " deliveries: " + (same ? "unchanged." : "different.");
      if ((s.log || []).some((l) => l.t === DAYL + line)) {
        tell("C", "mc", t);
        return;
      }
      rec(line, { err: {}, mg: { at: "C", t } });
      foc("mc1538");
    };
    // ---- difficult cases, always for the saved cutoff
    const w0 = R.inputView(rows, S0.cutoff, true),
      df = R.compare(sv.iv, w0),
      d1 = rows[0],
      d2 = rows[1],
      wsc = R.score(rows, S0.cutoff, S0.outcomeCutoff, true),
      selS = new Set(sv.iv.selected.map((x) => x.deliveryId)),
      D_ = (n) => rows.find((r) => r.deliveryId === n),
      d5 = D_("DEL-05"),
      d6 = byRev(rows, d5.correctionOf),
      d11 = D_("DEL-11"),
      d12 = D_("DEL-12"),
      d24 = D_("DEL-24");
    const hm = (t) => iso(t).slice(11, 16),
      clo = sv.iv.missing.filter((x) => x.reason === "market_closed");
    const cas = [
      {
        s: d19.deliveryId + " left out, " + d14.value + " stays in use",
        a: "Published late",
        b:
          d19.deliveryId +
          " corrects " +
          d19.entityId +
          ", " +
          DS(d19.period) +
          ", from " +
          d14.value +
          " to " +
          d19.value +
          ". Published " +
          DL(d19.publishedAt) +
          ".",
        c: "Left out, although it is about a week before the cutoff. " + d14.value + " stays in use.",
      },
      {
        s: "02:30 twice on " + DS(d2.publishedAt) + ", the later one is used",
        a: "Clock change",
        b:
          d1.deliveryId +
          " and " +
          d2.deliveryId +
          " both say " +
          d2.publishedAt.slice(11, 16) +
          " on " +
          DL(d2.publishedAt) +
          ". Paris clocks went back that night, so they are " +
          hm(d1.publishedAt) +
          " and " +
          hm(d2.publishedAt) +
          " UTC.",
        c:
          "The later one, " +
          d2.value +
          ", is used. A reader that ignores the offset would keep " +
          d1.value +
          ", and Method B would score " +
          SC(wsc.B) +
          " instead of " +
          SC(sv.B) +
          ".",
      },
      {
        s: PL(clo.length, "value") + " marked closed, not zero",
        a: "Market holiday",
        b: "No values for " + R.CALENDAR.closed.map(DL).join(", ") + ". Calendar " + R.CALENDAR.id + " lists the day as closed.",
        c: PL(clo.length, "value") + " marked “closed, public holiday”. Not zero, and not filled with an older value.",
      },
      {
        s: d12.deliveryId + " and " + d24.deliveryId + " not counted again",
        a: "Delivered twice",
        b: d12.deliveryId + " repeats " + d11.deliveryId + ", and " + d24.deliveryId + " repeats " + d23.deliveryId + ".",
        c: "Each correction counts once. The first one received is kept.",
      },
      {
        s: selS.has(d6.deliveryId) ? "The value was used" : d6.value + " is never used",
        a: "Withdrawn before it arrived",
        b:
          d5.deliveryId +
          " withdraws a " +
          d5.entityId +
          " value and came on " +
          DL(d5.retrievedAt) +
          ". The value itself, " +
          d6.value +
          " in " +
          d6.deliveryId +
          ", came on " +
          DL(d6.retrievedAt) +
          ".",
        c: selS.has(d6.deliveryId) ? "The value was used." : d6.value + " is never used. The week reads “withdrawn”, not zero.",
      },
    ].map((x, i) => {
      const id = "x" + i + "1538";
      return { ...x, ...ex(id, s.xo, id), col: GRY, tog: () => set({ xo: s.xo === id ? "" : id }) };
    });
    let fkT = "Choose a faulty delivery. One is enough to refuse the whole selection.";
    if (s.fk !== "no") {
      const q = R.inputView(R.PROBLEMS[s.fk].rows, S0.cutoff);
      fkT = q.refused
        ? "Test only. All refused because of " +
          q.refused.at +
          ". " +
          R.PROBLEM_TEXT[q.refused.code] +
          " No row is used, no score is shown and nothing is saved."
        : "Test only. Accepted.";
    }
    const bdT = df.diff.length
      ? "Aster, " +
        DL(d1.period) +
        ": one reader chose " +
        d2.value +
        " (" +
        d2.deliveryId +
        "), the other " +
        d1.value +
        " (" +
        d1.deliveryId +
        "). The second one ignored the time zone offset. The other " +
        (sv.iv.selected.length - df.diff.length) +
        " rows agree. No new result is shown until both agree. STY-0440 is not affected."
      : "";
    const ltX = s.late ? R.score(rows, S0.cutoff, R.LATE.retrievedAt) : null,
      ltT = s.late
        ? "New delivery DEL-25, received " +
          UTC(R.LATE.retrievedAt) +
          ", corrects Aster’s outcome from " +
          byRev(rows, R.LATE.correctionOf).value +
          " to " +
          R.LATE.value +
          ". STY-0440 is unchanged. " +
          (st === "none"
            ? "A revised study with the proposed release of " + DL(RELEASE) + " would not use it either."
            : st === "outdated"
              ? "STY-0441 has to be sent again."
              : lateIn
                ? "STY-0441 version " + cur.v + " uses it."
                : "STY-0441 is unchanged too.") +
          (s.bad ? "" : " A preview with an outcome release from " + hm(R.LATE.retrievedAt) + " UTC today does use it: " + res2(ltX) + ".")
        : "";
    if (jp && s.tab !== "primary")
      Object.keys(base.is).forEach((q) => {
        base.is[q] = q === "denied";
      }); // J. Park gets the same card in every tab
    const neu = jp || s.tab === "denied",
      noD = !jp && (s.tab === "empty" || (emp && s.tab === "primary")), // header of the source without dates only above its own text
      yrs = s.vs.length > 1;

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
        jp,
        emp,
        noS: !jp,
        prj: "PRJ-027",
        crumb: neu
          ? "Evaluation / STY-0440 (proposed page)"
          : noD
            ? "Data / dated sources (proposed page)"
            : "Evaluation / STY-0440 (proposed page). Also opens from Data, for DS-085",
        h1T: noD ? "A source without dated deliveries" : neu ? "Study STY-0440" : "What could study STY-0440 have known?",
        h1P:
          "Release Timing Study (demo). " +
          (noD
            ? ""
            : "Two simple methods forecast each company’s weekly orders for the week of " +
              DL(R.OUTCOME) +
              ", in USD thousand. The one with the smaller average error comes first. ") +
          "The demo clock is 15 Dec 2026, 11:00 UTC. All data is fictional.",
        k1: DL(S0.cutoff),
        k1s: S0.cutoff.slice(11, 16) + " UTC. Published and received by then",
        k2: sv.iv.selected.length + " of " + rows.length,
        k2s: sv.iv.excluded.length + " deliveries left out, each with a reason",
        k3: sv.winner,
        k3s: "Average error " + SC(sv.A) + " against " + SC(sv.B) + " for Method B, USD thousand",
        k4: rs ? rs.winner : wo,
        k4s: !rs
          ? NOR
          : old
            ? "It would now show " +
              SC(rs.B) +
              " against " +
              SC(rs.A) +
              " for Method A. STY-0441 version " +
              cur.v +
              " has " +
              SC(cur.score.B) +
              " against " +
              SC(cur.score.A) +
              ": out of date"
            : SC(rs.B) + " against " + SC(rs.A) + " for Method A. STY-0441: " + low(SW[st]),
        j1s: S0.cutoff.slice(11, 16) + " UTC",
        j3: sv.scored + " of " + sv.planned,
        j3s: "One forecast has no outcome",
        jT: sv.winner + " came first, on what was known at the cutoff.",
        jP: "It uses the outcomes as first published. " + S0.by + " saved the study on " + DL(S0.savedAt) + ".",
        jD: kv([
          ["Decision cutoff", UTC(S0.cutoff)],
          ["Outcome release", UTC(S0.outcomeCutoff)],
          ["Average error", ord(sv) + ". In USD thousand, lower is better"],
        ]),
        few: sv.scored + " companies in one week are too few to say which method is better.",
        hT:
          sv.winner +
          ", on what was known." +
          (rs
            ? rs.winner !== sv.winner
              ? " A later correction puts " + rs.winner + " ahead."
              : " The later correction does not change that."
            : " What a later correction does is withheld."),
        hP:
          "The original study STY-0440 used only rows published and received here by " +
          UTC(S0.cutoff) +
          ", and the outcomes first published on " +
          DL(R.FIRST_OUTCOME) +
          ". On " +
          DL(d23.publishedAt) +
          " the source restated one outcome, " +
          d23.entityId +
          " from " +
          d21.value +
          " to " +
          d23.value +
          ". It belongs in a separate revised study, STY-0441. " +
          sv.scored +
          " results are too few to say which method is better. " +
          NX,
        ltT,
        gA,
        gW: px(cutC),
        gL,
        gD,
        gT,
        gX,
        evs,
        evO: s.ev,
        evP: s.ev ? "true" : "false",
        evT: (s.ev ? "Hide" : "Show") + " the dates as a table",
        evF: () => set({ ev: !s.ev }),
        cd: s.cd,
        ct: s.ct,
        od: s.od,
        ot: s.ot,
        setCd: setP("cd"),
        setCt: setP("ct"),
        setOd: setP("od"),
        setOt: setP("ot"),
        cdW: wd(s.cd),
        odW: wd(s.od),
        cdE,
        ctE,
        odE,
        otE,
        cqs: [
          cq("2026-10-30", "17:00", "30 Oct"),
          cq("2026-11-13", "17:00", "13 Nov, STY-0440"),
          cq("2026-11-16", "17:00", "16 Nov, late input in"),
        ],
        oqs: [oq("2026-11-19", "17:00", "19 Nov, STY-0440"), oq("2026-12-11", "17:00", "11 Dec, after the restatement")],
        pvT,
        pvO,
        pvD: use,
        pvB: use ? "Back to the cutoffs of STY-0440" : "Undo and return to the cutoffs of STY-0440",
        pvX: () => {
          set({ cd: "2026-11-13", ct: "17:00", od: "2026-11-19", ot: "17:00" });
          foc("pv1538");
        },
        dvT:
          nU +
          " of " +
          rows.length +
          " deliveries used, " +
          nX +
          " left out. " +
          (use ? "This is the preview, not saved." : "This is STY-0440."),
        dvP: "Cutoff " + UTC(cutC) + ". Open a delivery to see all its dates and versions. Orders in USD thousand, times in UTC.",
        fls: [
          ch(s.fl === "out", "Left out, " + nX, () => set({ fl: "out", op: "" })),
          ch(s.fl === "used", "Used, " + nU, () => set({ fl: "used", op: "" })),
          ch(s.fl === "all", "All " + rows.length, () => set({ fl: "all", op: "" })),
        ],
        dls,
        grT:
          (due
            ? PL(due, "value is", "values are") + " missing, each for a named reason. Missing is never zero."
            : "No value is missing yet.") +
          (due < iv.missing.length
            ? " " +
              (iv.missing.length - due) +
              (due ? " more" : "") +
              (iv.missing.length - due === 1 ? " is" : " are") +
              " for weeks after the cutoff."
            : ""),
        grC: forW + ": orders by week in USD thousand, known at the " + cutW,
        grid,
        lsF: LV("Fern"),
        lsD: LV("Dahlia"),
        mbO: s.mb,
        mbP: s.mb ? "true" : "false",
        mbT: (s.mb ? "Hide" : "Show") + " who left the list, and when we knew",
        mbF: () => set({ mb: !s.mb }),
        lsS: iv.stale.length
          ? iv.stale
              .map((x) =>
                x.latestPeriod
                  ? x.entityId +
                    " has nothing newer than " +
                    R.MAXAGE +
                    " days before the cutoff. Its newest value, " +
                    DL(x.latestPeriod) +
                    ", stays visible and is flagged here."
                  : x.entityId + " has no value at this cutoff.",
              )
              .join(" ")
          : "No company is without a value from the last " + R.MAXAGE + " days before the cutoff.",
        stT:
          "The original study STY-0440 keeps " +
          sv.winner +
          " first. " +
          (rs
            ? old
              ? "The revised study STY-0441 is out of date."
              : cur
                ? "The revised study STY-0441 has " + rs.winner + " first, on the restated outcome."
                : "With the restated outcome " +
                  rs.winner +
                  " would be first. That belongs in the revised study STY-0441, which is not started."
            : "The view with the restated outcome is withheld."),
        s0: kv([
          ["Saved", UTC(S0.savedAt) + " by " + S0.by],
          ["Decision cutoff", UTC(S0.cutoff)],
          ["Outcome release", UTC(S0.outcomeCutoff)],
          ["Result", ord(sv)],
          ...FPS(sv),
          ["Study fingerprint", OLD.mark],
        ]),
        cbO: true,
        chGo,
        mC: say_("C"),
        s1G: SW[st],
        s1T,
        s1: cur
          ? vD(cur)
          : kv([
              ["Decision cutoff", UTC(S0.cutoff) + ", as in STY-0440"],
              ["Outcome release", UTC(RELEASE) + ", proposed"],
              ["Would show", rs ? ord(rs) : NOR],
              ...(rs ? FPS(rs) : []),
              WGT,
            ]),
        snA,
        snC,
        snX,
        edT: cur ? "Change it and send a new version" : "Prepare STY-0441",
        edF: () => {
          set({ ed: true, err: {}, mg: {} });
          foc("rr1538");
        },
        edX: () => {
          set({ ed: false, err: {} });
          foc("rs1538");
        },
        snO,
        snB: cur ? "Send version " + (s.vs.length + 1) + " (simulated)" : "Start STY-0441 (simulated)",
        snGo,
        aL: ask("L", "Only R. Lindqvist, who prepares this study, can " + (cur ? "send it again." : "start it."), "rs"),
        aH: ask(
          "H",
          (s.who === "L" ? "You prepared this study, so you cannot decide on it. " : "") +
            "Only M. Haddad, the reviewer, decides on exactly this content.",
          "dr",
        ),
        rd: s.rd,
        rt: s.rt,
        rr: s.rr,
        dr: s.dr,
        rdW: wd(s.rd),
        setRd: edf("rd"),
        setRt: edf("rt"),
        setRr: edf("rr"),
        setDr: edf("dr"),
        err,
        dcO: st === "waiting",
        vN: cur ? String(cur.v) : "",
        dcY: dcD(true),
        dcN: dcD(false),
        mS: say_("S"),
        vsO: yrs,
        vs: yrs
          ? [...s.vs].reverse().map((v) => {
              const id = "v" + v.v + "1538";
              return {
                ...ex(id, s.vo, id),
                t: "Version " + v.v,
                st: v === cur ? SW[st] : "Replaced" + (v.dec ? ", was: " + low(v.dec.state) : ", never decided"),
                col: v === cur ? BLU : GRY,
                tog: () => set({ vo: s.vo === id ? "" : id }),
                d: vD(v),
              };
            })
          : [],
        cmp,
        cmC:
          (rs
            ? PL(moved, "restated outcome") +
              (rs.winner !== sv.winner
                ? (moved === 1 ? " changes" : " change") + " the order"
                : (moved === 1 ? " leaves" : " leave") + " the order as it is")
            : "Forecasts and first outcomes") +
          ". Orders and errors in USD thousand" +
          (old ? ". The restated columns show what STY-0441 would show now, not version " + cur.v : ""),
        avT:
          "Average error of Method A and B: " +
          SC(sv.A) +
          " and " +
          SC(sv.B) +
          " on the first outcomes. " +
          (rs
            ? SC(rs.A) +
              " and " +
              SC(rs.B) +
              " on the restated ones" +
              (old ? " as they stand now, not in version " + cur.v + " of STY-0441." : ".")
            : "On the restated ones it is withheld until both readers agree."),
        twT,
        bad: s.bad,
        bdT,
        bdGo: () => {
          if (!this.state.bad) return;
          rec(nm + " read the deliveries again with the time zone offset. Both readers agree.", {
            bad: false,
            err: {},
            mg: {
              at: "B",
              t:
                "Both readers now choose the same " +
                sv.iv.selected.length +
                " rows. Aster, " +
                DL(d1.period) +
                ", is " +
                d2.value +
                ". Nothing was saved.",
            },
          });
          foc("mb1538");
        },
        mB: say_("B"),
        cas,
        fk: s.fk,
        setFk: (e) => set({ fk: e.target.value }),
        fkT,
        lmO: s.lm,
        lmP: s.lm ? "true" : "false",
        lmT: (s.lm ? "Hide" : "Show") + " what the rule does not check",
        lmF: () => set({ lm: !s.lm }),
        emGo: () => {
          set({ emp: false });
          foc("hd1538");
        },
        who: s.who,
        uo: s.uo ? "yes" : "no",
        setUo: (e) => {
          const y = e.target.value === "yes";
          if (y === s.uo) return;
          rec("Demo condition: the permitted uses of DS-085 are " + (y ? "recorded." : "not recorded."), { uo: y, err: {}, mg: {} });
        },
        setWho: (e) => {
          if (e.target.value !== s.who) set(Object.assign(F0(), { who: e.target.value }));
        },
        ltB: ok && !s.late,
        ltGo: () => {
          if (this.state.late) return;
          rec("Delivery DEL-25 arrived (simulated).", { late: true, err: {}, mg: {} });
          foc("lt1538");
        },
        nxH: nx.h,
        nxP: nx.p + KEEP,
        nxB: nx.b,
        nRow: rows.length,
        dnX: jp ? "" : EXA,
        dnB: jp ? "Open the saved study" : "See the page as J. Park",
        hdP: s.tab === "primary" || (!jp && !["denied", "loading"].includes(s.tab)),
        back: {
          next: nx.go,
          empty: this.back({ emp: true }, "em1538"),
          denied: jp
            ? () => {
                set({ tab: "primary" });
                foc("dn1538");
              }
            : this.back({ who: "P" }, "dn1538"),
          stale: this.back({ late: true, od: "2026-12-15", ot: "11:00" }, "lt1538"),
          rec: this.back({ bad: true }, "bd1538"),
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
