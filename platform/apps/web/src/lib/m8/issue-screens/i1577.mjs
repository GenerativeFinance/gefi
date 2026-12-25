// #1577 Hosted result vs imported receipt comparison: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const at = (s) => Date.parse(s),
    DAY = 864e5,
    NOW = "2026-12-15T11:00:00Z";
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
      b = 0x9e3779b9;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = Math.imul(b ^ c, 2246822519);
      b ^= b >>> 13;
    }
    return ((a ^ (a >>> 15)) >>> 0).toString(16).padStart(8, "0") + ((b ^ (b >>> 16)) >>> 0).toString(16).padStart(8, "0");
  };
  const sign = (payload, by) => "demo-" + fp(["signed by", by, payload]);
  const ASM = [
    ["A-01", "Opening cash, 31 Dec 2026", 5400000, "Bank statement, Nov 2026"],
    ["A-02", "Revenue, first month", 180000, "Billing export, Nov 2026"],
    ["A-03", "Revenue growth a month", 0.06, "Board plan, Nov 2026"],
    ["A-04", "Gross margin", 0.72, "Management accounts, 2026"],
    ["A-05", "Operating expenses, first month", 400000, "Budget v3"],
    ["A-06", "Operating expense growth a month", 0.01, "Hiring plan"],
  ];
  const cents = (x) => {
    const n = Math.round(Math.abs(x) * 100);
    return (x < 0 && n ? "-" : "") + n;
  };
  function calculate() {
    const v = Object.fromEntries(ASM.map((a) => [a[0], a[2]]));
    let c = v["A-01"],
      net = 0;
    for (let m = 0; m < 24; m++) {
      const n = v["A-02"] * (1 + v["A-03"]) ** m * v["A-04"] - v["A-05"] * (1 + v["A-06"]) ** m;
      c += n;
      net += n;
    }
    return {
      money: { openingCash: cents(v["A-01"]), netCashFlow: cents(net), closingCash: cents(c) },
      numbers: { revenueGrowthFactor: (1 + v["A-03"]) ** 23 },
    };
  }
  const RESULT = calculate();
  const usd = (minor, digits = 2) => {
    const neg = minor[0] === "-",
      d = neg ? minor.slice(1) : minor,
      n = d.padStart(3, "0");
    let whole = n.slice(0, -2),
      frac = n.slice(-2);
    if (!digits) {
      whole = String(+whole + (+frac >= 50 ? 1 : 0));
    }
    const t = whole.replace(/\B(?=(\d{3})+$)/g, ",");
    return "USD " + (neg && /[1-9]/.test(digits ? whole + frac : whole) ? "\u2212" : "") + t + (digits ? "." + frac : "");
  };
  const INPUT = fp({ assumptions: "ASM-0007 v4", values: ASM.map((a) => [a[0], a[2]]) }),
    OUTPUT = fp({ months: 24, currency: "USD", money: RESULT.money, numbers: RESULT.numbers });
  const IMAGE = fp("MDL-0007 v1.3 build b13, image (demo)"),
    REV = fp("source of build b13 (demo)");
  const HOSTED = { run: "RUN-2291", inputSha256: INPUT, outputSha256: OUTPUT },
    SCOPE = { organization: "Northwind Analytics (demo)", project: "PRJ-014", purpose: "Compare with RUN-2291" },
    OPERATOR = "Northwind Analytics, own systems (demo)";
  const KEYS = [
    {
      keyId: "KH-1",
      operator: OPERATOR,
      validFrom: "2026-09-01T00:00:00Z",
      validTo: "2026-10-31T23:59:59Z",
      revokedAt: null,
      approvedBy: "GeFi security owner",
    },
    {
      keyId: "KH-2",
      operator: OPERATOR,
      validFrom: "2026-11-01T00:00:00Z",
      validTo: "2027-01-31T23:59:59Z",
      revokedAt: "2026-12-09T16:00:00Z",
      approvedBy: "GeFi security owner",
    },
    {
      keyId: "KH-3",
      operator: OPERATOR,
      validFrom: "2026-12-05T00:00:00Z",
      validTo: "2027-01-31T23:59:59Z",
      revokedAt: null,
      approvedBy: "GeFi security owner",
    },
    {
      keyId: "KH-4",
      operator: OPERATOR,
      validFrom: "2026-12-14T00:00:00Z",
      validTo: "2027-06-30T23:59:59Z",
      revokedAt: null,
      approvedBy: "",
    },
  ];
  const POLICY = { keys: KEYS, maxAgeSeconds: 14 * 86400, scope: SCOPE, images: [IMAGE] };
  const keyState = (k, now) =>
    !k.approvedBy.trim()
      ? "waiting for approval"
      : k.revokedAt !== null && at(k.revokedAt) <= at(now)
        ? "revoked"
        : at(now) > at(k.validTo)
          ? "ended"
          : at(now) < at(k.validFrom)
            ? "not started"
            : "current";
  const PAYLOAD = {
    schema: "gefi.computation-receipt.v1",
    receiptId: "RCI-0012",
    keyId: "KH-3",
    scope: SCOPE,
    software: { name: "MDL-0007", version: "v1.3, build b13", sourceRevision: REV, imageSha256: IMAGE },
    inputSha256: INPUT,
    outputSha256: OUTPUT,
    origin: { operator: OPERATOR, architecture: "x86_64" },
    issuedAt: "2026-12-09T10:00:00Z",
    expiresAt: "2027-01-08T10:00:00Z",
    gaps: ["No activity log was kept for the calculation"],
  };
  const STANDING = "A digest shows which bytes were used. It does not show that the input was complete before it was hashed.";
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const signed = (change, by) => {
    const p = clone(PAYLOAD);
    if (change) change(p);
    return { payload: p, signature: sign(p, by || p.keyId) };
  };
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v),
    only = (o, ks) => isObj(o) && Object.keys(o).every((k) => ks.includes(k)) && ks.every((k) => k in o);
  const text = (v) => typeof v === "string" && v.trim().length >= 1 && v.trim().length <= 200,
    mark = (v) => typeof v === "string" && /^[a-f0-9]{16}$/.test(v),
    time = (v) =>
      typeof v === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(v) &&
      !isNaN(at(v)) &&
      new Date(at(v)).toISOString().slice(0, 10) === v.slice(0, 10);
  const FIELDS = [
    "schema",
    "receiptId",
    "keyId",
    "scope",
    "software",
    "inputSha256",
    "outputSha256",
    "origin",
    "issuedAt",
    "expiresAt",
    "gaps",
  ];
  const wellFormed = (p) =>
    only(p, FIELDS) &&
    p.schema === "gefi.computation-receipt.v1" &&
    text(p.receiptId) &&
    text(p.keyId) &&
    only(p.scope, ["organization", "project", "purpose"]) &&
    Object.values(p.scope).every(text) &&
    only(p.software, ["name", "version", "sourceRevision", "imageSha256"]) &&
    text(p.software.name) &&
    text(p.software.version) &&
    mark(p.software.sourceRevision) &&
    mark(p.software.imageSha256) &&
    mark(p.inputSha256) &&
    mark(p.outputSha256) &&
    only(p.origin, ["operator", "architecture"]) &&
    text(p.origin.operator) &&
    ["x86_64", "aarch64"].includes(p.origin.architecture) &&
    time(p.issuedAt) &&
    time(p.expiresAt) &&
    Array.isArray(p.gaps) &&
    p.gaps.length <= 20 &&
    p.gaps.every(text);
  const ORDER = [
    "receipt_unsigned",
    "receipt_malformed",
    "receipt_key_unknown",
    "receipt_key_not_approved",
    "receipt_signature_invalid",
    "receipt_operator_mismatch",
    "receipt_key_revoked",
    "receipt_key_expired",
    "receipt_not_yet_valid",
    "receipt_expired",
    "receipt_stale",
    "receipt_scope_mismatch",
    "receipt_image_not_approved",
    "receipt_input_changed",
    "receipt_output_changed",
    "receipt_reused_with_other_content",
  ];
  function check(value, policy, expected, now, seen) {
    const no = (code) => ({ accepted: false, code }),
      t = at(now);
    if (!only(value, ["payload", "signature"]) || typeof value.signature !== "string")
      return no(isObj(value) && "payload" in value && !("signature" in value) ? "receipt_unsigned" : "receipt_malformed");
    const p = value.payload;
    if (!wellFormed(p)) return no("receipt_malformed");
    const issued = at(p.issuedAt),
      key = policy.keys.find((k) => k.keyId === p.keyId.trim());
    if (!key) return no("receipt_key_unknown");
    if (!key.approvedBy.trim()) return no("receipt_key_not_approved");
    if (value.signature !== sign(p, key.keyId)) return no("receipt_signature_invalid");
    if (key.operator !== p.origin.operator.trim()) return no("receipt_operator_mismatch");
    if (key.revokedAt !== null) return no("receipt_key_revoked");
    if (!(issued >= at(key.validFrom) && issued <= at(key.validTo))) return no("receipt_key_expired");
    if (issued > t) return no("receipt_not_yet_valid");
    if (!(t <= at(p.expiresAt))) return no("receipt_expired");
    if (!(t - issued <= policy.maxAgeSeconds * 1000)) return no("receipt_stale");
    if (["organization", "project", "purpose"].some((k) => p.scope[k].trim() !== policy.scope[k])) return no("receipt_scope_mismatch");
    if (!policy.images.includes(p.software.imageSha256)) return no("receipt_image_not_approved");
    if (p.inputSha256 !== expected.inputSha256) return no("receipt_input_changed");
    if (p.outputSha256 !== expected.outputSha256) return no("receipt_output_changed");
    const id = p.receiptId.trim(),
      content = fp(p),
      first = seen[id];
    if (first !== undefined && first !== content) return no("receipt_reused_with_other_content");
    return {
      accepted: true,
      assurance: "imported_evidence",
      receiptId: id,
      content,
      repeated: first !== undefined,
      gaps: [...p.gaps.map((g) => g.trim()), STANDING],
    };
  }
  const lastFresh = (p, policy) => new Date(Math.min(at(p.issuedAt) + policy.maxAgeSeconds * 1000, at(p.expiresAt))).toISOString();
  const FIRST = { at: "2026-12-10T09:00:00Z", by: "T. Weber", content: fp(PAYLOAD) },
    SEEN = { "RCI-0012": FIRST.content },
    OTHER = fp("something else");
  const CASES = {
    same: ["Same receipt sent again", () => signed()],
    edited: [
      "Output fingerprint edited after signing",
      () => {
        const r = signed();
        r.payload.outputSha256 = OTHER;
        return r;
      },
    ],
    output: [
      "Signed with another output",
      () =>
        signed((p) => {
          p.outputSha256 = OTHER;
        }),
    ],
    input: [
      "Signed with another input",
      () =>
        signed((p) => {
          p.inputSha256 = OTHER;
        }),
    ],
    reused: [
      "Same number, changed content, signed again",
      () =>
        signed((p) => {
          p.gaps = [];
        }),
    ],
    ended: [
      "Signed with a key that had ended",
      () =>
        signed((p) => {
          p.keyId = "KH-1";
        }),
    ],
    revoked: [
      "Signed with a revoked key",
      () =>
        signed((p) => {
          p.keyId = "KH-2";
        }),
    ],
    waiting: [
      "Signed with a key not yet approved",
      () =>
        signed((p) => {
          p.keyId = "KH-4";
          p.issuedAt = "2026-12-14T10:00:00Z";
        }),
    ],
    unknown: [
      "Signed with an unknown key",
      () =>
        signed((p) => {
          p.keyId = "KH-9";
        }),
    ],
    origin: [
      "Origin missing",
      () =>
        signed((p) => {
          delete p.origin;
        }),
    ],
    unsigned: ["No signature", () => ({ payload: clone(PAYLOAD) })],
    ledger: [
      "A ledger row was added",
      () =>
        signed((p) => {
          p.ledger = ["Payroll 184,250.00"];
        }),
    ],
    image: [
      "Another software image",
      () =>
        signed((p) => {
          p.software.imageSha256 = OTHER;
        }),
    ],
    scope: [
      "Made for another project",
      () =>
        signed((p) => {
          p.scope.project = "PRJ-023";
        }),
    ],
    operator: [
      "Another operator named",
      () =>
        signed((p) => {
          p.origin.operator = "Another operator (demo)";
        }),
    ],
    typed: [
      "A ledger line typed into the list of gaps",
      () =>
        signed((p) => {
          p.receiptId = "RCI-0013";
          p.gaps = ["Payroll 184,250.00 left out"];
        }),
    ],
  };
  const TIMES = {
    clock: NOW,
    lastFresh: "2026-12-23T10:00:00Z",
    stale: "2026-12-23T10:00:01Z",
    expired: "2027-01-08T10:00:01Z",
    early: "2026-12-09T09:59:59Z",
  };
  const PROPS = [
    ["format", "All required fields, and nothing else", ["receipt_unsigned", "receipt_malformed"]],
    [
      "signature",
      "Signature and signer",
      ["receipt_key_unknown", "receipt_key_not_approved", "receipt_signature_invalid", "receipt_operator_mismatch"],
    ],
    [
      "dates",
      "Key history and freshness",
      ["receipt_key_revoked", "receipt_key_expired", "receipt_not_yet_valid", "receipt_expired", "receipt_stale"],
    ],
    ["scope", "Organisation, project and purpose", ["receipt_scope_mismatch"]],
    ["image", "Software image", ["receipt_image_not_approved"]],
    ["input", "Input fingerprint", ["receipt_input_changed"]],
    ["output", "Output fingerprint", ["receipt_output_changed"]],
    ["repeat", "Receipt number used once", ["receipt_reused_with_other_content"]],
    ["version", "Software name, version and source", null, "stated"],
    ["computer", "Type of computer", null, "stated"],
    ["complete", "Was the input complete before it was fingerprinted?", null, "open"],
    ["ran", "That the calculation really ran as stated", null, "unavailable"],
    ["hardware", "Hardware attestation", null, "unavailable"],
  ];
  function properties(result) {
    const stop = result.accepted ? Infinity : PROPS.findIndex((p) => p[2] && p[2].includes(result.code));
    return PROPS.map(([id, name, codes, fixed], i) => ({
      id,
      name,
      state: codes
        ? i < stop
          ? "checked"
          : i === stop
            ? "failed"
            : "not_reached"
        : !result.accepted && fixed === "stated"
          ? "not_reached"
          : fixed,
    }));
  }
  const tally = (rows) =>
    rows.reduce(
      (o, r) => {
        o[r.state]++;
        return o;
      },
      { checked: 0, failed: 0, not_reached: 0, stated: 0, open: 0, unavailable: 0 },
    );
  const PLAN = {
    id: "WLD-0001",
    registeredAt: "2026-12-10T09:00:00Z",
    workload: "MDL-0007",
    version: "v1.3, build b13",
    inputSha256: INPUT,
    money: ["openingCash", "netCashFlow", "closingCash"],
    tolerances: { revenueGrowthFactor: 1e-9 },
  };
  const run = (architecture, change) => {
    const r = {
      architecture,
      startedAt: architecture === "x86_64" ? "2026-12-16T10:00:00Z" : "2026-12-16T10:20:00Z",
      workload: PLAN.workload,
      version: PLAN.version,
      inputSha256: INPUT,
      money: clone(RESULT.money),
      numbers: clone(RESULT.numbers),
    };
    if (change) change(r);
    return r;
  };
  const plus = (minor, n) => String(BigInt(minor) + BigInt(n)),
    X = "x86_64",
    ARM = "aarch64";
  const PAIRS = {
    none: ["No runs, the state today", () => []],
    one: ["Only one type of computer", () => [run(X)]],
    within: [
      "Both agree",
      () => [
        run(X),
        run(ARM, (r) => {
          r.numbers.revenueGrowthFactor += 4e-13;
        }),
      ],
    ],
    cent: [
      "Closing cash differs by one cent",
      () => [
        run(X),
        run(ARM, (r) => {
          r.money.closingCash = plus(r.money.closingCash, 1);
          r.money.netCashFlow = plus(r.money.netCashFlow, 1);
        }),
      ],
    ],
    number: [
      "Growth factor outside the limit",
      () => [
        run(X),
        run(ARM, (r) => {
          r.numbers.revenueGrowthFactor += 3e-9;
        }),
      ],
    ],
    identity: [
      "Both agree, but the cash does not add up",
      () => [
        run(X, (r) => {
          r.money.netCashFlow = plus(r.money.netCashFlow, 100);
        }),
        run(ARM, (r) => {
          r.money.netCashFlow = plus(r.money.netCashFlow, 100);
        }),
      ],
    ],
    early: [
      "One run started before the plan was registered",
      () => [
        run(X),
        run(ARM, (r) => {
          r.startedAt = "2026-12-10T08:30:00Z";
        }),
      ],
    ],
    input: [
      "One run used another input",
      () => [
        run(X),
        run(ARM, (r) => {
          r.inputSha256 = OTHER;
        }),
      ],
    ],
  };
  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  function compare(plan, runs) {
    const none = (reason) => ({ outcome: "no_evidence", reason, differences: [], identity: [] }),
      x = runs.find((r) => r.architecture === X),
      a = runs.find((r) => r.architecture === ARM);
    if (runs.length !== 2 || !x || !a) return none("needs one run on each architecture");
    if (!plan.money.length) return none("no money field was registered");
    if (Object.values(plan.tolerances).some((t) => !(Number.isFinite(t) && t >= 0)))
      return none("a registered tolerance is not a number of 0 or more");
    for (const r of [x, a]) {
      if (!(at(r.startedAt) > at(plan.registeredAt))) return none("a run started before the plan was registered");
      if (r.workload !== plan.workload || r.version !== plan.version || r.inputSha256 !== plan.inputSha256)
        return none("a run used another workload, version or input");
      if (!sameSet(Object.keys(r.money), plan.money) || !sameSet(Object.keys(r.numbers), Object.keys(plan.tolerances)))
        return none("a run does not have exactly the registered fields");
      if (Object.values(r.money).some((m) => !/^(0|-?[1-9]\d*)$/.test(m)) || Object.values(r.numbers).some((n) => !Number.isFinite(n)))
        return none("a run has an unreadable value");
    }
    const differences = [
      ...plan.money
        .filter((f) => x.money[f] !== a.money[f])
        .map((f) => ({ field: f, x86_64: x.money[f], aarch64: a.money[f], allowed: "0" })),
      ...Object.entries(plan.tolerances)
        .filter(([f, t]) => !(Math.abs(x.numbers[f] - a.numbers[f]) <= t))
        .map(([f, t]) => ({ field: f, x86_64: String(x.numbers[f]), aarch64: String(a.numbers[f]), allowed: String(t) })),
    ];
    const identity =
      plan.money.includes("openingCash") && plan.money.includes("netCashFlow") && plan.money.includes("closingCash")
        ? [x, a].map((r) => ({
            architecture: r.architecture,
            gap: String(BigInt(r.money.openingCash) + BigInt(r.money.netCashFlow) - BigInt(r.money.closingCash)),
          }))
        : [];
    return {
      outcome: differences.length ? "outside_tolerance" : identity.some((i) => i.gap !== "0") ? "identity_failed" : "within_tolerance",
      differences,
      identity,
    };
  }
  const leaves = (o, pre = "") => Object.entries(o).flatMap(([k, v]) => (isObj(v) ? leaves(v, pre + k + ".") : [[pre + k, v]]));
  const FREE = [
    "receiptId",
    "keyId",
    "scope.organization",
    "scope.project",
    "scope.purpose",
    "software.name",
    "software.version",
    "origin.operator",
    "gaps",
  ];
  const looksLikeMoney = (t) => /\d{1,3}(,\d{3})+(\.\d+)?|\d+\.\d{2}(?!\d)/.test(t);
  const outbound = (p) =>
    leaves(p).map(([field, v]) => ({
      field,
      free: FREE.includes(field),
      flagged: FREE.includes(field) && [].concat(v).some((t) => looksLikeMoney(String(t))),
    }));
  const LOGS = [
    { at: "2026-12-15T10:02:11Z", code: "receipt_malformed" },
    { at: "2026-12-15T10:03:40Z", code: "receipt_signature_invalid" },
    { at: "2026-12-15T10:05:02Z", code: "receipt_key_expired" },
  ];
  const BADLOG = { at: "2026-12-15T10:06:30Z", code: "receipt_malformed", detail: "Payroll 184,250.00" };
  const logLine = (l) => only(l, ["at", "code"]) && time(l.at) && ORDER.includes(l.code);
  const PEOPLE = {
    weber: ["T. Weber, independent validator", ["see", "check", "request"]],
    okafor: ["A. Okafor, treasurer and owner", ["see", "buyer"]],
    security: ["Security owner (role, demo)", ["see", "security"]],
    lindqvist: ["R. Lindqvist, analyst", ["see"]],
    haddad: ["M. Haddad, reviewer", ["see"]],
    park: ["J. Park, read-only", []],
  };
  const can = (who, what) => !!PEOPLE[who] && PEOPLE[who][1].includes(what);
  const QUESTIONS = [
    ["A-01", "Does the November 2026 bank statement behind opening cash cover every account?"],
    ["A-02", "Were cancelled invoices left out of the November 2026 billing export behind first-month revenue?"],
  ];
  function request(picked, due) {
    const err = {};
    if (!QUESTIONS.some((q) => picked.includes(q[0]))) err.questions = "Choose at least one question.";
    const ok =
      /^\d{4}-\d\d-\d\d$/.test(due) &&
      !isNaN(at(due + "T00:00:00Z")) &&
      new Date(at(due + "T00:00:00Z")).toISOString().slice(0, 10) === due;
    if (!ok || due < "2026-12-16" || due > "2027-01-31") err.due = "Choose a date from 16 Dec 2026 to 31 Jan 2027.";
    return Object.keys(err).length
      ? { err }
      : { id: "ER-0045", questions: QUESTIONS.filter((q) => picked.includes(q[0])), due, sent: false };
  }
  const answerState = (a) =>
    a === undefined
      ? "not answered"
      : a === "unknown"
        ? "still open"
        : a === "no"
          ? "the institution states a gap"
          : "stated by the institution, not checked";
  const START_CONDITION = [
    ["A buyer who needs the calculation to run on its own systems", false],
    ["Hosted execution has qualified", false],
  ];
  const CHOICES = ["continue", "narrow", "stop"];
  function decide(decisions, who, choice, reason, evidence) {
    const part = ["buyer", "security"].find((p) => can(who, p));
    if (!part) return { refused: "not_allowed" };
    const err = {},
      r = String(reason || "").trim();
    if (!CHOICES.includes(choice)) err.choice = "Choose continue, narrow or stop.";
    if (r.length < 10) err.reason = "Give a reason of at least 10 characters.";
    if (Object.keys(err).length) return { err };
    const old = decisions[part];
    if (old && old.choice === choice && old.reason === r && old.evidence === evidence) return { repeat: true, decisions };
    return { decisions: { ...decisions, [part]: { who, choice, reason: r, evidence } } };
  }
  function outcome(decisions, evidence) {
    const parts = ["buyer", "security"],
      live = parts.filter((p) => decisions[p] && decisions[p].evidence === evidence);
    if (live.length < 2)
      return {
        result: null,
        waiting: parts.filter((p) => !live.includes(p)),
        ended: parts.filter((p) => decisions[p] && !live.includes(p)),
      };
    return { result: CHOICES[Math.max(...live.map((p) => CHOICES.indexOf(decisions[p].choice)))], waiting: [], ended: [] };
  }
  const evidenceMark = (o) => fp(o);
  const route = (cmp, invented, out) => ({
    on: false,
    reasons: [
      ...START_CONDITION.filter((s) => !s[1]).map((s) => "Not recorded: " + s[0]),
      cmp.outcome === "no_evidence"
        ? "No qualifying pair of runs: " + cmp.reason
        : cmp.outcome !== "within_tolerance"
          ? "The two runs do not pass"
          : invented
            ? "The passing pair is an invented example"
            : null,
      !out.result
        ? "No current decision by both the buyer and the security owner"
        : out.result === "stop"
          ? "The decision is to stop"
          : null,
      "No route has been built",
    ].filter(Boolean),
  });
  const API = {
    NOW,
    DAY,
    at,
    canon,
    fp,
    sign,
    clone,
    signed,
    ASM,
    RESULT,
    usd,
    cents,
    INPUT,
    OUTPUT,
    IMAGE,
    REV,
    HOSTED,
    SCOPE,
    OPERATOR,
    KEYS,
    POLICY,
    keyState,
    PAYLOAD,
    STANDING,
    ORDER,
    check,
    lastFresh,
    FIRST,
    SEEN,
    OTHER,
    CASES,
    TIMES,
    PROPS,
    properties,
    tally,
    PLAN,
    PAIRS,
    run,
    compare,
    leaves,
    outbound,
    looksLikeMoney,
    LOGS,
    BADLOG,
    logLine,
    PEOPLE,
    can,
    QUESTIONS,
    request,
    answerState,
    START_CONDITION,
    CHOICES,
    decide,
    outcome,
    evidenceMark,
    route,
  };
  return API;
})();
const PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s");
const REDC = "var(--bad)",
  AMB = "var(--wa)",
  BLU = "var(--prit)",
  GRY = "var(--mu)";
const p2 = (n) => String(n).padStart(2, "0");
const dt = (i, sec) => {
  const d = new Date(typeof i === "number" ? i : R.at(i));
  return (
    d.getUTCDate() +
    " " +
    MO[d.getUTCMonth()] +
    " " +
    d.getUTCFullYear() +
    (sec === 0 ? "" : ", " + p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()) + (sec ? ":" + p2(d.getUTCSeconds()) : ""))
  );
};
const dayW = (t) =>
  /^\d{4}-\d\d-\d\d$/.test(t) &&
  t >= "1900" &&
  !isNaN(R.at(t + "T00:00:00Z")) &&
  new Date(R.at(t + "T00:00:00Z")).toISOString().slice(0, 10) === t
    ? dt(t + "T00:00:00Z", 0)
    : "no valid date";
const PP = Object.fromEntries(Object.keys(R.PEOPLE).map((q) => [q, R.PEOPLE[q][0]]));
const dot = (t) => (/[.!?]$/.test(t) ? t : t + "."),
  cut = (t) => (t.length > 300 ? t.slice(0, 300) + "\u2026" : t);
const RF = {
  receipt_unsigned: [
    "There is no signature, so this is only Northwind\u2019s own statement. It can be read, but it supports nothing here.",
    "no signature",
  ],
  receipt_malformed: [
    "A required field is missing or an extra one was added. Nothing from the receipt is repeated here.",
    "incomplete or extra field",
  ],
  receipt_key_unknown: ["This key is not in the key history.", "key unknown"],
  receipt_key_not_approved: ["The security owner has not approved this key.", "key not approved"],
  receipt_signature_invalid: [
    "The signature does not fit the content. It was changed after signing or signed with another key.",
    "signature does not fit",
  ],
  receipt_operator_mismatch: ["The key belongs to another operator.", "other operator"],
  receipt_key_revoked: [
    "This key was withdrawn. Nothing it signed is accepted, also from before, because the signing time can no longer be trusted.",
    "key withdrawn",
  ],
  receipt_key_expired: ["The key was not valid when the receipt was signed.", "key not valid at signing"],
  receipt_not_yet_valid: ["The receipt is dated in the future.", "dated in the future"],
  receipt_expired: ["The receipt has passed its own end date.", "past its end date"],
  receipt_stale: ["Signed more than 14 days ago.", "signed too long ago"],
  receipt_scope_mismatch: ["The receipt was made for another project or purpose.", "other project or purpose"],
  receipt_image_not_approved: ["This software image is not on the approved list.", "software image not approved"],
  receipt_input_changed: ["The input is not the one used for RUN-2291.", "other input"],
  receipt_output_changed: ["The output is not that of RUN-2291. This does not say which side is wrong.", "other output"],
  receipt_reused_with_other_content: ["This receipt number was already used with other content.", "number used again"],
};
const NXT = (c) =>
  ["receipt_key_unknown", "receipt_key_not_approved", "receipt_operator_mismatch", "receipt_key_revoked", "receipt_key_expired"].includes(c)
    ? "Ask the security owner which key counts. Then ask Northwind for a new receipt signed with it."
    : c === "receipt_reused_with_other_content"
      ? "Ask Northwind for a new receipt with a new number."
      : c === "receipt_not_yet_valid"
        ? "Ask Northwind to correct the signing time in a new receipt."
        : c === "receipt_image_not_approved"
          ? "Ask Northwind for a new receipt from an approved image. Only the security owner can add an image to the list."
          : "Ask Northwind for a new receipt.";
const WDP = Object.assign({}, R.POLICY, {
  keys: R.KEYS.map((q) => (q.keyId === "KH-3" ? Object.assign({}, q, { revokedAt: "2026-12-15T10:45:00Z" }) : q)),
});
const VR = () =>
    R.signed((p) => {
      p.software.version = "v9.9";
    }),
  C = (q) => () => ({ r: R.CASES[q][1]() }),
  T = (q) => () => ({ r: R.signed(), now: R.TIMES[q] }),
  K_ = (id) => R.KEYS.find((q) => q.keyId === id);
const ks = (q) => ({ revoked: "withdrawn" })[R.keyState(q, R.NOW)] || R.keyState(q, R.NOW);
const EXL = {
  same: ["Sent again, unchanged", "Northwind sends RCI-0012 a second time.", C("same")],
  stale: [
    "Checked after 14 days",
    "The same receipt, checked on " + dt(R.TIMES.stale, 1) + " UTC. That is one second too late.",
    T("stale"),
  ],
  expired: [
    "Checked after its end date",
    "The same receipt, checked on " + dt(R.TIMES.expired, 1) + " UTC. It ended one second earlier.",
    T("expired"),
  ],
  wd: [
    "Key withdrawn later",
    "The same receipt, but suppose the security owner had withdrawn key KH-3 on 15 Dec 2026, 10:45 UTC. That has not happened.",
    () => ({ r: R.signed(), policy: WDP }),
  ],
  edited: ["Changed after signing", "The output fingerprint was edited. The old signature was kept.", C("edited")],
  version: [
    "Another version stated",
    "The receipt says version v9.9 instead of v1.3 and is signed again under the same number.",
    () => ({ r: VR() }),
  ],
  reused: ["Same number, other content", "RCI-0012 is signed again without its declared gap.", C("reused")],
  unsigned: ["No signature", "The content of RCI-0012 arrives without a signature.", C("unsigned")],
  lastFresh: [
    "Checked at the last usable moment",
    "The same receipt, checked on " + dt(R.TIMES.lastFresh, 1) + " UTC, exactly 14 days after signing.",
    T("lastFresh"),
  ],
  early: [
    "Checked before the signing time",
    "The same receipt, checked on " + dt(R.TIMES.early, 1) + " UTC, one second before the time it states.",
    T("early"),
  ],
  output: ["Signed with another output", "A new signature on another output fingerprint.", C("output")],
  input: ["Signed with another input", "A new signature on another input fingerprint.", C("input")],
  image: ["Another software image", "Northwind names a software image that nobody approved.", C("image")],
  ended: [
    "Signed with a key that had ended",
    "KH-1 ended on " + dt(K_("KH-1").validTo, 0) + ". The receipt is dated " + dt(R.PAYLOAD.issuedAt, 0) + ".",
    C("ended"),
  ],
  revoked: [
    "Signed with a withdrawn key",
    "KH-2 signed on " + dt(R.PAYLOAD.issuedAt) + " UTC and was withdrawn the same day at 16:00.",
    C("revoked"),
  ],
  waiting: ["Signed with a key not yet approved", "KH-4 signed on 14 Dec 2026, but it still waits for approval.", C("waiting")],
  unknown: ["Signed with an unknown key", "KH-9 is not a key GeFi knows.", C("unknown")],
  operator: ["Another operator named", "The receipt is signed with KH-3 but names another operator.", C("operator")],
  scope: ["Made for another project", "The receipt names PRJ-023 instead of PRJ-014.", C("scope")],
  origin: ["Origin missing", "The receipt does not say who ran the calculation, or on what type of computer.", C("origin")],
  ledger: ["A ledger row was added", "An extra field holds a ledger row. Its text is not shown.", C("ledger")],
  typed: [
    "A ledger line among the declared gaps",
    "RCI-0013, an example only, carries a ledger line in its list of gaps. Its text is not shown.",
    C("typed"),
  ],
};
const STW = {
  checked: ["Checked", BLU],
  stated: ["Only stated", AMB],
  open: ["Still open", AMB],
  unavailable: ["Cannot be shown", REDC],
  failed: ["Refused here", REDC],
  not_reached: ["Not checked", GRY],
};
const NM = Object.assign(Object.fromEntries(R.PROPS.map((q) => [q[0], q[1]])), {
  complete: "Was the input complete?",
  ran: "That the calculation really ran",
});
const RUN = (q) => {
  const o = EXL[q][2](),
    res = R.check(o.r, o.policy || R.POLICY, R.HOSTED, o.now || R.NOW, R.SEEN),
    rows = R.properties(res).map((r) => Object.assign(r, { name: NM[r.id] })),
    ta = R.tally(rows),
    st = rows.findIndex((r) => r.state === "failed"),
    flag = res.accepted ? R.outbound(o.r.payload).filter((x) => x.flagged).length : 0;
  const h = !res.accepted
    ? "Refused. " + RF[res.code][0]
    : flag
      ? "Accepted by the check, but not ready to use."
      : "Accepted as signed evidence." + (res.repeated ? " It still counts only once." : "");
  const n = !res.accepted
    ? NXT(res.code)
    : flag
      ? "A free text field seems to hold an amount. The check does not refuse that. Do not pass it on. Ask Northwind for a new receipt without it."
      : q === "same"
        ? "Nothing to do."
        : "It would be too old one second later.";
  let x = "";
  if (q === "version") {
    const alone = R.check(o.r, R.POLICY, R.HOSTED, R.NOW, {});
    x = alone.accepted
      ? "Under a new number this receipt would be accepted. The version is only what Northwind says, and nothing here compares it."
      : "";
  }
  return {
    res,
    rows,
    ta,
    h,
    n,
    x,
    how: res.accepted
      ? PL(ta.checked, "property", "properties") + " checked. None failed."
      : "The check stopped at “" +
        rows[st].name +
        "”, step " +
        (st + 1) +
        " of 8. " +
        (ta.checked ? PL(ta.checked, "step") + " passed before it." : "Nothing passed before it."),
    log: res.accepted ? "no line. Only refusals are written down." : dt(o.now || R.NOW, 1) + " UTC, " + RF[res.code][1] + ". Nothing else.",
  };
};
const REC_ = RUN("same"),
  PAY = R.PAYLOAD,
  AGE = Math.floor((R.at(R.NOW) - R.at(PAY.issuedAt)) / R.DAY),
  FRESH = R.lastFresh(PAY, R.POLICY),
  LEFT = Math.floor((R.at(FRESH) - R.at(R.NOW)) / R.DAY);
const DUE0 = new Date(R.at(FRESH.slice(0, 10) + "T00:00:00Z") - R.DAY).toISOString().slice(0, 10),
  LATE = (d) =>
    dayW(d) !== "no valid date" && d >= FRESH.slice(0, 10)
      ? PAY.receiptId + " is usable only until " + dt(FRESH) + " UTC. An answer after that also needs a new receipt."
      : "";
const ARC = { x86_64: "x86-64", aarch64: "ARM" };
const FIRST_ = R.check(R.signed(), R.POLICY, R.HOSTED, R.FIRST.at, {});
const HS = {
  format: ["Not needed, own record", R.outbound(PAY).length + " fields and a signature, nothing extra"],
  signature: ["Not needed, own record", "Northwind\u2019s key " + PAY.keyId + ". Operator: " + PAY.origin.operator],
  dates: [
    "Not needed, own record",
    "KH-3 was valid. Signed " + dt(PAY.issuedAt) + " UTC. " + AGE + " days old, limit 14. Ends " + dt(PAY.expiresAt) + " UTC",
  ],
  scope: [R.SCOPE.organization + ", " + R.SCOPE.project, PAY.scope.organization + ", " + PAY.scope.project + ". " + PAY.scope.purpose],
  image: ["None recorded", "On the approved list, " + PAY.software.imageSha256],
  input: ["ASM-0007 v4, " + R.INPUT, "The same, " + PAY.inputSha256],
  output: [R.OUTPUT, "The same, " + PAY.outputSha256],
  repeat: ["Not needed, own record", "Same content as on " + dt(R.FIRST.at, 0)],
  version: [
    "MDL-0007 v1.3, build b13",
    PAY.software.name + " " + PAY.software.version + ". Source " + PAY.software.sourceRevision + ". Not compared",
  ],
  computer: ["Not stated for this demo run", ARC[PAY.origin.architecture] + ", not compared"],
  complete: ["Not known", "Not known. Declared gap: " + PAY.gaps.join(". ")],
  ran: ["Browser demo, no hosted run", "Nobody at GeFi saw it run"],
  hardware: ["Not claimed", "Not claimed, and GeFi cannot check it"],
};
const KEYR = R.KEYS.map((q) => ({
  a: q.keyId,
  b: dt(q.validFrom, 0) + " to " + dt(q.validTo, 0),
  c: ks(q) === "withdrawn" ? "Withdrawn " + dt(q.revokedAt) + " UTC" : ks(q)[0].toUpperCase() + ks(q).slice(1),
  d: q.approvedBy ? "Security owner" : "Nobody yet",
  col: ks(q) === "current" ? BLU : ks(q) === "withdrawn" ? REDC : GRY,
}));
const WN = {
  "needs one run on each architecture": "One run on each type of computer is needed.",
  "a run started before the plan was registered": "A run started before the plan was registered.",
  "a run used another workload, version or input": "A run used another version or input.",
};
const PNM = {
  none: "No runs, as today",
  one: "Only one type of computer",
  within: "Both agree",
  cent: "One cent apart",
  number: "Growth factor too far apart",
  identity: "Agree, but cash does not add up",
  early: "One run before the plan",
  input: "Another input",
};
const FN = { openingCash: "Opening cash", netCashFlow: "Net cash flow", closingCash: "Closing cash", revenueGrowthFactor: "Growth factor" };
const CMP = (q) => {
  const runs = R.PAIRS[q][1](),
    c = R.compare(R.PLAN, runs),
    x = runs[0],
    a = runs[1],
    no = c.outcome === "no_evidence",
    bad = ["outside_tolerance", "identity_failed"].includes(c.outcome);
  const w = no ? "No evidence" : bad ? "Blocked" : "Passes, as an invented example";
  const t = no
    ? "No evidence. " + (WN[c.reason] || "The runs cannot be compared.")
    : c.outcome === "outside_tolerance"
      ? "Blocked. " + PL(c.differences.length, "figure differs", "figures differ") + " by more than allowed."
      : c.outcome === "identity_failed"
        ? "Blocked. Both computers agree, but the cash does not add up."
        : "Both computers agree within the limits. This is an invented example, so it switches nothing on.";
  const rows = no
    ? []
    : [
        ...R.PLAN.money.map((f) => {
          const d = String(BigInt(a.money[f]) - BigInt(x.money[f]));
          return {
            a: FN[f],
            b: R.usd(x.money[f]),
            c: R.usd(a.money[f]),
            d: R.usd(d),
            e: "None",
            f: d === "0" ? "Agrees" : "Blocked",
            col: d === "0" ? BLU : REDC,
          };
        }),
        ...Object.keys(R.PLAN.tolerances).map((f) => {
          const d = Math.abs(a.numbers[f] - x.numbers[f]),
            off = c.differences.some((z) => z.field === f);
          return {
            a: FN[f],
            b: String(x.numbers[f]),
            c: String(a.numbers[f]),
            d: d ? d.toFixed(13).replace(/0+$/, "") : "0",
            e: R.PLAN.tolerances[f].toFixed(9),
            f: off ? "Blocked" : "Agrees",
            col: off ? REDC : BLU,
          };
        }),
        {
          a: "Opening + net \u2212 closing",
          b: R.usd(c.identity[0].gap),
          c: R.usd(c.identity[1].gap),
          d: "Not compared",
          e: "Must be USD 0.00",
          f: c.identity.every((i) => i.gap === "0") ? "Adds up" : "Blocked",
          col: c.identity.every((i) => i.gap === "0") ? BLU : REDC,
        },
      ];
  return { q, c, w, t, rows, no, bad, has: runs.length > 0, col: no ? AMB : bad ? REDC : BLU };
};
const FL_ = {
  schema: "Format of the receipt",
  receiptId: "Receipt number",
  keyId: "Key",
  "scope.organization": "Organisation",
  "scope.project": "Project",
  "scope.purpose": "Purpose",
  "software.name": "Software name",
  "software.version": "Software version",
  "software.sourceRevision": "Fingerprint of the source",
  "software.imageSha256": "Fingerprint of the software image",
  inputSha256: "Fingerprint of the input",
  outputSha256: "Fingerprint of the output",
  "origin.operator": "Operator",
  "origin.architecture": "Type of computer",
  issuedAt: "Signed on",
  expiresAt: "Ends on",
  gaps: "Declared gaps",
};
const FV = Object.fromEntries(
  R.leaves(PAY).map(([f, v]) => [
    f,
    f === "origin.architecture" ? ARC[v] : f === "issuedAt" || f === "expiresAt" ? dt(v) + " UTC" : [].concat(v).join(". "),
  ]),
);
const OB = R.outbound(PAY),
  FREEN = OB.filter((x) => x.free),
  FLG = OB.filter((x) => x.flagged).length;
const LG = [...R.LOGS, R.BADLOG].map((l) => {
    const good = R.logLine(l);
    return {
      t: dt(l.at, 1) + " UTC, " + RF[l.code][1] + (good ? "" : ", and one extra field, not shown here"),
      s: good ? "Clean" : "Not allowed. A line may hold only time and reason.",
      c: good ? BLU : REDC,
    };
  }),
  LGN = R.LOGS.filter(R.logLine).length;
const GAP = (t) => {
  const own = t.trim() === PAY.gaps[0],
    pre = own ? "This is the declared gap of RCI-0012. " : "Your test line: ",
    r = R.check(
      R.signed((p) => {
        p.receiptId = "RCI-0013";
        p.gaps = [t];
      }),
      R.POLICY,
      R.HOSTED,
      R.NOW,
      R.SEEN,
    );
  if (!r.accepted) return { t: pre + "Refused. A declared gap needs 1 to 200 characters.", c: REDC };
  return R.looksLikeMoney(t)
    ? {
        t:
          pre +
          "The receipt check accepts it. The search finds a number written like an amount, so a person must look at it before it leaves.",
        c: AMB,
      }
    : {
        t: pre + "The receipt check accepts it, and the search finds no amount. That does not make it safe. A person must still read it.",
        c: AMB,
      };
};
const Z0 = () => ({ kept: [], req: null, rn: 0, dec: {}, hist: [], n: 0 });
const MARK = (Z) => R.evidenceMark({ receipt: REC_.res.content, comparisons: Z.kept.map((x) => x.q) }),
  OUT = (Z) => R.outcome(Z.dec, MARK(Z));
const CUR = (Z) => (Z.kept.length ? CMP(Z.kept[Z.kept.length - 1].q) : CMP("none"));
const stepT = (Z, first) => {
  const n = first ? 1 : Math.min(Z.n + 1, 700);
  return { n, at: R.at(Z.kept.length || first ? "2026-12-16T11:00:00Z" : R.NOW) + n * 6e4 };
};
const PART = { buyer: "okafor", security: "security" },
  PW = { buyer: "A. Okafor", security: "the security owner" },
  CW = { continue: "Continue", narrow: "Narrow", stop: "Stop" },
  CX = {
    continue: "Keep assessing receipts and comparisons. Nothing is switched on.",
    narrow: "Only signed receipts checked by hand. No more work on two types of computer.",
    stop: "No further work on receipts.",
  };
const DEC = (Z) => {
  const mk = MARK(Z),
    parts = Object.keys(PART).map((q) => {
      const d = Z.dec[q];
      return { q, d, st: !d ? "none" : d.evidence === mk ? "live" : "ended" };
    }),
    is = (t) => parts.filter((x) => x.st === t),
    live = is("live"),
    ended = is("ended"),
    todo = parts.filter((x) => x.st !== "live"),
    result = OUT(Z).result;
  const need =
    todo.length > 1 && ended.length !== 1
      ? and(todo.map((x) => x.q)) + " each decide" + (ended.length ? " again" : "")
      : todo.map((x) => PW[x.q] + " decides" + (x.st === "ended" ? " again" : "")).join(" and ");
  const head = result
    ? "Decided: " + result + ". " + CX[result]
    : !live.length
      ? ended.length
        ? "No decision counts now. The evidence changed."
        : "No decision yet. Both parts are needed."
      : ended.length
        ? "One part counts: " +
          PW[live[0].q] +
          ", " +
          live[0].d.choice +
          ". " +
          Up(PW[ended[0].q]) +
          " has to decide again, because the evidence changed."
        : "One part is recorded. " + Up(PW[todo[0].q]) + " still has to decide.";
  return { parts, live: live.map((x) => x.q), ended: ended.map((x) => x.q), todo: todo.map((x) => x.q), result, need, head };
};
const and = (a) => a.map((p) => PW[p]).join(" and "),
  Up = (t) => (t ? t[0].toUpperCase() + t.slice(1) : "");
const BLOCK = (Z, what) => {
  const o = DEC(Z),
    no = what === "draft" ? ["stop"] : ["narrow", "stop"];
  if (!no.includes(o.result)) return "";
  const w = o.parts.filter((x) => no.includes(x.d.choice)).map((x) => x.q);
  return (
    Up(and(w)) +
    (w.length > 1 ? " both have to change their parts" : " has to change their part") +
    " to " +
    (what === "draft" ? "“narrow” or “continue”" : "“continue”") +
    " first."
  );
};
const KEPT = (Z) => {
  const n = Z.kept.length;
  if (!n) return "";
  const l = CUR(Z),
    old = OLDB(Z),
    v = l.no ? "shows no evidence" : l.bad ? "is blocked" : "passes";
  return (
    "No real run exists. " +
    (n === 1
      ? "The kept comparison is invented and " + v + "."
      : "The kept comparisons are invented. The last one " +
        v +
        (old ? ", and " + PL(old, "earlier one is", "earlier ones are") + " blocked" : "") +
        ".")
  );
};
const OLDB = (Z) => Z.kept.slice(0, -1).filter((x) => CMP(x.q).bad).length;
const KEEP = (Z, who, q) => {
  if (!R.can(who, "check")) return { no: "Only T. Weber can keep a comparison." };
  const w = BLOCK(Z, "comparison");
  if (w) return { no: "Not kept. The decision is to " + OUT(Z).result + ", so there is no more work on two types of computer. " + w };
  if (q === "none") return { no: "There are no runs to keep." };
  const i = Z.kept.findIndex((x) => x.q === q);
  if (i >= 0) return { no: "This comparison is already kept as number " + (i + 1) + ". Nothing was added." };
  const { n, at } = stepT(Z, !Z.kept.length),
    live = DEC(Z).live,
    c = CMP(q),
    kept = [...Z.kept, { q, at }];
  return {
    Z: Object.assign({}, Z, {
      n,
      kept,
      hist: [
        ...Z.hist,
        {
          at,
          t:
            "T. Weber kept comparison " +
            kept.length +
            ", “" +
            PNM[q] +
            "”: " +
            (c.no ? "no evidence" : c.bad ? "blocked" : "passes, invented") +
            "." +
            (live.length ? " This ended the decision of " + and(live) + "." : ""),
        },
      ],
    }),
    t:
      "Kept as comparison " +
      kept.length +
      ". " +
      (live.length ? "It changed the evidence, so the decision of " + and(live) + " ended. " : "") +
      "The route stays off.",
  };
};
const SAVE = (Z, who, picked, due) => {
  if (!R.can(who, "request")) return { no: "Only T. Weber can save this draft." };
  const w = BLOCK(Z, "draft");
  if (w) return { no: "Not saved. The decision is to stop. " + w };
  const r = R.request(picked, due);
  if (r.err) return { err: r.err };
  const same = Z.req && Z.req.due === r.due && Z.req.questions.map((x) => x[0]).join() === r.questions.map((x) => x[0]).join();
  if (same) return { no: "The draft already says this. Nothing changed." };
  const { n, at } = stepT(Z),
    rn = Z.rn + 1;
  return {
    Z: Object.assign({}, Z, {
      n,
      rn,
      req: Object.assign(r, { at, rn }),
      hist: [
        ...Z.hist,
        {
          at,
          t:
            "T. Weber saved draft ER-0045, revision " +
            rn +
            ", with " +
            PL(r.questions.length, "question") +
            " and reply date " +
            dayW(r.due) +
            ". It was not sent.",
        },
      ],
    }),
  };
};
const DROP = (Z, who) => {
  if (!R.can(who, "request")) return { no: "Only T. Weber can withdraw this draft." };
  if (!Z.req) return { no: "There is no saved draft." };
  const { n, at } = stepT(Z);
  return {
    Z: Object.assign({}, Z, { n, req: null, hist: [...Z.hist, { at, t: "T. Weber withdrew draft ER-0045, revision " + Z.req.rn + "." }] }),
  };
};
const DECIDE = (Z, who, choice, reason) => {
  const r = R.decide(Z.dec, who, choice, reason, MARK(Z));
  if (r.refused) return { no: "Only A. Okafor and the security owner can decide." };
  if (r.err) return { err: r.err };
  if (r.repeat) return { no: "This is already recorded. Nothing changed." };
  const part = Object.keys(PART).find((p) => PART[p] === who),
    { n, at } = stepT(Z),
    old = Z.dec[part],
    d = Object.assign({}, r.decisions[part], { at }),
    live = DEC(Z).live.includes(part);
  return {
    Z: Object.assign({}, Z, {
      n,
      dec: Object.assign({}, Z.dec, { [part]: d }),
      hist: [
        ...Z.hist,
        {
          at,
          t:
            Up(PW[part]) + " decided: " + choice + ". Reason: " + dot(cut(d.reason)) + (live ? " This replaces “" + old.choice + "”." : ""),
        },
      ],
    }),
  };
};
const RTE = (Z) => {
  const c = CUR(Z),
    r = R.route(
      Object.assign({}, c.c, { reason: (WN[c.c.reason] || "").replace(/^./, (x) => x.toLowerCase()).replace(/\.$/, "") }),
      true,
      OUT(Z),
    ).reasons.map((t) =>
      dot(
        t
          .replace(/^Not recorded: A buyer who needs/, "Not recorded: a buyer who needs")
          .replace("the calculation to run on its own systems", "this")
          .replace(/^Not recorded: Hosted execution has qualified/, "Not recorded: a qualified calculation run by GeFi itself")
          .replace("both the buyer and the security owner", "both buyer and security owner"),
      ),
    );
  const old = OLDB(Z);
  if (old) r.splice(3, 0, PL(old, "earlier comparison is", "earlier comparisons are") + " blocked and not explained.");
  return r;
};
const NEXT = (Z) => {
  const o = DEC(Z);
  if (o.result) return { k: "done", t: o.head };
  if (o.ended.length)
    return {
      k: "dec",
      w: o.todo,
      t:
        "Next: " +
        o.need +
        ". The evidence changed after " +
        (o.ended.length > 1 ? "both decisions" : "the decision of " + and(o.ended)) +
        ".",
    };
  if (!Z.req && o.todo.length > 1)
    return { k: "req", t: "Next: T. Weber saves the draft with questions about the input. Then A. Okafor and the security owner decide." };
  return { k: "dec", w: o.todo, t: "Next: " + o.need + ": continue, narrow or stop." };
};
const F0 = () => ({ err: {}, mg: {}, ch: "", rs: "", pa: true, pb: true, due: DUE0, a1: "", a2: "" });
const FZ = (Z) =>
  Z.req ? { pa: Z.req.questions.some((q) => q[0] === "A-01"), pb: Z.req.questions.some((q) => q[0] === "A-02"), due: Z.req.due } : {};
const ZN = (() => SAVE(Z0(), "weber", ["A-01", "A-02"], DUE0).Z)();
const START = () =>
  Object.assign(
    {
      who: "weber",
      Z: Z0(),
      emp: false,
      ex: "same",
      pr: "none",
      gt: PAY.gaps[0],
      ky: false,
      pr_: false,
      fd: false,
      lg_: false,
      an: false,
      hi: false,
      li: false,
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
      jp = !R.can(s.who, "see"),
      neu = jp || s.tab === "denied",
      emp = !jp && s.emp,
      ok = !jp && !s.emp,
      err = s.err || {},
      mg = s.mg || {};
    const e = RUN(s.ex),
      c = CMP(s.pr),
      oc = DEC(Z),
      nx = NEXT(Z),
      rt = RTE(Z);
    const say_ = (at) => (mg.at === at ? mg.t : "");
    const tell = (at, id, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc(id + "1577");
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
    const rec = (at, id, r, msg, o) => {
      if (r.no) {
        tell(at, id, r.no);
        return;
      }
      const h = r.Z.hist[r.Z.hist.length - 1];
      act(dt(h.at) + " UTC (simulated). " + h.t, Object.assign({ Z: r.Z, err: {} }, o || {}, { mg: { at, t: msg(r.Z) } }));
      foc(id + "1577");
    };
    const ed = (q, k) => (x) => {
      const o = Object.assign({}, err);
      delete o[k || q];
      set({ [q]: x.target.value, mg: {}, err: o });
    };
    const to = (w, id) =>
      once(() => {
        set(Object.assign(F0(), FZ(Z), { who: w }));
        foc(id + "1577");
      });
    const may = (q) => R.can(s.who, q);
    const picked = [s.pa && "A-01", s.pb && "A-02"].filter(Boolean),
      diff = Z.req && (Z.req.due !== s.due || Z.req.questions.map((x) => x[0]).join() !== picked.join());
    const svGo = () => {
      const r = SAVE(Z, s.who, picked, s.due);
      if (r.err) {
        set({ err: { qs: r.err.questions || "", due: r.err.due || "" }, mg: {} });
        foc((r.err.questions ? "pa" : "du") + "1577");
        return;
      }
      rec("R", "mr", r, (z) => "Draft ER-0045 is saved. It was not sent. " + (LATE(z.req.due) && LATE(z.req.due) + " ") + NEXT(z).t);
    };
    const drGo = () => rec("R", "mr", DROP(Z, s.who), () => "The draft is withdrawn. Nothing had been sent.", F0());
    const aT = [
      ["A-01", s.a1],
      ["A-02", s.a2],
    ]
      .filter((x) => x[1])
      .map(([q, v]) => q + ": " + R.answerState(v))
      .join(". ");
    const kpGo = () => rec("C", "mc", KEEP(Z, s.who, s.pr), () => KEEP(Z, s.who, s.pr).t);
    const blC = BLOCK(Z, "comparison"),
      blR = BLOCK(Z, "draft"),
      stopD = !!blC,
      inK = Z.kept.findIndex((x) => x.q === s.pr);
    const myP = Object.keys(PART).find((q) => PART[q] === s.who),
      mine = !!myP;
    const dcGo = () => {
      const r = DECIDE(Z, s.who, s.ch, s.rs);
      if (r.err) {
        set({ err: { ch: r.err.choice || "", rs: r.err.reason || "" }, mg: {} });
        foc((r.err.choice ? "ch-continue" : "rs") + "1577");
        return;
      }
      rec("D", "md", r, (z) => "Your part is recorded. " + NEXT(z).t + " The route stays off.", r.no ? {} : { ch: "", rs: "" });
    };
    const parts = oc.parts.map(({ q, d, st }) => {
      const live = st === "live";
      return {
        t: q === "buyer" ? "For the buyer: A. Okafor" : "For security: security owner (role)",
        s: !d ? "No decision yet" : live ? CW[d.choice] : "Ended",
        c: !d ? AMB : live ? BLU : REDC,
        d: !d
          ? "Waiting."
          : (live ? "" : "Was “" + d.choice + "”. The evidence changed afterwards, so it no longer counts. ") +
            dt(d.at) +
            " UTC. Reason: " +
            dot(cut(d.reason)),
      };
    });
    const hist = [
      { at: dt(PAY.issuedAt), t: "Northwind signed RCI-0012 with KH-3, by its own statement." },
      {
        at: dt(R.FIRST.at),
        t: "T. Weber checked it for the first time: " + (FIRST_.accepted ? "accepted as signed evidence." : "refused."),
      },
      { at: dt(R.NOW), t: "Checked again: same content, still accepted." },
      ...Z.hist.map((x) => ({ at: dt(x.at), t: x.t + " (simulated)" })),
    ];
    const g = GAP(s.gt);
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
        flip("ky", "Show the key history", "Hide the key history"),
        flip("pr_", "Show each step of this check", "Hide each step of this check"),
        flip("fd", "Show all " + OB.length + " fields", "Hide the fields"),
        flip("lg_", "Show the failure log", "Hide the failure log"),
        flip("an", "Try an answer", "Hide the answer test"),
        flip("hi", "Show the history", "Hide the history"),
        flip("li", "Show what is not built", "Hide what is not built"),
        {
          is: jp ? m((q) => q === "primary") : base.is,
          ok,
          shut: jp,
          emp,
          hdP: !neu && s.tab !== "loading",
          crumb: neu ? "/evidence" : "/evidence (comparison proposed)",
          h1T: neu
            ? "Evidence"
            : s.emp || s.tab === "empty"
              ? "RUN-2291: no receipt to compare"
              : "RUN-2291 beside the receipt from the institution",
          h1P:
            (neu
              ? ""
              : s.emp || s.tab === "empty"
                ? ""
                : "“The institution” is Northwind on its own systems. This is a concept outside the pilot. ") +
            "The demo clock is 15 Dec 2026, 11:00 UTC. All data is fictional.",
          k1: R.usd(R.RESULT.money.closingCash, 0),
          k2: REC_.res.accepted ? "Accepted as signed evidence" : "Refused",
          k3: REC_.ta.checked + " of " + REC_.rows.length,
          k3s: REC_.ta.stated + " only stated, " + REC_.ta.open + " still open, " + REC_.ta.unavailable + " cannot be shown",
          k4: dt(FRESH),
          k4s: "UTC. " + LEFT + " whole days left. KH-3 signed it on " + dt(PAY.issuedAt, 0),
          nxT: nx.t,
          props: REC_.rows.map((r) => ({
            a: r.name,
            b: HS[r.id][0],
            c: HS[r.id][1],
            d: ["input", "output"].includes(r.id) && r.state === "checked" ? "Checked, matches" : STW[r.state][0],
            col: STW[r.state][1],
          })),
          groT: String(Math.round(R.ASM[2][2] * 100)),
          keys: KEYR,
          exs: ["same", "stale", "wd", "edited", "version"].map((q) => ch(s.ex === q, EXL[q][0], () => set({ ex: q }))),
          ex: s.ex,
          setEx: (x) => set({ ex: x.target.value }),
          exG: EXL[s.ex][1],
          exH: e.h,
          exC: !e.res.accepted ? REDC : e.n.startsWith("A free") ? AMB : BLU,
          exN: e.n,
          exX: e.x,
          exW: e.how,
          exL: e.log,
          steps: e.rows.map((r) => ({ n: r.name.replace(/\?$/, ""), t: STW[r.state][0], c: STW[r.state][1] })),
          pr: s.pr,
          setPr: (x) => set({ pr: x.target.value, mg: {} }),
          cT:
            s.pr === "none"
              ? KEPT(Z) || c.t.replace("No evidence.", "No evidence today.")
              : "Example: " + c.t[0].toLowerCase() + c.t.slice(1),
          cC: c.col,
          cR: c.rows,
          cY: !c.no,
          cN: c.no,
          cM: c.has
            ? "No figures are compared, so none are shown."
            : Z.kept.length
              ? "What was kept is listed below."
              : "Today no run exists on either type of computer, so there is nothing to show.",
          kpY: c.has && may("check") && !stopD && inK < 0,
          kpA: c.has && !may("check") && !stopD && inK < 0,
          kpD: c.has && inK >= 0,
          kpS: c.has && stopD && inK < 0,
          kpN: inK >= 0 ? String(inK + 1) : "",
          kpW: oc.result || "",
          blC,
          kpGo: once(kpGo),
          kpT: to("weber", "ct"),
          mC: say_("C"),
          klY: Z.kept.length > 0,
          kl: Z.kept.map((x, i) => {
            const q = CMP(x.q);
            return {
              t: "Comparison " + (i + 1) + ": " + PNM[x.q],
              d: q.t + " Kept by T. Weber, " + dt(x.at) + " UTC (simulated).",
              c: q.col,
            };
          }),
          klT: "Kept: " + PL(Z.kept.length, "comparison") + ". The last one counts. Blocked ones stay.",
          fds: [
            ...OB.map((x) => ({ t: FL_[x.field], d: x.free ? "free text" : "fixed form", v: FV[x.field] })),
            { t: "Signature", d: "demo function", v: R.signed().signature },
          ],
          fT:
            "The search found " + (FLG ? "a possible amount" : "no amount") + " in the " + FREEN.length + " free text fields of RCI-0012.",
          fS:
            OB.length +
            " fields and a signature left. The search looks only for numbers with thousands commas or two decimals. It misses names, words and amounts such as 184250, and it can flag a version or a rate. So a person still reads the free text.",
          gt: s.gt,
          setGt: (x) => set({ gt: x.target.value }),
          gT: g.t,
          gC: g.c,
          lgs: LG,
          lgT: LGN + " of " + R.LOGS.length + " lines hold only a time and a reason.",
          rqT: Z.req
            ? "Draft ER-0045 is saved, not sent."
            : oc.result === "stop"
              ? "No draft is saved. The decision is to stop."
              : "Draft ER-0045 is prepared. It is not saved and not sent.",
          rqS: Z.req
            ? "Revision " +
              Z.req.rn +
              ", saved by T. Weber on " +
              dt(Z.req.at) +
              " UTC (simulated). " +
              PL(Z.req.questions.length, "question") +
              " (" +
              Z.req.questions.map((q) => q[0]).join(" and ") +
              "), reply by " +
              dayW(Z.req.due) +
              "." +
              (LATE(Z.req.due) && " " + LATE(Z.req.due))
            : "The draft asks what no receipt can answer: was the input complete? The proposed reply date, " +
              dayW(DUE0) +
              ", is the last full day on which RCI-0012 is still usable.",
          rqE: may("request") && !blR,
          rqR: !!blR,
          rqW: Z.req ? "the saved draft cannot be changed. T. Weber can only withdraw it" : "no draft can be saved",
          blR,
          rqA: !may("request"),
          rqC: !may("request") && !blR,
          rqO: !may("request") || !!blR,
          rqG: to("weber", "rq"),
          rqQ: R.QUESTIONS.filter((q) => (Z.req ? Z.req.questions.map((x) => x[0]) : ["A-01", "A-02"]).includes(q[0])).map((q) => ({
            t: q[0] + ": " + q[1],
          })),
          pa: !!s.pa,
          pb: !!s.pb,
          setPa: () => set({ pa: !s.pa, mg: {}, err: Object.assign({}, err, { qs: "" }) }),
          setPb: () => set({ pb: !s.pb, mg: {}, err: Object.assign({}, err, { qs: "" }) }),
          due: s.due,
          late: may("request") ? LATE(s.due) : "",
          same: !!Z.req && !diff,
          canS: !Z.req || !!diff,
          dueW: dayW(s.due),
          setDue: ed("due"),
          diff: !!diff && may("request"),
          svM: nx.k === "req",
          svL: nx.k !== "req",
          svT: Z.req ? "Save the changed draft (simulated)" : "Save the draft (simulated)",
          svGo: once(svGo),
          drY: !!Z.req && may("request"),
          drGo: once(drGo),
          mR: say_("R"),
          a1: s.a1,
          a2: s.a2,
          setA1: (x) => set({ a1: x.target.value }),
          setA2: (x) => set({ a2: x.target.value }),
          aT: aT
            ? aT + ". The question about complete input stays open either way."
            : "Nothing chosen. No answer exists, because nothing was sent.",
          dqT: oc.head,
          parts,
          mine,
          notM: !mine,
          dMe: mine ? PP[s.who] : "",
          cho: R.CHOICES.map((q) =>
            Object.assign(
              ch(s.ch === q, CW[q], () => set({ ch: q, mg: {}, err: Object.assign({}, err, { ch: "" }) })),
              { id: "ch-" + q + "1577" },
            ),
          ),
          choT: s.ch ? CX[s.ch] : "",
          rs: s.rs,
          setRs: ed("rs"),
          dcGo: once(dcGo),
          dM: nx.k === "dec" && nx.w.includes(myP),
          dL: !(nx.k === "dec" && nx.w.includes(myP)),
          goO: to("okafor", "dq"),
          goS: to("security", "dq"),
          mD: say_("D"),
          dEv:
            "It covers receipt RCI-0012 as checked and " +
            (Z.kept.length ? PL(Z.kept.length, "kept comparison") : "no comparison, because none is kept") +
            ". If that changes, the decision ends.",
          hist,
          rtR: rt.map((t) => ({ t })),
          rtN: PL(rt.length, "reason"),
          err,
          emGo: () => {
            set({ emp: false });
            foc("hd1577");
          },
          who: s.who,
          setWho: (x) => {
            if (x.target.value === s.who) return;
            const d = x.target.getRootNode();
            set(Object.assign(F0(), FZ(Z), { who: x.target.value }));
            if (s.tab !== "primary")
              setTimeout(() => {
                const q = d.querySelector("[data-state-button][aria-pressed=true]");
                if (q) q.focus();
              }, 80);
          },
          back: {
            next: this.back({ who: "okafor", Z: ZN }, "dq1577"),
            empty: this.back({ emp: true }, "em1577"),
            denied: this.back({ who: "park" }, "dn1577"),
            stale: this.back({ ex: "stale" }, "xh1577"),
            rec: this.back({ ex: "reused" }, "xh1577"),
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
