// #1555 Obligation register, controls and remediation case: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

/* Board 1555: obligations, controls, cases. Fictional data. Synchronous, no outside code.
 * controlState, matrix, openCase and advance follow control-register.ts at 81f0d7739 (open pull request #1892), checked by check.mjs.
 * Everything marked PROPOSED goes further than that reference. */
const G1555 = (() => {
  const PPL = {
    RL: "R. Lindqvist",
    MH: "M. Haddad",
    AO: "A. Okafor",
    TW: "T. Weber",
    KO: "K. Osei",
    JP: "J. Park",
    PR: "P. Renner (demo)",
  };
  const READ = ["JP", "PR"];
  const ENT = { P: "Northwind Analytics (parent)", U: "Northwind US Operations", E: "Northwind Europe", K: "Northwind UK" };
  const EVN = {
    "EVD-012": "Challenge questions",
    "EVD-013": "Basis for the 2% growth assumption",
    "EVD-018": "Provider continuity plan",
    "EVD-019": "Recovery test report",
    "EVD-021": "Access review record",
    "EVD-024": "Change approval log",
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));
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
  /* Demo fingerprint: shows that content changed. Not a security digest. */
  const fp = (v) => {
    const t = canon(v);
    let a = 0x811c9dc5,
      b = 0x9e3779b9;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
      b = (b ^ (b >>> 13)) >>> 0;
    }
    return "demo-" + a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  };
  const isDay = (d) => {
    if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const x = new Date(d + "T00:00:00Z");
    return !isNaN(x) && x.toISOString().slice(0, 10) === d;
  };
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fd = (d) => (d ? Number(d.slice(8)) + " " + MON[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4) : "");
  const days = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
  const nextYear = (d) => {
    const y = Number(d.slice(0, 4)) + 1,
      r = y + d.slice(4);
    return isDay(r) ? r : y + "-02-28";
  };
  /* PROPOSED: no typed date may lie more than three years ahead. */
  const far = (d) => Number(d.slice(0, 4)) + 3 + d.slice(4),
    FAR = (d) => "Enter a date up to " + fd(far(d)) + ".";
  const txt = (t) => typeof t === "string" && t.trim().length > 0 && t.trim().length <= 500;

  const START = () => ({
    day: "2026-12-15",
    obls: [
      {
        id: "OBL-012",
        title: "Independent model challenge",
        clause: "demo clause 4.2",
        ent: "P",
        act: "Model use in cash planning",
        reg: "US",
        fw: "POL-MDL",
        ver: "r2",
        eff: "2026-01-01",
        app: "in_scope",
        why: "The downside run informs a committee decision",
        by: "KO",
        next: "2027-06-30",
      },
      {
        id: "OBL-019",
        title: "Third-party continuity",
        clause: "demo clause 3.1",
        ent: "P",
        act: "Outsourced reporting service",
        reg: "US",
        fw: "POL-BCP",
        ver: "r3",
        eff: "2026-09-01",
        app: "in_scope",
        why: "Cash reporting depends on one outside provider",
        by: "KO",
        next: "2027-06-30",
      },
      {
        id: "OBL-021",
        title: "Access review",
        clause: "demo clause 2.3",
        ent: "U",
        act: "User access",
        reg: "US",
        fw: "POL-ACC",
        ver: "r1",
        eff: "2026-01-01",
        app: "in_scope",
        why: "Staff can change payment records",
        by: "KO",
        next: "2027-06-30",
      },
      {
        id: "OBL-024",
        title: "Change approval",
        clause: "demo clause 5.4",
        ent: "U",
        act: "System changes",
        reg: "US",
        fw: "POL-CHG",
        ver: "r1",
        eff: "2026-01-01",
        app: "in_scope",
        why: "Changes can alter reported cash",
        by: "KO",
        next: "2027-06-30",
      },
      {
        id: "OBL-031",
        title: "Incident reporting",
        clause: "demo clause 7.1",
        ent: "E",
        act: "Outsourced reporting service",
        reg: "EU",
        fw: "FW-A",
        ver: "v1",
        eff: "2026-01-01",
        app: "unknown",
        why: null,
        by: null,
        next: null,
      },
      {
        id: "OBL-032",
        title: "Outsourcing register",
        clause: "demo clause 2.4",
        ent: "K",
        act: "Outsourced reporting service",
        reg: "UK",
        fw: "FW-B",
        ver: "v1",
        eff: "2026-01-01",
        app: "unknown",
        why: null,
        by: null,
        next: null,
      },
      {
        id: "OBL-033",
        title: "Customer lending notices",
        clause: "demo clause 5.2",
        ent: "K",
        act: "Lending",
        reg: "UK",
        fw: "FW-B",
        ver: "v1",
        eff: "2026-01-01",
        app: "excluded",
        why: "Northwind UK does not lend to customers",
        by: "KO",
        next: "2027-06-30",
      },
    ],
    ctls: [
      {
        id: "CTL-012",
        obls: ["OBL-012"],
        owner: "MH",
        proc: "Someone who did not prepare the inputs challenges each assumption",
        pop: "The 6 assumptions in ASM-0007 v4, used by RUN-2292",
        size: 6,
        unit: "assumptions",
        due: "2026-12-31",
        need: ["EVD-012", "EVD-013"],
        ev: [{ id: "EVD-012", ver: "v1", on: "2026-12-02", until: "2027-06-02" }],
        test: null,
        exc: null,
      },
      {
        id: "CTL-019",
        obls: ["OBL-019"],
        owner: "RL",
        proc: "Restore each service from the provider’s backup within the agreed time",
        pop: "The 5 services this provider runs",
        size: 5,
        unit: "services",
        due: "2026-12-15",
        need: ["EVD-018", "EVD-019"],
        rep: "EVD-019",
        ev: [
          { id: "EVD-018", ver: "v1", on: "2026-10-01", until: "2027-10-01" },
          { id: "EVD-019", ver: "v2", on: "2025-11-30", until: "2026-11-30" },
        ],
        test: { on: "2026-12-04", by: "TW", res: "failed", n: 5, bad: 1 },
        exc: {
          id: "EXC-004",
          why: "The provider’s next restore window is in January 2027",
          by: "AO",
          on: "2026-12-08",
          until: "2027-03-31",
          for: ["evidence_expired:EVD-019:v2", "test_failed:0", "case_open:CASE-031:0"],
        },
      },
      {
        id: "CTL-021",
        obls: ["OBL-021"],
        owner: "AO",
        proc: "Compare accounts and rights with the staff list",
        pop: "All accounts that can change payment records",
        due: "2026-12-31",
        need: ["EVD-021"],
        ev: [{ id: "EVD-021", ver: "v1", on: "2026-12-01", until: "2027-03-01" }],
        test: { on: "2026-12-01", by: "TW", res: "passed", n: 5, bad: 0 },
        past: [
          { on: "2026-09-01", by: "TW", res: "failed", n: 5, bad: 1 },
          { on: "2026-09-18", by: "TW", res: "passed", n: 5, bad: 0 },
        ],
        exc: null,
      },
      {
        id: "CTL-024",
        obls: ["OBL-024"],
        owner: "RL",
        proc: "Check that each change was approved before release",
        pop: "All system changes in Q4 2026",
        due: "2026-12-31",
        need: ["EVD-024"],
        ev: [],
        test: null,
        exc: null,
      },
    ],
    cases: [
      {
        id: "CASE-028",
        ctl: "CTL-021",
        pol: "r1",
        mat: "low",
        owner: "AO",
        due: "2026-09-30",
        opened: "2026-09-01",
        tk: 0,
        from: { on: "2026-09-01", by: "TW", res: "failed", n: 5, bad: 1 },
        st: "closed",
        ev: [
          { k: "contain", on: "2026-09-02", by: "AO", limit: "No new accounts until the review is fixed" },
          { k: "remediate", on: "2026-09-15", by: "AO", note: "One leaver’s account was closed" },
          { k: "retest", on: "2026-09-18", by: "TW", res: "passed", n: 5, bad: 0 },
          { k: "close", on: "2026-09-21", by: "MH", why: "Retest passed" },
        ],
      },
      {
        id: "CASE-031",
        ctl: "CTL-019",
        pol: "r3",
        mat: "medium",
        owner: "RL",
        due: "2027-02-28",
        opened: "2026-12-04",
        tk: 0,
        from: { on: "2026-12-04", by: "TW", res: "failed", n: 5, bad: 1 },
        st: "contained",
        ev: [{ k: "contain", on: "2026-12-07", by: "RL", limit: "No new service moves to this provider; failover is done by hand" }],
      },
    ],
    reqs: [
      { id: "ERQ-01", ctl: "CTL-019", ev: "EVD-019", to: "RL", asked: "2026-12-08", due: "2026-12-15" },
      { id: "ERQ-02", ctl: "CTL-012", ev: "EVD-013", to: "MH", asked: "2026-12-08", due: "2026-12-31" },
      { id: "ERQ-03", ctl: "CTL-024", ev: "EVD-024", to: "RL", asked: "2026-12-08", due: "2026-12-31" },
    ],
    grant: { id: "GRT-03", to: "PR", ents: ["P"], revoked: null },
    pastExc: [],
    nExc: 4,
    nObl: 33,
    nCase: 31,
  });

  /* Reference rule: an item counts only from the day it was collected up to, not including, its end date. Any one valid version is enough. */
  const evState = (c, id, day) => {
    const a = c.ev.filter((e) => e.id === id && e.on <= day);
    if (!a.length) return { s: "missing" };
    const v = a.filter((e) => day < e.until),
      x = (v.length ? v : a).slice().sort((p, q) => (p.until < q.until ? 1 : -1))[0];
    return { s: v.length ? "valid" : "expired", ver: x.ver, on: x.on, until: x.until };
  };
  const controlState = (c, day) => {
    const g = c.need.flatMap((id) => {
      const s = evState(c, id, day).s;
      return s === "valid" ? [] : ["evidence_" + s + ":" + id];
    });
    if (!c.test) g.push(day > c.due ? "test_overdue" : "test_not_done");
    else if (c.test.on > day) g.push("test_in_future");
    if (c.test && c.test.res === "failed") g.push("test_failed");
    const live = !!c.exc && day < c.exc.until;
    if (c.exc && !live) g.push("exception_expired");
    return {
      id: c.id,
      owner: c.owner,
      gaps: g.sort(),
      state: !g.length ? "supported" : live ? "excepted" : c.test && c.test.res === "failed" ? "failed" : "unresolved",
    };
  };
  /* PROPOSED: where the number of items is known, a test that covers fewer of them is partial and stays a gap, unless a full test has passed before. */
  const partial = (c) =>
      !!c.test &&
      c.test.res === "passed" &&
      !!c.size &&
      c.test.n < c.size &&
      !(c.past || []).some((t) => t.res === "passed" && t.n >= c.size),
    needT = (c) => !c.test || partial(c);
  /* PROPOSED: a control whose clauses are all excluded asks for nothing. */
  const exclOn = (o, day) => o.app === "excluded" && !(o.next !== null && day >= o.next),
    used = (S, c, day) => S.obls.some((o) => c.obls.includes(o.id) && !exclOn(o, day));
  /* PROPOSED: an open case on a control is itself a gap, so evidence alone never hides it. The reference does not join the two. */
  const rawGaps = (S, c, day) => {
    const r = controlState(c, day),
      k = S.cases.filter((x) => x.ctl === c.id && x.st !== "closed" && x.opened <= day);
    const pt = partial(c) && c.test.on <= day;
    return [
      ...r.gaps,
      ...(pt ? ["test_partial:" + c.test.n + " of " + c.size + " " + c.unit] : []),
      ...(pt && day > c.due ? ["test_overdue"] : []),
      ...k.map((x) => "case_open:" + x.id),
    ].sort();
  };
  /* PROPOSED: an exception covers only the gaps it was accepted for. Each gap has a key that names the exact version, test or round of a case, so a later failure, a newer expired version or a case reopened after closing is a new gap.
   * "No full test yet" stays one gap when the test becomes overdue or is done in part. A case opened for an accepted failed test is part of that gap. */
  const closes = (k) => k.ev.filter((e) => e.k === "close").length;
  const gapKey = (S, c, day, g) => {
    const [a, b] = g.split(":");
    return a === "evidence_expired"
      ? g + ":" + evState(c, b, day).ver
      : a === "test_failed"
        ? a + ":" + (c.past || []).length
        : a === "case_open"
          ? g + ":" + closes(S.cases.find((k) => k.id === b))
          : /^test_/.test(a)
            ? "test"
            : g;
  };
  const cover = (S, c, day) => {
    const x = c.exc && day < c.exc.until ? c.exc : null,
      F = (x && x.for) || [],
      all = rawGaps(S, c, day).map((g) => {
        const key = gapKey(S, c, day, g),
          k = /^case_open:/.test(g) && S.cases.find((q) => q.id === g.split(":")[1]);
        return { g, key, cov: F.includes(key) || (!!k && !closes(k) && F.includes("test_failed:" + k.tk)) };
      });
    return { x, all, yes: all.filter((q) => q.cov), no: all.filter((q) => !q.cov) };
  };
  const withCase = (S, c, day) => {
    const r = controlState(c, day),
      v = cover(S, c, day);
    return Object.assign({}, r, {
      gaps: v.all.map((q) => q.g),
      state: !v.all.length ? "supported" : !v.no.length ? "excepted" : v.no.some((q) => q.g === "test_failed") ? "failed" : "unresolved",
    });
  };
  /* PROPOSED: a case waits while the latest test of its control has failed, also when its own retest had passed before. Returns the case that needs a new passed retest first. */
  const waits = (S, k) => {
    const c = S.ctls.find((x) => x.id === k.ctl);
    return k.st === "retested" && c.test && c.test.res === "failed"
      ? S.cases.find((q) => q.ctl === k.ctl && q.id !== k.id && !["retested", "closed"].includes(q.st)) || k
      : null;
  };
  /* What is left on the control if this case were closed on that day. */
  const closing = (S, id, day) => {
    const T = clone(S),
      k = T.cases.find((q) => q.id === id);
    k.st = "closed";
    return cover(
      T,
      T.ctls.find((c) => c.id === k.ctl),
      day,
    );
  };
  const access = (g, day) => !(g && g.revoked !== null && day >= g.revoked);
  const ALL = { ents: Object.keys(ENT), revoked: null };
  /* join=false gives the reference result; join=true (used on the screen) adds case_open. null means no access: show nothing, not even a count. */
  const matrix = (S, day, grant, join) => {
    if (!access(grant, day)) return null;
    return S.obls
      .filter((o) => grant.ents.includes(o.ent))
      .map((o) => {
        const m = S.ctls.filter((c) => c.obls.includes(o.id)).map((c) => (join === false ? controlState(c, day) : withCase(S, c, day))),
          due = o.next !== null && day >= o.next;
        const status = exclOn(o, day)
          ? "excluded"
          : o.app === "unknown" || due
            ? "applicability_open"
            : day < o.eff
              ? "not_yet_effective"
              : !m.length
                ? "no_control"
                : m.every((x) => x.state === "supported")
                  ? "evidence_complete"
                  : "gap";
        return { id: o.id, ent: o.ent, fw: o.fw, ver: o.ver, status, ctls: m };
      });
  };
  /* Chronological. PROPOSED: items collected after the chosen day are left out; the reference would list them. */
  const index = (S, day, grant) => {
    const M = matrix(S, day, grant);
    if (!M) return null;
    const ok = M.flatMap((r) => r.ctls.map((c) => c.id));
    return S.ctls
      .filter((c) => ok.includes(c.id))
      .flatMap((c) =>
        c.ev
          .filter((e) => e.on <= day)
          .map((e) => ({
            ctl: c.id,
            id: e.id,
            ver: e.ver,
            on: e.on,
            until: e.until,
            s: day < e.until ? "valid" : "expired",
            fp: fp([e.id, e.ver, e.on, e.until]),
          })),
      )
      .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.id < b.id ? -1 : 1));
  };
  /* PROPOSED: a request that was answered, by a version that has ended since, is not late. It needs a new version. */
  const answered = (S, r, day) => {
    const e = evState(
      S.ctls.find((x) => x.id === r.ctl),
      r.ev,
      day,
    );
    return e.s === "expired" && e.on >= r.asked ? e : null;
  };
  const reqState = (S, r, day) => {
    const c = S.ctls.find((x) => x.id === r.ctl);
    return evState(c, r.ev, day).s === "valid"
      ? "received"
      : answered(S, r, day)
        ? "renew"
        : day > r.due
          ? "late"
          : day === r.due
            ? "due_today"
            : "open";
  };
  const caseLate = (k, day) =>
    k.st !== "closed" && !!k.due && day > k.due; /* PROPOSED: the reference keeps the deadline but never checks it. */
  const counts = (S, day, grant) => {
    const M = matrix(S, day, grant || ALL);
    if (!M) return null;
    const n = (f) => M.filter(f).length,
      C = S.ctls.filter((c) => used(S, c, day) && M.some((r) => r.ctls.some((x) => x.id === c.id))),
      e = C.flatMap((c) => c.need.map((id) => evState(c, id, day).s)),
      R = S.reqs.filter((r) => C.some((c) => c.id === r.ctl)).map((r) => reqState(S, r, day));
    return {
      rows: M.length,
      inScope: n((r) => ["no_control", "evidence_complete", "gap", "not_yet_effective"].includes(r.status)),
      complete: n((r) => r.status === "evidence_complete"),
      gap: n((r) => r.status === "gap"),
      noControl: n((r) => r.status === "no_control"),
      future: n((r) => r.status === "not_yet_effective"),
      unknown: n((r) => r.status === "applicability_open"),
      excluded: n((r) => r.status === "excluded"),
      expired: e.filter((x) => x === "expired").length,
      missing: e.filter((x) => x === "missing").length,
      reqOpen: R.filter((x) => x !== "received").length,
      dueToday: R.filter((x) => x === "due_today").length,
      late: R.filter((x) => x === "late").length,
      renew: R.filter((x) => x === "renew").length,
      exceptions: C.filter((c) => c.exc && day < c.exc.until).length,
      openCases: S.cases.filter((k) => k.st !== "closed" && k.opened <= day && C.some((c) => c.id === k.ctl)).length,
    };
  };

  const no = (code, msg) => ({ ok: false, code, msg }),
    yes = (S) => ({ ok: true, S });
  const FROM = {
    contain: ["open"],
    remediate: ["contained"],
    retest: ["remediated"],
    close: ["retested"],
    policy_revised: ["open", "contained", "remediated", "retested", "closed"],
  };
  const NOW = {
    open: "The case is open. It has to be contained first.",
    contained: "The case is limited for now. The owner has to record the fix next.",
    remediated: "The fix is recorded. Someone other than the owner has to retest it next.",
    retested: "The retest passed. Someone other than the owner has to close the case next.",
    closed: "The case is closed.",
  };
  /* Reference order: event order, state, owner, independence, policy. PROPOSED checks: real date, not before the case opened, read-only people, text not blank. */
  const advance = (k, e) => {
    if (!FROM[e.k]) return no("unknown_step", "This step does not exist.");
    if (!isDay(e.on)) return no("invalid_date", "Enter a real date.");
    if (READ.includes(e.by) || !PPL[e.by]) return no("read_only", (PPL[e.by] || "This person") + " can only read. Nothing changed.");
    const last = k.ev[k.ev.length - 1];
    if ((last && e.on < last.on) || e.on < k.opened)
      return no("event_out_of_order", "This date is before the last step on " + fd(last ? last.on : k.opened) + ". Nothing changed.");
    if (!FROM[e.k].includes(k.st)) return no("not_allowed_from_" + k.st, NOW[k.st] + " Nothing changed.");
    if ((e.k === "contain" || e.k === "remediate") && e.by !== k.owner)
      return no("owner_required", "Only the control owner, " + PPL[k.owner] + ", can record this. Nothing changed.");
    if ((e.k === "retest" || e.k === "close") && e.by === k.owner)
      return no(
        "independence_required",
        PPL[k.owner] +
          " owns this control and made the fix, so cannot " +
          (e.k === "retest" ? "retest it" : "close the case") +
          ". Nothing changed.",
      );
    if (e.k === "contain" && !txt(e.limit)) return no("limit_required", "Say what is limited while the case is open.");
    if (e.k === "remediate" && !txt(e.note)) return no("note_required", "Say what was fixed.");
    if (e.k === "close" && !txt(e.why)) return no("reason_required", "Give a reason for closing.");
    if (e.k === "retest" && !["passed", "failed"].includes(e.res)) return no("result_required", "Choose passed or failed.");
    if (e.k === "policy_revised" && (!txt(e.rev) || e.rev === k.pol))
      return no("policy_unchanged", "The case already uses this version of the policy.");
    const st =
      e.k === "contain"
        ? "contained"
        : e.k === "remediate"
          ? "remediated"
          : e.k === "retest"
            ? e.res === "passed"
              ? "retested"
              : "contained"
            : e.k === "close"
              ? "closed"
              : "open";
    return { ok: true, k: Object.assign({}, k, { st, pol: e.k === "policy_revised" ? e.rev : k.pol, ev: [...k.ev, e] }) };
  };
  const nextVer = (c, id) => "v" + (Math.max(0, ...c.ev.filter((x) => x.id === id).map((x) => Number(x.ver.slice(1)))) + 1);
  const openCase = (S, ctl, a) => {
    if (READ.includes(a.by) || !PPL[a.by]) return no("read_only", (PPL[a.by] || "This person") + " can only read. Nothing changed.");
    const c = S.ctls.find((x) => x.id === ctl);
    if (!c || !c.test || c.test.res !== "failed") return no("no_failed_test", "A case starts from a failed test. This control has none.");
    if (S.cases.some((k) => k.ctl === ctl && k.st !== "closed"))
      return no("case_exists", "This control already has an open case."); /* PROPOSED */
    if (!used(S, c, S.day))
      return no(
        "clause_excluded",
        c.obls[0] + " is excluded, so its control asks for nothing. K. Osei has to judge the scope again first. Nothing changed.",
      );
    if (!["high", "medium", "low"].includes(a.mat)) return no("materiality_required", "Choose high, medium or low.");
    if (!isDay(a.due) || a.due < S.day) return no("invalid_date", "Enter a deadline that is today or later.");
    if (a.due > far(S.day)) return no("invalid_date", FAR(S.day));
    const o = S.obls.find((x) => x.id === c.obls[0]),
      T = clone(S);
    T.nCase++;
    T.cases.push({
      id: "CASE-" + String(T.nCase).padStart(3, "0"),
      by: a.by,
      ctl,
      pol: o.ver,
      mat: a.mat,
      owner: c.owner,
      due: a.due,
      opened: S.day,
      tk: (c.past || []).length,
      from: clone(c.test),
      st: "open",
      ev: [],
    });
    return yes(T);
  };
  /* Items checked and failed, one rule for a test and a retest. PROPOSED: never more than the known number; a retest passes only when all known items are checked. */
  const countErr = (c, n, bad, re) =>
    !Number.isInteger(n) || n < 1
      ? no("sample_invalid", "Enter a whole number of items checked, at least 1.")
      : c.size && n > c.size
        ? no("sample_invalid", "This control covers " + c.size + " " + c.unit + ". Enter " + c.size + " or fewer.")
        : !Number.isInteger(bad) || bad < 0 || bad > n
          ? no("failed_items_invalid", "Failed items must be a whole number from 0 to " + n + ".")
          : re && !bad && c.size && n < c.size
            ? no("sample_invalid", "A retest passes only when all " + c.size + " " + c.unit + " are checked.")
            : null;
  /* Earlier tests are kept. */
  const putTest = (c, t) => {
    if (c.test) c.past = [...(c.past || []), c.test];
    c.test = t;
  };
  /* One step on a case, and what it changes on the control (PROPOSED: the reference leaves the control to its caller). */
  const step = (S, id, e) => {
    const i = S.cases.findIndex((k) => k.id === id);
    if (i < 0) return no("not_found", "This case is not available.");
    const ev = Object.assign({ on: S.day }, e),
      c0 = S.ctls.find((x) => x.id === S.cases[i].ctl),
      nd = ev.k === "contain" && !S.cases[i].due;
    if (ev.k === "retest") ev.res = ev.bad === 0 ? "passed" : "failed";
    if (!nd) delete ev.due;
    /* While a case waits, nobody can close it, so that comes before who may close. */
    if (ev.k === "close") {
      const w = waits(S, S.cases[i]);
      if (w)
        return no(
          "test_failed_since",
          (READ.includes(ev.by) ? PPL[ev.by] + " can only read. " : "") +
            "The latest test of " +
            c0.id +
            " failed on " +
            fd(c0.test.on) +
            ", after this retest. " +
            (w.id === id ? "A" : w.id + " needs a") +
            " new passed retest first. Nothing changed.",
        );
    }
    const r = advance(S.cases[i], ev);
    if (!r.ok) return r;
    if (ev.k === "retest") {
      const b = countErr(c0, ev.n, ev.bad, true);
      if (b) return b;
    }
    if (nd && (!isDay(ev.due) || ev.due < ev.on)) return no("deadline_required", "Enter a new deadline, " + fd(ev.on) + " or later.");
    if (nd && ev.due > far(ev.on)) return no("deadline_required", FAR(ev.on));
    const T = clone(S),
      c = T.ctls.find((x) => x.id === r.k.ctl);
    T.cases[i] = nd ? Object.assign(r.k, { due: ev.due }) : r.k;
    if (ev.k === "retest") {
      putTest(c, { on: ev.on, by: ev.by, res: ev.res, n: ev.n, bad: ev.bad });
      if (ev.res === "passed" && c.rep) c.ev.push({ id: c.rep, ver: nextVer(c, c.rep), on: ev.on, until: nextYear(ev.on) });
    }
    /* PROPOSED: closing takes the exception off only when none of the gaps it was accepted for is still open. */
    const lf = ev.k === "close" ? cover(T, c, ev.on) : null;
    if (lf) ev.left = lf.all.filter((q) => q.g !== "exception_expired").map((q) => q.key);
    if (lf && c.exc && !lf.yes.length) {
      const over = ev.on >= c.exc.until;
      T.pastExc.push(
        Object.assign({ ctl: c.id, ended: over ? c.exc.until : ev.on, how: over ? "It reached its end date" : id + " was closed" }, c.exc),
      );
      c.exc = null;
    }
    return yes(T);
  };
  /* PROPOSED: an exception ends no later than the next scope review of its clause. */
  const excMax = (S, c) =>
    S.obls
      .filter((o) => c.obls.includes(o.id) && o.next)
      .map((o) => o.next)
      .sort()[0] || far(S.day);
  /* Reference: reason, approver and end date are needed and the owner cannot approve. PROPOSED: only A. Okafor or K. Osei, end date after today, only where a gap is not covered yet, one at a time: a new one covers every gap open now and replaces the old one. */
  const approve = (S, ctl, a) => {
    const c = S.ctls.find((x) => x.id === ctl);
    if (!c) return no("not_found", "This control is not available.");
    if (a.by === c.owner)
      return no(
        "owner_cannot_approve",
        PPL[a.by] +
          " owns this control, so cannot approve its exception. " +
          (a.by === "AO" ? "K. Osei" : "A. Okafor") +
          " can. Nothing changed.",
      );
    if (!["AO", "KO"].includes(a.by))
      return no(
        "approver_required",
        (PPL[a.by] || "This person") +
          " cannot approve exceptions. " +
          (c.owner === "AO" ? "K. Osei" : "A. Okafor") +
          " can. Nothing changed.",
      );
    if (!txt(a.why)) return no("reason_required", "Give a reason.");
    if (!isDay(a.until)) return no("expiry_required", "Enter a real end date. An exception without one is not accepted.");
    if (a.until <= S.day) return no("expiry_past", "The end date must be after " + fd(S.day) + ".");
    if (a.until > excMax(S, c))
      return no("expiry_past", "Enter " + fd(excMax(S, c)) + " or earlier. The scope of " + c.obls[0] + " is reviewed again that day.");
    const cv = cover(S, c, S.day),
      gp = cv.all.filter((q) => q.g !== "exception_expired");
    if (cv.x && !cv.no.length) return no("exception_exists", c.exc.id + " already covers this control until " + fd(c.exc.until) + ".");
    if (!gp.length) return no("no_gap", "This control has no gap, so there is nothing to except.");
    const T = clone(S),
      d = T.ctls.find((x) => x.id === ctl);
    T.nExc++;
    if (d.exc)
      T.pastExc.push(
        Object.assign(
          {
            ctl,
            ended: cv.x ? S.day : d.exc.until,
            how: cv.x ? "EXC-" + String(T.nExc).padStart(3, "0") + " replaced it" : "It reached its end date",
          },
          d.exc,
        ),
      );
    d.exc = {
      id: "EXC-" + String(T.nExc).padStart(3, "0"),
      why: a.why.trim(),
      by: a.by,
      on: S.day,
      until: a.until,
      for: [...new Set(gp.map((q) => q.key))],
    };
    return yes(T);
  };
  /* PROPOSED selection: a revision reopens the cases of controls under that policy, and no others. An excluded clause reopens nothing. Every earlier step stays. A case that was closed and whose deadline has passed needs a new one. */
  const reopens = (S, fw) =>
    S.cases.filter((k) =>
      S.ctls.find((c) => c.id === k.ctl).obls.some((id) => S.obls.some((o) => o.id === id && o.fw === fw && !exclOn(o, S.day))),
    );
  const revise = (S, fw, rev, by) => {
    const O = S.obls.filter((o) => o.fw === fw);
    if (!O.length) return no("policy_unknown", "This policy is not in the register.");
    if (READ.includes(by) || !PPL[by]) return no("read_only", (PPL[by] || "This person") + " can only read. Nothing changed.");
    if (!txt(rev) || O.every((o) => o.ver === rev)) return no("policy_unchanged", "The register already uses this version.");
    const T = clone(S),
      hit = reopens(S, fw),
      res = hit.map((k) => advance(k, { k: "policy_revised", on: S.day, by, rev })),
      bad = res.find((r) => !r.ok);
    if (bad) return bad;
    T.obls.forEach((o) => {
      if (o.fw === fw) o.ver = rev;
    });
    res.forEach((r, j) => {
      const k = hit[j];
      if (k.st === "closed" && k.due && k.due < S.day)
        Object.assign(r.k, { due: null, old: [...(k.old || []), { due: k.due, closed: k.ev[k.ev.length - 1].on }] });
      T.cases[T.cases.findIndex((q) => q.id === r.k.id)] = r.k;
    });
    return Object.assign(yes(T), { reopened: hit.map((k) => k.id) });
  };
  /* PROPOSED: a clause cannot be excluded while a failed test, a case or an exception is open on its control. Says what has to happen first. */
  /* What an exception would still cover once every case on the control is closed. A case that has no passed retest yet needs one first, so that is assumed. */
  const keeps = (S, c0) => {
    const T = clone(S),
      c = T.ctls.find((x) => x.id === c0.id);
    if ((c.test && c.test.res === "failed") || T.cases.some((k) => k.ctl === c.id && !["retested", "closed"].includes(k.st))) {
      putTest(c, { on: S.day, by: null, res: "passed", n: c.size || 1, bad: 0 });
      if (c.rep) c.ev.push({ id: c.rep, ver: nextVer(c, c.rep), on: S.day, until: nextYear(S.day) });
    }
    T.cases.forEach((k) => {
      if (k.ctl === c.id) k.st = "closed";
    });
    return cover(T, c, S.day)
      .yes.map((q) => q.g.split(":"))
      .map(([a, b]) => b + (a === "evidence_missing" ? " missing" : " expired"));
  };
  const exclBlock = (S, id) => {
    for (const c of S.ctls.filter((x) => x.obls.includes(id))) {
      const K = S.cases.filter((q) => q.ctl === c.id && q.st !== "closed"),
        x = c.exc,
        on = x && S.day < x.until,
        lf = on && K.length ? keeps(S, c) : [],
        one = K.length === 1,
        ids = [...K.map((k) => k.id), ...(on ? [x.id] : [])];
      if (K.length)
        return (
          ids.slice(0, -1).join(", ") +
          (ids.length > 1 ? " and " : "") +
          ids[ids.length - 1] +
          (ids.length > 1 ? " are" : " is") +
          " still open on " +
          id +
          ". Close the case" +
          (one ? "" : "s") +
          " first." +
          (!x
            ? ""
            : !on
              ? " " +
                x.id +
                " has ended but is still on " +
                c.id +
                ". Closing " +
                (one ? "the case" : "the first of them") +
                " moves it to past exceptions."
              : !lf.length
                ? " That also takes " + x.id + " off the control."
                : " " +
                  x.id +
                  " still covers " +
                  lf.join(" and ") +
                  ". If that is not settled before the " +
                  (one ? "" : "last ") +
                  "case is closed, " +
                  x.id +
                  " stays until " +
                  fd(x.until) +
                  " and has to be moved to past exceptions before " +
                  id +
                  " can be excluded.")
        );
      if (c.test && c.test.res === "failed") return "The last test of " + c.id + " failed. Open a case and close it first.";
      if (x)
        return S.day < x.until
          ? x.id + " accepts a gap on " + c.id + " until " + fd(x.until) + ". It has to end and be moved to past exceptions first."
          : x.id + " has ended but is still on " + c.id + ". Move it to past exceptions first.";
    }
    return "";
  };
  /* Records a reviewer's judgement; it decides nothing. Reference: a decided scope needs a reason, reviewer and next review. PROPOSED: only K. Osei, next review after today. */
  const scope = (S, id, a) => {
    const i = S.obls.findIndex((o) => o.id === id);
    if (i < 0) return no("not_found", "This clause is not available.");
    if (a.by !== "KO") return no("reviewer_required", "Only the qualified reviewer, K. Osei, can record this. Nothing changed.");
    if (!["in_scope", "excluded"].includes(a.app)) return no("choice_required", "Choose in scope or excluded.");
    if (a.app === "excluded" && exclBlock(S, id)) return no("still_open", exclBlock(S, id) + " Nothing changed.");
    if (!txt(a.why)) return no("reason_required", "Give the reason. It is kept with the clause.");
    if (!isDay(a.next) || a.next <= S.day) return no("review_required", "Enter a next review date after " + fd(S.day) + ".");
    if (a.next > far(S.day)) return no("review_required", FAR(S.day));
    {
      const o = S.obls[i];
      if (o.app === a.app && o.why === a.why.trim() && o.next === a.next && (o.jv || o.ver) === o.ver)
        return no("same_judgement", "This is already the judgement in force. Nothing changed.");
    }
    const T = clone(S),
      o = T.obls[i],
      q = o.by
        ? [...(o.past || []), { app: o.app, why: o.why, by: o.by, ver: o.jv || o.ver, on: o.on || null, next: o.next, ended: S.day }]
        : o.past || [];
    Object.assign(o, { app: a.app, why: a.why.trim(), by: "KO", next: a.next, jv: o.ver, on: S.day, past: q });
    return yes(T);
  };
  /* PROPOSED: a new rulebook is added for one named company, and starts as unknown. */
  const addFramework = (S, fw, ent) => {
    if (!ENT[ent]) return no("company_required", "Choose one company. A rulebook is never added for all of them at once.");
    if (S.obls.some((o) => o.fw === fw && o.ent === ent))
      return no("identity_duplicate", "This rulebook is already listed for " + ENT[ent] + ".");
    const T = clone(S);
    T.nObl++;
    T.obls.push({
      id: "OBL-" + String(T.nObl).padStart(3, "0"),
      title: "New rulebook, first clause",
      clause: "demo clause 1.1",
      ent,
      act: "Not recorded yet",
      reg: { P: "US", U: "US", E: "EU", K: "UK" }[ent],
      fw,
      ver: "v1",
      eff: S.day,
      app: "unknown",
      why: null,
      by: null,
      next: null,
    });
    return yes(T);
  };
  /* PROPOSED helpers. The control owner supplies evidence; the dates must be sound; the old versions stay. */
  const addEvidence = (S, id, a) => {
    const c = S.ctls.find((x) => x.need.includes(id));
    if (!c) return no("not_found", "This evidence is not asked for.");
    if (a.by !== c.owner) return no("owner_required", "Only the control owner, " + PPL[c.owner] + ", can supply this. Nothing changed.");
    if (id === c.rep) return no("comes_with_retest", "This report comes from a passed retest. It cannot be supplied on its own.");
    if (!isDay(a.until) || a.until <= S.day) return no("invalid_date", "Enter an end date after " + fd(S.day) + ".");
    if (a.until > far(S.day)) return no("invalid_date", FAR(S.day));
    if (evState(c, id, S.day).s === "valid")
      return no("already_valid", "A valid version is already on file until " + fd(evState(c, id, S.day).until) + ".");
    const T = clone(S),
      d = T.ctls.find((x) => x.id === c.id);
    d.ev.push({ id, ver: nextVer(d, id), on: S.day, until: a.until });
    return yes(T);
  };
  /* Reference: the tester is not the owner; items checked at least 1; failed items between 0 and items checked; failed means at least one failed item. */
  const recordTest = (S, ctl, a) => {
    const c = S.ctls.find((x) => x.id === ctl);
    if (!c) return no("not_found", "This control is not available.");
    if (READ.includes(a.by) || !PPL[a.by]) return no("read_only", (PPL[a.by] || "This person") + " can only read. Nothing changed.");
    if (a.by === c.owner) return no("independence_required", PPL[a.by] + " owns this control, so cannot test it. Nothing changed.");
    if (S.cases.some((k) => k.ctl === ctl && k.st !== "closed"))
      return no("use_retest", "This control has an open case. Record the retest there.");
    if (c.test && c.test.res === "failed")
      return no("open_case_first", "The last test failed. Open a case and record the retest there. Nothing changed."); /* PROPOSED */
    if (!used(S, c, S.day))
      return no(
        "clause_excluded",
        c.obls[0] + " is excluded, so its control asks for nothing. K. Osei has to judge the scope again first. Nothing changed.",
      );
    const e = countErr(c, a.n, a.bad);
    if (e) return e;
    const T = clone(S);
    putTest(
      T.ctls.find((x) => x.id === ctl),
      { on: S.day, by: a.by, res: a.bad ? "failed" : "passed", n: a.n, bad: a.bad },
    );
    return yes(T);
  };
  /* Everything one reader may see. Use this for every list, count, search and history on the auditor view. null = show nothing. */
  const visible = (S, day, grant) => {
    const M = matrix(S, day, grant);
    if (!M) return null;
    const id = M.flatMap((r) => r.ctls.map((c) => c.id));
    return {
      obls: S.obls.filter((o) => grant.ents.includes(o.ent)),
      ctls: S.ctls.filter((c) => id.includes(c.id)),
      cases: S.cases.filter((k) => id.includes(k.ctl)),
      reqs: S.reqs.filter((q) => id.includes(q.ctl)),
      pastExc: S.pastExc.filter((x) => id.includes(x.ctl)),
    };
  };
  const revoke = (S, on) => {
    if (!isDay(on)) return no("invalid_date", "Enter a real date.");
    if (on > far(S.day)) return no("invalid_date", FAR(S.day));
    if (S.grant.revoked) return no("already_revoked", "This access already ends on " + fd(S.grant.revoked) + ".");
    const T = clone(S);
    T.grant.revoked = on;
    return yes(T);
  };
  return {
    PPL,
    ENT,
    EVN,
    START,
    ALL,
    clone,
    fp,
    isDay,
    fd,
    days,
    evState,
    answered,
    controlState,
    withCase,
    matrix,
    index,
    reqState,
    caseLate,
    counts,
    advance,
    openCase,
    step,
    approve,
    revise,
    scope,
    addFramework,
    addEvidence,
    recordTest,
    visible,
    revoke,
    partial,
    needT,
    used,
    reopens,
    exclBlock,
    excMax,
    cover,
    waits,
    closing,
  };
})();

const G = G1555,
  fd = G.fd,
  PP = G.PPL,
  MAX = "2027-06-29";
const add1 = (d) => new Date(Date.parse(d + "T00:00:00Z") + 864e5).toISOString().slice(0, 10),
  mx = (a, b) => (a > b ? a : b);
const pl_ = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  and_ = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const dot = (t) => (/[.?!]$/.test(t) ? t : t + ".");
const FWN = (f) => (/^FW-/.test(f) ? "Rulebook " + f.slice(3) + " (demo)" : f),
  REFR = (o) => FWN(o.fw) + " " + o.ver + ", " + o.clause;
const STW = {
  open: "Open, no limit yet",
  contained: "Limited for now",
  remediated: "Fix recorded",
  retested: "Retest passed, waiting to be closed",
  closed: "Closed",
};
const AMB = "var(--wa)",
  RED = "var(--bad)",
  BLU = "var(--prit)",
  GRY = "var(--mu)";
// people suggested for the independent steps; the rule itself only bars the control owner and readers
const RT = (o) => (o === "RL" ? "MH" : "TW"),
  CL = (o) => (o === "AO" ? "MH" : "AO");
const NXT = (k) =>
  ({
    open: ["contain", k.owner],
    contained: ["remediate", k.owner],
    remediated: ["retest", RT(k.owner)],
    retested: ["close", CL(k.owner)],
  })[k.st] || null;
const LIM = "No new service moves to this provider; failover is done by hand",
  DT = { contain: LIM, remediate: "The backup now includes the fifth service", close: "The retest passed and the new report is on file" };
const SW_ = (k, S) =>
  S && G.waits(S, k) ? "Waiting for a new retest" : k.st === "open" && rnd(k).rev ? "Reopened, no limit yet" : STW[k.st];
const rnd = (k) => {
  const i = k.ev.map((e) => e.k).lastIndexOf("policy_revised");
  return { rev: i >= 0 ? k.ev[i] : null, ev: k.ev.slice(i + 1) };
};
const SUG = {
  contained: ["2027-01-20", "2027-02-15"],
  remediated: ["2027-01-26", "2027-02-18"],
  retested: ["2027-01-28", "2027-02-19"],
  open: ["", "2027-02-11"],
};
const sugD = (k, day) => (k.id !== "CASE-031" ? day : mx(day, (SUG[k.st] || ["", ""])[rnd(k).rev && rnd(k).rev.rev === "r4" ? 1 : 0]));
const TN = { "CTL-012": "model challenge", "CTL-019": "recovery test", "CTL-021": "access review", "CTL-024": "change approval test" };
const REVN =
  "It covers the board cash section only. Whether that is enough for the committee memo RPT-0042 or a funding submission is an owner decision.";
const cnt = (t) => t.n + " checked, " + t.bad + " failed",
  tst = (t) => fd(t.on) + " by " + PP[t.by] + ", " + t.res + ", " + cnt(t),
  eff_ = (o) => fd(o.vf || o.eff);
const JUD = (o) =>
  (o.past || [])
    .map(
      (q) =>
        (q.app === "excluded" ? "Excluded" : "In scope") +
        " under " +
        q.ver +
        ", judged by " +
        PP[q.by] +
        (q.on ? " on " + fd(q.on) : "") +
        ", until " +
        fd(q.ended) +
        ". Reason: " +
        dot(q.why) +
        " Its next review was " +
        fd(q.next) +
        ".",
    )
    .join(" ");
const live = (c, day) => (c && c.exc && day < c.exc.until ? c.exc : null);
const openK = (S, c, day) => {
  const a = S.cases.filter((k) => k.ctl === c.id && k.st !== "closed" && k.opened <= day);
  return a.find((k) => !G.waits(S, k)) || a[0];
};
const GW = (g) => {
  const [a, b] = g.split(":");
  return (
    {
      evidence_missing: b + " missing",
      evidence_expired: b + " expired",
      test_not_done: "not tested yet",
      test_overdue: "test overdue",
      test_failed: "test failed",
      test_partial: "only " + b + " checked",
      exception_expired: "exception has ended",
      case_open: b + " still open",
    }[a] || a
  );
};
// what an exception was accepted for, from its stored keys
const KW = (key, c) => {
  const [a, b, v] = key.split(":"),
    T = [...(c.past || []), c.test];
  return (
    {
      evidence_missing: b + " missing",
      evidence_expired: b + " " + v + " expired",
      test: "no full test yet",
      test_failed: "test failed on " + fd((T[Number(b)] || {}).on),
      case_open: b + " open",
    }[a] || a
  );
};
const forT = (e, c) => "Accepted for: " + (e.for || []).map((z) => KW(z, c)).join(", ") + ".",
  gs = (a) => and_(a.map((q) => GW(q.g || q))),
  gn = (a) => gs(a).replace(/ still open/g, "");
// one sentence on cover, used by the headline and the case
const covS = (S, c, day) => {
  const v = G.cover(S, c, day),
    x = v.x;
  return !x
    ? (c.exc ? c.exc.id + " ended on " + fd(c.exc.until) + ". " : "") + "No exception covers the gap."
    : !v.no.length
      ? x.id + " accepts the gap only until " + fd(x.until) + "."
      : !v.yes.length
        ? x.id + " does not cover this gap. It was accepted for something else."
        : x.id + " covers only " + gn(v.yes) + ", until " + fd(x.until) + ". Not covered: " + gs(v.no) + ".";
};
const smallT = (c) =>
  c.test && c.test.res === "passed" && c.size && c.test.n < c.size && !G.partial(c)
    ? (c.past || []).filter((t) => t.res === "passed" && t.n >= c.size).pop()
    : null;
const stillO = (c, g) => (g.length ? "Open on " + c + ": " + g.map(GW).join(", ") + "." : "");
const RW = (r, o, S, day) => {
  const c = r.ctls[0],
    v =
      c &&
      G.cover(
        S,
        S.ctls.find((q) => q.id === c.id),
        day,
      ),
    x = v && v.yes.length ? v.x : null;
  return {
    evidence_complete: "Evidence complete",
    no_control: "No control yet",
    excluded: "Excluded, with a reason",
    applicability_open: "Applicability not settled",
    not_yet_effective: "Not started yet, from " + fd(o.eff),
    gap:
      c && c.state === "failed"
        ? "Test failed, not covered"
        : x
          ? "Has a gap, " + (v.no.length ? "partly " : "") + "covered by " + x.id
          : "Has a gap",
  }[r.status];
};
const RC = (r) => (r.status === "evidence_complete" ? BLU : r.status === "gap" ? (r.ctls[0].state === "failed" ? RED : AMB) : GRY);
const left = (d, day) => {
  const n = G.days(day, d);
  return n === 0 ? "Today" : pl_(n, "day") + " left";
};
const EVT = (k, e, fw, c) =>
  fd(e.on) +
  ", " +
  PP[e.by] +
  ": " +
  dot(
    {
      contain: "limited the harm. " + dot(e.limit) + (e.due ? " New deadline " + fd(e.due) : ""),
      remediate: "recorded the fix. " + e.note,
      retest: "retest " + e.res + ", " + cnt(e) + (e.res === "failed" ? ". A new fix is needed" : ""),
      close:
        "closed the case. " + dot(e.why) + (e.left && e.left.length ? " Still open then: " + e.left.map((z) => KW(z, c)).join(", ") : ""),
      policy_revised: fw + " " + e.rev + " came in and the case reopened. Every step is repeated",
    }[e.k],
  );
// every date that still needs someone, earliest first; one list feeds the table, the first figure and the headline
const DUE = (VW, day) => {
  const a = [];
  VW.reqs.forEach((r) => {
    const st = G.reqState(VW, r, day);
    if (st === "received") return;
    const c = VW.ctls.find((x) => x.id === r.ctl),
      cv = G.cover(VW, c, day),
      x = cv.yes.some((q) => q.g.split(":")[1] === r.ev) ? cv.x : null,
      rep = c.rep === r.ev,
      an = G.answered(VW, r, day);
    a.push({
      d: an ? an.until : r.due,
      n: 0,
      kind: "req",
      renew: !!an,
      ev: r.ev,
      id: r.id,
      ctl: r.ctl,
      b:
        "Evidence request " +
        r.id +
        ": " +
        G.EVN[r.ev].toLowerCase() +
        " (" +
        r.ev +
        ")" +
        (rep ? ". It comes only from a passed retest" : ""),
      c: r.to,
      w: PP[r.to],
      st:
        (an
          ? "Received " + fd(an.on) + ", evidence ended " + fd(an.until) + ", needs a new version"
          : st === "late"
            ? "Late since " + fd(add1(r.due))
            : st === "due_today"
              ? "Due today"
              : left(r.due, day)) + (x && st !== "open" ? ", covered by " + x.id : ""),
      late: st === "late",
      now: st === "due_today" || !!an,
    });
  });
  VW.ctls.forEach((c) => {
    const k = openK(VW, c, day),
      x = live(c, day),
      cv = G.cover(VW, c, day),
      cx = (g) => (cv.x && cv.yes.some((q) => q.g.startsWith(g)) ? ", covered by " + cv.x.id : "");
    if (G.needT(c) && !k)
      a.push({
        d: c.due,
        n: 1,
        kind: "test",
        id: c.id,
        ctl: c.id,
        b: "Test " + c.id + ": " + c.proc.charAt(0).toLowerCase() + c.proc.slice(1),
        c: "TW",
        w: PP.TW,
        st:
          day > c.due
            ? "Overdue since " + fd(add1(c.due)) + cx("test_")
            : day === c.due
              ? "Due today"
              : (c.test ? "Only " + c.test.n + " of " + c.size + " checked, " : "Not tested yet, ") + left(c.due, day),
        late: day > c.due,
        now: day === c.due,
      });
    if (c.test && c.test.res === "failed" && !k)
      a.push({
        d: c.test.on,
        n: 1,
        kind: "nocase",
        id: c.id,
        ctl: c.id,
        b: "Open a case for the failed test of " + c.id,
        c: c.owner,
        w: "Anyone who can record",
        st: "Test failed on " + fd(c.test.on) + ", no case yet" + cx("test_failed"),
        late: true,
      });
    if (c.exc)
      a.push({
        d: c.exc.until,
        n: 4,
        kind: "exc",
        id: c.exc.id,
        ctl: c.id,
        b:
          c.exc.id +
          " ends: " +
          (!cv.all.some((q) => q.g !== "exception_expired")
            ? c.id + " has no gap now"
            : x && !cv.yes.length
              ? "it covers nothing that is open now"
              : "the gap on " + c.id + " has to be gone before this day"),
        c: c.owner,
        w: PP[c.owner],
        st: x ? left(c.exc.until, day) : "Ended, still on the control",
        late: !x,
      });
    c.need.forEach((id) => {
      const e = G.evState(c, id, day);
      if (id === c.rep || VW.reqs.some((r) => r.ev === id && e.s !== "valid")) return;
      if (e.s === "valid" ? G.days(day, e.until) <= 90 : true)
        a.push({
          d: e.until || c.due,
          n: 3,
          kind: "ev",
          id,
          ctl: c.id,
          ev: e,
          b: "Renew " + G.EVN[id].toLowerCase() + " (" + id + " " + (e.ver || "") + ") for " + c.id,
          c: c.owner,
          w: PP[c.owner],
          st: e.s === "valid" ? "Valid now, " + left(e.until, day) : e.s === "expired" ? "Expired" : "Missing",
          late: e.s !== "valid",
        });
    });
  });
  VW.cases
    .filter((k) => k.st !== "closed")
    .forEach((k) => {
      const l = G.caseLate(k, day),
        wt = G.waits(VW, k),
        nx = NXT(wt || k);
      const nw = !k.due,
        rv = nw && rnd(k).rev.on;
      a.push({
        d: nw ? rv : k.due,
        n: nw ? 0.5 : 2,
        kind: "case",
        id: k.id,
        ctl: k.ctl,
        nw,
        b:
          "Finish " +
          k.id +
          ": " +
          (wt ? "close, after " + wt.id + " has a new passed retest" : "") +
          (wt
            ? ""
            : {
                contain: "limit the harm, fix, retest and close",
                remediate: "fix, retest and close",
                retest: "retest and close",
                close: "close",
              }[nx[0]]),
        c: nx[1],
        w: PP[nx[1]] + " next",
        st: nw
          ? "Reopened " + fd(rv) + ", needs a new deadline"
          : l
            ? "Late since " + fd(add1(k.due))
            : day === k.due
              ? "Due today"
              : SW_(k, VW).split(",")[0] + ", " + left(k.due, day),
        late: l,
        now: nw || day === k.due,
      });
    });
  const rv = VW.obls.filter((o) => o.next && day < o.next && G.days(day, o.next) <= 90);
  [...new Set(rv.map((o) => o.next))].forEach((d) => {
    const q = rv.filter((o) => o.next === d);
    a.push({
      d,
      n: 5,
      kind: "rev",
      id: and_(q.map((o) => o.id)),
      b: "Review the scope of " + and_(q.map((o) => o.id)) + " again",
      c: "KO",
      w: PP.KO,
      st: left(d, day),
    });
  });
  VW.obls
    .filter((o) => o.next && day >= o.next)
    .forEach((o) =>
      a.push({
        d: o.next,
        n: 5,
        kind: "rev",
        id: o.id,
        b: "Judge the scope of " + o.id + " again: no judgement is in force",
        c: "KO",
        w: PP.KO,
        st: "Review due since " + fd(o.next),
        late: true,
      }),
    );
  return a.sort((p, q) => (p.d < q.d ? -1 : p.d > q.d ? 1 : p.n - q.n));
};
// days on which something changes by itself
const LOOK = (S, VW, gr) => {
  const D0 = S.day,
    ds = new Set();
  VW.reqs.forEach((r) => ds.add(add1(r.due)));
  VW.ctls.forEach((c) => {
    if (G.needT(c)) ds.add(add1(c.due));
    if (c.exc) ds.add(c.exc.until);
    c.need.forEach((id) => {
      const e = G.evState(c, id, D0);
      if (e.s === "valid") ds.add(e.until);
    });
  });
  VW.cases.forEach((k) => {
    if (k.st !== "closed" && k.due) ds.add(add1(k.due));
  });
  VW.obls.forEach((o) => {
    if (o.next) ds.add(o.next);
    if (o.eff > D0) ds.add(o.eff);
  });
  return [...ds]
    .filter((d) => d > D0 && d <= "2027-06-30")
    .sort()
    .map((d) => {
      const y = new Date(Date.parse(d + "T00:00:00Z") - 864e5).toISOString().slice(0, 10),
        n = G.counts(S, d, gr);
      if (!n) return null;
      const w = [];
      const nl = VW.reqs.filter((r) => G.reqState(S, r, d) === "late" && G.reqState(S, r, y) !== "late").map((r) => r.id);
      const na = VW.reqs.filter((r) => G.reqState(S, r, d) === "renew" && G.reqState(S, r, y) !== "renew").map((r) => r.id);
      if (nl.length) w.push(and_(nl) + " late");
      if (na.length) w.push(and_(na) + (na.length === 1 ? " needs" : " need") + " a new version");
      const ov = VW.ctls.filter((c) => G.needT(c) && d > c.due && !(y > c.due)).map((c) => c.id);
      if (ov.length) w.push("test of " + and_(ov) + " overdue");
      VW.cases.filter((k) => G.caseLate(k, d) && !G.caseLate(k, y)).forEach((k) => w.push(k.id + " late"));
      VW.ctls.forEach((c) => {
        c.need.forEach((id) => {
          if (G.evState(c, id, d).s === "expired" && G.evState(c, id, y).s === "valid") w.push(id + " expires");
        });
        if (c.exc && live(c, y) && !live(c, d))
          w.push(
            c.exc.id +
              " ends" +
              (G.withCase(VW, c, d).state === "failed" && G.withCase(VW, c, y).state !== "failed"
                ? ", so " + c.obls[0] + " shows a failed test with nothing covering it"
                : ""),
          );
      });
      const rv = VW.obls.filter((o) => o.next === d);
      if (rv.length)
        w.push(
          "scope review due for " +
            and_(rv.map((o) => o.id)) +
            ", so " +
            pl_(rv.length, "it reads", "they read").replace(/^\d+ /, "") +
            " as not settled",
        );
      VW.obls.filter((o) => o.eff === d).forEach((o) => w.push(o.id + " starts"));
      if (!w.length) return null;
      const t = w.join("; ");
      const ns = VW.obls.filter((o) => o.next && d >= o.next).length;
      return {
        a: fd(d),
        b: ns ? (n.gap ? n.gap + ", and " : "") + pl_(ns, "clause") + " cannot be judged" : String(n.gap),
        c: n.expired + " expired, " + n.missing + " missing",
        d: String(n.late),
        e: String(n.exceptions),
        f: t.charAt(0).toUpperCase() + t.slice(1) + ".",
      };
    })
    .filter(Boolean);
};
const REG = () => {
  const S = G.START();
  S.obls.forEach((o) => {
    if (o.by) o.jv = o.ver;
  });
  return S;
};
// the path of the example, made with the same rules as the buttons
const PATH = (n) => {
  let S = REG();
  const q = [
    ["2027-01-20", { k: "remediate", by: "RL", note: DT.remediate }],
    ["2027-01-26", { k: "retest", by: "MH", n: 5, bad: 0 }],
    ["2027-01-28", { k: "close", by: "AO", why: DT.close }],
    ["2027-02-10", null],
  ];
  q.slice(0, n).forEach(([d, e]) => {
    S.day = d;
    S = (e ? G.step(S, "CASE-031", e) : G.revise(S, "POL-BCP", "r4", "AO")).S;
    if (!e) S.obls.find((o) => o.fw === "POL-BCP").vf = d;
  });
  return S;
};
const NOREG = () => Object.assign(REG(), { obls: [], ctls: [], cases: [], reqs: [], pastExc: [], nObl: 0, nCase: 0, nExc: 0 });
const F0 = () => ({
  tx: "",
  rn: "",
  rf: "",
  nd: "",
  dt: null,
  un: "",
  sn: "",
  sb: "",
  mt: "",
  cd: "",
  xw: "",
  xu: "",
  sa: "",
  sw: "",
  sx: "",
  co: "",
  rb: "FW-C",
  pv: null,
  pd: null,
  rv: null,
  err: {},
  mg: {},
});
const KV = (a) => a.map(([k, v]) => ({ k, v }));
const FAILT = "It did not save (simulated). Nothing changed and your entry is kept. Try again.";

const START = () =>
  Object.assign(
    {
      who: "AO",
      reg: REG(),
      cs: "CASE-031",
      op: "",
      fmk: "",
      scOn: false,
      rbOn: false,
      sc: "",
      pl: "POL-BCP",
      aud: "aud",
      lk: false,
      fail: false,
      log: [],
    },
    F0(),
  );

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }

  back(o, id) {
    return () => {
      {
        const z = this.state.reg,
          rk = z.grant.revoked,
          g = o.reg || START().reg,
          kp =
            rk && !g.grant.revoked
              ? { reg: Object.assign({}, g, { grant: Object.assign({}, g.grant, { revoked: rk <= z.day && rk > g.day ? g.day : rk }) }) }
              : null;
        this.setState(
          Object.assign(START(), o, kp, {
            tab: "primary",
            log: [{ t: "Loaded this tab’s example. The demo was reset first." + (kp ? " The auditor’s access stays removed." : "") }],
          }),
        );
      }
      setTimeout(() => {
        const e = this.root && this.root.querySelector('[id="' + id + '"]');
        if (e) e.focus();
      }, 120);
    };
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
    const R = s.reg,
      day = R.day,
      nm = PP[s.who],
      pr = s.who === "PR",
      ro = pr || s.who === "JP",
      gr = pr ? R.grant : G.ALL,
      VV = G.visible(R, day, gr),
      yes = !!VV,
      VW = Object.assign({ day }, VV || { obls: [], ctls: [], cases: [], reqs: [], pastExc: [] }),
      M = yes ? G.matrix(R, day, gr) : [];
    const LV = Object.assign(
      {},
      VW,
      ((C) => ({
        ctls: C,
        reqs: VW.reqs.filter((q) => C.some((c) => c.id === q.ctl)),
        cases: VW.cases.filter((q) => C.some((c) => c.id === q.ctl)),
      }))(VW.ctls.filter((c) => G.used(VW, c, day))),
    ); // without controls whose clauses are excluded
    const n0 = {
        rows: 0,
        inScope: 0,
        complete: 0,
        gap: 0,
        expired: 0,
        missing: 0,
        reqOpen: 0,
        dueToday: 0,
        late: 0,
        exceptions: 0,
        openCases: 0,
      },
      n = yes ? G.counts(R, day, gr) : n0,
      oby = (id) => VW.obls.find((o) => o.id === id),
      cby = (id) => VW.ctls.find((c) => c.id === id);
    const err = s.err || {},
      mg = s.mg || {};
    const bad = (f, t, id) => {
      set({ err: { [f]: t }, mg: {} });
      foc((id || f) + "1555");
    };
    const tell = (at, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc("m" + at + "1555");
    };
    const ed = (f) => (e) => set({ [f]: e.target.value, mg: {}, err: err[f] ? {} : err });
    // every record goes through here: a refusal or a failed save changes nothing but its message
    const rec = (at, r, F, logT, msg, o) => {
      if (!r.ok) {
        const f = F && F[r.code];
        if (f) bad(f, r.msg);
        else tell(at, r.msg);
        return;
      }
      if (s.fail) {
        tell(at, FAILT, { fail: false });
        return;
      }
      act(fd(r.S.day) + ", " + nm + ": " + logT, Object.assign({ reg: r.S, err: {}, mg: { at, t: msg } }, o || {}));
      foc("m" + at + "1555");
    };
    const swp = (w) => set(Object.assign(F0(), { who: w })),
      ask = (who, t, id) => ({
        no: true,
        may: false,
        t,
        b: "Continue as " + PP[who] + " (demo)",
        sw: () => {
          swp(who);
          foc(id + "1555");
        },
      }),
      NOA = { no: false, may: true, t: "", b: "", sw: () => {} };
    const dateBad = (d, f) => {
      if (!G.isDay(d)) {
        bad(f, "Enter a real date.");
        return true;
      }
      if (d < day) {
        bad(f, "Enter " + fd(day) + " or later. The date in this demo only moves forward.");
        return true;
      }
      if (d > MAX) {
        bad(f, "Enter a date up to " + fd(MAX) + ". This demo stops there, because every scope review is due the next day.");
        return true;
      }
      return false;
    };
    // ---- the case
    const k = VW.cases.find((x) => x.id === s.cs) || VW.cases[VW.cases.length - 1] || null,
      kc = k && cby(k.ctl),
      ko = kc && oby(kc.obls[0]),
      nx = k && NXT(k),
      rd = k ? rnd(k) : { rev: null, ev: [] },
      kx = kc && live(kc, day),
      dt = k ? (s.dt === null ? sugD(k, day) : s.dt) : "";
    const SI = { open: 0, contained: 1, remediated: 2, retested: 3, closed: 4 },
      SN = ["contain", "remediate", "retest", "close"],
      lastOf = (q) => rd.ev.filter((e) => e.k === q).pop();
    const failR = k && k.st === "contained" && rd.ev.length && rd.ev[rd.ev.length - 1].k === "retest" ? rd.ev[rd.ev.length - 1] : null;
    const lateK = k && G.caseLate(k, day),
      wt = k && G.waits(VW, k),
      covT = kc ? covS(R, kc, day) : "",
      kg = kc ? G.withCase(R, kc, day).gaps : [],
      cd_ = G.isDay(dt) ? dt : day,
      kz = k && k.st !== "closed" ? G.closing(R, k.id, cd_) : null,
      kzl = kz ? kz.all.filter((q) => q.g !== "exception_expired") : [],
      kzT = !kz
        ? ""
        : (!kc.exc
            ? ""
            : !kz.x
              ? kz.yes.length
                ? ""
                : kc.exc.id + " ends on " + fd(kc.exc.until) + ", before or on the closing date. "
              : kz.yes.length
                ? kz.x.id + " stays, because it still covers " + gn(kz.yes) + ". "
                : "Closing also ends " + kz.x.id + ". ") + (kzl.length ? "Closing leaves " + gs(kzl) + "." : "Closing ends the gap.");
    const kEv = k && k.ev.length ? k.ev[k.ev.length - 1] : null,
      kL = (kEv && kEv.left) || [],
      kgk = kc ? G.cover(R, kc, day).all.map((q) => q.key) : [],
      nj = ko && ko.next && day >= ko.next ? " No judgement is in force for " + ko.id + "." : "";
    const csH = !k
      ? ""
      : k.st === "closed"
        ? k.id +
          " is closed." +
          (kg.length
            ? " " +
              kc.id +
              (kL.some((z) => kgk.includes(z)) ? " still has a gap: " : kL.length ? " has a gap: " : " has a gap again: ") +
              kg.map(GW).join(", ") +
              "."
            : " " + kc.id + " has no gap.") +
          nj
        : (rd.rev ? ko.fw + " " + rd.rev.rev + " reopened " + k.id + ". " : failR ? "The retest on " + fd(failR.on) + " failed. " : "") +
          (wt
            ? k.id +
              " cannot be closed yet: the latest test of " +
              kc.id +
              " failed on " +
              fd(kc.test.on) +
              ". " +
              wt.id +
              " needs a new passed retest first"
            : "Next: " +
              PP[nx[1]] +
              " " +
              {
                contain: "limits the harm",
                remediate: failR ? "records a new fix" : "records the fix",
                retest: "retests the fix",
                close: "closes the case",
              }[nx[0]]) +
          ". " +
          (!k.due ? "It needs a new deadline." : lateK ? "The deadline was " + fd(k.due) + "." : "Deadline " + fd(k.due) + ".") +
          " " +
          covT;
    const dry = (q, w) =>
        k ? G.advance(k, { k: q, on: mx(day, k.opened), by: w, limit: "x", note: "x", why: "x", res: "passed" }) : { ok: true },
      barred = (q) => {
        const r = dry(q, s.who);
        return !r.ok && ["read_only", "owner_required", "independence_required"].includes(r.code);
      };
    const stepGo = () => {
      const q = nx[0];
      if (wt) {
        tell("case", G.step(R, k.id, { k: "close", by: s.who, why: "x" }).msg);
        return;
      }
      if (barred(q)) {
        tell("case", dry(q, s.who).msg.replace(" Nothing changed.", "") + " " + PP[nx[1]] + " can. Nothing changed.");
        return;
      }
      if (q !== "retest" && !s.tx.trim()) {
        bad(
          "tx",
          { contain: "Say what is limited while the case is open.", remediate: "Say what was fixed.", close: "Give a reason for closing." }[
            q
          ],
        );
        return;
      }
      if (q !== "retest" && s.tx.trim().length > 500) {
        bad("tx", "Use 500 characters or fewer.");
        return;
      }
      if (dateBad(dt, "dt")) return;
      const T = Object.assign(G.clone(R), { day: dt }),
        tx = s.tx.trim(),
        r = G.step(T, k.id, { k: q, by: s.who, limit: tx, note: tx, why: tx, n: num(s.rn), bad: num(s.rf), due: s.nd }),
        rc_ = r.ok && r.S.ctls.find((c) => c.id === kc.id),
        re = r.ok && q === "retest" ? rc_.test.res : "",
        cv = r.ok && G.cover(r.S, rc_, dt),
        af = r.ok && q === "retest" && re === "passed" ? G.closing(r.S, k.id, dt).all.filter((z) => z.g !== "exception_expired") : [];
      const w = {
        contain: "The harm is limited. " + PP[k.owner] + " records the fix next.",
        remediate: "The fix is recorded. " + PP[RT(k.owner)] + " retests it next. The gap has not changed.",
        retest:
          re === "failed"
            ? "The retest failed. " +
              PP[k.owner] +
              " needs to record a new fix. No new report was added." +
              (cv && cv.x ? " " + cv.x.id + " was accepted before this failure and does not cover it." : "")
            : "The retest passed." +
              (kc.rep ? " A new recovery test report is on file." : "") +
              " The gap stays until someone other than " +
              PP[k.owner] +
              " closes the case." +
              (af.length ? " Closing then leaves " + gs(af) + "." : ""),
        close: !r.ok
          ? ""
          : k.id +
            " is closed." +
            (rc_.exc
              ? ""
              : live(kc, dt)
                ? " " + kc.exc.id + " ended with it."
                : kc.exc
                  ? " " + kc.exc.id + " had already ended on " + fd(kc.exc.until) + "."
                  : "") +
            (cv.all.length
              ? " " +
                kc.id +
                " still has a gap: " +
                gs(cv.all) +
                ". " +
                (cv.x && cv.yes.length ? cv.x.id + " stays. " : "") +
                covS(r.S, rc_, dt)
              : ""),
      }[q];
      rec(
        "case",
        r,
        { sample_invalid: "rn", failed_items_invalid: "rf", deadline_required: "nd" },
        {
          contain: "limited " + k.id + ". " + dot(tx) + (k.due ? "" : " New deadline " + fd(s.nd) + "."),
          remediate: "recorded a fix on " + k.id + ". " + dot(tx),
          retest: "retest of " + k.id + " " + re + ", " + s.rn.trim() + " checked, " + s.rf.trim() + " failed.",
          close: "closed " + k.id + ". " + dot(tx),
        }[q],
        w + (dt !== day ? " The demo date is now " + fd(dt) + "." : ""),
        { tx: "", rn: "", rf: "", nd: "", dt: null },
      );
    };
    // ---- register groups; one status decides the group
    const row_ = (r) => ({ r, o: oby(r.id) }),
      ins = M.filter((r) => !["excluded", "applicability_open"].includes(r.status)).map(row_),
      uns = M.filter((r) => r.status === "applicability_open").map(row_),
      exs = M.filter((r) => r.status === "excluded").map(row_);
    const evL = (c) =>
      c.need.map((id) => {
        const e = G.evState(c, id, day),
          old = c.ev.filter((x) => x.id === id && x.on <= day && x.ver !== e.ver).map((x) => x.ver);
        return [
          id,
          G.EVN[id] +
            ": " +
            (e.s === "missing"
              ? "missing"
              : (e.s === "valid" ? "on file, " : "expired, ") +
                e.ver +
                ", collected " +
                fd(e.on) +
                ", " +
                (e.s === "valid" ? "ends " : "ended ") +
                fd(e.until) +
                (old.length ? ". Earlier: " + and_(old) : "")),
        ];
      });
    const validN = (c) => c.need.filter((id) => G.evState(c, id, day).s === "valid").length,
      testT = (c) =>
        c.test
          ? (G.partial(c) ? "Partial " : c.test.res === "passed" ? "Passed " : "Failed ") +
            fd(c.test.on) +
            " by " +
            PP[c.test.by] +
            ", " +
            (G.partial(c)
              ? c.test.n + " of " + c.size + " checked, " + c.test.bad + " failed"
              : cnt(c.test) +
                (smallT(c)
                  ? ". This covers " + c.test.n + " of " + c.size + "; the full test of " + fd(smallT(c).on) + " still counts"
                  : ""))
          : day > c.due
            ? "Overdue, was due " + fd(c.due)
            : "Not tested yet, due " + fd(c.due);
    const rejudge = (o) => !!o.by && o.jv && o.jv !== o.ver,
      jn = (o) =>
        rejudge(o) ? o.by && PP[o.by] + " judged the scope under " + o.jv + ". The scope has not been judged again for " + o.ver + "." : "";
    const op = ins.find((x) => x.o.id === s.op),
      oc = op && VW.ctls.find((c) => c.obls.includes(op.o.id)),
      ow = oc && PP[oc.owner],
      og = oc ? G.withCase(R, oc, day).gaps : [],
      ok_ = oc && openK(VW, oc, day);
    const evN = oc && oc.need.find((id) => id !== oc.rep && G.evState(oc, id, day).s !== "valid"),
      ended = oc && oc.exc && !live(oc, day),
      fmL = !oc
        ? []
        : [
            evN && ["ev", "Evidence " + evN],
            !ok_ && !(oc.test && oc.test.res === "failed") && ["test", "A test"],
            oc.test && oc.test.res === "failed" && !ok_ && ["case", "A case"],
            og.filter((x) => x !== "exception_expired").length && G.cover(R, oc, day).no.length && ["exc", "An exception"],
            ended && ["off", "The ended exception"],
          ].filter(Boolean),
      fmK = (fmL.find((x) => x[0] === s.fmk) || fmL[0] || [""])[0];
    const apv = (c) => (c.owner === "AO" ? "KO" : "AO"),
      canX = (c) => ["AO", "KO"].includes(s.who) && s.who !== c.owner;
    const ctlGo = (o) => set(Object.assign({ mg: {}, err: {}, un: "", sn: "", sb: "", mt: "", cd: "", xw: "", xu: "" }, o));
    const num = (t) => (/^\s*\d{1,6}\s*$/.test(t) ? Number(t) : NaN);
    // ---- scope
    const wtS = VW.obls.filter((o) => uns.some((x) => x.o.id === o.id) || rejudge(o)),
      toS = [...wtS, ...VW.obls.filter((o) => !wtS.includes(o))],
      so = toS.find((o) => o.id === s.sc) || null,
      scB = so ? G.exclBlock(R, so.id) : "";
    // ---- policy
    const po = VW.obls.find((o) => o.fw === s.pl),
      pcs = G.reopens(R, s.pl),
      pex = po && G.matrix(R, day, G.ALL).some((x) => x.id === po.id && x.status === "excluded"),
      pv = s.pv === null ? (po ? "r" + (Number(po.ver.slice(1)) + 1) : "") : s.pv,
      c31 = VW.cases.find((x) => x.id === "CASE-031"),
      pd = s.pd === null ? (s.pl === "POL-BCP" && c31 && c31.st === "closed" ? mx(day, "2027-02-10") : day) : s.pd;
    // ---- matrix preview
    const au = pr ? "aud" : s.aud,
      vday = au === "after" && R.grant.revoked ? mx(day, R.grant.revoked) : day,
      ag = au === "full" ? G.ALL : R.grant,
      AV = G.visible(R, vday, ag),
      AM = AV && G.matrix(R, vday, ag),
      AI = AV && G.index(R, vday, ag);
    const rvk = R.grant.revoked,
      rv = s.rv === null ? add1(day) : s.rv;
    const D = yes ? DUE(LV, day) : [],
      L = yes && s.lk ? LOOK(R, LV, gr) : [],
      D1 = D[0],
      lateN = D.filter((x) => x.late).length;
    // the headline follows the state of a control, not one named case: first the recovery test, then any other open case or failed test
    const fl = (c) => !!c.test && c.test.res === "failed",
      c019 = LV.ctls.find((c) => c.id === "CTL-019"),
      ld =
        c019 && (fl(c019) || openK(LV, c019, day))
          ? c019
          : ((x) => x && cby(x.ctl))(D.find((x) => ["case", "nocase"].includes(x.kind))) || null,
      lk_ = ld && openK(LV, ld, day);
    const oth = D.filter(
      (x) =>
        !(ld && x.ctl === ld.id && !(x.kind === "case" && x.id !== (lk_ && lk_.id))) &&
        (["req", "test", "nocase", "case"].includes(x.kind) || x.late) &&
        !(!ld && x === D1 && (x.renew || !["req", "test"].includes(x.kind))),
    );
    const grp = (w, a) => {
      const rq = a.filter((x) => x.kind === "req"),
        ts = a.filter((x) => x.kind === "test"),
        q = [...rq, ...ts].map((x) => x.d).sort();
      return q.length
        ? w +
            and_(
              [rq.length ? pl_(rq.length, (ld ? "other " : "") + "evidence request") : "", ts.length ? pl_(ts.length, "test") : ""].filter(
                Boolean,
              ),
            ) +
            ", due " +
            (q[0] !== q[q.length - 1] ? "from " + fd(q[0]) + " to " : a[0].late ? "by " : "") +
            fd(q[q.length - 1]) +
            "."
        : "";
    };
    const othT = [
      ...oth.map((x) => {
        if (x.renew) return x.id + " needs a new version: " + x.ev + " ended on " + fd(x.d) + ".";
        if (x.kind === "nocase") {
          const c = cby(x.ctl),
            v = G.cover(R, c, day),
            e = v.x,
            ey = e && v.yes.some((q) => q.g === "test_failed");
          return (
            "The " +
            TN[c.id] +
            " (" +
            c.id +
            ") failed on " +
            fd(c.test.on) +
            ", " +
            c.test.bad +
            " of " +
            c.test.n +
            ", and has no case yet" +
            (ey ? ". " + e.id + " covers it." : e ? ". " + e.id + " was accepted before this test failed and does not cover it." : ".")
          );
        }
        if (x.kind === "case")
          return x.nw
            ? x.id + " was reopened and needs a new deadline."
            : x.id + (x.late ? " is late: its deadline was " : " is also open, deadline ") + fd(x.d) + ".";
        if (x.kind === "ev") return x.id + (x.ev.s === "expired" ? " expired on " + fd(x.d) + "." : " is missing.");
        if (x.kind === "rev")
          return (
            "No judgement is in force for " +
            x.id +
            ": its review was due on " +
            fd(x.d) +
            ", and its record opens again once K. Osei has judged it."
          );
        if (x.kind === "exc") return x.id + " has ended and is still on " + x.ctl + ".";
        return "";
      }),
      grp(
        "Late now: ",
        oth.filter((x) => x.late),
      ),
      grp(
        "Also open: ",
        oth.filter((x) => !x.late && !x.renew),
      ),
      ld && (D1.ctl !== ld.id || (D1.kind === "ev" && !D1.late)) && !(D1.kind === "rev" && D1.late)
        ? "The earliest date listed, " +
          fd(D1.d) +
          ", " +
          (D1.kind === "rev" ? "is the next scope review of " : "belongs to ") +
          D1.id +
          "."
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    let hT, hP;
    if (!VW.obls.length) {
      hT = "Nothing yet. No clause has been listed.";
      hP =
        "No reviewed scope of activities and countries exists. Nothing is added by default. K. Osei has to judge each clause after a rulebook is added for one company.";
    } else if (ld) {
      const x = lk_,
        nm_ = TN[ld.id],
        t = ld.test,
        o = oby(ld.obls[0]),
        lv = G.cover(R, ld, day),
        lr = (g) => {
          const id = g.split(":")[1],
            q = /^evidence/.test(g) && D.find((z) => z.kind === "req" && (z.late || z.renew) && z.b.includes("(" + id + ")"));
          return (
            GW(g) +
            (q
              ? " (" +
                q.id +
                " " +
                (/^Late/.test(q.st)
                  ? q.st
                      .split(", cov")[0]
                      .toLowerCase()
                      .replace(/ ([a-z])([a-z]{2}) (?=\d{4})/, (m, a, b) => " " + a.toUpperCase() + b + " ")
                  : "needs a new version") +
                ")"
              : "")
          );
        },
        rv_ = x && rnd(x).rev,
        e = ld.rep && G.evState(ld, ld.rep, day);
      if (!x) hT = "The " + nm_ + " failed and has no case yet. Open one and give it a deadline.";
      else {
        const q = NXT(x)[0],
          st = {
            contain: PP[x.owner] + " limits the harm and records a fix, ",
            remediate: PP[x.owner] + " records a fix, ",
            retest: "",
            close: "",
          }[q];
        hT =
          (rv_
            ? "The new policy version reopened the " + nm_.replace(" ", "-") + " case: "
            : fl(ld) && D1.ctl === ld.id && !oth.some((z) => z.late)
              ? "The failed " + nm_ + " comes first: "
              : "The " + nm_.replace(" ", "-") + " gap is still open: ") +
          st +
          (q === "close" ? "" : PP[RT(x.owner)] + " retests it and ") +
          PP[CL(x.owner)] +
          " closes " +
          x.id +
          (!x.due
            ? ". It needs a new deadline."
            : G.caseLate(x, day)
              ? ". It is late: the deadline was " + fd(x.due) + "."
              : " by " + fd(x.due) + ".");
      }
      hP =
        (rv_ ? o.fw + " " + rv_.rev + " reopened the case on " + fd(rv_.on) + ", so every step is repeated. " : "") +
        (!fl(ld) && x && x.st === "retested"
          ? ((l) =>
              "The retest passed on " +
              fd(t.on) +
              (l.length ? ". Closing " + x.id + " leaves " + and_(l.map(lr)) + ". " : ", but the gap stays until the case is closed. "))(
              lv.all.map((q) => q.g).filter((g) => g !== "exception_expired" && g !== "case_open:" + x.id),
            )
          : ((l) =>
              (fl(ld)
                ? "The test on " +
                  fd(t.on) +
                  " failed: " +
                  t.bad +
                  " of " +
                  t.n +
                  (ld.id === "CTL-019" ? " services " + (t.bad === 1 ? "was" : "were") + " not restored" : " items did not pass") +
                  (e && e.s === "expired" ? ", and the last good report ended on " + fd(e.until) : "") +
                  ". "
                : rv_
                  ? ""
                  : "The last test on " + fd(t.on) + " passed, but " + x.id + " still has to be finished. ") +
              (l.length ? "Also open on " + ld.id + ": " + and_(l.map(lr)) + ". " : ""))(
              lv.all
                .map((q) => q.g)
                .filter(
                  (g) =>
                    !["exception_expired", "test_failed"].includes(g) &&
                    !(x && g === "case_open:" + x.id) &&
                    !(fl(ld) && e && e.s === "expired" && g === "evidence_expired:" + ld.rep),
                ),
            )) +
        covS(R, ld, day) +
        " " +
        othT;
    } else if (D1) {
      const kc_ = c019 && !G.withCase(R, c019, day).gaps.length && LV.cases.filter((x) => x.ctl === "CTL-019" && x.st === "closed").pop();
      hT = D1.renew
        ? D1.id + " needs a new version: " + D1.ev + " ended on " + fd(D1.d) + "."
        : (lateN ? pl_(lateN, "thing") + (lateN === 1 ? " is" : " are") + " late. The first: " : "Next, by " + fd(D1.d) + ": ") +
          (/^[A-Z][a-z]/.test(D1.b) ? D1.b.charAt(0).toLowerCase() + D1.b.slice(1) : D1.b) +
          ".";
      hP =
        (D1.kind === "exc" ? "" : "Who: " + D1.w + ". ") +
        (kc_ ? kc_.id + " is closed and CTL-019 has no gap, so the recovery-test gap has ended. " : "") +
        othT;
    } else {
      hT = "Nothing is waiting for a date.";
      hP = "No request, test, case or exception is open.";
    }
    const nvl = LV.ctls.flatMap((c) => c.need.map((id) => [id, G.evState(c, id, day).s])).filter((x) => x[1] !== "valid"),
      rqD = D.filter((x) => x.kind === "req"),
      xl = LV.ctls.filter((c) => live(c, day));
    const tcase = VW.cases.find((x) => x.ctl === "CTL-019" && ["open", "contained", "remediated"].includes(x.st));
    const PN = "None in " + G.ENT.P + ".";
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
        is: m((k) => s.tab === k && (k === "primary" || yes)),
        noT: !yes && s.tab !== "primary",
        noH: "You cannot open this register",
        noP_: "P. Renner (demo), auditor, no longer has access. Nothing is shown, not even a count. Ask A. Okafor, who owns the project.",
        h1N: yes ? ": Northwind Analytics (demo)" : "",
        hdP: yes && !["denied", "loading"].includes(s.tab),
        ok: yes,
        den: !yes,
        undeny: () => {
          swp("AO");
          foc("hd1555");
        },
        canA: !pr && yes,
        canL: !pr,
        today: fd(day),
        err,
        k1l: !D1 ? "Next date" : D1.d < day ? "First date, already past" : "Next date",
        k1: D1 ? fd(D1.d) + (D1.d === day ? ", today" : "") : "None",
        k1s: D1
          ? D1.nw
            ? D1.id + " reopened, needs a new deadline"
            : D1.kind === "nocase"
              ? "Failed test of " + D1.id + ", no case yet"
              : (D1.kind === "rev"
                  ? "Scope review"
                  : D1.kind === "req"
                    ? D1.b.replace(/^Evidence request (\S+): (.)(.*?) \(.*$/, (m, a, c, t) => c.toUpperCase() + t + " (" + a + ")")
                    : (D1.kind === "test" ? "Test " : D1.kind === "exc" ? "End of " : "") + D1.id) +
                ", " +
                D1.w
          : "Nothing is waiting",
        k2: String(n.reqOpen),
        k2s: n.reqOpen
          ? [
              n.late ? n.late + " late" : "",
              n.dueToday ? n.dueToday + " due today" : "",
              n.renew ? n.renew + (n.renew === 1 ? " needs" : " need") + " a new version" : "",
              ((x) => (x.length ? x.length + " by " + fd(x[x.length - 1].d) : ""))(rqD.filter((x) => !x.late && !x.now)),
            ]
              .filter(Boolean)
              .join(", ")
          : "None is waiting",
        k3:
          n.expired || n.missing
            ? [n.expired ? n.expired + " expired" : "", n.missing ? n.missing + " missing" : ""].filter(Boolean).join(", ")
            : "None",
        k3s: nvl.length
          ? nvl.map((x) => x[0]).join(", ")
          : VW.ctls.length
            ? "Every item asked for is valid"
            : "No evidence is asked for yet",
        k4: String(n.exceptions),
        k4s: xl.length ? xl.map((c) => c.exc.id + " ends " + fd(c.exc.until)).join(", ") : "No gap is covered",
        hT,
        hP,
        dueY: D.length > 0,
        due: D.map((x) => ({ a: fd(x.d), b: x.b, c: x.w, d: x.st, col: x.late ? RED : x.now ? AMB : "var(--tx)" })),
        lkY: VW.obls.length > 0,
        lkT: s.lk ? "on" : "off",
        lkP: s.lk ? "true" : "false",
        lkO: s.lk,
        lkF: () => set({ lk: !s.lk }),
        look: L,
        csY: !!k,
        csT: k ? k.id + ": " + (k.ctl === "CTL-019" ? "how the recovery-test gap ends" : ko.title.toLowerCase()) : "",
        csM: VW.cases.length > 1,
        css: VW.cases
          .slice()
          .reverse()
          .map((x) =>
            ch(x === k, x.id + ", " + SW_(x, VW).split(",")[0].toLowerCase(), () =>
              set({ cs: x.id, tx: "", rn: "", rf: "", nd: "", dt: null, err: {}, mg: {} }),
            ),
          ),
        csH,
        trk: !k
          ? []
          : [
              {
                a: rd.rev ? "Policy " + rd.rev.rev : "Case opened",
                b: fd(rd.rev ? rd.rev.on : k.opened),
                c: rd.rev ? "Case reopened" : "After a failed test",
                bd: BLU,
              },
              ...SN.map((q, i) => {
                const e = lastOf(q),
                  dn = i < SI[k.st],
                  isN = i === SI[k.st];
                return {
                  a: ["Harm limited", "Fix", "Retest by someone else", "Closed by someone else"][i],
                  b: dn && e ? fd(e.on) : isN ? (wt ? "Waiting" : "Next") : "Not yet",
                  c: dn && e ? PP[e.by] : isN ? (wt ? "For " + wt.id : PP[nx[1]]) : failR && i === 2 ? "Last one failed" : "\u2013",
                  bd: dn ? BLU : isN ? AMB : "var(--control-border)",
                };
              }),
            ],
        stY: !!k && !!nx && !pr,
        stH: nx
          ? { contain: "Limit the harm", remediate: "Record the fix", retest: "Record the independent retest", close: "Close the case" }[
              nx[0]
            ]
          : "",
        stP: nx
          ? {
              contain:
                "Say what must not happen while the case is open." +
                (k.due ? "" : " The earlier deadline passed while the case was closed, so set a new one."),
              remediate: "This does not end the gap. It lets someone else retest.",
              retest:
                (kc.size
                  ? "A pass needs all " + kc.size + " " + kc.unit + " checked and none failed. It"
                  : "It passes when no item failed. That") +
                (kc.rep ? " adds a new recovery test report, valid for one year, and" : "") +
                " lets the case be closed. Any failed item sends it back for a new fix.",
              close: wt
                ? "Not possible yet. The retest of this case passed, but the latest test of " +
                  kc.id +
                  " failed on " +
                  fd(kc.test.on) +
                  ". Close this case after a new passed retest on " +
                  wt.id +
                  "."
                : "The retest passed. " + kzT,
            }[nx[0]]
          : "",
        aC:
          wt && wt !== k && !pr
            ? (([q, w]) => ({
                no: true,
                may: false,
                t:
                  "Next is " +
                  wt.id +
                  ": " +
                  PP[w] +
                  " " +
                  { contain: "limits the harm", remediate: "records the fix", retest: "retests the fix" }[q] +
                  ".",
                b: "Go to " + wt.id + (s.who === w ? "" : " as " + PP[w] + " (demo)"),
                sw: () => {
                  set(Object.assign(F0(), { who: w, cs: wt.id }));
                  foc((q === "retest" ? "rn" : "tx") + "1555");
                },
              }))(NXT(wt))
            : nx && !wt && barred(nx[0])
              ? ask(
                  nx[1],
                  {
                    contain: "Only " + PP[k.owner] + ", the control owner, can record this.",
                    remediate: "Only " + PP[k.owner] + ", the control owner, can record this.",
                    retest: PP[RT(k.owner)] + " does this in the example. " + PP[k.owner] + " made the fix, so cannot.",
                    close: PP[CL(k.owner)] + " does this in the example. " + PP[k.owner] + " made the fix, so cannot.",
                  }[nx[0]] +
                    " You are viewing as " +
                    nm +
                    ".",
                  nx[0] === "retest" ? "rn" : "tx",
                )
              : NOA,
        stX: !!nx && !wt && !barred(nx[0]) && nx[0] !== "retest",
        stR: !!nx && !barred(nx[0]) && nx[0] === "retest",
        stD: !!nx && !wt && !barred(nx[0]),
        stL: nx
          ? { contain: "What is limited while the case is open?", remediate: "What was fixed?", close: "Why can it be closed?" }[nx[0]] ||
            ""
          : "",
        tx: s.tx,
        setTx: ed("tx"),
        rn: s.rn,
        setRn: ed("rn"),
        rf: s.rf,
        setRf: ed("rf"),
        stN: !!nx && !barred(nx[0]) && nx[0] === "contain" && !k.due,
        nd: s.nd,
        setNd: ed("nd"),
        dw: Object.fromEntries(
          Object.entries({ dt, nd: s.nd, un: s.un, cd: s.cd, xu: s.xu, sx: s.sx, pd, rv }).map(([a, v]) => [
            a,
            G.isDay(v) ? fd(v) : v ? "Not a real date" : "No date yet",
          ]),
        ),
        dt,
        setDt: ed("dt"),
        stB: nx
          ? { contain: "Record the limit", remediate: "Record the fix", retest: "Record the retest", close: "Close " + k.id }[nx[0]]
          : "",
        stGo: stepGo,
        dmY: !!k && k.id === "CASE-031" && !!nx && !wt && nx[0] !== "retest" && !barred(nx[0]) && !s.tx.trim(),
        dmGo: () => {
          set({
            tx: rd.rev && nx[0] === "remediate" ? "The recovery plan now follows " + rd.rev.rev : DT[nx[0]],
            mg: {},
            err: err.tx ? {} : err,
          });
          foc("tx1555");
        },
        mCase: mg.at === "case" ? mg.t : "",
        csN: k && k.st === "closed" ? "Every step is done. Only a new version of " + ko.fw + " reopens this case." : "",
        hist: !k
          ? []
          : [
              {
                t:
                  fd(k.opened) +
                  (k.by ? ", " + PP[k.by] : "") +
                  ": case opened after a failed test" +
                  (k.from ? (k.from.on === k.opened ? "" : " on " + fd(k.from.on)) + " by " + PP[k.from.by] + ", " + cnt(k.from) : "") +
                  ".",
              },
              ...k.ev.map((e) => ({ t: EVT(k, e, ko.fw, kc) })),
            ],
        csD: !k
          ? []
          : [
              ["Clause", ko.id + " " + ko.title],
              ["Control", kc.id + ", owner " + PP[k.owner]],
              ["How serious", k.mat.charAt(0).toUpperCase() + k.mat.slice(1)],
              [
                "Deadline",
                !k.due
                  ? "None yet, set it with the limit"
                  : fd(k.due) + (k.st === "closed" ? "" : lateK ? ", passed" : ", " + left(k.due, day).toLowerCase()),
              ],
              ...(k.old || []).map((q) => ["Earlier deadline", fd(q.due) + ", the case had closed on " + fd(q.closed)]),
              [
                "Interim limit",
                ((e) => (e ? e.limit + (k.st === "closed" ? " (ended when the case closed)" : "") : "None yet since the case reopened"))(
                  lastOf("contain"),
                ),
              ],
              ["Exception", kx ? kx.id + ", ends " + fd(kx.until) + ". " + forT(kx, kc) : "None now"],
              ["Policy version", ko.fw + " " + k.pol],
              ...(k.ctl === "CTL-012" ? [["Not affected", "The committee review REV-0131 stays as it is. " + REVN]] : []),
            ].map(([a, v]) => ({ k: a, v: a === "Interim limit" && !rd.rev && !lastOf("contain") ? "None yet" : v })),
        nIn: pl_(ins.length, "clause"),
        inP: !ins.length
          ? pr
            ? PN
            : "No clause is in scope yet."
          : ((a) => and_(a.filter(Boolean)))([
              n.complete ? n.complete + " with complete evidence" : "",
              n.gap ? n.gap + " with a gap" : "",
              n.noControl ? n.noControl + " without a control" : "",
              n.future ? n.future + " not started yet" : "",
            ]) +
            ". Open one to see its record" +
            (pr ? "." : " and act on it."),
        ins: ins.map((x, i) => {
          const o = x.o,
            c = VW.ctls.find((q) => q.obls.includes(o.id));
          return Object.assign(ex(o.id, s.op, "o" + i + "1555"), {
            t: o.id + " " + o.title,
            s: c
              ? c.id +
                ", " +
                PP[c.owner] +
                ". " +
                validN(c) +
                " of " +
                pl_(c.need.length, "item") +
                " valid. " +
                (c.test
                  ? G.partial(c)
                    ? "Partial test, " + c.test.n + " of " + c.size + ", " + fd(c.test.on)
                    : "Test " + c.test.res + " " + fd(c.test.on)
                  : day > c.due
                    ? "Test overdue"
                    : "Not tested yet") +
                "."
              : "No control yet, so nothing is tested.",
            st: RW(x.r, o, VW, day),
            col: RC(x.r),
            tog: () => ctlGo({ op: s.op === o.id ? "" : o.id, fmk: "" }),
            jn: jn(o),
            d: KV([
              ["Company", G.ENT[o.ent]],
              ["Activity, region", o.act + ", " + o.reg],
              ["Reference", REFR(o) + ", in force from " + eff_(o)],
              ["Why it applies", o.why],
              ["Scope judged by", PP[o.by] + (o.on ? " on " + fd(o.on) : "") + ", next review " + fd(o.next)],
              ...(o.past && o.past.length ? [["Earlier judgement", JUD(o)]] : []),
              ...(c
                ? [
                    ["Control owner", PP[c.owner]],
                    ["What is tested", c.proc],
                    ["Covers", c.pop],
                    ["Test due", fd(c.due)],
                    ...evL(c),
                    ["Last test", testT(c)],
                    ...(c.past && c.past.length ? [["Earlier tests", c.past.map(tst).join("; ")]] : []),
                    [
                      "Exception",
                      ((e) =>
                        e ? e.id + ", ends " + fd(e.until) + ". " + forT(e, c) : c.exc ? c.exc.id + " ended " + fd(c.exc.until) : "None")(
                        live(c, day),
                      ),
                    ],
                    ["Not settled", x.r.ctls[0].gaps.length ? x.r.ctls[0].gaps.map(GW).join(", ") : "Nothing"],
                  ]
                : [["Control", "None yet. Setting one up is not part of this page"]]),
            ]),
          });
        }),
        fmY: !!oc && !pr,
        fmC: oc ? oc.id : "",
        fmA: fmL.length > 1,
        fms: fmL.map(([a, t]) => ch(a === fmK, t, () => set({ fmk: a, mg: {}, err: {} }))),
        fm: { ev: fmK === "ev", test: fmK === "test", case: fmK === "case", exc: fmK === "exc", off: fmK === "off" },
        fmN: oc && !fmL.length ? (ok_ ? ok_.id + " is open. The fix and the retest are recorded in the case above." : "") : "",
        evP: evN
          ? G.EVN[evN] + " (" + evN + ") is " + G.evState(oc, evN, day).s + ". This records its dates only. No file is attached."
          : "",
        aE:
          oc && s.who !== oc.owner
            ? ask(oc.owner, "Only " + ow + ", the control owner, can supply this. You are viewing as " + nm + ".", "un")
            : NOA,
        un: s.un,
        setUn: ed("un"),
        evB: "Put " + (evN || "") + " on file",
        evGo: () => {
          const r = G.addEvidence(R, evN, { by: s.who, until: s.un });
          rec(
            "ctl",
            r,
            { invalid_date: "un" },
            "put " + evN + " on file until " + fd(s.un) + ".",
            evN +
              " is on file until " +
              (G.isDay(s.un) ? fd(s.un) : "") +
              "." +
              (r.ok && !r.S.ctls.find((c) => c.id === oc.id).test ? " " + oc.id + " still has a gap: it is not tested yet." : ""),
            { un: "", fmk: "" },
          );
        },
        tsP: oc
          ? "What it covers: " +
            oc.pop.charAt(0).toLowerCase() +
            oc.pop.slice(1) +
            ". Any failed item makes the test fail." +
            (oc.id === "CTL-012" ? " This does not change the committee review REV-0131. " + REVN : "")
          : "",
        tsN: !oc
          ? ""
          : oc.size
            ? "There are " + oc.size + " " + oc.unit + ". A test of fewer is partial and the gap stays."
            : "The total number of items is not recorded, so this page cannot tell whether all were checked.",
        aT:
          oc && (ro || s.who === oc.owner)
            ? ask(
                "TW",
                (ro ? nm + " can only read." : ow + " owns this control, so cannot test it.") + " T. Weber tests it in the example.",
                "sn",
              )
            : NOA,
        sn: s.sn,
        setSn: ed("sn"),
        sb: s.sb,
        setSb: ed("sb"),
        tsGo: () => {
          const a = num(s.sn),
            b = num(s.sb),
            r = G.recordTest(R, oc.id, { by: s.who, n: a, bad: b });
          rec(
            "ctl",
            r,
            { sample_invalid: "sn", failed_items_invalid: "sb" },
            "tested " + oc.id + ": " + a + " checked, " + b + " failed.",
            "Test of " +
              oc.id +
              (b
                ? " failed: " +
                  b +
                  " of " +
                  a +
                  ". Open a case next." +
                  (live(oc, day) ? " " + oc.exc.id + " was accepted before this failure and does not cover it." : "")
                : r.ok && G.partial(r.S.ctls.find((c) => c.id === oc.id))
                  ? " is partial: " + a + " of " + oc.size + " checked. The gap stays until all are checked."
                  : " passed: " + a + " checked, 0 failed."),
            { sn: "", sb: "", fmk: b ? "case" : "" },
          );
        },
        aO: oc && ro ? ask("AO", nm + " can only read.", "mt") : NOA,
        mt: s.mt,
        setMt: ed("mt"),
        cd: s.cd,
        setCd: ed("cd"),
        ocGo: () => {
          const r = G.openCase(R, oc.id, { by: s.who, mat: s.mt, due: s.cd }),
            id = r.ok ? r.S.cases[r.S.cases.length - 1].id : "";
          rec(
            "case",
            r,
            { materiality_required: "mt", invalid_date: "cd" },
            "opened " + id + " on " + oc.id + ", " + s.mt + ", deadline " + fd(s.cd) + ".",
            id + " is open. " + ow + " limits the harm first.",
            { mt: "", cd: "", fmk: "", cs: id || s.cs, tx: "", rn: "", rf: "", nd: "", dt: null },
          );
          if (!r.ok && r.code === "read_only") tell("ctl", r.msg);
        },
        aX:
          oc && !canX(oc)
            ? ask(
                apv(oc),
                (s.who === oc.owner
                  ? ow + " owns this control, so cannot accept its exception."
                  : ro
                    ? nm + " can only read."
                    : nm + " cannot accept exceptions.") +
                  " " +
                  PP[apv(oc)] +
                  " can.",
                "xw",
              )
            : NOA,
        xuP: oc
          ? "It can end on " +
            fd(G.excMax(R, oc)) +
            " at the latest, when the scope of " +
            op.o.id +
            " is reviewed again. " +
            "It covers only what is open now: " +
            gn(G.cover(R, oc, day).all.filter((q) => q.g !== "exception_expired")) +
            "." +
            (live(oc, day) ? " It replaces " + oc.exc.id + "." : "")
          : "",
        xw: s.xw,
        setXw: ed("xw"),
        xu: s.xu,
        setXu: ed("xu"),
        exGo: () => {
          if (canX(oc) && s.xw.trim().length > 500) {
            bad("xw", "Use 500 characters or fewer.");
            return;
          }
          const r = G.approve(R, oc.id, { by: s.who, why: s.xw, until: s.xu }),
            e = r.ok && r.S.ctls.find((c) => c.id === oc.id).exc;
          rec(
            "ctl",
            r,
            { reason_required: "xw", expiry_required: "xu", expiry_past: "xu" },
            e ? "accepted " + e.id + " on " + oc.id + " until " + fd(e.until) + ". " + dot(e.why) : "",
            e
              ? e.id +
                  " accepts the gap on " +
                  oc.id +
                  " until " +
                  fd(e.until) +
                  ". The gap is still there." +
                  (live(oc, day) ? " It replaces " + oc.exc.id + "." : "")
              : "",
            { xw: "", xu: "", fmk: "" },
          );
        },
        offP: ended
          ? oc.exc.id + " ended on " + fd(oc.exc.until) + " but is still on the control, which counts as a gap. Its record is kept."
          : "",
        aF: oc && !canX(oc) ? ask(apv(oc), PP[apv(oc)] + " can do this. You are viewing as " + nm + ".", "off") : NOA,
        offGo: () => {
          if (!canX(oc)) {
            tell("ctl", nm + " cannot do this. " + PP[apv(oc)] + " can. Nothing changed.");
            return;
          }
          const T = G.clone(R),
            c = T.ctls.find((x) => x.id === oc.id),
            e = c.exc;
          T.pastExc.push(Object.assign({ ctl: c.id, ended: e.until, how: "It reached its end date" }, e));
          c.exc = null;
          rec("ctl", { ok: true, S: T }, {}, "moved " + e.id + " to past exceptions.", e.id + " is now listed under past exceptions.", {
            fmk: "",
          });
        },
        mCtl: mg.at === "ctl" ? mg.t : "",
        nUn: String(uns.length),
        unN: uns.length ? "" : pr ? PN : "No clause is waiting.",
        uns: uns.map(({ o }) => ({
          t: o.id + " " + o.title,
          a: G.ENT[o.ent] + ", region " + o.reg + ". " + o.act + ". " + REFR(o) + ", in force from " + eff_(o) + ".",
          c: ((z) =>
            z
              ? ((t) => t && t + " Its record opens again once K. Osei has judged the scope.")(stillO(z.id, G.withCase(R, z, day).gaps))
              : "")(VW.ctls.find((q) => q.obls.includes(o.id))),
          b: o.by ? "Judged by " + PP[o.by] + ", but the review was due on " + fd(o.next) + "." : "No reason, reviewer or next review yet.",
        })),
        scO: s.scOn && !pr,
        scT: s.scOn ? "open" : "closed",
        scP: s.scOn ? "true" : "false",
        scF: () => set({ scOn: !s.scOn, rbOn: false, sc: "", sa: "", sw: "", sx: "", err: {}, mg: {} }),
        rbO: s.rbOn && !pr,
        rbT: s.rbOn ? "open" : "closed",
        rbP: s.rbOn ? "true" : "false",
        rbF: () => set({ rbOn: !s.rbOn, scOn: false, co: "", err: {}, mg: {} }),
        scY: toS.length > 0,
        scN: !toS.length,
        scNT:
          (wtS.length ? "Waiting for a judgement: " + and_(wtS.map((o) => o.id)) + "." : "No clause is waiting for a judgement.") +
          (toS.length > wtS.length
            ? " Any clause can be judged again, for example to correct a mistake. The earlier judgement is kept."
            : ""),
        scJ: !so
          ? ""
          : !so.by
            ? so.id + " has no judgement yet."
            : so.id +
              " was judged " +
              (so.app === "excluded" ? "excluded" : "in scope") +
              " under " +
              (so.jv || so.ver) +
              " by " +
              PP[so.by] +
              (so.on ? " on " + fd(so.on) : "") +
              ", next review " +
              fd(so.next) +
              ". Reason: " +
              dot(so.why) +
              " A new judgement replaces it.",
        scB,
        scs: toS.map((o) => ch(o === so, o.id, () => set({ sc: o.id, mg: {}, err: err.sc ? {} : err }))),
        aS: s.who !== "KO" ? ask("KO", "Only K. Osei can record this. You are viewing as " + nm + ".", "sa") : NOA,
        sa: s.sa,
        setSa: ed("sa"),
        sw: s.sw,
        setSw: ed("sw"),
        sx: s.sx,
        setSx: ed("sx"),
        scGo: () => {
          if (s.who === "KO" && !so) {
            set({ err: { sc: "Choose the clause first." }, mg: {} });
            foc("sa1555");
            return;
          }
          if (s.who === "KO" && s.sw.trim().length > 500) {
            bad("sw", "Use 500 characters or fewer.");
            return;
          }
          const id = so ? so.id : toS[0].id,
            r = G.scope(R, id, { by: s.who, app: s.sa, why: s.sw, next: s.sx });
          if (r.ok) {
            const o = r.S.obls.find((x) => x.id === id);
            o.jv = o.ver;
          }
          rec(
            "scope",
            r,
            { choice_required: "sa", still_open: "sa", reason_required: "sw", review_required: "sx", same_judgement: "sw" },
            "recorded " +
              id +
              " as " +
              (s.sa === "excluded" ? "excluded" : "in scope") +
              ", next review " +
              fd(s.sx) +
              ". " +
              dot(s.sw.trim()),
            id +
              " is recorded as " +
              (s.sa === "excluded"
                ? "excluded."
                : "in scope." + (VW.ctls.some((c) => c.obls.includes(id)) ? "" : " It has no control yet.")),
            { sc: "", sa: "", sw: "", sx: "" },
          );
        },
        rb: s.rb,
        setRb: (e) => set({ rb: e.target.value, mg: {}, err: {} }),
        co: s.co,
        setCo: ed("co"),
        rbGo: () => {
          if (ro) {
            tell("scope", nm + " can only read. Anyone else but the auditor can add a rulebook. Nothing changed.");
            return;
          }
          const r = G.addFramework(R, s.rb, s.co);
          rec(
            "scope",
            r,
            { company_required: "co", identity_duplicate: "co" },
            r.ok ? "added " + FWN(s.rb) + " for " + G.ENT[s.co] + " only, as not settled." : "",
            r.ok ? FWN(s.rb) + " is listed for " + G.ENT[s.co] + " only. It is not settled, so it is not in scope." : "",
            { co: "" },
          );
        },
        mScope: mg.at === "scope" ? mg.t : "",
        nEx: String(exs.length),
        exN: exs.length ? "" : pr ? PN : "No clause is excluded.",
        exs: exs.map(({ o }) => ({
          t: o.id + " " + o.title,
          a: G.ENT[o.ent] + ", region " + o.reg + ". " + o.act + ". " + REFR(o) + ", in force from " + eff_(o) + ".",
          b: "Reason: " + dot(o.why),
          c: "Judged by " + PP[o.by] + (o.on ? " on " + fd(o.on) : "") + ". Next review " + fd(o.next) + ".",
          e: [jn(o), JUD(o) && "Earlier judgement: " + JUD(o)].filter(Boolean).join(" "),
        })),
        nXc: String(xl.length),
        xcN: xl.length ? "" : "No exception is in force.",
        xcs: xl.map((c) => ({
          t: c.exc.id + " on " + c.id,
          a: "Reason: " + dot(c.exc.why),
          b:
            "Accepted by " +
            PP[c.exc.by] +
            " on " +
            fd(c.exc.on) +
            ". Ends " +
            fd(c.exc.until) +
            ", " +
            left(c.exc.until, day).toLowerCase() +
            ".",
          c:
            forT(c.exc, c) +
            " " +
            ((v) =>
              !v.all.length
                ? "The control has no gap now, so this is no longer needed."
                : (v.yes.length ? "Still open: " + gn(v.yes) + "." : "None of this is open now.") +
                  (v.no.length ? " Not covered: " + gs(v.no) + "." : ""))(G.cover(R, c, day)),
        })),
        ...((P) => ({
          pxY: P.length > 0,
          pxs: P.map((e) => ({
            t: e.id + " on " + e.ctl,
            a: "Accepted by " + PP[e.by] + " on " + fd(e.on) + ". Reason: " + dot(e.why) + " " + forT(e, cby(e.ctl)),
            b: "Ended " + fd(e.ended) + ". " + dot(e.how),
          })),
        }))([
          ...VW.pastExc,
          ...VW.ctls
            .filter((c) => c.exc && !live(c, day))
            .map((c) =>
              Object.assign({ ctl: c.id, ended: c.exc.until, how: "It reached its end date and is still on the control" }, c.exc),
            ),
        ]),
        poY: !pr && VW.ctls.length > 0,
        pl: s.pl,
        setPl: (e) => set({ pl: e.target.value, pv: null, pd: null, mg: {}, err: {} }),
        plP: po
          ? s.pl +
            " is at " +
            po.ver +
            ". " +
            (pcs.length
              ? "A new version reopens " + and_(pcs.map((x) => x.id)) + "."
              : pex
                ? po.id + " is excluded, so nothing reopens. Its scope has to be judged again."
                : "No case depends on it, so none would reopen.")
          : "",
        pv,
        setPv: ed("pv"),
        pd,
        setPd: ed("pd"),
        plGo: () => {
          if (ro) {
            tell("pol", nm + " can only read. Anyone else but the auditor can record a new version. Nothing changed.");
            return;
          }
          const v = pv
            .trim()
            .toLowerCase()
            .replace(/^r0+(?=\d)/, "r");
          if (!/^r\d{1,4}$/.test(v)) {
            bad("pv", "Enter r and a number, such as r" + (Number(po.ver.slice(1)) + 1) + ".");
            return;
          }
          if (Number(v.slice(1)) <= Number(po.ver.slice(1))) {
            bad("pv", "The register already uses " + po.ver + ". Enter a later version.");
            return;
          }
          if (dateBad(pd, "pd")) return;
          const T = Object.assign(G.clone(R), { day: pd }),
            r = G.revise(T, s.pl, v, s.who);
          if (r.ok)
            r.S.obls.forEach((q) => {
              if (q.fw === s.pl) q.vf = pd;
            });
          const o = r.reopened || [],
            kept = VW.cases.filter((x) => !o.includes(x.id)).map((x) => x.id);
          rec(
            "pol",
            r,
            { policy_unchanged: "pv" },
            "brought in " + s.pl + " " + v + ". " + (o.length ? and_(o) + " reopened." : "No case reopened."),
            s.pl +
              " is now at " +
              v +
              ". " +
              (o.length ? and_(o) + " reopened with " + (o.length === 1 ? "its" : "their") + " earlier steps kept." : "No case reopened.") +
              (kept.length ? " " + and_(kept) + (kept.length === 1 ? " is" : " are") + " not affected." : "") +
              (pd !== day ? " The demo date is now " + fd(pd) + "." : ""),
            Object.assign({ pv: null, pd: null, tx: "", rn: "", rf: "", nd: "", dt: null }, o.length ? { cs: o[o.length - 1] } : {}),
          );
        },
        mPol: mg.at === "pol" ? mg.t : "",
        auds: [
          ["aud", "What P. Renner (demo) can open"],
          ["full", "Full register"],
          ...(rvk ? [["after", "P. Renner (demo) from " + fd(mx(day, rvk))]] : []),
        ].map(([a, t]) => ch(a === au, t, () => set({ aud: a, mg: {} }))),
        auT: !AV
          ? "P. Renner (demo) sees nothing on " + fd(vday) + "."
          : au === "full"
            ? "The full register: " + pl_(AM.length, "clause") + "."
            : (pr ? "You can" : "P. Renner (demo), auditor, can") +
              " read the register of " +
              G.ENT.P +
              ": " +
              pl_(AM.length, "clause") +
              ".",
        auP:
          au === "full"
            ? "It lists what is recorded and what is still open. It does not say that a rule is met."
            : !AV
              ? "The access was removed. Everything recorded before stays in the full register."
              : "Access GRT-03 is by company and read-only." +
                (rvk ? " It stops at the start of " + fd(rvk) + "." : "") +
                " It lists what is recorded and what is still open. It does not say that a rule is met.",
        auD: fd(vday),
        mxY: !!AV && AM.length > 0,
        mxN: !AV,
        mx: (AM || []).map((r) => {
          const o = AV.obls.find((x) => x.id === r.id),
            c = r.ctls[0],
            kk = c ? AV.cases.filter((x) => x.ctl === c.id) : [],
            cl = kk.flatMap((x) =>
              x.ev
                .filter((e) => e.k === "close")
                .map(
                  (e) =>
                    x.id +
                    " closed " +
                    fd(e.on) +
                    " by " +
                    PP[e.by] +
                    (x.ev.some((q, i) => q.k === "policy_revised" && i > x.ev.indexOf(e)) ? ", later reopened" : "") +
                    ".",
                ),
            ),
            ct = c && AV.ctls.find((x) => x.id === c.id);
          ((ct && ct.past) || [])
            .filter((q) => q.res === "failed")
            .forEach((q) => cl.unshift("Earlier failed test " + fd(q.on) + " by " + PP[q.by] + ", " + q.bad + " of " + q.n + "."));
          if (ct && smallT(ct))
            cl.push("Last test covered " + ct.test.n + " of " + ct.size + "; the full test of " + fd(smallT(ct).on) + " still counts.");
          (o.past || []).forEach((q) =>
            cl.push("Judged " + (q.app === "excluded" ? "excluded" : "in scope") + " under " + q.ver + " until " + fd(q.ended) + "."),
          );
          return {
            a: o.id + " " + o.title + ", " + G.ENT[o.ent],
            b: REFR(o),
            c: c ? c.id + ", " + PP[c.owner] : "None",
            d:
              r.status === "excluded"
                ? "Reason: " + o.why
                : r.status === "applicability_open"
                  ? "No judgement in force." + (c && c.gaps.length ? " " + stillO(c.id, c.gaps) : "")
                  : c
                    ? c.gaps.length
                      ? ((t) => t.charAt(0).toUpperCase() + t.slice(1))(c.gaps.map(GW).join(", "))
                      : "Nothing"
                    : "Everything, no control exists",
            e: RW(r, o, AV, vday) + ".",
            f: cl.join(" "),
            col: RC(r),
          };
        }),
        ix: (AI || []).map((e) => ({
          a: fd(e.on),
          b: e.id + " " + G.EVN[e.id] + " " + e.ver,
          c: e.ctl,
          d: fd(e.until),
          e: e.s === "valid" ? "Valid" : "Expired",
          col: e.s === "valid" ? BLU : RED,
        })),
        fpT: AM ? "Demo check code of this matrix: " + G.fp(AM) + ". It changes when the content changes. It is not a security seal." : "",
        rvY: !rvk,
        rv,
        setRv: ed("rv"),
        rvGo: () => {
          if (s.who !== "AO") {
            tell("aud", "Only A. Okafor, who owns the project, can remove access. Nothing changed.");
            return;
          }
          if (!G.isDay(rv)) {
            bad("rv", "Enter a real date.");
            return;
          }
          if (rv < day) {
            bad("rv", "Enter " + fd(day) + " or later.");
            return;
          }
          rec(
            "aud",
            G.revoke(R, rv),
            { invalid_date: "rv" },
            "removed the access of P. Renner (demo), auditor, from " + fd(rv) + ".",
            "From " + fd(rv) + " P. Renner (demo) sees nothing. Giving access again is not possible on this page.",
            { rv: null, aud: "after" },
          );
        },
        mAud: mg.at === "aud" ? mg.t : "",
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who) swp(e.target.value);
        },
        fail: s.fail,
        setFail: () => set({ fail: !s.fail, mg: {} }),
        tcY: !!tcase,
        tcN: tcase ? tcase.id : "",
        tcGo: () => {
          const r = G.advance(tcase, { k: "close", on: day, by: s.who, why: "x" });
          tell("try", ro ? r.msg : "Refused. " + r.msg);
        },
        mTry: mg.at === "try" ? mg.t : "",
        back: {
          next: this.back({ who: "MH", reg: PATH(1) }, "cs1555"),
          emp: this.back({ reg: NOREG() }, "hd1555"),
          den: this.back(
            { who: "PR", reg: Object.assign(REG(), { day: "2026-12-16", grant: Object.assign(REG().grant, { revoked: "2026-12-16" }) }) },
            "den1555",
          ),
          stale: this.back({ who: "RL", reg: PATH(4) }, "cs1555"),
          rec: this.back({ who: "MH", op: "OBL-012", fmk: "ev", un: "2027-06-15", mg: { at: "ctl", t: FAILT } }, "mctl1555"),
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
