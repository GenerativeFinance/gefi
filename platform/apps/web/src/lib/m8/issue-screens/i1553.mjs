// #1553 Recipient-specific report copy and revocation: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const NOW = "2026-12-15T11:00:00Z";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  dayText = (d) => Number(d.slice(8, 10)) + " " + MON[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4);
const PEOPLE = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", KO: "K. Osei", JP: "J. Park", SB: "S. Brandt" };
const W_END = [
  "2027-01-10",
  "2027-01-17",
  "2027-01-24",
  "2027-01-31",
  "2027-02-07",
  "2027-02-14",
  "2027-02-21",
  "2027-02-28",
  "2027-03-07",
  "2027-03-14",
  "2027-03-21",
  "2027-03-28",
  "2027-04-04",
];
const CLOSES = {
  1: [
    536000000, 536000000, 542000000, 508960000, 509360000, 492760000, 499840000, 482297600, 482297600, 494297600, 490522400, 490522400,
    456055456,
  ],
  2: [
    536750000, 536750000, 539750000, 506710000, 507110000, 490510000, 497590000, 481297600, 481297600, 493297600, 489522400, 489522400,
    455055456,
  ],
};
const OPEN = { 1: 536000000, 2: 536750000 },
  RESTRICTED_CASH = 4000000,
  RECEIPTS = { 1: 57304800, 2: 55554800 };
const REPORT = {
  1: { id: "RPT-0044", v: 1, run: "RUN-2325", review: "REV-0134", known: "27 Nov 2026" },
  2: { id: "RPT-0044", v: 2, run: "RUN-2326", review: "REV-0135", known: "14 Dec 2026" },
};
const CAVEAT = "These figures include no new funding.";
const BRIDGE = "A bridge of USD 750,000, to close by 31 Jan 2027, is a condition in a separate review (REV-0131) that is not finished.";
const addNote = (c, note) => {
  if (c.refused) return c;
  const projection = { ...c.projection, note };
  return { ...c, projection, digest: fingerprint({ projection, policy: c.policy }) };
};
function purposeLeak(x) {
  const t = String(x || "")
      .normalize("NFKC")
      .replace(/[\p{Cf}\ufe0f]/gu, ""),
    say = (m, k) => {
      if (!m) return "";
      const w = m[0].trim().replace(/[.,]+$/, "");
      return "“" + (w.length > 40 ? w.slice(0, 40) + "…" : w) + "” looks like " + k + ".";
    },
    NM = "a protected name",
    PN = "a payment number",
    AM = "an amount";
  const W = "(?:order|ticket|case|request|project|reference|ref|number|no|nr|id)s?",
    PAY = "(?<![a-z])pay(?:ment)?s?(?:" + W + ")?(?![a-z])",
    CUR = "(?:USD|EUR|GBP|dollars?|euros?|pounds?|[$\u20ac\u00a3])",
    N = "\\d[\\d.,'\u2019]*";
  const name =
    /RESTRICTED\s*[-_][\w-]*|RESTRICTED\s+(PERSON|VENDOR)|(?<![a-z])(PERSON[\s_-]*F[\s_-]*\d|VENDOR[\s_-]*[A-D](?![a-z\d]))/i.exec(t);
  if (name) return say(name, NM);
  // a word ends where its letters end, so a digit or an underscore beside it changes nothing
  // the four payment numbers are refused everywhere with a zero, and beside any payment word without one; after "pay" or "payment" so is every other number that is not a year
  const pay =
    /(?<!\d)0+(129|208|226|331)(?!\d)/.exec(t) ||
    new RegExp(PAY + "[\\s_#:.,-]*(?:" + W + "(?![a-z])[\\s_#:.,-]*)*(?!(?:19|20)\\d\\d(?!\\d|[.,]\\d))\\d{3,}[\\d.,]*", "i").exec(t) ||
    /\bPAY[\s_#-]*(?!20[23]\d(?!\d))\d{3,}/i.exec(t) ||
    (new RegExp(PAY + "|payment", "i").test(t) ? /(?<!\d)(129|208|226|331)(?!\d)/.exec(t) : null);
  if (pay) return say(pay, PN);
  // every withheld or shown figure, with its cents and without, however it is grouped
  const sums = new Set(
      [1, 2].flatMap((v) =>
        figures(v).flatMap((f) => {
          const c = Math.abs(f.cents);
          return [c, Math.floor(c / 100), Math.round(c / 100)].filter((n) => n >= 1000).map(String);
        }),
      ),
    ),
    bare = (m) => m[0].replace(/\D/g, "").replace(/^0+/, "");
  const sum = [...t.matchAll(/\d+/g), ...t.matchAll(/\d(?:[\s.,'\u2019_\/\u00b7:-]{0,3}\d)*/g)].find((m) => sums.has(bare(m)));
  if (sum) return say(sum, AM);
  const cur = new RegExp(
    CUR + "\\s*[-\u2212]?\\s*(?!20[23]\\d\\b(?![.,]\\d))" + N + "|(?<!\\d)(?!20[23]\\d\\b(?![.,]\\d))" + N + "\\s*[km]?\\s*" + CUR,
    "i",
  ).exec(t.replace(/\b[QH][1-4]\b/gi, "~"));
  if (cur) return say(cur, AM);
  // ordinary numbers: dates, years, quarters, 10K, 401k, 3M, percentages, versions and sections
  const a = t
    .replace(/(?<![\d.,])\d{1,2}[./]\d{1,2}[./]20[23]\d(?![\d]|[.,]\d)/g, "~")
    .replace(/\b(20[23]\d|[QH][1-4])\b(?![.,]\d)/gi, "~")
    .replace(/(?<![\w.,-])(10-?K|401\(?k\)?|3M)(?![a-z\d])/gi, "~")
    .replace(/(?<![\d.,])\d{1,2}([.,]\d{1,2})?\s*%/g, "~")
    .replace(/\b(v|version|section|article|clause|phase|part)\s*\d{1,2}(\.\d{1,2})+(?![\d]|[.,]\d)/gi, "~");
  const big =
    /\d[\d.,]*(k|m)(?![a-z\d&])|\d[\d.,]*[\s_]*(mn|bn|thousand|million|billion)(?![a-z\d])|\d{1,3}([ ,.'\u2019]\d{3})+(?!\d)/i.exec(a) ||
    /\d[\d.,]*\s+[kKmM](?=\s*($|[,;:)!?]|\.\s*$|\s[a-z]))/.exec(a) ||
    /\d+\.\d+|\d{3,},\d{1,2}(?!\d)/.exec(a);
  if (big) return say(big, AM);
  // a longer number needs a word before it that says what it is; "order 4471, 4472 and 4473" is a list
  const known =
    /\b(order|ticket|case|request|project|reference|ref\.?|number|no\.?|ISO(\s*\/\s*IEC)?|IEC|IFRS|IAS|form|section)s?\s*#?\s*(\d+\s*(,\s*and|,|and|&|or|to|\/|-|\u2013)\s*#?)*$|#\s*$/i;
  return say(
    [...a.matchAll(/(?<![A-Za-z]-)(?<!\d)\d{4,}/g)].find((m) => !/^(19|20)\d\d$/.test(m[0]) && !known.test(a.slice(0, m.index))),
    AM,
  );
}
function figures(v) {
  const F = [],
    a = (id, label, cents, people, parts = [], caveat = "") => F.push({ id, label, cents, people, parts, caveat });
  const c = CLOSES[v],
    wk = c.map((x, i) => x - (i ? c[i - 1] : OPEN[v])),
    W = W_END.map((_, i) => "w" + (i + 1)),
    sum = (l) => l.reduce((s, x) => s + x, 0);
  a("open_cash", "Opening cash, 1 Jan 2027", OPEN[v] + RESTRICTED_CASH, 65);
  a("net_13w", "Net cash change, 13 weeks", sum(wk), 65, W, CAVEAT);
  a(
    "close_cash",
    "Closing cash, 4 Apr 2027",
    c[12] + RESTRICTED_CASH,
    65,
    [],
    "USD 40,000 of this cash is restricted and cannot be spent.",
  );
  a("receipts", "Customer receipts", RECEIPTS[v], 24);
  a("payroll", "Payroll", -36000000, 29, ["eng", "sales", "ops", "f1", "f2", "f3"]);
  a("suppliers", "Supplier and other payments", -101249344, 12, ["v1", "v2", "v3", "v4"]);
  a("eng", "Engineering", -16800000, 12);
  a("sales", "Sales", -8400000, 8);
  a("ops", "Operations", -6600000, 6);
  a("finance", "Finance", -4200000, 3, ["f1", "f2", "f3"]);
  a("f1", "RESTRICTED-PERSON-F1", -1500000, 1);
  a("f2", "RESTRICTED-PERSON-F2", -1400000, 1);
  a("f3", "RESTRICTED-PERSON-F3", -1300000, 1);
  a("v1", "RESTRICTED-VENDOR-A, PAY-0129", -33040000, 4);
  a("v2", "RESTRICTED-VENDOR-B, PAY-0208", -16200000, 1);
  a("v3", "RESTRICTED-VENDOR-C, PAY-0226", -17542400, 3);
  a("v4", "RESTRICTED-VENDOR-D, PAY-0331", -34466944, 4);
  wk.forEach((x, i) => a("w" + (i + 1), "Week ending " + dayText(W_END[i]), x, 65));
  return F;
}
const SECTIONS = [
  ["cash", "Cash position", ["open_cash", "net_13w", "close_cash"], false],
  ["category", "13-week cash by category", ["receipts", "payroll", "suppliers"], true],
  ["teams", "Payroll by team", ["eng", "sales", "ops", "finance"], false],
  ["people", "Payroll by person", ["f1", "f2", "f3"], false],
  ["vendors", "Vendor schedule", ["v1", "v2", "v3", "v4"], false],
  ["weeks", "Weekly detail", W_END.map((_, i) => "w" + (i + 1)), false],
];
const ALLOWED = ["open_cash", "net_13w", "close_cash", "receipts", "payroll", "suppliers", "eng", "sales"];
const POLICY = () => ({
  revision: "DSP-r2",
  recipient: "SB",
  audience: "investment_committee",
  purpose: "committee due diligence",
  expiresAt: "2027-01-15T17:00:00Z",
  allowed: [...ALLOWED],
  minimum: 5,
});
function whyWithheld(f, policy) {
  if (/^v/.test(f.id)) return "Vendor detail. The DS-031 terms forbid passing it on.";
  if (/^f\d/.test(f.id)) return "Pay of one person.";
  if (f.people < policy.minimum) return "Only " + f.people + " people. The smallest group that may be shown is " + policy.minimum + ".";
  if (f.id === "ops" && ["payroll", "eng", "sales"].every((i) => policy.allowed.includes(i)) && policy.minimum <= 8)
    return "Payroll less Engineering, Sales and Operations would give the Finance figure.";
  if (/^w/.test(f.id)) return "One week can equal one vendor payment.";
  return "Not listed in the policy.";
}
const EARLIER_POLICY = () => ({ ...POLICY(), revision: "DSP-r1", expiresAt: "2026-12-10T17:00:00Z", allowed: ALLOWED.slice(0, 6) }),
  EARLIER_LOG = [{ grant: "CPY-0005", at: "2026-12-04T09:00:00Z", outcome: "served" }];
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
function fingerprint(v) {
  const t = canon(v);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = (Math.imul(b, 33) + c) | 0;
  }
  const h = (x) => (x >>> 0).toString(16).padStart(8, "0");
  return h(a) + h(b);
}
const short = (d) => d.slice(0, 4) + "…" + d.slice(-4);
function report(v, approved) {
  const F = figures(v),
    by = new Map(F.map((f) => [f.id, f]));
  for (const f of F)
    if (f.parts.length && f.parts.reduce((s, p) => s + by.get(p).cents, 0) !== f.cents)
      return { refused: "component_sum_mismatch", what: f.id };
  return {
    ...REPORT[v],
    audience: "investment_committee",
    label: approved ? "REVIEWED" : "DRAFT",
    figures: F,
    sections: SECTIONS.map(([id, title, ids, showTotal]) => {
      const rows = ids.map((i) => by.get(i));
      return {
        id,
        title,
        rows,
        withheld: 0,
        showTotal,
        total: showTotal ? rows.reduce((s, f) => s + f.cents, 0) : null,
        totalStatus: showTotal ? "complete" : "not_shown",
      };
    }),
  };
}
function derivable(known, target) {
  const P = [],
    red = (r) => {
      r = [...r];
      for (const [c, p] of P) {
        if (r[c] === 0n) continue;
        const a = p[c],
          b = r[c];
        r = r.map((x, i) => x * a - p[i] * b);
      }
      return r;
    };
  for (const k of known) {
    const r = red(k),
      c = r.findIndex((x) => x !== 0n);
    if (c >= 0) P.push([c, r]);
  }
  return red(target).every((x) => x === 0n);
}
function prepareCopy(rep, policy, now = NOW) {
  if (rep.refused) return { refused: rep.refused };
  if (rep.label !== "REVIEWED") return { refused: "source_not_reviewed" };
  if (policy.audience !== rep.audience) return { refused: "audience_mismatch" };
  if (Date.parse(now) >= Date.parse(policy.expiresAt)) return { refused: "policy_expired" };
  const by = new Map(rep.figures.map((f) => [f.id, f])),
    ok = (id) => policy.allowed.includes(id) && by.get(id).people >= policy.minimum;
  const sections = rep.sections.map((s) => {
    const rows = s.rows.filter((f) => ok(f.id)),
      withheld = s.rows.length - rows.length,
      cut = withheld && s.totalStatus !== "not_shown";
    return {
      id: s.id,
      title: s.title,
      rows: rows.map((f) => ({ id: f.id, label: f.label, cents: f.cents, caveat: f.caveat, run: rep.run })),
      withheld,
      total: cut ? null : s.total,
      totalStatus: cut ? "withheld" : s.totalStatus,
    };
  });
  const leaves = rep.figures.filter((f) => !f.parts.length).map((f) => f.id),
    vec = (id) => {
      const p = by.get(id).parts,
        own = new Set(p.length ? p : [id]);
      return leaves.map((l) => (own.has(l) ? 1n : 0n));
    };
  const shown = rep.sections
      .flatMap((s) => s.rows.map((f) => f.id))
      .filter(ok)
      .map(vec),
    leak = rep.figures.filter((f) => !ok(f.id) && derivable(shown, vec(f.id))).map((f) => f.id);
  if (leak.length) return { refused: "withheld_value_derivable", leak }; // naming the figure is for the preparer only (DEMO)
  const projection = { report: rep.id, version: rep.v, run: rep.run, review: rep.review, label: rep.label, known: rep.known, sections };
  return {
    projection,
    policy: { ...policy, allowed: [...policy.allowed].sort() },
    digest: fingerprint({ projection, policy: { ...policy, allowed: [...policy.allowed].sort() } }),
  };
}
function widerLeaks(rep, c) {
  const by = new Map(rep.figures.map((f) => [f.id, f])),
    leaves = rep.figures.filter((f) => !f.parts.length).map((f) => f.id),
    V = (t) => {
      const o = {};
      for (const [id, k] of t) for (const l of by.get(id).parts.length ? by.get(id).parts : [id]) o[l] = (o[l] || 0) + k;
      return leaves.map((l) => BigInt(o[l] || 0));
    };
  const rel = [
      [
        ["net_13w", 1],
        ["receipts", -1],
        ["payroll", -1],
        ["suppliers", -1],
      ],
      [
        ["close_cash", 1],
        ["open_cash", -1],
        ["net_13w", -1],
      ],
      [
        ["w4", 1],
        ["v1", -1],
      ],
      [
        ["w8", 1],
        ["v3", -1],
      ],
      [
        ["w13", 1],
        ["v4", -1],
      ],
    ].map(V),
    ids = c.projection.sections.flatMap((s) => s.rows.map((r) => r.id)),
    known = [...rel, ...ids.map((i) => V([[i, 1]]))];
  return rep.figures.filter((f) => !ids.includes(f.id) && derivable(known, V([[f.id, 1]]))).map((f) => f.id);
}
const counts = (c) => ({
  shown: c.projection.sections.reduce((n, s) => n + s.rows.length, 0),
  withheld: c.projection.sections.reduce((n, s) => n + s.withheld, 0),
  full: c.projection.sections.filter((s) => !s.withheld).length,
  part: c.projection.sections.filter((s) => s.withheld && s.rows.length).length,
  none: c.projection.sections.filter((s) => !s.rows.length).length,
});
function totalsCheck(c, runNet) {
  const g = (id) => {
      for (const s of c.projection.sections) for (const r of s.rows) if (r.id === id) return r.cents;
      return null;
    },
    cat = c.projection.sections.find((s) => s.id === "category").total,
    o = g("open_cash"),
    n = g("net_13w"),
    e = g("close_cash");
  const line = (a, b) => (a === null || b === null ? null : a - b);
  return {
    category: cat,
    net: n,
    run: runNet,
    categoryLessNet: line(cat, n),
    netLessRun: line(n, runNet),
    openPlusNetLessClose: o === null || n === null || e === null ? null : o + n - e,
  };
}
const runNet = (v) => CLOSES[v][12] - OPEN[v];
function may(who, action, approver = "MH", assigned = true) {
  if (who === "JP") return "This report is not shared with J. Park. Ask A. Okafor.";
  if (who === "SB") return "S. Brandt can only read an approved copy.";
  if (action === "prepare") return who === "RL" ? "" : "Only R. Lindqvist, who prepares the copy, can change it.";
  if (action === "confirm" || action === "revoke" || action === "replace" || action === "assign")
    return who === "AO" ? "" : "Only A. Okafor, the owner, can do this.";
  if (action === "approve") {
    if (who === "RL") return "R. Lindqvist prepared this copy, so cannot approve it.";
    if (who !== approver) return "Only " + PEOPLE[approver] + " is assigned to approve this copy.";
    return assigned ? "" : PEOPLE[who] + " is no longer assigned. A. Okafor must name another reviewer.";
  }
  return "Unknown action.";
}
function audienceErrors(a) {
  const e = {};
  if (a.recipient !== "SB") e.recipient = "Choose the recipient, S. Brandt.";
  if (!String(a.purpose || "").trim()) e.purpose = "Say what the copy is for.";
  else if (purposeLeak(a.purpose))
    e.purpose = "Leave out protected names, payment numbers and amounts. " + purposeLeak(a.purpose) + " The purpose is part of the copy.";
  const d = String(a.date || ""),
    t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(d + "T17:00:00Z") : NaN;
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== d) e.date = "Enter a date such as 15 Jan 2027.";
  else if (t <= Date.parse(NOW)) e.date = "Choose today or a later date.";
  else if (d > "2027-01-15") e.date = "The policy allows at most 31 days: 15 Jan 2027 or earlier.";
  return e;
}
const approved = (ap, digest) => !!ap && ap.digest === digest && !ap.withdrawn;
function grantCopy(c, ap, id, now = NOW) {
  if (!approved(ap, c.digest)) return { refused: "copy_not_approved" };
  if (Date.parse(now) >= Date.parse(c.policy.expiresAt)) return { refused: "policy_expired" };
  return {
    id,
    digest: c.digest,
    recipient: c.policy.recipient,
    purpose: c.policy.purpose,
    expiresAt: c.policy.expiresAt,
    revokedAt: null,
    supersededAt: null,
  };
}
function readCopy(c, g, ask, cur) {
  const t = Date.parse(ask.now),
    past = (x) => x !== null && t >= Date.parse(x);
  const outcome =
    g.digest !== c.digest
      ? "copy_mismatch"
      : ask.recipient !== g.recipient
        ? "recipient_mismatch"
        : ask.purpose !== g.purpose
          ? "purpose_mismatch"
          : past(g.expiresAt)
            ? "expired"
            : past(g.revokedAt)
              ? "revoked"
              : past(g.supersededAt)
                ? "superseded"
                : !cur.sourcePermitted
                  ? "source_not_permitted"
                  : !approved(cur.approval, c.digest)
                    ? "copy_approval_lapsed"
                    : !cur.runApproved
                      ? "run_approval_lapsed"
                      : "served";
  return { content: outcome === "served" ? c.projection : null, log: { grant: g.id, at: ask.now, outcome } };
}
const OUTCOME = {
  served: "Opened",
  copy_mismatch: "Refused: this is not the approved copy",
  recipient_mismatch: "Refused: made for another person",
  purpose_mismatch: "Refused: approved for another purpose",
  expired: "Refused: access has expired",
  revoked: "Refused: access was revoked",
  superseded: "Refused: replaced by a newer copy",
  source_not_permitted: "Refused: the source terms no longer allow it",
  copy_approval_lapsed: "Refused: the approval of this copy no longer stands",
  run_approval_lapsed: "Refused: the run behind it is no longer approved",
};
const REFUSED = {
  source_not_reviewed: "The report is still a draft, because its run is not approved.",
  audience_mismatch: "The policy is for another audience.",
  policy_expired: "The end date has passed.",
  withheld_value_derivable: "A withheld figure could be worked out from the figures shown.",
  copy_not_approved: "This exact copy has no approval.",
  component_sum_mismatch: "The parts do not add up to the total.",
};
const money = (c) => {
  const a = Math.abs(c);
  return (
    (c < 0 ? "\u2212" : "") +
    Math.floor(a / 100)
      .toString()
      .replace(/\B(?=(\d{3})+$)/g, ",") +
    "." +
    String(a % 100).padStart(2, "0")
  );
};
const PARTS = [
  "PDF properties",
  "PDF comments",
  "Attachments",
  "Hidden workbook sheet",
  "Workbook cells",
  "Chart data",
  "Alternative text",
  "File names",
];
function fileParts(rows, plantAt = null) {
  const all = rows.map((f) => f.label + " " + money(f.cents)).join("; "),
    names = rows.map((f) => f.label).join("; "),
    last = rows[rows.length - 1],
    p = {
      "PDF properties": "Title: 13-week cash summary. Keywords: " + names,
      "PDF comments": "Comment: checked " + last.label,
      Attachments: "tables.csv: " + all,
      "Hidden workbook sheet": "Source rows: " + all,
      "Workbook cells": all,
      "Chart data": JSON.stringify(rows.map((f) => [f.label, f.cents])),
      "Alternative text": "Chart of " + all,
      "File names": "cash-summary-" + last.label.replace(/[ ,]+/g, "-") + ".pdf",
    };
  if (plantAt) p[plantAt] += " RESTRICTED-PERSON-F1";
  return p;
}
const fullRows = (rep) => [...rep.sections.flatMap((s) => s.rows)].sort((a, b) => /^v/.test(a.id) - /^v/.test(b.id)),
  copyRows = (c) => c.projection.sections.flatMap((s) => s.rows);
function scan(parts, rep, c) {
  const shown = new Set(copyRows(c).map((r) => Math.abs(r.cents))),
    ids = new Set(copyRows(c).map((r) => r.id)),
    hid = [...new Set(rep.figures.filter((f) => !ids.has(f.id) && f.cents && !shown.has(Math.abs(f.cents))).map((f) => Math.abs(f.cents)))];
  return PARTS.map((name) => {
    const t = parts[name].replace(/(\d),(?=\d{3})/g, "$1"),
      nums = new Set(t.match(/\d+(?:\.\d+)?/g) || []);
    const words = t.match(/RESTRICTED-[A-Z]+-[A-Z0-9]+/g) || [],
      am = hid.filter((x) => nums.has(String(x)) || nums.has((x / 100).toFixed(2)));
    return { name, found: new Set(words).size + am.length };
  });
}

const kv = (a) => a.map(([k, v]) => ({ k, v })),
  U = (c) => "USD " + money(c),
  PL = (n, o, t) => n + " " + (n === 1 ? o : t),
  sq = (t) =>
    String(t || "")
      .trim()
      .replace(/\s+/g, " ");
const T0 = "15 Dec 2026",
  at17 = (d) => dayText(d) + ", 17:00 UTC",
  stamp = (t) => dayText(t.slice(0, 10)) + " " + t.slice(11, t.slice(17, 19) === "00" ? 16 : 19);
const iso = (t) => {
  t = sq(t);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
  m = /^(\d{1,2}) ([a-z]{3,9})\.? (\d{4})$/i.exec(t);
  if (!m) return "";
  const F = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ].findIndex((x) => x.toLowerCase() === m[2].toLowerCase() || x.slice(0, 3).toLowerCase() === m[2].toLowerCase());
  return F < 0 ? "" : m[3] + "-" + String(F + 1).padStart(2, "0") + "-" + m[1].padStart(2, "0");
};
const C0 = (id, o) =>
  Object.assign(
    {
      id,
      sal: false,
      purpose: "committee due diligence",
      date: "2027-01-15",
      cnf: null,
      dec: null,
      gr: null,
      asg: "MH",
      on: true,
      rev: null,
      sup: false,
      cent: false,
      pl: "",
      kept: [],
      hs: [],
    },
    o || {},
  );
const verOf = (c) => (c.id === 7 ? 2 : 1),
  CID = (id) => "CPY-000" + id,
  polOf = (c) => {
    const p = c.id === 5 ? EARLIER_POLICY() : POLICY();
    return { ...p, purpose: c.purpose, expiresAt: c.date + "T17:00:00Z", allowed: p.allowed.filter((i) => !c.sal || i !== "sales") };
  };
const memo = {},
  contentOf = (c) => {
    const k = [c.id, c.sal, c.purpose, c.date].join("|");
    if (memo[k]) return memo[k];
    const p = polOf(c),
      rep = report(verOf(c), true);
    const x0 = prepareCopy(rep, p, c.id === 5 ? "2026-12-03T09:00:00Z" : NOW),
      x = c.id === 5 ? x0 : addNote(x0, BRIDGE),
      n = counts(x),
      r = { rep, p, x, n, leaks: widerLeaks(rep, x) };
    memo[k] = r;
    return r;
  };
const whyOut = (f, c, p) => (f.id === "sales" && c.sal ? "Left out by R. Lindqvist." : whyWithheld(f, p));
const keep = (c, by, ok, why, on, bk) => {
  const q = contentOf(c);
  return {
    ok,
    by,
    on,
    why,
    bk: bk || [],
    end: "",
    fp: short(q.x.digest),
    date: c.date,
    purpose: c.purpose,
    n: q.n,
    ver: verOf(c),
    pol: q.p.revision,
    sal: c.sal,
    note: q.x.projection.note || "",
    rows: copyRows(q.x),
  };
};
const COPIES = () => {
  const e = C0(5, { date: "2026-12-10", cnf: { by: "AO" }, dec: { by: "MH", ok: true }, hs: [] }),
    q = contentOf(e);
  e.gr = grantCopy(q.x, { digest: q.x.digest }, "CPY-0005", "2026-12-03T09:00:00Z");
  e.kept = [keep(e, "MH", true, "", "3 Dec 2026")];
  return {
    5: e,
    6: C0(6, { cnf: { by: "AO" }, hs: [T0 + ", R. Lindqvist: prepared the copy.", T0 + ", A. Okafor: confirmed the audience."] }),
  };
};
const QT = (w) => "“" + w + "”" + (/[.!?]$/.test(w) ? "" : "."),
  LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
// figures this copy withholds although S. Brandt already opened a version that showed them
const hadOf = (cs, rl, c) => {
  const cur = new Set(copyRows(contentOf(c).x).map((r) => r.id)),
    o = {};
  for (const e of rl) {
    if (e.outcome !== "served") continue;
    const z = Object.values(cs).find((y) => CID(y.id) === e.grant),
      k = z && z.kept.find((y) => y.fp === e.fp);
    if (k) for (const r of k.rows) if (!cur.has(r.id)) o[r.id] = { ...r, cid: e.grant };
  }
  return Object.values(o);
};
// the requests for changes an undecided copy still has to answer, the leading one with the others in more. terms = the terms are exactly those sent back; gone = what blocked it then is not there now;
// same = sent back as it stands; back = choices of the version sent back that no version approved since has had, and that are here again
// one rule for two copies having the same term: capital letters do not make another purpose
const sameK = (k, x, y) => (k === "purpose" ? x[k].toLowerCase() === y[k].toLowerCase() : x[k] === y[k]);
const priorOf = (cs, c, r) => {
  if (closed(c) || c.dec) return null;
  const l = [...(c.id === 7 ? cs[6].kept.map((x) => ({ x, id: 6 })) : []), ...c.kept.map((x) => ({ x, id: c.id }))],
    K = ["sal", "date", "purpose"],
    P = l.flatMap(({ x, id }, i) => {
      if (x.ok) return [];
      const ok = l.slice(i + 1).filter((y) => y.x.ok),
        terms = K.every((k) => sameK(k, x, c)),
        back = ok.length ? K.filter((k) => sameK(k, x, c) && ok.every((y) => !sameK(k, y.x, c))) : [];
      if (terms ? ok.some((y) => K.every((k) => sameK(k, y.x, c))) : ok.length && !back.length) return [];
      const g = gone(x, c, r);
      return [{ x, id, terms, gone: g, same: terms && !g, back }];
    });
  if (!P.length) return null;
  const z = P.filter((y) => y.same).pop() || P[P.length - 1],
    t = (y) => y.x.by + y.x.why;
  return { ...z, more: P.filter((y, i) => t(y) !== t(z) && P.findIndex((u) => t(u) === t(y)) === i) };
};
const AGAIN = (b, c) =>
  LST(
    b.map((k) =>
      k === "sal"
        ? c.sal
          ? "leaves Sales out"
          : "shows Sales"
        : k === "date"
          ? "ends on " + dayText(c.date)
          : "has the purpose “" + c.purpose + "”",
    ),
  );
// how the replacement differs from the copy it would replace
const unlike = (cs) => {
  const a = cs[7],
    b = cs[6];
  return !a
    ? []
    : [
        a.sal === b.sal ? "" : a.sal ? "it leaves Sales out" : "it shows Sales, which CPY-0006 leaves out",
        a.date === b.date ? "" : "it ends on " + dayText(a.date) + ", not " + dayText(b.date),
        sameK("purpose", a, b) ? "" : "its purpose is “" + a.purpose + "”, not “" + b.purpose + "”",
      ].filter(Boolean);
};
const closed = (c) => (c.rev ? "revoked" : c.sup ? "replaced" : c.date + "T17:00:00Z" <= NOW ? "ended" : "");
// anything that must stop an approval, most serious first: [kind, sentence]
const blockK = (c, r135) => {
  const q = contentOf(c),
    t = totalsCheck(q.x, runNet(verOf(c)) + (c.cent ? 1 : 0)),
    b = [];
  if (t.netLessRun || t.categoryLessNet || t.openPlusNetLessClose)
    b.push(["total", "The totals do not agree with the approved run: they differ by USD " + money(Math.abs(t.netLessRun)) + "."]);
  if (q.leaks.length) b.push(["leak", "A withheld figure could be worked out from the figures shown."]);
  if (c.pl)
    b.push(["mark", "A protected marker was found in the new copy: " + c.pl.replace(/^([A-Z])(?=[a-z])/, (x) => x.toLowerCase()) + "."]);
  if (c.id === 7 && !r135) b.push(["run", "RUN-2326 is not approved. Its review, REV-0135, has no decision."]);
  return b;
};
const blocks = (c, r) => blockK(c, r).map((x) => x[1]),
  WAS = {
    total: "its totals did not agree with the run",
    leak: "a withheld figure could be worked out",
    mark: "a protected marker was in it",
    run: "its run was not approved",
  },
  wasOf = (x) => LST(x.bk.map((k) => WAS[k]));
// a request made while the copy was blocked is over once none of those causes is left; a request about an unblocked copy never is
const gone = (x, c, r) => !x.ok && x.bk.length > 0 && !blockK(c, r).some(([k]) => x.bk.includes(k));
const stat = (c, r) =>
  closed(c) ||
  (blocks(c, r).length ? "blocked" : c.dec ? (c.dec.ok ? "approved" : "changes") : !c.cnf ? "unconfirmed" : !c.on ? "nobody" : "waiting");
// what one copy waits for now: used by every sentence that points to another copy
const SAY = (c, r, cs) => {
  const t = stat(c, r),
    b = priorOf(cs, c, r);
  return (
    CID(c.id) +
    " " +
    (t === "blocked"
      ? "is blocked. " + blocks(c, r)[0]
      : {
          approved: "is approved, not sent",
          changes: "waits for R. Lindqvist to make the changes asked for",
          unconfirmed: "waits for A. Okafor to confirm its audience",
          nobody: "waits for A. Okafor to name a reviewer",
          waiting:
            "waits for " +
            PEOPLE[c.asg] +
            (b && b.same
              ? " to decide again on terms that were sent back"
              : b && b.terms && b.x.by === c.asg
                ? " to decide again"
                : " to approve it"),
          revoked: "was revoked by A. Okafor",
          replaced: "was replaced by CPY-0007",
          ended: "has ended",
        }[t] + ".")
  );
};
// K. Osei may open the full report only while assigned to a copy that is still open
const koIn = (cs) => Object.values(cs).some((x) => x.asg === "KO" && x.on && !closed(x));
// ends a confirmation and a decision because what they covered changed
const ended = (c, who, what, all) => ({
  cnf: all ? null : c.cnf,
  dec: null,
  kept: c.kept.map((x) => (x.end || !c.dec ? x : { ...x, end: what, endBy: who === "Demo condition" ? "" : who + " " })),
  hs: [
    ...c.hs,
    T0 +
      ", " +
      who +
      ": " +
      what +
      "." +
      (c.dec ? " " + (c.dec.ok ? "The approval" : "The request for changes") + " ended." : "") +
      (all && c.cnf ? " The audience must be confirmed again." : ""),
  ],
});
const TB = () => report(1, true);
const trial = (k, c, had) => {
  const base = TB(),
    by = Object.fromEntries(base.figures.map((f) => [f.id, f])),
    p = POLICY(),
    G = (i) => by[i].cents,
    add = (x) => (p.allowed = [...p.allowed, ...x]),
    W13 = W_END.map((_, i) => "w" + (i + 1));
  let rep = base,
    now = NOW;
  const ln = (o, i) => ({ o, t: by[i].label, x: G(i) }),
    pay = [ln("", "payroll"), ln("less", "eng"), ln("less", "sales")],
    o = {};
  if (k === "ops") add(["ops"]);
  if (k === "opsx") {
    add(["ops"]);
    p.allowed = p.allowed.filter((i) => i !== "payroll");
  }
  if (k === "w12") add(W13.filter((i) => i !== "w4"));
  if (k === "w13") add(W13);
  if (k === "fin") add(["finance"]);
  if (k === "ven") add(["v2"]);
  if (k === "m10") p.minimum = 10;
  if (k === "m3") {
    add(["ops", "finance"]);
    p.minimum = 3;
  }
  if (k === "risk") p.audience = "risk";
  if (k === "end") p.expiresAt = NOW;
  if (k === "r42") rep = report(1, false);
  const r = prepareCopy(rep, p, now),
    wide = r.refused ? [] : widerLeaks(rep, r),
    n = r.refused ? null : counts(r),
    n0 = counts(prepareCopy(base, POLICY())),
    cnt = n ? PL(n.shown, "figure is", "figures are") + " shown and " + n.withheld + " withheld." : "";
  const rest = (l) => l.reduce((t, x, i) => (i ? t - x.x : x.x), 0),
    fin = by.finance.people;
  if (k === "dsp") {
    const z = contentOf(c),
      ids = copyRows(z.x).map((r) => r.id),
      tm = z.rep.figures.filter((f) => ["eng", "sales", "ops", "finance"].includes(f.id)),
      S = tm.filter((f) => ids.includes(f.id)),
      H = tm.filter((f) => !ids.includes(f.id)),
      N = H.map((f) => f.label),
      hs = N.slice(0, -1).join(", ") + " and " + N[N.length - 1],
      hp = H.reduce((t, f) => t + f.people, 0),
      m = z.p.minimum;
    o.l = [
      pay[0],
      ...S.map((f) => ln("less", f.id)),
      { o: S.length ? "less" : "for", t: S.length ? N.slice(0, -1).join(" and ") : hs, x: null },
    ];
    o.v = rest(o.l.slice(0, -1));
    o.L = "What is left: " + hs + " together";
    o.N = hp + " people. The copy does not say how it splits.";
    const hi = had.map((f) => f.id),
      L2 = H.filter((f) => !hi.includes(f.id));
    o.T = had.length
      ? "Not from " + CID(c.id) + " alone. But S. Brandt already has " + LST(had.map((f) => f.label)) + "."
      : "Not in " + CID(c.id) + ".";
    o.P =
      "Taken alone, this copy lets S. Brandt work out " +
      hs +
      " only as one figure for " +
      hp +
      " people. That is above the smallest group (" +
      m +
      " people)." +
      (N.length === 2 && S.length === 2 ? " Showing Operations as well would give the split away." : "") +
      " " +
      PL(z.n.shown, "figure is", "figures are") +
      " shown and " +
      z.n.withheld +
      " withheld." +
      (had.length && L2.length > 1
        ? " With " +
          LST(had.map((f) => f.label)) +
          " from the opened version, what is left is " +
          LST(L2.map((f) => f.label)) +
          " together: " +
          U(L2.reduce((t, f) => t + f.cents, 0)) +
          " for " +
          L2.reduce((t, f) => t + f.people, 0) +
          " people."
        : "");
  }
  if (k === "ops") {
    o.l = [...pay, ln("less", "ops")];
    o.v = rest(o.l);
    o.bad = 1;
    o.L = "What is left: Finance";
    o.N = "The pay of " + fin + " people. The report says it is withheld.";
    o.T = "Refused. One subtraction gives the Finance figure.";
    o.P =
      "Operations has " +
      by.ops.people +
      " people, so it passes the smallest group on its own. But next to total payroll it reveals Finance. No copy is made, and the rule does not choose what else to hide.";
  }
  if (k === "opsx") {
    const a = [ln("", "net_13w"), ln("less", "receipts"), ln("less", "suppliers")],
      q = rest(a);
    o.l = [...a, { o: "=", t: "Payroll, although it is hidden", x: q, c: 1 }, ...pay.slice(1), ln("less", "ops")];
    o.v = q - G("eng") - G("sales") - G("ops");
    o.bad = 1;
    o.L = "What is left: Finance";
    o.N = "The pay of " + fin + " people, found without the payroll total.";
    o.T = "Blocked here. The proposed code would let this through.";
    o.P = "Hiding total payroll is not enough. Net change, receipts and suppliers give it back. Found by the wider check on this page.";
  }
  if (k === "w12") {
    const s = W13.filter((i) => i !== "w4").reduce((t, i) => t + G(i), 0);
    o.l = [ln("", "net_13w"), { o: "less", t: "The 12 weeks shown", x: s }];
    o.v = G("net_13w") - s;
    o.bad = 1;
    o.L = "What is left: " + by.w4.label.toLowerCase();
    o.N = "The missing week. It is also one payment to one vendor.";
    o.T = "Refused. The missing week can be worked out.";
    o.P = "Leaving out one week hides nothing while the 13-week total is shown. No copy is made.";
  }
  if (k === "w13") {
    const e = [
      ["w4", "v1"],
      ["w8", "v3"],
      ["w13", "v4"],
    ].filter(([a, b]) => G(a) === G(b));
    o.l = [ln("", "suppliers"), ...e.map(([a]) => ln("less", a))];
    o.v = rest(o.l);
    o.bad = 1;
    o.L = "What is left: the fourth vendor payment, PAY-0208";
    o.N = "The three weeks equal PAY-0129, PAY-0226 and PAY-0331.";
    o.T = "Blocked here. The proposed code would let this through.";
    o.P =
      e.length +
      " of " +
      W13.length +
      " weekly changes equal one vendor payment each, so all " +
      wide.length +
      " vendor payments can be worked out. Found by the wider check on this page. The code would show " +
      n.shown +
      " figures.";
  }
  const same = n && n.shown === n0.shown;
  if (k === "fin") {
    o.T = "No change. Finance stays withheld.";
    o.P = "Only " + fin + " people are behind it, fewer than " + p.minimum + ". Listing it is not enough. " + cnt;
  }
  if (k === "ven") {
    o.T = "No change. The payment stays withheld.";
    o.P = "One party is behind it, fewer than " + p.minimum + ". The DS-031 terms also forbid passing it on. " + cnt;
  }
  if (k === "m10") {
    o.l = [ln("", "payroll"), ln("less", "eng")];
    o.v = rest(o.l);
    o.L = "What is left: Sales, Operations and Finance together";
    o.N = by.payroll.people - by.eng.people + " people.";
    o.T = "Allowed. Sales is withheld too.";
    o.P = "Sales has " + by.sales.people + " people. " + cnt;
  }
  if (k === "m3") {
    o.T = "The rule would allow it. It shows Finance, " + fin + " people.";
    o.P = cnt + " The smallest group is a choice for the owner. This copy keeps 5.";
  }
  if (k === "risk") {
    o.T = "Refused. " + REFUSED[r.refused];
    o.P = "RPT-0044 was reviewed for the investment committee only. No copy is made.";
  }
  if (k === "end") {
    o.T = "Refused. " + REFUSED[r.refused];
    o.P = "Access ends at the exact moment, so a copy that ends now can never be opened. No copy is made.";
  }
  if (k === "r42") {
    o.T = "Refused. The open draft cannot be copied.";
    o.P =
      "The draft of RPT-0042 includes the downside section, and REV-0131 has only 1 of 2 approvals. That review covers the board cash section only, so this memo needs its own review. Version 1, without the downside, was approved on 15 Dec 2026, 08:50 UTC. It is not offered here.";
  }
  return { ...o, r, wide, n, same };
};
const WHEN = {
  now: () => NOW,
  before: (c) => new Date(Date.parse(c.date + "T17:00:00Z") - 1000).toISOString().slice(0, 19) + "Z",
  at: (c) => c.date + "T17:00:00Z",
};

const V6 = () => {
  const c = COPIES(),
    a = c[6],
    g = grantCopy(contentOf(a).x, { digest: contentOf(a).x.digest }, "CPY-0006");
  const d = {
    ...a,
    gr: g,
    dec: { by: "MH", ok: true },
    kept: [keep(a, "MH", true, "", T0)],
    hs: [...a.hs, T0 + ", M. Haddad: approved the exact copy."],
  };
  c[6] = { ...d, ...ended(d, "R. Lindqvist", "changed the last day from 15 Jan 2027 to 14 Jan 2027", true), date: "2027-01-14" };
  return c;
};

const START = () => ({
  who: "MH",
  non: false,
  cp: 6,
  cs: COPIES(),
  r135: false,
  op: {},
  nv: "copy",
  tr: "dsp",
  fR: "SB",
  fP: "committee due diligence",
  fD: "15 Jan 2027",
  fS: false,
  eR: "",
  eP: "",
  eD: "",
  why: "",
  eW: "",
  rvR: "",
  eV: "",
  rW: "now",
  rC: "ok",
  rl: EARLIER_LOG.map((x) => ({ ...x, fp: COPIES()[5].kept[0].fp })),
  rlA: false,
  fo: false,
  df: false,
  as: false,
  kp: "",
  wy: "",
  mg: null,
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
    const c = s.cs[s.cp],
      nm = PEOPLE[s.who],
      q = contentOf(c),
      ver = verOf(c),
      st = stat(c, s.r135),
      cl = closed(c),
      bl = cl ? [] : blocks(c, s.r135),
      n = q.n,
      all = q.rep.figures.length,
      cid = CID(c.id),
      ap = PEOPLE[c.asg];
    const named = koIn(s.cs),
      koOut = (o) => (named && !koIn(o.cs) ? " K. Osei can no longer open the full report." : ""),
      shut = s.who === "JP" || (s.who === "KO" && !named),
      see = !shut && !s.non,
      neu = s.tab === "denied" || shut,
      shH = "This report is not shared with " + nm,
      shT = nm + " has no access to it.";
    const had = hadOf(s.cs, s.rl, c),
      hadN = LST(had.map((f) => f.label)),
      pr = priorOf(s.cs, c, s.r135),
      prW = pr ? PEOPLE[pr.x.by] : "",
      same = !!pr && pr.same,
      own = !!pr && pr.id === c.id,
      sent = pr
        ? (pr.terms ? (own ? "This exact copy" : "CPY-0006, with the same terms,") : own ? "An earlier version" : "CPY-0006") +
          " was sent back by " +
          prW
        : "";
    const E0 = { eR: "", eP: "", eD: "", eW: "", eV: "", mg: null },
      F0 = (x) => ({ fR: "SB", fP: x.purpose, fD: dayText(x.date), fS: x.sal });
    const put = (o, id) => ({ cs: { ...s.cs, [id || s.cp]: { ...s.cs[id || s.cp], ...o } } });
    const done = (k, t, o, lt) => {
      act(lt || t, { ...E0, mg: { k, t }, ...(o || {}) });
      foc("m" + k + "1553");
    };
    // a refusal changes nothing but its message; the same refusal is listed once
    const no = (k, t, e) => {
      const l = "Refused, " + nm + ": " + t,
        o = { ...E0, mg: { k, t }, ...(e || {}) };
      if ((s.log || []).some((x) => x.t === l)) set(o);
      else act(l, o);
      foc("m" + k + "1553");
    };
    const shutT =
      cid + " " + (cl === "ended" ? "has ended" : cl === "revoked" ? "was revoked" : "was replaced") + ", so it can no longer change.";
    // audience
    const save = () => {
      const w = may(s.who, "prepare");
      if (w) return no("A", w);
      if (cl) return no("A", shutT);
      const d = iso(s.fD),
        e = audienceErrors({ recipient: s.fR, purpose: s.fP, date: d });
      if (sq(s.fP).length > 120) e.purpose = "Use at most 120 characters.";
      const f = e.recipient ? "fr1553" : e.date ? "fd1553" : e.purpose ? "fp1553" : "";
      if (f) {
        set({ ...E0, eR: e.recipient || "", eP: e.purpose || "", eD: e.date || "" });
        foc(f);
        return;
      }
      const w2 = [];
      let pu = c.purpose;
      if (sq(s.fP).toLowerCase() !== c.purpose.toLowerCase()) {
        pu = sq(s.fP);
        if (pu.toLowerCase() === POLICY().purpose) pu = POLICY().purpose;
        const o1 = [...c.kept, ...(c.id === 7 ? [...s.cs[6].kept, s.cs[6]] : [])].find((x) => x.purpose.toLowerCase() === pu.toLowerCase());
        if (o1) pu = o1.purpose;
        w2.push("changed the purpose to “" + pu + "”");
      }
      if (d !== c.date) w2.push("changed the last day from " + dayText(c.date) + " to " + dayText(d));
      if (s.fS !== c.sal) w2.push(s.fS ? "left the Sales figure out" : "put the Sales figure back");
      if (!w2.length) {
        set({ ...E0, ...F0(c), mg: { k: "A", t: "Nothing changed. " + cid + " is the same copy." } });
        foc("mA1553");
        return;
      }
      const x = { sal: s.fS, purpose: pu, date: d },
        t = w2.join(", and "),
        nc = { ...c, ...ended(c, nm, t, true), ...x },
        ag = [...c.kept].reverse().find((k) => k.fp === short(contentOf(nc).x.digest)),
        hd = hadOf(s.cs, s.rl, nc);
      done(
        "A",
        "Saved. " +
          (ag
            ? "This is again the copy that " + PEOPLE[ag.by] + (ag.ok ? " approved" : " sent back") + ", with the same fingerprint."
            : "This is now a different copy, with a new fingerprint.") +
          (hd.length ? " S. Brandt already opened a version with " + LST(hd.map((f) => f.label)) + ". That cannot be taken back." : "") +
          " A. Okafor must confirm the audience" +
          (c.dec ? ", and the earlier " + (c.dec.ok ? "approval" : "request for changes") + " ended" : "") +
          ".",
        { ...put(nc), ...F0(nc) },
        nm + " " + t + " in " + cid + ".",
      );
    };
    const conf = () => {
      const w = may(s.who, "confirm");
      if (w) return no("A", w);
      if (cl) return no("A", shutT);
      if (c.cnf) {
        set({ ...E0, mg: { k: "A", t: "Already confirmed. Nothing changed." } });
        foc("mA1553");
        return;
      }
      done(
        "A",
        "Audience confirmed: S. Brandt, " + c.purpose + ", until " + at17(c.date) + ". This releases nothing.",
        put({ cnf: { by: "AO" }, hs: [...c.hs, T0 + ", A. Okafor: confirmed the audience."] }),
        "A. Okafor confirmed the audience of " + cid + ".",
      );
    };
    // second approval
    const canD = () => {
      const w = may(s.who, "approve", c.asg, c.on);
      if (w) return w;
      if (cl) return shutT;
      if (c.dec)
        return (
          "You already " +
          (c.dec.ok ? "approved" : "asked for changes to") +
          " this exact copy. A new decision needs a changed copy" +
          (!c.dec.ok && c.kept[c.kept.length - 1].bk.length ? ", or the cause of the block corrected." : ".")
        );
      return "";
    };
    const appr = () => {
      const w = canD();
      if (w) return no("P", w);
      if (bl.length) return no("P", bl[0] + " It cannot be approved now.");
      if (!c.cnf) return no("P", "A. Okafor must confirm the audience first.");
      const r = same ? sq(s.why) : "";
      if (same && r.length < 10) {
        set({ ...E0, eW: "These terms were sent back. Say why they can be approved now, in at least 10 characters." });
        foc("wy1553");
        return;
      }
      const g = grantCopy(q.x, { digest: q.x.digest }, cid);
      if (g.refused) return no("P", REFUSED[g.refused]);
      done(
        "P",
        "Approved: exactly this copy, fingerprint " + short(q.x.digest) + ". It is not sent. Issuing is held.",
        {
          ...put({
            dec: { by: s.who, ok: true },
            gr: g,
            kept: [...c.kept, keep(c, s.who, true, r, T0)],
            hs: [
              ...c.hs,
              T0 + ", " + nm + ": approved the exact copy, " + short(q.x.digest) + "." + (r ? " It had been sent back. “" + r + "”" : ""),
            ],
          }),
          why: "",
        },
        nm + " approved " + cid + ", fingerprint " + short(q.x.digest) + ".",
      );
    };
    const chgs = () => {
      const w = canD();
      if (w) return no("P", w);
      const r = sq(s.why);
      if (r.length < 10) {
        set({ ...E0, eW: "Say what must change, in at least 10 characters." });
        foc("wy1553");
        return;
      }
      done(
        "P",
        "You asked for changes. " +
          (bl.length
            ? "The copy comes back for a new decision when what blocks it is corrected, or when R. Lindqvist changes it."
            : "R. Lindqvist must change the copy before anyone can decide again."),
        {
          ...put({
            dec: { by: s.who, ok: false, why: r },
            kept: [
              ...c.kept,
              keep(
                c,
                s.who,
                false,
                r,
                T0,
                blockK(c, s.r135).map((x) => x[0]),
              ),
            ],
            hs: [...c.hs, T0 + ", " + nm + ": asked for changes. “" + r + "”"],
          }),
          why: "",
        },
        nm + " asked for changes to " + cid + ".",
      );
    };
    const oth = c.asg === "MH" ? "KO" : "MH";
    const asGo = () => {
      const w = may(s.who, "assign");
      if (w) return no("P", w);
      if (cl) return no("P", shutT);
      if (c.on) {
        const o = put({ on: false, hs: [...c.hs, T0 + ", A. Okafor: ended the assignment of " + ap + "."] });
        done(
          "P",
          ap + " is no longer assigned and can make no new decision." + (c.dec ? " The decision already made stays." : "") + koOut(o),
          o,
          "A. Okafor ended the assignment of " + ap + " for " + cid + ".",
        );
        return;
      }
      if (c.dec) return no("P", "This copy already has a decision, so it cannot pass to another reviewer.");
      done(
        "P",
        PEOPLE[oth] + " is now assigned to approve " + cid + "." + (oth === "KO" ? " K. Osei can open the full report for this." : ""),
        put({ asg: oth, on: true, hs: [...c.hs, T0 + ", A. Okafor: named " + PEOPLE[oth] + " to approve."] }),
        "A. Okafor named " + PEOPLE[oth] + " to approve " + cid + ".",
      );
    };
    // reads, revocation, replacement
    const nOpen = (id) => s.rl.filter((x) => x.grant === CID(id) && x.outcome === "served");
    const read = () => {
      if (!c.gr) {
        return no("R", "There is nothing to open. " + cid + " has never been approved.");
      }
      const now = WHEN[s.rW](c);
      if (now < NOW) return no("R", "That moment has passed, so it cannot be tested. Choose now or the end of access.");
      const later = now > NOW,
        g = s.rC === "oth" ? { ...c.gr, digest: "0" } : c.gr,
        r = readCopy(
          q.x,
          { ...g, revokedAt: c.rev ? NOW : null, supersededAt: c.sup ? NOW : null },
          {
            recipient: s.rC === "jp" ? "JP" : "SB",
            purpose: s.rC === "mk" ? (c.gr.purpose.toLowerCase() === "marketing" ? "audit" : "marketing") : c.gr.purpose,
            now,
          },
          {
            sourcePermitted: s.rC !== "ds",
            approval: s.rC === "ap" ? null : c.dec && c.dec.ok ? { digest: q.x.digest } : null,
            runApproved: s.rC !== "run" && (c.id !== 7 || s.r135),
          },
        );
      done(
        "R",
        "Test read of " +
          cid +
          ", " +
          stamp(now) +
          " UTC. " +
          OUTCOME[r.log.outcome] +
          "." +
          (r.content
            ? " S. Brandt would get " +
              PL(n.shown, "figure", "figures") +
              "." +
              (later ? "" : " Treat it as a copy that cannot be taken back.")
            : "") +
          (later ? " What-if for a later moment: not recorded, not counted as opened." : ""),
        later ? {} : { rl: [...s.rl, { ...r.log, fp: short(q.x.digest) }] },
        "Test read of " + cid + (later ? " at a later moment: " : ": ") + OUTCOME[r.log.outcome] + ".",
      );
    };
    const rev = () => {
      const w = may(s.who, "revoke");
      if (w) return no("V", w);
      if (cl) return no("V", shutT + " Every later read is already refused.");
      if (!c.dec || !c.dec.ok) return no("V", "There is no access to revoke. " + cid + " has no standing approval.");
      const r = sq(s.rvR);
      if (r.length < 10) {
        set({ ...E0, eV: "Give a reason of at least 10 characters." });
        foc("rr1553");
        return;
      }
      const k = nOpen(c.id).length;
      const o = put({ rev: { why: r }, hs: [...c.hs, T0 + ", A. Okafor: revoked access. “" + r + "”"] });
      done(
        "V",
        "Revoked. Every read from now on is refused. " +
          (k
            ? PL(k, "copy", "copies") + " already opened may be saved and cannot be taken back."
            : "S. Brandt never opened it, so no copy is out.") +
          koOut(o),
        { ...o, rvR: "" },
        "A. Okafor revoked " + cid + ".",
      );
    };
    const c6 = s.cs[6],
      c7 = s.cs[7];
    const mk7F = () => {
      const w = may(s.who, "prepare");
      if (w) return no("N", w);
      if (c7) return no("N", "CPY-0007 exists already.");
      if (!s.r135)
        return no("N", "Version 2 is still a draft. M. Haddad must decide REV-0135 first. You can switch that on under Demo conditions.");
      const x = C0(7, {
          sal: c6.sal,
          purpose: c6.purpose,
          date: c6.date,
          hs: [T0 + ", R. Lindqvist: prepared the copy from RPT-0044 version 2, with the terms of CPY-0006."],
        }),
        b = priorOf({ ...s.cs, 7: x }, x, s.r135);
      done(
        "N",
        "CPY-0007 is prepared and shown on this page. It keeps the terms of CPY-0006: " +
          x.purpose +
          ", until " +
          dayText(x.date) +
          (x.sal ? ", Sales left out" : "") +
          "." +
          (b && b.terms ? " " + PEOPLE[b.x.by] + " sent those terms back: " + QT(b.x.why) : "") +
          " It needs its own confirmation and approval. CPY-0006 has not changed.",
        { cs: { ...s.cs, 7: x }, cp: 7, ...F0(x), why: "" },
        "R. Lindqvist prepared CPY-0007.",
      );
    };
    const sw7F = () => {
      const w = may(s.who, "replace");
      if (w) return no("N", w);
      if (!c7 || closed(c6)) return no("N", "There is nothing to replace.");
      if (stat(c7, s.r135) !== "approved") return no("N", SAY(c7, s.r135, s.cs) + " It cannot replace CPY-0006.");
      const o = { cs: { ...s.cs, 6: { ...c6, sup: true, hs: [...c6.hs, T0 + ", A. Okafor: replaced by CPY-0007."] } } };
      done("N", "CPY-0006 is replaced. Every later read of it is refused." + koOut(o), o, "A. Okafor replaced CPY-0006 with CPY-0007.");
    };
    const go = (id) => {
      const x = s.cs[id];
      set({ ...E0, cp: id, ...F0(x), why: "", rvR: "", as: false });
    };
    // demo conditions change what an approval was measured against, so they end it; a request for changes ends only when every cause that blocked the copy at the time is gone
    const lapse = (x, o, r, what, ok) => {
        if (!x || closed(x) || !x.dec) return null;
        return (x.dec.ok ? ok : gone(x.kept[x.kept.length - 1], { ...x, ...o }, r)) ? ended(x, "Demo condition", what, false) : null;
      },
      lapT = (x, e, w) =>
        !e
          ? ""
          : x.dec.ok
            ? " The " + (w || "approval of") + " " + CID(x.id) + " ended."
            : " The request for changes to " + CID(x.id) + " ended. It needs a new decision.";
    const dem = (o, what) => {
      const e = lapse(c, o, s.r135, what, true);
      act("Demo condition: " + what + "." + lapT(c, e), { ...E0, ...put({ ...o, ...(e || {}) }) });
    };
    const setR135 = () => {
      const v = !s.r135,
        w = v ? "REV-0135 approved (test)" : "REV-0135 undecided again",
        e = lapse(c7, {}, v, w, !v);
      act("Demo condition: " + w + "." + lapT(c7, e, "decision on"), {
        ...E0,
        r135: v,
        ...(e ? { cs: { ...s.cs, 7: { ...c7, ...e } } } : {}),
      });
    };
    // words
    const tc = totalsCheck(q.x, runNet(ver) + (c.cent ? 1 : 0)),
      dOk = [tc.categoryLessNet, tc.netLessRun, tc.openPlusNetLessClose],
      agree = dOk.every((x) => x === 0),
      wo = (f) => copyRows(q.x).find((r) => r.id === f),
      run = REPORT[ver];
    const df = (x) => (x === 0 ? "Agrees. Difference USD 0.00." : "Differs by USD " + money(Math.abs(x)) + "."),
      dc = (x) => (x === 0 ? "var(--prit)" : "var(--bad)");
    const tS = q.rep.figures.filter((f) => ["eng", "sales", "ops", "finance"].includes(f.id)),
      hid = tS.filter((f) => !wo(f.id) && !had.some((x) => x.id === f.id)),
      rem = hid.reduce((t, f) => t + f.cents, 0),
      remP = hid.reduce((t, f) => t + f.people, 0);
    const NC =
      "Not checked here, and not approved by anyone: the terms of source DS-052, S. Brandt’s identity, and the data owner’s approval of this share.";
    const good =
      "The " +
      n.shown +
      " figures shown agree with approved run " +
      run.run +
      ". " +
      n.withheld +
      " of " +
      all +
      " figures are withheld, and none of them can be worked out alone" +
      (had.length ? " from this copy" : "") +
      "." +
      (had.length
        ? " But S. Brandt already opened a version of " +
          LST([...new Set(had.map((f) => f.cid))]) +
          " with " +
          LST(had.map((f) => f.label + ", " + U(f.cents))) +
          "."
        : "") +
      (hid.length < 4
        ? " S. Brandt can " +
          (had.length ? "therefore" : "still") +
          " work out " +
          LST(hid.map((f) => f.label)) +
          " together: " +
          U(rem) +
          " for " +
          remP +
          " people."
        : "");
    const up7 = c.id === 6 && !cl && !!s.cs[7] && stat(s.cs[7], s.r135) === "approved",
      dif = c.id === 7 && !cl ? unlike(s.cs) : [],
      ag = pr && pr.back.length ? AGAIN(pr.back, c) : "",
      goT =
        !pr || !pr.gone
          ? ""
          : own
            ? "It was blocked then because " + wasOf(pr.x) + ". That is no longer so. "
            : CID(pr.id) +
              " was blocked then because " +
              wasOf(pr.x) +
              ". This copy does not have " +
              (pr.x.bk.length > 1 ? "those faults. " : "that fault. "),
      moT = pr && pr.more.length ? "Also sent back: " + pr.more.map((y) => QT(y.x.why)).join(" ") + " " : "",
      prT = !pr
        ? ""
        : (same && st === "waiting" ? "The reason was: " : sent + ": ") +
          QT(pr.x.why) +
          " " +
          goT +
          (same
            ? ""
            : ag
              ? "This copy again " + ag + ", unlike the version approved after that. "
              : pr.terms
                ? ""
                : "Check that this copy answers it. ") +
          moT,
      prH =
        !pr || same
          ? ""
          : ag
            ? "it again " + ag + ", as in a version " + prW + " sent back"
            : prW +
              " sent " +
              (pr.terms && own ? "it" : pr.terms ? "these terms" : own ? "an earlier version" : "CPY-0006") +
              " back before",
      difT = dif.length ? " Unlike CPY-0006: " + dif.join("; ") + "." : "";
    const old = ver === 1 && c.id !== 5 ? " A newer forecast, known on 14 Dec 2026, is not in this copy." : "";
    const k5 = nOpen(c.id),
      HT = {
        ended: "This copy has ended. It can no longer be opened.",
        revoked: "Access was revoked. This copy can no longer be opened.",
        replaced: "This copy was replaced by CPY-0007. It can no longer be opened.",
        blocked: "No. " + bl[0],
        changes: "No. " + (c.dec ? PEOPLE[c.dec.by] : "") + " asked for changes.",
        unconfirmed: "Not yet. A. Okafor has not confirmed who this copy is for.",
        nobody: "Not yet. No reviewer is assigned to it.",
        waiting: same
          ? "Not as it stands. " + sent + "."
          : up7
            ? "No need to approve it now. CPY-0007, with newer figures, is already approved."
            : (had.length
                ? "Yes for this copy alone, but S. Brandt already has " + hadN + (prH ? ", and " + prH : "") + ". "
                : prH
                  ? "Yes on the checks made here, but " + prH + ". "
                  : "Yes, on every check made here. ") +
              ap +
              (pr && pr.terms && prW === ap ? " has to decide again." : " still has to approve it."),
        approved: "Approved as it stands. It has not been sent.",
      }[st];
    const opened = k5.length
      ? "S. Brandt opened " +
        (cl === "replaced" ? cid : "it") +
        " " +
        (c.id === 5
          ? PL(k5.length, "time", "times") + ", first on " + dayText(k5[0].at.slice(0, 10))
          : "in " + PL(k5.length, "test read", "test reads")) +
        ", so a saved copy may exist."
      : "S. Brandt never opened " + (cl === "replaced" ? cid : "it") + ".";
    const HP = cl
      ? (cl === "ended"
          ? "Access ended on " + at17(c.date) + ". M. Haddad approved it on 3 Dec 2026. "
          : cl === "revoked"
            ? "A. Okafor revoked it: “" + c.rev.why + "”. "
            : "CPY-0007 holds the newer figures. ") + opened
      : st === "blocked"
        ? (bl.length > 1 ? bl.slice(1).join(" ") + " " : "") +
          "Do not approve or issue this copy. " +
          n.withheld +
          " of " +
          all +
          " figures are withheld." +
          (c.dec && !c.dec.ok ? " " + PEOPLE[c.dec.by] + " asked for changes: " + QT(c.dec.why) : "") +
          (prT ? " " + prT.trim() : "")
        : st === "changes"
          ? "“" + c.dec.why + "” " + good
          : prT + good + difT + old;
    const lv = [c6, c7].filter((x) => x && !closed(x)),
      lead = [...lv].reverse().find((x) => stat(x, s.r135) === "approved") || lv[0];
    const NXC = lead
      ? "open " + CID(lead.id) + " below. " + SAY(lead, s.r135, s.cs)
      : c7
        ? "none on this page. No newer report version exists."
        : s.r135
          ? "if S. Brandt still needs figures, R. Lindqvist prepares CPY-0007 from version 2. It needs a new confirmation and approval."
          : "M. Haddad decides REV-0135, the review of version 2. Only then can R. Lindqvist prepare CPY-0007, if S. Brandt still needs figures.";
    const NX =
      "Next step: " +
      (cl
        ? NXC
        : up7
          ? "A. Okafor can replace this copy with CPY-0007, which is approved and holds newer figures." +
            (st === "approved" ? " Issuing is held. This share would also need the data owner’s approval." : "")
          : st === "blocked"
            ? c.id === 7 && !s.r135 && bl.length === 1
              ? "M. Haddad decides REV-0135."
              : "R. Lindqvist finds the cause and corrects it."
            : st === "changes"
              ? "R. Lindqvist changes the copy, which starts confirmation and approval again."
              : st === "unconfirmed"
                ? "A. Okafor checks the person, purpose and end, then confirms."
                : st === "nobody"
                  ? "A. Okafor names " + PEOPLE[oth] + " or keeps the copy on hold."
                  : st === "waiting" && same
                    ? "R. Lindqvist changes the copy, or " + ap + " approves it with a reason or asks for changes again."
                    : st === "waiting"
                      ? ap + " approves this exact copy or asks for changes. Approval sends nothing: issuing is held."
                      : (c.id === 7 && !closed(c6) ? "A. Okafor can replace CPY-0006 with this copy. " : "none in GeFi. ") +
                        "Issuing is held. This share would also need the data owner’s approval.");
    const K3 = {
      ended: ["Ended", "on 10 Dec 2026"],
      revoked: ["Revoked", "by A. Okafor"],
      replaced: ["Replaced", "by CPY-0007"],
      blocked: ["Blocked", "see the reason below"],
      changes: ["Changes asked", "R. Lindqvist changes it next"],
      unconfirmed: ["Not approved", "waiting for A. Okafor to confirm"],
      nobody: ["Not approved", "no reviewer assigned"],
      waiting: [
        "Not approved",
        same ? "these terms were sent back" : up7 ? "CPY-0007 is approved instead" : (pr ? "sent back before; " : "") + "waiting for " + ap,
      ],
      approved: ["Approved", "not sent; issuing is held"],
    }[st];
    const k = (a, b) => (see ? [a, b] : ["None yet", "no copy prepared"]),
      holds = n.shown + " of " + all + " figures, " + n.withheld + " withheld",
      ks = [
        cl
          ? k("Nothing now", "this copy holds " + holds)
          : k(n.shown + " of " + all, n.withheld + " withheld" + (had.length ? ", " + had.length + " already opened" : "")),
        k(
          agree ? "Agree" : "Do not agree",
          agree ? "difference USD 0.00 to " + run.run : "differs by USD " + money(Math.abs(tc.netLessRun)),
        ),
        k(...K3),
        k(
          cl === "revoked" || cl === "replaced" ? T0 : dayText(c.date),
          cl === "revoked" || cl === "replaced"
            ? cl + (c.date === NOW.slice(0, 10) ? " before 17:00 UTC" : " before its last day")
            : cl
              ? "17:00 UTC"
              : "17:00 UTC; not issued",
        ),
      ];
    // two views
    const fold = ["people", "vendors", "weeks"],
      secs = q.rep.sections.map((x, i) => {
        const y = q.x.projection.sections[i],
          fo = fold.includes(x.id),
          op = !!s.op[x.id],
          w1 = x.rows.length ? whyOut(x.rows[0], c, q.p) : "";
        const L = x.rows.map((f) => ({
            t: f.label + (x.id === "teams" ? ", " + f.people + " people" : ""),
            v: U(f.cents),
            w:
              y.rows.some((r) => r.id === f.id) || fo
                ? ""
                : "Withheld. " +
                  whyOut(f, c, q.p) +
                  (had.some((h) => h.id === f.id) ? " S. Brandt already opened a version that shows it." : ""),
            c: f.caveat,
          })),
          R = y.rows.map((f) => ({ t: f.label, v: U(f.cents), c: f.caveat }));
        if (x.showTotal) L.push({ t: "Total", v: U(x.total), w: "", c: "" });
        if (y.total !== null) R.push({ t: "Total", v: U(y.total), c: "" });
        return {
          t: x.title,
          fold: fo,
          lw: "All " + x.rows.length + " withheld. " + w1,
          bt: (op ? "Hide " : "Show ") + x.rows.length,
          ba: (op ? "Hide " : "Show ") + x.rows.length + " figures: " + x.title,
          op: op ? "true" : "false",
          tg: () => set({ op: { ...s.op, [x.id]: !op } }),
          lOn: !fo || op,
          L,
          R,
          rOn: R.length > 0,
          rn: x.id === "cash" ? q.x.projection.note || "" : "",
          rw: y.withheld ? PL(y.withheld, "figure", "figures") + " withheld" : "",
        };
      });
    const nar = base.narrow,
      shL = !nar || s.nv === "full",
      shR = !nar || s.nv === "copy",
      full3 = "Open to R. Lindqvist, M. Haddad" + (named ? ", K. Osei" : "") + " and A. Okafor only";
    // the sum
    const t = trial(s.tr, c, had),
      TC = t.bad ? "var(--wa)" : "var(--prit)";
    // audience and approval words
    const endT = cl === "revoked" || cl === "replaced" ? T0 + ", " + cl + ". The last day was " + dayText(c.date) : at17(c.date),
      LK = c.kept[c.kept.length - 1],
      AT = cl ? "Closed. The audience can no longer change." : c.cnf ? "Confirmed by A. Okafor." : "Waiting for A. Okafor to confirm.",
      APT =
        cl === "ended"
          ? "Approved by M. Haddad on 3 Dec 2026. Access has ended."
          : cl
            ? c.dec && c.dec.ok
              ? "Approved by " + PEOPLE[c.dec.by] + ", then " + cl + "."
              : "Never approved, and " + cl + "."
            : c.dec
              ? c.dec.ok
                ? "Approved by " + PEOPLE[c.dec.by] + " on " + T0 + "."
                : PEOPLE[c.dec.by] + " asked for changes."
              : same
                ? "No approval stands. " + sent + ": " + QT(pr.x.why) + " Approving it now needs a reason."
                : c.kept.length
                  ? "No approval stands. The earlier " +
                    (LK.ok ? "approval" : "request for changes") +
                    " ended: " +
                    (LK.endBy || "") +
                    LK.end +
                    "." +
                    (LK.fp === short(q.x.digest) ? " The copy is again the one decided then, but it needs a new decision." : "")
                  : c.on
                    ? "Waiting for " + ap + "."
                    : ap + " is no longer assigned.";
    const cav = copyRows(q.x).filter((r) => r.caveat).length,
      shS = q.x.projection.sections.filter((x) => x.rows.length).length;
    const KD = (x) =>
      kv([
        ["Demo fingerprint", x.fp],
        ["For", "S. Brandt, " + x.purpose + ", until " + at17(x.date)],
        ["Withheld", x.n.withheld + " figures"],
        ...(x.why ? [["Reason", "“" + x.why + "”"]] : []),
        ...(x.bk.length ? [["Blocked then", wasOf(x)[0].toUpperCase() + wasOf(x).slice(1)]] : []),
        ...[...new Set(x.rows.map((y) => y.caveat).filter(Boolean))].map((y) => ["Note", y]),
        ...(x.note ? [["Added to copy", x.note]] : []),
        ["Policy", x.pol + " (demo)"],
        ["Source", "RPT-0044 version " + x.ver + ", " + REPORT[x.ver].run + ", " + REPORT[x.ver].review + ", DS-052"],
        ...x.rows.map((r) => [r.label, U(r.cents)]),
        ["Now", x.end ? "Ended: " + x.end : ""],
      ]).filter((y) => y.v);
    const kept = [7, 6, 5]
      .filter((i) => s.cs[i])
      .flatMap((i) => s.cs[i].kept.map((x, j) => ({ x, i, j })).reverse())
      .map(({ x, i, j }) => {
        const z = s.cs[i],
          e = closed(z),
          k0 = "kp" + i + "-" + j,
          nw =
            pr && same && x === pr.x
              ? "Same terms again"
              : x.end
                ? "No longer stands"
                : e
                  ? e === "ended"
                    ? "Ended 10 Dec 2026"
                    : e === "revoked"
                      ? "Revoked"
                      : "Replaced"
                  : x.ok
                    ? "Stands, not sent"
                    : "Waiting for changes";
        return {
          ...ex(k0, s.kp, k0),
          t: CID(i) + ": " + (x.ok ? "approved" : "changes asked") + " by " + PEOPLE[x.by],
          s: x.on + ", RPT-0044 version " + x.ver + ", " + x.n.shown + " figures shown",
          r: nw,
          col: x.end || e ? "var(--mu)" : "var(--prit)",
          tog: () => set({ kp: s.kp === k0 ? "" : k0 }),
          d: KD({ ...x, end: x.end || (e ? nw + (i === 5 ? ", 17:00 UTC" : "") : "") }),
        };
      });
    // revocation words
    const op_ = k5.length,
      acc = st === "approved";
    const RT = cl
      ? "Every later read is refused. What was already opened cannot be taken back."
      : acc
        ? "It would stop every later read. " +
          (op_
            ? "It would not reach " + PL(op_, "copy", "copies") + " already opened."
            : "Nothing has been opened yet, so it would stop everything.")
        : "Nothing yet. " + cid + " has no standing approval, so it opens nothing.";
    const R1 = "Every read in GeFi from that exact moment: now, later, or after the end of access.",
      R2 = op_
        ? PL(op_, "possible saved copy", "possible saved copies") +
          " of " +
          cid +
          ". Files that were saved, printed or passed on stay where they are."
        : "Files that were saved, printed or passed on. For " + cid + " there are none, because S. Brandt has not opened it.";
    const nt = [5, 6, 7]
      .filter((i) => s.cs[i])
      .map((i) => ({
        i,
        l: nOpen(i)
          .map((x) => x.at)
          .sort(),
      }))
      .filter((x) => x.l.length)
      .map((x) => ({ a: CID(x.i), b: "S. Brandt", c: String(x.l.length), d: stamp(x.l[0]) }));
    const ntL = (l) =>
        LST(l.map((x) => x.a + " (" + PL(Number(x.c), "possible saved copy", "possible saved copies") + ", first opened " + x.d + " UTC)")),
      nt1 = nt.filter((x) => x.a !== "CPY-0007");
    const r3 = c6.sup
      ? "A notice about the newer figures is now due to S. Brandt for " +
        ntL(nt1) +
        ". " +
        (nt1.length > 1 ? "These copies hold" : "This copy holds") +
        " the older figures. Sending it is held."
      : "If figures are corrected, a notice to S. Brandt for " + ntL(nt) + ". Sending it is held.";
    const lgs = [...s.rl].reverse(),
      d1 = figures(1),
      d2 = figures(2),
      diff = ["open_cash", "receipts", "net_13w", "close_cash"].map((i) => {
        const a = d1.find((f) => f.id === i),
          b = d2.find((f) => f.id === i),
          z = b.cents - a.cents;
        return { a: a.label, b: money(a.cents), c: money(b.cents), d: (z > 0 ? "+" : "") + money(z) };
      });
    const rp7 = c7 && stat(c7, s.r135) === "approved",
      rpP = c6.sup
        ? "CPY-0007 has replaced CPY-0006." + (rp7 ? "" : " But now " + SAY(c7, s.r135, s.cs))
        : c7
          ? SAY(c7, s.r135, s.cs) +
            (rp7 || closed(c6) ? "" : closed(c7) ? " It cannot replace CPY-0006." : " It can replace CPY-0006 only once it is approved.") +
            " CPY-0006 " +
            (closed(c6)
              ? "is already closed."
              : c6.dec && c6.dec.ok
                ? "can still be opened" + (closed(c7) ? "." : " until A. Okafor replaces it.")
                : "has no standing approval.")
          : "RPT-0044 version 2 holds the forecast known on 14 Dec 2026. " +
            (s.r135
              ? "REV-0135 is approved (test), so R. Lindqvist can prepare a copy."
              : "It is a draft until M. Haddad decides REV-0135, so it cannot be copied.");
    // files
    const f1 = scan(fileParts(fullRows(q.rep)), q.rep, q.x),
      f2 = scan(fileParts(copyRows(q.x), c.pl || null), q.rep, q.x),
      b1 = f1.filter((x) => x.found).length,
      b2 = f2.reduce((a, x) => a + x.found, 0);
    const S8 = ["Recipients", "Purpose", "Fields", "Location", "Retention", "Revocation", "Receipt", "Availability"],
      WY = [
        [
          "Read inside the workspace",
          "Stays in GeFi",
          "Proposed",
          [
            "Named members of PRJ-014",
            "Committee preparation",
            "The full report",
            "Stays in GeFi",
            "Ends with membership. No file is made",
            "The next read is refused",
            "One line for each read",
            "Proposed. Saved reports have no stored audience today",
          ],
        ],
        [
          "Copy for one person, totals only",
          "This page",
          "Calculated here",
          [
            "S. Brandt",
            c.purpose[0].toUpperCase() + c.purpose.slice(1),
            n.shown + " of " + all + " figures",
            "Made separately and kept in the private workspace",
            (cl
              ? { ended: "Access has ended", revoked: "Access was revoked", replaced: "Replaced by CPY-0007" }[cl]
              : "Until " + at17(c.date)) + ". Deleted 90 days after the project ends, or earlier on a deletion request. Decided by the owner on 23 Dec 2026 (#1257), not built, not reviewed by counsel",
            "Later reads are refused. Saved files cannot be recalled",
            "One line for each read, with its outcome",
            "Calculated on this page. Issuing is held. Each share also needs the data owner’s approval",
          ],
        ],
        [
          "File that can be saved, until a date",
          "Leaves GeFi",
          "Unavailable",
          [
            "A named person outside",
            "Work in their own tools",
            "The same " + n.shown + " figures, never rows",
            "Leaves GeFi",
            "Needs a deletion date and a confirmation of deletion",
            "Cannot recall a saved file",
            "A line for the download",
            "Unavailable. Each share needs the data owner’s approval and terms that allow it",
          ],
        ],
        [
          "Answers to approved questions",
          "Runs beside the data",
          "Unavailable",
          [
            "Named analysts",
            "Listed questions only",
            "Answers, never rows",
            "Runs beside the data",
            "Ends with the access",
            "Stops new questions at once",
            "One line for each question",
            "Unavailable. No such service exists and none is planned",
          ],
        ],
        [
          "Proof of a stated calculation (FZKML)",
          "Optional",
          "Unavailable",
          [
            "Someone who checks a statement",
            "Show that a named calculation ran on fixed inputs",
            "The statement and a proof, no rows",
            "Made beside the data",
            "A proof stays valid for the exact files it names",
            "A proof already given cannot be withdrawn",
            "The result of the check",
            "Unavailable. Not connected to GeFi runs. It would not show that the figures are right, or that nobody can be identified",
          ],
        ],
      ];
    const mk = (a, f) => (e) => set({ [a]: e.target.value, [f]: "", mg: null });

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
        is: m((k) => s.tab === k && (k === "primary" || !shut)),
        noT: !!shut && s.tab !== "primary",
        noH: shH,
        noP_:
          shT +
          " Nothing about the report is shown. Ask A. Okafor, the owner, for access. To continue, choose another person under Demo conditions on the Primary decision tab.",
        kpO: !shut,
        h1T: neu ? "Report copy" : "Copy of RPT-0044 for S. Brandt",
        h1P:
          (neu ? "" : "13-week cash summary, 1 Jan to 4 Apr 2027. S. Brandt is an external reviewer at Harbour Advisory (demo). ") +
          (shut ? "" : "In this demo it is 15 Dec 2026, 11:00 UTC. ") +
          "All data is fictional.",
        crumb: neu ? "Reports" : "Atlas Runway Plan / Reports / RPT-0044 / Copies",
        hdP: !neu && s.tab !== "loading",
        nc: NC,
        ncO: !cl,
        asC: !cl,
        see,
        shut,
        noP: !shut,
        non: s.non && !shut,
        k1: ks[0][0],
        k1s: ks[0][1],
        k2: ks[1][0],
        k2s: ks[1][1],
        k3: ks[2][0],
        k3s: ks[2][1],
        k4: ks[3][0],
        k4s: ks[3][1],
        hT: HT,
        hP: HP,
        nx: NX,
        cid,
        shH,
        shT,
        shP: "Nothing about the report is shown. Ask A. Okafor, the owner, for access. To continue, choose another person under Demo conditions.",
        cps: [5, 6, 7]
          .filter((i) => s.cs[i])
          .map((i) => ch(i === s.cp, CID(i) + { 5: ": earlier copy", 6: ": for S. Brandt", 7: ": newer figures" }[i], () => go(i))),
        nvs: [
          ["copy", cl ? "This copy" : "What S. Brandt would see"],
          ["full", "Full report"],
        ].map(([a, b]) => ch(a === s.nv, b, () => set({ nv: a }))),
        pH: cl ? "What this copy holds" : "What S. Brandt would see",
        nvT:
          s.nv === "copy"
            ? (cl ? "Showing this copy: " : "Showing what S. Brandt would see: ") + n.shown + " figures, " + n.withheld + " withheld."
            : "Showing the full report: " + all + " figures.",
        shL,
        shR,
        cols: nar ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)",
        secs,
        lH: run.id + " version " + ver + ", " + all + " figures, forecast known on " + run.known,
        lA: full3,
        rH: cid + ", " + n.shown + " figures shown, " + n.withheld + " withheld",
        rA: "Forecast known on " + run.known + ". Withheld figures are left out",
        tT: agree ? "The totals agree, using only the figures in the copy." : "The totals do not agree. Do not approve this copy.",
        c1: {
          t: "The categories add up to the net change",
          f:
            money(wo("receipts").cents) +
            " " +
            money(wo("payroll").cents).replace("\u2212", "\u2212 ") +
            " " +
            money(wo("suppliers").cents).replace("\u2212", "\u2212 ") +
            " = " +
            money(tc.category),
          r: df(tc.categoryLessNet),
          c: dc(tc.categoryLessNet),
        },
        c2: {
          t: "The net change matches the approved run",
          f:
            run.run +
            ", " +
            (ver === 1 ? "approved in REV-0134" : s.r135 ? "approved in REV-0135 (test)" : "not approved") +
            ": " +
            money(tc.run),
          r: df(tc.netLessRun),
          c: dc(tc.netLessRun),
        },
        c3: {
          t: "Opening plus change gives closing cash",
          f:
            money(wo("open_cash").cents) + " " + money(tc.net).replace("\u2212", "\u2212 ") + " = " + money(wo("open_cash").cents + tc.net),
          r: df(tc.openPlusNetLessClose),
          c: dc(tc.openPlusNetLessClose),
        },
        trOn: !!t.l,
        trNo: !t.l,
        tl: (t.l || []).map((x) => ({
          o: x.o,
          t: x.t,
          v: x.x === null ? "withheld" : U(x.x),
          c: x.x === null || x.c ? "var(--wa)" : "var(--tx)",
          b: x.x === null ? "2px dashed var(--wa)" : "1px solid var(--ln)",
        })),
        trC: TC,
        trL: t.L || "",
        trV: t.l ? U(t.v) : "",
        trN: t.N || "",
        qT: t.T,
        qP: t.P,
        trB:
          "S. Brandt also sees the section titles and how many figures each leaves out. “" +
          secs[3].rw +
          "” under " +
          secs[3].t +
          " tells them the size of the small group.",
        trS:
          s.tr === "dsp"
            ? "This answer is for the copy on this page. The tests change no copy."
            : "This test starts from policy DSP-r2 and version 1, not from any saved change. It changes no copy." +
              (c.id !== 6 || c.sal ? " " + cid + " above is different." : ""),
        opT: s.tr === "ops" ? "Operations is shown (test). Take it back" : "Show Operations to S. Brandt (test)",
        opP: s.tr === "ops" ? "true" : "false",
        opF: () => set({ tr: s.tr === "ops" ? "dsp" : "ops" }),
        trv: s.tr,
        setTr: (e) => set({ tr: e.target.value }),
        aT: AT,
        aRO: s.who !== "RL" || !!cl,
        aF: s.who === "RL" && !cl,
        aD: kv([
          ["Recipient", "S. Brandt, Harbour Advisory (demo)"],
          ["Audience", "Investment committee"],
          ["Purpose", c.purpose],
          [cl ? "Access ended" : "Access ends", endT],
          ["Policy", q.p.revision + " (demo), smallest group " + q.p.minimum],
          ["Figures", n.shown + " shown" + (c.sal ? ", Sales left out" : "")],
        ]),
        fR: s.fR,
        setR: mk("fR", "eR"),
        fD: s.fD,
        setD: mk("fD", "eD"),
        fP: s.fP,
        setP: mk("fP", "eP"),
        fS: s.fS,
        setS: () => set({ fS: !s.fS, mg: null }),
        eR: s.eR,
        eP: s.eP,
        eD: s.eD,
        save,
        conf,
        apT: APT,
        cov: kv([
          ["Figures", n.shown + " in " + shS + " sections, " + n.withheld + " withheld"],
          [
            "Notes",
            (cav === 2 ? "New funding, restricted cash" : PL(cav, "note", "notes")) + (q.x.projection.note ? ", added bridge note" : ""),
          ],
          ["Source", "RPT-0044 version " + ver + ", " + run.run + ", " + run.review + ", DS-052"],
          ["Forecast known on", run.known + (old ? ". A newer one, known on 14 Dec 2026, is not in it" : "")],
          ["Policy", q.p.revision + " (demo)"],
          ["For", "S. Brandt, " + c.purpose],
          [cl ? "Access ended" : "Access ends", endT],
          ["Demo fingerprint", short(q.x.digest)],
          ...(had.length
            ? [
                [
                  "Already opened",
                  LST(had.map((f) => f.label + ", " + U(f.cents))) + ", in a version of " + LST([...new Set(had.map((f) => f.cid))]),
                ],
              ]
            : []),
          ...(pr
            ? [
                [
                  "Sent back",
                  CID(pr.id) +
                    " by " +
                    prW +
                    ": " +
                    QT(pr.x.why) +
                    " " +
                    (pr.terms ? "The terms are the same." : ag ? "This copy again " + ag + "." : "Changed since.") +
                    (goT ? " " + goT.trim() : "") +
                    (moT ? " " + moT.trim() : ""),
                ],
              ]
            : []),
          ...(c.id === 7 && !cl
            ? [["Against CPY-0006", dif.length ? dif.join("; ").replace(/^i/, "I") : "Same purpose, last day and choice of figures"]]
            : []),
          ...(cl ? [] : [["Not covered", "DS-052 terms, S. Brandt’s identity, the data owner’s approval of this share"]]),
        ]),
        apO: !cl && !c.dec,
        wyL: same ? "Reason, needed to approve or to ask for changes" : "Reason, needed to ask for changes",
        why: s.why,
        setWhy: mk("why", "eW"),
        eW: s.eW,
        appr,
        chgs,
        asT: s.as ? "Hide history and reviewer" : "History and reviewer",
        asP: s.as ? "true" : "false",
        asF: () => set({ as: !s.as }),
        asO: s.as,
        hist: (c.hs.length
          ? c.hs
          : [
              "3 Dec 2026, M. Haddad: approved the exact copy.",
              "4 Dec 2026, S. Brandt: opened it once.",
              "10 Dec 2026: access ended at 17:00 UTC.",
            ]
        ).map((t) => ({ t })),
        asB: c.on ? "End the assignment of " + ap : "Name " + PEOPLE[oth] + " to approve",
        asGo,
        kept,
        hasKept: kept.length > 0,
        rT: RT,
        r1: R1,
        r2: R2,
        r3,
        rW: s.rW,
        setRW: (e) => set({ rW: e.target.value, mg: null }),
        rC: s.rC,
        setRC: (e) => set({ rC: e.target.value, mg: null }),
        read,
        rvR: s.rvR,
        setRv: mk("rvR", "eV"),
        eV: s.eV,
        rev,
        rpP,
        mk7: !c7,
        mk7F,
        sw7: !!c7 && !closed(c6) && !closed(c7),
        sw7F,
        df: s.df,
        dfT: s.df ? "Hide what changed" : "See what changed",
        dfP: s.df ? "true" : "false",
        dfF: () => set({ df: !s.df }),
        dfO: s.df,
        dfC: s.r135 ? "" : " (version 2 is a draft)",
        diff,
        rlog: (s.rlA ? lgs : lgs.slice(0, 4)).map((x) => ({
          a: x.grant,
          b: stamp(x.at),
          c: OUTCOME[x.outcome] + (x.at === NOW ? " (test)" : ""),
        })),
        rlM: lgs.length > 4,
        rlT: s.rlA ? "Show the latest 4" : "Show all " + lgs.length + " reads",
        rlP: s.rlA ? "true" : "false",
        rlF: () => set({ rlA: !s.rlA }),
        fT:
          b1 +
          " of " +
          f1.length +
          " places give protected items away if columns are only hidden. The new copy has " +
          (b2 ? PL(b2, "item", "items") + ", so it is blocked." : "none."),
        flT: s.fo ? "Hide the " + f1.length + " places" : "Show the " + f1.length + " places",
        flP: s.fo ? "true" : "false",
        flF: () => set({ fo: !s.fo }),
        flO: !!s.fo,
        files: f1.map((x, i) => ({ a: x.name, b: String(x.found), c: f2[i].found ? f2[i].found + " found" : "0" })),
        ways: WY.map((w, i) => {
          const id = "wy" + i + "-1553";
          return {
            ...ex(id, s.wy, id),
            t: w[0],
            s: w[1],
            r: w[2],
            col: w[2] === "Unavailable" ? "var(--mu)" : "var(--prit)",
            tog: () => set({ wy: s.wy === id ? "" : id }),
            d: kv(w[3].map((x, j) => [S8[j], x + "."])),
          };
        }),
        mk6: () => {
          const w = may(s.who, "prepare");
          if (w) return no("0", w);
          const cs = COPIES();
          cs[6] = C0(6, { hs: [T0 + ", R. Lindqvist: prepared the copy."] });
          act("R. Lindqvist prepared CPY-0006.", { ...E0, non: false, cp: 6, cs, ...F0(cs[6]) });
          foc("out1553");
        },
        who: s.who,
        setWho: (e) => {
          set({ ...E0, who: e.target.value, ...F0(c), why: "", rvR: "", as: false });
        },
        dcO: see && !cl,
        dcR: see && !(c7 && c6.sup && closed(c7)),
        pl: c.pl,
        setPl: (e) => {
          const v = e.target.value;
          if (v !== c.pl) dem({ pl: v }, v ? "a hidden marker was planted, " + v : "the hidden marker was removed");
        },
        cent: c.cent,
        setCent: () => dem({ cent: !c.cent }, c.cent ? "the run figure was put back" : "the run figure was changed by USD 0.01"),
        r135: s.r135,
        setR135,
        ...Object.fromEntries(["A", "P", "R", "V", "N", "0"].map((x) => ["m" + x, s.mg && s.mg.k === x ? s.mg.t : ""])),
        back: {
          next: this.back({ who: "MH" }, "ap1553"),
          empty: this.back({ who: "RL", non: true }, "nt1553"),
          denied: this.back({ who: "JP" }, "x1553"),
          stale: this.back({ who: "AO", cs: V6(), fD: "14 Jan 2027" }, "ap1553"),
          rec: this.back({ who: "RL", cp: 5, fD: "10 Dec 2026" }, "out1553"),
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
