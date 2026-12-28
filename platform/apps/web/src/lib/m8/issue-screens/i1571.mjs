// #1571 Redacted application package and approval: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    copy = (v) => JSON.parse(JSON.stringify(v));
  const NOW = "2026-12-15T11:00:00Z";
  const T = {
    now: NOW,
    r2sent: "2026-12-14T14:30:00Z",
    r2back: "2026-12-14T15:00:00Z",
    answerDue: "2027-01-08T23:59:59Z",
    cut: "2026-12-16T06:00:00Z",
    revised: "2026-12-18T11:00:00Z",
    grantEnd: "2027-02-01T00:00:00Z",
    lastSecond: "2027-02-26T21:59:59Z",
    deadline: "2027-02-26T22:00:00Z",
  };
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
    const s = typeof v === "string" ? v : canon(v);
    let a = 0x811c9dc5,
      b = 0x1b873593;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = Math.imul(b ^ c, 0x5bd1e995);
      b ^= b >>> 13;
    }
    const h = (x) => (x >>> 0).toString(16).padStart(8, "0");
    return h(a) + h(b);
  };
  const toCents = (raw) => {
    const t = String(raw ?? "").trim();
    if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(t)) return null;
    const [w, f = ""] = t.replace(/,/g, "").split(".");
    const n = Number(w) * 100 + Number(f.padEnd(2, "0"));
    return Number.isSafeInteger(n) && n > 0 && n <= 1e11 ? n : null;
  };
  const money = (c) => {
    const n = Math.abs(c);
    return (c < 0 ? "\u2212" : "") + String(Math.floor(n / 100)).replace(/\B(?=(\d{3})+$)/g, ",") + "." + String(n % 100).padStart(2, "0");
  };
  const sum = (a) => a.reduce((n, x) => n + x, 0);

  const NOTICES = {
    3: {
      id: "NTC-0912",
      revision: 3,
      state: "open",
      deadline: T.deadline,
      currency: "USD",
      floor: 5000000,
      ceiling: 15000000,
      matchBps: 2000,
    },
    4: {
      id: "NTC-0912",
      revision: 4,
      state: "open",
      deadline: T.deadline,
      currency: "USD",
      floor: 5000000,
      ceiling: 5500000,
      matchBps: 2000,
    },
  };
  const GAP = {
    id: "CALC-0118",
    projectId: "PRJ-023",
    currency: "USD",
    need: 4500000,
    breach: "2027-02-12",
    runs: ["RUN-2340", "RUN-2341"],
    print: "f26eb3dca86b5e53",
  };
  const SHARE = {
    name: "Cash totals for a funder",
    by: "okafor",
    from: "2026-12-09T00:00:00Z",
    until: "2027-04-01T00:00:00Z",
    runs: GAP.runs,
  };
  const shareable = (at) => (at >= SHARE.from && at < SHARE.until ? SHARE.runs : []);
  const GRANTS = {
    haddad: { from: "2026-12-01T00:00:00Z", until: T.grantEnd },
    osei: { from: "2027-01-04T00:00:00Z", until: "2027-04-01T00:00:00Z" },
  };
  const MAY = {
    see: ["lindqvist", "haddad", "okafor", "osei"],
    edit: ["lindqvist"],
    answer: ["okafor"],
    exportFile: ["lindqvist", "okafor"],
  };
  const maySee = (who, at) => (who === "osei" ? at >= GRANTS.osei.from && at < GRANTS.osei.until : MAY.see.includes(who));

  const line = (id, label, cents, funding, confidential, source, owner, question = null) => ({
    id,
    label,
    cents,
    funding,
    confidential,
    source,
    owner,
    question,
  });
  const claim = (id, text, source, owner, disclosure, generated, read) => ({ id, text, source, owner, disclosure, generated, read });
  const doc = (id, title, version, disclosure, inside = []) => ({ id, title, version, disclosure, inside });
  const base = () => ({
    id: "APP-0021",
    revision: 2,
    projectId: "PRJ-023",
    applicant: "Northwind Field Research, Inc. (demo)",
    preparedBy: "lindqvist",
    audience: "Regional Resilience Fund (demo), application reviewers",
    notice: { id: "NTC-0912", revision: 3 },
    calculation: "CALC-0118",
    currency: "USD",
    requested: 6000000,
    match: 1200000,
    budget: [
      line("L1", "Field and analysis staff", 4200000, "requested", false, "DOC-2101, project plan, staffing table", "R. Lindqvist"),
      line("L2", "Tide sensor licence, negotiated price", 650000, "requested", true, "DS-071, supplier quote", "A. Okafor"),
      line("L3", "Cloud computing, negotiated rate", 350000, "requested", true, "DS-072, supplier quote", "A. Okafor"),
      line("L4", "Travel to the survey sites", 800000, "requested", false, null, "R. Lindqvist"),
      line("L5", "Staff time paid by the project", 1200000, "match", false, null, "A. Okafor", "CND-08"),
    ],
    milestones: [
      { id: "A", title: "Field survey finished", due: "2027-06-30" },
      { id: "B", title: "Flood maps finished", due: "2027-09-30" },
    ],
    claims: [
      claim("C1", "The study maps flood risk at three coastal sites.", "DOC-2101, project plan", "R. Lindqvist", "permitted", false, true),
      claim("C2", "Travel covers two visits to each of the three sites.", null, "R. Lindqvist", "permitted", false, true),
      claim(
        "C3",
        "The flood maps will be open for anyone to use.",
        "DOC-2104, data handling plan",
        "R. Lindqvist",
        "permitted",
        true,
        false,
      ),
      claim("C4", "Tide table extract, 2016 to 2025.", "DS-073, licensed tide data", "A. Okafor", "unlicensed", false, true),
      claim("C5", "The project needs USD 45,000.00 before payroll on 12 Feb 2027.", "CALC-0118", "A. Okafor", "confidential", false, true),
    ],
    required: [
      ["DOC-2101", "Project plan"],
      ["DOC-2102", "Budget workbook"],
      ["DOC-2103", "Company registration"],
      ["DOC-2104", "Data handling plan"],
      ["DOC-2105", "Letter of support"],
    ],
    docs: [
      doc("DOC-2101", "Project plan", 1, "permitted"),
      doc("DOC-2102", "Budget workbook", 1, "permitted", [
        { place: "Hidden column", what: "Prices of the two confidential lines" },
        { place: "Document properties", what: "Internal folder name" },
      ]),
      doc("DOC-2103", "Company registration", 1, "permitted"),
      doc("DOC-2104", "Data handling plan", 1, "permitted"),
      doc("DOC-2106", "Payroll register", 1, "confidential"),
    ],
  });
  const FIXES = {
    letter: (a) => {
      if (!a.docs.some((d) => d.id === "DOC-2105")) a.docs.push(doc("DOC-2105", "Letter of support", 1, "permitted"));
      a.docs.sort((x, y) => cmp(x.id, y.id));
    },
    travel: (a) => {
      a.budget.find((l) => l.id === "L4").source = "DS-074, travel plan, two visits to each site";
      a.claims.find((c) => c.id === "C2").source = "DS-074, travel plan";
    },
    draft: (a) => {
      a.claims.find((c) => c.id === "C3").read = true;
    },
    workbook: (a) => {
      const d = a.docs.find((x) => x.id === "DOC-2102");
      d.version = 2;
      d.inside = [];
    },
  };
  const R2 = base();
  const fix = (app, names = Object.keys(FIXES)) => {
    const a = copy(app);
    names.forEach((n) => FIXES[n](a));
    return a;
  };
  const R3 = { ...fix(R2), revision: 3 };
  const reduce = (app) => {
    const a = copy(app);
    a.revision = 4;
    a.notice.revision = 4;
    a.requested = 5500000;
    const l = a.budget.find((x) => x.id === "L4");
    l.cents = 300000;
    l.source = "DS-074, travel plan version 2, one visit to each site";
    const c = a.claims.find((x) => x.id === "C2");
    c.text = "Travel covers one visit to each of the three sites.";
    c.source = "DS-074, travel plan version 2";
    return a;
  };
  const R4 = reduce(R3);

  function preview(a) {
    const part = (f) => a.budget.filter((l) => l.funding === f);
    const budget = ["requested", "match"].flatMap((f) => {
      const open = part(f)
          .filter((l) => !l.confidential)
          .map((l) => ({ label: l.label, cents: l.cents, funding: f })),
        closed = part(f).filter((l) => l.confidential);
      return closed.length ? [...open, { label: "Other project costs", cents: sum(closed.map((l) => l.cents)), funding: f }] : open;
    });
    return copy({
      applicationId: a.id,
      applicant: a.applicant,
      audience: a.audience,
      notice: a.notice,
      calculation: "fingerprint " + (a.calculation === GAP.id ? GAP.print : fp(a.calculation)),
      currency: a.currency,
      requested: a.requested,
      match: a.match,
      budget,
      milestones: a.milestones,
      claims: a.claims
        .filter((c) => c.disclosure === "permitted" && c.source !== null)
        .map((c) => ({ text: c.text, source: "fingerprint " + fp(c.source) })),
      docs: a.docs
        .filter((d) => d.disclosure === "permitted")
        .map((d) => ({ id: d.id, title: d.title, fingerprint: fp([d.id, d.version, d.inside]) })),
    });
  }
  const packageFp = (a) => fp(preview(a));
  const internalFp = (a) => {
    const { revision, ...rest } = a;
    return fp(rest);
  };

  function problems(a) {
    const out = [],
      part = (f) => a.budget.filter((l) => l.funding === f);
    if (sum(part("requested").map((l) => l.cents)) !== a.requested) out.push("budget_does_not_match_request");
    if (sum(part("match").map((l) => l.cents)) !== a.match) out.push("budget_does_not_match_contribution");
    a.claims
      .filter((c) => c.disclosure === "permitted")
      .forEach((c) => {
        if (c.source === null) out.push("claim_unsupported:" + c.id);
        if (c.generated && !c.read) out.push("claim_unreviewed_draft:" + c.id);
      });
    a.required.forEach(([id]) => {
      if (!a.docs.some((d) => d.id === id && d.disclosure === "permitted")) out.push("attachment_missing:" + id);
    });
    ["requested", "match"].forEach((f) => {
      const c = part(f).filter((l) => l.confidential);
      if (c.length === 1) out.push("confidential_line_exposed:" + c[0].id);
    });
    a.budget.forEach((l) => {
      if (!l.confidential && l.source === null && l.question === null) out.push("line_unsupported:" + l.id);
    });
    a.docs.filter((d) => d.disclosure === "permitted" && d.inside.length).forEach((d) => out.push("hidden_content:" + d.id));
    leaks(a).forEach((id) => out.push("restricted_text:" + id));
    return out.sort(cmp);
  }
  function leaks(a) {
    const secret = a.budget.filter((l) => l.confidential),
      squash = (s) => s.toLowerCase().replace(/(\d),(?=\d{3})/g, "$1");
    const hit = (text) =>
      secret.some((l) => {
        const t = squash(text),
          whole = String(Math.floor(l.cents / 100)),
          c = String(l.cents % 100).padStart(2, "0");
        return (
          t.includes(squash(l.label)) ||
          new RegExp("(^|[^0-9.])" + whole + (c === "00" ? "(\\.00?)?" : "\\." + c) + "(?![0-9]|\\.[0-9])").test(t)
        );
      });
    return [
      ...a.budget.filter((l) => !l.confidential && hit(l.label)).map((l) => l.id),
      ...a.claims.filter((c) => c.disclosure === "permitted" && hit(c.text)).map((c) => c.id),
      ...a.milestones.filter((m) => hit(m.title)).map((m) => "milestone " + m.id),
    ];
  }
  const matchNeeded = (requested, bps) => Math.ceil((requested * bps) / 10000);
  function noticeProblems(a, n, at) {
    const out = [];
    if (n.id !== a.notice.id || n.revision !== a.notice.revision) out.push("notice_changed");
    if (n.state !== "open") out.push("notice_not_open");
    if (Date.parse(at) >= Date.parse(n.deadline)) out.push("deadline_passed");
    if (n.currency !== a.currency) out.push("notice_currency_mismatch");
    else {
      if (a.requested > n.ceiling) out.push("above_notice_ceiling");
      if (a.requested < n.floor) out.push("below_notice_minimum");
      if (a.match < matchNeeded(a.requested, n.matchBps)) out.push("match_below_notice");
    }
    return out;
  }
  const active = (who, at) =>
    !!GRANTS[who] && Date.parse(at) >= Date.parse(GRANTS[who].from) && Date.parse(at) < Date.parse(GRANTS[who].until);

  function decide(a, n, who, at, input) {
    const no = (why) => ({ ok: false, why });
    if (!maySee(who, at)) return no("not_found");
    if (who === a.preparedBy) return no("approval_not_independent");
    if (!GRANTS[who]) return no("not_a_reviewer");
    if (!active(who, at)) return no("reviewer_grant_inactive");
    if (input.packageFp !== packageFp(a) || input.internalFp !== internalFp(a)) return no("approval_for_another_package");
    if (!["approve", "changes"].includes(input.decision)) return no("decision_missing");
    if (String(input.reason ?? "").trim().length < 10) return no("reason_too_short");
    const conditions = copy(input.conditions ?? []);
    if (input.decision === "approve") {
      if (problems(a).length || noticeProblems(a, n, at).length) return no("package_has_faults");
      if (a.budget.some((l) => l.source === null && l.question && !conditions.some((c) => c.id === l.question)))
        return no("open_question_not_a_condition");
    }
    return {
      ok: true,
      approval: {
        packageFp: input.packageFp,
        internalFp: input.internalFp,
        reviewer: who,
        at,
        decision: input.decision,
        reason: input.reason.trim(),
        conditions,
        dissent: copy(input.dissent ?? []),
      },
    };
  }

  function reasons(a, approval, n, ctx) {
    if (!maySee(ctx.who, ctx.at)) return ["not_found"];
    const out = problems(a);
    if (!ctx.noticeChecked) out.push("notice_not_rechecked");
    out.push(...noticeProblems(a, n, ctx.at));
    if (ctx.gapChanged) out.push("gap_changed");
    if (GAP.projectId !== a.projectId) out.push("gap_for_another_project");
    GAP.runs.forEach((r) => {
      if (!ctx.runsApproved.includes(r)) out.push("gap_source_not_current:" + r);
    });
    // [demo, owner rule] each use needs its own review: a review for board cash use only does not count here
    GAP.runs.forEach((r) => {
      if (!ctx.runsForApplication.includes(r)) out.push("gap_source_other_use:" + r);
    });
    GAP.runs.forEach((r) => {
      if (!(ctx.runsShareable || []).includes(r)) out.push("gap_source_not_shareable:" + r);
    });
    if (!approval) out.push("not_approved");
    else {
      if (approval.packageFp !== packageFp(a)) out.push("approval_for_another_package");
      else if (approval.internalFp !== internalFp(a)) out.push("hidden_part_changed");
      if (approval.decision !== "approve") out.push("not_approved");
      if (approval.reviewer === a.preparedBy) out.push("approval_not_independent");
      // [demo, owner rule] the right to review must be valid when the reviewer decides. If it ends later, the approval still counts for this exact content
      if (Date.parse(approval.at) > Date.parse(ctx.at) || !active(approval.reviewer, approval.at))
        out.push("reviewer_grant_inactive");
      approval.conditions
        .filter((c) => !c.met)
        .forEach((c) => out.push((Date.parse(ctx.at) > Date.parse(c.due) ? "condition_overdue:" : "condition_outstanding:") + c.id));
    }
    return [...new Set(out)].sort(cmp);
  }
  function exportFile(a, approval, n, ctx) {
    if (maySee(ctx.who, ctx.at) && !MAY.exportFile.includes(ctx.who)) return { made: false, why: ["not_an_exporter"] };
    const why = reasons(a, approval, n, ctx);
    if (why.length) return { made: false, why };
    if (ctx.fail) return { made: false, why: ["file_not_written"] };
    return { made: true, bytes: canon(preview(a)), packageFp: packageFp(a), label: "Ready for manual submission", submitted: false };
  }
  function verifyFile(bytes, wanted) {
    let v;
    try {
      v = JSON.parse(bytes);
    } catch {
      return ["file_unreadable"];
    }
    if (!v || !Array.isArray(v.budget)) return ["file_unreadable"];
    const out = [];
    if (canon(v) !== bytes || fp(v) !== wanted) out.push("file_changed");
    const t = (f) => sum(v.budget.filter((l) => l.funding === f).map((l) => l.cents));
    if (t("requested") !== v.requested) out.push("request_does_not_add_up");
    if (t("match") !== v.match) out.push("match_does_not_add_up");
    return out;
  }
  const reconcile = (a) =>
    ["requested", "match"].map((f) => {
      const full = sum(a.budget.filter((l) => l.funding === f).map((l) => l.cents)),
        shown = sum(
          preview(a)
            .budget.filter((l) => l.funding === f)
            .map((l) => l.cents),
        );
      return { funding: f, full, shown, difference: shown - full };
    });
  const coverage = (cents, on) => {
    const timing = on === null ? "unknown" : on < GAP.breach ? "before_breach" : on === GAP.breach ? "breach_day" : "after_breach",
      left = Math.max(0, GAP.need - cents);
    return {
      need: GAP.need,
      breach: GAP.breach,
      timing,
      low: timing === "before_breach" || timing === "breach_day" ? left : GAP.need,
      remaining: timing === "before_breach" ? left : GAP.need,
    };
  };
  const checklist = (a) =>
    a.required.map(([id, title]) => ({ id, title, present: a.docs.some((d) => d.id === id && d.disclosure === "permitted") }));
  const DISSENT = [{ who: "T. Weber, independent validator", text: "Three months between the survey and the maps is short." }];
  const REVIEW2 = decide(R2, NOTICES[3], "haddad", T.r2back, {
    packageFp: packageFp(R2),
    internalFp: internalFp(R2),
    decision: "changes",
    reason: "Attach the letter of support and show how the travel amount was worked out.",
  }).approval;

  const SAY = {
    budget_does_not_match_request: "The requested lines do not add up to the amount requested.",
    budget_does_not_match_contribution: "The match lines do not add up to the match.",
    claim_unsupported: "A statement has no source.",
    claim_unreviewed_draft: "A drafted sentence has not been read by a person.",
    attachment_missing: "A required document is missing.",
    confidential_line_exposed:
      "Only one line is confidential, so the merged amount would show its price. Merge it with another line, or agree to show it.",
    line_unsupported: "A budget line has no source.",
    hidden_content: "A document still has hidden content.",
    restricted_text: "Text for the funder names a confidential line or its amount.",
    notice_changed: "The notice has a newer revision than the one this application uses.",
    notice_not_open: "The notice is not open.",
    deadline_passed: "The deadline has passed.",
    notice_currency_mismatch: "The notice uses another currency.",
    above_notice_ceiling: "The request is above the maximum in the notice.",
    below_notice_minimum: "The request is below the minimum in the notice.",
    match_below_notice: "The match is smaller than the notice requires.",
    notice_not_rechecked: "The notice could not be checked again just now.",
    gap_changed: "The cash calculation changed.",
    gap_for_another_project: "The cash calculation is for another project.",
    gap_source_not_current: "A cash run behind the calculation is no longer approved.",
    gap_source_other_use:
      "A cash run behind the calculation was reviewed for another use only. A funding application needs its own review.",
    gap_source_not_shareable: "The data of a cash run behind the calculation may not be shared outside the project now.",
    not_approved: "A reviewer has not approved this revision.",
    approval_for_another_package: "The approval was for different content.",
    hidden_part_changed: "A part the funder cannot see changed after the approval.",
    approval_not_independent: "The person who prepared the application cannot review it.",
    not_a_reviewer: "This person has no right to review.",
    reviewer_grant_inactive: "The reviewer had no right to review at the time of the decision.",
    condition_outstanding: "A condition of the approval is still open.",
    condition_overdue: "A condition of the approval is overdue.",
    not_found: "There is nothing to show here.",
    not_an_exporter: "Only the preparer or the project owner can make the file.",
    file_not_written: "The file could not be written. The draft is unchanged.",
    package_has_faults: "Correct the listed points before approving.",
    open_question_not_a_condition: "The open question about the match must be a condition of the approval.",
    reason_too_short: "Give a reason of at least 10 characters.",
    decision_missing: "Choose a decision.",
    file_unreadable: "This is not a readable package file.",
    file_changed: "The file differs from the approved one.",
    request_does_not_add_up: "The lines in the file do not add up to the request.",
    match_does_not_add_up: "The match lines in the file do not add up.",
  };
  const say = (code) => SAY[code.split(":")[0]] || code;
  return {
    NOW,
    T,
    NOTICES,
    GAP,
    GRANTS,
    SHARE,
    shareable,
    MAY,
    R2,
    R4,
    FIXES,
    fix,
    reduce,
    copy,
    canon,
    fp,
    toCents,
    money,
    preview,
    packageFp,
    internalFp,
    problems,
    leaks,
    matchNeeded,
    noticeProblems,
    active,
    maySee,
    decide,
    reasons,
    exportFile,
    verifyFile,
    reconcile,
    coverage,
    checklist,
    DISSENT,
    REVIEW2,
    SAY,
    say,
  };
})();
const kv = (a) => a.map(([k, v]) => ({ k, v }));
const AMB = "var(--wa)",
  RED = "var(--bad)",
  BLU = "var(--prit)",
  GRY = "var(--mu)";
const $ = R.money,
  U = (c) => "USD " + $(c),
  T = R.T;
const day = (d) => Number(d.slice(8, 10)) + " " + MO[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4),
  when = (a) => day(a) + ", " + a.slice(11, 16) + " UTC";
const isDay = (d) =>
  /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d + "T00:00:00Z")) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
const PAY0 = "2027-02-01",
  PAY9 = "2027-05-02",
  ANSW = "“Staff time that the project pays, confirmed by the treasurer”";
const bankDay = (d) => {
  if (!isDay(d)) return "Enter a full date with a four-digit year.";
  if (d < PAY0 || d > PAY9) return "Choose a date from " + day(PAY0) + " to " + day(PAY9) + ".";
  const w = new Date(d + "T00:00:00Z").getUTCDay(),
    x = w === 6 ? "a Saturday" : w === 0 ? "a Sunday" : d === "2027-02-15" ? "a US bank holiday" : "";
  return x ? day(d) + " is " + x + ". Money does not settle on that day." : "";
};
const NM = { lindqvist: "R. Lindqvist", haddad: "M. Haddad", okafor: "A. Okafor", osei: "K. Osei", park: "J. Park" };
const and_ = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  pl_ = (n, a, b) => n + " " + (n === 1 ? a : b),
  low = (t) => (/^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t),
  add = (a, b) => a + b;
const last = (a) => a[a.length - 1];
// ---- the kept data and the only functions that change it
const D0 = {
  at: T.now,
  ans: {},
  file: null,
  revs: [
    { rev: 1, first: true, app: null, by: "lindqvist", at: "2026-12-07T09:00:00Z", st: "draft", sent: [], decs: [], files: [] },
    {
      rev: 2,
      app: R.R2,
      by: "lindqvist",
      at: T.r2sent,
      st: "changes",
      sent: [{ at: T.r2sent, to: ["haddad"] }],
      decs: [R.REVIEW2],
      files: [],
    },
  ],
};
const cur = (d) => last(d.revs),
  notice = (d) => R.NOTICES[d.at >= T.cut ? 4 : 3];
const upd = (d, o) => ({ ...d, revs: [...d.revs.slice(0, -1), { ...cur(d), ...o }] });
const doEdit = (d, f) => {
  const c = cur(d),
    z = R.copy(c.app),
    a = f(z) || z;
  if (R.internalFp(a) === R.internalFp(c.app)) return null;
  return c.st === "draft"
    ? upd(d, { app: { ...a, revision: c.rev }, ch: d.at })
    : {
        ...d,
        revs: [
          ...d.revs,
          { rev: c.rev + 1, app: { ...a, revision: c.rev + 1 }, by: "lindqvist", at: d.at, st: "draft", sent: [], decs: [], files: [] },
        ],
      };
};
const reviewers = (at) => ["haddad", "osei"].filter((w) => R.active(w, at)),
  names = (a) => a.map((w) => NM[w]).join(" or ");
const doSend = (d) => upd(d, { st: "sent", sent: [...cur(d).sent, { at: d.at, to: reviewers(d.at) }] });
const QDUE = T.answerDue.slice(0, 10),
  answered = (d, match) => !!d.ans[match];
// by: who moved the due date past the day on which the answer was first due
const cond = (match, due, met, by) => ({
  id: "CND-08",
  match,
  due: due + "T23:59:59Z",
  by: due > QDUE ? by : "",
  met,
  owner: "A. Okafor",
  text: "A. Okafor confirms where the match of " + U(match) + " comes from (question QST-0011).",
});
const doDecide = (d, who, x) => {
  const c = cur(d),
    r = R.decide(c.app, notice(d), who, d.at, { ...x, dissent: R.DISSENT });
  return r.ok
    ? { ok: true, d: upd(d, { st: r.approval.decision === "approve" ? "approved" : "changes", decs: [...c.decs, r.approval] }) }
    : r;
};
const doAnswer = (d) => ({ ...d, ans: { ...d.ans, [cur(d).app.match]: d.at } });
const dueT = (z) => "Due " + day(z.due) + (z.by ? ", extended from " + day(QDUE) + " by " + NM[z.by] : "") + ".";
const lateT = (at, z) => (at > z.due ? ", late" : at > T.answerDue ? ", after the original date" : "");
const metT = (d, z) => {
  const at = d.ans[z.match];
  return "Met on " + day(at) + lateT(at, z) + ".";
};
const prevCond = (d, match) =>
  last(
    d.revs
      .flatMap((q) => q.decs)
      .flatMap((q) => q.conditions)
      .filter((q) => q.match === match),
  );
const lastDec = (d, c) => {
  const x = last(c.decs);
  return x ? { ...x, conditions: x.conditions.map((q) => ({ ...q, met: answered(d, q.match) })) } : null;
};

const noteOf = (d, f) => (f === "closed" ? { ...notice(d), state: "closed" } : notice(d));
const ctx = (d, f, who, go) => ({
  who,
  at: d.at,
  runsApproved: f === "run" ? ["RUN-2340"] : R.GAP.runs,
  runsForApplication: f === "board" ? ["RUN-2340"] : R.GAP.runs,
  runsShareable: R.shareable(d.at).filter((q) => f !== "share" || q !== "RUN-2341"),
  gapChanged: f === "calc",
  noticeChecked: !(go && f === "notice"),
  fail: !!go && f === "write",
});
// a decision to ask for changes approves nothing, so there is no right and no condition to test
const real = (dec, why) =>
  dec && dec.decision !== "approve"
    ? why.filter((w) => !hasC([w], "approval_not_independent", "reviewer_grant_inactive", "condition_outstanding", "condition_overdue"))
    : why;
const doFile = (d, f, who) => {
  const c = cur(d);
  const dec = lastDec(d, c),
    r = R.exportFile(c.app, dec, noteOf(d, f), ctx(d, f, who, true));
  return r.made ? r : { ...r, why: real(dec, r.why) };
};
const keepFile = (d, x, who) => {
  const f = { rev: cur(d).rev, bytes: x.bytes, fp: x.packageFp, at: d.at, by: who };
  return { ...upd(d, { files: [...cur(d).files, f] }), file: f };
};
// ---- one status, read by the headline, the figures, the list, the checks and the messages
const GRP = {
  letter: ["attachment_missing"],
  travel: ["claim_unsupported:C2", "line_unsupported:L4"],
  workbook: ["hidden_content"],
  draft: ["claim_unreviewed_draft"],
};
const is_ = (code, k) => code === k || code.split(":")[0] === k,
  hasC = (w, ...k) => w.some((c) => k.some((q) => is_(c, q)));
const APV = [
  "not_approved",
  "approval_for_another_package",
  "hidden_part_changed",
  "approval_not_independent",
  "reviewer_grant_inactive",
  "condition_outstanding",
  "condition_overdue",
];
const linesum = (a) =>
  a.budget
    .filter((l) => l.funding === "requested")
    .map((l) => l.cents)
    .reduce(add, 0);
const status = (d, f) => {
  const c = cur(d),
    a = c.app,
    n = noteOf(d, f),
    dec = lastDec(d, c),
    why = real(dec, R.reasons(a, dec, n, ctx(d, f, "okafor", false))),
    dead = hasC(why, "deadline_passed", "notice_not_open"),
    faults = why.filter((w) => !hasC([w], ...APV)),
    grp = Object.keys(GRP).filter((g) => hasC(why, ...GRP[g]));
  const over = hasC(why, "above_notice_ceiling") ? a.requested - n.ceiling : 0,
    asked = c.st === "sent" ? last(c.sent).to.filter((w) => R.active(w, d.at)) : [],
    fileOk = !!d.file && d.file.rev === c.rev && d.file.fp === R.packageFp(a) && !why.length && !!dec && d.file.at >= dec.at;
  const ap = dec && dec.decision === "approve" ? dec : null,
    open = ap ? ap.conditions.filter((q) => !q.met) : [];

  // a new notice revision ends an approval. The end of the reviewer's right does not: the record only shows it. It is only on hold while nothing but a cash run is missing
  const cutN = !!ap && hasC(faults, "notice_changed"),
    left = ap && !R.active(ap.reviewer, d.at) ? day(new Date(Date.parse(R.GRANTS[ap.reviewer].until) - 1).toISOString()) : "",
    leftT = left ? "The right to review of " + NM[ap.reviewer] + " ended on " + left + "." : "",
    hold =
      !!ap &&
      !!faults.length &&
      faults.every((w) => hasC([w], "gap_source_not_current", "gap_source_other_use", "gap_source_not_shareable")),
    endT = cutN ? "ended when notice revision " + n.revision + " became known" : "",
    // a file is on hold only with the current revision and its current approval; a replaced one stays out of date
    f_ = d.file,
    file = !f_ ? "" : fileOk ? "ready" : f_.rev !== c.rev || !ap || f_.at < ap.at || endT ? "old" : dead ? "late" : hold ? "hold" : "now",
    lines = linesum(a),
    cut = n.revision === 4 && lines > n.ceiling;
  return {
    c,
    a,
    n,
    dec,
    ap,
    left,
    leftT,
    endT,
    file,
    asked,
    hold,
    lines,
    cut,
    open,
    why,
    faults,
    grp,
    dead,
    over,
    fileOk,
    kind: fileOk
      ? "ready"
      : !why.length
        ? "make"
        : dead
          ? "dead"
          : faults.length
            ? "faults"
            : c.st === "sent"
              ? asked.length
                ? "sent"
                : "reask"
              : ap
                ? "cond"
                : "ask",
  };
};
// a reason in words, with the thing it is about
const TXT = (code, x) => {
  const k = code.split(":")[0],
    id = code.split(":")[1],
    a = x && x.a,
    n = x && x.n;
  const o = {
    attachment_missing: () => "The letter of support (" + id + ") is missing.",
    claim_unsupported: () => "A statement about travel has no source.",
    claim_unreviewed_draft: () => "A drafted sentence has not been read by a person.",
    line_unsupported: () => "The travel line has no source.",
    hidden_content: () => "The budget workbook (" + id + ") still has hidden content.",
    gap_source_not_current: () => id + ", a cash run behind the calculation, is no longer approved.",
    gap_source_other_use: () =>
      id +
      ", a cash run behind the calculation, was reviewed for board cash use only. A funding application needs its own review of the run.",
    gap_source_not_shareable: () => "The data of " + id + ", a cash run behind the calculation, may not be shared outside the project now.",
    above_notice_ceiling: () =>
      "The request is " + U(a.requested - n.ceiling) + " above the maximum of " + U(n.ceiling) + " in notice revision " + n.revision + ".",
    below_notice_minimum: () =>
      "The request is " + U(n.floor - a.requested) + " below the minimum of " + U(n.floor) + " in notice revision " + n.revision + ".",
    match_below_notice: () => "The match is smaller than the " + U(R.matchNeeded(a.requested, n.matchBps)) + " that the notice asks for.",
    notice_changed: () => "The notice now has revision " + n.revision + ". The application uses notice revision " + a.notice.revision + ".",
    notice_not_open: () => "The notice is closed.",
    deadline_passed: () => "The deadline has passed.",
    budget_does_not_match_request: () => "The lines add up to " + U(linesum(a)) + ", not to the " + U(a.requested) + " requested.",
    condition_outstanding: () => "Condition " + id + " is still open.",
    condition_overdue: () => "Condition " + id + " is overdue.",
    reviewer_grant_inactive: () => (x && x.dec ? "The right to review of " + NM[x.dec.reviewer] + " was not valid at the time of the decision." : R.say(code)),
    confidential_line_exposed: () => R.say(code),
    restricted_text: () => R.say(code) + " Found in " + id + ".",
  };
  return o[k] && x ? o[k]() : R.say(code);
};
// ---- later moments in the demo
const LATER = [
  [
    T.cut,
    "Notice revision 4 (simulated) is known. It lowers the maximum from " +
      U(R.NOTICES[3].ceiling) +
      " to " +
      U(R.NOTICES[4].ceiling) +
      ".",
    "notice revision 4",
  ],
  [T.revised, "", "planned day for a second review"],
  ["2027-01-04T09:00:00Z", "K. Osei may also review, until 31 Mar 2027.", "K. Osei may review"],
  ["2027-01-09T00:00:00Z", "The day after the answer about the match (QST-0011) is due.", "answer about the match is late"],
  [
    "2027-02-01T10:00:00Z",
    "The right to review of M. Haddad ended after 31 Jan 2027. A new revision needs K. Osei, who may review from 4 Jan to 31 Mar 2027.",
    "right of M. Haddad ended",
  ],
  [T.deadline, "The call closes at 17:00 New York time.", "call closed"],
];
// ---- ready examples, made with the same functions as the buttons
const FIXN = {
  letter: ["Attach the letter of support", "DOC-2105 version 1 was attached."],
  travel: ["Add the travel plan as source", "DS-074 was added as the source of the travel line and the travel statement."],
  workbook: ["Replace the budget workbook", "DOC-2102 version 2 replaced version 1. It has no hidden column and no internal name."],
  draft: ["Confirm I read this sentence", "R. Lindqvist read and kept the drafted sentence."],
};
const RSN = (ok) =>
  "The budget adds up, every figure has a source" +
  (ok ? "" : " except the match, which condition CND-08 covers,") +
  " and the letter of support is attached.";
const D3 = doSend(doEdit(D0, (a) => R.fix(a)));
const okay = (d, who) => {
  const a = cur(d).app;
  return doDecide(d, who, {
    packageFp: R.packageFp(a),
    internalFp: R.internalFp(a),
    decision: "approve",
    reason: RSN(false),
    conditions: [cond(a.match, QDUE, false)],
  }).d;
};
const DA = doAnswer(okay(D3, "haddad")),
  DF = keepFile(DA, doFile(DA, "", "lindqvist"), "lindqvist"),
  DS = { ...DF, at: T.cut };
// ---- refusal tests: always from the same example, never from the record on the page
const EX = {
  app: cur(DA).app,
  ap: lastDec(DA, cur(DA)),
  n: R.NOTICES[3],
  c: {
    who: "lindqvist",
    at: T.now,
    runsApproved: R.GAP.runs,
    runsForApplication: R.GAP.runs,
    runsShareable: R.shareable(T.now),
    gapChanged: false,
    noticeChecked: true,
    fail: false,
  },
};
const L_ = (a, id) => a.budget.find((l) => l.id === id),
  C_ = (a, id) => a.claims.find((l) => l.id === id),
  D_ = (a, id) => a.docs.find((l) => l.id === id);
const TESTS = [
  ["none", "No change", {}, ""],
  [
    "aud",
    "Another audience",
    {
      app: (a) => {
        a.audience = "Regional Resilience Fund (demo), programme staff";
      },
    },
    "approval_for_another_package",
  ],
  [
    "mil",
    "A milestone date moves by one day",
    {
      app: (a) => {
        a.milestones[0].due = "2027-07-01";
      },
    },
    "approval_for_another_package",
  ],
  [
    "per",
    "A statement may no longer be shared",
    {
      app: (a) => {
        C_(a, "C1").disclosure = "unlicensed";
      },
    },
    "approval_for_another_package",
  ],
  [
    "ver",
    "A new version of a document",
    {
      app: (a) => {
        D_(a, "DOC-2101").version = 2;
      },
    },
    "approval_for_another_package",
  ],
  [
    "let",
    "The letter becomes confidential",
    {
      app: (a) => {
        D_(a, "DOC-2105").disclosure = "confidential";
      },
    },
    "approval_for_another_package,attachment_missing:DOC-2105",
  ],
  [
    "two",
    "Both confidential prices are shown",
    {
      app: (a) => {
        L_(a, "L2").confidential = L_(a, "L3").confidential = false;
      },
    },
    "approval_for_another_package",
  ],
  [
    "hid",
    "The hidden split becomes 7,000 + 3,000",
    {
      app: (a) => {
        L_(a, "L2").cents = 700000;
        L_(a, "L3").cents = 300000;
      },
    },
    "hidden_part_changed",
  ],
  [
    "one",
    "Only one line stays confidential",
    {
      app: (a) => {
        L_(a, "L3").confidential = false;
      },
    },
    "approval_for_another_package,confidential_line_exposed:L2",
  ],
  [
    "req",
    "The request is one cent higher",
    {
      app: (a) => {
        a.requested += 1;
      },
    },
    "approval_for_another_package,budget_does_not_match_request,match_below_notice",
  ],
  [
    "mat",
    "The match line is one cent lower",
    {
      app: (a) => {
        L_(a, "L5").cents -= 1;
      },
    },
    "approval_for_another_package,budget_does_not_match_contribution",
  ],
  [
    "mbo",
    "Match and match line are one cent lower",
    {
      app: (a) => {
        L_(a, "L5").cents -= 1;
        a.match -= 1;
      },
    },
    "approval_for_another_package,match_below_notice",
  ],
  [
    "pri",
    "A statement names the price 6,500",
    {
      app: (a) => {
        C_(a, "C1").text = "The sensor licence costs USD 6,500.";
      },
    },
    "approval_for_another_package,restricted_text:C1",
  ],
  [
    "pop",
    "A statement says 16,500 people",
    {
      app: (a) => {
        C_(a, "C1").text = "About 16,500 people live there.";
      },
    },
    "approval_for_another_package",
  ],
  ["rec", "The notice cannot be checked again", { c: { noticeChecked: false } }, "notice_not_rechecked"],
  ["clo", "The notice has closed", { n: { state: "closed" } }, "notice_not_open"],
  ["run", "RUN-2341 is no longer approved", { c: { runsApproved: ["RUN-2340"] } }, "gap_source_not_current:RUN-2341"],
  ["use", "RUN-2341 was reviewed for board cash use only", { c: { runsForApplication: ["RUN-2340"] } }, "gap_source_other_use:RUN-2341"],
  ["sha", "The right to share the data of RUN-2341 ends", { c: { runsShareable: ["RUN-2340"] } }, "gap_source_not_shareable:RUN-2341"],
  ["cal", "The cash calculation changed", { c: { gapChanged: true } }, "gap_changed"],
  ["wri", "Writing the file fails", { c: { fail: true } }, "file_not_written"],
  ["had", "M. Haddad tries to make the file", { c: { who: "haddad" } }, "not_an_exporter"],
  ["par", "J. Park tries to make the file", { c: { who: "park" } }, "not_found"],
  ["cei", "The maximum falls to 55,000", { n: R.NOTICES[4], c: { at: T.cut } }, "above_notice_ceiling,notice_changed"],
  ["cop", "The condition is open, last second of 8 Jan 2027", { met: false, c: { at: T.answerDue } }, "condition_outstanding:CND-08"],
  ["cov", "The condition is open on 9 Jan 2027", { met: false, c: { at: "2027-01-09T00:00:00Z" } }, "condition_overdue:CND-08"],
  ["r1", "Last second of M. Haddad’s right, 31 Jan 2027", { c: { at: "2027-01-31T23:59:59Z" } }, ""],
  ["r2", "M. Haddad’s right ends after approving, 1 Feb 2027", { c: { at: T.grantEnd } }, ""],
  ["r3", "M. Haddad decides after the right ended, 1 Feb 2027", { by: "haddad", c: { at: T.lastSecond } }, "reviewer_grant_inactive"],
  ["d1", "One second before the deadline, K. Osei approved", { by: "osei", c: { at: T.lastSecond } }, ""],
  ["d2", "At the deadline, K. Osei approved", { by: "osei", c: { at: T.deadline } }, "deadline_passed"],
];
const runTest = (t) => {
  const x = t[2],
    a = R.copy(EX.app);
  if (x.app) x.app(a);
  const ap = {
      ...EX.ap,
      ...(x.by ? { reviewer: x.by, at: "2027-02-01T10:00:00Z" } : {}),
      conditions: EX.ap.conditions.map((q) => ({ ...q, met: x.met !== false })),
    },
    n = { ...EX.n, ...(x.n || {}) },
    c = { ...EX.c, ...(x.c || {}) },
    before = R.internalFp(a),
    r = R.exportFile(a, ap, n, c),
    codes = r.made ? [] : r.why;
  return {
    made: r.made,
    codes,
    ok: codes.join(",") === t[3],
    same: R.internalFp(a) === before,
    fp: R.packageFp(a),
    ifp: before,
    t: r.made ? "The file can be made." : "No file. " + codes.map((k) => TXT(k, { a, n, dec: ap })).join(" "),
  };
};
const TW = {
  aud: "R. Lindqvist sends it for a new review.",
  let: "R. Lindqvist needs a letter that may be shared.",
  one: "A. Okafor decides: merge it with another line, or agree to show it.",
  req: "R. Lindqvist corrects the request.",
  mat: "R. Lindqvist corrects the match line.",
  mbo: "R. Lindqvist raises the match.",
  pri: "R. Lindqvist rewrites the sentence.",
  pop: "16,500 is not taken for the price 6,500. Only the changed text needs a new review.",
  rec: "R. Lindqvist or A. Okafor tries again once the notice can be read.",
  clo: "Nobody here can reopen a call.",
  run: "The run needs approval again, or a new calculation.",
  use: "The run needs its own review for a funding application. Each use needs its own review.",
  sha: "A. Okafor gives a new right, or a new calculation uses other data. A right to calculate is not a right to send.",
  cal: "R. Lindqvist uses the new calculation and asks for a new review.",
  wri: "Try again.",
  had: "R. Lindqvist or A. Okafor makes it.",
  par: "A read-only member sees an application only if A. Okafor gives access to it separately.",
  cei: "R. Lindqvist lowers the request, then a new review.",
  cop: "A. Okafor answers QST-0011.",
  cov: "A. Okafor answers QST-0011. A late answer still closes it.",
  r2: "The approval still counts for this exact content, and the record shows that the right ended. A new revision needs a reviewer with a current right.",
  r3: "K. Osei reviews the same content.",
  d2: "Nothing can be done for this call.",
  hid: "A new review, although the funder sees no difference.",
  none: "",
  r1: "",
  d1: "",
};
const RES = TESTS.map((t) => ({ k: t[0], n: t[1], ...runTest(t), w: t[0] in TW ? TW[t[0]] : TW.aud }));

const F1 = () => ({ rs: "", dc: "", cn: false, due: null, seen: "", rq: null, mt: null });
const F0 = () => ({ ...F1(), mg: {}, err: {}, vw_: "internal", nt: "" });
const RECT =
  "No file was made. " +
  R.say("notice_not_rechecked") +
  " The draft is unchanged: demo fingerprint " +
  R.internalFp(cur(DA).app) +
  " before and after. Try again: in this demo the next attempt works.";

const START = () =>
  Object.assign(
    {
      who: "lindqvist",
      d: D0,
      f: "",
      nocall: false,
      am: false,
      op: "",
      vf: "same",
      ft: false,
      ts: "cei",
      ta: false,
      gd: "2027-04-30",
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

    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const d = s.d,
      see = R.maySee(s.who, d.at) && !s.nocall,
      gone = !R.maySee(s.who, d.at),
      X = status(d, s.f),
      { c, a, n, dec, ap, why } = X,
      me = NM[s.who],
      rv = "application revision " + c.rev,
      RV = "Revision " + c.rev,
      ifp = R.internalFp(a),
      pfp = R.packageFp(a),
      err = s.err || {};
    const RVW = reviewers(d.at),
      nxN = names(RVW),
      AW = X.asked,
      awN = names(AW),
      dp = AW[0] || "lindqvist",
      one = (f) => (e) => {
        if (e && e.detail > 1) return;
        f();
      },
      kept = d.revs.slice(0, -1).reverse(),
      prevAp = kept.find((q) => (last(q.decs) || {}).decision === "approve");
    const tell = (at, t, x, sw) => {
      set(Object.assign({ err: {}, mg: { at, t, sw: sw || "" } }, x || {}));
      foc("m" + at + "1571");
    };
    const bad = (f, t, id) => {
      set({ err: { [f]: t }, mg: {} });
      foc(id + "1571");
    };
    const rec = (at, logT, t, x) => {
      set(Object.assign({ err: {}, mg: { at, t, sw: "" }, log: [...(s.log || []), { t: when(d.at) + ", " + me + ": " + logT }] }, x || {}));
      foc("m" + at + "1571");
    };
    const swp = (w, id) => {
      set({ who: w, tab: "primary", ...F0() });
      foc((s.nocall ? "nc" : id || "hd") + "1571");
    };
    const edit = (at, f, t, no, x) => {
      if (s.who !== "lindqvist")
        return tell(at, "Not changed. Only R. Lindqvist, who prepares the application, can change it.", {}, "lindqvist");
      if (X.dead) return tell(at, "Not changed. The call is closed, so the draft is kept as it is.");
      const q = doEdit(d, f);
      if (!q) return tell(at, no || "Nothing to change. The draft already says this.");
      const nw = cur(q),
        end =
          nw.rev !== c.rev
            ? X.ap
              ? " It is now revision " + nw.rev + ". The approval of revision " + c.rev + " was for other content and does not carry over."
              : " This starts revision " + nw.rev + ". Revision " + c.rev + " is kept as it was."
            : "";
      rec(at, low(t) + (nw.rev !== c.rev ? " Revision " + nw.rev + " started." : ""), t + end, Object.assign({ d: q, ...F1() }, x || {}));
    };
    const send = () => {
      if (s.who !== "lindqvist")
        return tell("L", "Not sent. Only R. Lindqvist, who prepares the application, can ask for a review.", {}, "lindqvist");
      const same = c.st === "changes";
      rec(
        "L",
        "asked " + nxN + " to review " + rv + " (simulated).",
        nxN +
          " is asked to review revision " +
          c.rev +
          " (simulated). The content did not change" +
          (same ? " since the last decision" : "") +
          ", and nobody is notified.",
        { d: doSend(d), ...F1() },
      );
    };
    const answer = () => {
      if (s.who !== "okafor") return tell("L", "Not answered. Only A. Okafor can answer question QST-0011.", {}, "okafor");
      rec(
        "L",
        "answered QST-0011 for a match of " + U(a.match) + " (simulated).",
        "Answer recorded (simulated): " +
          ANSW +
          ". It covers the match of " +
          U(a.match) +
          " only." +
          (X.open.length
            ? " Condition CND-08 is met" +
              (d.at > X.open[0].due ? ", after its due date of " + day(X.open[0].due) : lateT(d.at, X.open[0])) +
              "."
            : ""),
        { d: doAnswer(d) },
      );
    };
    const make = () => {
      const no = (t) => tell("F", t);
      if (!R.MAY.exportFile.includes(s.who))
        return tell("F", "No file was made. Only R. Lindqvist or A. Okafor can make the file.", {}, "lindqvist");
      if (X.fileOk) return no("This file was already made on " + when(d.file.at) + ". The content is the same, so there is no second one.");
      const r = doFile(d, s.f, s.who);
      if (!r.made) {
        const trans = r.why.some((w) => w === "notice_not_rechecked" || w === "file_not_written");
        return tell(
          "F",
          "No file was made. " +
            r.why.map((k) => TXT(k, X)).join(" ") +
            " The draft is unchanged: demo fingerprint " +
            ifp +
            " before and after." +
            (trans && r.why.length === 1 ? " Try again: in this demo the next attempt works." : ""),
          trans ? { f: "" } : {},
        );
      }
      rec(
        "F",
        "made the file of " + rv + " (simulated).",
        "The file of revision " +
          c.rev +
          " was made (simulated). It is ready for manual submission. GeFi sent nothing and recorded no submission.",
        { d: keepFile(d, r, s.who), vf: "same" },
      );
    };
    // what still has to happen, first things first
    let nF = 0;
    const td = [],
      T_ = (t, p, w, b, go) => td.push({ t, d: p, w, b: X.dead ? "" : b || "", go: go || (() => {}) });
    const fx1 = (k, t, p) => {
      if (X.grp.includes(k)) T_(t, p, "R. Lindqvist", FIXN[k][0] + " (demo)", () => edit("L", R.FIXES[k], FIXN[k][1]));
    };
    if (X.dead)
      T_(
        "The call is closed",
        TXT(hasC(why, "deadline_passed") ? "deadline_passed" : "notice_not_open") +
          " Nothing on this page can change that. Everything below is kept for reading.",
        "Nobody here",
      );
    else {
      fx1(
        "letter",
        "The letter of support is missing",
        "The notice asks for it. DOC-2105 is the fifth of " + a.required.length + " documents.",
      );
      const newer = hasC(why, "notice_changed")
          ? "The application uses notice revision " + a.notice.revision + ". Notice revision " + n.revision + " is known now. "
          : "",
        tv = L_(R.R4, "L4").cents,
        up4 =
          !X.over && a.requested !== R.R4.requested
            ? "changes from " + U(a.requested) + " to " + U(R.R4.requested) + ", the sum of the lines"
            : "";
      if (X.cut)
        T_(
          X.over ? "The request is above the maximum" : "The budget lines are above the maximum",
          newer +
            (X.over
              ? U(a.requested) + " is " + U(X.over) + " above the maximum of " + U(n.ceiling) + "."
              : "The request fits, but its budget lines add up to " + U(X.lines) + ", above the maximum of " + U(n.ceiling) + ".") +
            " One visit to each site instead of two lowers travel to " +
            U(tv) +
            ". Its source becomes version 2 of the travel plan." +
            (up4 ? " The request " + up4 + "." : ""),
          "R. Lindqvist",
          X.over ? "Lower the request to " + U(R.R4.requested) : "Lower travel to " + U(tv),
          () =>
            edit(
              "L",
              R.reduce,
              "Travel is now " +
                U(tv) +
                ". The request " +
                (up4 || "is now " + U(R.R4.requested)) +
                ". The draft uses notice revision 4. DS-074 version 2 is now the source of the travel line and the travel statement, which now says one visit to each site.",
            ),
        );
      else if (X.over)
        T_(
          "The request is above the maximum",
          newer + U(a.requested) + " is " + U(X.over) + " above the maximum of " + U(n.ceiling) + ". Enter a lower amount.",
          "R. Lindqvist",
          "Go to the amounts",
          () => {
            set({ am: true });
            foc("rq1571");
          },
        );
      else if (newer)
        T_(
          "The notice has a newer revision",
          newer +
            (hasC(why, "budget_does_not_match_request", "below_notice_minimum", "match_below_notice") ? "" : "The amounts still fit. ") +
            "The draft has to use the new revision.",
          "R. Lindqvist",
          "Use notice revision " + n.revision,
          () =>
            edit(
              "L",
              (q) => {
                q.notice.revision = n.revision;
                return q;
              },
              "The draft now uses notice revision " + n.revision + ".",
            ),
        );
      if (hasC(why, "budget_does_not_match_request") && !X.cut)
        T_("The budget does not add up", TXT("budget_does_not_match_request", X), "R. Lindqvist", "Set the request to " + U(X.lines), () =>
          edit(
            "L",
            (q) => {
              q.requested = X.lines;
              return q;
            },
            "The amount requested is now " + U(X.lines) + ", the sum of its lines.",
          ),
        );
      if (hasC(why, "below_notice_minimum"))
        T_("The request is below the minimum", TXT("below_notice_minimum", X), "R. Lindqvist", "Go to the amounts", () => {
          set({ am: true });
          foc("rq1571");
        });
      if (hasC(why, "match_below_notice"))
        T_("The match is too small", TXT("match_below_notice", X), "R. Lindqvist", "Go to the amounts", () => {
          set({ am: true });
          foc("mt1571");
        });
      fx1("travel", "Travel has no source", "Budget line " + U(L_(a, "L4").cents) + " and one statement. An estimate is not enough.");
      fx1(
        "workbook",
        "The budget workbook has hidden content",
        "A hidden column with two confidential prices, and an internal folder name in the file properties.",
      );
      fx1("draft", "A drafted sentence has not been read", "“" + C_(a, "C3").text + "” A person must read it before it counts.");
      if (hasC(why, "gap_changed"))
        T_(
          "The cash calculation changed",
          "CALC-0118 is no longer the calculation this draft was made from.",
          "R. Lindqvist, on the cash page",
        );
      if (hasC(why, "gap_source_not_current"))
        T_(
          "A cash run is no longer approved",
          TXT(
            why.find((w) => is_(w, "gap_source_not_current")),
            X,
          ) + " It has to be approved again there.",
          "A reviewer, on the runs page",
        );
      if (hasC(why, "gap_source_other_use"))
        T_(
          "A cash run was reviewed for another use",
          TXT(
            why.find((w) => is_(w, "gap_source_other_use")),
            X,
          ),
          "A reviewer, on the runs page",
        );
      if (hasC(why, "gap_source_not_shareable"))
        T_(
          "The cash data may not be shared outside",
          TXT(
            why.find((w) => is_(w, "gap_source_not_shareable")),
            X,
          ) + " The file carries the fingerprint of a calculation made from it. A new right is needed first.",
          "A. Okafor",
        );
      nF = td.length;
      if (X.fileOk)
        T_(
          "A person submits the file on the funder’s own site",
          "GeFi cannot do this and does not record it here.",
          "A person, outside GeFi",
        );
      else if (X.faults.length && !AW.length) {
        if (!X.hold)
          T_(
            "Then a new review",
            (ap ? "The approval of revision " + c.rev + " does not cover the corrected content. " : "") + "Asking for a review is possible once the points above are settled.",
            nxN || "No reviewer",
          );
      } else if (AW.length) {
        const q = last(c.sent),
          can = AW.includes(s.who);
        T_(
          awN + " decides on revision " + c.rev,
          "Asked on " +
            when(q.at) +
            ". " +
            (X.faults.length ? "It cannot be approved while the points above are open." : "The decision covers exactly this content."),
          awN,
          can ? "Go to the decision" : "Continue as " + NM[dp] + " (demo)",
          () => (can ? foc("rh1571") : swp(dp, "rh")),
        );
      } else if (["ask", "reask"].includes(X.kind))
        T_(
          "Ask " + nxN + " to review revision " + c.rev,
          X.kind === "reask"
            ? "The right to review of " +
                names(last(c.sent).to) +
                ", asked on " +
                day(last(c.sent).at) +
                ", has ended. " +
                nxN +
                " has not been asked yet."
            : c.st === "changes"
                ? NM[dec.reviewer] + " asked for changes. You can lower or correct an amount first, or ask again."
                : "No points are left to correct.",
          "R. Lindqvist",
          "Ask for the review",
          send,
        );
      if (!X.fileOk && X.open.length)
        T_(
          "Condition CND-08 is " + (hasC(why, "condition_overdue") ? "overdue" : "open"),
          X.open[0].text + " " + dueT(X.open[0]),
          "A. Okafor",
          "Answer QST-0011 (demo)",
          answer,
        );
      else if (!answered(d, a.match) && !X.fileOk)
        T_(
          "The origin of the match (co-financing) is not confirmed",
          "Question QST-0011, due 8 Jan 2027. It does not stop a review, but it becomes a condition of the approval.",
          "A. Okafor",
          "Answer QST-0011 (demo)",
          answer,
        );
      if (X.kind === "make")
        T_("Make the file", "All checks are repeated at that moment.", "R. Lindqvist or A. Okafor", "Go to the file", () => foc("fh1571"));
    }
    td.forEach((q, i) => {
      q.go = one(q.go);
      q.n = String(i + 1);
      q.has = !!q.b;
      q.m = !!q.b && td.findIndex((z) => z.b) === i;
      q.l = !!q.b && !q.m;
    });
    const pts_ = nF,
      OLDF = { old: "Out of date", late: "The call is closed", hold: "On hold", now: "Does not count now" }[X.file],
      pa_ = prevAp && last(prevAp.decs),
      sameAp = !!pa_ && pa_.packageFp === pfp && pa_.internalFp === ifp;
    const dW = dec
      ? NM[dec.reviewer] +
        " " +
        (dec.decision === "approve" ? "approved revision " : "asked for changes to revision ") +
        c.rev +
        " on " +
        when(dec.at) +
        "." +
        (X.left ? " " + X.leftT + (X.endT || X.faults.length ? "" : " The approval still counts for this exact content.") : "")
      : "";
    const K_ = X.kind,
      HT = {
        ready: "Yes. The file of revision " + c.rev + " is ready for manual submission.",
        make: "Almost. Revision " + c.rev + " is approved, but its file is not made yet.",
        dead:
          "No. " + TXT(hasC(why, "deadline_passed") ? "deadline_passed" : "notice_not_open") + " This package can no longer be submitted.",
        faults:
          "No. " +
          (X.grp.includes("letter") ? "The letter of support is missing" : td[0].t) +
          (pts_ > 1 ? ", and " + pl_(pts_ - 1, "more point needs", "more points need") + " correcting." : "."),
        sent: "Not yet. Revision " + c.rev + " waits for a decision by " + awN + ".",
        reask: "Not yet. Nobody who was asked to review revision " + c.rev + " can still decide.",
        cond:
          "Not yet. Revision " +
          c.rev +
          " is approved, but its condition is " +
          (hasC(why, "condition_overdue") ? "overdue" : "still open") +
          ".",
        ask:
          "Not yet. " +
          (c.st === "changes"
            ? NM[dec.reviewer] + " asked for changes to revision " + c.rev + "."
            : "Revision " + c.rev + " has no faults left, but nobody has reviewed it."),
      }[K_];
    const HP =
      (K_ === "ready"
        ? dW + " The condition is met and every check was repeated when the file was made. GeFi has not submitted anything."
        : K_ === "make"
          ? dW + " The condition is met."
          : dec
            ? dW +
              (ap ? "" : " Reason: “" + dec.reason + "”") +
              (X.endT
                ? " That approval " + X.endT + "."
                : X.hold
                  ? " It is on hold until " +
                    (hasC(why, "gap_source_not_current")
                      ? "the cash run is approved again."
                      : hasC(why, "gap_source_other_use")
                        ? "the cash run is reviewed for a funding application."
                        : "the data of the cash run may be shared again.")
                  : ap && X.faults.length
                    ? " It does not count now, because of what is listed below."
                    : "")
            : "This revision has never been approved." +
              (prevAp
                ? sameAp
                  ? " Revision " +
                    c.rev +
                    " has the same content as approved revision " +
                    prevAp.rev +
                    ", but was changed in between, so it needs its own review."
                  : " Revision " + prevAp.rev + " was approved, but for other content."
                : "")) +
      (OLDF
        ? " Do not submit the file of revision " +
          d.file.rev +
          " made on " +
          day(d.file.at) +
          ". " +
          {
            old:
              "It is out of date" +
              (d.file.rev !== c.rev
                ? ", because revision " +
                  c.rev +
                  " replaced it." +
                  (d.file.fp === pfp ? " What the funder reads is the same, but the file belongs to the replaced revision." : "")
                : ap && !X.endT
                  ? ", because it was made under an earlier approval."
                  : "."),
            late: "The call is closed.",
            hold: "It is on hold too.",
            now: "It does not count now either.",
          }[X.file]
        : "");
    // what the funder reads and the internal view
    const inn = s.vw_ !== "funder",
      PV = R.preview(a),
      RC = R.reconcile(a),
      conf = a.budget.filter((l) => l.confidential),
      mg_ = conf.reduce((x, l) => x + l.cents, 0),
      ansd = answered(d, a.match);
    const openV = (w, id) => {
      set({ vw_: w, mg: s.mg && s.mg.at === "R" ? {} : s.mg, seen: w === "funder" ? pfp : s.seen });
      if (id) foc(id);
    };
    // what stops one item, read by both views
    const lineNo = (l) => (!l.confidential && !l.source && !l.question ? "no source" : ""),
      stNo = (q) => (q.disclosure === "permitted" && q.source !== null && q.generated && !q.read ? "not yet read by a person" : ""),
      docNo = (q) => (q && q.disclosure === "permitted" && q.inside.length ? "hidden content" : ""),
      NC = (t) => (t ? "Not cleared yet: " + t : "");
    const sh = a.claims.filter((q) => q.disclosure === "permitted" && q.source !== null),
      stN = sh.filter(stNo).length,
      noS = a.claims.filter((q) => q.disclosure === "permitted" && q.source === null).length,
      outS = a.claims.length - sh.length - noS,
      stT = [sh.length - stN + " cleared for the funder", stN ? stN + " not cleared yet" : ""];
    const bl = a.budget.map((l) => ({
      a: l.label,
      b: $(l.cents),
      c: l.source ? l.source : l.question ? (ansd ? "QST-0011: " + ANSW : "Open question QST-0011") : "No source",
      col: l.source || (l.question && ansd) ? "var(--tx)" : AMB,
      d: l.owner,
      e: l.confidential ? "Merged" : "This line",
    }));
    const cs = a.claims.map((q) => {
      const nos = q.source === null,
        dr = !!stNo(q),
        out_ = q.disclosure !== "permitted" || nos;
      return {
        a: q.text,
        b: (q.source || "No source") + ". Owner " + q.owner + ".",
        c:
          q.disclosure === "confidential"
            ? "Left out: confidential"
            : q.disclosure === "unlicensed"
              ? "Left out: no right to share it"
              : nos
                ? "Left out until it has a source"
                : dr
                  ? "Drafted text, " + stNo(q)
                  : "The funder reads this",
        col: nos || dr ? AMB : out_ ? GRY : BLU,
      };
    });
    const ds = [
      ...a.required.map(([id, t]) => ({ id, t, x: a.docs.find((q) => q.id === id) })),
      ...a.docs.filter((q) => q.disclosure !== "permitted").map((x) => ({ id: x.id, t: x.title, x })),
    ].map((q) => ({
      a: q.t + " (" + q.id + ")",
      b: !q.x
        ? "Missing"
        : q.x.disclosure !== "permitted"
          ? "Left out: confidential, never sent"
          : q.x.inside.length
            ? "Version " + q.x.version + ", stopped: " + and_(q.x.inside.map((z) => low(z.place)))
            : "Version " + q.x.version + ", nothing hidden found",
      col: !q.x || (q.x.disclosure === "permitted" && q.x.inside.length) ? AMB : q.x.disclosure !== "permitted" ? GRY : BLU,
    }));
    const CK = R.checklist(a),
      nd = CK.filter((q) => q.present).length,
      miss = CK.filter((q) => !q.present).map((q) => low(q.title));
    const need = R.matchNeeded(a.requested, n.matchBps),
      pct = (x) => {
        const v = (x * 10000) / a.requested;
        return (v % 100 ? (Math.round(v) / 100).toFixed(2) : v / 100) + "%";
      };
    // checks made for the file
    const chk = (t, codes, okT) => {
      const h = why.filter((w) => hasC([w], ...codes));
      return {
        a: t,
        b: h.length ? h.map((w) => TXT(w, X)).join(" ") : okT,
        s: h.length ? "Stops the file" : okT[0] === "-" ? "Nothing to check" : "Passes",
        col: h.length ? AMB : okT[0] === "-" ? GRY : BLU,
      };
    };
    const PK = [
      "budget_does_not_match_request",
      "budget_does_not_match_contribution",
      "claim_unsupported",
      "claim_unreviewed_draft",
      "attachment_missing",
      "confidential_line_exposed",
      "line_unsupported",
      "hidden_content",
      "restricted_text",
    ];
    const SHT = "Right to share the cash data outside",
      CH_ = [
        chk(
          "Budget, sources and documents",
          PK,
          "Lines add up. Each has a source" +
            (ansd ? "" : ", except the match (question QST-0011, held by condition CND-08)") +
            ". " +
            nd +
            " of " +
            CK.length +
            " documents are here.",
        ),
        chk(
          "Notice",
          ["notice_changed", "notice_not_open", "notice_not_rechecked"],
          "Open. The application uses the newest notice revision, " + n.revision + ".",
        ),
        chk(
          "Amounts against the notice",
          ["above_notice_ceiling", "below_notice_minimum", "match_below_notice", "notice_currency_mismatch"],
          U(a.requested) +
            " is within " +
            $(n.floor) +
            " to " +
            $(n.ceiling) +
            ". The match is enough. The notice does not state permitted costs.",
        ),
        chk("Deadline", ["deadline_passed"], "Before 26 Feb 2027, 17:00 New York (22:00 UTC)."),
        chk(
          "Cash calculation",
          ["gap_changed", "gap_for_another_project", "gap_source_not_current", "gap_source_other_use"],
          "CALC-0118 is unchanged. Both runs are approved and were reviewed for use in a funding application. A review for board cash use only would not be enough.",
        ),
        chk(
          SHT,
          ["gap_source_not_shareable"],
          "Demo right “" +
            R.SHARE.name +
            "”, given by " +
            NM[R.SHARE.by] +
            ", " +
            day(R.SHARE.from) +
            " to " +
            day(new Date(Date.parse(R.SHARE.until) - 1).toISOString()) +
            ". It covers totals of RUN-2341 and RUN-2340, not their rows.",
        ),
        chk(
          "Approval for this exact content",
          ["not_approved", "approval_for_another_package", "hidden_part_changed"],
          ap ? "Approved by " + NM[ap.reviewer] + " on " + day(ap.at) + "." : "",
        ),
        chk(
          "Independent reviewer",
          ["approval_not_independent", "reviewer_grant_inactive"],
          ap ? NM[ap.reviewer] + " did not prepare it and had the right to review when deciding." + (X.left ? " " + X.leftT : "") : "- No approval yet.",
        ),
        chk("Conditions", ["condition_outstanding", "condition_overdue"], ap ? "CND-08 is met." : "- No approval yet."),
      ]
        .map((q) => ({ ...q, b: q.b.replace(/^- /, "") }))
        .map((q) =>
          q.a === "Approval for this exact content" && ap && (X.endT || X.faults.length) && q.s === "Passes"
            ? {
                ...q,
                s: "Stops the file",
                col: AMB,
                b:
                  NM[ap.reviewer] +
                  " approved this content on " +
                  day(ap.at) +
                  ", but that " +
                  (X.endT ? "approval " + X.endT + "." : "does not count while the points above are open."),
              }
            : q,
        );
    const stops = CH_.filter((q) => q.s === "Stops the file").length;
    // later moments
    const lt = LATER.filter((q) => q[0] > d.at),
      sofar = [...why];
    const lk = lt
      .filter((q) => q[1])
      .map((q) => {
        const dd = { ...d, at: q[0] },
          Y = status(dd, s.f),
          nw = Y.why.filter((w) => !sofar.includes(w)),
          keep = !!Y.left && !X.left && !Y.endT && !Y.faults.length,
          who = ["haddad", "osei"].filter((w) => R.active(w, q[0]));
        sofar.push(...nw);
        return {
          a: when(q[0]),
          b: q[1],
          c: nw.length ? nw.map((w) => TXT(w, Y)).join(" ") : keep ? "No new reason. The approval still counts for this exact content." : "No new reason",
          col: nw.length ? AMB : GRY,
          d: who.map((w) => NM[w]).join(" or ") || "Nobody",
          nw: nw.length || keep,
        };
      })
      .filter((q) => q.nw);
    // review form
    const isAp = s.dc === "approve",
      mayR = !!AW.length && !X.dead,
      pc = prevCond(d, a.match),
      pd = pc ? pc.due.slice(0, 10) : QDUE,
      dv = s.due === null ? (d.at.slice(0, 10) <= pd ? pd : "") : s.due,
      decide = () => {
        if (s.who === "lindqvist") return tell("R", "Not recorded. R. Lindqvist prepared this application and cannot review it.", {}, dp);
        if (R.active(s.who, d.at) && !AW.includes(s.who))
          return tell(
            "R",
            "Not recorded. " + me + " was not asked to review revision " + c.rev + ". " + awN + " was asked and can decide.",
            {},
            dp,
          );
        const cd = isAp && (s.cn || ansd),
          okD = isDay(dv) && dv >= d.at.slice(0, 10) && dv < n.deadline.slice(0, 10),
          conds = cd
            ? [ansd || !okD ? cond(a.match, pd, false, pc && pc.by) : cond(a.match, dv, false, dv === pd && pc ? pc.by : s.who)]
            : [];
        const r = doDecide(d, s.who, { packageFp: s.seen, internalFp: ifp, decision: s.dc, reason: s.rs, conditions: conds });
        if (!r.ok) {
          const w = r.why;
          return w === "not_a_reviewer" || w === "reviewer_grant_inactive"
            ? tell(
                "R",
                "Not recorded. " + me + (w === "not_a_reviewer" ? " has no right to review." : " has no right to review now."),
                {},
                dp,
              )
            : w === "approval_for_another_package"
              ? tell("R", "Not recorded. First open what the funder reads in revision " + c.rev + ". The decision covers exactly that.")
              : w === "decision_missing"
                ? bad("dc", "Choose approve or ask for changes.", "dh")
                : w === "reason_too_short"
                  ? bad("rs", R.say(w), "rs")
                  : w === "open_question_not_a_condition"
                    ? bad("cn", "The origin of the match is still open. Tick the condition to approve.", "cl")
                    : tell("R", "Not approved. " + X.faults.map((k) => TXT(k, X)).join(" ") + " Ask for changes instead.");
        }
        if (isAp && X.faults.length)
          return tell(
            "R",
            "Not approved. " + X.faults.map((k) => TXT(k, X)).join(" ") + " Ask for changes, or wait until this is settled.",
          );
        if (cd && !ansd && !okD) return bad("due", "Enter a date from " + day(d.at) + " to 25 Feb 2027, before the call closes.", "du");
        rec(
          "R",
          (isAp ? "approved " : "asked for changes to ") + rv + ". Reason: " + s.rs.trim(),
          me +
            (isAp
              ? " approved exactly this content (simulated)." +
                (conds.length && !ansd ? " Condition CND-08 is open until A. Okafor answers." : " Condition CND-08 is already met.")
              : " asked for changes (simulated). R. Lindqvist can correct the draft or ask again."),
          { d: r.d, ...F1() },
        );
      };
    const DECR = (q) =>
        q
          ? [
              ["Decision", (q.decision === "approve" ? "Approved" : "Changes requested") + " by " + NM[q.reviewer]],
              ["When", when(q.at)],
              ["Reason", q.reason],
              ...q.conditions.map((z) => [
                "Condition " + z.id,
                z.text + " " + dueT(z) + " " + (z.met ? metT(d, z) : Date.parse(d.at) > Date.parse(z.due) ? "Overdue." : "Open."),
              ]),
              ...(q.decision === "approve"
                ? q.dissent.map((z) => ["Disagrees", z.who + ": “" + z.text + "” Kept here, never in the file."])
                : []),
              ["Covers exactly", "Funder’s view " + q.packageFp + ", everything " + q.internalFp],
            ]
          : [],
      DEC = (q) =>
        kv(
          DECR(q).map(([k, v]) =>
            k === "Decision" && (X.endT || X.left) ? [k, v + "." + (X.endT ? " This approval " + X.endT + "." : "") + (X.left ? " " + X.leftT : "")] : [k, v],
          ),
        );
    // try amounts
    const pq = R.toCents(s.rq === null ? $(a.requested) : s.rq),
      pm = R.toCents(s.mt === null ? $(a.match) : s.mt),
      AE = "Enter an amount above zero, such as 55,000.00, with at most 2 decimals and up to 1,000,000,000.";
    const amt = (f) => {
      const e = {};
      if (pq === null) e.rq = AE;
      if (pm === null) e.mt = AE;
      if (e.rq || e.mt) {
        set({ err: e, mg: {}, tr: null });
        foc((e.rq ? "rq" : "mt") + "1571");
        return;
      }
      f();
    };
    const nt = s.nt || String(n.revision),
      N_ = { ...R.NOTICES[nt], state: n.state },
      tryA = () =>
        amt(() => {
          const q = { ...a, requested: pq, match: pm, notice: { id: "NTC-0912", revision: N_.revision } },
            w = R.noticeProblems(q, N_, d.at),
            off = pq !== X.lines ? " The budget lines add up to " + U(X.lines) + ", so saving this needs a change there too." : "",
            nm = R.matchNeeded(pq, N_.matchBps);
          tell(
            "A",
            "Test, nothing saved. " +
              U(pq) +
              " with a match of " +
              U(pm) +
              " against notice revision " +
              nt +
              (N_.revision < n.revision ? ", which has been replaced by revision " + n.revision : "") +
              ": " +
              (w.length
                ? w.map((k) => TXT(k, { a: q, n: N_ })).join(" ")
                : (off ? "fits the notice" : "allowed") + ". The match needed is " + U(nm) + ".") +
              off,
          );
        });
    const saveA = () =>
      amt(() =>
        edit(
          "A",
          (q) => {
            q.requested = pq;
            q.match = pm;
            L_(q, "L5").cents = pm;
            return q;
          },
          "Saved: " +
            U(pq) +
            " requested, match " +
            U(pm) +
            "." +
            (pq !== X.lines
              ? " The budget lines still add up to " +
                U(X.lines) +
                ", so " +
                (X.cut ? "travel has to be lowered." : "the request has to follow.")
              : ""),
          "Nothing changed. These are the amounts in the draft.",
        ),
      );
    const tyA = (k) => (e) => set({ [k]: e.target.value, mg: s.mg && s.mg.at === "A" ? {} : s.mg, err: { ...err, [k]: "" } }),
      ty = (k) => (e) => set({ [k]: e.target.value, mg: s.mg && s.mg.at === "R" ? {} : s.mg, err: { ...err, [k]: "" } });
    // the file
    const F = d.file,
      VT = {
        same: F && F.bytes,
        cent: F && F.bytes.replace(/"cents":(\d+)/, (q, z) => '"cents":' + (+z + 1)),
        space: F && F.bytes + " ",
        cut: F && F.bytes.slice(0, 200),
        old: F && F.bytes,
      },
      VR = F ? R.verifyFile(VT[s.vf], s.vf === "old" ? R.packageFp(R.R2) : F.fp) : [];
    const paid = d.at.slice(0, 10) > R.GAP.breach,
      gdE = s.gd ? bankDay(s.gd) : "",
      gapP = !!s.gd && !gdE && s.gd < d.at.slice(0, 10),
      gapD = gdE || gapP ? "" : s.gd,
      cv = R.coverage(a.requested, gapD || null),
      RT_ = RES.find((q) => q.k === s.ts),
      seenOk = s.seen === pfp;
    const past = [...d.revs].reverse().map((q) => {
      const id = "rv" + q.rev + "-1571",
        L = lastDec(d, q),
        now = q === c,
        lb = q.first
          ? "Never sent for review"
          : q.st === "sent" && now
            ? X.dead
              ? "Not decided before the call closed"
              : AW.length
                ? "Waiting for a decision"
                : "Needs a new request"
            : L
              ? L.decision === "approve"
                ? now
                  ? why.length
                    ? hasC(why, "condition_outstanding", "condition_overdue") && why.length === 1
                      ? "Approved, condition open"
                      : X.endT
                        ? "Approved, ended"
                        : X.hold
                          ? "Approved, on hold"
                          : "Approved, does not count now"
                    : "Approved, counts now"
                  : "Approved then, replaced"
                : "Changes requested"
              : now
                ? "Draft"
                : "Not decided, replaced",
        pa = q.app;
      return {
        ...ex(id, s.op, id),
        t: "Application revision " + q.rev,
        s:
          (q.first ? "Saved " : q.rev === 2 ? "Sent for review " : "Started ") +
          when(q.at) +
          " by R. Lindqvist" +
          (q.ch && q.ch !== q.at ? ", last changed " + when(q.ch) : ""),
        r: lb,
        col: /counts now|^Approved, condition/.test(lb) ? BLU : GRY,
        tog: () => set({ op: s.op === id ? "" : id }),
        d: q.first
          ? kv([
              ["Amounts", "Requested USD 60,000.00, match USD 12,000.00"],
              ["Notice", "NTC-0912, notice revision 2"],
              ["Calculation", "None. CALC-0118 was saved later, on 9 Dec 2026"],
              ["Review", "None"],
            ])
          : kv([
              ["Amounts", "Requested " + U(pa.requested) + ", match " + U(pa.match)],
              ["Notice", "NTC-0912, notice revision " + pa.notice.revision],
              [
                "Budget lines",
                pa.budget
                  .map((l) => l.label + " " + $(l.cents) + " (" + (l.source || (l.question ? "question QST-0011" : "no source")) + ")")
                  .join("; "),
              ],
              ["Statements", pa.claims.map((z) => z.text).join(" ")],
              [
                "Documents",
                pa.required
                  .map(([i, t]) => {
                    const z = pa.docs.find((w) => w.id === i);
                    return t + (z ? " version " + z.version : " missing");
                  })
                  .join("; "),
              ],
              ["Fingerprints", "Funder’s view " + R.packageFp(pa) + ", everything " + R.internalFp(pa)],
              ...(q.sent.length ? [["Review asked", q.sent.map((z) => names(z.to) + ", " + when(z.at)).join("; ")]] : []),
              ...q.decs.flatMap((z) =>
                DECR({ ...z, conditions: z.conditions.map((w) => ({ ...w, met: answered(d, w.match) })) }).slice(0, -1),
              ),
              ...(q.files.length ? [["File made", q.files.map((z) => when(z.at) + " by " + NM[z.by]).join("; ")]] : []),
            ]),
      };
    });
    const mgF = (k) => (s.mg && s.mg.at === k ? s.mg.t : ""),
      den = gone || s.tab === "denied",
      ld = s.tab === "loading",
      KR = X.dead
        ? ["Closed", "the call is closed"]
        : c.st === "sent"
          ? AW.length
            ? ["Waiting", awN + ", asked " + day(last(c.sent).at)]
            : ["Ask again", names(last(c.sent).to) + ", asked " + day(last(c.sent).at) + ", can no longer decide"]
          : ap
            ? [
                X.kind === "cond"
                  ? "Condition open"
                  : X.endT
                    ? "Ended"
                    : X.hold
                      ? "On hold"
                      : X.faults.length
                        ? "Does not count now"
                        : "Approved",
                X.endT ? X.endT.slice(6) : (X.hold || X.faults.length ? "approved by " : "") + NM[ap.reviewer] + ", " + day(ap.at),
              ]
            : dec
              ? ["Changes requested", NM[dec.reviewer] + ", " + day(dec.at)]
              : ["Not reviewed", "revision " + c.rev + " is a draft"];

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
        err,
        hdQ: !["denied", "loading"].includes(s.tab) && !gone,
        crumb: den || ld || s.nocall || s.tab === "empty" ? "/funding/applications" : "/funding/applications/APP-0021 (proposed)",
        h1T: den
          ? "Nothing to show here"
          : ld
            ? "Grant application"
            : s.nocall || s.tab === "empty"
              ? "Grant applications of PRJ-023"
              : "Grant application APP-0021 (demo)",
        h1P: den
          ? "This person has no access."
          : ld
            ? "The funder’s view is being prepared."
            : s.nocall || s.tab === "empty"
              ? "An application starts from a saved call."
              : "For the call NTC-0912 of the Regional Resilience Fund (demo), project Coastal Flood Study (demo). GeFi prepares the package. A person submits it on the funder’s own site.",
        see,
        gone,
        isA: m((k) => s.tab === k && !gone),
        isG: gone && s.tab !== "primary",
        nc: !!s.nocall && !gone,
        denW: me,
        denR: s.who === "park" ? "A read-only member can see a grant application only if access to it is given separately. " : "",
        backG: () => {
          set({ nocall: false, mg: {}, err: {} });
          foc("hd1571");
        },
        clk: when(d.at),
        k1: U(a.requested),
        k1s:
          X.lines === a.requested
            ? "of a whole budget of " + $(X.lines + L_(a, "L5").cents)
            : "its budget lines add up to " + $(X.lines) + ", which does not match",
        k2: U(a.match),
        k2s: pct(a.match) + " of the request, " + (ansd ? "source confirmed" : "source not confirmed"),
        k3: nd + " of " + CK.length,
        k3s: miss.length ? and_(miss) + " missing" : "all here" + (X.grp.includes("workbook") ? ", one has hidden content" : ""),
        k4: KR[0],
        k4s: KR[1],
        hT: HT,
        hP: HP,
        td,
        rvT: RV,
        ...Object.fromEntries(
          ["L", "A", "R", "F", "D", "T"].flatMap((k) => [
            ["m" + k, mgF(k)],
            ["w" + k, s.mg && s.mg.at === k && s.mg.sw ? "Continue as " + NM[s.mg.sw] + " (demo)" : ""],
          ]),
        ),
        swL: one(() => swp(s.mg.sw)),
        swA: one(() => swp(s.mg.sw, "rq")),
        swR: one(() => swp(s.mg.sw, "rh")),
        swF: one(() => swp(s.mg.sw, "fh")),
        vws: [ch(inn, "Internal view", () => openV("internal")), ch(!inn, "What the funder reads", () => openV("funder"))],
        inn,
        fun: !inn,
        why_: !!(stN || a.budget.some(lineNo) || a.docs.some(docNo)),
        vwT: inn
          ? "Internal view of revision " + c.rev + ". The funder never gets this."
          : "What the funder reads in revision " + c.rev + (why.length ? ", not approved for use." : "."),
        bl,
        csS:
          "Statements: " +
          [
            ...stT,
            noS ? noS + " left out until " + (noS === 1 ? "it has" : "they have") + " a source" : "",
            outS + " left out as confidential or without a right to share",
          ]
            .filter(Boolean)
            .join(", ") +
          ".",
        fS: stT.filter(Boolean).join(", ") + ".",
        csB: s.co ? "Hide the statements" : "Show the " + cs.length + " statements",
        csP: s.co ? "true" : "false",
        csO: !!s.co,
        csF: () => set({ co: !s.co }),
        fb: PV.budget.map((l) => ({
          a: l.label,
          b: $(l.cents),
          c: l.funding === "requested" ? "Requested" : "Match (co-financing)",
          n: NC(a.budget.filter((z) => z.label === l.label).map(lineNo)[0]),
        })),
        cs,
        ds,
        fc: sh.map((q) => ({ t: q.text, n: NC(stNo(q)) })),
        fd: PV.docs.map((q) => ({ t: q.title, n: NC(docNo(D_(a, q.id))) })),
        sm: RC.map(
          (q) =>
            (q.funding === "requested" ? "Requested lines: " : "Match lines: ") +
            $(q.full) +
            " internal, " +
            $(q.shown) +
            " in the funder’s view, difference " +
            $(q.difference) +
            ".",
        ).join(" "),
        smA:
          RC[0].full === a.requested && RC[1].full === a.match
            ? "Both views add up to the " + U(a.requested) + " requested and the match of " + U(a.match) + "."
            : "The lines do not add up to the amounts of the application: " + U(RC[0].full) + " against " + U(a.requested) + " requested.",
        smC: RC[0].full === a.requested ? BLU : AMB,
        mgT:
          pl_(conf.length, "confidential line", "confidential lines") +
          ", together " +
          U(mg_) +
          ", " +
          (conf.length === 1 ? "is" : "are") +
          " merged into “Other project costs”. One alone would show its price.",
        pin: kv([
          ["Applicant", a.applicant + ", prepared by R. Lindqvist"],
          ["Who will read it", a.audience],
          [
            "Notice",
            "NTC-0912, notice revision " +
              a.notice.revision +
              (n.revision !== a.notice.revision ? ". Notice revision " + n.revision + " is newer" : ", the newest known"),
          ],
          ["Saved call", "Shortlist SHL-0003. It is still undecided there, and this draft does not decide it"],
          ["Cash calculation", "CALC-0118, from RUN-2341 and RUN-2340"],
          ["Milestones", a.milestones.map((q) => q.title + ", " + day(q.due)).join("; ")],
          ["Demo fingerprint", "Funder’s view " + pfp + "; everything " + ifp],
        ]),
        rqs: [
          ["Amount", $(n.floor) + " to " + $(n.ceiling), U(a.requested), a.requested >= n.floor && a.requested <= n.ceiling],
          ["Match (co-financing)", n.matchBps / 100 + "% of the request, " + $(need), U(a.match), a.match >= need],
          ["Documents", CK.length + " documents", nd + " here" + (miss.length ? ", " + and_(miss) + " missing" : ""), !miss.length],
          ["Closes", "26 Feb 2027, 17:00 New York", hasC(why, "notice_not_open") ? "The notice is closed" : "Now " + day(d.at), !X.dead],
          ["Permitted costs", "Not stated in the demo notice", "A person has to check the " + a.budget.length + " budget lines", null],
        ].map((q) => ({
          a: q[0],
          b: q[1],
          c: q[2],
          d: q[3] === null ? "Not known" : q[3] ? "Fits" : "Does not fit",
          col: q[3] ? BLU : AMB,
        })),
        nR: n.revision,
        amS: s.am ? "Hide the amounts" : "Try or change the amounts",
        amO: !!s.am || !!(err.rq || err.mt),
        amP: s.am ? "true" : "false",
        amF: () => set({ am: !s.am, err: {} }),
        rq: s.rq === null ? $(a.requested) : s.rq,
        setRq: tyA("rq"),
        mt: s.mt === null ? $(a.match) : s.mt,
        setMt: tyA("mt"),
        nt,
        ntA: n.revision === 3,
        ntB: n.revision === 4,
        setNt: (e) => set({ nt: e.target.value, mg: {} }),
        tryA,
        saveA: one(saveA),
        rh:
          c.st === "sent"
            ? X.dead
              ? "Revision " + c.rev + " was not decided before the call closed."
              : AW.length
                ? "Revision " + c.rev + " waits for a decision by " + awN + "."
                : "Revision " + c.rev + " needs a new request for review. " + nxN + " has not been asked yet."
            : dec
              ? "Last decision, on revision " + c.rev
              : "Revision " + c.rev + " has no decision yet.",
        dcs: DEC(dec),
        hasD: !!dec,
        noD: !dec && c.st !== "sent",
        form: mayR,
        seeF: () => openV("funder", "vw1571"),
        seenT: seenOk
          ? me + " has opened what the funder reads in revision " + c.rev + "."
          : "Not opened yet by " + me + " in this review.",
        dcp: [
          ch(isAp, "Approve", () => set({ dc: "approve", err: {}, mg: {} })),
          ch(s.dc === "changes", "Ask for changes", () => set({ dc: "changes", err: {}, mg: {} })),
        ],
        rs: s.rs,
        setRs: ty("rs"),
        cnV: !!s.cn,
        setCn: () => set({ cn: !s.cn, mg: {}, err: { ...err, cn: "" } }),
        cnY: isAp && !ansd,
        cnM: isAp && ansd,
        cnO: isAp && !ansd && !!s.cn,
        cnT: cond(a.match, QDUE, false).text,
        due: dv,
        setDue: ty("due"),
        dueW: isDay(dv) ? day(dv) : "(no date)",
        decide: one(decide),
        demoT: () => {
          set({
            dc: X.faults.length ? "changes" : "approve",
            rs: X.faults.length ? "Correct the listed points first." : RSN(ansd),
            cn: true,
            due: d.at.slice(0, 10) > pd ? "2027-02-15" : pd,
            err: {},
            mg: {},
          });
        },
        chks: CH_.map((q) => ({ ...q, bl: q.s !== "Passes" || !(ap || q.a === SHT) ? "" : q.b, bd: q.s === "Stops the file" ? q.b : "" })),
        stT: X.fileOk
          ? "Every check passed when the file was made, and every check passes now."
          : stops
            ? pl_(stops, "check stops", "checks stop") + " the file now."
            : "All " + CH_.length + " checks pass now. They run again when the file is made.",
        make: one(make),
        mkM: K_ === "make",
        mkP: K_ !== "make",
        hasF: !!F,
        fl: F ? (OLDF ? OLDF + ". Do not submit it" : "Ready for manual submission") : "",
        flC: X.fileOk ? BLU : AMB,
        flD: F
          ? kv([
              ["File of", "Application revision " + F.rev],
              ["Made", when(F.at) + " by " + NM[F.by]],
              ["Demo fingerprint", F.fp],
              ["Length", F.bytes.length.toLocaleString("en-US") + " characters"],
              ["Submitted", "No"],
            ])
          : [],
        flX: F ? F.bytes : "",
        ftS: s.ft ? "Hide the file text" : "Show the file text",
        ftP: s.ft ? "true" : "false",
        ftO: !!s.ft,
        ftF: () => set({ ft: !s.ft }),
        vf: s.vf,
        setVf: (e) => set({ vf: e.target.value }),
        vfT:
          (s.vf === "same" ? "" : "Test copy. ") +
          (VR.length ? VR.map(R.say).join(" ") : "The text and the fingerprint match, and the lines add up."),
        vfC: VR.length ? AMB : BLU,
        lk,
        lkY: !!lk.length,
        lkN: !lk.length,
        ts: s.ts,
        setTs: (e) => set({ ts: e.target.value }),
        tsT: RT_.t,
        tsC: RT_.made ? BLU : AMB,
        tsW: RT_.w ? "Next: " + RT_.w : "",
        tsF:
          "The example stays as it was: " +
          (RT_.same ? "demo fingerprint " + RT_.ifp + " before and after the attempt." : "its content changed."),
        taS: s.ta ? "Hide all tests" : "Show all " + RES.length + " tests",
        taP: s.ta ? "true" : "false",
        taO: !!s.ta,
        taF: () => set({ ta: !s.ta }),
        all: RES.map((q) => ({ a: q.n, b: q.t, c: q.ok ? "As expected" : "Not as expected", col: q.ok ? BLU : RED })),
        taN: RES.filter((q) => q.ok).length + " of " + RES.length + " as expected",
        past,
        gd: s.gd,
        setGd: (e) => set({ gd: e.target.value }),
        gN: paid ? "was needed before payroll on 12 Feb 2027, which has passed" : "is needed before payroll on 12 Feb 2027",
        gdE,
        gT:
          cv.timing === "breach_day"
            ? "Between " + U(cv.low) + " and " + U(cv.remaining) + " is still needed."
            : cv.remaining
              ? U(cv.remaining) + (paid ? " stayed" : " stays") + " open before payroll on " + day(cv.breach) + "."
              : "Nothing stays open before payroll on " + day(cv.breach) + " (test).",
        gP:
          (gdE
            ? "The date entered is not used, so the grant counts as 0."
            : gapP
              ? "This date has passed without a payment, so the grant counts as 0."
              : cv.timing === "unknown"
                ? "No payment date is entered, so the grant counts as 0."
                : cv.timing === "breach_day"
                  ? "A payment of " +
                    U(a.requested) +
                    " would arrive on payroll day. It is not known whether the money arrives before or after payroll on " +
                    day(cv.breach) +
                    "."
                  : "A payment of " +
                    U(a.requested) +
                    " on " +
                    day(gapD) +
                    (cv.timing === "before_breach"
                      ? " comes before payroll. This is only a test: the funder has not awarded anything."
                      : " comes too late for payroll.")) +
          (gapD === "2027-04-30"
            ? " The first payment is expected on that day."
            : " This is a test date. The first payment is expected on 30 Apr 2027."),
        who: s.who,
        setWho: (e) => {
          const w = e.target.value;
          set({ who: w, ...F0() });
          foc(R.maySee(w, d.at) ? (s.nocall ? "nc1571" : "hd1571") : "den1571");
        },
        ff: s.f,
        setFf: (e) => set({ f: e.target.value, mg: {}, err: {} }),
        cks: lt.map((q) => ({
          t: day(q[0]) + ": " + q[2],
          go: one(() => {
            set({
              d: { ...d, at: q[0] },
              ...F0(),
              mg: { at: "D", t: "The demo clock is now " + when(q[0]) + ". " + q[1] },
              log: [...(s.log || []), { t: "The demo clock moved to " + when(q[0]) + "." }],
            });
            foc("mD1571");
          }),
          on: "false",
          bd: "1px solid var(--control-border)",
          bg: "transparent",
        })),
        ckY: !!lt.length,
        ckN: !lt.length,
        back: {
          next: this.back({ d: DF }, "hd1571"),
          empty: this.back({ nocall: true }, "nc1571"),
          denied: this.back({ who: "park" }, "den1571"),
          stale: this.back({ d: DS }, "hd1571"),
          rec: this.back({ d: DA, mg: { at: "F", sw: "", t: RECT } }, "mF1571"),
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
