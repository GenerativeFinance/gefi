// #1552 Versioned board and committee report builder: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const kv = (a) => a.map(([k, v]) => ({ k, v }));

const R52 = (() => {
  const NOW = "2026-12-15T11:00:00Z",
    CUR = "USD",
    MIN = 100000000;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = (i) => MON[i % 12] + " " + (2027 + Math.floor(i / 12));
  const monthEnd = (i) => new Date(Date.UTC(2027, i + 1, 0)).toISOString().slice(0, 10);
  const day = (iso) => {
    const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
    return d + " " + MON[m - 1] + " " + y;
  };
  const D1 = "6e2d41c89a07f3b5d2e8106c7f94ab3358d1e6720c9bf45a1d83e07b26c5b07c",
    D2 = "7a20c3f1865e9db0427a1fc8e35b690d4ce27815fa03b69d10e74c2f8b96d5c1";
  const short = (d) => (d.length > 12 ? d.slice(0, 4) + "\u2026" + d.slice(-4) : d);
  const fp = (t) => {
    let a = 0x811c9dc5,
      b = 0x9e3779b9;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ (c + i), 0x85ebca6b) >>> 0;
      b = (b ^ (b >>> 13)) >>> 0;
    }
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  };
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
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const dec = (c) => {
    const a = String(Math.abs(c)).padStart(3, "0");
    return (c < 0 ? "-" : "") + a.slice(0, -2) + "." + a.slice(-2);
  };
  const amt = (c) => {
    const a = dec(Math.abs(c)).split(".");
    return (c < 0 ? "\u2212" : "") + group(a[0]) + "." + a[1];
  };
  const usd = (c) => (c === null ? "Not available" : "USD " + amt(c));
  const readAmt = (t) => {
    const s = t.replace(/\u2212/g, "-").replace(/,/g, "");
    if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
    const n = s[0] === "-",
      p = s.replace("-", "").split(".");
    return (n ? -1 : 1) * (Number(p[0]) * 100 + Number(((p[1] || "") + "00").slice(0, 2)));
  };
  const IN = [
    0, 0, 50500000, 26010000, 26530200, 27060804, 27602020, 28154060, 28717141, 29291484, 29877314, 30474860, 31084357, 0, 64046209,
    32986968, 33646707, 34319641, 35006034, 35706155, 36420278, 37148684, 37891658, 38649491,
  ];
  const OUT = [52000000, 52000000, 53500000, 53500000, 53500000, 54300000].concat(Array(18).fill(55000000));
  const OPEN = 650000000;
  const runway = (() => {
    let c = OPEN;
    return IN.map((x, i) => {
      c += x - OUT[i];
      return { i, label: month(i), end: monthEnd(i), net: x - OUT[i], cash: c };
    });
  })();
  const crossing = runway.find((r) => r.cash < MIN);
  const downside = (() => {
    let c = 5400000;
    return Array.from({ length: 24 }, (_, i) => {
      c += 180000 * 1.02 ** i * 0.72 - 400000 * 1.01 ** i;
      return { i, label: month(i), end: monthEnd(i), cash: Math.round(c * 100) };
    });
  })();
  const below0 = downside.find((r) => r.cash < 0);
  const DDIG = "9f3c\u2026e41a";
  const REV118 = {
    id: "REV-0118",
    runs: ["RUN-2301", "RUN-2302"],
    digest: D1,
    need: 1,
    scope: "Numerical validation. It does not approve investment or live use.",
    decisions: [{ who: "M. Haddad", d: "approve", conds: [] }],
    waiting: [],
    excluded: [],
  };
  const REV131 = {
    id: "REV-0131",
    runs: ["RUN-2292"],
    digest: DDIG,
    need: 2,
    scope: "Board cash section",
    decisions: [
      {
        who: "A. Okafor",
        d: "approve_with_conditions",
        conds: [{ id: "CND-01", text: "A bridge of USD 750,000 closes by 31 Jan 2027", amount: 75000000, due: "2027-01-31T23:59:59Z" }],
      },
      { who: "T. Weber", d: "request_changes", text: "The 2% growth has no documented basis", conds: [] },
    ],
    waiting: ["K. Osei"],
    excluded: [{ who: "M. Haddad", why: "prepared the ASM-0007 v4 inputs" }],
  };
  const usage = (rev, now, evidence) => {
    const ok = rev.decisions
      .filter((x) => x.d === "approve" || x.d === "approve_with_conditions")
      .map((x) => x.who)
      .sort();
    const dissent = rev.decisions
      .filter((x) => x.d === "request_changes" || x.d === "reject")
      .map((x) => ({ who: x.who, d: x.d, text: x.text }));
    const conds = rev.decisions.flatMap((x) =>
      x.conds.map((c) => {
        const e = evidence || null,
          exact = e && e.amount === c.amount && Date.parse(e.on) <= Date.parse(c.due);
        return {
          id: c.id,
          text: c.text,
          setBy: x.who,
          state: e ? (exact ? "met" : "reassess") : Date.parse(now) > Date.parse(c.due) ? "expired" : "open",
        };
      }),
    );
    const status =
      ok.length < rev.need
        ? "pending"
        : conds.some((c) => c.state === "reassess" || c.state === "expired")
          ? "reassessment_required"
          : conds.some((c) => c.state === "open")
            ? "conditions_open"
            : "approved";
    return { allowed: status === "approved", status, approvals: ok, need: rev.need, dissent, conds, waiting: rev.waiting };
  };
  const OSEI = Object.assign({}, REV131, { decisions: REV131.decisions.concat({ who: "K. Osei", d: "approve", conds: [] }), waiting: [] });
  const WHATIF = {
    now: { t: "As recorded on 15 Dec 2026", rev: REV131, at: NOW, ev: null },
    osei: { t: "If K. Osei also approves", rev: OSEI, at: NOW, ev: null },
    met: {
      t: "And USD 750,000 closes on 20 Jan 2027",
      rev: OSEI,
      at: "2027-01-21T09:00:00Z",
      ev: { amount: 75000000, on: "2027-01-20T12:00:00Z" },
    },
    short: {
      t: "But only USD 700,000 closes on 20 Jan 2027",
      rev: OSEI,
      at: "2027-01-21T09:00:00Z",
      ev: { amount: 70000000, on: "2027-01-20T12:00:00Z" },
    },
    late: {
      t: "But USD 750,000 closes late, on 5 Feb 2027",
      rev: OSEI,
      at: "2027-02-06T09:00:00Z",
      ev: { amount: 75000000, on: "2027-02-05T12:00:00Z" },
    },
    none: { t: "But nothing has closed by 1 Feb 2027", rev: OSEI, at: "2027-02-01T09:00:00Z", ev: null },
  };
  const whatIf = (k) => {
    const w = WHATIF[k];
    return Object.assign({ t: w.t, hypothetical: k !== "now" }, usage(w.rev, w.at, w.ev));
  };
  const AUD = { investment_committee: "Investment committee", board: "Board", risk: "Risk review" };
  const TPL = {
    "IC-r1": { audience: "investment_committee", sections: ["val", "run", "down"], bound: false },
    "IC-r2": { audience: "investment_committee", sections: ["val", "run", "down"], bound: true },
    "BC-r1": { audience: "board", sections: ["run", "down"], bound: true },
    "RR-r1": { audience: "risk", sections: ["down", "run", "val"], bound: true },
  };
  const TITLE = { val: "Valuation", run: "Cash runway", down: "Downside" };
  const TFOR = { investment_committee: "IC-r2", board: "BC-r1", risk: "RR-r1" };
  const SRC = {
    val: { run: "RUN-2301", rev: "REV-0118" },
    run: { run: "RUN-2302", rev: "REV-0118" },
    down: { run: "RUN-2292", rev: "REV-0131" },
  };
  // each use needs its own review: REV-0131 covers the board cash section, so a report for another audience is not covered by it
  const COVERED = { down: ["board"] },
    USE = { investment_committee: "committee memo", board: "board report", risk: "risk report" };
  const needsOwn = (sec, audience) => !!COVERED[sec] && !COVERED[sec].includes(audience);
  const okLabel = (t) => typeof t === "string" && t.trim().length > 0 && t.length <= 500 && !/[\u0000-\u001f\u007f]/.test(t);
  const figures = (cond, invLabel) => {
    const F = {},
      add = (id, sec, label, field, formula, minor, o) => {
        F[id] = Object.assign(
          {
            id,
            sec,
            label,
            run: SRC[sec].run,
            review: SRC[sec].rev,
            field,
            formula,
            currency: CUR,
            minor,
            omission: null,
            parts: [],
            caveats: [],
            date: null,
            digest: sec === "down" ? DDIG : D1,
          },
          o || {},
        );
      };
    const V = "Model output from entered inputs. Not a fair value or an offer.",
      N = "RUN-2302 assumes no new funding. The USD 5,000,000 investment is not in these figures.",
      G = "Different model and opening cash from RUN-2302. Do not subtract one from the other.",
      X = "T. Weber asked for changes: the 2% growth has no documented basis.",
      B = "A. Okafor approved on condition CND-01: a bridge of USD 750,000 closes by 31 Jan 2027. The bridge is not in these figures.";
    const LAG = (y) =>
        y === 2027
          ? "Customers pay after 30 days, so Jan and Feb 2027 have no receipts and Mar 2027 has two months of them. This is timing, not an error."
          : "Customers pay after 30 days, so Feb 2028 has no receipts and Mar 2028 has two months of them. This is timing, not an error.",
      lag = (i) => (i < 3 ? [LAG(2027)] : i === 13 || i === 14 ? [LAG(2028)] : []);
    add("val-pre", "val", "Pre-money value", "impliedPreMoneyMinor", "post-money value \u2212 new investment", 509800000, { caveats: [V] });
    add(
      "val-inv",
      "val",
      invLabel || "New investment",
      "investmentMinor",
      "entered by the analyst",
      500000000,
      cond === "cad" ? { currency: "CAD" } : {},
    );
    add(
      "val-post",
      "val",
      "Post-money value",
      "impliedPostMoneyMinor",
      "(6 \u00d7 25,000,000 \u2212 1,500,000) \u00d7 0.80 \u00d7 0.85 \u00f7 10",
      1009800000,
      { parts: ["val-pre", "val-inv"], caveats: [V] },
    );
    add("run-open", "run", "Opening cash", "openingCashMinor", "entered by the analyst", OPEN, { date: "2027-01-01", caveats: [N] });
    runway.forEach((r) =>
      add(
        "run-" + (r.i + 1),
        "run",
        r.label,
        "periods[" + r.i + "]",
        "receipts " + amt(IN[r.i]) + " \u2212 payments " + amt(OUT[r.i]),
        r.net,
        Object.assign(
          {
            date: r.end,
            after: r.cash,
            caveats: r === crossing ? ["First month-end below the USD 1,000,000 minimum: " + usd(r.cash) + "."] : lag(r.i),
          },
          cond === "missing" && r.i === 22 ? { minor: null, omission: "The value for Nov 2028 could not be loaded", after: null } : {},
        ),
      ),
    );
    if (cond === "missing") F["run-24"].after = null;
    add(
      "run-close",
      "run",
      "Closing cash, Dec 2028",
      "closingMinor",
      "opening cash + 24 monthly changes",
      cond === "missing" ? null : runway[23].cash,
      {
        date: "2028-12-31",
        omission: cond === "missing" ? "One of its 25 parts is missing" : null,
        parts: ["run-open"].concat(runway.map((r) => "run-" + (r.i + 1))),
        caveats: [N],
      },
    );
    add("down-open", "down", "Opening cash", "A-01", "entered by the analyst", 540000000, { date: "2026-12-31", caveats: [G] });
    add(
      "down-net",
      "down",
      "Net change over 24 months",
      "netCashFlow",
      "sum of 24 months: revenue \u00d7 72% \u2212 operating costs",
      downside[23].cash - 540000000,
      { date: "2028-12-31" },
    );
    add("down-close", "down", "Closing cash, Dec 2028", "cash", "opening cash + net change", downside[23].cash, {
      date: "2028-12-31",
      parts: ["down-open", "down-net"],
      caveats: [G, X, B],
    });
    return F;
  };
  const ROWS = {
      val: ["val-pre", "val-inv"],
      run: ["run-open"].concat(runway.map((r) => "run-" + (r.i + 1))),
      down: ["down-open", "down-net"],
    },
    TOTAL = { val: "val-post", run: "run-close", down: "down-close" };
  const TOTLAB = { val: "Post-money value", run: "Closing cash, Dec 2028", down: "Closing cash, Dec 2028" };
  const claims = (secs, F, tpl, wi) => {
    const out = [];
    const c = (id, sec, vals, text, why, more) => {
      const rows = vals.map((v) => ({ what: v[0], from: v[1], said: v[2], source: v[3], ok: v[3] !== null && v[2] === v[3] }));
      out.push({
        id,
        sec,
        vals: rows,
        why: rows.some((r) => r.source === null) ? why : "",
        caveats: (more || []).concat(F[TOTAL[sec]].caveats),
        ok: rows.every((r) => r.ok),
        text: rows.some((r) => r.source === null) ? "This sentence cannot be stated: " + why + "." : text(...rows.map((r) => r.said)),
      });
    };
    if (secs.includes("val")) {
      const p = F["val-inv"].currency === CUR ? usd(F["val-post"].minor) : null;
      c(
        "S1",
        "val",
        [["Post-money value", "RUN-2301", p, p]],
        (a) => "The round implies a post-money value of " + a + ".",
        "New investment is in " + F["val-inv"].currency + ", and this report is in USD",
      );
    }
    if (secs.includes("run")) {
      const m = F["run-close"].minor === null ? null : usd(F["run-close"].minor),
        x = month(crossing.i);
      c(
        "S2",
        "run",
        [
          ["First month-end below the minimum", "RUN-2302", tpl === "IC-r1" ? "Nov 2028" : x, x],
          ["Closing cash", "RUN-2302", m, m],
        ],
        (a, b) => "Month-end cash is below the USD 1,000,000 minimum from " + a + " and closes Dec 2028 at " + b + ".",
        "Closing cash is missing",
      );
    }
    if (secs.includes("down")) {
      const m = usd(F["down-close"].minor),
        x = month(below0.i);
      c(
        "S3",
        "down",
        [
          ["First month-end below zero", "RUN-2292", x, x],
          ["Closing cash", "RUN-2292", m, m],
        ],
        (a, b) => "At 2% monthly revenue growth, cash is below zero from " + a + " and closes Dec 2028 at " + b + ".",
        "",
        wi.allowed ? [] : ["Not approved: REV-0131 has " + wi.approvals.length + " of " + wi.need + " approvals."],
      );
    }
    return out;
  };
  const build = (opt) => {
    const o = Object.assign(
      {
        audience: "investment_committee",
        down: "in",
        reason: "",
        cond: "none",
        whatIf: "now",
        invLabel: "New investment",
        corrects: null,
        corrReason: "",
      },
      opt || {},
    );
    const template = o.template || TFOR[o.audience],
      T = TPL[template],
      F = figures(o.cond, o.invLabel),
      secs = T.sections.filter((s) => s !== "down" || o.down === "in");
    const blocked = [],
      issues = [],
      put = (code, sec, ids, text, who) => {
        ids.forEach((i) => blocked.push(code + ":" + i));
        issues.push({ code, sec, title: TITLE[sec] || "", run: SRC[sec] ? SRC[sec].run : "", n: ids.length, text, who });
      };
    const wi = whatIf(o.whatIf);
    const sections = secs.map((s) => {
      const rows = ROWS[s].map((i) => F[i]);
      const cur = rows.filter((f) => f.currency !== CUR);
      if (cur.length)
        put(
          "currency_mismatch",
          s,
          cur.map((f) => f.id),
          cur[0].label + " is in " + cur[0].currency + ", and this report is in USD. Nothing is converted.",
          "R. Lindqvist supplies a USD run, reviewed again.",
        );
      if (s === "down") {
        if (!wi.allowed)
          put(
            "run_" + wi.status,
            s,
            rows.map((f) => f.id),
            wi.status === "pending"
              ? "RUN-2292 is not approved. REV-0131 has " + wi.approvals.length + " of " + wi.need + " approvals."
              : wi.status === "conditions_open"
                ? "RUN-2292 has its approvals, but condition CND-01 is still open."
                : "RUN-2292 must be looked at again: condition CND-01 was not met as approved.",
            wi.status === "pending"
              ? "K. Osei has not decided."
              : wi.status === "conditions_open"
                ? "The bridge must close first."
                : "The reviewers of REV-0131 decide again.",
          );
        if (needsOwn(s, o.audience))
          put(
            "run_scope",
            s,
            rows.map((f) => f.id),
            "REV-0131 covers the board cash section only, not this " + USE[o.audience] + ".",
            "This use needs its own review of RUN-2292. None exists in this example.",
          );
      } else if (o.cond === "inputs")
        put(
          "assumptions_changed",
          s,
          rows.map((f) => f.id),
          "Series B dilution is now 25%, not 20%. REV-0118 approved the earlier inputs (bundle digest " +
            short(D1) +
            "), not the changed ones (" +
            short(D2) +
            ")." +
            " The amounts shown were calculated from the earlier inputs.",
          "M. Haddad reviews the changed pair, then R. Lindqvist saves a new version.",
        );
      const gap = rows.filter((f) => f.minor === null);
      if (gap.length)
        put(
          "section_incomplete",
          s,
          gap.map((f) => f.id),
          gap[0].omission + ", so this section has no total.",
          "R. Lindqvist loads the value again.",
        );
      const full = !gap.length && !cur.length;
      return {
        id: s,
        title: TITLE[s],
        run: SRC[s].run,
        review: SRC[s].rev,
        rows: rows.map((f) => ({
          id: f.id,
          label: f.label,
          minor: f.minor,
          currency: f.currency,
          omission: f.omission,
          field: f.field,
          formula: f.formula,
          digest: f.digest,
          date: f.date,
          after: f.after === undefined ? null : f.after,
          caveats: f.caveats,
        })),
        totalLabel: TOTLAB[s],
        total: full ? rows.reduce((a, f) => a + f.minor, 0) : null,
        totalStatus: full ? "complete" : "incomplete",
        totalCaveats: F[TOTAL[s]].caveats,
      };
    });
    const cl = claims(secs, F, template, wi);
    if (T.bound)
      cl.filter((c) => !c.ok).forEach((c) => {
        if (!issues.some((i) => i.sec === c.sec && (i.code === "section_incomplete" || i.code === "currency_mismatch")))
          put("claim_mismatch", c.sec, [c.id], "A sentence does not match its source.", "R. Lindqvist corrects it.");
      });
    const excluded = Object.keys(TITLE)
      .filter((s) => !secs.includes(s))
      .map((s) => ({
        id: s,
        title: TITLE[s],
        run: SRC[s].run,
        reason: !T.sections.includes(s) ? "Not part of the " + AUD[o.audience].toLowerCase() + " template" : o.reason.trim(),
      }));
    excluded
      .filter((x) => !x.reason)
      .forEach((x) =>
        put("exclusion_reason_missing", x.id, [x.id], x.title + " is left out without a reason.", "R. Lindqvist gives the reason."),
      );
    if (!okLabel(o.invLabel))
      put("label_invalid", "val", ["val-inv"], "The row label is empty, too long or has hidden characters.", "R. Lindqvist corrects it.");
    if (o.corrects && !okLabel(o.corrReason))
      put(
        "correction_reason_missing",
        "",
        ["v" + o.corrects],
        o.corrReason.trim()
          ? o.corrReason.trim().length > 500
            ? "The correction reason is longer than 500 characters."
            : "The correction reason has hidden characters."
          : "A correction must say what was wrong.",
        o.corrReason.trim()
          ? o.corrReason.trim().length > 500
            ? "R. Lindqvist shortens it."
            : "R. Lindqvist removes them."
          : "R. Lindqvist gives the reason.",
      );
    blocked.sort();
    const projection = {
      report: "RPT-0042",
      institution: "Northwind Analytics (demo)",
      entity: "Northwind Analytics Inc.",
      project: "PRJ-014",
      audience: o.audience,
      template,
      periodFrom: "2027-01-01",
      periodTo: "2028-12-31",
      cutoff: o.cutoff || "2026-12-15",
      currency: CUR,
      digits: 2,
      approver: secs.includes("down") ? "K. Osei" : "M. Haddad",
      preparedBy: "R. Lindqvist",
      label: blocked.length ? "DRAFT" : "REVIEWED",
      corrects: o.corrects ? { version: o.corrects, reason: o.corrReason.trim() } : null,
      facts: secs.includes("run")
        ? [{ id: "run-cross", label: "First month-end below the minimum", value: crossing.end, run: "RUN-2302" }].concat(
            secs.includes("down") ? [{ id: "down-cross", label: "First month-end below zero", value: below0.end, run: "RUN-2292" }] : [],
          )
        : [],
      sections,
      excluded,
      claims: cl.map((c) => ({ id: c.id, sec: c.sec, text: c.text, from: c.vals[0].from, caveats: c.caveats })),
      blocked,
    };
    return { opt: o, projection, issues, claims: cl, figures: F, whatIf: wi, ready: !blocked.length && !wi.hypothetical };
  };
  const cell = (v) => '"' + (/^[\s]*[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"';
  const HEAD = "section,row,label,amount,currency,status,source_field,run_digest,caveats";
  const csv = (P, drop) => {
    const L = [HEAD],
      row = (s, k, l, m, cur, st, src, run, cav) =>
        L.push(
          [
            cell(s),
            k,
            cell(l),
            m === null ? "" : drop === "sign" && m < 0 ? dec(-m) : dec(m),
            cur,
            cell(st),
            cell(src || ""),
            run || "",
            cell(cav || ""),
          ].join(","),
        );
    row("report", "report", P.report + ", " + AUD[P.audience], null, P.currency, P.label);
    P.sections.forEach((s) => {
      s.rows.forEach((r) =>
        row(
          s.id,
          "figure",
          r.label,
          r.minor,
          r.currency,
          r.omission === null ? "reported" : "omitted: " + r.omission,
          r.field,
          r.digest,
          r.caveats.join("; "),
        ),
      );
      row(s.id, "total", s.totalLabel, s.total, P.currency, s.totalStatus);
    });
    P.facts.forEach((f) => row("facts", "fact", f.label, null, P.currency, f.value, f.run));
    P.excluded.forEach((x) => row(x.id, "excluded", x.title, null, P.currency, "excluded: " + x.reason, x.run));
    return L.join("\r\n") + "\r\n";
  };
  const parseCsv = (t) => {
    const rows = [];
    let r = [],
      c = "",
      q = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (q) {
        if (ch === '"') {
          if (t[i + 1] === '"') {
            c += '"';
            i++;
          } else q = false;
        } else c += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") {
        r.push(c);
        c = "";
      } else if (ch === "\r") {
      } else if (ch === "\n") {
        r.push(c);
        rows.push(r);
        r = [];
        c = "";
      } else c += ch;
    }
    const h = rows.shift();
    return rows.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]])));
  };
  const pages = (P, per, fault) => {
    const show = (c) =>
        c === null ? "Missing" : fault === "round" ? (c < 0 ? "\u2212" : "") + group(String(Math.round(Math.abs(c) / 100))) : amt(c),
      out = [],
      marker = (notes) => (t) => {
        let i = notes.indexOf(t);
        if (i < 0) i = notes.push(t) - 1;
        return i + 1;
      },
      br = (a) => a.map((m) => " [" + m + "]").join("");
    const n1 = [],
      k1 = marker(n1),
      mk = (c) => br(c.caveats.map(k1));
    out.push({
      kind: "summary",
      title: "Summary",
      def: [
        "Period " + day(P.periodFrom) + " to " + day(P.periodTo) + ". Known up to " + day(P.cutoff) + ". " + P.currency + ", two decimals.",
        "Template " + P.template + ". Prepared by " + P.preparedBy + ". Named approver " + P.approver + ".",
      ],
      claims: P.claims.map((c) => c.text + " [" + c.from + "]" + mk(c)),
      excluded: fault === "scope" ? [] : P.excluded.map((x) => x.title + ": " + x.reason),
      facts: P.facts.map(
        (f) =>
          f.label +
          ": " +
          day(fault === "date" && f.id === "run-cross" ? "2028-11-30" : f.value) +
          P.claims
            .filter((c) => c.from === f.run)
            .map(mk)
            .join(""),
      ),
      included: P.sections.length + " of " + (P.sections.length + P.excluded.length) + " sections",
      notes: n1.map((t, i) => ({ n: i + 1, t })),
    });
    P.sections.forEach((s) => {
      const n = Math.max(1, Math.ceil(s.rows.length / per));
      if (s.id === "run")
        out.push({ kind: "chart", title: "Month-end cash [1]", sec: s.id, alt: chartOf(P).alt, notes: [{ n: 1, t: s.totalCaveats[0] }] });
      for (let k = 0; k < n; k++) {
        const rows = s.rows.slice(k * per, (k + 1) * per),
          last = k === n - 1,
          notes = [],
          mark = marker(notes);
        const body = rows.map((r) => ({
          label: r.label,
          date: r.date,
          amount: show(r.minor),
          currency: r.currency,
          after: r.after === null ? "" : show(r.after),
          omission: r.omission,
          marks: r.caveats.map(mark),
        }));
        const total = last
          ? { label: s.totalLabel, amount: s.total === null ? "Incomplete" : show(s.total), marks: s.totalCaveats.map(mark) }
          : null;
        const prev = rows[rows.length - 1];
        out.push({
          kind: "table",
          title: s.title + (n > 1 ? ", part " + (k + 1) + " of " + n : ""),
          sec: s.id,
          head: s.id === "run" ? ["Month", "Change, USD", "Month-end cash, USD"] : ["Item", "Amount, USD"],
          source: s.run + " \u00b7 " + s.review,
          rows: body,
          total,
          carry: last
            ? null
            : s.id === "run" && prev && prev.after !== null
              ? "Continues. Cash so far: " + show(prev.after)
              : "Continues on the next page",
          notes: notes.map((t, i) => ({ n: i + 1, t })),
        });
      }
    });
    return out.map((p, i) =>
      Object.assign(p, {
        no: i + 1,
        of: out.length,
        head2: P.report + " \u00b7 " + (P.label === "DRAFT" ? "DRAFT, private" : "Reviewed sources") + " \u00b7 " + AUD[P.audience],
      }),
    );
  };
  const pageText = (ps) =>
    ps
      .map((p) =>
        ["Page " + p.no + " of " + p.of + " | " + p.head2, p.title]
          .concat(
            p.def || [],
            p.claims || [],
            p.facts || [],
            p.excluded ? ["Included: " + p.included].concat(p.excluded.map((x) => "Left out: " + x)) : [],
            p.head ? [p.head.join(" | "), "Source: " + p.source] : [],
            p.alt ? [p.alt] : [],
            (p.rows || []).map(
              (r) => [r.label, r.amount, r.after].filter(Boolean).join(" | ") + r.marks.map((m) => " [" + m + "]").join(""),
            ),
            p.total ? ["Total: " + p.total.label + " | " + p.total.amount + p.total.marks.map((m) => " [" + m + "]").join("")] : [],
            p.carry ? [p.carry] : [],
            p.notes.map((n) => "[" + n.n + "] " + n.t),
          )
          .join("\n"),
      )
      .join("\n\f\n");
  const chartOf = (P, which) => {
    const w = which || "RUN-2302",
      s = P ? P.sections.find((x) => x.id === "run") : null;
    if (!s && !which) return null;
    const pts =
        w === "RUN-2302"
          ? which
            ? runway.map((r) => ({ m: r.label, v: r.cash }))
            : s.rows.slice(1).map((r) => ({ m: r.label, v: r.after }))
          : downside.map((r) => ({ m: r.label, v: r.cash })),
      has = pts.filter((p) => p.v !== null),
      a = has[0],
      z = has[has.length - 1],
      gap = pts.length - has.length,
      b = has.find((p) => p.v < MIN);
    return {
      run: w,
      points: pts,
      alt:
        "Month-end cash goes from " +
        usd(a.v) +
        " in " +
        a.m +
        " to " +
        usd(z.v) +
        " in " +
        z.m +
        ". It is below the USD 1,000,000 minimum from " +
        (b ? b.m : "no month") +
        "." +
        (gap ? " " + gap + " " + (gap === 1 ? "month is" : "months are") + " missing and not drawn." : ""),
    };
  };
  const seal = (P, meta, per) => {
    const ch = chartOf(P),
      files = [
        { path: "projection.json", text: canon(P) },
        { path: "tables.csv", text: csv(P) },
        { path: "pages.txt", text: pageText(pages(P, per || 10)) },
      ].concat(ch ? [{ path: "chart-cash.json", text: canon(ch) }] : []);
    const man = canon({
      format: "demo-report-v1",
      report: P.report,
      version: meta.version,
      label: P.label,
      audience: P.audience,
      template: P.template,
      corrects: P.corrects,
      savedBy: meta.by,
      savedAt: meta.at,
      rowsPerPage: per || 10,
      projection: fp(canon(P)),
      files: files.map((f) => ({ path: f.path, fingerprint: fp(f.text) })),
    });
    return {
      version: meta.version,
      savedBy: meta.by,
      savedAt: meta.at,
      audience: P.audience,
      files: files.concat({ path: "manifest.json", text: man }),
      id: fp(man),
    };
  };
  const open = (pkg) => JSON.parse(pkg.files.find((f) => f.path === "projection.json").text);
  const verify = (files, exp) => {
    const by = {};
    files.forEach((f) => (by[f.path] = f.text));
    if (Object.keys(by).length !== files.length) return ["file_duplicate"];
    const raw = by["manifest.json"];
    if (raw === undefined) return ["manifest_missing"];
    if (fp(raw) !== exp.id) return ["manifest_changed"];
    const man = JSON.parse(raw),
      pr = [];
    if (man.audience !== exp.audience) pr.push("audience_changed");
    man.files.forEach((e) => {
      if (by[e.path] === undefined) pr.push("file_missing:" + e.path);
      else if (fp(by[e.path]) !== e.fingerprint) pr.push("file_changed:" + e.path);
    });
    Object.keys(by).forEach((p) => {
      if (p !== "manifest.json" && !man.files.some((f) => f.path === p)) pr.push("file_unlisted:" + p);
    });
    if (pr.length) return pr.sort();
    const P = JSON.parse(by["projection.json"]);
    if (fp(canon(P)) !== man.projection) pr.push("projection_mismatch");
    if (csv(P) !== by["tables.csv"]) pr.push("tables_disagree");
    const ch = chartOf(P);
    if ((ch ? canon(ch) : undefined) !== by["chart-cash.json"]) pr.push("chart_disagrees");
    if (pageText(pages(P, man.rowsPerPage)) !== by["pages.txt"]) pr.push("pages_disagree");
    return pr;
  };
  const TAMPER = {
    none: "Nothing",
    byte: "One digit in the table file",
    chart: "The chart, swapped for the downside chart",
    manifest: "The contents list",
    missing: "The table file, removed",
    extra: "An extra file, added",
  };
  const tamper = (pkg, k) => {
    let f = clone(pkg.files);
    const ed = (p, fn) => (f = f.map((x) => (x.path === p ? { path: p, text: fn(x.text) } : x)));
    if (k === "byte") ed("tables.csv", (t) => t.replace("623240.65", "623240.66"));
    if (k === "chart") ed("chart-cash.json", () => canon(chartOf(null, "RUN-2292")));
    if (k === "manifest") ed("manifest.json", (t) => t.replace("investment_committee", "board"));
    if (k === "missing") f = f.filter((x) => x.path !== "tables.csv");
    if (k === "extra") f.push({ path: "notes.txt", text: "" });
    return f;
  };
  const SAY = (c) => {
    const [k, p] = c.split(":"),
      N =
        {
          "projection.json": "the report data",
          "tables.csv": "the table file",
          "pages.txt": "the pages",
          "chart-cash.json": "the chart",
          "manifest.json": "the contents list",
          "notes.txt": "notes.txt",
        }[p] || p;
    return (
      {
        file_duplicate: "Two files have the same name.",
        manifest_missing: "The contents list is missing, so nothing can be checked.",
        manifest_changed: "The contents list is not the one recorded when this version was saved.",
        audience_changed: "This version was made for another audience.",
        file_missing: "Missing from the package: " + N + ".",
        file_changed: "Changed since it was saved: " + N + ".",
        file_unlisted: "Not part of the saved version: " + N + ".",
        projection_mismatch: "The report data does not match the contents list.",
        tables_disagree: "The table file does not match the report data.",
        chart_disagrees: "The chart does not match the report data.",
        pages_disagree: "The pages do not match the report data.",
      }[k] || c
    );
  };
  const approval = (pkg, by, at, reason) => ({ version: pkg.version, id: pkg.id, audience: pkg.audience, by, at, reason });
  const approvalState = (pkg, ap, cond) =>
    !ap
      ? "none"
      : ap.id !== pkg.id || ap.audience !== pkg.audience
        ? "other_version"
        : cond === "inputs" && open(pkg).sections.some((s) => s.review === "REV-0118")
          ? "obsolete"
          : "current";
  const PEOPLE = {
    "R. Lindqvist": "R. Lindqvist prepared this report, so they cannot approve it.",
    "M. Haddad": "",
    "A. Okafor": "A. Okafor chairs the committee that reads this memo and is not its named approver.",
    "T. Weber": "T. Weber is not the named approver.",
    "K. Osei": "K. Osei is not the named approver.",
    "J. Park": "J. Park is read-only.",
  };
  const mayApprove = (who, pkg, ap, reason, cond, latest) => {
    const P = open(pkg),
      n = P.approver;
    if (who !== n)
      return {
        ok: false,
        code: who === P.preparedBy ? "self_review" : who === "J. Park" ? "actor_not_permitted" : "not_named_approver",
        text:
          (who === "M. Haddad"
            ? "M. Haddad prepared the inputs of the downside section, so they are not independent here."
            : PEOPLE[who] || who + " is not the named approver.") +
          (cond === "inputs"
            ? " Nobody can approve version " +
              pkg.version +
              " now, because the source inputs changed after it was saved. M. Haddad reviews the changed pair, then R. Lindqvist saves a new version."
            : " Ask " + n + "."),
      };
    if (ap) return { ok: false, code: "duplicate", text: "Version " + pkg.version + " is already approved. Nothing was added." };
    if (latest && latest > pkg.version)
      return { ok: false, code: "replaced", text: "Version " + latest + " was saved later. Decide on that one." };
    if (P.label !== "REVIEWED") return { ok: false, code: "draft", text: "A draft with open problems cannot be approved." };
    if (cond === "inputs")
      return {
        ok: false,
        code: "assumptions_changed",
        text:
          "The source inputs changed after version " +
          pkg.version +
          " was saved, so it cannot be approved. M. Haddad reviews the changed pair, then R. Lindqvist saves a new version.",
      };
    if (!reason.trim()) return { ok: false, code: "reason_missing", text: "Enter a reason. It is kept with the approval." };
    return { ok: true, code: "recorded", text: "" };
  };
  const maySave = (who, d, versions) => {
    if (who !== "R. Lindqvist")
      return { ok: false, code: "actor_not_permitted", text: "Only R. Lindqvist, who prepares this report, can save a version." };
    if (d.whatIf.hypothetical) return { ok: false, code: "what_if", text: "This is a what-if. Go back to the recorded reviews to save." };
    if (d.projection.blocked.length) return { ok: false, code: "draft", text: "Settle the open problems first." };
    if (d.projection.audience !== "investment_committee")
      return {
        ok: false,
        code: "other_audience",
        text: "RPT-0042 is a committee memo. A report for another audience needs its own number, so this is a preview only.",
      };
    const last = versions[versions.length - 1];
    if (last && last.pkg.files.find((f) => f.path === "projection.json").text === canon(d.projection))
      return { ok: false, code: "duplicate", text: "This is already saved as version " + last.pkg.version + ". Nothing was added." };
    return { ok: true, code: "recorded", text: "" };
  };
  const status = (v, all) => {
    const later = all.filter((x) => x.ap && x.pkg.version > v.pkg.version).pop();
    if (!v.ap) return later || all.some((x) => x.pkg.version > v.pkg.version) ? "Not approved, replaced" : "Saved, waiting for approval";
    if (later) return "Replaced by version " + later.pkg.version;
    return open(v.pkg).corrects ? "Corrected issue" : "Approved issue";
  };
  const v1 = (() => {
    const d = build({ template: "IC-r1", down: "out", reason: "RUN-2292 is not approved. REV-0131 was still open." }),
      pkg = seal(d.projection, { version: 1, by: "R. Lindqvist", at: "15 Dec 2026, 08:20 UTC" }, 10);
    return { pkg, ap: approval(pkg, "M. Haddad", "15 Dec 2026, 08:50 UTC", "Figures traced to REV-0118.") };
  })();
  const CORR = "Version 1 said cash is below the minimum from Nov 2028. RUN-2302 shows Oct 2028. No amount changes.",
    WHY = "RUN-2292 is not approved. REV-0131 has 1 of 2 approvals.";
  const reconcile = (P, fault, per) => {
    const rows = parseCsv(csv(P, fault)),
      ps = pages(P, per || 10, fault),
      fig = P.sections.flatMap((s) => s.rows),
      tab = ps.filter((p) => p.kind === "table"),
      pr = tab.flatMap((p) => p.rows),
      cf = rows.filter((r) => r.row === "figure"),
      ct = rows.filter((r) => r.row === "total"),
      pt = tab.filter((p) => p.total).map((p) => p.total);
    const cm = (x) => (x.amount === "" ? null : readAmt(x.amount)),
      pm = (x) => readAmt(x.amount),
      same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]),
      neg = (a) => a.filter((v) => v !== null && v < 0).length;
    const J = fig.map((f) => f.minor),
      C = cf.map(cm),
      G = pr.map(pm),
      JT = P.sections.map((s) => s.total),
      CT = ct.map(cm),
      GT = pt.map(pm);
    const add = (vals) => {
      let i = 0;
      return P.sections.map((s) => {
        const v = vals.slice(i, (i += s.rows.length));
        return v.some((x) => x === null) || s.rows.some((r) => r.currency !== P.currency) ? null : v.reduce((a, b) => a + b, 0);
      });
    };
    const nd = (a, b) => a.filter((v, i) => v !== b[i]).length,
      o = [],
      p = (n, j, c, g, ok) => o.push({ n, j: String(j), c: String(c), g: String(g), ok });
    p("Figures", J.length, C.length, G.length, J.length === C.length && C.length === G.length);
    p(
      "Amounts equal to the cent",
      J.length + " of " + J.length,
      C.length - nd(J, C) + " of " + C.length,
      G.length - nd(J, G) + " of " + G.length,
      same(J, C) && same(J, G),
    );
    p("Negative amounts", neg(J), neg(C), neg(G), neg(J) === neg(C) && neg(C) === neg(G));
    const tx = (t) => t.map((v) => (v === null ? "none" : amt(v))).join("; ");
    p("Section totals", tx(JT), tx(CT), tx(GT), same(JT, CT) && same(JT, GT));
    p("Totals added again from the rows", tx(add(J)), tx(add(C)), tx(add(G)), same(add(J), JT) && same(add(C), CT) && same(add(G), GT));
    const f = P.facts.map((x) => day(x.value)).join("; ") || "none",
      cfx =
        rows
          .filter((r) => r.row === "fact")
          .map((r) => day(r.status))
          .join("; ") || "none",
      gf = ps[0].facts.map((x) => x.split(": ")[1].split(" [")[0]).join("; ") || "none";
    p("Dates", f, cfx, gf, f === cfx && f === gf);
    const want = (c) => {
        const s = P.sections.find((x) => x.id === c.sec),
          f = P.facts.find((x) => x.run === c.from);
        return s.total === null
          ? ["This sentence cannot be stated"]
          : [usd(s.total)].concat(f ? [month((+f.value.slice(0, 4) - 2027) * 12 + +f.value.slice(5, 7) - 1)] : []);
      },
      hit = (a) => P.claims.filter((c, i) => want(c).every((t) => a[i].includes(t))).length,
      h1 = hit(P.claims.map((c) => c.text)),
      h2 = hit(ps[0].claims),
      nc = P.claims.length;
    p("Sentences match their source", h1 + " of " + nc, "Holds no sentences", h2 + " of " + nc, h1 === nc && h2 === nc);
    p(
      "Rows with a source",
      fig.filter((x) => x.digest && x.field).length,
      cf.filter((r) => r.run_digest && r.source_field).length,
      tab.filter((t) => t.source).reduce((a, t) => a + t.rows.length, 0),
      fig.length === cf.filter((r) => r.run_digest && r.source_field).length && fig.length === pr.length,
    );
    p(
      "Sections left out",
      P.excluded.length,
      rows.filter((r) => r.row === "excluded").length,
      ps[0].excluded.length,
      P.excluded.length === rows.filter((r) => r.row === "excluded").length && P.excluded.length === ps[0].excluded.length,
    );
    p(
      "Audience",
      AUD[P.audience],
      rows[0].label.split(", ").slice(1).join(", "),
      ps[0].head2.split(" \u00b7 ")[2],
      rows[0].label.endsWith(AUD[P.audience]) && ps[0].head2.endsWith(AUD[P.audience]),
    );
    return o;
  };
  const trace = (d, id) => {
    const f = d.figures[id];
    if (!f) return null;
    return {
      label: f.label,
      value: f.minor === null ? "Missing: " + f.omission : f.currency + " " + amt(f.minor),
      field: f.run + "." + f.field,
      units: f.currency + ", two decimals",
      formula: f.formula,
      run: f.run,
      review: f.review,
      digest: short(f.digest),
      parts: f.parts.length,
      partsAdd: f.parts.length
        ? f.parts.some((p) => d.figures[p].minor === null || d.figures[p].currency !== f.currency)
          ? null
          : f.parts.reduce((a, p) => a + d.figures[p].minor, 0)
        : null,
      caveats: f.caveats.concat(f.review === "REV-0118" ? ["Review scope: " + REV118.scope] : []),
    };
  };
  return {
    NOW,
    MIN,
    D1,
    D2,
    DDIG,
    AUD,
    TPL,
    TFOR,
    TITLE,
    SRC,
    WHATIF,
    USE,
    needsOwn,
    TAMPER,
    PEOPLE,
    CORR,
    WHY,
    REV118,
    REV131,
    runway,
    downside,
    crossing,
    below0,
    v1,
    fp,
    canon,
    short,
    day,
    month,
    dec,
    amt,
    usd,
    readAmt,
    okLabel,
    use: usage,
    whatIf,
    figures,
    build,
    cell,
    csv,
    parseCsv,
    pages,
    pageText,
    chartOf,
    seal,
    open,
    verify,
    tamper,
    SAY,
    approval,
    approvalState,
    mayApprove,
    maySave,
    status,
    reconcile,
    trace,
  };
})();

const { amt, canon, build: RB, open: OP } = R52,
  US = R52.usd,
  TD = "15 Dec 2026, 11:00 UTC",
  IC = "investment_committee",
  RL = "R. Lindqvist";
const mk = (o) => {
  const d = RB(o),
    bad = d.claims.filter((c) => !c.why).flatMap((c) => c.vals.filter((v) => v.source !== null && !v.ok).map((v) => [c, v]));
  if (d.projection.template === "IC-r1" && bad.length) {
    bad.forEach(([c, v]) => {
      d.issues.push({
        code: "claim_mismatch",
        sec: c.sec,
        title: R52.TITLE[c.sec],
        text: "A typed sentence says " + v.said + ", and " + v.from + " shows " + v.source + ".",
        who: "R. Lindqvist uses template IC-r2, where each sentence must match its source.",
      });
      d.projection.blocked.push("claim_mismatch:" + c.id);
    });
    d.projection.blocked.sort();
    d.projection.label = "DRAFT";
    d.ready = false;
  }
  return d;
};
const VER1 = {
  pkg: R52.v1.pkg,
  ap: R52.v1.ap,
  d: RB({ template: "IC-r1", down: "out", reason: "RUN-2292 is not approved. REV-0131 was still open." }),
};
const D2_ = mk({ down: "out", reason: R52.WHY, corrects: 1, corrReason: R52.CORR }),
  VER2 = { pkg: R52.seal(D2_.projection, { version: 2, by: RL, at: TD }, 10), ap: null, d: D2_ };
const BAND = {
  draft: [
    "2px dashed var(--wa)",
    "repeating-linear-gradient(135deg, var(--was) 0 10px, var(--s1) 10px 20px)",
    "2px dashed var(--pwa)",
    "repeating-linear-gradient(135deg, var(--pwas) 0 10px, var(--pcard) 10px 20px)",
  ],
  wait: ["2px dotted var(--prit)", "var(--s1)", "2px dotted var(--plink)", "var(--pbrands)"],
  ok: ["2px solid var(--ok)", "var(--oks)", "2px solid var(--pok)", "var(--poks)"],
  corr: ["5px double var(--ok)", "var(--oks)", "5px double var(--pok)", "var(--poks)"],
  old: ["1px solid var(--control-border)", "var(--s1)", "1px solid var(--pmu2)", "var(--pbg)"],
};
const bk = (t) =>
  /cannot be approved/.test(t)
    ? "old"
    : /^Draft|^Preview/.test(t)
      ? "draft"
      : /^Saved/.test(t)
        ? "wait"
        : /out of date|eplaced/.test(t)
          ? "old"
          : /^Corrected/.test(t)
            ? "corr"
            : "ok";
const bnd = (t, pre, li) => {
  const b = BAND[bk(t)];
  return { t: (pre || "") + t, bd: b[li ? 2 : 0], bg: b[li ? 3 : 1] };
};
const LT = (a) => a.map((t) => ({ t }));
const grp = (a) => {
    const l = [];
    a.forEach((i) => {
      const e = l.find((x) => x.text === i.text);
      if (e) e.sec.push(i.title);
      else l.push({ text: i.text, who: i.who, code: i.code, sec: i.title ? [i.title] : [] });
    });
    return l;
  },
  secT = (i) => (i.sec.length ? i.sec.join(" and ") + ": " : "") + i.text;
const wrongIn = (d) => d.claims.filter((c) => !c.why).flatMap((c) => c.vals.filter((v) => !v.ok)),
  FN = {
    "projection.json": "Report data",
    "tables.csv": "Table file",
    "pages.txt": "Pages",
    "chart-cash.json": "Chart",
    "manifest.json": "Contents list itself",
  };

const START = () => ({
  who: RL,
  vs: [VER1],
  aud: IC,
  doc: "draft",
  pg: 0,
  per: "10",
  tr: "run-close",
  tpl: "IC-r2",
  down: "in",
  rs: "",
  why: R52.WHY,
  corr: R52.CORR,
  corrL: R52.CORR,
  corrV: 1,
  tfo: false,
  cfo: false,
  lb: "New investment",
  lbL: "New investment",
  ar: "",
  cond: "none",
  wi: "now",
  wio: false,
  flt: "none",
  rco: false,
  cv: 1,
  ckk: "none",
  ck: null,
  mm: null,
  err: {},
  mt: false,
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

    const WH = s.who,
      pv = WH === "J. Park",
      vs = s.vs,
      last = vs[vs.length - 1],
      curr = [...vs].reverse().find((v) => v.ap),
      pend = last.ap ? null : last,
      obs = s.cond === "inputs",
      nv = last.pkg.version + 1;
    const mkD = (cond, cor, why) =>
        mk({ template: s.tpl, down: s.down, reason: s.rs, cond, invLabel: s.lb.trimEnd(), corrects: cor, corrReason: why }),
      lc = OP(last.pkg).corrects;
    const same = !!lc && canon(mkD("none", lc.version, lc.reason).projection) === canon(OP(last.pkg));
    const d = same ? mkD(s.cond, lc.version, lc.reason) : mkD(s.cond, curr.pkg.version, s.corrV === curr.pkg.version ? s.corr.trim() : ""),
      DP = d.projection;
    const cfm = !same && s.corrV !== curr.pkg.version && R52.okLabel(s.corr.trim()),
      as0 = canon(DP) === canon(OP(last.pkg));
    if (cfm)
      d.issues
        .filter((i) => i.code === "correction_reason_missing")
        .forEach((i) => {
          i.text =
            "The correction reason was written about version " +
            s.corrV +
            ", and version " +
            curr.pkg.version +
            " has been approved since.";
          i.who = "R. Lindqvist confirms or changes it.";
        });
    const oldBad = !same && s.corrV !== curr.pkg.version && !!s.corr.trim() && !cfm;
    if (oldBad) {
      const c0 = "correction_reason_missing",
        r = mkD(s.cond, curr.pkg.version, s.corr.trim()).issues.find((i) => i.code === c0);
      d.issues
        .filter((i) => r && i.code === c0)
        .forEach((i) => {
          i.text =
            r.text.replace(/\.$/, "") +
            " and is not confirmed for version " +
            curr.pkg.version +
            ". The earlier reason was about version " +
            s.corrV +
            ".";
          i.who = r.who;
        });
    }
    const noAp = !!pend && !R52.mayApprove(OP(pend.pkg).approver, pend.pkg, null, "x", s.cond, nv - 1).ok,
      stOf = (v) =>
        v === pend && noAp
          ? "Saved, cannot be approved: the source inputs changed"
          : R52.status(v, vs) + (R52.approvalState(v.pkg, v.ap, s.cond) === "obsolete" ? ", approval out of date" : "");
    const iss = grp(d.issues);
    const lg = (t) => {
      const l = s.log || [];
      return l.length && l[l.length - 1].t === t ? l : [...l, { t }];
    };
    const chg = (t, o) => set(Object.assign({ mm: null, err: {} }, t ? { log: lg(t) } : {}, o));
    const refuse = (at, t, f) => {
      set({ mm: { at, t: t + " Nothing changed." }, err: {}, log: lg(WH + " was refused: " + t) });
      if (f) foc("m" + at);
    };
    const mine = (at, f) => {
      if (WH === RL) return true;
      refuse(at, "Only R. Lindqvist, who prepares this report, can change the draft.", f);
      return false;
    };
    const wn = R52.whatIf("now"),
      n0 = wn.approvals.length + " of " + wn.need;
    // answer
    const one = iss[0],
      lead = !one
        ? ""
        : iss.every((i) => i.code === "run_pending" || i.code === "run_scope")
          ? "The downside section rests on RUN-2292. It has " +
            n0 +
            " approvals on REV-0131, and that review does not cover this memo. Get a review for this memo, or leave the section out with a reason."
          : iss.length > 1
            ? iss.length + " problems stand in the way. They are listed below."
            : one.text + " " + one.who;
    const lv = last.pkg.version,
      later = curr.pkg.version > 1 && !same;
    const LS = pv
      ? R52.approvalState(curr.pkg, curr.ap, s.cond) === "obsolete"
        ? "old"
        : "ok"
      : same
        ? pend
          ? noAp
            ? "stop"
            : "wait"
          : obs
            ? "old"
            : "ok"
        : iss.length
          ? "no"
          : "save";
    const aT = pv
      ? LS === "old"
        ? "Not now. The approval of version " + curr.pkg.version + " is out of date, because the source inputs changed after it."
        : "Version " + curr.pkg.version + " is approved for the committee. Sending it is unavailable."
      : {
          no: (later ? "The open draft cannot go yet. " : "Not yet. ") + lead,
          save:
            (later ? "The open draft is" : "Not yet, but it is") +
            " ready to save as version " +
            nv +
            ". Every included section rests on an approved run. After saving, " +
            DP.approver +
            " decides.",
          wait: "Not yet. Version " + lv + " is saved and waits for M. Haddad.",
          stop:
            "Not yet. The source inputs changed after version " +
            lv +
            " was saved, so it cannot be approved. M. Haddad reviews the changed pair on the review page, then R. Lindqvist saves a new version.",
          old:
            "No longer. The source inputs changed after version " +
            lv +
            " was approved. It stays readable, but it may not be used as current.",
          ok: "Yes, the content is approved. Version " + lv + " is a corrected issue. Sending it is unavailable.",
        }[LS];
    const wrong = wrongIn(curr.d);
    const stand =
      "The issue approved last is version " +
      curr.pkg.version +
      " (" +
      curr.ap.by +
      ", " +
      curr.ap.at +
      ")." +
      (wrong.length
        ? " One sentence in it is wrong: it says " +
          wrong[0].said +
          ", and " +
          wrong[0].from +
          " shows " +
          wrong[0].source +
          ". No amount is wrong."
        : "") +
      (obs
        ? " Its approval is out of date, because the source inputs changed. It stays readable, but it may not be used as current."
        : "") +
      (LS === "no" && iss.length && !pv ? " The open draft does not replace it." : "") +
      (pend && !same && !pv
        ? " Version " +
          lv +
          (noAp
            ? " is saved, but it cannot be approved, because the source inputs changed after it was saved."
            : " is saved and waits for M. Haddad.")
        : "");
    // document on show
    const seen = vs.filter((v) => !pv || v.ap),
      aud = pv ? IC : s.aud,
      dv = aud !== IC ? null : seen.find((v) => String(v.pkg.version) === s.doc) || (pv ? curr : null);
    const D = dv ? dv.d : aud === IC ? d : mk({ audience: aud, down: s.down, reason: s.rs, cond: s.cond, invLabel: s.lb.trimEnd() }),
      P = D.projection,
      docN = dv ? "version " + dv.pkg.version : aud === IC ? "the open draft" : "the " + R52.AUD[aud].toLowerCase() + " preview",
      docSt = dv ? stOf(dv) : aud === IC ? "Draft, private" : "Preview only, not saved";
    const secOf = (id) => P.sections.find((x) => x.id === id),
      blkOf = (id) => [...new Set(D.issues.filter((i) => i.sec === id).map((i) => i.text))].join(" ");
    const go1 = (id, t, al) => ({
      id: "f-" + id,
      t,
      al: t + ". " + al + " Show where it comes from.",
      go: () => {
        set({ tr: id });
        foc("trH");
      },
    });
    const off = {},
      per = Number(s.per),
      view = R52.pages(P, per).map((g) => {
        const x = g.sec ? secOf(g.sec) : null,
          v = {
            ids: [],
            no: g.no,
            of: g.of,
            title: g.title,
            aud: R52.AUD[P.audience],
            lab: "Page " + g.no + " of " + g.of + ", " + docN + ", " + docSt,
            blk:
              x && blkOf(g.sec) ? "Blocked: " + blkOf(g.sec) : !x && D.issues.length ? "Blocked. " + grp(D.issues).map(secT).join(" ") : "",
            notes: g.notes,
            hasN: g.notes.length > 0,
            sum: g.kind === "summary",
            ch: g.kind === "chart",
            t2: g.kind === "table" && g.sec !== "run",
            t3: g.kind === "table" && g.sec === "run",
            rows: [],
            tot: false,
            carry: g.carry || "",
          };
        if (v.sum) {
          v.d0 = g.def[0];
          v.d1 = g.def[1];
          v.cl = P.claims.map((c, i) => go1(c.id, g.claims[i], "Sentence."));
          v.fa = P.facts.map((f, i) => go1("x:" + f.id, g.facts[i], "Date."));
          v.ids = P.claims.map((c) => c.id).concat(P.facts.map((f) => "x:" + f.id));
          v.cor = P.corrects && P.corrects.reason ? "Corrects version " + P.corrects.version + ": " + P.corrects.reason : "";
          v.inc = "Sections included: " + g.included;
          v.ex = LT(
            P.excluded.length
              ? P.excluded.map((e) => "Left out: " + e.title + " (" + e.run + "). " + (e.reason || "No reason given"))
              : ["Nothing is left out."],
          );
          v.sc = "Scope of REV-0118: " + R52.REV118.scope;
        }
        if (v.ch) {
          const c = R52.chartOf(P),
            hi = 650000000,
            y = (q) => (100 - (q * 100) / hi).toFixed(2);
          let pen = false;
          v.cd = c.points
            .map((q, i) => {
              if (q.v === null) {
                pen = false;
                return "";
              }
              const z = (pen ? "L" : "M") + ((i * 100) / 23).toFixed(2) + " " + y(q.v);
              pen = true;
              return z;
            })
            .join(" ");
          v.my = y(R52.MIN);
          v.mb = "calc(" + ((R52.MIN * 100) / hi).toFixed(1) + "% - 20px)";
          v.alt = c.alt;
          const h = c.points.filter((q) => q.v !== null),
            a = h[0],
            z = h[h.length - 1];
          v.c0 = a.m + ": " + amt(a.v);
          v.c1 = z.m + ": " + amt(z.v);
          v.nx = "The same figures follow as a table, from page " + (g.no + 1) + ". The bottom line of the chart is zero.";
        }
        if (g.kind === "table") {
          const o0 = off[g.sec] || 0;
          off[g.sec] = o0 + g.rows.length;
          v.src = "Source: " + g.source;
          v.rows = g.rows.map((r, i) => {
            const id = x.rows[o0 + i].id,
              mn = r.currency !== "USD" && r.amount !== "Missing" ? r.currency + " " + r.amount : r.amount,
              mk1 = r.marks.length ? " " + r.marks.map((q) => "[" + q + "]").join(" ") : "";
            v.ids.push(id);
            if (!v.t3) return { a: r.label, mk: mk1, x1: go1(id, mn, r.label + ".") };
            if (id === "run-open")
              return { a: r.label, mk: mk1, h1: false, n1: true, x1: go1("none", "", ""), x2: go1(id, r.amount, "Opening cash.") };
            const cid = "c:" + id.slice(4);
            v.ids.push(cid);
            return {
              a: r.label,
              mk: mk1,
              h1: true,
              n1: false,
              x1: go1(id, mn, "Change in " + r.label + "."),
              x2: go1(cid, r.after || "Not known", "Cash at the end of " + r.label + "."),
            };
          });
          if (g.total) {
            const id = { val: "val-post", run: "run-close", down: "down-close" }[g.sec];
            v.ids.push(id);
            v.tot = true;
            v.totL = g.total.label + (g.total.marks.length ? " " + g.total.marks.map((q) => "[" + q + "]").join(" ") : "");
            v.t = go1(id, g.total.amount, g.total.label + ".");
          }
        }
        return v;
      });
    const pi = Math.min(s.pg, view.length - 1),
      pg = view[pi];
    // trace
    const RS = (rev) =>
        rev === "REV-0118"
          ? "REV-0118, approved by M. Haddad" + (obs ? ", for the earlier inputs" : "")
          : "REV-0131, " + n0 + " approvals. Not approved.",
      FPR = (rev, g) =>
        rev === "REV-0118"
          ? [["Bundle digest reviewed in REV-0118", R52.short(g || R52.D1)]].concat(
              obs ? [["Bundle digest now", R52.short(R52.D2) + ". This amount was calculated from the earlier inputs."]] : [],
            )
          : [["Output digest of RUN-2292", R52.short(R52.DDIG) + ", demo"]],
      SCP = (rev) =>
        "Review scope: " +
        (rev === "REV-0118"
          ? R52.REV118.scope
          : "board cash section only." +
            (R52.needsOwn("down", P.audience) ? " This " + R52.USE[P.audience] + " needs its own review." : ""));
    const T = ((id) => {
      const at = view.findIndex((v) => v.ids.includes(id));
      if (at < 0) return null;
      const F = D.figures;
      if (id[0] === "S") {
        const c = D.claims.find((x) => x.id === id);
        return {
          t: "a sentence",
          v: c.text,
          l: c.vals
            .map((v) => ({
              k: v.what,
              v:
                v.source === null
                  ? c.why + ". " + v.from + " gives no total, so nothing is stated."
                  : c.why
                    ? v.from + " shows " + v.source + ". The sentence does not state it."
                    : "The sentence says " + v.said + ". " + v.from + " shows " + v.source + ". " + (v.ok ? "Same." : "Not the same."),
            }))
            .concat(kv([["Review", RS(R52.SRC[c.sec].rev)]].concat(FPR(R52.SRC[c.sec].rev)))),
          c: c.caveats.concat(SCP(R52.SRC[c.sec].rev)),
          at,
        };
      }
      if (id.slice(0, 2) === "x:") {
        const w = id === "x:run-cross",
          f = P.facts.find((x) => x.id === id.slice(2)),
          b = w ? R52.crossing : R52.below0,
          a = (w ? R52.runway : R52.downside)[b.i - 1];
        return {
          t: f.label.toLowerCase(),
          v: R52.day(f.value),
          l: kv(
            [
              ["Source", f.run + ", month-end cash"],
              ["Rule", w ? "The first month-end strictly below the USD 1,000,000.00 minimum" : "The first month-end strictly below zero"],
              ["Month before", a.label + ": " + US(a.cash)],
              ["That month", b.label + ": " + US(b.cash)],
              ["Review", RS(w ? "REV-0118" : "REV-0131")],
            ].concat(FPR(w ? "REV-0118" : "REV-0131")),
          ),
          c: (D.claims.find((c) => c.sec === (w ? "run" : "down")) || { caveats: [] }).caveats,
          at,
        };
      }
      if (id.slice(0, 2) === "c:") {
        const n = Number(id.slice(2)),
          ps = ["run-open"].concat(Array.from({ length: n }, (_, i) => "run-" + (i + 1))),
          gap = ps.some((q) => F[q].minor === null),
          v = secOf("run").rows[n].after,
          f = F["run-" + n];
        return {
          t: "cash at the end of " + f.label,
          v: v === null ? "Not known" : US(v),
          l: kv(
            [
              ["Source", "RUN-2302, month-end cash"],
              ["Units", "USD, two decimals"],
              ["Formula", "opening cash + " + n + " monthly " + (n === 1 ? "change" : "changes")],
              [
                "Adds up",
                gap
                  ? "Cannot be checked: the change for Nov 2028 is missing"
                  : ps.length + " parts add up to " + US(ps.reduce((a, q) => a + F[q].minor, 0)),
              ],
              ["Review", RS("REV-0118")],
            ].concat(FPR("REV-0118", f.digest)),
          ),
          c: f.caveats.concat(F["run-open"].caveats),
          at,
        };
      }
      const r = R52.trace(D, id),
        f = F[id],
        x = secOf(f.sec),
        tot = id.endsWith("-post") || id.endsWith("-close"),
        inc = tot && x.total === null;
      return {
        t: r.label
          .replace(/^Closing/, "closing")
          .replace(/^Post/, "post")
          .replace(/^Pre/, "pre")
          .replace(/^Opening/, "opening"),
        v: inc
          ? "Incomplete: " +
            D.issues
              .filter((i) => i.sec === f.sec && /currency|incomplete/.test(i.code))
              .map((i) => i.text)
              .join(" ")
          : r.value,
        l: kv(
          [
            [
              "Source",
              f.run +
                ", " +
                (/^run-\d/.test(id)
                  ? "change in cash, " + f.label
                  : id === "val-inv"
                    ? "new investment"
                    : f.label.toLowerCase().replace("dec", "Dec")),
            ],
            ["Units", f.currency + ", two decimals"],
            ["Formula", f.formula],
          ].concat(
            r.parts
              ? [
                  [
                    "Adds up",
                    r.partsAdd === null
                      ? "Cannot be checked: " + (f.sec === "val" ? "one part is in another currency" : "one part is missing")
                      : r.parts + " parts add up to " + US(r.partsAdd),
                  ],
                ]
              : [],
            id === "down-close"
              ? [["Whole dollars", US(Math.round(f.minor / 100) * 100).replace(".00", "") + " on pages that round. It is the same value."]]
              : [],
            [["Review", RS(f.review)]],
            FPR(f.review, f.digest),
          ),
        ),
        c: f.caveats.concat(SCP(f.review)),
        at,
      };
    })(s.tr);
    const toDoc = (o) => set(Object.assign({ pg: 0 }, o));
    // versions and check
    const cv = seen.find((v) => v.pkg.version === s.cv) || seen[seen.length - 1],
      ck = s.ck && s.ck.v === cv.pkg.version ? s.ck : null;
    const CR = ck
      ? (() => {
          const k = ck.k,
            pk = cv.pkg,
            n = pk.version;
          let f = R52.tamper(pk, k === "chart2" ? "chart" : k);
          if (k === "chart2")
            f = f.map((x) =>
              x.path !== "manifest.json"
                ? x
                : {
                    path: x.path,
                    text: canon(
                      Object.assign(JSON.parse(x.text), {
                        files: JSON.parse(x.text).files.map((e) => ({
                          path: e.path,
                          fingerprint: R52.fp(f.find((q) => q.path === e.path).text),
                        })),
                      }),
                    ),
                  },
            );
          if (k === "dup") f = f.concat(f.find((x) => x.path === "tables.csv"));
          const res = R52.verify(f, { id: pk.id, audience: k === "aud" ? "board" : pk.audience }),
            oth = vs.find((v) => v !== cv && v.ap),
            noO = k === "oldap" && !oth,
            ap = k === "oldap" && oth ? oth.ap : cv.ap,
            as = R52.approvalState(pk, ap, k === "inputs" ? "inputs" : s.cond),
            pr = res.map(R52.SAY);
          if (as === "other_version") pr.push("This approval names version " + ap.version + ". It does not cover version " + n + ".");
          if (as === "obsolete")
            pr.push(
              "The approval is out of date: the source inputs changed after it. The version stays readable, but it may not be used as current.",
            );
          const gm = f.find((x) => x.path === "manifest.json"),
            NC = {
              t:
                "Unchanged does not mean correct." +
                wrongIn(cv.d)
                  .map((v) => " One sentence in this version still says " + v.said + ", while " + v.from + " shows " + v.source + ".")
                  .join(""),
              c: wrongIn(cv.d).length ? "var(--wa)" : "var(--ok)",
            };
          return {
            bad: pr.length > 0,
            l: pr.length
              ? pr.map((t) => ({ t, c: "var(--bad)" })).concat(res.length || !wrongIn(cv.d).length ? [] : [NC])
              : [
                  {
                    t: noO
                      ? "Only one approved version exists, so there is no other approval to try."
                      : k === "inputs" && !cv.ap
                        ? "This version has no approval" + (cv === pend && !noAp ? " yet" : "") + ", so there is none to go out of date."
                        : "Every file matches the contents list recorded when the version was saved.",
                    c: "var(--ok)",
                  },
                  NC,
                ],
            d: kv([
              ["Recorded", pk.id],
              ["Found", gm ? R52.fp(gm.text) : "none"],
              [
                "Approval",
                as === "none"
                  ? cv !== pend
                    ? "None. A later version replaced it."
                    : noAp
                      ? "None. It cannot be approved, because the source inputs changed after it was saved."
                      : "None yet"
                  : ap.by + ", " + ap.at + ", version " + ap.version,
              ],
            ]),
            n,
            cf: (() => {
              const rl = JSON.parse(pk.files.find((x) => x.path === "manifest.json").text).files.concat({
                path: "manifest.json",
                fingerprint: pk.id,
              });
              return rl
                .map((e) => {
                  const g = f.filter((x) => x.path === e.path),
                    z = g.length ? R52.fp(g[0].text) : "none";
                  return {
                    a: FN[e.path],
                    b: e.fingerprint,
                    c: z + (g.length > 1 ? ", " + g.length + " files" : ""),
                    d: !g.length ? "Missing" : g.length > 1 ? "More than one" : z === e.fingerprint ? "Same" : "Changed",
                  };
                })
                .concat(
                  f
                    .filter((x) => !rl.some((e) => e.path === x.path))
                    .map((x) => ({ a: x.path, b: "none", c: R52.fp(x.text), d: "Not in the list" })),
                );
            })(),
          };
        })()
      : null;
    const FL = {
        none: "No fault",
        round: "Pages in whole dollars",
        sign: "Table file loses minus signs",
        date: "Wrong date on a page",
        scope: "Left-out section not printed",
      },
      rec = R52.reconcile(P, s.flt, per),
      rb = rec.filter((r) => !r.ok).length,
      rr = R52.reconcile(P, "none", per).filter((r) => !r.ok).length,
      rf = rb - rr,
      wS = wrongIn(D)[0];
    const TF = R52.parseCsv(R52.csv(P, s.flt)),
      TS = TF.slice(1).filter(
        (r, i, a) => r.row !== "figure" || a.findIndex((q) => q.section === r.section) >= i - (r.section === "run" ? 3 : 1),
      );
    const lbE = R52.okLabel(s.lb.trimEnd()) ? "" : "Enter 1 to 500 characters, with no hidden characters.";
    const w = R52.whatIf(s.wi),
      cS = w.conds[0];
    const KD = pv ? curr.d.projection : same ? OP(last.pkg) : DP,
      kS = (id) => KD.sections.find((x) => x.id === id),
      nIn = KD.sections.length,
      nAll = nIn + KD.excluded.length,
      nB = pv || same ? 0 : new Set(d.issues.filter((i) => i.sec && KD.sections.some((x) => x.id === i.sec)).map((i) => i.sec)).size;
    const kT = (id, src) => {
      const x = kS(id),
        i = pv || same ? null : d.issues.find((q) => q.sec === id);
      return [
        x.total === null ? "Incomplete" : US(x.total),
        x.total === null
          ? i.text
          : src + (obs ? ", from the earlier inputs. The approval does not cover the change." : ", reviewed in REV-0118"),
      ];
    };
    const kv3 = kT("val", "RUN-2301"),
      kv4 = kT("run", "RUN-2302");
    const mAt = (a) => (s.mm && s.mm.at === a ? s.mm.t : "");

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
        noP: ["denied", "loading"].includes(s.tab),
        err: s.err,
        mt: s.mt,
        hasR: !s.mt,
        ppd: base.narrow ? "14px 4px" : "18px 16px",
        nfs: base.narrow ? "12px" : "13px",
        resP: () => {
          set(Object.assign({ wf: false }, START()));
          foc("ans");
        },
        ldR: () => {
          chg("Loaded the demo runs.", { mt: false });
          foc("ans");
        },
        pv,
        dV: !pv,
        aT,
        db: bnd(
          LS === "no" || LS === "save" ? "Draft, private" : stOf(last),
          LS === "no" || LS === "save" ? "Open draft: " : "Version " + lv + ": ",
        ),
        hasI: iss.length > 0,
        isH:
          same && !obs
            ? "Version " + lv + " is not affected. If the report were built again now, this would block it:"
            : same
              ? "What changed:"
              : "What is missing:",
        iss: iss.map((i) => ({
          t:
            secT(i) +
            " " +
            i.who +
            (i.code === "run_pending"
              ? " Condition CND-01 is " +
                wn.conds[0].state +
                ": " +
                wn.conds[0].text.replace(/^A/, "a") +
                ". T. Weber asked for changes: the 2% growth has no documented basis."
              : ""),
        })),
        mis: s.cond === "missing",
        retry: () => {
          if (mine("A", 1)) {
            chg(RL + " loaded the Nov 2028 value again (simulated).", { cond: "none", ck: null });
            foc("ans");
          }
        },
        stand,
        k1l: pv ? "Approved issue" : same ? "Version " + lv : "Open draft",
        k1: pv
          ? "Version " + curr.pkg.version
          : { no: "Blocked", save: "Ready to save", wait: "Waiting", stop: "Blocked", old: "Out of date", ok: "Approved" }[LS],
        k1s: pv
          ? stOf(curr)
          : {
              no:
                iss.length > 1
                  ? iss.length + " problems to settle"
                  : !one
                    ? ""
                    : one.sec.length
                      ? one.sec.join(" and ") + " cannot be released yet"
                      : "The correction reason needs attention",
              save: "As version " + nv,
              wait: "For M. Haddad to approve",
              stop: "The inputs changed after saving",
              old: "The inputs changed after approval",
              ok: "By " + (last.ap ? last.ap.by + ", " + last.ap.at : "") + ". Not sent",
            }[LS],
        k2: nIn + " of " + nAll,
        k2s: nB
          ? nB + (nB === 1 ? " of them is" : " of them are") + " blocked"
          : KD.excluded.length
            ? KD.excluded.map((e) => e.title).join(", ") + " left out, with a reason"
            : "All rest on approved runs",
        k3: kv3[0],
        k3s: kv3[1],
        k4: kv4[0],
        k4s: kv4[1],
        who: WH,
        setWho: (e) => {
          const v = e.target.value;
          if (v !== WH) set({ who: v, mm: null, err: {}, ar: "", why: s.rs || R52.WHY });
        },
        dIn: s.down === "in",
        dOut: s.down === "out",
        rs: s.rs,
        why: s.why,
        setWhy: (e) => set({ why: e.target.value, err: {}, mm: null }),
        goOut: () => {
          const t = s.why.trim().replace(/\s+/g, " ");
          if (!mine("A", 1)) return;
          if (!R52.okLabel(t)) {
            set({
              err: {
                why: t
                  ? "Use up to 500 characters, with no hidden characters."
                  : "Enter a reason. It is printed in the memo, so that the section does not disappear silently.",
              },
              mm: null,
            });
            foc("why");
            return;
          }
          chg(RL + " left the downside out. Reason: “" + t + "”", {
            down: "out",
            rs: t,
            why: t,
            mm: { at: "A", t: "The downside is left out, and the reason is printed on page 1. The named approver is now M. Haddad." },
          });
          foc("mA");
        },
        goIn: () => {
          if (!mine("A", 1)) return;
          chg(RL + " put the downside back in.", {
            down: "in",
            mm: {
              at: "A",
              t: "The downside is back in the draft. It blocks the memo, because REV-0131 is not approved and does not cover this memo.",
            },
          });
          foc("mA");
        },
        minT: base.narrow ? "Minimum, dashed line" : "Minimum 1,000,000.00, dashed line",
        canS: !same,
        svB: !same && iss.every((i) => i.code === "correction_reason_missing"),
        cfm,
        cfmGo: () => {
          if (!mine("A", 1)) return;
          chg(RL + " kept the correction reason for version " + curr.pkg.version + ".", {
            corrV: curr.pkg.version,
            mm: { at: "A", t: "The correction reason now applies to version " + curr.pkg.version + "." },
          });
          foc("mA");
        },
        nv,
        cv0: curr.pkg.version,
        corT: "What it corrects in version " + curr.pkg.version,
        corr: s.corr,
        setCorr: (e) => {
          if (mine("A")) {
            const c = e.target.value.trim();
            set({ corr: e.target.value, corrV: c && !R52.okLabel(c) ? s.corrV : curr.pkg.version, mm: null, err: {} });
          }
        },
        eCorr: same
          ? ""
          : !s.corr.trim()
            ? "Say what was wrong in version " + curr.pkg.version + ", or what is different now."
            : !R52.okLabel(s.corr.trim())
              ? "Use up to 500 characters, with no hidden characters." +
                (oldBad
                  ? " The earlier reason was about version " + s.corrV + ". Version " + curr.pkg.version + " is the approved one now."
                  : "")
              : cfm
                ? "You wrote this about version " +
                  s.corrV +
                  ". Version " +
                  curr.pkg.version +
                  " is the approved one now. Keep the text or change it."
                : "",
        svN: iss.some((i) => i.code !== "correction_reason_missing")
          ? "Not possible yet. Settle what is listed above first."
          : iss.length
            ? "Not possible yet. Settle the message above first."
            : "A saved version cannot be edited. Only R. Lindqvist can save it.",
        save: () => {
          const r = R52.maySave(WH, d, vs);
          if (!r.ok) {
            refuse("A", r.text, 1);
            return;
          }
          const pkg = R52.seal(DP, { version: nv, by: WH, at: TD }, 10);
          chg(WH + " saved version " + nv + " (simulated).", {
            vs: [...vs, { pkg, ap: null, d }],
            doc: String(nv),
            aud: IC,
            pg: 0,
            cv: nv,
            ck: null,
            ckk: "none",
            mm: { at: "A", t: "Version " + nv + " is saved, on this page only. It is not approved or sent. M. Haddad decides next." },
          });
          foc("mA");
        },
        apN: noAp
          ? "Version " +
            lv +
            " cannot be approved, because the source inputs changed after it was saved. M. Haddad reviews the changed pair, then R. Lindqvist saves a new version."
          : "Named approver: M. Haddad. An approval covers this exact version for the investment committee, and nothing else. To refuse it, leave it unapproved; R. Lindqvist then saves a later version.",
        pend: !!pend,
        pn: lv,
        ar: s.ar,
        setAr: (e) => set({ ar: e.target.value, err: {}, mm: null }),
        appr: () => {
          if (!pend) return;
          const t = s.ar.trim().replace(/\s+/g, " "),
            r = R52.mayApprove(WH, pend.pkg, pend.ap, t, s.cond, lv);
          if (r.code === "reason_missing" || (r.ok && !R52.okLabel(t))) {
            set({ err: { ar: r.ok ? "Use up to 500 characters, with no hidden characters." : r.text }, mm: null });
            foc("ar");
            return;
          }
          if (!r.ok) {
            refuse("A", r.text, 1);
            return;
          }
          const keep = !same && !!s.corr.trim(),
            more = same
              ? ""
              : " The open draft now corrects version " +
                lv +
                ", so R. Lindqvist must " +
                (keep
                  ? (R52.okLabel(s.corr.trim()) ? "confirm" : "shorten or correct") + " its correction reason."
                  : "enter a new correction reason.");
          chg(WH + " approved version " + lv + " (simulated). Reason: “" + t + "”" + more, {
            vs: vs.map((v) => (v === pend ? Object.assign({}, v, { ap: R52.approval(v.pkg, WH, TD, t) }) : v)),
            ar: "",
            corr: keep ? s.corr : "",
            corrL: keep ? s.corrL : "",
            corrV: keep ? s.corrV : lv,
            ck: null,
            mm: {
              at: "A",
              t:
                "Version " +
                lv +
                " is approved as a corrected issue. Version " +
                curr.pkg.version +
                " stays readable and is marked as replaced. Nothing was sent." +
                more,
            },
          });
          foc("mA");
        },
        mA: mAt("A"),
        mC: mAt("C"),
        mF: mAt("F"),
        wiS: s.wio ? "Hide" : "Show",
        wiX: s.wio ? "true" : "false",
        wiO: s.wio,
        wiF: () => set({ wio: !s.wio }),
        wis: Object.keys(R52.WHATIF).map((k) => ch(s.wi === k, R52.WHATIF[k].t, () => set({ wi: k }))),
        wiT:
          (w.hypothetical ? "In this what-if: " : "Today: ") +
          (w.allowed
            ? "REV-0131 is approved for the board cash section. The downside is still blocked, because this memo needs its own review."
            : {
                pending: "the downside is blocked. RUN-2292 has " + w.approvals.length + " of " + w.need + " approvals.",
                conditions_open:
                  "still blocked. RUN-2292 has " + w.approvals.length + " of " + w.need + " approvals, but the bridge has not closed.",
                reassessment_required: "still blocked. The reviewers of REV-0131 must decide again.",
              }[w.status]),
        wiD:
          "Condition CND-01, set by " +
          cS.setBy +
          ": " +
          cS.text.replace(/^A/, "a") +
          ". " +
          {
            open: "It is open.",
            met: "It is met.",
            reassess: "The bridge did not close as agreed.",
            expired: "The date has passed without it.",
          }[cS.state] +
          " T. Weber asked for changes: the 2% growth has no documented basis. That request is printed with the section in every case.",
        auds: Object.keys(R52.AUD).map((k) => ch(aud === k, R52.AUD[k], () => toDoc({ aud: k, doc: "draft" }))),
        docs: (pv ? [] : [ch(!dv && aud === IC, "Open draft", () => toDoc({ aud: IC, doc: "draft" }))]).concat(
          seen.map((v) => ch(dv === v, "Version " + v.pkg.version, () => toDoc({ aud: IC, doc: String(v.pkg.version) }))),
        ),
        dN: dv
          ? "You are reading version " +
            dv.pkg.version +
            " as it was saved on " +
            dv.pkg.savedAt +
            ". " +
            (s.per !== "10" ? "It was saved with 10 rows on a page; your choice changes only this view." : "Later changes do not touch it.")
          : aud === IC
            ? same && as0
              ? "The open draft has the same content as version " + lv + "."
              : same
                ? "This is the report as it would be if it were built again now. Version " + lv + " itself is not changed."
                : "You are reading the open draft. It can still change."
            : "RPT-0042 is a committee memo. A report for another audience needs its own number and its own approval, so this is a preview only and cannot be saved here.",
        pg,
        pb: bnd(docSt, "", 1),
        pgT: "Page " + pg.no + " of " + pg.of + (pi === 0 ? ", the first page" : pi === view.length - 1 ? ", the last page" : ""),
        pPrev: () => {
          if (pi > 0) set({ pg: pi - 1 });
        },
        pNext: () => {
          if (pi < view.length - 1) set({ pg: pi + 1 });
        },
        per: s.per,
        setPer: (e) => set({ per: e.target.value, pg: 0 }),
        trOk: !!T,
        trNo: !T,
        trT: T ? T.t + ", in " + docN : "nothing chosen",
        trV: T ? T.v : "",
        trL: T ? T.l : [],
        trHC: !!T && T.c.length > 0,
        trC: LT(T ? T.c : []),
        trB: () => {
          if (T) {
            set({ pg: T.at });
            foc("f-" + s.tr);
          }
        },
        secs: DP.sections
          .map((x) => {
            const b = [...new Set(d.issues.filter((i) => i.sec === x.id).map((i) => i.text))].join(" ");
            return {
              a: x.title,
              b: x.run + ", " + x.review,
              c: b ? "Included, but blocked. " + b : "Included",
              d: x.total === null ? "Incomplete" : amt(x.total),
            };
          })
          .concat(
            DP.excluded.map((x) => ({ a: x.title, b: x.run + ", " + R52.SRC[x.id].rev, c: "Left out. " + x.reason, d: "Not in the memo" })),
          ),
        docN,
        df: kv([
          ["Status", dv ? docSt : aud === IC ? "Draft, private to the people working on it" : docSt],
          ["Organisation", P.institution + ", " + P.entity],
          ["Project", "PRJ-014, Atlas Runway Plan"],
          ["Audience", R52.AUD[P.audience]],
          ["Period", R52.day(P.periodFrom) + " to " + R52.day(P.periodTo)],
          ["Known up to", R52.day(P.cutoff)],
          ["Currency", "USD, two decimals. Nothing is converted."],
          ["Runs included", P.sections.map((x) => x.run).join(", ")],
          ["Prepared by", P.preparedBy],
          [
            "Named approver",
            P.approver +
              (P.approver === "K. Osei"
                ? ". M. Haddad prepared the downside inputs, so they are not independent here."
                : ". They reviewed the pair and did not prepare this report."),
          ],
          ["Corrects", P.corrects ? "Version " + P.corrects.version : "Nothing"],
        ]),
        tpl: s.tpl,
        setTpl: (e) => {
          const v = e.target.value;
          if (v === s.tpl || !mine("C")) return;
          chg(RL + " changed the template of the open draft to " + v + ".", {
            tpl: v,
            mm: { at: "C", t: "The open draft now uses " + v + ". Saved versions keep the template and content they were saved with." },
          });
        },
        tpls:
          "Templates: " +
          ["IC-r2", "BC-r1", "RR-r1"]
            .map(
              (k) =>
                R52.AUD[R52.TPL[k].audience].toLowerCase() +
                " (" +
                R52.TPL[k].sections.map((x) => R52.TITLE[x].toLowerCase()).join(", ") +
                ")",
            )
            .join("; ") +
          ". Choose an audience above to preview one.",
        vl: seen.map((v) => ({
          n: v.pkg.version,
          b: bnd(stOf(v), "Version " + v.pkg.version + ": "),
          p:
            "Saved " +
            v.pkg.savedAt +
            " by " +
            v.pkg.savedBy +
            ", template " +
            OP(v.pkg).template +
            ". " +
            (v.ap ? "Approved " + v.ap.at + " by " + v.ap.by + ": “" + v.ap.reason + "”" : "Not approved.") +
            " " +
            OP(v.pkg)
              .excluded.map((e) => e.title + " left out: “" + e.reason + "”")
              .join(" "),
          c: OP(v.pkg).corrects
            ? "Corrects version " + OP(v.pkg).corrects.version + ": " + OP(v.pkg).corrects.reason
            : v.pkg.version === 1
              ? "Known error: one sentence says Nov 2028. Its own table and chart show Oct 2028."
              : "",
          f: v.pkg.id,
          read: () => {
            toDoc({ aud: IC, doc: String(v.pkg.version) });
            foc("pgH");
          },
        })),
        cvs: seen.map((v) => ch(v === cv, "Version " + v.pkg.version, () => set({ cv: v.pkg.version, ck: null }))),
        cvN: cv.pkg.version,
        ckk: s.ckk,
        setCkk: (e) => set({ ckk: e.target.value, ck: null }),
        ckGo: () => {
          const n = cv.pkg.version;
          set({
            cv: n,
            ck: { v: n, k: s.ckk },
            log: lg(
              WH +
                " reopened version " +
                n +
                ". Change tried: " +
                {
                  none: "none",
                  byte: "one digit",
                  chart: "swapped chart",
                  chart2: "swapped chart and contents list",
                  manifest: "contents list",
                  missing: "file removed",
                  extra: "extra file",
                  dup: "file twice",
                  aud: "another audience",
                  oldap: "approval of another version",
                  inputs: "inputs changed after approval",
                }[s.ckk] +
                ".",
            ),
          });
          foc("ckR");
        },
        ckO: !!CR,
        ckC: CR && CR.bad ? "var(--bad)" : CR && wrongIn(cv.d).length ? "var(--wa)" : "var(--ok)",
        cf: CR ? CR.cf : [],
        cfO: s.cfo,
        cfX: s.cfo ? "true" : "false",
        cfF: () => set({ cfo: !s.cfo }),
        cfB: s.cfo ? "Hide the contents list" : "Show the contents list, file by file",
        ckT: CR ? (CR.bad ? "Do not rely on this copy of version " + CR.n + "." : "Version " + CR.n + " is unchanged.") : "",
        ckL: CR ? CR.l : [],
        ckD: CR ? CR.d : [],
        ckE:
          CR && CR.bad
            ? "The problem is reported, not repaired. The saved version itself is kept as it was."
            : "The check covers the report data, table file, pages, chart and contents list, on this page only.",
        rcT:
          (rb
            ? "No. " +
              rb +
              " of " +
              rec.length +
              " checks " +
              (rb === 1 ? "does" : "do") +
              " not agree." +
              (wS ? " One sentence says " + wS.said + ", and " + wS.from + " shows " + wS.source + "." : "")
            : "Yes. All " + rec.length + " checks agree.") +
          (s.flt === "none"
            ? ""
            : rf
              ? rr
                ? " " + rf + (rf === 1 ? " of them comes" : " of them come") + " from the test fault, not the real output."
                : " This is a test fault, not the real output."
              : " This fault changes nothing here, because nothing is left out of this document."),
        rcC: "Checks on " + docN + (s.flt === "none" ? "" : ". Test fault: " + FL[s.flt].toLowerCase()),
        rcO: s.rco || rb > 0,
        rcP: s.rco ? "true" : "false",
        rcF: () => set({ rco: !s.rco }),
        rcB: s.rco ? (rb ? "Show only the checks that fail" : "Hide the " + rec.length + " checks") : "Show all " + rec.length + " checks",
        rc: rec.filter((r) => s.rco || !r.ok).map((r) => ({ n: r.n, j: r.j, c: r.c, g: r.g, r: r.ok ? "Agrees" : "Does not agree" })),
        flt: Object.keys(FL).map((k) => ch(s.flt === k, FL[k], () => set({ flt: k }))),
        tfO: s.tfo,
        tfX: s.tfo ? "true" : "false",
        tfF: () => set({ tfo: !s.tfo }),
        tfB: s.tfo ? "Hide the table file" : "Show rows of the table file",
        tfC:
          "Table file of " +
          docN +
          ", " +
          TS.length +
          " of " +
          (TF.length - 1) +
          " rows" +
          (s.flt === "none" ? "" : ". Test fault: " + FL[s.flt].toLowerCase()),
        tf: TS.map((r) => ({
          a: R52.TITLE[r.section]
            ? R52.TITLE[r.section] + ": " + (r.row === "excluded" ? "left out" : r.row === "total" ? "total, " + r.label : r.label)
            : r.label,
          b: r.amount === "" ? "No amount" : r.currency + " " + amt(R52.readAmt(r.amount)),
          c: /^\d{4}-/.test(r.status) ? R52.day(r.status) : r.status[0].toUpperCase() + r.status.slice(1),
          d: r.run_digest
            ? R52.short(r.run_digest) + (r.section === "down" ? ", output of RUN-2292" : ", reviewed in REV-0118")
            : /^RUN/.test(r.source_field)
              ? r.source_field
              : r.row === "total"
                ? "Sum of its rows"
                : "none",
        })),
        lb: s.lb,
        setLb: (e) => {
          if (mine("F")) set({ lb: e.target.value, mm: null });
        },
        eLb: lbE,
        lbC: lbE ? "Nothing until the label is valid" : R52.cell(s.lb.trimEnd()),
        lbN:
          !lbE && /^\s*[=+\-@]/.test(s.lb)
            ? "The added apostrophe makes a spreadsheet show this as text and not run it as a formula."
            : "Text that starts with =, +, - or @ gets an apostrophe, so a spreadsheet does not run it. Amounts stay numbers.",
        endT: () => {
          const L = s.lb.trimEnd(),
            c = s.corr.trim(),
            l = [];
          if (!lbE && L !== s.lbL)
            l.push(RL + " changed the investment row label to “" + L.slice(0, 60) + (L.length > 60 ? "…" : "") + "”.");
          if (c && c !== s.corrL) l.push(RL + " changed the correction reason.");
          if (l.length) set({ log: [...(s.log || []), ...LT(l)], lbL: lbE ? s.lbL : L, corrL: c || s.corrL });
        },
        cond: s.cond,
        setCond: (e) => {
          const v = e.target.value;
          if (v !== s.cond)
            chg(
              "Demo condition changed: " +
                {
                  none: "sources as recorded",
                  inputs: "Series B dilution 25%",
                  cad: "investment in CAD",
                  missing: "Nov 2028 value missing",
                }[v] +
                ".",
              { cond: v, ck: null },
            );
        },
        cdN: {
          none: "",
          pv: "The approved issue is not affected. It keeps the values it was saved with.",
          inputs:
            "RUN-2301 and RUN-2302 stay as approved. The changed inputs need a new review, which is not on this page. Choose “as recorded” to go back.",
          cad: "The report never converts. R. Lindqvist would have to supply a USD run, which is not on this page. Choose “as recorded” to go back.",
          missing: "R. Lindqvist can load the value again in the first card.",
        }[pv && s.cond !== "inputs" && s.cond !== "none" ? "pv" : s.cond],
        back: {
          next: this.back({ who: "M. Haddad", down: "out", rs: R52.WHY, vs: [VER1, VER2], doc: "2", cv: 2 }, "ar"),
          empty: this.back({ mt: true }, "ansE"),
          denied: this.back({ who: "J. Park", doc: "1" }, "ans"),
          stale: this.back({ down: "out", rs: R52.WHY, cond: "inputs" }, "ans"),
          rec: this.back({ down: "out", rs: R52.WHY, cond: "missing", pg: 5 }, "ans"),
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
