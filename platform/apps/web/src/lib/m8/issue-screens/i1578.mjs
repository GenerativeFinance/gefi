// #1578 Method-neutral multi-institution sharing decision: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const root = {};

  var at = function (d, t) {
    return Date.parse(d + "T" + (t || "00:00:00") + "Z");
  };
  var NOW = at("2026-12-15", "11:00:00"),
    HOUR = 36e5,
    DAY = 864e5,
    MIN = 3,
    EPS = 0.4,
    TOTAL = 1;
  function canon(v) {
    return Array.isArray(v)
      ? "[" + v.map(canon).join(",") + "]"
      : v && typeof v === "object"
        ? "{" +
          Object.keys(v)
            .sort()
            .map(function (k) {
              return JSON.stringify(k) + ":" + canon(v[k]);
            })
            .join(",") +
          "}"
        : JSON.stringify(v === undefined ? null : v);
  }
  function fp(v) {
    var s = canon(v),
      a = 0x811c9dc5,
      b = 0x1b873593,
      i;
    for (i = 0; i < s.length; i++) {
      a = Math.imul(a ^ s.charCodeAt(i), 0x01000193);
      b = Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995);
      b ^= b >>> 13;
    }
    return ("0000000" + (a >>> 0).toString(16)).slice(-8) + ("0000000" + (b >>> 0).toString(16)).slice(-8);
  }
  var clean = function (x) {
    return Math.round(x * 1e9) / 1e9;
  };
  function usd(cents, d) {
    if (cents === null || cents === undefined) return "not known";
    var n = Math.abs(cents),
      w = d === 2 ? Math.floor(n / 100) : Math.round(n / 100),
      s = String(w).replace(/\B(?=(\d{3})+$)/g, ",");
    if (d === 2) s += "." + ("0" + (n % 100)).slice(-2);
    return "USD " + (cents < 0 && (w || (d === 2 && n % 100)) ? "\u2212" : "") + s;
  }
  var whole = function (cents) {
    return (cents < 0 ? -1 : 1) * Math.round(Math.abs(cents) / 100) * 100;
  };
  var M = {
    N: "Northwind Analytics (demo)",
    F: "Fjord Data Cooperative (demo)",
    T: "Tidewater Credit Union (demo)",
    X: "a new third institution (example)",
  };
  var FIGURES = { N: 21240000, FT: 24356075 };
  var SCOPE = {
    id: "SCOPE-03",
    version: 1,
    useCase: "UC-03",
    output: "One total stress loss for one month-end, whole US dollars",
    calc: "v1",
    group: ["N", "F", "T"],
    quorum: 3,
    lastDay: "2027-03-31",
    keepDays: 90,
  };
  var PERMS = {
    N: { signed: at("2026-11-16", "10:00:00") },
    F: { signed: at("2026-11-17", "14:00:00") },
    T: { signed: at("2026-11-18", "09:00:00"), withdrawn: at("2026-12-12", "09:00:00") },
  };
  var BUDGET = {
    id: "PB-03",
    revision: 1,
    total: TOTAL,
    perRound: EPS,
    mechanism: "Random noise added by the coordinator to the total",
    reviewed: at("2026-11-20", "15:00:00"),
    by: "T. Weber",
    applied: false,
  };
  var HISTORY = [
    ["2026-11-09", "09:00:00", "R. Lindqvist drafted UC-03."],
    ["2026-11-16", "10:00:00", "Northwind signed SCOPE-03 version 1."],
    ["2026-11-17", "14:00:00", "Fjord signed."],
    ["2026-11-18", "09:00:00", "Tidewater signed."],
    ["2026-11-20", "15:00:00", "T. Weber reviewed the budget PB-03."],
    ["2026-11-23", "09:00:00", "Rehearsal R1: opened with a fixed group of three; 0.4 of the budget held."],
    ["2026-11-26", "10:00:00", "Rehearsal R1: made-up figure entered for Northwind."],
    ["2026-11-26", "11:00:00", "Rehearsal R1: made-up figure entered for Fjord."],
    ["2026-11-27", "09:30:00", "Rehearsal R1: made-up figure entered for Tidewater."],
    ["2026-11-28", "12:00:00", "Rehearsal R1: total released; 0.4 charged."],
    ["2026-12-12", "09:00:00", "Tidewater withdrew."],
  ].map(function (h) {
    return { at: at(h[0], h[1]), text: h[2] };
  });
  function permission(m, t, perms) {
    var p = (perms || PERMS)[m];
    if (!p || t < p.signed) return "not signed";
    if (p.withdrawn !== undefined && t >= p.withdrawn) return "withdrawn";
    return t >= at(SCOPE.lastDay) + DAY ? "ended" : "current";
  }
  function permissions(t, perms) {
    var ids = Object.keys(perms || PERMS),
      rows = ids.map(function (m) {
        return { id: m, name: M[m], state: permission(m, t, perms) };
      });
    return {
      rows: rows,
      current: rows.filter(function (r) {
        return r.state === "current";
      }).length,
      of: SCOPE.quorum,
    };
  }
  var fresh = function (checked, t) {
    return checked !== null && checked <= t && t - checked <= DAY;
  };
  function world(o) {
    o = o || {};
    var w = {
      spent: 0,
      total: TOTAL,
      members: { N: { status: "enrolled", key: "kN" }, F: { status: "enrolled", key: "kF" }, T: { status: "enrolled", key: "kT" } },
      rounds: {},
      order: [],
      releases: [],
    };
    if (o.r1 !== false) {
      open(w, { id: "R1", month: "2026-10", group: ["N", "F", "T"] });
      ["N", "F", "T"].forEach(function (m) {
        deliver(w, "R1", m, {});
      });
      finish(w, "R1", { verify: "ok" });
    }
    if (o.withdrawn) withdraw(w, "T");
    return w;
  }
  var held = function (w) {
    return w.order.reduce(function (s, id) {
      return s + (w.rounds[id].reservation === "held" ? w.rounds[id].eps : 0);
    }, 0);
  };
  var no = function (code, http, extra) {
    var r = { ok: false, code: code, http: http };
    for (var k in extra || {}) r[k] = extra[k];
    return r;
  };
  function open(w, q) {
    var g = q.group || [],
      n = q.quorum === undefined ? g.length : q.quorum,
      eps = q.eps === undefined ? EPS : q.eps,
      i;
    if (
      g.length < 3 ||
      g.length > 100 ||
      typeof n !== "number" ||
      n % 1 !== 0 ||
      n < 3 ||
      n > 100 ||
      !(typeof eps === "number" && eps > 0 && isFinite(eps))
    )
      return no("invalid_round_configuration", 400);
    if (w.spent + (eps + held(w)) > w.total + 1e-12) return no("privacy_budget_exhausted", 403);
    if (n !== g.length) return no("invalid_approved_roster", 400);
    for (i = 0; i < g.length; i++)
      if (g.indexOf(g[i]) !== i || !w.members[g[i]] || w.members[g[i]].status !== "enrolled") return no("invalid_approved_roster", 403);
    var r = {
      id: q.id,
      month: q.month,
      version: q.version || "v1",
      eps: eps,
      quorum: n,
      group: g.map(function (m) {
        return { id: m, key: w.members[m].key };
      }),
      deliveries: {},
      reservation: "held",
      status: "open",
      exposure: false,
      op: null,
    };
    w.rounds[q.id] = r;
    w.order.push(q.id);
    return { ok: true, http: 201, round: r };
  }
  function deliver(w, id, m, q) {
    q = q || {};
    var r = w.rounds[id],
      p = w.members[m],
      slot =
        r &&
        r.group.filter(function (x) {
          return x.id === m;
        })[0],
      body = q.content || "as agreed";
    if (!r || !p || p.status !== "enrolled" || !slot || slot.key !== p.key || (q.version || "v1") !== r.version || q.signature === "wrong")
      return no("invalid_contribution", 403);
    if (q.age !== undefined && q.age >= 300) return no("expired_contribution", 401);
    var old = r.deliveries[m];
    if (old) return old.content === body ? { ok: true, http: 200, repeat: true, receipt: old.receipt } : no("contribution_conflict", 409);
    if (r.status !== "open") return no("round_closed", 409);
    r.deliveries[m] = { content: body, receipt: fp([id, m, body]) };
    return { ok: true, http: 201, repeat: false, receipt: r.deliveries[m].receipt };
  }
  function withdraw(w, m) {
    if (w.members[m]) w.members[m].status = "withdrawn";
  }
  var intact = function (w, r) {
    return (
      r.group.length === r.quorum &&
      r.group.every(function (x) {
        var p = w.members[x.id];
        return p && p.status === "enrolled" && p.key === x.key;
      })
    );
  };
  function finish(w, id, q) {
    q = q || {};
    var r = w.rounds[id],
      who = q.who || "T",
      hit = function (p) {
        if (q.withdrawAt === p) withdraw(w, who);
      };
    if (!r) return no("not_found", 404);
    if (r.op) return Object.assign({ again: true }, r.op);
    if (!intact(w, r)) return no("frozen_roster_requires_review", 409);
    if (Object.keys(r.deliveries).length < r.quorum) return no("cohort_too_small", 409);
    if (!(w.spent + r.eps <= w.total + 1e-12)) return no("budget_or_reservation_missing", 409);
    var fail = function (code, http) {
      r.status = "stopped";
      r.op = no(code, http, { charged: r.exposure, possiblySeen: code === "context_or_roster_changed_exposure_retained" });
      return r.op;
    };
    r.status = "running";
    hit("admitted");
    if ((q.verify || "none") === "none") return fail("approved_context_unavailable", 503);
    if (!intact(w, r)) return fail("context_or_roster_changed", 409);
    w.spent += r.eps;
    r.reservation = "charged";
    r.exposure = true;
    hit("prepare");
    if (q.verify === "simulated") return fail("preparation_rejected", 503);
    if (q.verify === "failed") return fail("verification_rejected", 422);
    hit("evaluate");
    if (!intact(w, r)) return fail("context_or_roster_changed", 409);
    hit("publish");
    if (!intact(w, r)) return fail("context_or_roster_changed_exposure_retained", 409);
    r.status = "released";
    var total = whole(FIGURES.N + FIGURES.FT);
    r.op = { ok: true, http: 200, charged: true, receipt: fp([id, r.month, total, r.group.length]), total: total };
    w.releases.push({ round: id, month: r.month, total: total, size: r.group.length, receipt: r.op.receipt });
    hit("after");
    return r.op;
  }
  function budget(w) {
    var h = held(w);
    return {
      total: w.total,
      spent: clean(w.spent),
      held: clean(h),
      left: clean(Math.max(0, w.total - w.spent)),
      free: clean(Math.max(0, w.total - w.spent - h)),
    };
  }
  var all = function (w, id, who) {
    (who || ["N", "F", "T"]).forEach(function (m) {
      deliver(w, id, m, {});
    });
  };
  var next = function (w, id, x) {
    return open(w, Object.assign({ id: id || "R2", month: "2026-11", group: ["N", "F", "T"] }, x || {}));
  };
  var CASES = {
    before: [
      "Withdrawn before the round, old group of three",
      function (w) {
        withdraw(w, "T");
        return next(w);
      },
    ],
    two: [
      "Two institutions only",
      function (w) {
        withdraw(w, "T");
        return next(w, "R2", { group: ["N", "F"] });
      },
    ],
    lower: [
      "Group of three, but two would be enough",
      function (w) {
        return next(w, "R2", { quorum: 2 });
      },
    ],
    opened: [
      "Withdrawn after the round opened",
      function (w) {
        next(w);
        all(w, "R2", ["N", "F"]);
        withdraw(w, "T");
        return finish(w, "R2", { verify: "ok" });
      },
    ],
    dropout: [
      "One institution never delivers",
      function (w) {
        next(w);
        all(w, "R2", ["N", "T"]);
        return finish(w, "R2", { verify: "ok" });
      },
    ],
    repeat: [
      "The same delivery arrives twice",
      function (w) {
        next(w);
        deliver(w, "R2", "N", {});
        return deliver(w, "R2", "N", {});
      },
    ],
    changed: [
      "A second delivery with other content",
      function (w) {
        next(w);
        deliver(w, "R2", "N", {});
        return deliver(w, "R2", "N", { content: "changed" });
      },
    ],
    late: [
      "A delivery signed five minutes ago or more",
      function (w) {
        next(w);
        return deliver(w, "R2", "N", { age: 300 });
      },
    ],
    version: [
      "Another version of the calculation",
      function (w) {
        next(w);
        return deliver(w, "R2", "N", { version: "v2" });
      },
    ],
    preparing: [
      "Withdrawn while the total is prepared",
      function (w) {
        next(w);
        all(w, "R2");
        return finish(w, "R2", { verify: "ok", withdrawAt: "prepare" });
      },
    ],
    publishing: [
      "Withdrawn while the total is released",
      function (w) {
        next(w);
        all(w, "R2");
        return finish(w, "R2", { verify: "ok", withdrawAt: "publish" });
      },
    ],
    after: [
      "Withdrawn after the release, then asked again",
      function (w) {
        next(w);
        all(w, "R2");
        finish(w, "R2", { verify: "ok", withdrawAt: "after" });
        return finish(w, "R2", { verify: "ok" });
      },
    ],
    budget: [
      "A third round when 0.2 is left",
      function (w) {
        next(w);
        all(w, "R2");
        finish(w, "R2", { verify: "ok" });
        return next(w, "R3", { month: "2026-12" });
      },
    ],
    waiting: [
      "A third round while the second is still open",
      function (w) {
        next(w);
        return next(w, "R3", { month: "2026-12" });
      },
    ],
    unchecked: [
      "No check of the calculation, as in GeFi today",
      function (w) {
        next(w);
        all(w, "R2");
        return finish(w, "R2", { verify: "none" });
      },
    ],
    simulated: [
      "A simulated check is offered as real",
      function (w) {
        next(w);
        all(w, "R2");
        return finish(w, "R2", { verify: "simulated" });
      },
    ],
  };
  function runCase(k) {
    var c = CASES[k];
    if (!c) return null;
    var w = world(),
      a = c[1](w),
      r2 = w.rounds.R2;
    return {
      key: k,
      label: c[0],
      answer: a,
      budget: budget(w),
      releases: w.releases.length,
      deliveries: r2 ? Object.keys(r2.deliveries).length : 0,
      round: r2 ? r2.status : "not opened",
      r1: w.releases[0],
    };
  }
  function sees(route, n) {
    if (route === "customer")
      return {
        coordinator: "Whatever an institution chooses to share",
        other: "Whatever an institution chooses to share",
        reveals: false,
        note: "One institution is enough. It decides each time.",
      };
    var reveals = n === 2;
    return {
      coordinator:
        route === "minimal"
          ? "The own figure of every institution"
          : "Who takes part and when. Hiding the deliveries themselves is not available",
      other:
        n < 2
          ? "Nothing: one figure is not a total"
          : reveals
            ? "The total, and by subtraction the other institution's own figure"
            : "The total, and the other " + (n - 1) + " figures only as one sum",
      reveals: reveals,
      note: n > 2 ? "If " + (n - 1) + " institutions compare notes, they can work out the last figure." : "",
    };
  }
  var othersTogether = function (total, own) {
    return total - own;
  };
  function choose(q) {
    if (!q.needTotal)
      return {
        route: "customer",
        now: false,
        why: "Each institution can calculate and share its own result. No combined figure is needed.",
      };
    if (q.n < MIN)
      return {
        route: null,
        now: false,
        why:
          "No total for " +
          q.n +
          (q.n === 1 ? " institution. " : " institutions. ") +
          (q.n === 2 ? "Each could subtract its own figure and learn the other's." : "One figure is not a total."),
      };
    if (!q.secret)
      return {
        route: "minimal",
        now: false,
        why: "One agreed figure from each institution answers the question. A federated round adds nothing that is needed.",
      };
    return {
      route: "federated",
      now: false,
      why: "Only a federated round could hide each figure from the coordinator, and GeFi cannot do that today.",
    };
  }
  var ONE_PER_MONTH = "one total per month-end, for one fixed group";
  function releaseCheck(q, releases) {
    if (q.group.length < MIN)
      return no("group_too_small", null, {
        why: q.group.length === 2 ? "A total of two shows each institution the other's figure." : "One figure is not a total.",
      });
    var old = releases.filter(function (r) {
      return r.month === q.month;
    })[0];
    if (old)
      return no("month_already_released", null, {
        why: "The total for this month-end was already released. A second one with another group would show the difference between the groups, so the first receipt is returned.",
        receipt: old.receipt,
      });
    return { ok: true };
  }
  function gate(route, t, x) {
    x = x || {};
    var p = permissions(t),
      cur = p.current + (x.third && p.current === 2 ? 1 : 0),
      fed = route === "federated",
      cust = route === "customer",
      rows = [];
    var add = function (id, label, ok, why, needed) {
      rows.push({ id: id, label: label, state: needed === false ? "not needed" : ok ? "met" : "missing", why: why });
    };
    add("case", "Use case approved", !!x.approved, "UC-03 is a proposal. Nobody has approved it.");
    add("hold", "Hold on sharing between institutions released", !!x.hold, "The hold in the research plan stands.");
    add("counsel", "Lawful and contractual basis confirmed", !!x.counsel, "Each institution's own counsel confirms it. None has.");
    add(
      "scope",
      "Signed scope current for the whole group",
      cur >= SCOPE.quorum,
      cur + " of " + SCOPE.quorum + " current." + (x.third ? " A new institution needs scope version 2, signed again by all." : ""),
      !cust,
    );
    add(
      "group",
      "Fixed group of at least three institutions",
      cur >= MIN,
      cust
        ? "One institution is enough."
        : "Three is the minimum for a combined result. The group is fixed at the start and never shrinks to fit.",
      !cust,
    );
    add(
      "enrolled",
      "Every sender enrolled with its own key",
      cur >= SCOPE.quorum,
      cur + " of " + SCOPE.quorum + " enrolled in the demo.",
      !cust,
    );
    add("version", "Same calculation version, month-end and currency", true, "All on version 1, month-end, US dollars.", !cust);
    add(
      "check",
      "Checked result, not a simulated one",
      false,
      fed ? "GeFi has no approved check for such a round." : "Not needed: each institution states its own figure.",
      fed,
    );
    add(
      "budget",
      "Reviewed privacy budget for the named method",
      false,
      fed
        ? "PB-03 was reviewed for added noise, but nothing adds that noise. It is a counter only."
        : "Not needed: no noise is added. The group size and the agreement limit what is learned.",
      fed,
    );
    add("costs", "Costs known", !!x.costs, "Nobody has measured or quoted them.");
    add(
      "flow",
      "Built in GeFi",
      false,
      fed ? "Only group, delivery and counting rules exist, with made-up tests." : "No screen or service exists.",
    );
    add("activation", "Separate decision to start", !!x.activation, "Not taken. The choice on this page does not replace it.");
    return {
      rows: rows,
      met: rows.filter(function (r) {
        return r.state === "met";
      }).length,
      missing: rows.filter(function (r) {
        return r.state === "missing";
      }).length,
      notNeeded: rows.filter(function (r) {
        return r.state === "not needed";
      }).length,
      open: false,
    };
  }
  var MAY_LEAVE = ["useCase", "scope", "round", "month", "total", "groupSize", "released", "receipt", "limits"];
  var LIMITS = [
    "Made-up figures. No institution sent anything.",
    "Each figure was stated by the institution and not checked.",
    "One stress and one month-end. It says nothing about other months.",
    "No privacy guarantee. Two institutions together can work out the third figure.",
    "A released total cannot be called back, also after a withdrawal.",
  ];
  function evidence(rel) {
    return {
      useCase: SCOPE.useCase,
      scope: SCOPE.id + " version " + SCOPE.version,
      round: rel.round,
      month: rel.month,
      total: rel.total,
      groupSize: rel.size,
      released: "2026-11-28",
      receipt: rel.receipt,
      limits: LIMITS,
    };
  }
  function mayLeave(e) {
    var extra = Object.keys(e).filter(function (k) {
        return MAY_LEAVE.indexOf(k) < 0;
      }),
      lost = MAY_LEAVE.filter(function (k) {
        return e[k] === undefined || e[k] === null || (k === "limits" && !e[k].length);
      }),
      bad = [];
    if (e.groupSize < MIN) bad.push("groupSize");
    if (typeof e.total === "number" && e.total % 100 !== 0) bad.push("total");
    return { ok: !extra.length && !lost.length && !bad.length, extra: extra, missing: lost, notAllowed: bad };
  }
  var keepUntil = function (released) {
    return released + SCOPE.keepDays * DAY;
  };
  var RIGHTS = {
    "R. Lindqvist": ["look", "prepare", "try"],
    "M. Haddad": ["look", "try", "decide:risk"],
    "A. Okafor": ["look", "try", "decide:owner"],
    "T. Weber": ["look", "try"],
    "J. Park": [],
  };
  var can = function (who, what) {
    return (RIGHTS[who] || []).indexOf(what) >= 0;
  };
  var norm = function (s) {
    return String(s === null || s === undefined ? "" : s)
      .trim()
      .replace(/\s+/g, " ");
  };
  function saveComparison(list, who, q, t) {
    if (!can(who, "prepare")) return no("not_allowed", null, { why: "R. Lindqvist prepares the comparison." });
    if (["minimal", "customer", "federated"].indexOf(q.route) < 0) return no("route", null, { why: "Choose a route." });
    var why = norm(q.why);
    if (why.length < 20 || why.length > 300)
      return no("why", null, {
        why:
          q.route === "minimal"
            ? "Say in 20 to 300 characters why this route is enough."
            : "Say in 20 to 300 characters why the simpler route is not enough.",
      });
    var mark = fp([q.route, why]),
      last = list[list.length - 1];
    if (last && last.mark === mark) return { ok: true, repeat: true, item: last };
    var item = { id: "RC-003", version: list.length + 1, route: q.route, why: why, by: who, at: t, mark: mark };
    list.push(item);
    return { ok: true, repeat: false, item: item };
  }
  var evidenceMark = function (list, t, w) {
    var c = list[list.length - 1];
    return fp([
      c ? [c.version, c.mark] : null,
      permissions(t).rows.map(function (r) {
        return r.id + r.state;
      }),
      budget(w),
    ]);
  };
  var CHOICES = { costs: "Collect costs and counsel's confirmation", wait: "Wait for a third permission", stop: "Stop this use case" },
    STRICT = ["costs", "wait", "stop"];
  var choices = function (route) {
    return STRICT.filter(function (c) {
      return c !== "wait" || route !== "customer";
    });
  };
  function decide(dec, who, q, mark, list, t) {
    var part = can(who, "decide:risk") ? "risk" : can(who, "decide:owner") ? "owner" : null;
    if (!part) return no("not_allowed", null, { why: "M. Haddad decides the risk part, A. Okafor the owner part." });
    if (!list.length) return no("no_comparison", null, { why: "R. Lindqvist saves the comparison first." });
    if (!fresh(q.checked, t))
      return no("old_reading", null, { why: "Permissions were read more than 24 hours ago. Read them again first." });
    var may = choices(list[list.length - 1].route);
    if (may.indexOf(q.choice) < 0) return no("choice", null, { why: "Choose one of the " + (may.length === 2 ? "two." : "three.") });
    var why = norm(q.why);
    if (why.length < 10 || why.length > 300) return no("why", null, { why: "Give a reason of 10 to 300 characters." });
    var cur = dec
      .filter(function (d) {
        return d.part === part && d.mark === mark;
      })
      .pop();
    if (cur && cur.choice === q.choice && cur.why === why) return { ok: true, repeat: true, item: cur };
    var item = { part: part, by: who, choice: q.choice, why: why, mark: mark, at: t };
    dec.push(item);
    return { ok: true, repeat: false, item: item };
  }
  function outcome(dec, mark) {
    var last = function (p) {
        return (
          dec
            .filter(function (d) {
              return d.part === p && d.mark === mark;
            })
            .pop() || null
        );
      },
      a = last("risk"),
      b = last("owner");
    return {
      risk: a,
      owner: b,
      result: a && b ? STRICT[Math.max(STRICT.indexOf(a.choice), STRICT.indexOf(b.choice))] : null,
      starts: false,
    };
  }
  var api = {
    at: at,
    NOW: NOW,
    HOUR: HOUR,
    DAY: DAY,
    MIN: MIN,
    EPS: EPS,
    M: M,
    FIGURES: FIGURES,
    SCOPE: SCOPE,
    PERMS: PERMS,
    BUDGET: BUDGET,
    HISTORY: HISTORY,
    LIMITS: LIMITS,
    MAY_LEAVE: MAY_LEAVE,
    CHOICES: CHOICES,
    choices: choices,
    CASES: CASES,
    ONE_PER_MONTH: ONE_PER_MONTH,
    fp: fp,
    usd: usd,
    whole: whole,
    clean: clean,
    permission: permission,
    permissions: permissions,
    fresh: fresh,
    world: world,
    open: open,
    deliver: deliver,
    withdraw: withdraw,
    finish: finish,
    budget: budget,
    runCase: runCase,
    sees: sees,
    othersTogether: othersTogether,
    choose: choose,
    releaseCheck: releaseCheck,
    gate: gate,
    evidence: evidence,
    mayLeave: mayLeave,
    keepUntil: keepUntil,
    can: can,
    saveComparison: saveComparison,
    evidenceMark: evidenceMark,
    decide: decide,
    outcome: outcome,
  };
  root.R1578 = api;
  return root.R1578;
})();
const PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  REDC = "var(--bad)",
  AMB = "var(--wa)",
  BLU = "var(--prit)",
  GRY = "var(--mu)";
const p2 = (n) => String(n).padStart(2, "0"),
  ONE = (n) => n.toFixed(1);
const dt = (i, day) => {
  const d = new Date(i);
  return (
    d.getUTCDate() +
    " " +
    MO[d.getUTCMonth()] +
    " " +
    d.getUTCFullYear() +
    (day === 0 ? "" : ", " + p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()))
  );
};
const dot = (t) => (/[.!?]$/.test(t) ? t : t + ".");
const W0 = R.world({ withdrawn: true }),
  B0 = R.budget(W0),
  REL = W0.releases[0],
  OLD = R.at("2026-12-13", "08:00:00"),
  READ0 = R.at("2026-12-15", "10:45:00"),
  RAT = R.at("2026-11-28", "12:00:00");
const MON = { "2026-10": "October 2026", "2026-11": "November 2026" },
  WDR = R.PERMS.T.withdrawn,
  LASTD = dt(R.at(R.SCOPE.lastDay), 0);
const PW = {
  current: ["Current until " + LASTD, BLU],
  withdrawn: ["Withdrawn " + dt(WDR) + " UTC", REDC],
  ended: ["Ended", REDC],
  "not signed": ["Not signed", AMB],
};
const WN = { minimal: "Minimal total", customer: "Calculated by the institution", federated: "Federated round" };
const SE = (q) => R.sees(q, R.MIN),
  low = (t) => t[0].toLowerCase() + t.slice(1);
const OTH = "The sum of the others, if three",
  STO = "Not decided (#1520). " + R.SCOPE.keepDays + " days agreed for deliveries, deletion not built. Total kept";
const WAYS = [
  [
    "What happens",
    "Each sends one agreed figure. GeFi adds them up",
    "Each runs the reviewed calculation itself and shares a result",
    "Each calculates locally. GeFi combines protected deliveries",
  ],
  ["Purpose", "Judge own loss against the group", "Share an own result, no total", "Judge own loss against the group"],
  [
    "What leaves, and to whom",
    "One stress loss, to the coordinator. The total, to the group",
    "What the institution chooses, to whom it chooses",
    "A signed delivery, to the coordinator. The total, to the group",
  ],
  ["Coordinator sees", SE("minimal").coordinator, "Only what is shared", "Who takes part and when. Hiding the deliveries is not available"],
  ["Others learn", OTH, "Only what is shared", OTH],
  ["Place, and how long", STO, "At the institution, as it decides. A shared copy: not decided", STO],
  [
    "Withdrawal",
    "Before sending: send nothing. A released total cannot be called back",
    "Before sharing: share nothing. A shared result cannot be called back",
    "The round cannot finish. A released total and its charge stay",
  ],
  ["Receipt", "One for each round", "Its own receipt (#1577)", "One for each round"],
  ["Available", "No. Nothing is built", "No. Outside the pilot", "No. Only rules and tests exist"],
];
const WAYM = [
  ["Taking part", "At least three", "One is enough", "At least three, all needed, fixed at the start"],
  ["Stays at the institution", "Positions and customer records", "Positions and customer records", "Positions and customer records"],
  [
    "Lawful and contractual basis",
    "Not confirmed. Each institution\u2019s own counsel decides",
    "Not confirmed. Each institution\u2019s own counsel decides",
    "Not confirmed. Each institution\u2019s own counsel decides",
  ],
  ["Costs", "Not known", "Not known", "Not known"],
  ["Privacy guarantee", "None beyond the agreement", "None beyond what is held back", "None can be claimed today"],
  [
    "Why a simpler way is not enough",
    "There is no simpler way to a total",
    "Fits only if no combined figure is needed",
    "Not shown for this use case",
  ],
];
const TR = (a) =>
  a.map(([x, b, c, d]) => ({ a: x, b, c, d, col: x === "Available" ? REDC : "var(--tx)", w: x === "Available" ? "600" : "400" }));
const FIT = (tot, sec, n) => {
  const c = R.choose({ needTotal: tot === "yes", secret: sec === "no", n: Number(n) });
  return {
    t: c.route ? WN[c.route] + ". Not available today." : "None of the three.",
    d: c.why.replace(/'/g, "\u2019"),
    c: c.route ? BLU : REDC,
  };
};
const CT = {
  before: [
    "Tidewater withdraws. Then the old group asks for a round.",
    "Tidewater withdrew, so this group cannot be used again.",
    "A new group needs a new scope, signed by all.",
  ],
  two: [
    "Only Northwind and Fjord ask for a round.",
    "A combined result needs at least three institutions.",
    "A total of two would show each the other\u2019s figure. A third institution has to give its permission.",
  ],
  lower: [
    "A group of three asks for a total as soon as two have delivered.",
    "Everyone in the group must deliver.",
    "The number cannot be lowered.",
  ],
  opened: [
    "The round is open and two have delivered. Then Tidewater withdraws.",
    "The group is no longer complete.",
    "The round cannot finish and does not go on with two.",
  ],
  dropout: [
    "Northwind and Tidewater deliver. Fjord never does.",
    "One delivery is missing.",
    "No total is made from two. The round stays open for Fjord.",
  ],
  repeat: [
    "Northwind\u2019s delivery arrives a second time, unchanged.",
    "The same receipt comes back.",
    "The delivery is stored once and counted once.",
  ],
  changed: ["Northwind sends a second delivery with other content.", "This institution already delivered.", "The first delivery stays."],
  late: [
    "A delivery arrives with a signature that is five minutes old or more.",
    "The signature is too old.",
    "The institution signs again.",
  ],
  version: [
    "A delivery comes from another version of the calculation.",
    "The delivery uses another version than the group agreed.",
    "The institution calculates again with the agreed version.",
  ],
  preparing: [
    "All three have delivered. Tidewater withdraws while the total is prepared.",
    "No total is released.",
    "The charge is made before anything leaves, and it stays.",
  ],
  publishing: [
    "All three have delivered. Tidewater withdraws while the total is released.",
    "The total may have been seen.",
    "It is not accepted, and the charge stays.",
  ],
  after: [
    "The total is released. Then Tidewater withdraws, and the total is asked for again.",
    "The same receipt comes back.",
    "The released total and its charge stay. Nothing is charged twice.",
  ],
  budget: ["A second round has ended. A third one is asked for.", "The budget is used up for a round of this size.", ""],
  waiting: ["A third round is asked for while the second is still open.", "The open round already holds " + ONE(R.EPS) + ".", ""],
  unchecked: [
    "All three have delivered, but nothing checks the calculation.",
    "GeFi has no approved check for this calculation, so the round is refused.",
    "In GeFi today every such round ends here. Nothing is charged.",
  ],
  simulated: [
    "A simulated check is offered as if it were real.",
    "A simulated check does not count.",
    "The charge was made before the check, and it stays.",
  ],
};
const CNAME = Object.fromEntries(Object.keys(R.CASES).map((k) => [k, R.CASES[k][0]]));
const CASE = (k) => {
  const c = R.runCase(k),
    b = c.budget,
    x = CT[k],
    good = c.answer.ok,
    stop = k === "preparing" || k === "publishing";
  let n = x[2];
  if (!n) n = "A round needs " + ONE(R.EPS) + ". Only " + ONE(b.free) + " is free.";
  else if (k !== "budget" && k !== "waiting" && b.held > 0 && !["repeat", "changed", "late", "version", "dropout"].includes(k))
    n += " " + ONE(b.held) + " stays held. Freeing it needs a review that is not built.";
  return {
    n: CNAME[k],
    s: x[0],
    h: (good ? "Accepted. " : stop ? "Stopped. " : "Refused. ") + x[1],
    c: good ? BLU : REDC,
    d: n,
    b,
    rel: c.releases,
    del: c.deliveries,
    keep: "The October total stays " + R.usd(c.r1.total, 0) + " and is counted once.",
  };
};
const BAR = (b) =>
  [
    ["Used", b.spent, "var(--prit)", "var(--bg)"],
    ["Held", b.held, "var(--wa)", "var(--bg)"],
    ["Free", b.free, "transparent", "var(--tx)"],
  ]
    .filter((x) => x[1] > 0)
    .map(([t, v, f, c]) => ({ t: v / b.total < 0.3 ? ONE(v) : t + " " + ONE(v), w: ((v / b.total) * 100).toFixed(1) + "%", f, c }));
const BART = (b) =>
  "Budget counter of " + ONE(b.total) + ": " + ONE(b.spent) + " used, " + ONE(b.held) + " held, " + ONE(b.free) + " free for a new round.";
const MX = {
  again: ["October 2026 again, same group", { month: "2026-10", group: ["N", "F", "T"] }],
  other: ["October 2026 again, other group", { month: "2026-10", group: ["N", "F", "X"] }],
  pair: ["November 2026, Northwind and Fjord", { month: "2026-11", group: ["N", "F"] }],
  next: ["November 2026, new third institution", { month: "2026-11", group: ["N", "F", "X"] }],
};
const MRUN = (k) => {
  const r = R.releaseCheck(MX[k][1], W0.releases);
  return r.ok
    ? {
        t: "This rule would be met.",
        d: "It is the first total for this month-end, from three institutions. A round is still unavailable.",
        c: BLU,
      }
    : k === "again"
      ? { t: "No second total. The first receipt comes back.", d: "This total was already released. Nothing is counted twice.", c: AMB }
      : { t: r.receipt ? "Refused. The first receipt comes back." : "Refused.", d: r.why.replace(/'/g, "\u2019"), c: REDC };
};
const EV = R.evidence(REL),
  EX = {
    none: ["Nothing added, as shown", {}],
    own: ["Northwind\u2019s own figure", { ownFigure: R.FIGURES.N }],
    pos: ["Positions behind a figure", { positions: 1 }],
    time: ["Delivery times", { deliveredAt: 1 }],
    cents: ["The total with cents", { total: EV.total - 25 }],
    small: ["A total of two", { groupSize: 2 }],
    nolim: ["Without the limits", { limits: [] }],
  };
const EXW = {
  own: "An institution\u2019s own figure may not leave with the evidence.",
  pos: "Positions stay at the institution.",
  time: "Delivery times are not on the list of what may leave.",
  cents: "Only whole US dollars may leave.",
  small: "Evidence needs a group of at least three.",
  nolim: "The limits must travel with the total.",
};
const ERUN = (k) => {
  const r = R.mayLeave(Object.assign({}, EV, EX[k][1]));
  return r.ok ? { t: "These fields may leave. Sharing them is still unavailable.", c: BLU } : { t: "Refused. " + EXW[k], c: REDC };
};
const WHO = {
  case: "A. Okafor and each institution",
  hold: "The owner of GeFi (role)",
  counsel: "Each institution\u2019s own counsel",
  scope: "A third institution, then all three",
  group: "A third institution",
  enrolled: "A third institution. Enrolment is not built",
  version: "Agreed in the scope",
  check: "Nobody yet. Not built",
  budget: "Nobody yet. No noise is added",
  costs: "Whoever proposes the way",
  flow: "GeFi. Not built",
  activation: "M. Haddad and A. Okafor, separately",
};
const LBL = { hold: "Hold on sharing released" };
const GSW = { met: ["Met", BLU], missing: ["Missing", REDC], "not needed": ["Not needed", GRY] };
const PN = { L: "R. Lindqvist", H: "M. Haddad", O: "A. Okafor", W: "T. Weber", P: "J. Park" },
  PART = { risk: "H", owner: "O" },
  PTT = { risk: "Risk part: M. Haddad", owner: "Owner part: A. Okafor" };
const CHW = { costs: "Collect costs and confirmation", wait: "Wait for a third permission", stop: "Stop this use case" },
  CHD = {
    costs: "Costs come from whoever proposes the way. Each institution\u2019s own counsel confirms the lawful basis.",
    wait: "Only an institution can give it. GeFi cannot give it for them.",
    stop: "No more work on UC-03. The October total stays.",
  };
const Z0 = () => ({ list: [], dec: [], hist: [], reads: [OLD, READ0], n: 0 }),
  CHK = (Z) => Z.reads[Z.reads.length - 1],
  NOWZ = (Z) => R.NOW + Z.n * 6e4;
const MARK = (Z) => R.evidenceMark(Z.list, NOWZ(Z), W0),
  PERM = (Z) => R.permissions(CHK(Z)),
  FRESH = (Z) => R.fresh(CHK(Z), NOWZ(Z)),
  AGE = (Z) => Math.floor((NOWZ(Z) - CHK(Z)) / R.HOUR);
const STAT = (Z) => {
  const o = R.outcome(Z.dec, MARK(Z)),
    wait = ["risk", "owner"].filter((p) => !o[p]),
    ended = ["risk", "owner"].filter((p) => !o[p] && Z.dec.some((d) => d.part === p)),
    NM = (a) => a.map((p) => PN[PART[p]]).join(" and "),
    nm = NM(wait),
    cur = Z.list[Z.list.length - 1] || null;
  const first = wait.filter((p) => !ended.includes(p)),
    stop = ["risk", "owner"].filter((p) => o[p] && o[p].choice === "stop"),
    DN = (a) => NM(a) + (a.length > 1 ? " each decide" : " decides");
  const again = !ended.length
    ? ""
    : DN(ended) + " again, because the comparison changed." + (first.length ? " " + DN(first) + " for the first time." : "");
  const lift =
    stop.length === 2
      ? "M. Haddad and A. Okafor both chose to stop, so both have to change their part first."
      : NM(stop) + " chose to stop and can change their part first.";
  const r = { res: o.result, o, wait, ended, cur, fresh: FRESH(Z), nm, again, lift, may: cur ? R.choices(cur.route) : [] };
  if (o.result) return Object.assign(r, { k: "done", t: "Decided: " + low(CHW[o.result]) + ". " + CHD[o.result] + " No round starts." });
  if (!r.fresh)
    return Object.assign(r, {
      k: "read",
      t:
        "Next: read the permissions again. The last reading is " + AGE(Z) + " hours old, and another institution may have withdrawn since.",
    });
  if (!cur)
    return Object.assign(r, { k: "cmp", t: "Next: R. Lindqvist saves the comparison RC-003. Then M. Haddad and A. Okafor decide." });
  return Object.assign(r, {
    k: "dec",
    t: "Next: " + (again || DN(wait) + ": collect costs and confirmation, " + (r.may.includes("wait") ? "wait, " : "") + "or stop."),
  });
};
const ADD = (Z, at, t, x) => Object.assign({}, Z, x, { hist: [...Z.hist, { at, t }] });
const SAVE = (Z, who, route, why) => {
  const st = STAT(Z);
  if (R.can(PN[who], "prepare") && st.res === "stop") return { no: "Not saved. The decision is to stop. " + st.lift };
  const list = Z.list.slice(),
    n = Math.min(Z.n + 1, 700),
    at = R.NOW + n * 6e4,
    r = R.saveComparison(list, PN[who], { route, why }, at);
  if (!r.ok) return r.code === "why" ? { err: { why: r.why.replace("route", "way") } } : { no: r.why };
  if (r.repeat) return { no: "Version " + r.item.version + " already says this. Nothing changed." };
  const live = ["risk", "owner"]
    .filter((p) => st.o[p])
    .map((p) => PN[PART[p]])
    .join(" and ");
  return {
    Z: ADD(
      Z,
      at,
      "R. Lindqvist saved RC-003 version " +
        r.item.version +
        ": " +
        WN[route] +
        ". Reason: " +
        dot(r.item.why) +
        (live ? " This ended the decision of " + live + "." : ""),
      { list, n },
    ),
    t:
      "RC-003 version " +
      r.item.version +
      " is saved." +
      (live ? " The decision of " + live + " ended, because it was about the earlier version." : ""),
  };
};
const DEC = (Z, who, choice, why) => {
  const dec = Z.dec.slice(),
    n = Math.min(Z.n + 1, 700),
    at = R.NOW + n * 6e4,
    part = Object.keys(PART).find((p) => PART[p] === who),
    old = part && STAT(Z).o[part],
    r = R.decide(dec, PN[who], { choice, why, checked: CHK(Z) }, MARK(Z), Z.list, at);
  if (!r.ok) {
    if (r.code === "choice" || r.code === "why") {
      const err = {};
      if (!STAT(Z).may.includes(choice)) err.ch = "Choose one of the " + (STAT(Z).may.length === 2 ? "two" : "three") + ".";
      const l = why.trim().replace(/\s+/g, " ").length;
      if (l < 10 || l > 300) err.rs = "Give a reason of 10 to 300 characters.";
      return { err };
    }
    return { no: r.why };
  }
  if (r.repeat) return { no: "This is already recorded. Nothing changed." };
  return {
    Z: ADD(
      Z,
      at,
      PN[who] +
        " decided on RC-003 version " +
        Z.list.length +
        ": " +
        low(CHW[choice]) +
        ". Reason: " +
        dot(r.item.why) +
        (old ? " This replaces “" + low(CHW[old.choice]) + "”." : ""),
      { dec, n },
    ),
    t: "Your part is recorded.",
  };
};
const READ = (Z, who) => {
  if (CHK(Z) === NOWZ(Z)) return { no: "The permissions were already read at " + dt(CHK(Z)) + " UTC. Nothing changed." };
  const n = Math.min(Z.n + 1, 700),
    at = R.NOW + n * 6e4,
    p = R.permissions(at);
  return {
    Z: ADD(Z, at, PN[who] + " read the permissions again: " + p.current + " of " + p.of + " current.", { reads: [...Z.reads, at], n }),
    t: "Read again on " + dt(at) + " UTC. Still " + p.current + " of " + p.of + " current. Nothing changed.",
  };
};
const WHY0 = "One agreed figure from each answers the question. The scope lets the coordinator see each figure.";
const WHYF = (Z, v) => {
  const c = Z.list[Z.list.length - 1];
  return c ? (c.route === v ? c.why : "") : v === "minimal" ? WHY0 : "";
};
const F0 = (Z) => {
  const c = Z && Z.list[Z.list.length - 1];
  return { err: {}, mg: {}, ch: "", rs: "", dr: {}, rt: c ? c.route : "minimal", wy: c ? c.why : WHY0 };
};
const ZN = SAVE(Z0(), "L", "minimal", WHY0).Z,
  ZS = Object.assign(Z0(), { reads: [OLD] });
const START = () =>
  Object.assign(
    {
      who: "L",
      Z: Z0(),
      q1: "yes",
      q2: "yes",
      q3: "2",
      cs: "before",
      ev: "none",
      mo: "other",
      gr: "minimal",
      th: false,
      hi: false,
      wm: false,
      lm: false,
      qs: false,
      gm: false,
      nb: false,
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

    const Z = s.Z,
      jp = !R.can(PN[s.who], "look"),
      neu = jp || s.tab === "denied",
      ok = !jp,
      err = s.err || {},
      mg = s.mg || {};
    const st = STAT(Z),
      pm = PERM(Z),
      say_ = (at) => (mg.at === at ? mg.t : ""),
      may = (q) => R.can(PN[s.who], q);
    const tell = (at, id, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc(id + "1578");
    };
    const once = (f) => (x) => {
      if (!x || !(x.detail > 1)) f(x);
    };
    const flip = (q, on, off) => ({
      [q + "O"]: s[q],
      [q + "P"]: s[q] ? "true" : "false",
      [q + "T"]: s[q] ? off : on,
      [q + "F"]: () => set({ [q]: !s[q] }),
    });
    const ed = (q, k) => (x) => {
      const o = Object.assign({}, err);
      delete o[k];
      set({ [q]: x.target.value, mg: {}, err: o });
    };
    const to = (w, id) =>
      once(() => {
        set(Object.assign(F0(Z), { who: w }));
        foc(id + "1578");
      });
    const rec = (r, at, id, o) => {
      if (r.no) return tell(at, id, r.no);
      act(
        dt(r.Z.hist[r.Z.hist.length - 1].at) + " UTC (simulated). " + r.Z.hist[r.Z.hist.length - 1].t,
        Object.assign({ Z: r.Z, err: {} }, o || {}, { mg: { at, t: r.t } }),
      );
      foc(id + "1578");
    };
    const rdGo = () => rec(READ(Z, s.who), "A", "ma");
    const setRt = (x) => {
      const v = x.target.value;
      if (v === s.rt) return;
      const dr = Object.assign({}, s.dr, { [s.rt]: s.wy }),
        e = Object.assign({}, err);
      delete e.why;
      set({ rt: v, dr, wy: v in dr ? dr[v] : WHYF(Z, v), mg: {}, err: e });
    };
    const svGo = () => {
      const r = SAVE(Z, s.who, s.rt, s.wy);
      if (r.err) {
        set({ err: r.err, mg: {} });
        foc("wy1578");
        return;
      }
      if (r.Z) r.t += " " + STAT(r.Z).t;
      rec(r, "D", "md");
    };
    const dcGo = () => {
      const r = DEC(Z, s.who, s.ch, s.rs);
      if (r.err) {
        set({ err: r.err, mg: {} });
        foc(r.err.ch ? "gch1578" : "rs1578");
        return;
      }
      if (r.Z) r.t += " " + STAT(r.Z).t;
      rec(r, "D", "md", r.no ? {} : { ch: "", rs: "" });
    };
    const mine = Object.keys(PART).find((p) => PART[p] === s.who),
      can_ = !!mine && !!st.cur && st.fresh;
    const parts = ["risk", "owner"].map((p) => {
      const v = st.o[p],
        l = v || Z.dec.filter((d) => d.part === p).pop();
      return {
        t: PTT[p],
        s: v ? CHW[v.choice] : l ? "Ended" : "No decision yet",
        c: v ? BLU : l ? REDC : AMB,
        d: !l
          ? "Waiting."
          : (v ? "" : "Was “" + low(CHW[l.choice]) + "”. The comparison changed afterwards, so it no longer counts. ") +
            dt(l.at) +
            " UTC. Reason: " +
            dot(l.why),
      };
    });
    const hist = [
      ...R.HISTORY.map((x) => ({ at: x.at, t: x.text })),
      ...Z.reads
        .filter((a) => a <= R.NOW)
        .map((a) => ({ at: a, t: "Permissions read: " + R.permissions(a).current + " of " + R.SCOPE.quorum + " current." })),
      ...Z.hist.map((x) => ({ at: x.at, t: x.t + " (simulated)" })),
    ]
      .sort((a, b) => a.at - b.at)
      .map((x) => ({ at: dt(x.at), t: x.t }));
    const c = CASE(s.cs),
      fit = FIT(s.q1, s.q2, s.q3),
      mr = MRUN(s.mo),
      er_ = ERUN(s.ev);
    const g = R.gate(s.gr, CHK(Z), { third: s.th }),
      cust = s.gr === "customer",
      G = (q) => g.rows.filter((r) => r.state === q);
    const sg = (q) => (s.th ? ["Would have signed version 2", BLU] : ["Signed version 1 on " + dt(R.PERMS[q].signed, 0), BLU]);
    const formDiff = st.cur && (st.cur.route !== s.rt || st.cur.why !== s.wy.trim().replace(/\s+/g, " "));
    const q0 = [
      { k: "Use case", v: EV.useCase },
      { k: "Scope", v: EV.scope },
      { k: "Round", v: EV.round + ", rehearsal" },
      { k: "Month-end", v: MON[EV.month] },
      { k: "Total", v: R.usd(EV.total, 0) },
      { k: "Group size", v: String(EV.groupSize) },
      { k: "Released", v: dt(RAT, 0) },
      { k: "Receipt", v: EV.receipt },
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
      Object.assign(
        flip("hi", "Show the history", "Hide the history"),
        flip("wm", "Show basis, costs and guarantees", "Hide basis, costs and guarantees"),
        flip("gm", "Show the reason for each of the 12", "Hide the reasons"),
        flip("nb", "Show what GeFi cannot do yet", "Hide what GeFi cannot do yet"),
        flip("lm", "Show the limits and try a change", "Hide the limits"),
        flip("qs", "Try other answers", "Hide the questions"),
        {
          is: jp ? m((q) => q === "primary") : base.is,
          ok,
          shut: jp,
          hdP: false,
          crumb: neu ? "/evidence" : "/evidence (sharing decision proposed)",
          h1T: neu ? "Evidence" : "May three institutions share one figure?",
          h1P:
            (neu
              ? ""
              : "Proposal UC-03 asks: “How large is the combined loss of the three portfolios in one agreed stress at a month-end?” That one total is the figure to share. Outside the pilot. ") +
            "Fictional data. Demo clock 15 Dec 2026, 11:00 UTC.",
          k1: pm.current + " of " + pm.of,
          k1s: "Read " + dt(CHK(Z)) + " UTC" + (st.fresh ? "" : ". " + AGE(Z) + " hours old, too old to decide"),
          k2: String(W0.releases.length),
          k2s: R.usd(REL.total, 0) + " in a rehearsal",
          k3: ONE(B0.left) + " of " + ONE(B0.total),
          k3s: "Each round uses " + ONE(R.EPS) + ". A count, not a measure of privacy",
          k4: String(R.SCOPE.quorum),
          k4s: "Fixed at the start. Never lowered",
          hdS:
            !st.cur || st.cur.route === "minimal"
              ? "If a third institution joins, one agreed figure from each is enough. A more complex method is not needed."
              : "RC-003 version " +
                st.cur.version +
                (st.cur.route === "federated"
                  ? " proposes a federated round instead. Under the signed scope"
                  : " proposes that each institution calculates for itself, which gives no total. For a total") +
                ", one agreed figure from each would be enough if a third institution joins.",
          nxT: st.t,
          old: !st.fresh,
          oldT:
            "The permissions were last read on " +
            dt(CHK(Z)) +
            " UTC, " +
            AGE(Z) +
            " hours ago. Read them again before anyone decides. A reading counts for 24 hours.",
          inst: pm.rows
            .map((r) => ({
              a: r.name,
              b: r.id === "N" ? "Positions (DS-086)" : "Its own records",
              c: r.state === "current" ? "One stress loss" : "Nothing",
              d: r.id === "N" ? "Fjord\u2019s own figure" : r.id === "F" ? "Northwind\u2019s own figure" : "Nothing",
              e: PW[r.state][0].replace(/^Current until /, "To ").replace(/,.*/, ""),
              col: PW[r.state][1],
            }))
            .concat([
              {
                a: "Coordinator at GeFi",
                b: "Both own figures, " + R.SCOPE.keepDays + " days agreed. Deletion not built",
                c: "The total",
                d: "Both own figures",
                e: "Not a member",
                col: GRY,
              },
            ]),
          rdM: st.k === "read",
          rdL: st.k !== "read",
          rdGo: once(rdGo),
          mA: say_("A"),
          hist,
          q1: s.q1,
          q2: s.q2,
          q3: s.q3,
          setQ1: (x) => set({ q1: x.target.value }),
          setQ2: (x) => set({ q2: x.target.value }),
          setQ3: (x) => set({ q3: x.target.value }),
          fT: fit.t,
          fD: fit.d,
          fC: fit.c,
          ways: TR(WAYS),
          wayM: TR(WAYM),
          ow: R.usd(R.FIGURES.N, 0),
          ot: R.usd(R.othersTogether(REL.total, R.FIGURES.N), 0),
          to_: R.usd(REL.total, 0),
          oW: ((R.FIGURES.N / REL.total) * 100).toFixed(1) + "%",
          css: ["before", "opened", "dropout", "repeat", "budget"].map((q) =>
            ch(
              s.cs === q,
              {
                before: "Withdrawn before",
                opened: "Withdrawn during",
                dropout: "No delivery",
                repeat: "Delivered twice",
                budget: "Budget used up",
              }[q],
              () => set({ cs: q }),
            ),
          ),
          cs: s.cs,
          setCs: (x) => set({ cs: x.target.value }),
          cS: c.s,
          cH: c.h,
          cC: c.c,
          cD: c.d,
          cK: c.keep,
          bar: BAR(c.b),
          barT: BART(c.b),
          cL:
            PL(c.rel, "total") +
            " released. " +
            (c.del ? PL(c.del, "delivery", "deliveries") : "No delivery") +
            " of the test round kept. ",
          wdT: "Tidewater withdrew on " + dt(WDR) + " UTC.",
          keepT:
            "A delivery would be kept for " +
            R.SCOPE.keepDays +
            " days, for the rehearsal until " +
            dt(R.keepUntil(RAT), 0) +
            ". Nothing in GeFi deletes it yet.",
          lim: R.LIMITS.map((t) => ({ t })),
          ev: s.ev,
          setEv: (x) => set({ ev: x.target.value }),
          eT: er_.t,
          eC: er_.c,
          evA: [q0[0], q0[2], q0[3]],
          evB: q0.slice(4, 7),
          evC: [q0[1], q0[7], { k: "Limits", v: "Always attached, " + R.LIMITS.length + " of them" }],
          mo: s.mo,
          setMo: (x) => set({ mo: x.target.value }),
          mT: mr.t,
          mD_: mr.d,
          mC: mr.c,
          gr: s.gr,
          setGr: (x) => set({ gr: x.target.value }),
          th: !!s.th,
          setTh: () => set({ th: !s.th }),
          thY: !cust,
          gT: g.missing + " of 12 conditions are missing. Nothing can start.",
          gS:
            (s.th && !cust ? "What if: " : "") +
            WN[s.gr] +
            ": " +
            g.met +
            " met, " +
            g.missing +
            " missing, " +
            g.notNeeded +
            " not needed.",
          sgn: cust
            ? []
            : [
                { t: "Northwind", s: sg("N")[0], c: sg("N")[1] },
                { t: "Fjord", s: sg("F")[0], c: sg("F")[1] },
                s.th
                  ? { t: "New third institution", s: "Would have signed version 2", c: BLU }
                  : { t: "Third institution", s: "Missing. Tidewater withdrew", c: REDC },
              ],
          sgT: cust
            ? "No joint scope is needed. One institution decides for itself."
            : s.th
              ? "This is only a what-if. Nobody has been asked."
              : "With a new third institution, all three sign a new version 2 of the scope.",
          miss: G("missing").map((r) => ({ t: LBL[r.id] || r.label, d: WHO[r.id] })),
          all: g.rows.map((r) => ({ a: r.label, b: GSW[r.state][0], c: r.why, col: GSW[r.state][1] })),
          dqT: st.res
            ? "Decided: " + low(CHW[st.res]) + "."
            : !st.cur
              ? "No comparison is saved yet, so nobody can decide."
              : st.ended.length
                ? st.again
                : st.wait.length === 2
                  ? "No decision yet. Both parts are needed."
                  : "One part is recorded. " + st.nm + " still has to decide.",
          rcY: !!st.cur,
          rcT: st.cur ? "RC-003 version " + st.cur.version + ": " + WN[st.cur.route] : "",
          rcD: st.cur
            ? (st.cur.route === "minimal"
                ? "Enough once three institutions have a current permission. "
                : st.cur.route === "federated"
                  ? "GeFi cannot run it today. "
                  : "It gives no group total. ") +
              "Reason: " +
              dot(st.cur.why) +
              " Saved by R. Lindqvist, " +
              dt(st.cur.at) +
              " UTC (simulated)."
            : "",
          parts,
          isL: may("prepare") && st.res !== "stop",
          stL: may("prepare") && st.res === "stop",
          rt: s.rt,
          setRt,
          wyN: !s.wy.trim() && !err.why,
          stT: "The decision is to stop, so no new version can be saved. " + st.lift,
          pdT: st.may.length === 2 ? "stop, then collect" : "stop, then wait, then collect",
          wy: s.wy,
          setWy: ed("wy", "why"),
          wyT: s.rt === "minimal" ? "Why is this way enough?" : "Why is the minimal total not enough?",
          svT: st.cur ? "Save a new version (simulated)" : "Save the comparison (simulated)",
          svM: st.k === "cmp",
          svL: st.k !== "cmp",
          svGo: once(svGo),
          svW: !!formDiff && (!!st.o.risk || !!st.o.owner),
          noC: !may("prepare") && !st.cur && !st.o.result,
          goL: to("L", "dq"),
          mine: can_,
          mOld: !!mine && !!st.cur && !st.fresh,
          dMe: mine ? PN[s.who] + ", " + (mine === "risk" ? "risk part" : "owner part") : "",
          cho: st.may.map((q) => ch(s.ch === q, CHW[q], () => set({ ch: q, mg: {}, err: Object.assign({}, err, { ch: "" }) }))),
          choT: s.ch ? CHD[s.ch] : "",
          rs: s.rs,
          setRs: ed("rs", "rs"),
          dcGo: once(dcGo),
          dM: st.k === "dec" && st.wait.includes(mine),
          dL: !(st.k === "dec" && st.wait.includes(mine)),
          notM: !mine && !!st.cur,
          goH: to("H", "dq"),
          goO: to("O", "dq"),
          mD: say_("D"),
          err,
          who: s.who,
          setWho: (x) => {
            if (x.target.value === s.who) return;
            const d = x.target.getRootNode();
            set(Object.assign(F0(Z), { who: x.target.value }));
            if (s.tab !== "primary")
              setTimeout(() => {
                const q = d.querySelector("[data-state-button][aria-pressed=true]");
                if (q) q.focus();
              }, 80);
          },
          back: {
            next: this.back({ who: "H", Z: ZN }, "dq1578"),
            empty: this.back({}, "gt1578"),
            denied: this.back({ who: "P" }, "dn1578"),
            stale: this.back({ who: "H", Z: ZS }, "st1578"),
            rec: this.back({ cs: "opened" }, "ch1578"),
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
