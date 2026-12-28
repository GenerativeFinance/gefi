// #1554 Scheduled report definition and delivery history: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const kv = (a) => a.map(([k, v]) => ({ k, v }));
var SCH = (function () {
  var DAY = 86400000,
    HR = 3600000;
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object")
      return (
        "{" +
        Object.keys(v)
          .sort()
          .map(function (k) {
            return JSON.stringify(k) + ":" + canon(v[k]);
          })
          .join(",") +
        "}"
      );
    return JSON.stringify(v);
  }
  function fp(v) {
    var s = canon(v),
      h = 2166136261,
      g = 5381,
      i;
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
      g = (Math.imul(g, 33) + s.charCodeAt(i)) | 0;
    }
    return ("0000000" + (h >>> 0).toString(16)).slice(-8) + ("0000000" + (g >>> 0).toString(16)).slice(-8);
  }
  var EW = [
    "2026-01-01",
    "2026-04-03",
    "2026-04-06",
    "2026-05-04",
    "2026-05-25",
    "2026-08-31",
    "2026-12-25",
    "2026-12-28",
    "2027-01-01",
    "2027-03-26",
    "2027-03-29",
    "2027-05-03",
    "2027-05-31",
    "2027-08-30",
    "2027-12-27",
    "2027-12-28",
  ];
  var SC = [
    "2026-11-30",
    "2026-12-25",
    "2026-12-28",
    "2027-01-01",
    "2027-01-04",
    "2027-03-26",
    "2027-05-03",
    "2027-05-31",
    "2027-08-02",
    "2027-11-30",
    "2027-12-27",
    "2027-12-28",
  ];
  var CLOCK = "2026-12-15T11:00:00Z";
  var BASE = {
    id: "SCH-007",
    definition: "DEF-0007 r3",
    timeZone: "Europe/London",
    localTime: "09:00",
    calendar: "England and Wales",
    holidays: EW,
    skippedTime: "shift_forward",
    repeatedTime: "first",
    maximumSnapshotAgeHours: 48,
    maximumAttempts: 3,
    usageCap: 3,
    approvalRequired: false,
    recipientIds: ["AO", "MH", "TW", "JP"],
    paused: false,
  };
  var CUTOFFS = {
    "2026-09": "2026-09-29T17:00",
    "2026-10": "2026-10-29T17:00",
    "2026-11": "2026-11-29T17:00",
    "2027-01": "2027-01-28T17:00",
    "2027-02": "2027-02-25T17:00",
  };
  function wall(at, zone) {
    var p = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(at)
      .forEach(function (x) {
        p[x.type] = x.value;
      });
    return p.year + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute;
  }
  function instantsAt(local, zone) {
    var n = Date.parse(local + ":00Z"),
      off = function (a) {
        return Date.parse(wall(a, zone) + ":00Z") - a;
      },
      b = off(n - DAY),
      a = off(n + DAY),
      r = [n - b];
    if (n - a !== n - b) r.push(n - a);
    return {
      instants: r
        .filter(function (x) {
          return wall(x, zone) === local;
        })
        .sort(function (x, y) {
          return x - y;
        }),
      shifted: n - b,
    };
  }
  function resolve(local, zone, skipped, repeated) {
    var r = instantsAt(local, zone),
      i = r.instants,
      c = i.length === 0 ? "skipped" : i.length === 2 ? "repeated" : "ordinary";
    var due = c === "skipped" ? (skipped === "shift_forward" ? r.shifted : null) : repeated === "second" ? i[i.length - 1] : i[0];
    return { clock: c, utc: due === null ? null : new Date(due).toISOString() };
  }
  function dueDate(period, holidays) {
    var y = +period.slice(0, 4),
      m = +period.slice(5),
      d = Date.UTC(y, m, 0),
      t = function () {
        return new Date(d).toISOString().slice(0, 10);
      },
      skipped = [];
    while ([0, 6].indexOf(new Date(d).getUTCDay()) >= 0 || holidays.indexOf(t()) >= 0) {
      skipped.push(t());
      d -= DAY;
      if (t().slice(0, 7) !== period) return { date: null, skipped: skipped };
    }
    return { date: t(), skipped: skipped };
  }
  function nextPeriod(p) {
    return new Date(Date.UTC(+p.slice(0, 4), +p.slice(5), 1)).toISOString().slice(0, 7);
  }
  function occurrence(s, period) {
    var d = dueDate(period, s.holidays);
    if (!d.date) return { key: null, period: period, localDate: null, dueAt: null, clock: "none", skippedDays: d.skipped };
    var r = resolve(d.date + "T" + s.localTime, s.timeZone, s.skippedTime, s.repeatedTime);
    return {
      key: s.id + "/" + period + "/rev " + s.revision,
      period: period,
      localDate: d.date,
      dueAt: r.utc,
      clock: r.clock,
      skippedDays: d.skipped,
    };
  }
  function show(iso, zone) {
    if (!iso) return "Not set";
    zone = zone || "Europe/London";
    var w = wall(Date.parse(iso), zone),
      o = (Date.parse(w + ":00Z") - Math.floor(Date.parse(iso) / 60000) * 60000) / HR,
      d = new Date(w.slice(0, 10) + "T00:00Z");
    return (
      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()] +
      " " +
      d.getUTCDate() +
      " " +
      ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()] +
      " " +
      d.getUTCFullYear() +
      ", " +
      w.slice(11) +
      " " +
      (zone === "Europe/London" ? (o === 1 ? "BST" : "GMT") : "UTC" + (o < 0 ? "-" : "+") + Math.abs(o))
    );
  }
  function cutoffUtc(s, period) {
    var c = s.cutoffs[period];
    return c ? resolve(c, s.timeZone, s.skippedTime, s.repeatedTime).utc : null;
  }
  function checkCutoff(s, period, local) {
    if (
      !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(local || "") ||
      isNaN(Date.parse(local + ":00Z")) ||
      new Date(local + ":00Z").toISOString().slice(0, 16) !== local
    )
      return "cutoff_invalid";
    var c = Date.parse(resolve(local, s.timeZone, s.skippedTime, s.repeatedTime).utc),
      d = Date.parse(occurrence(s, period).dueAt);
    return c >= d ? "cutoff_not_before_due" : d - c > s.maximumSnapshotAgeHours * HR ? "cutoff_too_old" : "ok";
  }
  function upd(L, i) {
    var hit = function (x) {
      return x.key === i.key && x.number === i.number;
    };
    return {
      issues: L.issues.some(hit)
        ? L.issues.map(function (x) {
            return hit(x) ? i : x;
          })
        : L.issues.concat([i]),
    };
  }
  function latest(L, key) {
    var a = L.issues.filter(function (i) {
      return i.key === key;
    });
    return a[a.length - 1];
  }
  function find(L, key, n) {
    return L.issues.filter(function (i) {
      return i.key === key && i.number === n;
    })[0];
  }
  function blank(key, period, n, corrects, reason) {
    return {
      key: key,
      period: period,
      number: n,
      corrects: corrects,
      reason: reason,
      attempts: [],
      output: null,
      snapshot: null,
      notes: [],
      approved: null,
      deliveries: [],
      usage: 0,
    };
  }
  function mix(o, p) {
    var r = {},
      k;
    for (k in o) r[k] = o[k];
    for (k in p) r[k] = p[k];
    return r;
  }
  function generate(L, s, period, f, backfill, plain) {
    var o = occurrence(s, period),
      now = Date.parse(f.now),
      no = function (r) {
        return { ledger: L, result: r };
      };
    var i = latest(L, o.key) || blank(o.key, period, 1, null, null);
    if (i.output !== null) return no("already_issued");
    if (
      i.attempts.some(function (a) {
        return a.id === f.attemptId;
      })
    )
      return no("duplicate_attempt");
    if (
      !plain &&
      L.issues.some(function (x) {
        return x.period === period && x.key !== o.key && x.output !== null;
      })
    )
      return no("period_already_issued");
    if (!plain && s.firstPeriod && period < s.firstPeriod) return no("before_schedule");
    if (s.paused) return no("paused");
    if (o.dueAt === null) return no("clock_time_skipped");
    if (now < Date.parse(o.dueAt)) return no("not_due");
    var nx = occurrence(s, nextPeriod(period)),
      past = nx.dueAt !== null && now >= Date.parse(nx.dueAt);
    if (past && !backfill && i.corrects === null) return no("backfill_required");
    var cut = plain ? null : cutoffUtc(s, period);
    if (!plain && !cut) return no("cutoff_missing");
    if (i.attempts.length >= s.maximumAttempts) return no("attempts_exhausted");
    if (
      L.issues
        .filter(function (x) {
          return x.period === period;
        })
        .reduce(function (n, x) {
          return n + x.usage;
        }, 0) >= s.usageCap
    )
      return no("usage_cap_reached");
    var age = now - Date.parse(f.snapshotAt);
    if (age < 0) return no("snapshot_in_future");
    if (age > s.maximumSnapshotAgeHours * HR) return no("snapshot_stale");
    if (!f.startOk) return no("source_not_permitted");
    var out = f.output === null ? "failed" : f.endOk ? "generated" : "suppressed",
      done = out === "generated",
      notes = i.notes.slice(),
      add = function (c, n) {
        if (c && notes.indexOf(n) < 0) notes.push(n);
      };
    add(now - Date.parse(o.dueAt) > HR, "late");
    add(f.rows === 0, "empty_period");
    add(i.snapshot !== null && i.snapshot !== f.snapshot, "snapshot_changed");
    add(past && backfill, "backfill");
    if (!plain) add(Date.parse(f.snapshotAt) > Date.parse(cut), "late_refresh");
    return {
      result: out,
      ledger: upd(
        L,
        mix(i, {
          attempts: i.attempts.concat([{ id: f.attemptId, at: f.now, outcome: out }]),
          output: done ? f.output : null,
          snapshot: f.snapshot,
          notes: notes,
          usage: i.usage + (done ? 1 : 0),
        }),
      ),
    };
  }
  function needsApproval(s, i) {
    return s.approvalRequired || i.corrects !== null || i.notes.indexOf("snapshot_changed") >= 0 || i.notes.indexOf("late_refresh") >= 0;
  }
  function approve(L, key, n, output) {
    var i = find(L, key, n);
    if (!i || i.output === null || i.output !== output) return { ledger: L, result: "output_mismatch" };
    return { ledger: upd(L, mix(i, { approved: output })), result: "approved" };
  }
  function deliver(L, s, key, n, now, facts, sourceOk) {
    var i = find(L, key, n);
    if (!i || i.output === null) return { ledger: L, result: "not_generated" };
    if (latest(L, key).number !== n) return { ledger: L, result: "superseded" };
    if (needsApproval(s, i) && i.approved !== i.output) return { ledger: L, result: "approval_required" };
    var ds = s.recipientIds.map(function (r) {
      // DEMO: unk = tries with no answer, off = tries that never reached the inbox. An unknown try stays unknown until an inbox check settles it.
      var p = i.deliveries.filter(function (d) {
          return d.who === r;
        })[0],
        f = facts[r] || {};
      if (p && (p.state === "available" || p.state === "retrieved")) return p;
      var t = p ? p.tries : 0,
        unk = (p && p.unk) || [],
        offs = (p && p.off) || [],
        mk = function (st, why, c, u, o) {
          return mix(p || { who: r }, { state: st, at: now, reason: why, tries: t + c, unk: u || unk, off: o || offs });
        };
      if (p && p.state === "undecided" && (!sourceOk || !f.permitted)) return p;
      if (!sourceOk) return mk("suppressed", "source_not_permitted", 0);
      if (!f.permitted) return mk("suppressed", "recipient_not_permitted", 0);
      if (p && t >= s.maximumAttempts) return p; // DEMO: delivery tries are bounded too
      return f.answer === "ok"
        ? mk("available", null, 1, [], [])
        : f.answer === "lost"
          ? mk("undecided", "no_answer", 1, unk.concat([t + 1]))
          : mk(unk.length ? "undecided" : "failed", "inbox_unreachable", 1, unk, offs.concat([t + 1]));
    });
    return { ledger: upd(L, mix(i, { deliveries: ds })), result: "reconciled" };
  }
  function checkInbox(L, key, n, who, now, found) {
    var i = find(L, key, n),
      d =
        i &&
        i.deliveries.filter(function (x) {
          return x.who === who;
        })[0];
    if (!d || d.state !== "undecided") return { ledger: L, result: "nothing_to_check" };
    if (found === null) return { ledger: L, result: "still_undecided" };
    var e = found
      ? mix(d, { state: "available", at: now, reason: null, unk: [], off: [] })
      : mix(d, { state: "failed", at: now, reason: "not_in_inbox", unk: [], off: [] });
    return {
      result: found ? "found" : "not_found",
      ledger: upd(
        L,
        mix(i, {
          deliveries: i.deliveries.map(function (x) {
            return x === d ? e : x;
          }),
        }),
      ),
    };
  }
  function open(L, key, n, who, now, permitted) {
    var i = find(L, key, n),
      d =
        i &&
        i.deliveries.filter(function (x) {
          return x.who === who;
        })[0],
      no = function (r) {
        return { ledger: L, result: r };
      };
    if (!d || (d.state !== "available" && d.state !== "retrieved")) return no("not_available");
    if (!permitted) return no("permission_withdrawn");
    if (latest(L, key).number !== n) return no("superseded");
    if (d.state === "retrieved") return no("opened");
    return {
      result: "opened",
      ledger: upd(
        L,
        mix(i, {
          deliveries: i.deliveries.map(function (x) {
            return x === d ? mix(d, { state: "retrieved", at: now }) : x;
          }),
        }),
      ),
    };
  }
  function correct(L, key, reason) {
    var i = latest(L, key);
    if (!i || i.output === null) return { ledger: L, result: "nothing_to_correct" };
    if (!(reason || "").trim()) return { ledger: L, result: "reason_required" };
    return { ledger: upd(L, blank(key, i.period, i.number + 1, i.number, reason)), result: "correction_opened" };
  }
  function ownView(L, who, permitted) {
    if (!permitted) return [];
    return L.issues.reduce(function (a, i) {
      var d = i.deliveries.filter(function (x) {
        return x.who === who;
      })[0];
      if (d && (d.state === "available" || d.state === "retrieved"))
        a.push({ period: i.period, number: i.number, current: latest(L, i.key) === i, state: d.state });
      return a;
    }, []);
  }
  function counts(L, period) {
    var a = L.issues.filter(function (i) {
      return !period || i.period === period;
    });
    return {
      copies: a.filter(function (i) {
        return i.output !== null;
      }).length,
      usage: a.reduce(function (n, i) {
        return n + i.usage;
      }, 0),
      attempts: a.reduce(function (n, i) {
        return n + i.attempts.length;
      }, 0),
    };
  }
  function scheduleFor(st, period) {
    var r =
      st.revs
        .filter(function (x) {
          return x.from <= period;
        })
        .pop() || st.revs[0];
    return mix(BASE, { revision: r.revision, cutoffs: r.cutoffs, paused: st.paused, firstPeriod: "2026-09" });
  }
  function setCutoff(st, period, local) {
    var top = st.revs[st.revs.length - 1],
      s = mix(scheduleFor(st, period), { cutoffs: top.cutoffs }),
      r = checkCutoff(s, period, local);
    if (Date.parse(occurrence(s, period).dueAt) <= Date.parse(CLOCK)) return { state: st, result: "period_closed" };
    if (r !== "ok") return { state: st, result: r };
    if (top.cutoffs[period] === local) return { state: st, result: "no_change" };
    var c = mix(top.cutoffs, {});
    c[period] = local;
    return { result: "saved", state: mix(st, { revs: st.revs.concat([{ revision: top.revision + 1, from: period, cutoffs: c }]) }) };
  }
  function output(period, n, snap) {
    return fp({ definition: BASE.definition, period: period, issue: n, snapshot: snap });
  }
  var PERMIT = { AO: true, MH: true, TW: true, JP: false }; // on 15 Dec 2026; J. Park's access to this report ended 10 Dec 2026
  function facts(permit, answers) {
    var r = {};
    BASE.recipientIds.forEach(function (k) {
      r[k] = { permitted: permit[k], answer: (answers || {})[k] || "ok" };
    });
    return r;
  }
  function start() {
    var st = { paused: false, revs: [{ revision: 3, from: "2026-09", cutoffs: CUTOFFS }] },
      L = { issues: [] },
      all = { AO: true, MH: true, TW: true, JP: true },
      s,
      k,
      g = function (p, id, at, snap, sat) {
        s = scheduleFor(st, p);
        k = occurrence(s, p).key;
        var r = generate(
          L,
          s,
          p,
          { attemptId: id, now: at, snapshot: snap, snapshotAt: sat, rows: 10, output: output(p, 1, snap), startOk: true, endOk: true },
          false,
        );
        L = r.ledger;
        return r.result;
      },
      log = [];
    log.push(g("2026-10", "T-101", "2026-10-30T09:00:00Z", "SNAP-0064", "2026-10-29T17:00:00Z"));
    L = deliver(L, s, k, 1, "2026-10-30T09:03:00Z", facts(all), true).ledger;
    [
      ["AO", "2026-10-30T09:40:00Z"],
      ["MH", "2026-10-30T11:15:00Z"],
      ["JP", "2026-10-30T14:20:00Z"],
      ["TW", "2026-11-02T10:05:00Z"],
    ].forEach(function (x) {
      L = open(L, k, 1, x[0], x[1], true).ledger;
    });
    log.push(g("2026-11", "T-102", "2026-11-30T09:00:00Z", "SNAP-0071", "2026-11-29T17:00:00Z"));
    log.push(g("2026-11", "T-103", "2026-11-30T09:02:00Z", "SNAP-0071", "2026-11-29T17:00:00Z"));
    L = deliver(L, s, k, 1, "2026-11-30T09:03:00Z", facts(all, { TW: "lost" }), true).ledger;
    L = open(L, k, 1, "AO", "2026-11-30T10:12:00Z", true).ledger;
    var id = 87;
    L = {
      issues: L.issues.map(function (i) {
        return mix(i, {
          deliveries: i.deliveries.map(function (d) {
            return mix(d, { id: "DLV-00" + id++ });
          }),
        });
      }),
    };
    return { st: st, ledger: L, triggers: log };
  }
  return {
    CLOCK: CLOCK,
    BASE: BASE,
    EW: EW,
    SC: SC,
    CUTOFFS: CUTOFFS,
    PERMIT: PERMIT,
    fp: fp,
    wall: wall,
    resolve: resolve,
    dueDate: dueDate,
    nextPeriod: nextPeriod,
    occurrence: occurrence,
    show: show,
    cutoffUtc: cutoffUtc,
    checkCutoff: checkCutoff,
    generate: generate,
    needsApproval: needsApproval,
    approve: approve,
    deliver: deliver,
    checkInbox: checkInbox,
    open: open,
    correct: correct,
    ownView: ownView,
    counts: counts,
    scheduleFor: scheduleFor,
    setCutoff: setCutoff,
    output: output,
    facts: facts,
    start: start,
    find: find,
    latest: latest,
  };
})();

const CK = SCH.CLOCK,
  LZ = "Europe/London",
  MF = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NM = { AO: "A. Okafor", RL: "R. Lindqvist", MH: "M. Haddad", TW: "T. Weber", JP: "J. Park" },
  IDS = SCH.BASE.recipientIds;
const pm = (p) => MF[+p.slice(5) - 1],
  py = (p) => pm(p) + " " + p.slice(0, 4),
  sw = (t) => SCH.show(t, LZ),
  sh = (t) => sw(t).slice(4),
  pl = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  cap = (t) => t.charAt(0).toUpperCase() + t.slice(1),
  li = (a) => a.map((t) => ({ t }));
const NOTE = {
    late: "late",
    empty_period: "empty period",
    snapshot_changed: "data changed between attempts",
    backfill: "run for a missed period",
    late_refresh: "refreshed after cutoff",
  },
  KN = "SCH-007/2026-11/rev 3",
  D9 = "2026-12-31T09:0";
const words = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
// the calendar day before the due date, 17:00
const sug = (st, p) => {
    const d = SCH.occurrence(SCH.scheduleFor(st, p), p).localDate;
    return new Date(Date.parse(d + "T00:00Z") - 864e5).toISOString().slice(0, 10) + "T17:00";
  },
  cutOf = (st, p) => SCH.scheduleFor(st, p).cutoffs[p] || "";
// give each new delivery its number and keep the time it became available, which opening does not change
const stamp = (L, n) => {
  const r = {
    issues: L.issues.map((i) =>
      Object.assign({}, i, {
        deliveries: i.deliveries.map((d) => {
          const o = Object.assign({}, d);
          if (!o.id && d.state !== "suppressed") o.id = "DLV-" + String(n++).padStart(4, "0");
          if (d.state === "available" && !o.av) o.av = d.at;
          return o;
        }),
      }),
    ),
  };
  return { L: r, nd: n };
};
const S0 = () => {
  const a = SCH.start(),
    t = { "2026-10": "2026-10-30T09:03:00Z", "2026-11": "2026-11-30T09:03:00Z" };
  return {
    st: a.st,
    L: {
      issues: a.ledger.issues.map((i) =>
        Object.assign({}, i, {
          deliveries: i.deliveries.map((d) => (d.state === "undecided" ? d : Object.assign({}, d, { av: t[i.period] }))),
        }),
      ),
    },
  };
};
const okYear = (v) => /^\d{4}-/.test(v) && +v.slice(0, 4) >= 2020 && +v.slice(0, 4) <= 2035;
const setC = (st, p, v) =>
  /^\d{4}-/.test(v) && !okYear(v)
    ? { state: st, result: +v.slice(0, 4) < 2020 ? "cutoff_too_old" : "cutoff_not_before_due" }
    : SCH.setCutoff(st, p, v);
const VM0 = {
  1: { by: "AO", at: "2 Sep 2026", what: "Schedule created", tm: "08:00", age: 72 },
  2: { by: "AO", at: "9 Sep 2026", what: "Due time changed from 08:00 to 09:00", tm: "09:00", age: 72 },
  3: { by: "AO", at: "14 Sep 2026", what: "Data age limit cut from 72 to 48 hours", tm: "09:00", age: 48 },
};
const WD = () => {
  const r = setC(SCH.start().st, "2026-12", "2026-12-30T17:00");
  return {
    st: r.state,
    vm: Object.assign({}, VM0, {
      4: {
        by: "AO",
        at: "15 Dec 2026",
        what: "December 2026 cutoff set to " + sw("2026-12-30T17:00:00Z") + " (was not set)",
        why: "Year-end close time agreed",
        tm: "09:00",
        age: 48,
      },
    }),
  };
};
const START = () =>
  Object.assign(S0(), {
    who: "AO",
    none: false,
    cp: "2026-12",
    cv: "2026-12-30T17:00",
    cr: "",
    vm: VM0,
    pv: [],
    mt: {},
    nt: 104,
    nd: 95,
    rep: KN + "#1",
    ia: "yes",
    oa: "bf",
    bp: "2026-09",
    kp: "2026-11",
    orr: "",
    tc: "norm",
    tx: false,
    cl: "2027-03-28T01:30",
    sk: "shift_forward",
    rp2: "first",
    mo2: "2027-05",
    vo: "",
    ru: false,
    msg: {},
    er: {},
    log: [],
  });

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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const st = s.st,
      L = s.L,
      nm = NM[s.who],
      op = s.who === "AO" || s.who === "RL",
      mh = s.who === "MH",
      rf = s.who === "TW" || s.who === "JP",
      rfT = rf && s.tab !== "primary",
      mine = s.tab === "denied" || rf,
      see = (op || mh) && !s.none;
    const sch = (p) => SCH.scheduleFor(st, p),
      occ = (p) => SCH.occurrence(sch(p), p),
      lat = (k) => SCH.latest(L, k);
    // one rule for what stops a report
    const blk = (p) => [...(st.paused ? ["the schedule is paused"] : []), ...(SCH.cutoffUtc(sch(p), p) ? [] : ["it has no cutoff"])];
    const und = L.issues
      .filter((i) => lat(i.key) === i)
      .reduce((a, i) => a.concat(i.deliveries.filter((d) => d.state === "undecided" || d.state === "failed").map((d) => ({ i, d }))), []);
    const waits = (i) => !!i && i.output !== null && lat(i.key) === i && SCH.needsApproval(sch(i.period), i) && i.approved !== i.output,
      pend = L.issues.filter(waits);
    const okP = IDS.filter((k) => SCH.PERMIT[k]),
      noP = IDS.filter((k) => !SCH.PERMIT[k]),
      inm = (i) => pm(i.period) + (i.number > 1 ? ", corrected issue " + i.number : "");
    // messages: one at a time, beside the card it belongs to
    const M = (c) => (s.msg.c === c ? s.msg.t : ""),
      stampT = "15 Dec 2026, 11:00 UTC, ",
      free = (o) => set(Object.assign({ msg: {}, er: {} }, o));
    const done = (c, t, o) => {
      act(stampT + nm + ": " + t, Object.assign({ msg: { c, t }, er: {} }, o));
      foc(c + "1554");
    };
    const tell = (c, t) => {
      set({ msg: { c, t }, er: {} });
      foc(c + "1554");
    };
    const refuse = (c, t) => {
      const x = stampT + nm + " was refused: " + t,
        g = s.log || [];
      set({ msg: { c, t }, er: {}, log: g.length && g[g.length - 1].t === x ? g : [...g, { t: x }] });
      foc(c + "1554");
    };
    const bad = (k, t, id) => {
      set({ er: { [k]: t }, msg: {} });
      foc(id + "1554");
    };
    const only = (c, a, what) => {
      if (a.includes(s.who)) return true;
      refuse(c, "Only " + a.map((k) => NM[k]).join(" or ") + " can " + what + ". Nothing changed.");
      return false;
    };
    const OPS = ["AO", "RL"];
    // cutoff form
    const co_ = occ(s.cp),
      due = Date.parse(co_.dueAt),
      cur = cutOf(st, s.cp),
      cR = setC(st, s.cp, s.cv).result,
      cU = okYear(s.cv) && cR !== "cutoff_invalid" ? Date.parse(SCH.resolve(s.cv, LZ, "shift_forward", "first").utc) : null;
    const rng = "Choose a time from " + sw(new Date(due - 1728e5).toISOString()) + " to " + sw(new Date(due - 6e4).toISOString()) + ".",
      CE = {
        cutoff_invalid: "Enter a full date and time. " + rng,
        cutoff_too_old: "That is more than 48 hours before the due time, so the data would be too old. " + rng,
        cutoff_not_before_due: "That is not before the due time. " + rng,
      };
    const hrs = (x) => {
      const h = Math.floor(x / 36e5),
        n = Math.round((x % 36e5) / 6e4);
      return [h ? pl(h, "hour") : "", n ? pl(n, "minute") : ""].filter(Boolean).join(" ") || "0 minutes";
    };
    const cGo = () => {
      if (!only("mCut", ["AO"], "set a cutoff")) return;
      const r = setC(st, s.cp, s.cv);
      if (CE[r.result]) {
        bad("cv", CE[r.result], "cv");
        return;
      }
      if (r.result === "no_change") {
        tell("mCut", "That is already the cutoff for " + py(s.cp) + ". Nothing changed and no version was added.");
        return;
      }
      if (r.result !== "saved") {
        refuse("mCut", "That period is closed. Its due time has passed. Nothing changed.");
        return;
      }
      if (!s.cr.trim()) {
        bad("cr", "Give a reason. It is kept with the new version.", "cr");
        return;
      }
      const v = r.state.revs[r.state.revs.length - 1].revision,
        what =
          py(s.cp) +
          " cutoff set to " +
          sw(SCH.resolve(s.cv, LZ, "shift_forward", "first").utc) +
          (cur ? " (was " + sw(SCH.cutoffUtc(sch(s.cp), s.cp)) + ")" : " (was not set)");
      const mv_ = ["2027-01", "2027-02"].filter((p) => p > s.cp).map((p) => pm(p) + " from rev " + sch(p).revision);
      done(
        "mCut",
        what +
          ". This is schedule version rev " +
          v +
          ", used from " +
          py(s.cp) +
          ". Earlier reports keep their version. " +
          (mv_.length ? "Later references also change to rev " + v + ": " + words(mv_) + ". Their cutoffs stay the same. " : "") +
          "Nothing was run.",
        {
          st: r.state,
          vm: Object.assign({}, s.vm, { [v]: { by: s.who, at: "15 Dec 2026", what, why: s.cr.trim(), tm: "09:00", age: 48 } }),
          cr: "",
          tx: false,
        },
      );
    };
    // the headline
    const D = blk("2026-12"),
      dO = occ("2026-12"),
      dA = SCH.cutoffUtc(sch("2026-12"), "2026-12"),
      uD0 = (und.find((x) => x.d.id === "DLV-0093") || {}).d;
    const steps = [
      ...(st.paused ? ["resume the schedule"] : []),
      ...(dA ? [] : ["A. Okafor sets the December cutoff"]),
      ...(uD0 && op
        ? [
            uD0.state === "undecided"
              ? "settle delivery DLV-0093 to T. Weber"
              : uD0.tries < 3
                ? "send the November copy to T. Weber again"
                : "start a corrected November issue, because T. Weber has no copy and no tries are left",
          ]
        : []),
      ...(pend.length ? ["M. Haddad reviews " + words(pend.map((i) => inm(i)))] : []),
    ];
    // rows
    const run = (p) => {
      const o = occ(p),
        b = blk(p),
        c = SCH.cutoffUtc(sch(p), p);
      return {
        m: py(p) + " report",
        d: sw(o.dueAt).replace(/ \d{4},.*/, ""),
        z:
          sw(o.dueAt).split(", ")[1] +
          " in London, " +
          o.dueAt.slice(11, 16) +
          " UTC" +
          (o.dueAt.slice(0, 4) !== "2026" ? ", " + o.dueAt.slice(0, 4) : ""),
        s: b.length ? "Blocked: " + words(b) : "Ready to run",
        c: b.length ? "var(--wa)" : "var(--prit)",
        sc: b.length ? "var(--wa)" : "var(--prit)",
        k: c ? sh(c) : "not set",
        f: o.key,
      };
    };
    const top = st.revs[st.revs.length - 1].revision,
      usedBy = (r) => ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"].filter((p) => sch(p).revision === r);
    const vers = Object.keys(s.vm)
      .map(Number)
      .sort((a, b) => b - a)
      .map((r) => {
        const v = s.vm[r],
          R = st.revs.find((x) => x.revision === r),
          u = usedBy(r);
        return Object.assign(ex(r, s.vo, "v" + r + "1554"), {
          t: "rev " + r + (r === top ? " (latest)" : ""),
          s: v.at + ", " + NM[v.by],
          r: v.what.length > 44 ? v.what.split(" set to")[0] + " set" : v.what,
          col: "var(--prit)",
          tog: () => set({ vo: s.vo === r ? "" : r }),
          d: kv([
            ["Change", v.what],
            ["Reason", v.why || "None was kept. New versions need one."],
            [
              "Used for",
              u.length
                ? u.map(pm).join(", ") + (r === top ? " and later" : "")
                : r < 3
                  ? "No report: replaced before the first due date"
                  : "No report: replaced by a later version",
            ],
            ["Due time", v.tm + ", Europe/London"],
            ["Data age limit", v.age + " hours"],
            [
              "Cutoffs",
              R
                ? ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]
                    .map(
                      (p) =>
                        pm(p).slice(0, 3) +
                        " " +
                        (R.cutoffs[p] ? sh(SCH.resolve(R.cutoffs[p], LZ, "shift_forward", "first").utc).replace(/ \d{4},/, "") : "not set"),
                    )
                    .join("; ")
                : "Not listed for this version in the demo",
            ],
          ]),
        });
      });
    // history
    const iss = L.issues.slice().sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : a.number - b.number)),
      sepNo = !iss.some((i) => i.period === "2026-09");
    const last = (i) => i.attempts.filter((a) => a.outcome === "generated").pop(),
      lbl = (i) => (i.notes.length ? cap(i.notes.map((n) => NOTE[n]).join(", ")) : ""),
      has = (i, ...a) => i.deliveries.filter((d) => a.includes(d.state));
    const kept = (i) => {
      const n = has(i, "retrieved").length;
      return !op
        ? "A copy that someone opened and kept cannot be recalled."
        : n
          ? (n === 1 ? "1 person has" : n + " people have") + " already opened issue " + i.number + ". A copy they kept cannot be recalled."
          : "Nobody is known to have opened issue " + i.number + ".";
    };
    const apT = (i) =>
      !SCH.needsApproval(sch(i.period), i)
        ? "Not needed"
        : i.approved === i.output
          ? "Yes, by M. Haddad, 15 Dec 2026"
          : lat(i.key) !== i
            ? "No. Replaced before approval"
            : "No. Waiting for M. Haddad";
    const probs = (i) => {
      const w = [
        ["undecided", "unknown"],
        ["failed", "failed"],
        ["suppressed", "left out"],
      ]
        .map(([k, t]) => [has(i, k).length, t])
        .filter((x) => x[0])
        .map((x) => x[0] + " " + x[1]);
      return w.length ? cap(w.join(", ")) : "None";
    };
    const hist = (
      sepNo
        ? [
            {
              a: "September 2026, not run. " + occ("2026-09").key,
              b: "No. The scheduler was interrupted on 30 Sep",
              c: "Nothing to approve",
              d: "None",
              e: "None",
              f: "Not run",
            },
          ]
        : []
    ).concat(
      iss.map((i) => ({
        a: py(i.period) + ", issue " + i.number + ". " + i.key,
        b: sh(last(i).at) + (i.notes.length ? ". " + lbl(i) : ""),
        c: apT(i),
        d: op ? has(i, "available", "retrieved").length + " of " + IDS.length : "Not shown",
        e: op ? has(i, "retrieved").length + " of " + IDS.length : "Not shown",
        f: op ? probs(i) : "Not shown",
      })),
    );
    const C = SCH.counts(L),
      ri = iss.find((i) => i.key + "#" + i.number === s.rep) || iss[iss.length - 1],
      rk = ri.key + "#" + ri.number,
      rm = s.mt[rk] || {},
      rl = lat(ri.key) !== ri;
    const pRow = (i, k) => {
      const d = i.deliveries.find((x) => x.who === k);
      if (!d)
        return {
          a: NM[k],
          b: "Not sent yet",
          c: "No",
          d: "No",
          e: SCH.PERMIT[k] ? "Waiting for approval" : "Will be left out. Access ended 10 Dec 2026",
        };
      const g = d.state === "available" || d.state === "retrieved";
      return {
        a: NM[k],
        b: d.id ? d.id + ", try " + d.tries + " of 3" : "Never sent",
        c: d.av ? sh(d.av) : d.state === "undecided" ? "Not known" : "No",
        d: d.state === "retrieved" ? sh(d.at) : d.state === "undecided" ? "Not known" : "No",
        e:
          d.state === "undecided"
            ? "Undecided: " + (d.tries === 1 ? "the inbox did not answer" : tw(d))
            : d.state === "failed"
              ? d.reason === "not_in_inbox"
                ? "Failed: the copy is not in the inbox"
                : "Failed: the inbox could not be reached"
              : d.state === "suppressed"
                ? "Left out. Access ended 10 Dec 2026"
                : g && !SCH.PERMIT[k]
                  ? "Access ended 10 Dec 2026. Opening is refused now"
                  : "None",
      };
    };
    // the limit of copies for one period, seen from any set of records
    const lastC = (A, p) => SCH.counts(A, p).copies >= SCH.BASE.usageCap,
      limT = (p) =>
        "the third and last copy allowed for " +
        pm(p) +
        ". If it is wrong, A. Okafor must first change the limit, which this demo cannot do.";
    const apGo = () => {
      if (!only("mHis", ["MH"], "approve a copy")) return;
      if (!waits(ri)) {
        refuse("mHis", "This copy does not wait for approval. Nothing changed.");
        return;
      }
      const a = SCH.approve(L, ri.key, ri.number, ri.output);
      if (a.result !== "approved") {
        refuse("mHis", "The copy changed, so it was not approved. Nothing changed.");
        return;
      }
      const d = SCH.deliver(a.ledger, sch(ri.period), ri.key, ri.number, CK, SCH.facts(SCH.PERMIT), true),
        z = stamp(d.ledger, s.nd);
      done(
        "mHis",
        "Approved exactly this copy of " +
          inm(ri) +
          " (fingerprint " +
          ri.output +
          "). It was then placed for everyone who may still see it. Simulated here.",
        { L: z.L, nd: z.nd },
      );
    };
    // the undecided delivery
    const n1 = SCH.find(L, KN, 1),
      td = n1.deliveries.find((d) => d.who === "TW"),
      nl = lat(KN),
      repl = nl !== n1,
      open_ = td.state === "undecided" || td.state === "failed",
      uC = !repl && td.state === "undecided",
      uR = !repl && open_ && td.tries < 3,
      cN_ = SCH.counts(L, "2026-11"),
      nd2 = nl.deliveries.find((d) => d.who === "TW");
    // one wording for tries that settled nothing
    const tn = (a) => (a.length > 1 ? "tries " : "try ") + words(a.map(String)),
      tw = (d) =>
        [...((d.off || []).length ? [tn(d.off) + " could not reach the inbox"] : []), tn(d.unk) + " had no answer"].join(", and ");
    const uT = repl
      ? "That copy was replaced by corrected issue " + nl.number + "."
      : td.state === "undecided"
        ? "Not known. " + (td.tries === 1 ? "The inbox did not answer on " + sh(td.at) + "." : cap(tw(td)) + ".")
        : td.state === "failed"
          ? td.reason === "not_in_inbox"
            ? "No. The inbox answered, and the copy is not there."
            : "No. The inbox could not be reached on " + sh(td.at) + "."
          : td.state === "retrieved"
            ? "Yes. T. Weber opened it on " + sh(td.at) + "."
            : "Yes. The inbox confirmed the copy on " + sh(td.av) + ". T. Weber has not opened it.";
    const aft = (d) =>
      d.state === "undecided"
        ? "No tries are left. Only checking the inbox can settle it."
        : d.tries < 3
          ? "Sending the same copy again is safe."
          : "No tries are left. " +
            (st.paused ? "Once the schedule is resumed, " : "") +
            "A. Okafor or R. Lindqvist can start a corrected issue below, which is sent as a new delivery.";
    const uP = repl
      ? (nd2 && nd2.state !== "suppressed"
          ? "T. Weber has the corrected issue, delivery " +
            nd2.id +
            (nd2.state === "retrieved" ? ", and opened it." : ", and has not opened it.")
          : "T. Weber gets the corrected issue once M. Haddad approves it.") +
        (td.state === "undecided"
          ? " DLV-0093 stays undecided in the history. It no longer matters, because nobody can open that copy."
          : "")
      : td.state === "undecided"
        ? uR
          ? "The copy may or may not be there. Check first, which sends nothing. Sending again uses the same reference, so it cannot make a second copy. The limit of 3 tries is proposed."
          : aft(td)
        : td.state === "failed"
          ? aft(td)
          : "Nothing more to decide. Being available does not mean it was read.";
    const chkGo = () => {
      if (!only("mUnd", OPS, "check a delivery")) return;
      if (!uC) {
        refuse("mUnd", "There is nothing to check for DLV-0093. Nothing changed.");
        return;
      }
      const f = { yes: true, no: false }[s.ia],
        r = SCH.checkInbox(L, KN, 1, "TW", CK, f === undefined ? null : f);
      if (r.result === "still_undecided") {
        done(
          "mUnd",
          "Checked DLV-0093. The inbox " +
            (s.ia === "off" ? "could not be reached" : "did not answer") +
            ", so it is still undecided. Nothing was sent.",
        );
        return;
      }
      const z = stamp(r.ledger, s.nd);
      done(
        "mUnd",
        r.result === "found"
          ? "Checked DLV-0093. The copy is in the inbox of T. Weber: available, not opened. Nothing was sent."
          : "Checked DLV-0093. The copy is not in the inbox of T. Weber, so the delivery failed. " +
              aft(SCH.find(z.L, KN, 1).deliveries.find((d) => d.who === "TW")),
        { L: z.L, nd: z.nd },
      );
    };
    const retGo = () => {
      if (!only("mUnd", OPS, "send a copy again")) return;
      if (!uR) {
        refuse("mUnd", "DLV-0093 cannot be sent again. Nothing changed.");
        return;
      }
      const r = SCH.deliver(
          L,
          sch("2026-11"),
          KN,
          1,
          CK,
          SCH.facts(SCH.PERMIT, { TW: { yes: "ok", no: "ok", lost: "lost", off: "offline" }[s.ia] }),
          true,
        ),
        z = stamp(r.ledger, s.nd),
        d = SCH.find(z.L, KN, 1).deliveries.find((x) => x.who === "TW"),
        c = SCH.counts(z.L, "2026-11");
      done(
        "mUnd",
        "Sent the same copy again as DLV-0093, try " +
          d.tries +
          " of 3. " +
          (d.state === "available"
            ? "The inbox confirmed it."
            : d.state === "failed"
              ? "The inbox could not be reached."
              : d.reason === "inbox_unreachable"
                ? "The inbox could not be reached. An earlier try is still unknown, so the delivery stays undecided."
                : "The inbox did not answer, so it is still undecided.") +
          (d.state !== "available" && d.tries >= 3 ? " " + aft(d) : "") +
          " November still has " +
          pl(c.copies, "copy", "copies") +
          " and " +
          pl(c.usage, "usage entry", "usage entries") +
          ".",
        { L: z.L, nd: z.nd },
      );
    };
    const dup = ([a, b, c]) => ({ a, b: c === "the same" ? b : b === c && typeof b === "string" ? b : b + " now, " + c + " after" });
    // operator actions: the preview and the button use the same dry run
    const oP_ = s.oa === "bf" ? s.bp : s.kp,
      snapA = "2026-12-15T10:30:00Z",
      oK = occ(oP_).key,
      oI = lat(oK);
    const plan = (why) => {
      const f = (n, sn) => ({
        attemptId: "T-" + s.nt,
        now: CK,
        snapshot: sn,
        snapshotAt: snapA,
        rows: 10,
        output: SCH.output(oP_, n, sn),
        startOk: true,
        endOk: true,
      });
      if (s.oa === "bf") return SCH.generate(L, sch(oP_), oP_, f(1, "SNAP-0078"), true);
      if (!oI || oI.output === null) return { ledger: L, result: "nothing_to_correct" };
      if (st.paused) return { ledger: L, result: "paused" };
      const c = SCH.correct(L, oK, why);
      return SCH.generate(c.ledger, sch(oP_), oP_, f(oI.number + 1, "SNAP-0079"), false);
    };
    const pa = s.oa === "pa",
      P = pa ? null : plan("preview"),
      pOk = pa || P.result === "generated",
      pI = !pa && pOk ? SCH.latest(P.ledger, oK) : null,
      PN = pm(oP_);
    const RT = {
      already_issued: PN + " was already issued. A second copy is never made. To change it, start a corrected issue.",
      before_schedule: "The schedule did not exist in " + PN + ". The first period is September 2026.",
      not_due: PN + " is not due yet. It is due " + sw(occ(oP_).dueAt) + ".",
      paused: "The schedule is paused, so no copy can be made. Resume it first.",
      nothing_to_correct: "There is no copy of " + PN + " to correct. Run the missed period first.",
      usage_cap_reached:
        PN +
        " already has three copies, the limit for one period. Only a new schedule rule from A. Okafor could allow more, and this demo has none.",
    };
    const why_ = pOk ? "" : RT[P.result] || "This cannot be done now.",
      c0 = pa ? C : SCH.counts(L, oP_),
      c1 = pa ? C : SCH.counts(P.ledger, oP_);
    const oD = pa
      ? [
          ["Copies, all periods", C.copies, C.copies],
          ["Usage entries", C.usage, C.usage],
          ["New reports", st.paused ? "Stopped" : "Allowed", st.paused ? "allowed" : "stopped"],
          ["References", "Unchanged", "Unchanged"],
        ]
      : [
          [
            "Reference" + (P.result === "before_schedule" ? "" : ", stays the same"),
            P.result === "before_schedule" ? "None" : oK,
            P.result === "before_schedule" ? "None" : "the same",
          ],
          ["Copies for " + PN, c0.copies, c1.copies],
          ["Usage entries", c0.usage, c1.usage],
          ["Attempts", c0.attempts, c1.attempts],
        ];
    const oGo = () => {
      const w = s.orr.trim();
      if (
        !only(
          "mOp",
          OPS,
          pa ? (st.paused ? "resume" : "pause") + " the schedule" : s.oa === "bf" ? "run a missed period" : "start a corrected issue",
        )
      )
        return;
      if (!pOk) {
        refuse("mOp", why_ + " Nothing changed.");
        return;
      }
      if (!w) {
        bad("or", "Give a reason. It is kept with the history.", "or");
        return;
      }
      if (pa) {
        const n = !st.paused;
        done(
          "mOp",
          (n
            ? "Paused the schedule. No new report is made until it is resumed. Copies already issued stay available."
            : "Resumed the schedule. Its version did not change.") +
            " Reason: " +
            w,
          {
            st: Object.assign({}, st, { paused: n }),
            pv: [...s.pv, "15 Dec 2026, 11:00 UTC, " + nm + ": " + (n ? "paused" : "resumed") + ". Reason: " + w],
            orr: "",
            tx: false,
          },
        );
        return;
      }
      const r = plan(w),
        i = SCH.latest(r.ledger, oK);
      done(
        "mOp",
        (s.oa === "bf"
          ? "Ran " + PN + " once. "
          : "Started corrected issue " + i.number + " of " + PN + ". Issue " + i.corrects + " can no longer be opened. ") +
          "One copy was made and waits for M. Haddad. Nobody has it yet. " +
          (lastC(r.ledger, oP_) ? "It is " + limT(oP_) + " " : "") +
          "Reason: " +
          w,
        {
          L: r.ledger,
          nt: s.nt + 1,
          rep: oK + "#" + i.number,
          mt: Object.assign({}, s.mt, { [oK + "#" + i.number]: { by: s.who, why: w } }),
          orr: "",
        },
      );
    };
    // December test on a copy of the records
    const T = (() => {
      const p = "2026-12",
        S_ = sch(p),
        K_ = occ(p).key,
        c = SCH.cutoffUtc(S_, p),
        out_ = [];
      let A = L,
        old_ = false,
        fr_ = null;
      const at = (t) => t.slice(11, 16) + " GMT: ";
      const nr =
        Date.parse(c || D9 + "0:00Z") < Date.parse("2026-12-31T08:20:00Z")
          ? "2026-12-31T08:20:00Z"
          : new Date(Date.parse(c || D9 + "0:00Z") + 6e4).toISOString();
      const G = (o, x) => {
        const f = Object.assign(
            {
              attemptId: "TEST-1",
              now: D9 + "0:00Z",
              snapshot: "test A",
              snapshotAt: c || D9 + "0:00Z",
              rows: 10,
              output: SCH.output(p, 1, "test A"),
              startOk: true,
              endOk: true,
            },
            o,
          ),
          r = SCH.generate(A, S_, p, f, false);
        A = r.ledger;
        if (r.result === "snapshot_stale") old_ = true;
        const n = SCH.counts(A, p).attempts;
        out_.push(
          at(f.now) +
            ({
              generated: "one copy was made" + (n > 1 ? " at attempt " + n : "") + ".",
              already_issued: (x || "a second start signal came") + ". The report was already issued, so nothing was made.",
              suppressed:
                "the source right ended while the report was being made. The output was withheld, with no copy and no usage entry.",
              source_not_permitted: "refused. The right to the source had already ended. This is not counted as an attempt.",
              failed: "attempt " + n + " failed. No copy and no usage entry.",
              attempts_exhausted: "refused. No attempts are left; the limit is 3.",
              snapshot_stale: "refused. The data is more than 48 hours old by then.",
              cutoff_missing: "refused. December has no cutoff.",
              paused: "refused. The schedule is paused.",
            }[r.result] || "refused."),
        );
        return r.result;
      };
      const V = (o, src, t) => {
        const r = SCH.deliver(A, S_, K_, 1, t || D9 + "3:00Z", SCH.facts(SCH.PERMIT, o || {}), src !== false);
        A = r.ledger;
        out_.push(
          at(t || D9 + "3:00Z") +
            ({
              reconciled:
                src === false
                  ? "delivery was withheld from everyone, because the source right had ended."
                  : o && o.MH
                    ? "delivery done, but one inbox could not be reached."
                    : "the copy was placed for everyone who may see it.",
              approval_required: "not delivered. M. Haddad must approve this copy first.",
              not_generated: "nothing to deliver.",
            }[r.result] || "not delivered."),
        );
      };
      const AP = () => {
        const i = SCH.latest(A, K_);
        A = SCH.approve(A, K_, 1, i.output).ledger;
        out_.push("09:10 GMT: M. Haddad approved exactly this copy (test).");
        V({}, true, "2026-12-31T09:12:00Z");
      };
      const q = s.tc,
        g1 = G(
          q === "half"
            ? { endOk: false }
            : q === "before"
              ? { startOk: false }
              : q === "ref"
                ? { snapshot: "test B", snapshotAt: nr, output: SCH.output(p, 1, "test B") }
                : q === "chg" || q === "fail"
                  ? { output: null }
                  : q === "empty"
                    ? { rows: 0 }
                    : q === "late"
                      ? { now: "2026-12-31T10:01:00Z" }
                      : {},
        );
      if (g1 === "generated") {
        if (q === "two") G({ attemptId: "TEST-2", now: D9 + "2:00Z" });
        if (q === "lost") G({ now: D9 + "5:00Z" }, "the answer was lost and the same signal was sent again");
        if (q === "off") {
          V({ MH: "offline" });
          if (s.tx) V({}, true, "2026-12-31T09:18:00Z");
          else fr_ = "Test: try again at 09:18";
        } else if (q === "off3") {
          V({ MH: "offline" });
          V({ MH: "offline" }, true, "2026-12-31T09:18:00Z");
          V({ MH: "offline" }, true, "2026-12-31T09:33:00Z");
          V({ MH: "offline" }, true, "2026-12-31T09:48:00Z");
          out_[out_.length - 1] = "09:48 GMT: not tried a fourth time. The limit is 3 tries.";
        } else {
          V({}, q !== "after", q === "late" ? "2026-12-31T10:04:00Z" : q === "lost" ? D9 + "6:00Z" : "");
          if (q === "ref") {
            if (s.tx) AP();
            else fr_ = "Test: M. Haddad approves";
          }
        }
      } else if (g1 === "suppressed") {
        if (s.tx) {
          if (G({ attemptId: "TEST-2", now: "2026-12-31T09:20:00Z" }) === "generated") V({}, true, "2026-12-31T09:23:00Z");
        } else fr_ = "Test: restore the right and try again";
      } else if (g1 === "failed") {
        if (q === "fail") {
          ["4", "8"].forEach((m_, j) => G({ attemptId: "TEST-" + (j + 2), now: D9 + m_ + ":00Z", output: null }));
          G({ attemptId: "TEST-4", now: "2026-12-31T09:12:00Z" });
        } else if (G({ attemptId: "TEST-2", now: D9 + "2:00Z", snapshot: "test B", output: SCH.output(p, 1, "test B") }) === "generated") {
          V({});
          if (s.tx) AP();
          else fr_ = "Test: M. Haddad approves";
        }
      }
      const i = A.issues.find((x) => x.key === K_),
        n = SCH.counts(A, p),
        av = i ? has(i, "available").length : 0,
        w = i ? i.deliveries.length : 0,
        fl = i && has(i, "failed").length,
        rv =
          i && i.approved !== null && i.approved === i.output
            ? "It needed a review, and M. Haddad approved it in this test."
            : "It needs a review.";
      return {
        ran: g1 !== "cutoff_missing" && g1 !== "paused",
        steps: out_,
        n,
        i,
        fr: fr_,
        lab: (i && lbl(i)) || "None",
        t:
          g1 === "cutoff_missing"
            ? "No cutoff, nothing was made."
            : g1 === "paused"
              ? "Paused, nothing was made."
              : !n.copies
                ? "No copy was made, and nobody received anything."
                : !w
                  ? "One copy was made. It waits for approval, so nobody has it yet."
                  : !av
                    ? "One copy was made, but delivery was withheld from everyone."
                    : op
                      ? "One copy, available to " + pl(av, "person", "people") + "." + (fl ? " One inbox could not be reached." : "")
                      : fl
                        ? "One copy was made. One inbox could not be reached."
                        : "One copy, placed for the people who may see it.",
        p:
          g1 === "cutoff_missing"
            ? "Set December’s cutoff at the top of this page, then test again."
            : g1 === "paused"
              ? "Resume the schedule, then test again."
              : q === "fail"
                ? old_
                  ? "The data was more than 48 hours old after " +
                    pl(n.attempts, "attempt") +
                    ", so no other attempt was allowed. A later cutoff allows all 3."
                  : "All 3 attempts failed, so there is no December report to send."
                : old_ && !n.copies
                  ? "The data was more than 48 hours old by then, so nothing was made. A later cutoff avoids this."
                  : q === "before"
                    ? "The right to the source is checked before anything is made. It must be restored first."
                    : q === "empty"
                      ? "The report says “No cash rows for December”. That is not the same as zero cash."
                      : q === "half" && !s.tx
                        ? "No part of the report is kept or sent. Nobody is told who the other recipients are."
                        : q === "ref"
                          ? "The data was refreshed at " + sh(nr) + ", after the cutoff. The copy is labelled. " + rv
                          : q === "chg"
                            ? "The second attempt used different data from the first. " + rv
                            : q === "off3"
                              ? "After three tries the delivery stays failed. The other copies are not touched."
                              : q === "late"
                                ? "Late is a label. It does not stop the report."
                                : "The same reference is used throughout: " + K_ + ".",
      };
    })();
    // checker
    const cOk = okYear(s.cl) && !isNaN(Date.parse(s.cl + ":00Z")),
      cr_ = cOk ? SCH.resolve(s.cl, LZ, s.sk, s.rp2) : null,
      cT = s.cl.slice(11, 16);
    const moD = (h) => SCH.dueDate(s.mo2, h),
      dOf = (x) => (x.date ? SCH.resolve(x.date + "T09:00", LZ, "shift_forward", "first").utc : null),
      mE = moD(SCH.EW),
      day = (d) => sw(d + "T12:00:00Z").replace(/ \d{4},.*/, ""),
      hol = mE.skipped.filter((d) => SCH.EW.includes(d));
    // own copies
    const own = s.none
      ? []
      : SCH.ownView(L, s.who, !!SCH.PERMIT[s.who])
          .sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : a.number - b.number))
          .map((o) => {
            const i = L.issues.find((x) => x.period === o.period && x.number === o.number),
              d = i.deliveries.find((x) => x.who === s.who),
              op2 = d.state === "retrieved",
              ti = py(o.period) + (o.number > 1 ? ", corrected issue " + o.number : "");
            return {
              t: ti,
              s: !o.current
                ? waits(lat(i.key))
                  ? "Being corrected, so it cannot be opened now. You will get the corrected copy once it is approved."
                  : "Replaced by the corrected issue in this list. It can no longer be opened."
                : op2
                  ? "First opened " + sh(d.at)
                  : "Available since " + sh(d.av) + ", not opened",
              can: o.current,
              b: "Open " + inm(i),
              go: () => {
                const r = SCH.open(L, i.key, i.number, s.who, CK, SCH.PERMIT[s.who]);
                if (r.result !== "opened") {
                  refuse("mIn", "This copy can no longer be opened.");
                  return;
                }
                const f = "Your access was checked again first. The report’s figures are not part of this demo.";
                if (op2) tell("mIn", "Opened " + ti + " again. " + f);
                else done("mIn", "Opened " + ti + ". " + f, { L: r.ledger });
              },
            };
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
        noAcc: rfT,
        is: rfT ? m(() => false) : base.is,
        hdP: !rfT && !["denied", "loading"].includes(s.tab),
        naH: s.who === "JP" ? "Your access to this report has ended" : "You cannot see this schedule",
        naP:
          s.who === "JP"
            ? "You cannot see this schedule or open its reports. If you still need this report, ask A. Okafor."
            : "You see your own copies and nothing about other people. They are listed under Primary decision. If you expected a report that is not there, ask A. Okafor.",
        full: !mine,
        lgT: mine ? "Not shown to this person." : "Not shown. The list can name other recipients.",
        h1T: mine ? "Monthly board cash report" : "Monthly board cash report: schedule and deliveries",
        inTx:
          s.who === "JP" || (s.tab === "denied" && !rf)
            ? "About your access to this report."
            : mine
              ? "The copies of this report sent to you."
              : "When the next report is due, what blocks it, and who received the earlier ones.",
        see,
        op,
        noOp: !op,
        noN: !op,
        noS: s.none && (op || mh),
        twV: s.who === "TW",
        jpV: s.who === "JP",
        canN: op || mh,
        k1: sw(dO.dueAt),
        k1s: (D.length ? "blocked: " + words(D) : "ready, in this demo") + ". Europe/London",
        k2: dA ? sh(dA) : "Not set",
        k2s: dA ? hrs(Date.parse(dO.dueAt) - Date.parse(dA)) + " before the due time" : "the year-end cash close time was not agreed",
        k3: op ? String(okP.length) : "Not shown",
        k3s: op
          ? "and " + noP.length + " whose access ended: " + noP.map((k) => NM[k]).join(", ")
          : "only A. Okafor and R. Lindqvist see this",
        k4: op ? String(und.length) : "Not shown",
        k4s: op
          ? und.length
            ? und.map((x) => x.d.id + " to " + NM[x.d.who] + ", " + pm(x.i.period) + ": " + x.d.state).join("; ")
            : open_
              ? "DLV-0093 belongs to a replaced copy"
              : "every current delivery is in its inbox"
          : "only A. Okafor and R. Lindqvist see this",
        hT: D.length
          ? (st.paused && dA ? "No, not while the schedule is paused. " : "Not yet. ") +
            "It is due " +
            sw(dO.dueAt).replace(", ", " at ") +
            ", and " +
            words(D) +
            "."
          : op
            ? "Yes, in this demo: one copy, for " + (okP.length === 3 ? "three" : okP.length) + " people. J. Park is left out."
            : "Yes, in this demo: one copy, for the people who may see it.",
        hP: !dA
          ? "Without one the report is not made. It was left blank because the year-end cash close time was not agreed."
          : st.paused
            ? "Nothing is made while the schedule is paused. If December is made more than 60 minutes after the due time, it is labelled late."
            : "It is due " +
              sw(dO.dueAt) +
              " and uses data as of " +
              sw(dA) +
              ". If the start signal comes twice, the second one makes nothing." +
              (op ? " J. Park’s access to this report ended on 10 Dec 2026." : "") +
              " Nothing really runs here.",
        nx: steps.length
          ? "Next step: " + steps.join(". Then ") + "."
          : (op ? "Next step: none for now." : "Nothing is waiting for M. Haddad.") + " The report is due " + sw(dO.dueAt) + ".",
        cp: s.cp,
        setCp: (e) => {
          const q = e.target.value;
          free({ cp: q, cv: cutOf(st, q) || sug(st, q) });
        },
        cv: s.cv,
        setCv: (e) => free({ cv: e.target.value }),
        cr: s.cr,
        setCr: (e) => free({ cr: e.target.value }),
        eCv: s.er.cv || "",
        eCr: s.er.cr || "",
        cGo,
        mCut: M("mCut"),
        cN:
          (cur ? "Saved now: " + sw(SCH.cutoffUtc(sch(s.cp), s.cp)) + ". " : "Nothing is saved yet. ") +
          (cU === null
            ? /^\d{4}-/.test(s.cv)
              ? "The year entered is far from the due time."
              : "Enter a full date and time."
            : "Entered: " +
              sw(new Date(cU).toISOString()).replace(/ (GMT|BST)$/, " London time") +
              ". " +
              (cU >= due
                ? "That is not before the due time."
                : "That is " +
                  hrs(due - cU) +
                  " before the due time" +
                  (!cur && s.cv === sug(st, s.cp) ? ", as a suggestion" : "") +
                  (cR === "cutoff_too_old" ? ", which is too early." : "."))) +
          "",
        runs: ["2026-12", "2027-01", "2027-02"].map(run),
        rev: String(top),
        stN: st.paused ? "The schedule is paused." : "",
        ruT: s.ru ? "on" : "off",
        ruP: s.ru ? "true" : "false",
        ruO: s.ru,
        ruF: () => set({ ru: !s.ru }),
        rules: kv([
          ["Runs", "Last business day of each month"],
          ["Due time", "09:00, late after 60 minutes"],
          ["Time zone", "Europe/London"],
          ["Calendar", "England and Wales bank holidays"],
          ["Cutoff", "Entered for each month. No cutoff, no report"],
          ["Data age", "At most 48 hours at the start"],
          ["Limits", "3 attempts, and 3 copies for each period"],
          ["Recipient role", "Board cash reader"],
          ["Approval", "Not needed, except when data changed, was refreshed after the cutoff, or the issue is a correction"],
          ["Clock changes", "A skipped time moves forward. A repeated time uses the first"],
          ["State", st.paused ? "Paused" : "Not paused"],
        ]),
        vers,
        hasPv: s.pv.length > 0,
        pvs: li(s.pv),
        hist,
        cnt:
          "So far: " +
          pl(C.copies, "copy", "copies") +
          ", " +
          pl(C.usage, "usage entry", "usage entries") +
          " and " +
          pl(C.attempts, "attempt") +
          ". On 30 Nov a second start signal at 09:02 made nothing, because November was already issued.",
        reps: iss.map((i) => {
          const q = i.key + "#" + i.number;
          return ch(q === rk, pm(i.period) + (i.number > 1 ? ", corrected issue " + i.number : ""), () => free({ rep: q }));
        }),
        rpT:
          py(ri.period) +
          ", issue " +
          ri.number +
          ": " +
          (rl
            ? "replaced by issue " + (ri.number + 1) + ". Nobody can open it now. " + kept(ri)
            : waits(ri)
              ? "waiting for M. Haddad. Nobody has it yet."
              : "the current copy."),
        rpP:
          "Made " +
          sh(last(ri).at) +
          " from data " +
          ri.snapshot +
          (ri.notes.length ? ". Labels: " + lbl(ri).toLowerCase() : "") +
          ". Fingerprint " +
          ri.output +
          "." +
          (rm.by ? " Asked for by " + NM[rm.by] + " on 15 Dec 2026. Reason: " + rm.why : ""),
        needA: waits(ri),
        apN: lastC(L, ri.period)
          ? "This is " + limT(ri.period)
          : "If the copy is wrong, leave it unapproved and ask for a corrected issue below" +
            (st.paused ? ", once the schedule is resumed." : "."),
        apGo,
        mHis: M("mHis"),
        ppl: op,
        ppC: "People, " + inm(ri),
        pp: IDS.map((k) => pRow(ri, k)),
        uT,
        uP,
        uAny: uC || uR,
        uC,
        uR,
        uD: [
          ["Reference, stays the same", KN, "the same"],
          ["Copies for November", cN_.copies, cN_.copies],
          ["Usage entries", cN_.usage, cN_.usage],
          ["Tries, of 3", td.tries, uR ? td.tries + 1 : "no more"],
        ].map(dup),
        ia: s.ia,
        setIa: (e) => free({ ia: e.target.value }),
        chkGo,
        retGo,
        mUnd: M("mUnd"),
        oas: [
          ["bf", "Run a missed period"],
          ["co", "Correct a report"],
          ["pa", st.paused ? "Resume" : "Pause"],
        ].map(([q, t]) => ch(s.oa === q, t, () => free({ oa: q, orr: "" }))),
        oBf: s.oa === "bf",
        oCo: s.oa === "co",
        bp: s.bp,
        setBp: (e) => free({ bp: e.target.value }),
        kp: s.kp,
        setKp: (e) => free({ kp: e.target.value }),
        oT: pa
          ? st.paused
            ? "The schedule is paused. Resuming allows new reports again."
            : "Pausing stops new reports. Issued copies stay available."
          : !pOk
            ? "Not possible. " + why_
            : s.oa === "bf"
              ? "Makes one copy of " + PN + ", then waits for M. Haddad."
              : "Until the corrected copy is approved, nobody can open the " + PN + " report.",
        oP: pa
          ? "Checking and sending an issued copy again still work while paused. The version and the references do not change."
          : !pOk
            ? ""
            : (s.oa === "bf"
                ? "Uses cash data as known on 15 Dec 2026, not on " + sh(SCH.cutoffUtc(sch(oP_), oP_)).replace(/ \d{4},.*/, "") + ". "
                : "Makes issue " +
                  pI.number +
                  " with cash data as known on 15 Dec 2026. Issue " +
                  oI.number +
                  " stays in the history with its deliveries. " +
                  kept(oI) +
                  " ") +
              "It will be labelled: " +
              lbl(pI).toLowerCase() +
              "." +
              (lastC(P.ledger, oP_) ? " It will be " + limT(oP_) : ""),
        orr: s.orr,
        setOr: (e) => free({ orr: e.target.value }),
        eOr: s.er.or || "",
        oB: pa
          ? st.paused
            ? "Resume the schedule"
            : "Pause the schedule"
          : s.oa === "bf"
            ? "Run " + PN
            : "Start the corrected " + PN + " issue",
        oGo,
        mOp: M("mOp"),
        oD: oD.map(([a, b, c]) => dup([a, b, c])),
        tc: s.tc,
        setTc: (e) => set({ tc: e.target.value, tx: false }),
        tT: T.t,
        tP: T.p,
        tS: li(T.steps.map(cap)),
        tRan: !!T.ran,
        tF: !!T.fr,
        tB: T.fr || "",
        tGo: () => {
          set({ tx: true });
          foc("te1554");
        },
        tC: kv([
          ["Copies", String(T.n.copies)],
          ["Usage entries", String(T.n.usage)],
          ["Attempts", String(T.n.attempts)],
          ["Labels", T.lab],
        ]),
        tPp: op,
        tR: IDS.map((q) => {
          const d = T.i && T.i.deliveries.find((x) => x.who === q);
          return {
            a: NM[q],
            b: !d
              ? SCH.PERMIT[q]
                ? "Nothing sent"
                : "Nothing sent. Access ended 10 Dec 2026"
              : d.state === "available"
                ? "Available " + d.at.slice(11, 16) + " GMT"
                : d.state === "failed"
                  ? "Failed: inbox not reached, " + d.tries + " of 3 tries"
                  : d.reason === "source_not_permitted"
                    ? "Withheld: the source right ended"
                    : "Left out. Access ended 10 Dec 2026",
          };
        }),
        cl: s.cl,
        setCl: (e) => set({ cl: e.target.value }),
        eCl: cOk ? "" : "Enter a full date and time from 2020 to 2035.",
        q1: () => set({ cl: "2027-03-28T01:30" }),
        q1p: s.cl === "2027-03-28T01:30" ? "true" : "false",
        q2: () => set({ cl: "2026-10-25T01:30" }),
        q2p: s.cl === "2026-10-25T01:30" ? "true" : "false",
        sk: s.sk,
        setSk: (e) => set({ sk: e.target.value }),
        rp2: s.rp2,
        setRp: (e) => set({ rp2: e.target.value }),
        clT: !cOk
          ? "Not calculated, because the date or time is not complete."
          : cr_.clock === "skipped"
            ? cT +
              " does not exist on " +
              day(s.cl.slice(0, 10)) +
              ". The clocks go forward. " +
              (cr_.utc ? "The run moves to " + sw(cr_.utc) + ", " + cr_.utc.slice(11, 16) + " UTC." : "There is no run.")
            : cr_.clock === "repeated"
              ? cT +
                " happens twice on " +
                day(s.cl.slice(0, 10)) +
                ". The clocks go back. The " +
                s.rp2 +
                " one is used: " +
                sw(cr_.utc) +
                ", " +
                cr_.utc.slice(11, 16) +
                " UTC."
              : "An ordinary time: " + sw(cr_.utc) + ", " + cr_.utc.slice(11, 16) + " UTC.",
        clP: "This schedule never meets one: London changes its clocks on Sundays, and reports are due on business days.",
        mo2: s.mo2,
        setMo: (e) => set({ mo2: e.target.value }),
        moT:
          py(s.mo2) +
          " is due " +
          sw(dOf(mE)) +
          "." +
          (hol.length
            ? " " + hol.map(day).join(" and ") + (hol.length > 1 ? " are bank holidays." : " is a bank holiday.")
            : mE.skipped.length
              ? " The month ends on a weekend."
              : " No holiday or weekend moves it."),
        moR: [
          ["England and Wales (used)", mE],
          ["Scotland", moD(SCH.SC)],
          ["Weekends only", moD([])],
        ].map(([a, x]) => ({ k: a, v: sw(dOf(x)) + (x.date !== mE.date ? ". Different" : "") })),
        inT: s.none
          ? "Nothing is scheduled."
          : s.who === "RL"
            ? "You prepare this report but do not receive it."
            : own.length && !own.some((o) => o.can)
              ? "No report in your inbox can be opened now."
              : own.length
                ? pl(own.filter((o) => o.can).length, "report") +
                  " in your inbox can be opened. Access is checked again each time you open one."
                : "No reports in your inbox.",
        inH: own.length > 0,
        inb: own,
        mIn: M("mIn"),
        oldGo: () => refuse("mJp", "Not opened. Access is checked each time, and your access to this report has ended."),
        mJp: M("mJp"),
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who)
            set({ who: e.target.value, msg: {}, er: {}, cr: "", orr: "", cv: cutOf(st, s.cp) || sug(st, s.cp) });
        },
        none: s.none,
        setNone: () => free({ none: !s.none }),
        mNo: M("mNo"),
        addS: () => {
          if (!only("mNo", ["AO"], "add a schedule")) return;
          set(
            Object.assign(START(), {
              who: s.who,
              log: [
                ...(s.log || []),
                { t: stampT + nm + ": Added the demo schedule SCH-007 with its original example history. Earlier changes were cleared." },
              ],
            }),
          );
          foc("out1554");
        },
        back: {
          next: this.back(WD(), "out1554"),
          empty: this.back({ none: true }, "nt1554"),
          denied: this.back({ who: "JP" }, "x1554"),
          stale: this.back(Object.assign(WD(), { tc: "ref" }), "te1554"),
          rec: this.back(Object.assign(WD(), { tc: "half" }), "te1554"),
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
