// #1570 Sponsorship and bounty terms with revisions: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Board 1570, sponsorship SPN-003 and task bounty BNT-008. Fictional data. Synchronous, no imports, no crypto.
// Money is whole cents as text. Rules marked [#1896] match funding-workflow.ts at 6bab03412. Rules marked [demo] are proposed and exist only here.
const R = (() => {
  const NOW = "2026-12-15T11:00:00Z";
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
  const add = (list) => list.reduce((n, x) => n + BigInt(x), 0n).toString();
  const money = (minor, currency) => {
    const s = String(minor).padStart(3, "0");
    return currency + " " + s.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ",") + "." + s.slice(-2);
  };
  // [main] funding-brief.ts:62: "4000", "4,000" or "4,000.50"; anything else is null
  const cents = (raw) => {
    const t = String(raw).trim();
    if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(t)) return null;
    const [w, f = ""] = t.replaceAll(",", "").split(".");
    const n = Number(w) * 100 + Number(f.padEnd(2, "0"));
    return Number.isSafeInteger(n) ? n : null;
  };
  const isDate = (d) =>
    /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + "T00:00:00Z")) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;

  const NAMES = {
    "A-Okafor": "A. Okafor",
    "R-Lindqvist": "R. Lindqvist",
    "M-Haddad": "M. Haddad",
    "K-Osei": "K. Osei",
    "T-Weber": "T. Weber",
    "J-Park": "J. Park",
    "C-Moraes": "C. Moraes (demo)",
    "Harbor-Lane-Labs": "D. Lane (demo), Harbor Lane Labs (demo)",
  };
  const PROJECTS = [
    { id: "PRJ-023", name: "Coastal Flood Study (demo)" },
    { id: "PRJ-032", name: "Coastal Flood Study, Phase 2 (demo)" },
    { id: "PRJ-014", name: "Atlas Runway Plan" },
  ];
  const EDITABLE = ["PRJ-023", "PRJ-032", "PRJ-014"]; // projects A. Okafor may edit in this demo
  const LEAD = "A-Okafor",
    SECOND = "K-Osei"; // [demo] project lead; second reviewer for conflicts and disputes

  // ---- terms and saved revisions
  const RIGHTS = "The study team keeps copyright. Harbor Lane Labs may use the results inside the company.";
  const base = {
    id: "SPN-003",
    type: "research_sponsorship",
    projectId: "PRJ-023",
    origin: "entered",
    sponsorId: "Harbor-Lane-Labs",
    purpose: "Test whether tide-gauge records improve flood-depth estimates",
    rights: RIGHTS,
    reviewerId: "M-Haddad",
    maintenanceOwnerId: "R-Lindqvist",
    invitedContributorIds: ["R-Lindqvist"],
  };
  const D1 = "Cleaned tide-gauge file with a quality report",
    D2 = "Flood-depth model version with a hold-out test";
  const r1 = {
    ...base,
    revision: 1,
    deliverables: [D1, D2],
    amount: { currency: "USD", minor: "2000000" },
    milestoneMinor: ["1000000", "1000000"],
    evaluationRules: "At least 95% of file checks pass.",
    milestones: [
      { id: "M1", dueOn: "2026-12-04" },
      { id: "M2", dueOn: "2026-12-18" },
    ],
    withdrawalTerms: "Either side may withdraw before a milestone is submitted.",
    disputeTerms: "A second reviewer decides.",
  };
  const r2 = {
    ...r1,
    revision: 2,
    deliverables: [D1, D2, "Maintenance handover plan"],
    amount: { currency: "USD", minor: "3000000" },
    milestoneMinor: ["1000000", "1000000", "1000000"],
    milestones: [...r1.milestones, { id: "M3", dueOn: "2027-01-29" }],
  };
  const r3 = {
    ...r2,
    revision: 3,
    evaluationRules:
      "M1: at least 95% of file checks pass. M2: mean error of modelled flood depth is 0.15 m or less on the hold-out stations.",
  };
  const r4 = {
    ...r3,
    revision: 4,
    deliverables: [D1, D2, "Maintenance handover plan with a named successor and a 30-day overlap"],
    milestones: [...r1.milestones, { id: "M3", dueOn: "2027-02-05" }],
    disputeTerms: "A second reviewer decides within 5 business days.",
  };
  // What A. Okafor typed after opening revision 3 at 10:20 UTC; not saved
  const DRAFT = {
    ...r3,
    revision: 4,
    deliverables: [D1, D2, "Maintenance handover plan with a tested restore from backup"],
    withdrawalTerms: "Either side may withdraw with 10 days of written notice. Accepted milestones stay on record.",
  };
  const BOTH = "Maintenance handover plan with a named successor, a 30-day overlap and a tested restore from backup";
  const SAVED = [
    { terms: r1, by: "A-Okafor", at: "2026-11-16T14:00:00Z" },
    { terms: r2, by: "R-Lindqvist", at: "2026-11-24T09:30:00Z" },
    { terms: r3, by: "A-Okafor", at: "2026-11-30T09:00:00Z" },
    { terms: r4, by: "R-Lindqvist", at: "2026-12-15T10:42:00Z" },
  ];
  const AGREED = [
    { revision: 3, fingerprint: fp(r3), party: "A-Okafor", at: "2026-11-30T14:00:00Z" },
    { revision: 3, fingerprint: fp(r3), party: "Harbor-Lane-Labs", at: "2026-11-30T15:00:00Z" },
  ];
  const BOUNTY = {
    id: "BNT-008",
    type: "task_bounty",
    claimRule: "exclusive",
    projectId: "PRJ-023",
    revision: 1,
    origin: "entered",
    sponsorId: "Harbor-Lane-Labs",
    purpose: "Give the flood-depth model an independent test",
    deliverables: ["Twenty labelled storm surge cases with expected depths"],
    rights: "The contributor keeps copyright. Harbor Lane Labs and the study team may use the cases.",
    amount: { currency: "USD", minor: "600000" },
    milestoneMinor: ["600000"],
    evaluationRules: "All 20 cases load and match the held-out depths within 0.05 m.",
    milestones: [{ id: "B1", dueOn: "2027-01-22" }],
    reviewerId: "M-Haddad",
    maintenanceOwnerId: "R-Lindqvist",
    withdrawalTerms: "The sponsor may withdraw before a claim.",
    disputeTerms: "A second reviewer decides within 5 business days.",
    invitedContributorIds: ["C-Moraes", "R-Lindqvist"],
  };
  const BOUNTY_SAVED = [{ terms: BOUNTY, by: "A-Okafor", at: "2026-11-25T10:00:00Z" }];

  const FIELDS = [
    ["purpose", "Purpose"],
    ["deliverables", "Deliverable"],
    ["rights", "Rights"],
    ["amount", "Amount"],
    ["milestoneMinor", "Milestone amount"],
    ["evaluationRules", "How it is judged"],
    ["milestones", "Due date"],
    ["sponsorId", "Sponsor"],
    ["reviewerId", "Reviewer"],
    ["maintenanceOwnerId", "Maintenance owner"],
    ["withdrawalTerms", "Withdrawal"],
    ["disputeTerms", "Disputes"],
    ["invitedContributorIds", "Invited contributors"],
  ];
  // One line per field; list fields give one line per milestone
  function lines(t) {
    const out = {};
    for (const [k] of FIELDS) {
      const v = t[k];
      if (k === "deliverables" || k === "milestoneMinor")
        v.forEach((x, i) => {
          out[k + "." + i] = x;
        });
      else if (k === "milestones")
        v.forEach((x, i) => {
          out[k + "." + i] = x.dueOn;
        });
      else if (k === "amount") out[k] = v.currency + " " + v.minor;
      else out[k] = Array.isArray(v) ? v.join(", ") : v;
    }
    return out;
  }
  const label = (key) => {
    const [k, i] = key.split(".");
    return FIELDS.find((f) => f[0] === k)[1] + (i === undefined ? "" : " M" + (Number(i) + 1));
  };
  function changes(before, after) {
    const a = lines(before),
      b = lines(after);
    return [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter((k) => a[k] !== b[k])
      .map((k) => ({ key: k, label: label(k), before: a[k] ?? null, after: b[k] ?? null }));
  }
  // [demo] three-way comparison of revision 3 (opened), revision 4 (saved meanwhile) and the draft
  // ask: terms the person has chosen on before ('sum' for the amounts). They stay a choice as long as the two texts differ
  function mergeRows(open, theirs, mine, ask = []) {
    const o = lines(open),
      t = lines(theirs),
      m = lines(mine);
    const rows = [...new Set([...Object.keys(o), ...Object.keys(t), ...Object.keys(m)])]
      .filter((k) => o[k] !== t[k] || o[k] !== m[k])
      .map((k) => ({
        key: k,
        label: label(k),
        open: o[k] ?? null,
        theirs: t[k] ?? null,
        mine: m[k] ?? null,
        take: t[k] === m[k] ? "same" : o[k] === t[k] ? "mine" : o[k] === m[k] ? "theirs" : "choose",
      }));
    // Amounts must add up, so a choice on one of them is a choice on all of them
    const amt = (r) => /^(amount|milestoneMinor)/.test(r.key),
      tied = ask.includes("sum") || rows.some((r) => amt(r) && r.take === "choose");
    return rows.map((r) => ((amt(r) ? tied : ask.includes(r.key)) && r.take !== "same" ? { ...r, take: "choose" } : r));
  }
  // choices: { key: 'theirs' | 'mine' | {text} }. Starts from the saved revision, so nothing the other person saved is lost silently.
  function merge(open, theirs, mine, choices = {}, ask = []) {
    if (theirs.milestones.length !== mine.milestones.length) return { refused: "milestone_count_differs" };
    const out = JSON.parse(JSON.stringify(theirs)),
      missing = [];
    const put = (key, v) => {
      const [k, i] = key.split(".");
      if (k === "milestones") out.milestones[i].dueOn = v;
      else if (i !== undefined) out[k][i] = v;
      else if (k === "amount") {
        const [c, n] = v.split(" ");
        out.amount = { currency: c, minor: n };
      } else out[k] = k === "invitedContributorIds" ? v.split(", ") : v;
    };
    for (const r of mergeRows(open, theirs, mine, ask)) {
      const c = r.take === "choose" ? choices[r.key] : r.take;
      if (r.take === "choose" && (!c || (typeof c === "object" && !String(c.text ?? "").trim()))) missing.push(r.key);
      else if (c === "mine") put(r.key, r.mine);
      else if (typeof c === "object") put(r.key, c.text.trim());
    }
    out.revision = theirs.revision + 1;
    return missing.length ? { missing } : { terms: out };
  }
  // Problems by field. Schema and distinct people as [#1896]; milestone sum, date order and second reviewer are [demo]
  function problems(t) {
    const out = {};
    const text = (v) => typeof v === "string" && v.trim().length > 0 && v.length <= 4000;
    for (const k of ["purpose", "rights", "evaluationRules", "withdrawalTerms", "disputeTerms"])
      if (!text(t[k])) out[k] = "Write this term. At most 4,000 characters.";
    if (!t.deliverables?.length || !t.deliverables.every(text)) out.deliverables = "Describe each deliverable.";
    if (!/^[1-9]\d{0,29}$/.test(t.amount?.minor ?? "")) out.amount = "Enter an amount above 0, for example 30,000.";
    else if (!t.milestoneMinor.every((x) => /^[1-9]\d{0,29}$/.test(x)) || add(t.milestoneMinor) !== t.amount.minor)
      out.amount = "The milestone amounts must add up to the requested amount.";
    if (!t.milestones?.length || !t.milestones.every((m) => isDate(m.dueOn))) out.milestones = "Enter a real due date for each milestone.";
    else if (t.milestones.some((m, i) => i && m.dueOn < t.milestones[i - 1].dueOn))
      out.milestones = "Due dates must follow the order of the milestones.";
    if (!t.sponsorId) out.sponsorId = "Choose the sponsor.";
    if (!t.maintenanceOwnerId) out.maintenanceOwnerId = "Choose who maintains the work.";
    if (!t.invitedContributorIds?.length) out.invitedContributorIds = "Invite at least one contributor.";
    else if (t.invitedContributorIds.includes(t.sponsorId)) out.invitedContributorIds = "The sponsor cannot be a contributor.";
    if (!t.reviewerId) out.reviewerId = "Choose a reviewer.";
    else if (t.reviewerId === t.sponsorId || t.invitedContributorIds?.includes(t.reviewerId))
      out.reviewerId = "The reviewer cannot be the sponsor or a contributor.";
    else if (t.reviewerId === SECOND) out.reviewerId = "K. Osei is the second reviewer. Choose someone else.";
    if (t.type === "task_bounty" && !["exclusive", "competition"].includes(t.claimRule))
      out.claimRule = "Choose exclusive claim or competition.";
    return out;
  }
  const preview = (terms) => (terms.origin === "fixture" ? { refused: "fixture_not_importable" } : { terms, fingerprint: fp(terms) }); // [#1896]
  // [#1896] same checks in the same order; nothing_changed is [demo]
  function save(saved, terms, q) {
    const p = preview(terms);
    if (p.refused) return p;
    const cur = saved.length ? saved[saved.length - 1].terms : null;
    if (Object.keys(problems(terms)).length) return { refused: "terms_incomplete", fields: problems(terms) };
    if (!q.editable.includes(q.projectId)) return { refused: "not_found" };
    if (terms.projectId !== q.projectId) return { refused: "project_mismatch" };
    if (p.fingerprint !== q.fingerprint) return { refused: "preview_changed" };
    if (q.expected !== (cur ? cur.revision : 0) || terms.revision !== q.expected + 1)
      return { refused: "revision_conflict", current: cur ? cur.revision : 0 };
    if (cur && (cur.id !== terms.id || cur.type !== terms.type || cur.projectId !== terms.projectId)) return { refused: "offer_mismatch" };
    if (cur && !changes(cur, terms).length) return { refused: "nothing_changed" };
    return { saved: [...saved, { terms, by: q.by, at: q.at }] };
  }
  // [demo] both parties agree one exact revision; a later revision needs a new agreement
  const agreedOn = (terms, agreed) => {
    const f = fp(terms),
      has = (p) => agreed.some((a) => a.party === p && a.fingerprint === f);
    return { sponsor: has(terms.sponsorId), lead: has(LEAD), both: has(terms.sponsorId) && has(LEAD) };
  };

  // ---- import of a tab draft. Shape as kept on main: LOCAL-DRAFT-n, scope PRJ-014 always, amount in cents
  const LOCAL = {
    id: "LOCAL-DRAFT-1",
    kind: "funding",
    scope: "PRJ-014",
    payload: {
      instrument: "task_bounty",
      subject: "dataset",
      amount: "250000",
      deliverable: "Outage log for the tide gauges, 2016 to 2025",
      evidence: "Every gap longer than 6 hours is listed",
      milestone: "Log by end of January",
      rights: "Contributor licenses the log to the study team",
      reviewer: "Someone from data quality",
      dispute: "Second reviewer within 5 business days",
    },
  };
  const EXAMPLE = {
    ...LOCAL,
    id: "LOCAL-DRAFT-2",
    payload: { ...LOCAL.payload, amount: "400000", deliverable: "Receivables-lag step for the cash-flow template, with unit tests" },
  };
  // [main] deliverables of the three example briefs, g09-decisions.ts:124-152
  const EXAMPLE_TEXTS = [
    "Receivables-lag step for the cash-flow template, with unit tests",
    "Loan schedule template (milestone M3)",
    "Simulated-order test harness for a paper rebalancing bot",
  ];
  const SAMPLES = ["FND-0003", "PLG-01", "PLG-02", "PLG-03", "PLG-04", "BNT-0004", "BNT-0005", "BNT-0007", "BNT-0008", "BNT-0009"];
  const words = (s) =>
    s
      .toLowerCase()
      .replace(/\(demo\)/g, "")
      .match(/[a-z0-9]+/g) || [];
  const similar = (id) => {
    const w = words(PROJECTS.find((p) => p.id === id).name)
      .slice(0, 2)
      .join(" ");
    return PROJECTS.filter((p) => p.id !== id && words(p.name).slice(0, 2).join(" ") === w);
  }; // [demo] same first two words
  // [demo] picks: projectId, sponsorId, contributors[], reviewerId, maintenanceOwnerId, dueOn, claimRule, withdrawalTerms
  function importPreview(d, picks = {}) {
    if (SAMPLES.includes(d.id) || EXAMPLE_TEXTS.includes(d.payload?.deliverable)) return { refused: "fixture_not_importable" };
    const p = d.payload,
      need = [
        ["projectId", "Project"],
        ["sponsorId", "Sponsor"],
        ["contributors", "Invited contributors"],
        ["reviewerId", "Reviewer"],
        ["maintenanceOwnerId", "Maintenance owner"],
        ["dueOn", "Due date"],
        ["claimRule", "Claim rule"],
        ["withdrawalTerms", "Withdrawal terms"],
      ];
    const missing = need.filter(([k]) => !(Array.isArray(picks[k]) ? picks[k].length : String(picks[k] ?? "").trim())).map((x) => x[1]);
    const rows = [
      ["Type", "Task bounty", "copied"],
      ["Amount", money(p.amount, "USD"), "copied"],
      ["Deliverable", p.deliverable, "copied"],
      ["How it is judged", p.evidence, "copied"],
      ["Rights", p.rights, "copied"],
      ["Disputes", p.dispute, "copied"],
      ["Reviewer", p.reviewer, "choose a person"],
      ["Milestone", p.milestone, "enter a date"],
      ["Project", d.scope, "not used: the old form writes this in every draft"],
      ["Subject", p.subject, "kept as a label only"],
    ];
    if (missing.length) return { rows, missing };
    const terms = {
      id: "BNT-011",
      type: "task_bounty",
      claimRule: picks.claimRule,
      projectId: picks.projectId,
      revision: 1,
      origin: "imported_draft",
      sponsorId: picks.sponsorId,
      purpose: "Fill gaps in the tide-gauge records",
      deliverables: [p.deliverable],
      rights: p.rights,
      amount: { currency: "USD", minor: p.amount },
      milestoneMinor: [p.amount],
      evaluationRules: p.evidence,
      milestones: [{ id: "B1", dueOn: picks.dueOn }],
      reviewerId: picks.reviewerId,
      maintenanceOwnerId: picks.maintenanceOwnerId,
      withdrawalTerms: picks.withdrawalTerms.trim(),
      disputeTerms: p.dispute,
      invitedContributorIds: picks.contributors,
    };
    const bad = problems(terms);
    return Object.keys(bad).length ? { rows, missing: [], fields: bad } : { rows, missing: [], ...preview(terms) };
  }

  // ---- work: submissions and events. One log per milestone [demo], because one accepted submission closes a whole #1896 log
  const OPEN_RIGHTS = "The study team keeps copyright. Harbor Lane Labs may use the results and pass them to others.";
  const WORK = {
    "SUB-041": {
      unit: "M1",
      version: 1,
      by: "R-Lindqvist",
      at: "2026-12-02T15:00:00Z",
      deliverable: "DS-061 v1",
      uses: [],
      test: "TST-041",
      result: "118 of 120 file checks pass (98.3%)",
      pass: 118 * 100 >= 120 * 95,
      ownership: RIGHTS,
      note: null,
      limits: "Gauges off line for more than 6 hours are marked, not filled.",
    },
    "SUB-042": {
      unit: "M2",
      version: 1,
      by: "R-Lindqvist",
      at: "2026-12-08T16:00:00Z",
      deliverable: "MDL-0051 v0.2",
      uses: ["DS-061 v1"],
      test: "TST-042",
      result: "Mean error 0.21 m on 18 hold-out stations",
      pass: 21 <= 15,
      ownership: RIGHTS,
      note: "Draft: surge term not fitted yet.",
      limits: null,
    },
    "SUB-043": {
      unit: "M2",
      version: 2,
      by: "R-Lindqvist",
      at: "2026-12-14T16:20:00Z",
      deliverable: "MDL-0051 v0.3",
      uses: ["DS-061 v1"],
      test: "TST-043",
      result: "Mean error 0.14 m on 18 hold-out stations",
      pass: 14 <= 15,
      ownership: OPEN_RIGHTS,
      note: null,
      limits: "Not tested above 3 m of surge.",
    },
    "SUB-044": {
      unit: "M2",
      version: 3,
      by: "R-Lindqvist",
      at: NOW,
      deliverable: "MDL-0051 v0.3",
      uses: ["DS-061 v1"],
      test: "TST-043",
      result: "Mean error 0.14 m on 18 hold-out stations",
      pass: 14 <= 15,
      ownership: RIGHTS,
      note: null,
      limits: "Not tested above 3 m of surge.",
    }, // simulated step
    "SUB-051": {
      unit: "B1",
      version: 1,
      by: "C-Moraes",
      at: NOW,
      deliverable: "DS-062 v1",
      uses: [],
      test: "TST-051",
      result: "20 of 20 cases match within 0.05 m",
      pass: true,
      ownership: BOUNTY.rights,
      note: null,
      limits: "Synthetic storms only.",
    },
  }; // simulated step
  const LINES = [
    ["deliverable", "Bound version"],
    ["uses", "Built from"],
    ["test", "Test record"],
    ["result", "Test result"],
    ["ownership", "Ownership"],
    ["limits", "Known limits"],
    ["note", "Note"],
  ];
  function compare(a, b) {
    const x = typeof a === "string" ? WORK[a] : a,
      y = typeof b === "string" ? WORK[b] : b;
    return LINES.map(([k, l]) => {
      const p = Array.isArray(x[k]) ? x[k].join(", ") || null : x[k],
        q = Array.isArray(y[k]) ? y[k].join(", ") || null : y[k];
      return { label: l, before: p, after: q, change: p === q ? "same" : p === null ? "added" : q === null ? "removed" : "changed" };
    }).filter((r) => r.before !== null || r.after !== null);
  }
  const submitEvent = (id) => {
    const w = WORK[id];
    return {
      id,
      kind: "submit",
      actorId: w.by,
      artifactDigest: fp({ v: w.deliverable, u: w.uses }),
      testEvidenceDigest: fp({ t: w.test, r: w.result }),
      ownershipTerms: w.ownership,
    };
  };
  const start = (terms) => ({ offer: terms, maintenanceOwnerId: terms.maintenanceOwnerId, events: [] });
  function submissionState(log, id) {
    const l = log.events.filter((e) => (e.kind === "decide" || e.kind === "dispute") && e.submissionId === id).pop();
    return !l
      ? "submitted"
      : l.kind === "dispute"
        ? "disputed"
        : l.decision === "accept"
          ? "accepted"
          : l.decision === "reject"
            ? "rejected"
            : "changes_requested";
  }
  // [demo, owner rule] an upheld rights challenge reopens the milestone: it is not accepted. The reviewer who decides says whether a
  // corrected version can replace the work. found is null while no rights challenge on this version was upheld.
  // about: the latest challenge concerns the rights, directly or because it challenges the decision on a rights challenge
  function rightsRecord(log, id) {
    let found = null,
      open = false,
      about = false;
    for (const e of log.events) {
      if (e.submissionId !== id) continue;
      if (e.kind === "dispute") {
        about = e.ground === "rights" || (e.ground === "decision" && about);
        open = true;
      }
      if (e.kind === "decide") {
        if (!open) about = false;
        if (e.decision === "accept") found = null;
        else if (e.upheld !== false && about) found = e.decision === "request_changes" ? "may_replace" : "no_replacement";
        open = false;
      }
    }
    return { found, about };
  }
  const rightsUpheld = (log, id) => rightsRecord(log, id).found;
  // rights that are challenged, or work refused or reopened after a challenge
  const inQuestion = (log, id) => ["disputed", "rejected"].includes(submissionState(log, id)) || rightsUpheld(log, id) !== null;
  const claimants = (log) => {
    const s = new Set();
    for (const e of log.events) {
      if (e.kind === "claim") s.add(e.actorId);
      if (e.kind === "release") s.delete(e.actorId);
    }
    return s;
  };
  // [#1896] recordWork, same order of checks
  function recordWork(log, e) {
    const no = (result) => ({ log, result }),
      before = log.events.find((x) => x.id === e.id);
    if (before) return no(canon(before) === canon(e) ? "duplicate" : "event_id_conflict");
    const yes = () => ({
      log: { ...log, maintenanceOwnerId: e.kind === "hand_over" ? e.successorId : log.maintenanceOwnerId, events: [...log.events, e] },
      result: "recorded",
    });
    const exclusive = log.offer.type === "research_sponsorship" || log.offer.claimRule === "exclusive",
      subs = log.events.filter((x) => x.kind === "submit"),
      accepted = subs.some((s) => submissionState(log, s.id) === "accepted"),
      holds = claimants(log);
    if (e.kind === "hand_over") return e.actorId === log.maintenanceOwnerId && e.successorId !== e.actorId ? yes() : no("not_permitted");
    if (e.kind === "decide" || e.kind === "dispute") {
      const s = subs.find((x) => x.id === e.submissionId);
      if (!s) return no("submission_unknown");
      const st = submissionState(log, s.id);
      if (e.kind === "dispute")
        return ![s.actorId, log.offer.sponsorId].includes(e.actorId) && e.ground === "decision"
          ? no("not_permitted")
          : st === "submitted" && e.ground === "decision"
            ? no("nothing_to_dispute")
            : yes();
      if (e.actorId !== log.offer.reviewerId || e.actorId === s.actorId) return no("not_permitted");
      if (e.conflict !== null) return no("reviewer_conflicted");
      if (st !== "submitted" && st !== "disputed") return no("already_decided");
      return e.decision === "accept" && subs.some((x) => x.id !== s.id && submissionState(log, x.id) === "accepted")
        ? no("already_accepted")
        : yes();
    }
    if (!log.offer.invitedContributorIds.includes(e.actorId)) return no("not_invited");
    if (e.kind === "release") return holds.has(e.actorId) ? yes() : no("not_claimed");
    if (accepted) return no("already_accepted");
    if (e.kind === "claim")
      return holds.has(e.actorId) ? no("already_claimed") : exclusive && holds.size ? no("claimed_by_another") : yes();
    return holds.has(e.actorId) ? yes() : no("not_claimed");
  }
  // [demo] who must decide now: the named reviewer first; after a dispute the second reviewer first. Nobody who already decided or declared a conflict; null when nobody independent is left
  function deciderFor(log, sid) {
    const used = new Set([
      ...(log.conflicts || []).filter((c) => c.submissionId === sid).map((c) => c.actorId),
      ...log.events.filter((e) => e.kind === "decide" && e.submissionId === sid).map((e) => e.actorId),
    ]);
    return (
      (submissionState(log, sid) === "disputed" ? [SECOND, log.offer.reviewerId] : [log.offer.reviewerId, SECOND]).find(
        (p) => !used.has(p),
      ) ?? null
    );
  }
  // [demo] stricter rules around recordWork. logs: all milestone logs of the same agreement, to see a challenged input
  function step(log, e, logs = [log]) {
    const no = (result) => ({ log, result });
    if (log.events.some((x) => x.id === e.id)) return recordWork(log, e);
    if (
      ["decide", "dispute", "hand_over"].includes(e.kind) &&
      !String((e.conflict ?? null) !== null ? e.conflict : (e.rationale ?? e.reason ?? "")).trim()
    )
      return no("reason_missing");
    if (e.kind === "dispute") {
      if (![log.offer.sponsorId, LEAD, log.offer.reviewerId, ...log.offer.invitedContributorIds].includes(e.actorId))
        return no("not_invited");
      if (log.events.some((x) => x.id === e.submissionId) && submissionState(log, e.submissionId) === "disputed")
        return no("already_disputed");
      return recordWork(log, e);
    }
    if (e.kind === "decide") {
      const s = log.events.find((x) => x.kind === "submit" && x.id === e.submissionId);
      if (!s) return no("submission_unknown");
      const st = submissionState(log, s.id);
      if (st !== "submitted" && st !== "disputed") return no("already_decided");
      const who = deciderFor(log, s.id);
      if (who === null) return no("reviewer_needed");
      if (e.actorId !== who)
        return no(e.actorId === log.offer.reviewerId || e.actorId === SECOND ? "other_reviewer_decides" : "not_permitted");
      if (e.conflict !== null)
        return {
          log: { ...log, conflicts: [...(log.conflicts || []), { submissionId: s.id, actorId: e.actorId, conflict: e.conflict }] },
          result: "reviewer_conflicted",
        };
      if (e.decision === "accept") {
        const w = WORK[s.id];
        if (!w.pass) return no("test_not_passed");
        if (s.ownershipTerms !== (s.under || log.offer).rights) return no("ownership_differs");
        if (
          w.uses.some((v) =>
            logs.some((l) => l.events.some((x) => x.kind === "submit" && WORK[x.id].deliverable === v && inQuestion(l, x.id))),
          )
        )
          return no("input_challenged");
      }
      const r = recordWork({ ...log, offer: { ...log.offer, reviewerId: who } }, e);
      return { log: { ...r.log, offer: log.offer }, result: r.result };
    }
    if (e.kind === "submit") {
      const l = log.events.filter((x) => x.kind === "submit").pop();
      if (l && rightsUpheld(log, l.id) === "no_replacement") return no("replacement_not_allowed");
    }
    return recordWork(log, e);
  }
  const ev = (id, kind, actorId, at, x = {}) => ({ id, kind, actorId, at, ...x });
  function seed() {
    // the recorded story at the demo clock
    const run = (terms, list) =>
      list.reduce((l, e) => {
        const r = step(l, e);
        if (r.result !== "recorded") throw new Error(e.id + " " + r.result);
        return r.log;
      }, start(terms));
    const sub = (id) => ({ ...submitEvent(id), at: WORK[id].at });
    return {
      M1: run(r3, [
        ev("E-01", "claim", "R-Lindqvist", "2026-12-01T09:00:00Z"),
        sub("SUB-041"),
        ev("E-02", "decide", "M-Haddad", "2026-12-03T10:00:00Z", {
          submissionId: "SUB-041",
          decision: "accept",
          rationale: "118 of 120 checks pass. The agreed minimum is 114.",
          conflict: null,
        }),
      ]),
      M2: run(r3, [
        ev("E-03", "claim", "R-Lindqvist", "2026-12-01T09:00:00Z"),
        sub("SUB-042"),
        ev("E-04", "decide", "M-Haddad", "2026-12-10T09:30:00Z", {
          submissionId: "SUB-042",
          decision: "request_changes",
          rationale: "Mean error 0.21 m is above the agreed 0.15 m.",
          conflict: null,
        }),
        sub("SUB-043"),
      ]),
      M3: run(r3, []),
      B1: run(BOUNTY, [ev("E-05", "claim", "C-Moraes", "2026-11-25T16:00:00Z")]),
    };
  }
  // Latest submission decides the milestone's state
  function unitState(log) {
    const s = log.events.filter((e) => e.kind === "submit").pop();
    return s
      ? { submission: s.id, state: submissionState(log, s.id) }
      : { submission: null, state: claimants(log).size ? "claimed" : "not_started" };
  }
  // [demo] submissions built from a version whose rights are challenged or refused, whatever their own state
  const affected = (logs) => {
    const all = Object.values(logs).flatMap((l) =>
        l.events.filter((e) => e.kind === "submit").map((e) => ({ id: e.id, state: submissionState(l, e.id), bad: inQuestion(l, e.id) })),
      ),
      bad = all.filter((x) => x.bad).map((x) => WORK[x.id].deliverable);
    return all.filter((x) => WORK[x.id].uses.some((v) => bad.includes(v)));
  };
  const late = (dueOn, at) => at.slice(0, 10) > dueOn; // [demo] by UTC date; the due day itself is on time
  // [demo] value of milestones by review state. It is a label on work, never money received
  function workValue(terms, logs) {
    const out = { accepted: "0", disputed: "0", other: "0" };
    terms.milestones.forEach((m, i) => {
      const st = logs[m.id] ? unitState(logs[m.id]).state : "not_started",
        k = st === "accepted" || st === "disputed" ? st : "other";
      out[k] = add([out[k], terms.milestoneMinor[i]]);
    });
    return out;
  }
  // Two people press Claim together; the order in which the server records them decides [#1896]
  function race(rule, first, second) {
    let log = start({ ...BOUNTY, claimRule: rule });
    const out = [];
    for (const [i, p] of [first, second].entries()) {
      const r = recordWork(log, { id: "T-" + i, kind: "claim", actorId: p });
      log = r.log;
      out.push({ who: p, result: r.result });
    }
    return { rows: out, holders: [...claimants(log)] };
  }
  // [demo] two steps: the owner names a successor, the successor accepts. Then [#1896] hand_over on every log
  function handover(logs, actorId, successorId, reason, acceptedBy) {
    const owner = Object.values(logs)[0].maintenanceOwnerId,
      o = Object.values(logs)[0].offer;
    if (actorId !== owner) return { refused: "not_permitted" };
    if (!String(reason).trim()) return { refused: "reason_missing" };
    if (successorId === owner) return { refused: "same_person" };
    if ([o.reviewerId, SECOND, "T-Weber"].includes(successorId)) return { refused: "successor_is_reviewer" };
    if (!["A-Okafor", "R-Lindqvist"].includes(successorId)) return { refused: "successor_no_access" };
    if (acceptedBy !== successorId) return { waiting: successorId };
    const out = {};
    for (const k of Object.keys(logs))
      out[k] = recordWork(logs[k], { id: "H-" + k + "-" + logs[k].events.length, kind: "hand_over", actorId, successorId, reason }).log;
    return { logs: out };
  }
  const carried = (logs) => ({
    openDisputes: Object.values(logs)
      .filter((l) => unitState(l).state === "disputed")
      .map((l) => unitState(l).submission),
    waiting: Object.values(logs)
      .filter((l) => unitState(l).state === "submitted")
      .map((l) => unitState(l).submission),
  });

  // ---- three separate amounts [#1896 fundingTotals]
  const RECORDS = [
    { kind: "commitment", id: "DOC-0102", agreement: "SPN-003", currency: "USD", minor: "2000000", evidence: "DOC-0102", on: "2026-11-20" },
  ];
  const requests = (list) =>
    list.map((t) => ({ kind: "requested", id: "REQ-" + t.id, agreement: t.id, currency: t.amount.currency, minor: t.amount.minor })); // from the latest saved revision
  function totals(records) {
    for (const r of records) {
      if (!/^[A-Z]{3}$/.test(r.currency)) return { refused: "currency_missing", id: r.id };
      if (!/^[1-9]\d{0,29}$/.test(r.minor)) return { refused: "amount_invalid", id: r.id };
      if (r.kind !== "requested" && !r.evidence) return { refused: "evidence_missing", id: r.id };
    }
    if (new Set(records.map((r) => r.id)).size !== records.length) return { refused: "record_duplicate" };
    const t = (c, k) => add(records.filter((r) => r.currency === c && r.kind === k).map((r) => r.minor));
    return {
      rows: [...new Set(records.map((r) => r.currency))]
        .sort()
        .map((c) => ({ currency: c, requested: t(c, "requested"), commitment: t(c, "commitment"), receipt: t(c, "receipt") })),
    };
  }
  const POLICY = {
    research_sponsorship: "POL-FUND r3 has no decision on sponsorship.",
    task_bounty: "POL-FUND r3 has no decision on task bounties; the earlier decision (r2) ended 30 Nov 2026.",
  };
  const MODEL = { id: "MDL-0051 v0.3", state: "Experimental, not qualified", live: false }; // never changed by any function here

  // ---- who sees and does what [demo]
  const VIEW = {
    "A-Okafor": { "SPN-003": "all", "BNT-008": "all" },
    "R-Lindqvist": { "SPN-003": "all", "BNT-008": "all" },
    "M-Haddad": { "SPN-003": "saved", "BNT-008": "saved" },
    "Harbor-Lane-Labs": { "SPN-003": "saved", "BNT-008": "saved" },
    "C-Moraes": { "BNT-008": "saved" },
    "K-Osei": { "SPN-003": "dispute", "BNT-008": "dispute" },
  };
  const sees = (person, id) => VIEW[person]?.[id] ?? "none";

  const SAY = {
    duplicate: "Already recorded. Nothing was added twice.",
    event_id_conflict: "This number already belongs to a different entry. Nothing changed.",
    fixture_not_importable: "This is a sample from the demo pages, not your request. Samples and sample pledges are never imported.",
    terms_incomplete: "Some terms are missing or do not fit. See the marked fields.",
    not_found:
      "You no longer have edit access to this project. Nothing was saved; your text is kept on this page. Ask A. Okafor, project lead.",
    project_mismatch: "The preview was made for another project. Preview again for the project you chose.",
    preview_changed: "The terms changed after the preview. Preview them again.",
    revision_conflict: "Someone saved a newer revision. Compare the two before you save.",
    offer_mismatch: "This text belongs to another agreement. Nothing was saved.",
    milestone_count_differs: "The two texts have a different number of milestones. Add or remove the milestone in a new revision first.",
    nothing_changed: "Nothing differs from the saved revision, so there is nothing to save.",
    not_permitted: "This person cannot take this step.",
    not_invited: "Only people invited to this agreement can do this.",
    claimed_by_another: "Someone else holds the exclusive claim.",
    already_claimed: "You already hold this claim.",
    not_claimed: "Claim the work before you submit it.",
    already_accepted: "A submission has already been accepted for this work.",
    already_decided: "This version already has a decision. A dispute or a new version reopens it.",
    nothing_to_dispute: "There is no decision to dispute yet.",
    already_disputed: "A dispute on this version is already open.",
    submission_unknown: "This version is not on record.",
    reason_missing: "Write the reason first.",
    reviewer_conflicted: "Conflict recorded. The second reviewer decides instead.",
    other_reviewer_decides: "The other reviewer decides this. Nobody reviews their own decision.",
    reviewer_needed: "No independent reviewer is left. A. Okafor must name one.",
    test_not_passed: "The agreed test is not met, so this cannot be accepted.",
    ownership_differs: "The ownership text differs from the agreed rights. Ask for a corrected version.",
    input_challenged: "This work is built from a file whose rights are challenged or refused. Decide that first.",
    replacement_not_allowed: "The reviewer decided that no corrected version can replace this work.",
    same_person: "Choose someone other than the current owner.",
    successor_is_reviewer: "A reviewer or validator cannot also maintain the work.",
    successor_no_access: "This person has no edit access to PRJ-023.",
    evidence_missing: "Name the document or bank record first. A promise alone is not counted.",
    amount_invalid: "Enter an amount above 0.",
    currency_missing: "Choose a currency.",
    record_duplicate: "This record is already counted.",
  };
  return {
    NOW,
    fp,
    money,
    cents,
    isDate,
    NAMES,
    PROJECTS,
    EDITABLE,
    LEAD,
    SECOND,
    RIGHTS,
    SAVED,
    AGREED,
    BOUNTY,
    BOUNTY_SAVED,
    DRAFT,
    BOTH,
    lines,
    changes,
    mergeRows,
    merge,
    problems,
    preview,
    save,
    agreedOn,
    LOCAL,
    EXAMPLE,
    SAMPLES,
    similar,
    importPreview,
    WORK,
    compare,
    submitEvent,
    start,
    submissionState,
    rightsRecord,
    rightsUpheld,
    claimants,
    recordWork,
    deciderFor,
    step,
    seed,
    unitState,
    affected,
    late,
    workValue,
    race,
    handover,
    carried,
    RECORDS,
    requests,
    totals,
    POLICY,
    MODEL,
    sees,
    SAY,
  };
})();

const NM = {
  "A-Okafor": "A. Okafor",
  "R-Lindqvist": "R. Lindqvist",
  "M-Haddad": "M. Haddad",
  "K-Osei": "K. Osei",
  "Harbor-Lane-Labs": "D. Lane (demo)",
  "C-Moraes": "C. Moraes (demo)",
  "T-Weber": "T. Weber",
  "J-Park": "J. Park",
};
const PROJ = (id) => {
  const q = R.PROJECTS.find((x) => x.id === id);
  return q ? q.id + ", " + q.name : "";
};
const fd = (d) => Number(d.slice(8, 10)) + " " + MO[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4),
  ft = (t) => fd(t) + ", " + t.slice(11, 16) + " UTC";
const DAY = (d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(d + "T00:00:00Z").getUTCDay()] + " " + fd(d);
const TODAY = R.NOW.slice(0, 10),
  MAXD = "2028-12-31";
const m2 = (x) => R.money(x, "USD"),
  m0 = (x) => m2(x).replace(/\.00$/, "");
const pl_ = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  and_ = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const dot = (t) => (/[.?!]$/.test(t) ? t : t + "."),
  cap = (t) => t.charAt(0).toUpperCase() + t.slice(1),
  NUMW = ["No", "One", "Two", "Three"];
const KV = (a) => a.map(([k, v]) => ({ k, v }));
const AMB = "var(--wa)",
  RED = "var(--bad)",
  BLU = "var(--prit)",
  GRY = "var(--mu)",
  WHT = "var(--tx)";
const UN = { M1: "Milestone 1", M2: "Milestone 2", M3: "Milestone 3", B1: "BNT-008" },
  verT = (id) => "version " + R.WORK[id].version;
const ST = {
    submitted: "Waiting for review",
    accepted: "Accepted",
    disputed: "Disputed",
    rejected: "Refused",
    changes_requested: "Changes requested",
    claimed: "Claimed",
    not_started: "Not started",
  },
  SC = { submitted: AMB, accepted: BLU, disputed: RED, rejected: RED, changes_requested: AMB, claimed: GRY, not_started: GRY };
const WFN = ["A-Okafor", "R-Lindqvist"];
// draft fields as typed, and the terms they stand for. Values are compared, not typed text.
const plain = (x) => {
  const q = m2(x).slice(4);
  return q.replace(/\.00$/, "");
};
const toF = (t) => ({
  amt: plain(t.amount.minor),
  a3: t.milestoneMinor[2] ? plain(t.milestoneMinor[2]) : "",
  due: t.milestones[2] ? t.milestones[2].dueOn : "",
  d3: t.deliverables[2] || "",
  rt: t.rights,
  wd: t.withdrawalTerms,
  dp: t.disputeTerms,
});
const trim = (x) => String(x).trim().replace(/\s+/g, " ");
const MAXC = 1e11; // cents: the limit of the brief editor on main, USD 1,000,000,000
const minor = (x) => {
  const c = R.cents(x);
  return c === null || c <= 0 || c > MAXC ? "" : String(c);
};
const toT = (o, f) =>
  Object.assign({}, o, {
    revision: o.revision + 1,
    amount: { currency: "USD", minor: minor(f.amt) },
    milestoneMinor: [o.milestoneMinor[0], o.milestoneMinor[1], minor(f.a3)],
    milestones: [o.milestones[0], o.milestones[1], { id: "M3", dueOn: f.due }],
    deliverables: [o.deliverables[0], o.deliverables[1], trim(f.d3)],
    rights: trim(f.rt),
    withdrawalTerms: trim(f.wd),
    disputeTerms: trim(f.dp),
  });
const KF = {
  amount: "amt",
  "milestoneMinor.2": "a3",
  "milestones.2": "due",
  "deliverables.2": "d3",
  rights: "rt",
  withdrawalTerms: "wd",
  disputeTerms: "dp",
};
// one choice per term; the requested amount and milestone 3 are one choice. SIG: the exact text of a choice in one set of terms
const GK = (key) => (/^(amount|milestoneMinor)/.test(key) ? "sum" : key),
  SIG = (t, k) => {
    const l = R.lines(t);
    return (k === "sum" ? ["amount", "milestoneMinor.2"] : [k]).map((q) => l[q]).join("|");
  };
const LBK = {
  sum: "Amount and Milestone amount M3",
  "deliverables.2": "Deliverable M3",
  "milestones.2": "Due date M3",
  rights: "Rights",
  withdrawalTerms: "Withdrawal",
  disputeTerms: "Disputes",
};
// a stored value in words
const VT = (key, v) =>
  v === null
    ? "Not there"
    : v === "" || / $/.test(v)
      ? "Not a usable value"
      : key === "amount"
        ? m2(v.split(" ")[1])
        : key.startsWith("milestoneMinor")
          ? m2(v)
          : key.startsWith("milestones")
            ? R.isDate(v)
              ? DAY(v)
              : "Not a usable value"
            : NM[v] || v;
const dateBad = (d) =>
  !R.isDate(d)
    ? "Enter a real date."
    : d < TODAY
      ? "Enter " + fd(TODAY) + " or later."
      : d > MAXD
        ? "Enter a date up to " + fd(MAXD) + "."
        : "";
// field problems of a full set of terms, by draft field
const TB = (t) => {
  const e = {},
    p = R.problems(t),
    x = t.milestoneMinor[2],
    a = t.amount.minor,
    d = t.milestones[2].dueOn;
  if (!a) e.amt = "Enter an amount above 0, for example 30,000. At most 1,000,000,000.";
  if (!x) e.a3 = "Enter an amount above 0, for example 10,000. At most 1,000,000,000.";
  if (a && x && p.amount)
    e.amt =
      "The three milestones add up to " +
      m2(t.milestoneMinor.reduce((q, z) => q + BigInt(z), 0n).toString()) +
      ". Enter the same amount here, or change milestone 3.";
  const db = dateBad(d);
  if (db) e.due = db;
  else if (p.milestones) e.due = "Milestone 3 cannot be due before milestone 2, " + fd(t.milestones[1].dueOn) + ".";
  if (!t.deliverables[2]) e.d3 = "Describe the deliverable.";
  if (p.rights) e.rt = p.rights;
  if (p.withdrawalTerms) e.wd = p.withdrawalTerms;
  if (p.disputeTerms) e.dp = p.disputeTerms;
  return e;
};
const P0 = () => ({
  projectId: "",
  sponsorId: "",
  contributors: "",
  reviewerId: "",
  maintenanceOwnerId: "",
  dueOn: "",
  claimRule: "",
  withdrawalTerms: "",
});
const PD = () => ({
  projectId: "",
  sponsorId: "Harbor-Lane-Labs",
  contributors: "C-Moraes",
  reviewerId: "M-Haddad",
  maintenanceOwnerId: "R-Lindqvist",
  dueOn: "2027-01-29",
  claimRule: "exclusive",
  withdrawalTerms: "The sponsor may withdraw before a claim.",
});
const picks = (p) =>
  Object.assign({}, p, { contributors: p.contributors ? [p.contributors] : [], withdrawalTerms: trim(p.withdrawalTerms) });
const PE = {
  Project: ["pr", "Choose the project. Nothing is chosen for you."],
  Sponsor: ["sp", "Choose the sponsor."],
  "Invited contributors": ["co", "Choose a contributor."],
  Reviewer: ["rv", "Choose the reviewer."],
  "Maintenance owner": ["mo", "Choose who maintains the work."],
  "Due date": ["du", "Enter a real date."],
  "Claim rule": ["cl", "Choose a claim rule."],
  "Withdrawal terms": ["iw", "Write the withdrawal terms."],
};
const PF = {
  reviewerId: "rv",
  maintenanceOwnerId: "mo",
  invitedContributorIds: "co",
  sponsorId: "sp",
  milestones: "du",
  claimRule: "cl",
  withdrawalTerms: "iw",
};
const SPN = (l) => ({ M1: l.M1, M2: l.M2, M3: l.M3 }),
  RULE = { exclusive: "One person only", competition: "Competition" };
const DEMOC = "DS-061 v1 includes gauge records whose licence we cannot confirm for company use.";
const F0 = () => ({ vs: "", cf: "", de: "", rs: "", cgO: false, cg: "", cr: "", ht: "", hr: "", err: {}, mg: {} });

const START = () =>
  Object.assign(
    {
      who: "A-Okafor",
      saved: R.SAVED.slice(),
      agreed: R.AGREED.slice(),
      dr: { "A-Okafor": { open: 3, f: toF(R.DRAFT), ch: {}, tx: {} } },
      lg: R.seed(),
      n: 1,
      mom: [],
      noA: false,
      emp: false,
      edO: false,
      eur: false,
      rf: false,
      rc: "exclusive",
      rp: "cr",
      im: { d: "", p: P0(), pv: null, sv: null },
      ho: null,
      hoL: [],
      rv: false,
      tmO: false,
      tmr: 0,
      seO: false,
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
    const K = SCREEN_TABS;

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

    const w = s.who,
      nm = NM[w],
      emp = !!s.emp,
      seS = R.sees(w, "SPN-003"),
      seB = R.sees(w, "BNT-008"),
      full = (q) => q === "all" || q === "saved",
      spY = !emp && full(seS),
      bnY = !emp && full(seB),
      edY = !emp && seS === "all",
      err = s.err || {},
      mg = s.mg || {},
      lg = s.lg,
      noA = w === "A-Okafor" && s.noA;
    const NOAC =
      "You no longer have edit access to PRJ-023, so nothing was recorded. Your text is kept on this page. Access is given back outside this page.";
    const tell = (at, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc("m" + at + "1570");
    };
    const badF = (e, id, o) => {
      set(Object.assign({ err: e, mg: {} }, o || {}));
      foc(id + "1570");
    };
    const note_ = (l, o, own) =>
        set(Object.assign({ log: [...(s.log || []), { t: fd(R.NOW) + ", " + nm + ": " + l, p: own ? w : "" }] }, o || {})),
      rec = (at, l, t, o, own) => {
        note_(l, Object.assign({ err: {}, mg: { at, t } }, o || {}), own);
        foc("m" + at + "1570");
      };
    const ed = (k) => (e) => {
      const q = Object.assign({}, err);
      delete q[k];
      set({ [k]: e.target.value, mg: {}, err: q });
    };
    const swp = (q, o, id) => {
      set(Object.assign(F0(), { who: q, emp: false, edO: false }, o || {}));
      if (id) foc(id + "1570");
    };
    const asA = (q, t, o, id) => ({ t, b: "Continue as " + NM[q] + (/demo/.test(NM[q]) ? "" : " (demo)"), go: () => swp(q, o, id) }),
      NOA = { t: "", b: "", go: () => {} };
    // ---- terms: the latest saved revision, and which one both parties agreed
    const L = s.saved[s.saved.length - 1].terms,
      LS = s.saved[s.saved.length - 1],
      ag = (q) => R.agreedOn(q, s.agreed),
      agL = ag(L),
      lastA = [...s.saved].reverse().find((x) => ag(x.terms).both),
      opT = (n) => s.saved[n - 1].terms;
    const clean = () => ({ open: L.revision, f: toF(L), ch: {}, tx: {} });
    const dOf = (q) => {
        const d = s.dr[q];
        return d && (d.open === L.revision || R.changes(opT(d.open), toT(opT(d.open), d.f)).length) ? d : clean();
      },
      d = dOf(w),
      oT = opT(d.open),
      mine = toT(oT, d.f),
      dirty = R.changes(oT, mine).length > 0,
      behind = dirty && d.open < L.revision;
    const ask = Object.keys(d.ch),
      mr = dirty ? R.mergeRows(oT, L, mine, ask) : [],
      need = behind ? mr.filter((r) => r.take === "choose") : [],
      nx = L.revision + 1;
    // a choice belongs to the two texts it was made between. A later revision or edit that changes one of them ends it for good, and the term is asked again while the two texts differ
    const endC = (k) => {
      const c = d.ch[k];
      if (!c) return "";
      const x = s.saved.slice(c.rev).find((q) => SIG(q.terms, k) !== c.th);
      return x ? "Revision " + x.terms.revision : c.over ? "Your edit" : "";
    };
    const cs = [...new Set(need.map((r) => GK(r.key)))].map((k) => {
      const c = d.ch[k],
        end = endC(k),
        rows = need.filter((r) => GK(r.key) === k),
        on = c && !end ? c.q : "",
        tx = trim(d.tx[k] || "");
      return {
        k,
        rows,
        on,
        typed: !!c && c.q === "text",
        label: rows.length > 1 ? LBK[k] : rows[0].label,
        val: on === "text" ? (tx ? { text: tx } : "") : on,
        end: end ? end + " changed " + (k === "sum" ? "these amounts" : "this term") + " after you chose. Choose again." : "",
      };
    });
    const chM = Object.fromEntries(need.map((r) => [r.key, cs.find((c) => c.k === GK(r.key)).val])),
      miss = cs.filter((c) => !c.val),
      nMs = miss.reduce((n, c) => n + c.rows.length, 0),
      again = miss.length > 0 && miss.every((c) => c.end);
    const goneC = behind
      ? Object.keys(d.ch)
          .filter((k) => endC(k) && !cs.some((c) => c.k === k))
          .map(
            (k) =>
              endC(k) +
              " changed " +
              LBK[k] +
              " after you chose, so your choice ended. Your draft and revision " +
              L.revision +
              " now say the same, so no new choice is needed." +
              (d.ch[k].q === "text" && trim(d.tx[k] || "") ? " The text you wrote for both is not used: “" + trim(d.tx[k]) + "”" : ""),
          )
          .join(" ")
      : "";
    // nothing left to save: with the choices made, the result is the latest saved text
    const nul = behind && !miss.length && ((M) => !!M.terms && !R.changes(L, M.terms).length)(R.merge(oT, L, mine, chM, ask));
    // one sentence for the headline and the save message. After a choice the draft itself still differs, only the result does not
    const nulT =
        (cs.length
          ? "With your " + (cs.length === 1 ? "choice" : "choices") + " nothing differs from revision " + L.revision
          : "Revision " + L.revision + " already has every change in your draft") + ", so there is nothing to save.",
      nulN = cs.length ? ", change it or make another choice." : " or change it.";
    const setD = (q, o) => set(Object.assign({ dr: Object.assign({}, s.dr, { [w]: Object.assign({}, d, q) }), mg: {} }, o || {}));
    const mkC = (k, q) => Object.assign({}, d.ch, { [k]: { q, rev: L.revision, th: SIG(L, k) } }),
      noE = (k) => {
        const q = Object.assign({}, err);
        delete q["c" + k];
        return q;
      };
    const edF = (k) => (e) => {
      const key = GK(Object.keys(KF).find((q) => KF[q] === k)),
        f = Object.assign({}, d.f, { [k]: e.target.value }),
        c = Object.assign({}, d.ch),
        q = noE(key);
      delete q[k];
      if (c[key] && SIG(toT(oT, f), key) !== SIG(mine, key)) c[key] = Object.assign({}, c[key], { over: true });
      setD({ f, ch: c }, { err: q });
    };
    const saveT = () => {
      if (noA) {
        tell("mg", NOAC);
        return;
      }
      if (!dirty) {
        tell("mg", "Nothing differs from revision " + L.revision + ", so there is nothing to save.");
        return;
      }
      let t = mine;
      if (behind) {
        const M = R.merge(oT, L, mine, chM, ask);
        if (M.missing) {
          const e = {};
          miss.forEach((c) => {
            e["c" + c.k] =
              c.end ||
              (c.on === "text"
                ? "Write one text for both, or choose one of the two."
                : c.k === "sum"
                  ? "Choose the amounts first."
                  : "Choose a text first.");
          });
          set({
            err: e,
            mg: {
              at: "mg",
              t:
                "Not saved. Revision " +
                L.revision +
                " is newer than revision " +
                d.open +
                ", which you opened. Your draft is kept. " +
                "Choose " +
                (again ? "again " : "") +
                "what goes in for " +
                and_(miss.map((c) => c.label)) +
                ".",
            },
          });
          foc("mmg1570");
          return;
        }
        if (M.refused) {
          tell("mg", R.SAY[M.refused]);
          return;
        }
        t = M.terms;
      }
      const e = TB(t),
        k0 = Object.keys(e)[0];
      if (k0) {
        badF(e, k0, { edO: true });
        return;
      }
      const q = R.save(s.saved, t, {
        expected: L.revision,
        projectId: "PRJ-023",
        editable: R.EDITABLE,
        fingerprint: R.fp(t),
        by: w,
        at: R.NOW,
      });
      if (q.refused) {
        tell("mg", q.refused === "nothing_changed" ? nulT + " Discard the draft" + nulN : R.SAY[q.refused]);
        return;
      }
      const dr = Object.assign({}, s.dr);
      delete dr[w];
      rec(
        "mg",
        "saved revision " +
          t.revision +
          " of SPN-003. Changed: " +
          R.changes(L, t)
            .map((x) => x.label)
            .join(", ") +
          ".",
        "Revision " +
          t.revision +
          " saved in this demo. It differs from revision " +
          L.revision +
          " in " +
          pl_(R.changes(L, t).length, "term") +
          ": " +
          and_(R.changes(L, t).map((x) => x.label)) +
          ". It is not agreed yet: both parties must agree it.",
        Object.assign({ saved: q.saved, dr, edO: false }, momO(lg, "Revision " + t.revision + " saved", t)),
      );
    };
    const isP = ["A-Okafor", "Harbor-Lane-Labs"].includes(w),
      myA = w === "A-Okafor" ? agL.lead : agL.sponsor,
      oth = w === "A-Okafor" ? "Harbor-Lane-Labs" : "A-Okafor",
      openP = [!agL.lead && "A-Okafor", !agL.sponsor && "Harbor-Lane-Labs"].filter(Boolean);
    const agGo = () => {
      if (noA) {
        tell("ag", NOAC);
        return;
      }
      if (!isP || myA) return;
      const a = [...s.agreed, { revision: L.revision, fingerprint: R.fp(L), party: w, at: R.NOW }],
        b = R.agreedOn(L, a).both;
      rec(
        "ag",
        "agreed revision " + L.revision + " of SPN-003.",
        b
          ? "Revision " + L.revision + " is agreed by both parties, in this demo. A later revision needs a new agreement."
          : "Your agreement to revision " + L.revision + " is recorded. " + NM[oth] + " must agree it too.",
        Object.assign({ agreed: a }, b ? momO(lg, "Revision " + L.revision + " agreed by both parties", L, L) : {}),
      );
    };
    // ---- money. One list of records feeds every total
    const spA = R.totals([...R.requests([L]), ...R.RECORDS]).rows[0],
      sv = s.im.sv,
      s11 = sv && sv.terms,
      see11 = !!s11 && s11.projectId === "PRJ-023" && !emp && (WFN.includes(w) || w === s11.reviewerId);
    const seen = [spY && L, bnY && R.BOUNTY, see11 && s11].filter(Boolean),
      T1 = (a, r) => ({
        a,
        b: r.requested === "0" ? "Nothing requested" : R.money(r.requested, r.currency),
        c: r.commitment === "0" ? R.money("0", r.currency) + ", no document" : R.money(r.commitment, r.currency),
        d: R.money(r.receipt, r.currency) + ", no bank record",
      });
    const EUR = { kind: "commitment", id: "DOC-0103", agreement: "example", currency: "EUR", minor: "500000", evidence: "DOC-0103" };
    const RCD = spY ? R.RECORDS : [],
      eur = s.eur && (w === "A-Okafor" || w === "R-Lindqvist" || w === "M-Haddad");
    const all = R.totals([...R.requests(seen), ...RCD, ...(eur ? [EUR] : [])]).rows || [];
    const tot = [
      ...seen.map((t) => T1(t.id, R.totals([...R.requests([t]), ...RCD.filter((r) => r.agreement === t.id)]).rows[0])),
      ...(seen.length > 1
        ? all
            .filter((r) => r.currency === "USD")
            .map((r) => T1(seen.length === 2 ? "Both, in USD" : "All " + NUMW[seen.length].toLowerCase() + ", in USD", r))
        : []),
      ...(eur ? all.filter((r) => r.currency === "EUR").map((r) => T1("Example only: DOC-0103, in EUR", r)) : []),
    ];
    const wv = (l, t) => R.workValue(t || lastA.terms, SPN(l)),
      V1 = wv(lg),
      momR = (a, v, t) => {
        const x = R.totals([...R.requests([t || L]), ...R.RECORDS]).rows[0];
        return { a, b: v.accepted, c: v.disputed, d: v.other, e: x.requested, f: x.commitment, g: x.receipt };
      };
    const mom0 = s.mom.length ? s.mom : [momR("Start of this demo", R.workValue(R.SAVED[2].terms, SPN(R.seed())), R.SAVED[3].terms)];
    const momO = (l, a, t, g) => {
      const n = momR(a, wv(l, g), t),
        o = mom0[mom0.length - 1],
        same = ["b", "c", "d", "e", "f", "g"].every((q) => n[q] === o[q]);
      return same ? {} : { mom: [...mom0, n] };
    };
    const accN = ["M1", "M2", "M3"].filter((u) => R.unitState(lg[u]).state === "accepted").length,
      disN = ["M1", "M2", "M3"].filter((u) => R.unitState(lg[u]).state === "disputed").length;
    // ---- work. visible versions first, then everything about the chosen one
    const subsOf = (u) => lg[u].events.filter((e) => e.kind === "submit").map((e) => e.id),
      flag = (id) => {
        const l = lg[R.WORK[id].unit];
        return (
          (l.conflicts || []).some((c) => c.submissionId === id) || l.events.some((e) => e.kind === "dispute" && e.submissionId === id)
        );
      };
    const sbm = (id) => lg[R.WORK[id].unit].events.find((e) => e.id === id),
      wk = (id) => Object.assign({}, R.WORK[id], { ownership: sbm(id).ownershipTerms }),
      und = (id) =>
        sbm(id).under ||
        (R.WORK[id].unit === "B1" ? { revision: 1, rights: R.BOUNTY.rights } : { revision: 3, rights: R.SAVED[2].terms.rights });
    const vis = emp
      ? []
      : ["M1", "M2", "M3", "B1"].flatMap((u) =>
          subsOf(u).filter((id) => (u === "B1" ? full(seB) : full(seS)) || ((u === "B1" ? seB : seS) === "dispute" && flag(id))),
        );
    const stOf = (id) => R.submissionState(lg[R.WORK[id].unit], id),
      lastV = (u) => subsOf(u).slice(-1)[0],
      isLast = (id) => lastV(R.WORK[id].unit) === id,
      upOf = (id) => R.rightsUpheld(lg[R.WORK[id].unit], id),
      stT = (id) => (upOf(id) && stOf(id) !== "disputed" ? "Reopened, not accepted" : ST[stOf(id)]);
    const whoD = (id) => R.deciderFor(lg[R.WORK[id].unit], id),
      opnW = vis.filter((id) => isLast(id) && ["submitted", "disputed"].includes(stOf(id)));
    const v = vis.includes(s.vs)
      ? s.vs
      : opnW.find((id) => whoD(id) === w) ||
        opnW.find((id) => stOf(id) === "disputed") ||
        opnW[0] ||
        vis.filter(isLast).pop() ||
        vis[vis.length - 1] ||
        "";
    const vu = v ? R.WORK[v].unit : "",
      W0 = v ? wk(v) : null,
      vst = v ? stOf(v) : "",
      vl = v ? lg[vu] : null,
      dcd = v && ["submitted", "disputed"].includes(vst) ? whoD(v) : null,
      opnV = !!v && isLast(v) && ["submitted", "disputed"].includes(vst);
    const nmW = (id) => (R.WORK[id].unit === "B1" ? "" : "SPN-003, ") + nmV(id).replace("Milestone", "milestone"),
      jr = v ? und(v) : null,
      jrT = !v ? "" : vu === "B1" ? "BNT-008, revision 1" : "revision " + jr.revision,
      newR =
        !!v && vu !== "B1" && lastA.terms.revision > jr.revision && lastA.terms.rights !== jr.rights
          ? "Revision " + lastA.terms.revision + ", agreed since then, has different rights. It applies to versions submitted after it."
          : "";
    const nmV = (id) => (R.WORK[id].unit === "B1" ? "BNT-008, " + verT(id) : UN[R.WORK[id].unit] + ", " + verT(id));
    const hist = (id) => {
      const l = lg[R.WORK[id].unit],
        o = [];
      const cf = (l.conflicts || []).filter((c) => c.submissionId === id);
      l.events.forEach((e, i) => {
        cf.filter((c) => c.pos === i).forEach((c) => o.push(CF(c)));
        if (e.kind === "submit" && e.id === id) o.push(ft(e.at || R.WORK[id].at) + ", " + NM[e.actorId] + " submitted it as " + id + ".");
        const up = e.kind === "decide" ? R.rightsUpheld({ ...l, events: l.events.slice(0, i + 1) }, id) : null;
        if (e.kind === "decide" && e.submissionId === id)
          o.push(
            ft(e.at) +
              ", " +
              NM[e.actorId] +
              " " +
              (e.upheld === false
                ? "did not uphold the challenge, so the earlier decision stands. " + NM[e.actorId]
                : up
                  ? "upheld the rights challenge, so it is not accepted and the milestone reopens. " +
                    (up === "may_replace" ? "A" : "No") +
                    " corrected version can replace it. " +
                    NM[e.actorId]
                  : { accept: "accepted it", reject: "refused it", request_changes: "asked for changes" }[e.decision]) +
              (e.upheld === false || up ? "" : " and") +
              " declared no conflict of interest. Reason: " +
              dot(e.rationale),
          );
        if (e.kind === "dispute" && e.submissionId === id)
          o.push(
            ft(e.at) +
              ", " +
              NM[e.actorId] +
              " challenged " +
              (e.ground === "rights" ? "the rights" : "the decision") +
              ". Reason: " +
              dot(e.reason),
          );
      });
      cf.filter((c) => c.pos >= l.events.length).forEach((c) => o.push(CF(c)));
      return o.map((t) => ({ t }));
    };
    const CF = (c) => ft(R.NOW) + ", " + NM[c.actorId] + " declared a conflict of interest and did not decide: " + dot(c.conflict);
    // one step on the work: rule first, then the record
    const step_ = (u, e) => {
      const g = u === "B1" ? [lg.B1] : [lg.M1, lg.M2, lg.M3],
        q = R.step(lg[u], Object.assign({ at: R.NOW }, e), g);
      let l = q.log;
      if (q.result === "reviewer_conflicted")
        l = Object.assign({}, l, {
          conflicts: l.conflicts.map((c) => (c.pos === undefined ? Object.assign({ pos: l.events.length }, c) : c)),
        });
      return { r: q.result, lg: Object.assign({}, lg, { [u]: l }) };
    };
    const rsT = trim(s.rs),
      crT = trim(s.cr);
    const moneyS = () => (vu === "B1" ? "" : " No amount received changed.");
    const m1Up = (l) => R.rightsUpheld(l.M1, "SUB-041"),
      noM2T = (l) =>
        m1Up(l) === "no_replacement"
          ? "Milestone 2 cannot be accepted: it is built from DS-061 v1, and the reviewer decided that no corrected version can replace that file. What happens next is still open."
          : "Milestone 2 cannot be accepted until a corrected gauge file with a new version number replaces DS-061 v1. That step is not in this demo.",
      NOM2 = noM2T(lg),
      m1Of = (l) => (R.unitState(l.M1).state !== "disputed" && m1Up(l) ? "rejected" : R.unitState(l.M1).state);
    const affT = (l) => {
      const a = R.affected(SPN(l)).filter(
        (x) => R.WORK[x.id].unit === "M2" && x.id === l.M2.events.filter((e) => e.kind === "submit").pop().id,
      );
      return a
        .map((x) =>
          x.state === "accepted"
            ? "Milestone 2 was accepted on work built from the same file. It stays accepted, but the file is in question."
            : m1Of(l) === "rejected"
              ? noM2T(l)
              : "Milestone 2 is built from the same file, so it cannot be accepted for now.",
        )
        .join("");
    };
    // "rejected" here covers both a refused file and one whose rights challenge was upheld: neither can be built on
    const m1S = m1Of(lg),
      m1R = m1S === "disputed" ? "are challenged" : m1Up(lg) ? "were challenged, and the challenge was upheld" : "are refused",
      m1X = ["disputed", "rejected"].includes(m1S) && vu === "M2";
    // the decision before the open challenge, and whether the challenge is about the rights or about the decision on a rights challenge
    const evV = v ? vl.events : [],
      dspI = evV.map((e) => e.kind === "dispute" && e.submissionId === v).lastIndexOf(true),
      ground = vst === "disputed" ? evV[dspI].ground : "",
      priorE = evV.slice(0, Math.max(dspI, 0)).filter((e) => e.kind === "decide" && e.submissionId === v),
      priorD = priorE.length ? priorE[priorE.length - 1].decision : "",
      rtC = vst === "disputed" && R.rightsRecord(vl, v).about;
    const upT = (id, up) =>
      up === "no_replacement"
        ? "The reviewer decided that no corrected version can replace the work. What happens next is still open."
        : "A corrected version can replace the work. " +
          (id === "SUB-043" ? "R. Lindqvist can submit version 3." : "That step is not in this demo.");
    const decide = () => {
      if (!opnV || dcd !== w) return;
      if (!s.cf) {
        badF({ cf: "Say first whether you have a conflict of interest." }, "cf0");
        return;
      }
      const conf = s.cf === "y";
      if (!conf && !s.de) {
        badF({ de: "Choose a decision." }, "de0");
        return;
      }
      if (!rsT) {
        badF({ rs: conf ? "Say what the conflict is." : "Write the reason first." }, "rs");
        return;
      }
      if (rsT.length > 500) {
        badF({ rs: "Use 500 characters or fewer." }, "rs");
        return;
      }
      const stands = !conf && s.de === "stands",
        e = {
          id: "D-" + s.n,
          kind: "decide",
          actorId: w,
          submissionId: v,
          decision: conf ? "reject" : stands ? priorD : s.de,
          rationale: rsT,
          conflict: conf ? rsT : null,
          ...(stands ? { upheld: false } : {}),
        },
        q = step_(vu, e),
        nd = R.deciderFor(q.lg[vu], v);
      const cl = { cf: "", de: "", rs: "", cgO: false, vs: v };
      if (q.r === "reviewer_conflicted") {
        rec(
          "wk",
          "declared a conflict of interest on " + v + ": " + dot(rsT),
          "Conflict recorded. You do not decide this version. " +
            (nd
              ? NM[nd] + " decides instead."
              : "Nobody independent is left. A. Okafor must name a reviewer, and that step is not in this demo."),
          Object.assign({ lg: q.lg, n: s.n + 1 }, cl),
        );
        return;
      }
      if (q.r !== "recorded") {
        tell(
          "wk",
          "Not recorded. " +
            ({
              input_challenged:
                "This work is built from DS-061 v1, whose rights " +
                m1R +
                (m1S === "disputed"
                  ? ". The challenge on milestone 1 must be decided first."
                  : m1Up(lg) === "no_replacement"
                    ? ". The reviewer decided that no corrected version can replace that file."
                    : ". Only a corrected file with a new version number would unblock it, and that step is not in this demo.") +
                " You can still ask for changes or refuse.",
              ownership_differs:
                "The test passes, but the ownership text differs from the agreed rights. It is judged against " +
                jrT +
                ", agreed when it was submitted. " +
                (newR ? newR + " " : "") +
                "Ask for changes, so that a corrected version can follow." +
                (!m1X
                  ? ""
                  : m1S === "disputed"
                    ? " The challenge on milestone 1 must also be decided before any version is accepted."
                    : " The rights of DS-061 v1 " + m1R + ", so a corrected version could not be accepted in this demo either."),
              test_not_passed: "The agreed test is not met, so this version cannot be accepted.",
            }[q.r] || R.SAY[q.r]),
        );
        return;
      }
      const up = stands ? null : R.rightsUpheld(q.lg[vu], v),
        t = stands
          ? "did not uphold the challenge on"
          : up
            ? "upheld the rights challenge on"
            : { accept: "accepted", reject: "refused", request_changes: "asked for changes on" }[s.de],
        ts = vu === "M1" ? m1Of(q.lg) : R.unitState(q.lg[vu]).state;
      rec(
        "wk",
        t + " " + v + " (" + nmW(v) + "). " + dot(rsT),
        (stands
          ? "Challenge not upheld. The earlier decision on " + nmW(v) + " stands."
          : up
            ? (vu === "B1" ? "BNT-008" : UN[vu] + " of SPN-003") + " is reopened and not accepted. " + upT(v, up)
            : s.de === "accept"
              ? nmW(v) + " is accepted. This is not a payment."
              : s.de === "reject"
                ? nmW(v) + " is refused. The submitted version stays on record."
                : "Changes requested on " +
                  nmW(v) +
                  ". " +
                  (v === "SUB-043" ? "R. Lindqvist can submit version 3." : "No further version is part of this demo.")) +
          (vu === "M1" && ts === "rejected" && spY
            ? " " + affT(q.lg)
            : vu === "M2" && ts !== "accepted" && m1S === "rejected"
              ? " " + NOM2
              : "") +
          moneyS(),
        Object.assign(
          { lg: q.lg, n: s.n + 1 },
          cl,
          vu === "B1"
            ? {}
            : momO(
                q.lg,
                nmV(v) +
                  " " +
                  (stands
                    ? "challenge not upheld"
                    : up
                      ? "reopened"
                      : { accept: "accepted", reject: "refused", request_changes: "needs changes" }[s.de]) +
                  " by " +
                  nm,
              ),
        ),
      );
    };
    const mayC =
      !!v &&
      isLast(v) &&
      vst !== "disputed" &&
      (["A-Okafor", "Harbor-Lane-Labs"].includes(w) || (vu === "B1" ? R.BOUNTY : R.SAVED[2].terms).invitedContributorIds.includes(w));
    const chal = () => {
      if (!mayC) return;
      if (noA) {
        tell("wk", NOAC);
        return;
      }
      if (!s.cg) {
        badF({ cg: "Choose what you challenge." }, "cg0");
        return;
      }
      if (!crT) {
        badF({ cr: "Write the reason first." }, "cr");
        return;
      }
      if (crT.length > 500) {
        badF({ cr: "Use 500 characters or fewer." }, "cr");
        return;
      }
      const q = step_(vu, { id: "C-" + s.n, kind: "dispute", actorId: w, submissionId: v, ground: s.cg, reason: crT });
      if (q.r !== "recorded") {
        tell(
          "wk",
          "Not recorded. " +
            ({
              not_permitted:
                "Only " +
                NM[W0.by] +
                ", who submitted the work, or the sponsor can challenge the decision. You can challenge the rights instead.",
              nothing_to_dispute: "There is no decision to challenge yet. You can challenge the rights.",
            }[q.r] || R.SAY[q.r]),
        );
        return;
      }
      const nd = R.deciderFor(q.lg[vu], v);
      rec(
        "wk",
        "challenged " + (s.cg === "rights" ? "the rights in " : "the decision on ") + v + " (" + nmW(v) + "). " + dot(crT),
        (vu === "B1" ? "BNT-008" : UN[vu] + " of SPN-003") +
          " disputed." +
          moneyS() +
          " " +
          (!nd
            ? "Nobody independent is left to decide. A. Okafor must name a reviewer, and that step is not in this demo."
            : nd === "K-Osei"
              ? "K. Osei decides, not M. Haddad."
              : NM[nd] + " decides, because K. Osei has already acted on this version.") +
          (vu === "M1" && spY && affT(q.lg) ? " " + affT(q.lg) : ""),
        Object.assign(
          { lg: q.lg, n: s.n + 1, cgO: false, cg: "", cr: "", cf: "", de: "", rs: "", vs: v },
          vu === "B1" ? {} : momO(q.lg, UN[vu] + " challenged by " + nm),
        ),
      );
    };
    const canV3 =
        lastV("M2") === "SUB-043" && ["changes_requested", "rejected"].includes(stOf("SUB-043")) && upOf("SUB-043") !== "no_replacement",
      okR = !v ? false : W0.ownership === jr.rights;
    const bAcc = subsOf("B1").includes("SUB-051") && stOf("SUB-051") === "accepted";
    // ---- headline and next step
    const isA_ = (n) => (n > 1 ? " are" : " is"),
      HM = (n) => NUMW[n] + (n > 1 ? " milestones" : " milestone") + " of SPN-003" + isA_(n);
    const m2A =
      R.unitState(lg.M2).state === "accepted" && ["disputed", "rejected"].includes(m1S) ? "built from a file whose rights " + m1R : "";
    const hT = agL.both
      ? "Yes, in this demo. Revision " +
        L.revision +
        " is agreed by both parties." +
        (dirty && edY ? " You also have an unsaved draft." : "")
      : edY && behind
        ? miss.length
          ? "Not yet. " +
            (LS.by === w ? "You" : NM[LS.by]) +
            " saved revision " +
            L.revision +
            " while you were editing. " +
            (nMs === 1 ? "One term needs" : nMs + " terms need") +
            " your choice before you can save revision " +
            nx +
            "."
          : nul
            ? "Not yet. " + nulT
            : "Not yet. " +
              (need.length ? "Your choices are made" : "No term needs your choice") +
              ". Save revision " +
              nx +
              ", then both parties must agree it."
        : edY && dirty
          ? "Not yet. Your changes to revision " + L.revision + " are not saved."
          : openP.length === 2
            ? "Not yet. Revision " + L.revision + " is saved. Both parties must agree it."
            : "Not yet. Revision " + L.revision + " still needs the agreement of " + NM[openP[0]] + ".";
    const hP =
      HM(accN) +
      " accepted" +
      (disN ? ", and " + NUMW[disN].toLowerCase() + isA_(disN) + " disputed" : "") +
      ". " +
      ["M1", "M2"]
        .filter((u) => upOf(lastV(u)) && stOf(lastV(u)) !== "disputed")
        .map((u) => UN[u] + " is reopened after an upheld rights challenge. ")
        .join("") +
      (m2A ? "Milestone 2 is " + m2A + ". " : "") +
      (bAcc ? "The work on BNT-008 is accepted too and counted separately. " : "") +
      "No money has been received." +
      (!agL.both && lastA ? " Revision " + lastA.terms.revision + " is the last one agreed by both parties." : "");
    const ow =
        ["M1", "M2"].map((u) => lastV(u)).find((id) => stOf(id) === "disputed" && whoD(id)) ||
        ["M1", "M2"].map((u) => lastV(u)).find((id) => stOf(id) === "submitted" && whoD(id)),
      stuck = ["M1", "M2"].map((u) => lastV(u)).find((id) => ["submitted", "disputed"].includes(stOf(id)) && !whoD(id)),
      dueT = (u) => fd(L.milestones[Number(u[1]) - 1].dueOn);
    const hW = ow
      ? stOf(ow) === "disputed"
        ? NM[whoD(ow)] + " decides the challenge on " + UN[R.WORK[ow].unit].toLowerCase() + "."
        : NM[whoD(ow)] + " reviews " + verT(ow) + " of milestone 2, due " + dueT("M2") + "."
      : canV3
        ? "R. Lindqvist submits version 3 of milestone 2, due " + dueT("M2") + "."
        : stuck
          ? "A. Okafor names an independent reviewer for " + UN[R.WORK[stuck].unit].toLowerCase() + ". That step is not in this demo."
          : "";
    const noM2 =
      R.unitState(lg.M2).state === "accepted"
        ? ""
        : m1S === "rejected"
          ? NOM2
          : m1S === "disputed" && !whoD("SUB-041")
            ? "Milestone 2 cannot be accepted until the challenge on milestone 1 is decided, and nobody independent is left to decide it."
            : "";
    // the first step of this viewer on the terms. The filled button of the first card is this step
    const goN =
      edY && miss.length
        ? "choose"
        : edY && nul
          ? "drop"
          : edY && dirty
            ? "save"
            : spY && isP && !myA
              ? "agree"
              : spY && isP && openP.length
                ? "other"
                : "";
    const n1 =
      goN === "choose"
        ? (again ? "choose again" : "choose") + " what goes in for " + and_(miss.map((r) => r.label)) + "."
        : goN === "save"
          ? "save revision " + nx + "."
          : goN === "drop"
            ? "discard your draft" + nulN
            : goN === "agree"
              ? "agree revision " + L.revision + ", if its terms fit."
              : goN === "other"
                ? NM[openP[0]] + " agrees revision " + L.revision + "."
                : "";
    const hN = [n1 ? "Next: " + n1 : "", hW ? (n1 ? "Then: " : "Next: ") + hW : "", noM2].filter(Boolean).join(" ");
    // ---- bounty
    const B1 = lg.B1,
      hold_ = [...R.claimants(B1)],
      b51 = subsOf("B1").includes("SUB-051"),
      bOpen = b51 && ["submitted", "disputed"].includes(stOf("SUB-051")),
      holdN = hold_.map((q) => NM[q]).join("");
    const bDo = (kind, l, t, x) => {
      const q = step_("B1", Object.assign({ id: "B-" + s.n, kind, actorId: w }, x || {}));
      if (q.r !== "recorded") {
        tell(
          "bn",
          "Not recorded. " +
            (q.r === "claimed_by_another"
              ? "Someone else holds the exclusive claim: " + holdN + ". " + NM[hold_[0]] + " would have to release it first."
              : R.SAY[q.r]),
        );
        return;
      }
      rec("bn", l, t, { lg: q.lg, n: s.n + 1 });
    };
    const race = ((o) => R.race(s.rc, o[0], o[1]))(
      { cr: ["C-Moraes", "R-Lindqvist"], rc: ["R-Lindqvist", "C-Moraes"], cc: ["C-Moraes", "C-Moraes"], jc: ["J-Park", "C-Moraes"] }[s.rp],
    );
    // ---- import
    const im = s.im,
      ip = im.p,
      setI = (o, x) => set(Object.assign({ im: Object.assign({}, im, o), mg: {} }, x || {})),
      edI = (k, ek) => (e) => {
        const q = Object.assign({}, err);
        delete q[ek];
        setI({ p: Object.assign({}, ip, { [k]: e.target.value }) }, { err: q });
      };
    const imP = R.importPreview(R.LOCAL, picks(ip)),
      pv = im.pv,
      pvC = pv && imP.terms && imP.fingerprint === pv.fingerprint;
    const iE = () => {
      const e = {};
      (imP.missing || []).forEach((q) => {
        e[PE[q][0]] = PE[q][1];
      });
      if (imP.fields)
        Object.keys(imP.fields).forEach((q) => {
          e[PF[q] || "pr"] = imP.fields[q];
        });
      if (ip.dueOn && dateBad(ip.dueOn)) e.du = dateBad(ip.dueOn);
      return e;
    };
    const IDS = { pr: "pr", sp: "sp", co: "co", rv: "rv", mo: "mo", du: "du", cl: "cl", iw: "iw" };
    const pvGo = () => {
      const e = iE(),
        o = Object.keys(IDS).find((q) => e[q]);
      if (o) {
        badF(e, o);
        return;
      }
      setI(
        { pv: { terms: imP.terms, fingerprint: imP.fingerprint } },
        { err: {}, mg: { at: "im", t: "Preview ready for " + PROJ(imP.terms.projectId) + ". Nothing is saved yet." } },
      );
      foc("mim1570");
    };
    const isGo = () => {
      if (!pv || sv) return;
      const pr = ip.projectId,
        sp = pr !== pv.terms.projectId && !!pr;
      const t = sp ? pv.terms : imP.terms;
      if (!t) {
        tell("im", "Not saved. " + R.SAY.preview_changed);
        return;
      }
      const q = R.save([], t, {
        expected: 0,
        projectId: pr,
        editable: R.EDITABLE.filter((x) => !(noA && x === "PRJ-023")),
        fingerprint: pv.fingerprint,
        by: w,
        at: R.NOW,
      });
      if (q.refused) {
        tell(
          "im",
          "Not saved. " +
            (q.refused === "not_found"
              ? "You no longer have edit access to " + pr + ". Your choices are kept on this page. Access is given back outside this page."
              : R.SAY[q.refused]),
        );
        return;
      }
      rec(
        "im",
        pr === "PRJ-023" ? "saved BNT-011, revision 1, in PRJ-023." : "saved LOCAL-DRAFT-1 as BNT-011, revision 1, in " + pr + ".",
        "BNT-011, revision 1, is saved in " + PROJ(pr) + ", in this demo. It is not published and nobody was invited.",
        { im: Object.assign({}, im, { sv: q.saved[0] }) },
        pr !== "PRJ-023",
      );
    };
    // ---- handover, for the milestones of SPN-003
    const own = lg.M1.maintenanceOwnerId,
      ho = s.ho,
      ca = R.carried(SPN(lg));
    const hoGo = () => {
      if (w !== own) return;
      if (noA) {
        tell("ho", NOAC);
        return;
      }
      const r = trim(s.hr);
      if (!s.ht) {
        badF({ ht: "Choose a successor." }, "ht");
        return;
      }
      const q = R.handover(SPN(lg), w, s.ht, r || "x", null);
      if (q.refused || (s.noA && s.ht === "A-Okafor")) {
        badF({ ht: R.SAY[q.refused || "successor_no_access"] }, "ht");
        return;
      }
      if (!r) {
        badF({ hr: "Write the reason first." }, "hr");
        return;
      }
      if (r.length > 500) {
        badF({ hr: "Use 500 characters or fewer." }, "hr");
        return;
      }
      rec(
        "ho",
        "named " + NM[s.ht] + " as successor for the work of SPN-003. " + dot(r),
        NM[s.ht] + " is named as successor and must accept. Until then " + nm + " stays the maintenance owner.",
        { ho: { to: s.ht, from: w, reason: r }, ht: "", hr: "" },
      );
    };
    const haGo = () => {
      if (!ho || w !== ho.to) return;
      if (noA) {
        tell("ho", NOAC);
        return;
      }
      const q = R.handover(SPN(lg), ho.from, ho.to, ho.reason, w);
      if (!q.logs) {
        tell("ho", "Not recorded. " + R.SAY[q.refused || "not_permitted"]);
        return;
      }
      const it = [...ca.openDisputes.map((x) => x + " (disputed)"), ...ca.waiting.map((x) => x + " (waiting for review)")];
      rec(
        "ho",
        "accepted the handover from " + NM[ho.from] + ".",
        "You are now the maintenance owner of the work in SPN-003." +
          (it.length ? " " + and_(it) + (it.length === 1 ? " goes" : " go") + " with it. Nothing was closed." : ""),
        {
          lg: Object.assign({}, lg, q.logs),
          ho: null,
          hoL: [
            ...s.hoL,
            { t: ft(R.NOW) + ", " + NM[ho.from] + " handed over to " + NM[ho.to] + ", who accepted. Reason: " + dot(ho.reason) },
          ],
        },
      );
    };
    const hoEnd = (l, t) => {
      if (!ho || !(w === own || w === ho.to)) return;
      if (w === own && noA) {
        tell("ho", NOAC);
        return;
      }
      rec("ho", l, t, { ho: null, hoL: [...s.hoL, { t: ft(R.NOW) + ", " + nm + " " + l + " Nothing changed hands." }] });
    };
    // ---- full terms as rows
    const TR = (t, x, o) =>
      KV([
        ["Saved", ft(x.at) + " by " + NM[x.by]],
        ...(o ? [["Agreed", o]] : []),
        ["Project", PROJ(t.projectId)],
        ["Sponsor", R.NAMES[t.sponsorId]],
        ["Invited contributors", and_(t.invitedContributorIds.map((q) => NM[q]))],
        ["Purpose", t.purpose],
        ["Deliverables", t.deliverables.map((q, i) => (t.milestones.length > 1 ? "M" + (i + 1) + ": " + dot(q) : q)).join(" ")],
        ["Rights", t.rights],
        [
          "Amount",
          m2(t.amount.minor) +
            (t.milestones.length > 1 ? ", " + t.milestoneMinor.map((q, i) => "M" + (i + 1) + " " + m2(q)).join(", ") : ", fixed"),
        ],
        ["How it is judged", t.evaluationRules],
        ["Due", t.milestones.map((q, i) => (t.milestones.length > 1 ? "M" + (i + 1) + " " : "") + DAY(q.dueOn)).join(", ")],
        ["Reviewer", NM[t.reviewerId] + ", second reviewer K. Osei"],
        [
          "Maintenance owner",
          NM[t.maintenanceOwnerId] +
            (t.id === "SPN-003" && own !== t.maintenanceOwnerId ? " in this text. Since the handover: " + NM[own] : ""),
        ],
        ["Withdrawal", t.withdrawalTerms],
        ["Disputes", t.disputeTerms],
        ...(t.claimRule ? [["Claim rule", RULE[t.claimRule]]] : []),
        ["Check code", R.fp(t)],
      ]);
    // one answer to "agreed?" for the table and the terms: only the latest revision can still be agreed
    const agQ = (t) => {
        const a = ag(t),
          n = t.revision,
          o = a.lead ? "A. Okafor" : a.sponsor ? "D. Lane (demo)" : "",
          r = lastA.terms.revision;
        return a.both
          ? n < r
            ? "Agreed earlier, replaced by revision " + r
            : "Yes, agreed by both"
          : n < L.revision
            ? "No, replaced" + (o ? ". Only " + o + " had agreed" : "")
            : o
              ? "Not yet, only " + o
              : "No, not agreed";
      },
      agT = (t) => [agQ(t), ...s.agreed.filter((q) => q.fingerprint === R.fp(t)).map((q) => NM[q.party] + ", " + ft(q.at))].join("; ");
    const tr = s.tmr && s.tmr <= s.saved.length ? s.tmr : L.revision;
    const T11 = () => TR(s11, sv, "Not agreed. Not published, and nobody is invited");
    // what a decision on a challenge does to the work, in the words of the button
    const deL = (q) => {
      if (vst !== "disputed") return { accept: "Accept", request_changes: "Ask for changes", reject: "Refuse" }[q];
      if (q === "stands") return "Challenge not upheld: the earlier decision stands";
      const b = priorD,
        x = {
          accept: b === "accept" ? "keep the work accepted" : "accept the work",
          request_changes: rtC ? "reopen, and a corrected version can replace the work" : "ask for changes to the work",
          reject: rtC ? "reopen, and no corrected version can replace the work" : "refuse the work",
        }[q];
      const up =
        !b || b === "accept" || ground === "rights"
          ? q === "accept"
            ? "Challenge not upheld: "
            : "Challenge upheld: "
          : ground === "decision"
            ? q === "accept"
              ? "Challenge upheld: "
              : q === b
                ? "Challenge not upheld: "
                : ""
            : "";
      return up ? up + x : cap(x);
    };
    const lgY = WFN.includes(w),
      anyV = spY || bnY || vis.length > 0 || emp;
    // a state tab shows its text only to a person who may open what it describes. The drafts in Empty, Stale and Recovery belong to A. Okafor
    const tabD =
      s.tab === "denied" ||
      (s.tab !== "primary" &&
        !{ next: full(seS), empty: w === "A-Okafor", loading: anyV, stale: w === "A-Okafor", recovery: w === "A-Okafor" }[s.tab]);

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
        is: tabD ? Object.fromEntries(K.map((k) => [k, k === "denied"])) : base.is,
        denB: s.tab === "denied" && anyV,
        hdP: !tabD && !["loading", "recovery"].includes(s.tab) && (s.tab !== "primary" || anyV),
        hdN: s.tab === "empty" || (s.tab === "primary" && emp) ? "PRJ-032" : "PRJ-023",
        ok: spY || bnY || emp,
        srY: lgY || w === "M-Haddad",
        polK: !spY && !bnY,
        den: !anyV,
        spY,
        bnY,
        edY,
        amY: !emp && (spY || bnY),
        empY: emp,
        ...(emp
          ? ((t) => ({
              k1l: "Agreements in PRJ-032",
              k1: t ? "1" : "None",
              k1s: t ? "BNT-011, a task bounty" : "PRJ-023 is another project",
              k2l: "Requested",
              k2: t ? m0(t.amount.minor) : "Nothing recorded",
              k2s: t ? "BNT-011, revision 1" : "Not the same as zero",
              k3l: "Documented commitment",
              k3: t ? m0("0") : "Nothing recorded",
              k3s: t ? "No document on file" : "Not the same as zero",
              k4l: "Received",
              k4: t ? m0("0") : "Nothing recorded",
              k4s: t ? "No bank record" : "Not the same as zero",
            }))(s11 && s11.projectId === "PRJ-032" ? s11 : null)
          : spY
            ? {
                k1l: "Requested",
                k1: m0(spA.requested),
                k1s: "SPN-003, saved revision " + L.revision,
                k2l: "Documented commitment",
                k2: m0(spA.commitment),
                k2s: "SPN-003, letter DOC-0102. Not cash",
                k3l: "Received",
                k3: m0(spA.receipt),
                k3s: "SPN-003, no bank record",
                k4l: "Accepted work, SPN-003",
                k4: accN + " of " + L.milestones.length + " milestones",
                k4s:
                  "Agreed value " +
                  m0(V1.accepted) +
                  ". Not a payment." +
                  (disN ? " " + disN + " disputed." : "") +
                  (m2A ? " Milestone 2 is " + m2A + "." : "") +
                  " BNT-008, separately: " +
                  (bAcc ? m0(R.BOUNTY.amount.minor) + " accepted." : "nothing accepted."),
              }
            : {
                k1l: "Requested",
                k1: m0(R.BOUNTY.amount.minor),
                k1s: "BNT-008, fixed",
                k2l: "Documented commitment",
                k2: m0("0"),
                k2s: "No document on file",
                k3l: "Received",
                k3: m0("0"),
                k3s: "No bank record",
                k4l: "Your work",
                k4: b51 ? stT("SUB-051") : "Nothing submitted",
                k4s: bAcc ? "Agreed value " + m0(R.BOUNTY.amount.minor) + ". Not a payment." : "Due " + fd(R.BOUNTY.milestones[0].dueOn),
              }),
        hT,
        hP,
        hN,
        rvH: s.rv
          ? "All " + s.saved.length + " saved revisions, newest first"
          : !lastA || lastA.terms.revision === L.revision
            ? "The latest revision"
            : "The latest revision and the last one agreed",
        rvT: s.rv ? "Hide older revisions" : "Show all saved revisions",
        rvX: s.rv ? "true" : "false",
        rvF: () => set({ rv: !s.rv, mg: {} }),
        agNb: spY && !agL.both && (!isP || myA) && !!openP.length,
        revs: [...s.saved]
          .reverse()
          .map((x, i) => {
            const t = x.terms,
              q = ag(t),
              n = t.revision;
            return {
              a: "Revision " + n,
              b: ft(x.at) + ", " + NM[x.by],
              c:
                n === 1
                  ? "First text"
                  : R.changes(s.saved[n - 2].terms, t)
                      .map((y) => y.label)
                      .join(", "),
              d: agQ(t),
              col: q.both && n === lastA.terms.revision ? BLU : i === 0 ? AMB : GRY,
              n,
            };
          })
          .filter((x) => s.rv || x.n === L.revision || (lastA && x.n === lastA.terms.revision)),
        agM: goN === "agree",
        agO: spY && isP && !myA && goN !== "agree",
        gnY: ["choose", "save", "drop"].includes(goN),
        gnB:
          goN === "choose"
            ? "Go to the choice for " + miss.map((r) => r.label)[0]
            : goN === "drop"
              ? "Go to “Discard my draft”"
              : "Go to “Save as revision " + nx + "”",
        gnGo: () => {
          if (goN === "choose") foc("c" + cs.indexOf(miss[0]) + "1570theirs");
          else foc(goN === "drop" ? "dd1570" : "sv1570");
        },
        agD: dirty
          ? "You can also agree revision " +
            L.revision +
            " as it is. Your draft stays as it is, unsaved." +
            (nul ? "" : " If you save it later as revision " + nx + ", both parties must agree again.")
          : "",
        agB: "Agree revision " + L.revision + " as " + nm,
        agGo,
        agN: spY && !agL.both && (!isP || myA),
        agA:
          openP.length && !(isP && !myA)
            ? asA(
                openP[0],
                isP
                  ? NM[oth] + " has not agreed revision " + L.revision + " yet."
                  : "Only A. Okafor and D. Lane (demo) can agree the terms.",
                {},
                "hd",
              )
            : NOA,
        mAg: mg.at === "ag" ? mg.t : "",
        pol: "Outside this demo POL-FUND r3 does not allow these steps: it has no decision on sponsorship or task bounties; the earlier decision on task bounties (r2) ended 30 Nov 2026. “Agreed” means that both parties agreed this text inside the demo. No signed agreement document is on file.",
        mgT: !dirty
          ? "Change the terms"
          : behind
            ? "Revision " + L.revision + " is newer than the one you opened"
            : "Your unsaved changes to revision " + L.revision,
        mgP: !dirty
          ? "You have no unsaved changes. Your draft starts from revision " + L.revision + "."
          : behind
            ? "You opened revision " +
              d.open +
              (w === "A-Okafor" && d.open === 3 ? " at 10:20 UTC" : "") +
              ". " +
              (LS.by === w ? "You" : NM[LS.by]) +
              " saved revision " +
              L.revision +
              " on " +
              ft(LS.at) +
              ". " +
              (need.length
                ? cs.length < need.length || need.some((r) => r.theirs === r.open || r.mine === r.open)
                  ? pl_(need.length, "term") +
                    (need.length === 1 ? " needs " : " need ") +
                    pl_(cs.length, "choice") +
                    ". " +
                    (cs.length < need.length ? "Amounts that must add up are chosen together. " : "")
                  : pl_(need.length, "term") +
                    " changed on both sides and " +
                    (need.length === 1 ? "needs" : "need") +
                    " one choice" +
                    (need.length === 1 ? "" : " each") +
                    ". "
                : "No term needs a choice. ") +
              (mr.length > need.length
                ? (mr.length - need.length === 1 ? "The other one is" : "The other " + (mr.length - need.length) + " are") +
                  " kept without asking."
                : "") +
              (goneC ? " " + goneC : "")
            : pl_(mr.length, "term") + (mr.length === 1 ? " differs" : " differ") + " from the saved text.",
        mrB: behind,
        mrS: dirty && !behind,
        mO: "revision\u00a0" + d.open,
        mL: "revision\u00a0" + L.revision,
        mr: mr.map((r) => {
          const c = chM[r.key];
          return {
            a: r.label,
            b: VT(r.key, r.open),
            c:
              r.theirs === r.open
                ? ask.includes(GK(r.key)) && r.take === "choose"
                  ? "Back to what you opened"
                  : "No change"
                : VT(r.key, r.theirs),
            d:
              r.mine === r.open
                ? ask.includes(GK(r.key)) && r.take === "choose"
                  ? "Same as you opened"
                  : "Not touched"
                : VT(r.key, r.mine),
            e:
              r.take === "same"
                ? "Same on both sides"
                : r.take === "mine"
                  ? "Your draft"
                  : r.take === "theirs"
                    ? "Revision " + L.revision
                    : !c
                      ? "You choose below"
                      : c === "mine"
                        ? "Your draft, your choice"
                        : c === "theirs"
                          ? "Revision " + L.revision + ", your choice"
                          : "One text for both",
            col: r.take === "choose" && !c ? AMB : WHT,
          };
        }),
        chY: cs.length > 0,
        chs: cs.map((x, i) => {
          const { k, on } = x,
            er_ = err["c" + k] || "",
            e = er_ || x.end,
            free = ["deliverables.2", "rights", "withdrawalTerms", "disputeTerms"].includes(k),
            id = "c" + i + "1570",
            go = (q) => () => {
              setD({ ch: mkC(k, q) }, { err: noE(k) });
              foc(q === "text" ? "t" + i + "1570" : id + q);
            },
            wr = (v) => setD({ ch: mkC(k, "text"), tx: Object.assign({}, d.tx, { [k]: v }) }, { err: noE(k) });
          return {
            t: x.label,
            li: "l" + i + "1570",
            o: [
              ["theirs", "Use revision " + L.revision],
              ["mine", "Use my draft"],
              ...(free ? [["text", "Write one text for both"]] : []),
            ].map(([q, t]) => Object.assign(ch(on === q, t, go(q)), { id: id + q })),
            w: x.typed,
            tid: "t" + i + "1570",
            tx: d.tx[k] || "",
            set: (ev) => wr(ev.target.value),
            bad: er_ ? "true" : "false",
            eid: "e-t" + i + "1570",
            e,
            ec: er_ ? RED : AMB,
            dm: k === "deliverables.2" && SIG(L, k) === SIG(R.SAVED[3].terms, k) && SIG(mine, k) === SIG(R.DRAFT, k),
            dmGo: () => wr(R.BOTH),
          };
        }),
        drY: dirty,
        svM: dirty && !miss.length && !nul,
        svL: dirty && (miss.length > 0 || nul),
        nx: String(nx),
        svGo: saveT,
        edO: s.edO,
        edX: s.edO ? "true" : "false",
        edB: s.edO ? "Close the editor" : dirty ? "Edit my draft" : "Change a term",
        edF: () => {
          const q = Object.assign({}, s.dr);
          if (!dirty) delete q[w];
          set({ edO: !s.edO, mg: {}, err: {}, dr: q });
        },
        dcGo: () => {
          const q = Object.assign({}, s.dr);
          delete q[w];
          rec(
            "mg",
            "discarded an unsaved draft of SPN-003.",
            "Your draft is discarded. You now start from revision " + L.revision + ".",
            { dr: q, edO: false },
            true,
          );
        },
        mMg: mg.at === "mg" ? mg.t : "",
        amt: d.f.amt,
        a3: d.f.a3,
        due: d.f.due,
        d3: d.f.d3,
        rt: d.f.rt,
        wd: d.f.wd,
        dp: d.f.dp,
        setAmt: edF("amt"),
        setA3: edF("a3"),
        setDue: edF("due"),
        setD3: edF("d3"),
        setRt: edF("rt"),
        setWd: edF("wd"),
        setDp: edF("dp"),
        err,
        dw: { due: R.isDate(d.f.due) ? DAY(d.f.due) : "No date", iDu: R.isDate(ip.dueOn) ? DAY(ip.dueOn) : "No date" },
        amT: spY
          ? "Yes. On SPN-003, " +
            (accN ? "work with an agreed value of " + m0(V1.accepted) + " is accepted" : "no work is accepted now") +
            ", and " +
            m0(spA.receipt) +
            " has been received. On BNT-008, " +
            (bAcc ? "work with an agreed value of " + m0(R.BOUNTY.amount.minor) + " is accepted" : "no work is accepted") +
            ", and " +
            m0("0") +
            " has been received."
          : bAcc
            ? "Yes. Your work on BNT-008 is accepted, with an agreed value of " +
              m0(R.BOUNTY.amount.minor) +
              ". No payment was created, and " +
              m0("0") +
              " has been received."
            : "Yes. Your work on BNT-008 is not accepted. Accepting it would not create a payment.",
        bnV:
          "BNT-008 is counted separately and is not in these bars. Agreed value " +
          m0(R.BOUNTY.amount.minor) +
          ", " +
          (b51 ? stT("SUB-051").toLowerCase() : "nothing submitted") +
          ". Not a payment." +
          (L.milestoneMinor[2] === lastA.terms.milestoneMinor[2]
            ? ""
            : " Revision " + L.revision + " proposes " + m0(L.milestoneMinor[2]) + " for milestone 3, not agreed."),
        barA:
          "Money, SPN-003: requested " +
          m2(spA.requested) +
          ", documented commitment " +
          m2(spA.commitment) +
          ", received " +
          m2(spA.receipt) +
          ". Agreed value of the work on SPN-003: accepted " +
          m2(V1.accepted) +
          ", disputed " +
          m2(V1.disputed) +
          ", not accepted " +
          m2(V1.other) +
          ".",
        ...((mx) =>
          Object.fromEntries(
            [spA.requested, spA.commitment, spA.receipt, V1.accepted, V1.disputed, V1.other].flatMap((x, i) => [
              ["b" + (i + 1), ((Number(x) * 100) / mx).toFixed(1) + "%"],
              ["v" + (i + 1), m0(x)],
            ]),
          ))(Math.max(...[spA.requested, spA.commitment, V1.accepted, V1.disputed, V1.other].map(Number))),
        momY: mom0.length > 1,
        mom: mom0.map((r) =>
          Object.assign({ a: r.a }, Object.fromEntries(["b", "c", "d", "e", "f", "g"].map((q) => [q, m2(r[q]).slice(4)]))),
        ),
        tot,
        amX: lgY || w === "M-Haddad",
        eurT: s.eur ? "Remove the example in EUR" : "Add an example in EUR",
        eurF: () => set({ eur: !s.eur, mg: {} }),
        rfT: s.rf ? "Hide the refused records" : "Show records that are refused",
        rfP: s.rf ? "true" : "false",
        rfO: s.rf,
        rfF: () => set({ rf: !s.rf, mg: {} }),
        rfs: [
          ["Money without a bank record", { kind: "receipt", id: "x", minor: "1000000", evidence: "" }],
          ["A commitment without a document", { kind: "commitment", id: "x", minor: "1000000", evidence: "" }],
          ["An amount of 0", { kind: "commitment", id: "x", minor: "0", evidence: "x" }],
          ["DOC-0102 a second time", R.RECORDS[0]],
        ].map(([t, r]) =>
          ch(mg.at === "am" && mg.k === t, t, () => {
            const q = R.totals([...R.requests([L]), ...R.RECORDS, Object.assign({ currency: "USD" }, r)]);
            set({
              mg: {
                at: "am",
                k: t,
                t: "Test only. " + (q.refused ? "Refused. " + R.SAY[q.refused] : "Accepted.") + " The amounts did not change.",
              },
            });
            foc("mam1570");
          }),
        ),
        mAm: mg.at === "am" ? mg.t : "",
        gapY: spY && lgY,
        gapT: ((x) =>
          "CALC-0118 still shows a gap of USD 45,000.00 before payroll on 12 Feb 2027. A documented commitment is not cash. " +
          (x > 0
            ? "Even the full request of " + m2(spA.requested) + " would leave " + m2(String(x)) + "."
            : "Even a request of " + m2(spA.requested) + " counts as 0 until money is received."))(4500000 - Number(spA.requested)),
        wkY: !emp && (spY || (bnY && vis.length > 0) || vis.length > 0),
        wkH: spY
          ? "Which work is accepted, and what is waiting?"
          : w === "K-Osei"
            ? "Versions that need an independent decision"
            : "Your submitted work",
        lr: L.revision + (agL.both ? ", agreed" : ", saved but not agreed"),
        wkT: !v
          ? ""
          : spY
            ? "SPN-003, " +
              ["M1", "M2"].map((u) => UN[u].toLowerCase() + ": " + stT(lastV(u)).toLowerCase()).join("; ") +
              "; milestone 3: not started. BNT-008: " +
              (b51 ? stT("SUB-051").toLowerCase() : "nothing submitted") +
              "."
            : cap(nmW(v)) + ": " + stT(v).toLowerCase() + ".",
        wkP: spY
          ? "Each version is judged against the revision both parties had agreed when it was submitted. Every version stays readable."
          : "",
        ms: L.milestones.map((x, i) => {
          const u = R.unitState(lg[x.id]),
            dd = Math.round((Date.parse(x.dueOn) - Date.parse(TODAY)) / 864e5);
          return {
            a: "Milestone " + (i + 1),
            b: L.deliverables[i],
            c: ((q) =>
              m2(q) +
              (q === L.milestoneMinor[i] ? "" : ". Revision " + L.revision + " proposes " + m2(L.milestoneMinor[i]) + ", not agreed"))(
              lastA.terms.milestoneMinor[i],
            ),
            d:
              DAY(x.dueOn) +
              (u.state === "accepted" ? "" : dd === 0 ? ", today" : dd > 0 ? ", in " + pl_(dd, "day") : ", " + pl_(-dd, "day") + " ago"),
            e: (u.submission ? stT(u.submission) : ST[u.state]) + ".",
            f: u.submission
              ? u.submission +
                ", " +
                verT(u.submission) +
                (["submitted", "disputed"].includes(u.state)
                  ? ", " + (whoD(u.submission) ? NM[whoD(u.submission)] + " decides" : "no independent reviewer left")
                  : "") +
                (x.id === "M2" && m2A ? ". " + cap(m2A) : "")
              : "",
            col: SC[u.state],
          };
        }),
        vsY: vis.length > 1,
        vss: vis.map((id) =>
          ch(id === v, (spY || R.WORK[id].unit !== "B1" ? nmV(id) : nmV(id)) + ": " + stT(id).toLowerCase(), () =>
            set({ vs: id, cf: "", de: "", rs: "", cgO: false, cg: "", cr: "", err: {}, mg: {} }),
          ),
        ),
        vY: !!v,
        ...(() => {
          if (!v) return { cpY: false, cpN: false, cp: [], vd: [], vh: [] };
          const pr = subsOf(vu).filter((id) => vis.includes(id) && R.WORK[id].version === W0.version - 1)[0],
            q = pr ? R.compare(wk(pr), W0) : [],
            n = (c) => q.filter((x) => x.change === c).length;
          return {
            cpY: !!pr,
            cpN: !pr,
            cpT: pr ? UN[vu] + ", " + verT(pr) + " against " + verT(v) : "",
            cpA: pr ? cap(verT(pr)) + ", " + pr : "",
            cpB: cap(verT(v)) + ", " + v,
            cpH: verT(v) + ", " + v,
            cp: q.map((x) => ({
              a: x.label,
              b: x.before === null ? "Nothing" : x.before,
              c: x.after === null ? "Nothing" : x.after,
              d: { same: "Same", changed: "Changed", added: "Added", removed: "Removed" }[x.change],
              col: x.change === "same" ? GRY : x.label === "Ownership" ? (okR ? BLU : RED) : AMB,
            })),
            cpS: pr
              ? [
                  ["changed", "changed"],
                  ["added", "added"],
                  ["removed", "removed"],
                  ["same", "the same"],
                ]
                  .filter(([c]) => n(c))
                  .map(([c, t]) => n(c) + " " + t)
                  .join(", ")
              : "",
            vd: KV([
              ["Work", nmV(v)],
              ["Bound version", W0.deliverable],
              ...(W0.uses.length ? [["Built from", W0.uses.join(", ")]] : []),
              ["Test record", W0.test],
              ["Test result", W0.result],
              ["Ownership", W0.ownership],
              ["Known limits", W0.limits || "None stated"],
              ...(W0.note ? [["Note", W0.note]] : []),
              ["Submitted", ft(W0.at) + " by " + NM[W0.by]],
            ]),
            vR:
              (W0.pass ? "The agreed test is met." : "The agreed test is not met.") +
              " " +
              (okR ? "The ownership text matches the agreed rights in " : "The ownership text differs from the agreed rights in ") +
              jrT +
              (okR ? "." : ": “" + jr.rights + "”") +
              (newR ? " " + newR : "") +
              " " +
              (R.late((vu === "B1" ? R.BOUNTY : L).milestones[vu === "B1" ? 0 : Number(vu[1]) - 1].dueOn, W0.at)
                ? "Submitted after the due date."
                : "Submitted before the due date.") +
              (m1X
                ? " It is built from DS-061 v1, whose rights " +
                  m1R +
                  (vst === "accepted"
                    ? "."
                    : ", so it cannot be accepted" + (m1S === "disputed" ? " until that challenge is decided." : "."))
                : ""),
            vh: hist(v),
          };
        })(),
        dcO: opnV && dcd === w,
        dcR: rtC
          ? "If you uphold a challenge to the rights, the milestone reopens and is not accepted. You also decide whether a corrected version can replace the work."
          : "",
        dcH: vst === "disputed" ? "Decide the challenge" : "Your review",
        dcQ: ((c) => (c.length ? c.join(" ") + " The question is asked again for each version." : ""))(
          ((vl && vl.conflicts) || [])
            .filter((c) => c.submissionId !== v && c.actorId === w)
            .map((c) => "You declared a conflict of interest on " + verT(c.submissionId) + ": " + dot(c.conflict)),
        ),
        cfs: [
          ["n", "I have no conflict of interest"],
          ["y", "I have a conflict of interest"],
        ].map(([q, t]) =>
          Object.assign(
            ch(s.cf === q, t, () => {
              const e = Object.assign({}, err);
              delete e.cf;
              delete e.rs;
              set({ cf: q, rs: s.cf && s.cf !== q ? "" : s.rs, err: e, mg: {} });
            }),
            {},
          ),
        ),
        cfY: s.cf === "y",
        cfN: s.cf === "n",
        des: [
          ...(ground === "rights" && priorD && priorD !== "accept" ? ["stands"] : []),
          "accept",
          ...(vu === "M1" && !rtC ? [] : ["request_changes"]),
          "reject",
        ].map((q) =>
          ch(s.de === q, deL(q), () => {
            const e = Object.assign({}, err);
            delete e.de;
            set({ de: q, err: e, mg: {} });
          }),
        ),
        rs: s.rs,
        setRs: ed("rs"),
        dcGo2: decide,
        rsDm: () => {
          const e = Object.assign({}, err);
          delete e.rs;
          set({
            mg: {},
            err: e,
            rs:
              s.cf === "y"
                ? vu === "B1"
                  ? "Helped to prepare the storm surge cases"
                  : vu === "M1"
                    ? "Prepared part of the gauge file"
                    : "Co-wrote the hold-out test"
                : s.de === "stands"
                  ? "The challenge names nothing that the earlier decision left out."
                  : s.de === "accept"
                    ? vu === "M1"
                      ? "The licence of the gauge records is confirmed for company use."
                      : "The agreed test is met and the ownership text matches the agreed rights."
                    : s.de === "reject"
                      ? vu === "M1"
                        ? "The licence of some gauge records is not confirmed."
                        : "The work does not meet the agreed terms."
                      : vu === "M1"
                        ? "The licence of some gauge records is not confirmed. A corrected file without them can replace this one."
                        : okR
                          ? "The known limits need more detail."
                          : "The ownership text must match the agreed rights.",
          });
        },
        ...(() => {
          let a = NOA;

          if (v && !opnV) {
            a = !isLast(v)
              ? { t: "A later version replaced this one. It stays on record with its decision.", b: "", go: NOA.go }
              : canV3 && vu === "M2"
                ? w === "R-Lindqvist"
                  ? { t: "You can submit version 3 now." + (m1S === "rejected" ? " " + NOM2 : ""), b: "", go: NOA.go }
                  : spY
                    ? asA(
                        "R-Lindqvist",
                        "R. Lindqvist can submit version 3 now." + (m1S === "rejected" ? " " + NOM2 : ""),
                        { vs: "SUB-043" },
                        "wk",
                      )
                    : NOA
                : {
                    t:
                      vst === "accepted"
                        ? "Accepted. It can be challenged, and the decision then goes to someone else."
                        : upOf(v)
                          ? "Reopened and not accepted. " + upT(v, upOf(v))
                          : "This version is closed. No further version is part of this demo.",
                    b: "",
                    go: NOA.go,
                  };
          } else if (v && dcd !== w) {
            const mineT =
              W0.by === w
                ? "You submitted this version, so you cannot decide on it. "
                : vl.events.some((e) => e.kind === "decide" && e.submissionId === v && e.actorId === w)
                  ? "You made the earlier decision, so you do not decide the challenge. "
                  : (vl.conflicts || []).some((c) => c.submissionId === v && c.actorId === w)
                    ? "You declared a conflict of interest, so you do not decide. "
                    : "";
            a = dcd
              ? asA(
                  dcd,
                  mineT + NM[dcd] + (vst === "disputed" ? " decides the challenge on this version." : " decides on this version."),
                  { vs: v },
                  "wk",
                )
              : {
                  t: mineT + "No independent reviewer is left. A. Okafor must name one, and that step is not in this demo.",
                  b: "",
                  go: NOA.go,
                };
          }
          return { dcN: !!a.t, dcA: a };
        })(),
        sbY: canV3 && w === "R-Lindqvist" && vu === "M2",
        sbGo: () => {
          const q = step_(
            "M2",
            Object.assign(R.submitEvent("SUB-044"), {
              ownershipTerms: lastA.terms.rights,
              under: { revision: lastA.terms.revision, rights: lastA.terms.rights },
            }),
          );
          if (q.r !== "recorded") {
            tell("wk", R.SAY[q.r]);
            return;
          }
          rec(
            "wk",
            "submitted SUB-044, version 3 of milestone 2.",
            "Version 3 is submitted, in this demo, with the rights text of revision " +
              lastA.terms.revision +
              ". M. Haddad reviews it. Version 2 stays on record." +
              (m1S === "rejected" ? " " + NOM2 : ""),
            { lg: q.lg, vs: "SUB-044" },
          );
        },
        cgY: mayC,
        cgT: s.cgO ? "Close the challenge form" : "Challenge this version",
        cgP: s.cgO ? "true" : "false",
        cgO: s.cgO && mayC,
        cgM: !(canV3 && w === "R-Lindqvist" && vu === "M2"),
        cgL: canV3 && w === "R-Lindqvist" && vu === "M2",
        cgF: () => set({ cgO: !s.cgO, cg: "", cr: "", err: {}, mg: {} }),
        cgs: [
          ["rights", "The rights"],
          ["decision", "The decision"],
        ].map(([q, t]) =>
          ch(s.cg === q, t, () => {
            const e = Object.assign({}, err);
            delete e.cg;
            set({ cg: q, err: e, mg: {} });
          }),
        ),
        cr: s.cr,
        setCr: ed("cr"),
        cgGo: chal,
        crDm: () => {
          const e = Object.assign({}, err);
          delete e.cr;
          set({
            cr:
              vu === "M1" && s.cg !== "decision"
                ? DEMOC
                : s.cg === "decision"
                  ? "The reason given does not match the agreed terms."
                  : "The ownership text is not the one we agreed.",
            err: e,
            mg: {},
          });
        },
        cgS:
          spY && m1S === "accepted" && w !== "Harbor-Lane-Labs"
            ? () => swp("Harbor-Lane-Labs", { vs: "SUB-041", cgO: true, cg: "rights" }, "cr")
            : false,
        mWk: mg.at === "wk" ? mg.t : "",
        mdY: spY,
        mdT:
          "Unavailable. MDL-0051 v0.3 is “" +
          R.MODEL.state +
          "”, and accepting work does not change that. The separate review by T. Weber, independent validator, has not started.",
        bnH: B1.events
          .filter((e) => ["claim", "release"].includes(e.kind))
          .map((e) => ({
            t: ft(e.at) + ", " + NM[e.actorId] + (e.kind === "claim" ? " claimed BNT-008." : " released the claim on BNT-008."),
          })),
        bnT: bAcc
          ? "The work of C. Moraes (demo) on BNT-008 is accepted. This is not a payment." +
            (hold_.length && hold_[0] !== "C-Moraes"
              ? " " + holdN + " claimed it later. That claim cannot be used while this acceptance stands."
              : "")
          : hold_.length
            ? (hold_[0] === w ? "You hold" : holdN + " holds") +
              " the only claim. " +
              (b51 ? "Version 1: " + stT("SUB-051").toLowerCase() + "." : "Nothing is submitted.")
            : "Nobody. An invited person can claim it." + (b51 ? " Version 1: " + stT("SUB-051").toLowerCase() + "." : ""),
        bnP:
          "Fixed at " +
          m2(R.BOUNTY.amount.minor) +
          ", due " +
          DAY(R.BOUNTY.milestones[0].dueOn) +
          ". " +
          R.BOUNTY.deliverables[0] +
          ". The sponsor would pay any reward outside GeFi. Invited: " +
          and_(R.BOUNTY.invitedContributorIds.map((q) => NM[q])) +
          ".",
        clY: R.BOUNTY.invitedContributorIds.includes(w) && !hold_.includes(w) && !bAcc,
        clGo: () =>
          bDo(
            "claim",
            "claimed BNT-008.",
            "You hold the only claim on BNT-008." + (w === "R-Lindqvist" ? " R. Lindqvist has nothing to submit in this demo." : ""),
          ),
        rlY: hold_.includes(w) && !bAcc,
        rlGo: () => {
          if (bOpen) {
            tell("bn", "Not recorded. Version 1 is still waiting for a decision. Release the claim after it.");
            return;
          }
          bDo("release", "released the claim on BNT-008.", "You released the claim. Another invited person can claim the work now.");
        },
        suY: w === "C-Moraes" && hold_.includes(w) && !b51,
        suGo: () => {
          const q = step_("B1", R.submitEvent("SUB-051"));
          if (q.r !== "recorded") {
            tell("bn", "Not recorded. " + R.SAY[q.r]);
            return;
          }
          rec(
            "bn",
            "submitted SUB-051 for BNT-008.",
            "Version 1 is submitted, in this demo. M. Haddad reviews it. Submitting does not create a payment.",
            { lg: q.lg },
          );
        },
        bvA:
          !b51 && hold_[0] === "C-Moraes" && w !== "C-Moraes"
            ? asA("C-Moraes", "", {}, "bn")
            : bOpen && whoD("SUB-051") && whoD("SUB-051") !== w && w !== "C-Moraes"
              ? asA(whoD("SUB-051"), "", { vs: "SUB-051" }, "wk")
              : NOA,
        mBn: mg.at === "bn" ? mg.t : "",
        rc: s.rc,
        rp: s.rp,
        setRc: (e) => set({ rc: e.target.value, mg: {} }),
        setRp: (e) => set({ rp: e.target.value, mg: {} }),
        rcr: race.rows.map((x, i) => ({
          a: i + 1 + ". " + (x.who === "J-Park" ? "Someone not invited" : NM[x.who]) + ":",
          b:
            x.result === "recorded"
              ? "holds a claim."
              : x.result === "claimed_by_another"
                ? "refused, someone else holds the claim."
                : x.result === "already_claimed"
                  ? "refused, already holds it."
                  : "refused, not invited.",
        })),
        rcT:
          s.rc === "exclusive"
            ? "The first claim recorded wins. " + (race.holders.length === 1 ? "Only " + NM[race.holders[0]] + " may submit." : "")
            : "Every invited person may hold a claim. " +
              (race.holders.length === 1 ? "Here one person holds one. " : "Here two people hold one. ") +
              "At most one submission can be accepted.",
        imY: w === "A-Okafor",
        pvM: !pvC,
        pvL: !!pvC,
        isM: !!pvC && ip.projectId === pv.terms.projectId,
        isL: !!pv && !(pvC && ip.projectId === pv.terms.projectId),
        imT: sv
          ? "LOCAL-DRAFT-1 is saved as BNT-011 in " + PROJ(s11.projectId) + "."
          : "LOCAL-DRAFT-1 is only in this tab. It is not saved.",
        imP: sv ? "It was brought in once and cannot be brought in again." : "Preview it first. Samples are never brought in.",
        ims: sv
          ? []
          : [
              ["a", "LOCAL-DRAFT-1"],
              ["b", "LOCAL-DRAFT-2"],
              ["c", "PLG-01"],
            ].map(([q, t]) => ch(im.d === q, t, () => setI({ d: q, pv: null }, { err: {} }))),
        imO: im.d === "a" && !sv,
        imR:
          !sv && ["b", "c"].includes(im.d) ? "Refused. " + R.SAY[R.importPreview(im.d === "b" ? R.EXAMPLE : { id: "PLG-01" }).refused] : "",
        imr: im.d === "a" ? imP.rows.map(([a, b, c]) => ({ a, b: b === "dataset" ? "Dataset" : b, c: cap(c) })) : [],
        iPr: ip.projectId,
        iSp: ip.sponsorId,
        iCo: ip.contributors,
        iRv: ip.reviewerId,
        iMo: ip.maintenanceOwnerId,
        iDu: ip.dueOn,
        iCl: ip.claimRule,
        iWd: ip.withdrawalTerms,
        setPr: edI("projectId", "pr"),
        setSp: edI("sponsorId", "sp"),
        setCo: edI("contributors", "co"),
        setRv: edI("reviewerId", "rv"),
        setMo: edI("maintenanceOwnerId", "mo"),
        setDu: edI("dueOn", "du"),
        setCl: edI("claimRule", "cl"),
        setIw: edI("withdrawalTerms", "iw"),
        simT:
          ip.projectId && R.similar(ip.projectId).length
            ? R.similar(ip.projectId)
                .map((x) => x.id + ", " + x.name + ", has a similar name.")
                .join(" ") +
              " Check the number: you chose " +
              ip.projectId +
              "."
            : "",
        imDm: () => {
          setI({ p: Object.assign(PD(), { projectId: ip.projectId }) }, { err: {} });
          foc("pr1570");
        },
        pvGo,
        pvY: !!sv || (!!pv && im.d === "a"),
        pvH: sv ? "Saved: BNT-011, revision 1" : "Preview: BNT-011, revision 1",
        pvd: sv ? T11() : pv ? TR(pv.terms, { at: R.NOW, by: "A-Okafor" }).filter((x) => x.k !== "Saved") : [],
        pvOld: pv && !sv && !pvC ? "Your choices changed after this preview. Preview them again before you save." : "",
        svY: !sv,
        iPrT: ip.projectId || "no project yet",
        isGo,
        mIm: mg.at === "im" ? mg.t : "",
        empX: () => {
          set(Object.assign(F0(), { emp: false }));
          foc("hd1570");
        },
        emT: s11 && s11.projectId === "PRJ-032" ? "PRJ-032 has one agreement: BNT-011." : "PRJ-032 has no sponsorship or bounty yet.",
        emP: s11
          ? s11.projectId === "PRJ-032"
            ? "It came from LOCAL-DRAFT-1. Revision 1 is saved in this demo and not published."
            : "BNT-011 was saved in " + PROJ(s11.projectId) + ", not here."
          : "Nothing is missing. SPN-003 and BNT-008 belong to PRJ-023, which has a similar name. You can preview a draft from this tab below.",
        tmY: bnY && !spY,
        tmT: s.tmO ? "Hide the terms" : "Show every term",
        t11Y: see11,
        t11: see11 ? T11() : [],
        tmX: s.tmO ? "true" : "false",
        tmO: s.tmO,
        tmF: () => set({ tmO: !s.tmO, mg: {} }),
        tmr: s.saved.map((x) => ch(x.terms.revision === tr, "Revision " + x.terms.revision, () => set({ tmr: x.terms.revision, mg: {} }))),
        tms: spY ? TR(opT(tr), s.saved[tr - 1], agT(opT(tr))) : [],
        tmb: TR(R.BOUNTY, R.BOUNTY_SAVED[0]),
        hoY: !emp && (edY || w === "M-Haddad"),
        hoT: ho
          ? NM[ho.to] + " has been named. " + NM[own] + " stays the owner until " + NM[ho.to] + " accepts."
          : NM[own] + " maintains the work of SPN-003.",
        hoP:
          "A handover needs two people: the owner names a successor, and the successor accepts. It closes nothing: open challenges and waiting versions go with it. " +
          (own !== L.maintenanceOwnerId
            ? "Revision " + L.revision + " still names " + NM[L.maintenanceOwnerId] + "; the handover below is the later record."
            : "It covers SPN-003 only, not BNT-008."),
        hoN: w === own && !ho,
        hoA: !!ho && w === ho.to,
        hoW: !!ho && w === own,
        hoWd: () =>
          hoEnd(
            "withdrew the naming of " + NM[ho.to] + " as successor.",
            "The naming is withdrawn. " + nm + " stays the maintenance owner and can name someone again.",
          ),
        hoDe: () =>
          hoEnd(
            "declined to take over the work of SPN-003.",
            "You declined. " + NM[own] + " stays the maintenance owner and can name someone else.",
          ),
        hoB: ho
          ? w === ho.to
            ? NOA
            : asA(ho.to, "Only " + NM[ho.to] + " can accept.", {}, "ho")
          : w === own
            ? NOA
            : asA(own, "Only the owner, " + NM[own] + ", can name a successor.", {}, "ho"),
        ht: s.ht,
        setHt: ed("ht"),
        hr: s.hr,
        setHr: ed("hr"),
        hoGo,
        haGo,
        mHo: mg.at === "ho" ? mg.t : "",
        hoHs: s.hoL.length > 0,
        hoL: s.hoL,
        seY: !emp && edY,
        seT: s.seO ? "Hide the list" : "Show who can open what",
        se1: s.seO && !see11,
        se2: s.seO && see11,
        seP: s.seO ? "true" : "false",
        seO: s.seO,
        seF: () => set({ seO: !s.seO, mg: {} }),
        see: Object.keys(NM).map((q) => ({
          a: NM[q],
          b: ((x) =>
            x === "all"
              ? "Everything. Drafts: only their own"
              : x === "saved"
                ? "Saved revisions and submitted work"
                : x === "dispute"
                  ? "Only a version with a conflict or challenge, and its record"
                  : "Nothing")(R.sees(q, "SPN-003")),
          c: ((x) =>
            x === "all"
              ? "Everything"
              : x === "saved"
                ? "The saved terms and submitted work"
                : x === "dispute"
                  ? "The same rule"
                  : "Nothing")(R.sees(q, "BNT-008")),
          d: WFN.includes(q)
            ? "Everything"
            : s11 && q === s11.reviewerId
              ? "The saved terms"
              : s11 && (q === s11.sponsorId || s11.invitedContributorIds.includes(q))
                ? "Nothing until invited"
                : "Nothing",
        })),
        who: w,
        setWho: (e) => {
          if (e.target.value !== w) swp(e.target.value);
        },
        isA: w === "A-Okafor",
        noA: s.noA,
        setNoA: () => set({ noA: !s.noA, mg: {}, err: {} }),
        rlC: lgY,
        rldGo: () => {
          const q = Object.assign({}, s.dr),
            lost = dirty ? R.changes(oT, mine).map((x) => x.label) : [];
          delete q[w];
          const il = w === "A-Okafor" && (im.pv || im.d || Object.values(ip).some(Boolean)) && !sv;
          note_(
            "reloaded the page (simulated).",
            Object.assign(F0(), {
              dr: q,
              edO: false,
              im: w === "A-Okafor" ? { d: "", p: P0(), pv: null, sv } : im,
              mg: {
                at: "dm",
                t:
                  "Reloaded, simulated. " +
                  s.saved.length +
                  " saved revisions came back with the same check codes. " +
                  (lost.length
                    ? "Your unsaved text was lost: " + and_(lost) + ". The browser warns before this happens."
                    : "No unsaved terms were lost.") +
                  (w === "A-Okafor" && !sv
                    ? " LOCAL-DRAFT-1 lived only in the tab, so a real reload would lose it. It stays here for the demo."
                    : "") +
                  (il ? " Your import choices were cleared." : "") +
                  (sv ? " BNT-011 came back with its terms." : ""),
              },
            }),
            true,
          );
          foc("mdm1570");
        },
        mDm: mg.at === "dm" ? mg.t : "",
        lgY,
        lgN: !lgY,
        ...((l) => ({ log: l, logNone: !l.length }))((s.log || []).filter((x) => !x.p || x.p === w)),
        // the second click of a double click never presses the button that takes the place of the first
        rootRef:
          this.rr ||
          (this.rr = (el) => {
            this.rootRef(el);
            const m = el && el.closest("[data-screen-frame]");
            if (m && !m.dbl1570) {
              m.dbl1570 = true;
              let onB = false;
              m.addEventListener(
                "mousedown",
                (e) => {
                  if (e.detail < 2) onB = !!e.target.closest("button");
                  else if (onB) e.preventDefault();
                },
                true,
              );
              m.addEventListener(
                "click",
                (e) => {
                  if (e.detail > 1 && onB) {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                },
                true,
              );
            }
          }),
        ...((f) => ({ rsN: f, reset: f }))(() => {
          set(Object.assign({ wf: false }, START()));
          foc("hd1570");
        }),
        back: {
          next: this.back(
            (() => {
              const t = R.merge(R.SAVED[2].terms, R.SAVED[3].terms, R.DRAFT, { "deliverables.2": { text: R.BOTH } }).terms;
              return { saved: [...R.SAVED, { terms: t, by: "A-Okafor", at: R.NOW }], dr: {}, who: w };
            })(),
            "hd1570",
          ),
          emp: this.back({ emp: true, im: { d: "a", p: P0(), pv: null, sv: null } }, "em1570"),
          den: this.back({ who: "J-Park" }, "no1570"),
          stale: this.back({}, "mg1570"),
          rec: this.back({ im: { d: "a", p: PD(), pv: null, sv: null }, err: { pr: PE.Project[1] } }, "pr1570"),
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
