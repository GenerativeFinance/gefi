// #1517 Delegated access lifecycle and access review: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const G = (() => {
  const ms = (t) => Date.parse(t),
    DAY = 86400000,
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
        : JSON.stringify(v === undefined ? null : v);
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

  const RIGHT = {
    read: "read results and approved reports",
    files: "download files",
    drafts: "open drafts",
    edit: "change the plan",
    run: "start runs",
    link: "make links",
    schedule: "own schedules",
    review: "review results",
    assign: "hand over schedules",
  };
  const ROLES = {
    lead: { name: "Project lead", rights: ["read", "files", "drafts", "edit", "run", "link", "schedule", "assign"] },
    preparer: { name: "Analyst", rights: ["read", "files", "drafts", "edit", "run", "link", "schedule"] },
    validator: { name: "Independent validator", rights: ["read", "files", "review"] },
    auditor: { name: "Auditor", rights: ["read", "files"] },
    reader: { name: "Read-only", rights: ["read", "files"] },
    service: { name: "Temporary service", rights: ["read"] },
    none: { name: "No access", rights: [] },
  };
  const MEMBERS = [
    // people and services with access to PRJ-028, and the second test organisation
    { id: "AO", org: "NW", kind: "person", orgRole: "owner", role: "lead", until: null, last: "2026-12-15T10:30:00Z" },
    { id: "RL", org: "NW", kind: "person", orgRole: "member", role: "preparer", until: null, last: "2026-12-14T16:00:00Z" },
    { id: "MH", org: "NW", kind: "person", orgRole: "member", role: "validator", until: null, last: "2026-12-11T10:00:00Z" },
    { id: "IF", org: "NW", kind: "person", orgRole: "member", role: "preparer", until: null, last: "2026-12-15T08:15:00Z" },
    { id: "EQ", org: "NW", kind: "person", orgRole: "member", role: "preparer", until: null, last: "2026-12-15T09:30:00Z" },
    {
      id: "EXT-02",
      org: "NW",
      kind: "external",
      orgRole: "member",
      role: "validator",
      until: "2026-12-11T17:00:00Z",
      last: "2026-12-04T13:00:00Z",
    },
    {
      id: "EXT-03",
      org: "NW",
      kind: "external",
      orgRole: "member",
      role: "validator",
      until: "2026-12-22T17:00:00Z",
      last: "2026-12-08T09:20:00Z",
    },
    {
      id: "SRV-01",
      org: "NW",
      kind: "service",
      orgRole: null,
      role: "service",
      until: "2027-03-31T17:00:00Z",
      last: "2026-09-12T02:00:00Z",
    },
    { id: "EM-1", org: "EM", kind: "person", orgRole: "owner", role: "lead", until: null, last: "2026-12-14T09:00:00Z" },
    { id: "EM-2", org: "EM", kind: "external", orgRole: "member", role: "validator", until: null, last: "2026-12-10T09:00:00Z" },
  ];
  const PROJECTS = [
    { id: "PRJ-028", org: "NW", name: "Quarter Close Trial (demo)" },
    { id: "PRJ-029", org: "EM", name: "Quarter-Close Trial (demo)" },
  ];
  const NAME = {
    AO: "A. Okafor",
    RL: "R. Lindqvist",
    MH: "M. Haddad",
    IF: "I. Falk (demo)",
    EQ: "E. Quist (demo)",
    TW: "T. Weber",
    JP: "J. Park",
  };
  const live = (m, now = NOW) => !!m && (m.until === null || ms(m.until) > ms(now)); // [main] the end time itself is already too late

  const ITEMS = [
    {
      id: "PRJ-028",
      kind: "Project",
      title: "Quarter Close Trial (demo)",
      uses: ["read", "edit", "run", "review"],
      by: "A. Okafor",
      at: "2026-09-01T09:00:00Z",
    },
    { id: "RUN-2370", kind: "Finished run", title: "Quarter close run", uses: ["read"], by: "I. Falk (demo)", at: "2026-12-10T14:00:00Z" },
    {
      id: "FIL-0071",
      kind: "File",
      title: "Results of RUN-2370, table",
      uses: ["files"],
      by: "I. Falk (demo)",
      at: "2026-12-10T14:05:00Z",
    },
    {
      id: "RPT-0071",
      kind: "Approved report",
      title: "Quarter close summary (demo), version 1",
      uses: ["read", "link"],
      by: "I. Falk (demo)",
      at: "2026-12-10T16:00:00Z",
    },
    {
      id: "RPT-0072",
      kind: "Draft report",
      title: "Quarter close notes (demo)",
      uses: ["drafts", "edit"],
      by: "I. Falk (demo)",
      at: "2026-12-14T15:00:00Z",
    },
    {
      id: "LNK-0071",
      kind: "Link",
      title: "Link to RPT-0071, ends 31 Dec 2026, 17:00 UTC",
      uses: ["link"],
      by: "I. Falk (demo)",
      at: "2026-12-11T12:00:00Z",
      stop: "The link stops opening",
    },
    {
      id: "JOB-0141",
      kind: "Waiting job",
      title: "Job for RUN-2371, not started",
      uses: ["run"],
      by: "I. Falk (demo)",
      at: "2026-12-15T08:15:00Z",
      stop: "Stopped before it starts",
    },
    {
      id: "SCH-024",
      kind: "Scheduled report",
      title: "Weekly close report, first due 21 Dec 2026, 09:00 London",
      uses: ["schedule"],
      by: "I. Falk (demo)",
      at: "2026-12-11T12:30:00Z",
      stop: "Paused until it has a new owner",
    },
  ];
  const LATE = {
    id: "JOB-0142",
    kind: "Waiting job",
    title: "Job for RUN-2372, not started",
    uses: ["run"],
    by: "I. Falk (demo)",
    at: "2026-12-15T11:02:00Z",
    stop: "Stopped before it starts",
  };

  const say = (l) => (l.length ? l.map((r) => RIGHT[r]).join(", ") : "No access");
  function compare(from, to, items = ITEMS, newOwner = null) {
    if (!ROLES[from] || !ROLES[to]) return { refused: "role_unknown" };
    if (from === to) return { refused: "no_change" };
    const a = ROLES[from].rights,
      b = ROLES[to].rights;
    const rows = items.map((x) => {
      const before = x.uses.filter((r) => a.includes(r)),
        after = x.uses.filter((r) => b.includes(r));
      const loses = before.filter((r) => !after.includes(r)),
        gains = after.filter((r) => !before.includes(r));
      const effect =
        !loses.length && !gains.length
          ? "same"
          : !after.length
            ? "lost"
            : loses.length && gains.length
              ? "mixed"
              : loses.length
                ? "reduced"
                : "gained";
      const handed = x.kind === "Scheduled report" && effect === "lost" && newOwner;
      return {
        ...x,
        before,
        after,
        loses,
        gains,
        effect,
        beforeText: say(before),
        afterText: say(after),
        note:
          effect === "same"
            ? "No change"
            : handed
              ? "Continues under " + NAME[newOwner]
              : effect === "lost" && x.stop
                ? x.stop
                : effect === "lost"
                  ? "Can no longer be opened"
                  : effect === "mixed"
                    ? "Loses and gains rights"
                    : effect === "gained"
                      ? "Gains rights"
                      : x.id === "RPT-0071"
                        ? "Can read it, cannot make links"
                        : "Can read it, cannot change or run",
      };
    });
    const n = (e) => rows.filter((r) => r.effect === e).length;
    return {
      rows,
      same: n("same"),
      reduced: n("reduced"),
      lost: n("lost"),
      mixed: n("mixed"),
      gained: n("gained"),
      changed: rows.length - n("same"),
      total: rows.length,
    };
  }
  function takeOver(id, leaving = "IF", now = NOW) {
    const m = MEMBERS.find((x) => x.id === id && x.org === "NW");
    return id === leaving
      ? { refused: "is_leaving" }
      : !m || !live(m, now)
        ? { refused: "no_access" }
        : !ROLES[m.role].rights.includes("schedule")
          ? { refused: "role_cannot_schedule" }
          : { ok: id };
  }

  const holds = (items, role, mapping) => fp([role, mapping, items.map((x) => [x.id, x.kind, x.title])]);
  function preview(req, items = ITEMS) {
    // req {account, from, to, event, mapping, newOwner}
    const c = compare(req.from, req.to, items, req.newOwner || null);
    if (c.refused) return c;
    return {
      id: "DRY-0117",
      request: { ...req, newOwner: req.newOwner || null },
      basis: holds(items, req.from, req.mapping),
      changed: c.changed,
      rows: c.rows.map((r) => ({ id: r.id, effect: r.effect, note: r.note })),
      applied: false,
    };
  }
  function receipt(ledger, key, pv, items = ITEMS, role = pv.request.from, mapping = 2) {
    const old = ledger.find((x) => x.key === key),
      content = fp([pv.request, pv.rows]);
    if (old) return old.content === content ? { ledger, receipt: old, repeat: true } : { ledger, refused: "key_used_for_other_change" };
    if (pv.basis !== holds(items, role, mapping)) return { ledger, refused: "preview_out_of_date" };
    const r = {
      id: "GCR-" + String(91 + ledger.length).padStart(4, "0"),
      key,
      preview: pv.id,
      content,
      changed: pv.changed,
      state: "simulated",
      applied: false,
    };
    return { ledger: [...ledger, r], receipt: r, repeat: false };
  }
  function confirm(rows, answers) {
    const need = rows.filter((r) => r.loses.length),
      open = need.filter((r) => answers[r.id] === "open").map((r) => r.id),
      unchecked = need.filter((r) => !["open", "denied"].includes(answers[r.id])).map((r) => r.id);
    return {
      need: need.length,
      denied: need.length - open.length - unchecked.length,
      open,
      unchecked,
      confirmed: need.length > 0 && !open.length && !unchecked.length,
    };
  }

  const ISSUER = "northwind-directory-demo";
  const ACCOUNTS = [
    // address values are labels, never real addresses
    { id: "IF", issuer: ISSUER, subject: "4102", address: "address-1", disabled: false },
    { id: "EQ", issuer: ISSUER, subject: "4103", address: "address-2", disabled: false },
    { id: "FORMER-4098", issuer: ISSUER, subject: "4098", address: "address-3", disabled: true },
  ];
  function identify(s, accounts = ACCOUNTS) {
    const hit = accounts.find((a) => a.issuer === s.issuer && a.subject === s.subject);
    if (hit)
      return hit.disabled
        ? { refused: "account_disabled", id: hit.id }
        : { ok: "existing", id: hit.id, addressChanged: hit.address !== s.address };
    if (!s.addressProved) return { refused: "address_not_proved" };
    if (accounts.some((a) => a.address === s.address)) return { refused: "address_in_use" };
    return { ok: "new_person" }; // still needs an invitation; no access yet
  }
  const MAPPING = {
    // group rules, by version [demo]
    1: { from: "2026-10-01T09:00:00Z", rules: { "Quarter close analysts": "preparer", "Quarter close readers": "reader" } },
    2: {
      from: "2026-11-10T09:00:00Z",
      rules: { "Quarter close analysts": "preparer", "Quarter close readers": "reader", "Quarter close reviewers": "validator" },
    },
  };
  const mappingAt = (t) =>
    Object.keys(MAPPING)
      .map(Number)
      .filter((v) => ms(MAPPING[v].from) <= ms(t))
      .sort((a, b) => b - a)[0] || null;
  function mapGroups(groups, version) {
    const rules = (MAPPING[version] || { rules: null }).rules;
    if (!rules) return { refused: "mapping_unknown" };
    const unknown = groups.filter((g) => !Object.hasOwn(rules, g)),
      roles = [...new Set(groups.filter((g) => Object.hasOwn(rules, g)).map((g) => rules[g]))];
    if (unknown.length) return { refused: "group_has_no_rule", unknown };
    return roles.length > 1 ? { refused: "two_roles", roles } : { ok: roles[0] || "none" };
  }
  const mayMap = (role) =>
    !ROLES[role]
      ? { refused: "role_unknown" }
      : ["lead", "service", "none"].includes(role)
        ? { refused: "role_not_from_directory" }
        : { ok: role };
  const EVENTS = [
    {
      id: "EV-1",
      at: "2026-12-09T08:40:00Z",
      what: "departure",
      subject: "4098",
      groups: [],
      receipt: "GCR-0088",
      confirmedAt: "2026-12-09T09:05:00Z",
    },
    { id: "EV-2", at: "2026-12-15T08:40:00Z", what: "mover", subject: "4102", address: "address-1", groups: ["Quarter close readers"] },
    {
      id: "EV-3",
      at: "2026-12-15T08:40:00Z",
      what: "joiner",
      subject: "4107",
      address: "address-7",
      addressProved: true,
      groups: ["Quarter close analysts"],
    },
    {
      id: "EV-4",
      at: "2026-12-15T08:40:00Z",
      what: "joiner",
      subject: "4111",
      address: "address-1",
      addressProved: true,
      groups: ["Quarter close analysts"],
    },
    { id: "EV-5", at: "2026-12-15T08:40:00Z", what: "group", people: 2, groups: ["Finance external"] },
  ];
  function outcome(e) {
    // state: confirmed | pending | stopped
    if (e.receipt && e.confirmedAt) return { state: "confirmed", receipt: e.receipt };
    const g = mapGroups(e.groups, mappingAt(e.at));
    if (g.refused) return { state: "stopped", why: g.refused };
    const p = identify({ issuer: ISSUER, subject: e.subject, address: e.address, addressProved: !!e.addressProved });
    if (p.refused) return { state: "stopped", why: p.refused };
    return { state: "pending", role: g.ok, person: p.ok, id: p.id || null };
  }
  const LASTSYNC = "2026-12-15T08:40:00Z";
  const span = (m) => (m >= 60 ? Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "") : m + " min");
  function sync(last, now = NOW, limitMinutes = 240) {
    const m = Math.floor((ms(now) - ms(last)) / 60000);
    return m < 0 ? { refused: "time_in_future" } : { minutes: m, text: span(m), stale: m > limitMinutes };
  } // [demo] 4 hours
  function work(openedAt, now, outageAt, checkAnswers = true) {
    const end = ms(openedAt) + 3600000,
      down = outageAt !== null && ms(now) >= ms(outageAt);
    if (down && ms(openedAt) >= ms(outageAt)) return { ok: false, why: "no_new_sign_in" };
    if (ms(now) >= end) return { ok: false, why: down ? "ended_no_new_sign_in" : "sign_in_again" };
    return down && !checkAnswers ? { ok: false, why: "check_silent" } : { ok: true, until: new Date(end).toISOString() };
  }

  const MAXDAYS = 7;
  const endOf = (t) => {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(String(t || ""))) return null;
    const v = ms(t);
    return Number.isNaN(v) || new Date(v).toISOString().slice(0, 19) + "Z" !== t ? null : v;
  };
  const REQUESTS = [
    {
      id: "ELV-0001",
      by: "EQ",
      for: "EQ",
      from: "preparer",
      to: "lead",
      until: "2026-12-18T17:00:00Z",
      reason: "Cover the project lead during the trial close",
      at: "2026-12-15T09:30:00Z",
    },
    {
      id: "ELV-0002",
      by: "AO",
      for: "AO",
      from: "lead",
      to: "validator",
      until: "2026-12-16T17:00:00Z",
      reason: "Check the close result",
      at: "2026-12-15T10:00:00Z",
    },
  ];
  function elevate(r, approver, now = NOW, members = MEMBERS, decided = []) {
    const nw = members.filter((m) => m.org === "NW" && live(m, now)),
      who = nw.find((m) => m.id === r.for),
      ap = nw.find((m) => m.id === approver);
    if (decided.includes(r.id)) return { refused: "already_decided" };
    if (!String(r.reason || "").trim()) return { refused: "reason_missing" };
    const end = endOf(r.until);
    if (end === null) return { refused: "end_missing" };
    if (end <= ms(now)) return { refused: "end_in_past" };
    if (end - ms(now) > MAXDAYS * DAY) return { refused: "too_long" };
    if (!who) return { refused: "no_access" };
    if (!ROLES[r.to] || r.to === "none" || r.to === r.from) return { refused: "nothing_to_add" };
    if (approver === r.by || approver === r.for) return { refused: "own_request" };
    if (!ap || (ap.orgRole !== "owner" && ap.orgRole !== "admin")) return { refused: "approver_not_administrator" };
    return {
      ok: {
        id: r.id,
        for: r.for,
        from: now,
        until: r.until,
        role: r.to,
        back: r.from,
        approvedBy: approver,
        minutes: (end - ms(now)) / 60000,
      },
    };
  }
  const roleNow = (g, t) => (ms(t) >= ms(g.from) && ms(t) < ms(g.until) ? g.role : g.back);
  const approvers = (r, members = MEMBERS, now = NOW) =>
    members
      .filter((m) => m.org === "NW" && live(m, now) && ["owner", "admin"].includes(m.orgRole) && m.id !== r.by && m.id !== r.for)
      .map((m) => m.id);

  function ownerChange(owners, id, action, newRole) {
    // owners [{id, role:'owner'|'admin'|..., disabled}]
    const m = owners.find((x) => x.id === id);
    if (!m) return { refused: "not_found" };
    if (action === "role" && newRole === m.role) return { ok: "no_change" };
    if (m.role === "owner" && !owners.some((x) => x !== m && x.role === "owner" && !x.disabled)) return { refused: "last_owner" };
    return { ok: action === "remove" ? "removed" : "changed" };
  }

  const LIMITS = { dormantAfterDays: 90, expiringWithinDays: 30 }; // [#2016] defaults
  const lookalike = (n) =>
    n
      .normalize("NFKD")
      .replace(/[^\p{L}\p{N}]/gu, "")
      .toLowerCase(); // [#2016]
  function review(org, now = NOW, limits = LIMITS, members = MEMBERS) {
    const own = members.filter((m) => m.org === org),
      t = ms(now),
      find = [];
    const add = (id, code, detail, decider) => find.push({ key: id + ":" + code, id, code, detail, decider });
    const boss = org === "NW" ? "AO" : "EM-1",
      check = org === "NW" ? "TW" : null;
    for (const m of own) {
      if (!live(m, now)) {
        add(m.id, "ended", m.until, boss);
        continue;
      } // [demo] #2016 leaves ended access out
      if (m.last === null) add(m.id, "never_used", null, boss);
      else if (ms(m.last) < t - limits.dormantAfterDays * DAY) add(m.id, "not_used", Math.floor((t - ms(m.last)) / DAY), boss); // [#2016], services are new
      if (m.until && ms(m.until) <= t + limits.expiringWithinDays * DAY) add(m.id, "ends_soon", Math.floor((ms(m.until) - t) / DAY), boss); // [#2016]
      if (m.kind === "external" && !m.until) add(m.id, "external_no_end", null, boss); // [#2016] by role there, by kind here
    }
    if (org === "NW")
      EVENTS.filter((e) => outcome(e).why === "group_has_no_rule").forEach((e) => add(e.groups[0], "group_no_rule", e.people, boss)); // [demo]
    if (own.filter((m) => m.orgRole === "owner" && live(m, now)).length < 2) add("owner", "one_owner", null, check); // [demo]
    return { org, now, limits, checked: own.length, findings: find };
  }
  function decide(rv, done, key, who, choice, reason) {
    const f = rv.findings.find((x) => x.key === key);
    if (!f) return { refused: "finding_unknown" };
    if (who !== f.decider) return { refused: f.code === "one_owner" && who === "AO" ? "own_access" : "not_the_decider" };
    if (!choice) return { refused: "choice_missing" };
    if (!String(reason || "").trim()) return { refused: "reason_missing" };
    return { done: { ...done, [key]: { choice, reason: reason.trim(), who } } };
  }
  const leftOpen = (rv, done) => rv.findings.filter((f) => !done[f.key]).map((f) => f.key);
  const openProject = (org, id) => {
    const p = PROJECTS.find((x) => x.org === org && x.id === id);
    return p ? { ok: p.name } : { refused: "not_found" };
  };

  const WORDS = [
      ...["Okafor", "Lindqvist", "Haddad", "Falk", "Quist", "Weber", "Osei", "Park", "Brandt"].map((n) => "(?:\\p{L}\\.\\s*)?" + n),
      "Finance\\s+external",
      "Quarter[\\s\\p{Pd}]+close\\s+(?:analysts|readers|reviewers|trial)",
    ],
    NUMBERS = [...new Set([...ACCOUNTS, ...EVENTS].map((a) => a.subject).filter(Boolean))];
  const GAP = "[^\\p{L}\\p{N}]{0,3}",
    DATE =
      "(?!\\p{N}{1,2}\\.?\\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|20[23]\\p{N}-\\p{N}{2}-|(?:[01]\\p{N}|2[0-3])[0-5]\\p{N}\\s*UTC)",
    SHORTNO = ["DRY-0117", LATE.id, ...ITEMS.map((x) => x.id)]
      .filter((x) => /^(RUN|JOB|DRY)-0/.test(x))
      .map((x) => x.slice(0, 3) + GAP + "0*" + +x.slice(4));
  const RECORD =
    "(?:PRJ|(?!EXT\\.?\\s+[1-9]\\p{N}?\\s*(?:day|week|month|year))EXT|SRV|RPT|FIL|LNK|SCH|GCR|ELV|IDC)" +
    GAP +
    "\\p{N}+|(?:RUN|JOB|DRY)(?:\\p{Pd}" +
    DATE +
    "\\p{N}{2,}|" +
    GAP +
    DATE +
    "(?!20[23]\\p{N}(?!\\p{N}))\\p{N}{4,})|(?:" +
    SHORTNO.join("|") +
    ")(?!\\p{N})";
  const FIND = new RegExp(
    "(?<!\\p{L})(?:" + WORDS.join("|") + ")(?!\\p{L})|(?<!\\p{N})(?:" + NUMBERS.join("|") + ")(?!\\p{N})|(?<!\\p{L})(?:" + RECORD + ")|@",
    "giu",
  );
  const names = (text) => [
    ...new Set(
      String(text)
        .normalize("NFKD")
        .replace(/[\p{M}\p{Cf}]/gu, "")
        .match(FIND) || [],
    ),
  ];
  function evidence(rv, done, members = MEMBERS) {
    const own = members.filter((m) => m.org === rv.org),
      ref = Object.fromEntries(own.map((m, i) => [m.id, "REF-" + String(i + 1).padStart(2, "0")]));
    const bad = Object.entries(done)
      .filter(([, d]) => names(d.reason).length)
      .map(([k]) => k);
    if (bad.length) return { refused: "reason_has_name", keys: bad, words: Object.fromEntries(bad.map((k) => [k, names(done[k].reason)])) };
    const rows = own.map((m) => ({
      ref: ref[m.id],
      kind: m.kind,
      role: ROLES[m.role].name,
      ends: m.until,
      findings: rv.findings.filter((f) => f.id === m.id).map((f) => f.code),
    }));
    const findings = rv.findings.map((f) => ({
      about: ref[f.id] || (f.code === "group_no_rule" ? "A directory group" : "The organisation"),
      code: f.code,
      detail: f.detail,
      decision: done[f.key] ? done[f.key].choice : "Open",
      reason: done[f.key] ? done[f.key].reason : "",
    }));
    const body = { review: "AR-2026-Q4", asOf: rv.now, limits: rv.limits, rows, findings, open: leftOpen(rv, done).length };
    return { body, fingerprint: fp(body), leaks: names(JSON.stringify(body)) };
  }
  const ACTIONS = {
    preview: ["AO"],
    record: ["AO"],
    check: ["AO"],
    elevate: ["AO"],
    owner: ["AO"],
    findings: ["AO", "TW"],
    evidence: ["AO", "TW"],
    ask: ["RL", "EQ", "IF"],
  };
  const can = (who, action) =>
    (ACTIONS[action] || []).includes(who) ? { ok: true } : { refused: "not_allowed", whoCan: ACTIONS[action] || [] };
  function kpi(done = {}, decided = [], now = NOW) {
    const o = EVENTS.map(outcome),
      wait = REQUESTS.filter((r) => !decided.includes(r.id)),
      rv = review("NW", now);
    return {
      withAccess: MEMBERS.filter((m) => m.org === "NW" && live(m, now)).length,
      ended: MEMBERS.filter((m) => m.org === "NW" && !live(m, now)).length,
      pending: o.filter((x) => x.state === "pending").length,
      stopped: o.filter((x) => x.state === "stopped").length,
      confirmed: o.filter((x) => x.state === "confirmed").length,
      requests: wait.length,
      noApprover: wait.filter((r) => !approvers(r).length).length,
      findings: rv.findings.length,
      openFindings: leftOpen(rv, done).length,
    };
  }
  return {
    can,
    kpi,
    NOW,
    fp,
    RIGHT,
    ROLES,
    MEMBERS,
    PROJECTS,
    NAME,
    ITEMS,
    LATE,
    live,
    compare,
    takeOver,
    preview,
    receipt,
    confirm,
    ISSUER,
    ACCOUNTS,
    identify,
    MAPPING,
    mappingAt,
    mapGroups,
    mayMap,
    EVENTS,
    outcome,
    LASTSYNC,
    span,
    sync,
    work,
    MAXDAYS,
    REQUESTS,
    elevate,
    roleNow,
    approvers,
    ownerChange,
    LIMITS,
    lookalike,
    review,
    decide,
    leftOpen,
    openProject,
    names,
    evidence,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v }));
const PP = { AO: "A. Okafor", TW: "T. Weber", EQ: "E. Quist (demo)", MH: "M. Haddad", JP: "J. Park" },
  D15 = "2026-12-15T",
  BLU = "var(--prit)",
  GRY = "var(--mu)",
  REDC = "var(--bad)",
  AMB = "var(--wa)",
  TEA = "var(--ok)";
const DL = (t) => {
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? "" : d.getUTCDate() + " " + MO[d.getUTCMonth()] + " " + d.getUTCFullYear();
  },
  HM = (t) => new Date(t).toISOString().slice(11, 16),
  DT = (t) => DL(t) + ", " + HM(t) + " UTC",
  PL = (n, w) => n + " " + w + (n === 1 ? "" : "s"),
  CAP = (x) => (x ? x[0].toUpperCase() + x.slice(1) : ""),
  dot = (x) => (/[.!?]$/.test(x) ? x : x + "."),
  AND = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const WDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  WD = (d) =>
    /^[12]\d{3}-\d\d-\d\d$/.test(d) && DL(d + "T00:00:00Z")
      ? WDAYS[new Date(d + "T00:00:00Z").getUTCDay()] + ", " + DL(d + "T00:00:00Z")
      : "";
const REVBY = (t) => {
  const d = new Date(t);
  let n = 2;
  while (n > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() % 6) n--;
  }
  return WDAYS[d.getUTCDay()] + " " + DL(d);
};
const RN = (r) => G.ROLES[r].name,
  KEY = "IF:EV-2",
  GRP = {
    lost: ["Lost", REDC, "dashed"],
    mixed: ["Loses some, gains some", AMB, "solid"],
    reduced: ["Reduced", AMB, "solid"],
    gained: ["Gained", TEA, "solid"],
    same: ["Stays the same", "var(--control-border)", "solid"],
  };
const NOWT = { "LNK-0071": "Opens the report", "JOB-0141": "Waits to run", "JOB-0142": "Waits to run", "SCH-024": "Owns the schedule" };
const SHORT = {
  read: "read",
  files: "download",
  drafts: "open the draft",
  edit: "change",
  run: "start runs",
  link: "make links",
  schedule: "own the schedule",
  review: "review results",
  assign: "hand over schedules",
};
const RL_ = (l) => (l.length ? CAP(l.map((r) => SHORT[r]).join(", ")) : "No access");
const REF = {
  own_request: "You cannot approve a request that you made or that is for you.",
  approver_not_administrator: "Only an administrator can approve this. That is A. Okafor.",
  already_decided: "This request is already closed.",
  reason_missing: "Write a reason.",
  too_long: "Higher access can last at most 7 days. Choose 22 Dec 2026, 11:00 UTC or earlier.",
  end_in_past: "Choose an end after 15 Dec 2026, 11:00 UTC.",
  no_access: "This person has no access to PRJ-028.",
  nothing_to_add: "This role adds nothing.",
};
const FT = {
  ended: [
    "EXT-02, outside reviewer: access has ended",
    (f) => "It ended on " + DT(f.detail) + ". New reads are refused. Earlier reviews keep the name of the author.",
    ["Confirm it ended"],
  ],
  ends_soon: [
    "EXT-03, outside reviewer: access ends soon",
    (f) =>
      "It ends in " +
      PL(f.detail, "day") +
      ", on " +
      DT(G.MEMBERS.find((x) => x.id === f.id).until) +
      ". The review lists everything that ends within " +
      G.LIMITS.expiringWithinDays +
      " days.",
    ["Let it end", "Ask for an extension"],
  ],
  not_used: [
    "SRV-01, nightly export service: not used",
    (f) =>
      "Last used " +
      DT(G.MEMBERS.find((x) => x.id === f.id).last) +
      ", " +
      f.detail +
      " days ago. The limit is " +
      G.LIMITS.dormantAfterDays +
      " days.",
    ["Switch off", "Keep, with reason"],
  ],
  group_no_rule: [
    "Directory group “Finance external”: no rule",
    (f) => "The group rules have no role for this group, so its " + f.detail + " people get no access.",
    ["Leave without access", "Ask for a rule"],
  ],
  one_owner: [
    "Northwind has only one owner",
    () =>
      "If A. Okafor cannot sign in, nobody can manage access. This finding is about A. Okafor’s own access, so T. Weber decides it. The choice is a recommendation. Nobody can be made owner here.",
    ["Ask for a second owner", "Accept for now"],
  ],
};
const FW_ = {
    ended: "Access has ended",
    ends_soon: "Ends soon",
    not_used: "Not used",
    group_no_rule: "Group without a rule",
    one_owner: "Only one owner",
  },
  KW = { person: "Person", external: "Outside reviewer", service: "Service account" };
const FD = (f) =>
  f.code === "ended"
    ? "Access ended " + DL(f.detail)
    : f.code === "ends_soon"
      ? "Ends in " + PL(f.detail, "day")
      : f.code === "not_used"
        ? "Not used for " + PL(f.detail, "day")
        : f.code === "group_no_rule"
          ? "Group without a rule, " + PL(f.detail, "person").replace("persons", "people")
          : "Only one owner";
const SIGN = {
  same: ["4102, same address", {}],
  neu: ["4102, new address", { address: "address-9" }],
  eq: ["4102, with E. Quist’s address", { address: "address-2" }],
  oth: ["4111", { subject: "4111" }],
  dir: ["Another directory", { issuer: "other" }],
  dirn: ["Another directory", { issuer: "other", address: "address-9" }],
  gone: ["4098", { subject: "4098", address: "address-3" }],
  join: ["4107", { subject: "4107", address: "address-7" }],
  unp: ["4107", { subject: "4107", address: "address-7", addressProved: false }],
};
const SGN = (k) => {
  const r = G.identify({ issuer: G.ISSUER, subject: "4102", address: "address-1", addressProved: true, ...(SIGN[k] || SIGN.same)[1] });
  if (r.ok === "existing")
    return {
      ok: 1,
      t:
        "This is I. Falk (demo)." +
        (r.addressChanged
          ? " The address changed, but the directory number is the same." +
            (k === "eq" ? " E. Quist’s account is not touched and the two are not joined." : "")
          : ""),
    };
  if (r.ok === "new_person") return { ok: 1, t: "This is a new person. They still need an invitation. Until then they have no access." };
  return {
    ok: 0,
    t:
      r.refused === "address_in_use"
        ? "Refused. This address belongs to another account. The accounts were not joined. An administrator must decide."
        : r.refused === "account_disabled"
          ? "Refused. This account was closed."
          : "Refused. The address is not proved yet.",
  };
};
const SIL = "While the access check does not answer, every action is refused.",
  HELD = "the evidence is withheld until a reason is changed";
const OUT = "2026-12-15T10:45:00Z",
  OLDS = "2026-12-15T03:00:00Z";
const EMW = { external_no_end: "an outside reviewer has access without an end date", one_owner: "there is only one owner" };
const EMR = () => {
  const q = G.review("EM");
  return (
    "Eastmere’s own review has " +
    q.checked +
    " entries and " +
    q.findings.length +
    " findings. They are: " +
    AND(q.findings.map((f) => EMW[f.code] || "another finding")) +
    ". Neither review contains anything of the other."
  );
};
const TTL = {
  "LNK-0071": "Until 31 Dec 2026, 17:00 UTC",
  "SCH-024": "Weekly close, due 21 Dec 2026",
  "RPT-0071": "Close summary, version 1",
};

const START = () => ({
  who: "AO",
  to: "reader",
  own: "",
  led: [],
  late: false,
  seen: false,
  al: false,
  ck: "none",
  dir: "ok",
  last: "",
  emp: false,
  el: {},
  rq: { until: G.REQUESTS[0].until, reason: G.REQUESTS[0].reason, was: [] },
  rd: "",
  rt: "",
  rr: "",
  re: false,
  nr: "",
  dec: {},
  was: {},
  fo: "",
  fc: "",
  fr: "",
  ed2: false,
  oa: "rem",
  oo: "none",
  sg: "10:30",
  nw: "11:00",
  si: false,
  sk: "same",
  gv: "2",
  op: "NW:PRJ-028",
  md: false,
  rl: false,
  mt: false,
  ev: false,
  tx: false,
  em: false,
  lm: false,
  mg: {},
  err: {},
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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const w_ = s.who,
      shut = w_ === "JP" || w_ === "MH",
      ao = w_ === "AO",
      tw = w_ === "TW",
      eq = w_ === "EQ",
      neu = shut || ["denied", "loading"].includes(s.tab),
      err = s.err || {},
      mg = s.mg || {},
      emp = !!s.emp,
      old = s.dir === "old",
      down = s.dir === "down",
      nm = PP[w_];
    const F0 = () => ({ mg: {}, err: {}, fo: "", fc: "", fr: "", ed2: false, nr: "", re: false });
    const once = (f) => (e) => {
        if (!e || !(e.detail > 1)) f(e);
      },
      sayA = (at) => (mg.at === at ? mg.t : "");
    const flip = (a, on, off) => ({
      [a + "O"]: !!s[a],
      [a + "P"]: s[a] ? "true" : "false",
      [a + "T"]: s[a] ? off : on,
      [a + "F"]: once(() => set({ [a]: !s[a] })),
    });
    const rec = (a_, t, at, msg, o) => {
      set(
        Object.assign({ log: [...(s.log || []), { t: DL(G.NOW) + ", " + nm + ": " + t, a_ }], err: {} }, o || {}, { mg: { at, t: msg } }),
      );
      foc("mg" + at + "1517");
    };
    const tell = (at, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc("mg" + at + "1517");
    };
    const mute = down && !!s.si,
      quiet = (at) => {
        if (mute) tell(at, "The access check does not answer. Nothing changed.");
        return mute;
      }; // asked before every action
    const wrong = (k, t, id) => {
      set({ err: { [k]: t }, mg: {} });
      foc(id);
    };

    // ---- the preview: one status function
    const all_ = s.late ? [...G.ITEMS, G.LATE] : G.ITEMS,
      seenI = s.seen ? all_ : G.ITEMS,
      own = s.own || null,
      cp = G.compare("preparer", s.to, seenI, own),
      stale_ = s.late && !s.seen;
    const pv = G.preview({ account: "IF", from: "preparer", to: "reader", event: "EV-2", mapping: 2, newOwner: own }, seenI),
      act_ = s.led.find((x) => x.key === KEY) || null,
      gone_ = s.led.filter((x) => x.key !== KEY),
      trial = G.receipt(s.led, KEY, pv, all_);
    const st = emp
      ? "emp"
      : old
        ? "old"
        : s.to !== "reader"
          ? "whatif"
          : stale_
            ? "late"
            : !act_
              ? own
                ? "ready"
                : "choose"
              : trial.repeat
                ? "done"
                : "differs";
    const n_ = cp.total,
      cu = cp.lost === n_ ? "all " + n_ + " items" + (stale_ ? " in this list" : "") : cp.lost + " of " + n_ + " items",
      owT = own ? "continues under " + G.NAME[own] : "pauses";
    const hT = !cp.changed
      ? "As project lead, I. Falk would lose nothing. Nothing is applied."
      : (s.to === "reader" ? "As read-only, " : s.to === "none" ? "If they leave, " : "As " + RN(s.to).toLowerCase() + ", ") +
        "I. Falk would lose " +
        cu +
        (cp.reduced ? " and keep less of " + cp.reduced : "") +
        (cp.mixed ? ", and one item both loses and gains rights" : "") +
        ". Nothing is applied.";
    const dirW =
      "The directory moved I. Falk (demo) to “Quarter close readers” on " +
      DT("2026-12-15T08:40:00Z") +
      ". By the group rules, version 2, that is read-only.";
    const hP =
      (old
        ? "The directory was last read on " + DT(OLDS) + ". What changed since then is not known here, so this is only a what-if."
        : s.to === "reader"
          ? dirW
          : "This is a what-if. The directory says read-only.") + (stale_ ? " JOB-0142 is not in this list yet." : "");
    const nxS = {
      old: [
        "Read the directory again first.",
        "The last reading is 8 h old. A preview can be recorded only on data of at most 4 h (proposed limit).",
      ],
      whatif: [
        "Go back to read-only before you record anything.",
        "Only the role that follows from the directory can be recorded." + (stale_ ? " Then refresh the preview." : ""),
      ],
      late: ["Refresh the preview.", "JOB-0142 started to wait at 11:02 UTC, after this preview was made. It is not in the list yet."],
      choose: [
        "Choose who takes over the weekly report.",
        "Otherwise SCH-024 pauses. It is first due 21 Dec 2026, 09:00 UTC. You can also record the preview without an owner.",
      ],
      ready: ["Record the preview.", "SCH-024 " + (own ? "would continue under " + G.NAME[own] : "") + ". I. Falk loses it all the same."],
      done: ["Nothing is left to decide on this preview.", "A preview changes no access. The change itself cannot be applied here."],
      differs: !act_
        ? ["", ""]
        : act_.n !== n_
          ? [
              "Withdraw " + act_.id + ", then record again. It does not cover JOB-0142.",
              act_.id + " was recorded with " + act_.n + " items. The preview now has " + n_ + ".",
            ]
          : [
              "Withdraw " + act_.id + ", or go back to the choice it was recorded with.",
              act_.id +
                " was recorded with " +
                act_.changed +
                " changes, and SCH-024 " +
                act_.ow +
                ". What you see now is different, and the receipt does not cover it.",
            ],
      emp: ["", ""],
    }[st];
    if (mute && ["late", "choose", "ready", "differs"].includes(st)) nxS[1] += " " + SIL;
    const chO = (o) => set(Object.assign({ mg: {}, err: {} }, o));
    const doRec = () => {
      if (!ao || !G.can(w_, "record").ok) {
        tell("P", "Only A. Okafor can record a preview. Nothing changed.");
        return;
      }
      if (quiet("P")) return;
      if (st === "old" || st === "whatif" || st === "emp") {
        tell("P", nxS[0] + " Nothing was recorded.");
        return;
      }
      const r = trial;
      if (r.refused) {
        tell(
          "P",
          r.refused === "preview_out_of_date"
            ? "Something changed after this preview. Nothing was recorded. Refresh the preview."
            : (act_ ? act_.id : "A receipt") + " already covers this change with other content. Nothing was recorded.",
        );
        return;
      }
      if (r.repeat) {
        tell("P", r.receipt.id + " again. There is still only one receipt for this change.");
        return;
      }
      rec(
        "dir",
        "recorded preview DRY-0117 as " + r.receipt.id + " with " + r.receipt.changed + " changes. SCH-024 " + owT + ".",
        "P",
        r.receipt.id + " recorded (simulated). I. Falk is still an analyst.",
        { led: r.ledger.map((x) => (x === r.receipt ? { ...x, ow: owT, n: pv.rows.length } : x)) },
      );
    };
    const doWd = () => {
      if (!ao || !act_) return;
      if (quiet("P")) return;
      rec("dir", "withdrew " + act_.id + ".", "P", act_.id + " is withdrawn. It stays listed below. You can record the preview again.", {
        led: s.led.map((x) => (x === act_ ? { ...x, key: "withdrawn-" + x.id } : x)),
      });
    };
    const doRf = () => {
      if (!ao || !stale_) return;
      if (quiet("P")) return;
      const q = G.compare("preparer", "reader", all_, own);
      rec(
        "dir",
        "refreshed the preview. " + q.total + " items, " + q.changed + " change.",
        "P",
        "The preview now has " +
          q.total +
          " items. " +
          q.changed +
          " change, " +
          q.lost +
          " are lost." +
          (act_ ? " " + act_.id + " does not cover JOB-0142." : "") +
          (s.ck === "none" ? "" : " Trying the items again starts over."),
        { seen: true, ck: "none" },
      );
    };
    const doSync = () => {
      if (!ao || !old) return;
      rec("dir", "read the directory again.", "D", "The directory was read again (simulated). Two changes of 08:40 UTC are pending.", {
        dir: "ok",
        last: G.NOW,
      });
    };
    const grp = ["lost", "mixed", "reduced", "gained", "same"]
      .map((e) => ({
        h: GRP[e][0] + ", " + cp.rows.filter((r) => r.effect === e).length,
        c: e === "same" ? GRY : GRP[e][1],
        n: cp.rows.filter((r) => r.effect === e).length,
        x: cp.rows
          .filter((r) => r.effect === e)
          .map((r) => ({
            id: r.id,
            k: r.kind,
            t: TTL[r.id] || r.title,
            a: NOWT[r.id] || RL_(r.before),
            b:
              r.id === "SCH-024" && r.effect === "lost" && own
                ? "No longer theirs"
                : r.effect === "same" && NOWT[r.id]
                  ? NOWT[r.id]
                  : RL_(r.after),
            nt:
              r.effect === "same"
                ? r.id === "RUN-2370"
                  ? "Still says “Run by I. Falk”"
                  : r.id === "FIL-0071"
                    ? "No change"
                    : ""
                : r.id === "PRJ-028" && r.effect === "reduced"
                  ? "Cannot change or run"
                  : r.note,
            bd: "1px " + GRP[e][2] + " " + GRP[e][1],
            bg: e === "lost" ? "transparent" : "var(--s3)",
            c: e === "lost" ? REDC : "var(--tx)",
          })),
      }))
      .filter((q) => q.n);
    const made = cp.rows.map((r) => ({
      k: r.id,
      v:
        (r.kind === "Project" ? "Created" : r.kind === "Waiting job" ? "Waiting since" : "Made") +
        " " +
        DT(r.at) +
        " by " +
        r.by +
        (r.id === "RPT-0071"
          ? ". Approved by M. Haddad on 11 Dec 2026, 10:00 UTC"
          : r.id === "SCH-024"
            ? ". Due 21 Dec 2026, 09:00 in London, which is 09:00 UTC"
            : ""),
    }));
    const toN = {
      reader: "",
      auditor:
        "An auditor has the same rights inside a project as read-only today. The proposed difference is that an auditor also sees the access review.",
      validator: "I. Falk made RUN-2370, so they could never review that run themselves.",
      none: "Finished runs keep the name of the person who ran them.",
      lead: "The directory can never make someone project lead. That takes a request for higher access, further down.",
    }[s.to];
    const takeN = ["MH", "EXT-03", "EXT-02"].map((x) => [x, G.takeOver(x)]),
      takeT =
        "R. Lindqvist, E. Quist and A. Okafor can take it over. " +
        AND(takeN.filter((x) => x[1].refused === "role_cannot_schedule").map((x) => PP[x[0]] || x[0])) +
        " cannot: no schedules in their role. " +
        AND(takeN.filter((x) => x[1].refused === "no_access").map((x) => x[0])) +
        " has no access.";
    // ---- trying each changed item again, on a test copy
    const need = cp.rows.filter((r) => r.loses.length),
      ans =
        s.ck === "none"
          ? {}
          : Object.fromEntries(
              need.map((r) => [
                r.id,
                s.ck === "link" && r.id === "LNK-0071" ? "open" : s.ck === "one" && r.id === "JOB-0141" ? undefined : "denied",
              ]),
            ),
      cf = G.confirm(cp.rows, ans),
      cfOk = cf.confirmed && !stale_;
    const cfT = !cf.need
      ? "Nothing changes, so there is nothing to try."
      : cfOk
        ? cf.denied + " of " + cf.need + " refused. Confirmed on the test copy."
        : cf.confirmed
          ? cf.denied + " of " + cf.need + " refused. Not confirmed. JOB-0142 is not in this list yet, so it was not tried."
          : cf.denied +
            " of " +
            cf.need +
            " refused. Not confirmed." +
            (cf.open.length ? " " + AND(cf.open) + " still opens." : "") +
            (cf.unchecked.length && cf.unchecked.length < cf.need
              ? " " + AND(cf.unchecked) + " was not tried. Not tried is not refused."
              : cf.unchecked.length
                ? " Nothing has been tried yet."
                : "");
    const cks = need.map((r) => ({
      a: r.id,
      b:
        r.kind +
        ": " +
        (NOWT[r.id]
          ? { "LNK-0071": "open the link", "SCH-024": "send the report as its owner" }[r.id] || "start the job"
          : r.loses.map((x) => SHORT[x]).join(", ")) +
        (r.after.length ? ". Reading must still work" : ""),
      c: ans[r.id] === "denied" ? "Refused" : ans[r.id] === "open" ? "Still opens" : "Not tried",
      col: ans[r.id] === "denied" ? TEA : ans[r.id] === "open" ? REDC : GRY,
    }));
    // ---- directory
    const last = old ? OLDS : s.last || G.LASTSYNC,
      sy = G.sync(last),
      evs = G.EVENTS.filter((e) => Date.parse(e.at) <= Date.parse(last) && (!emp || e.confirmedAt)),
      oc = evs.map((e) => ({ e, o: G.outcome(e) })),
      pend = oc.filter((x) => x.o.state === "pending"),
      stop = oc.filter((x) => x.o.state === "stopped"),
      conf = oc.filter((x) => x.o.state === "confirmed");
    const pendL = pend.map(({ e, o }) =>
      e.what === "mover"
        ? {
            t: "I. Falk (demo) moved",
            p: "Directory number " + e.subject + ", now in “" + e.groups[0] + "”. Would become " + RN(o.role).toLowerCase() + ".",
          }
        : {
            t: "A new person joined",
            p:
              "Directory number " +
              e.subject +
              ", in “" +
              e.groups[0] +
              "”. Would become " +
              RN(o.role).toLowerCase() +
              " after an invitation. No access yet.",
          },
    );
    const stopL = stop.map(({ e, o }) =>
      o.why === "address_in_use"
        ? {
            t: "A new person has I. Falk’s address",
            p:
              "Directory number " +
              e.subject +
              ". The address belongs to another account. The two were not joined. An administrator must decide.",
          }
        : { t: "Group “" + e.groups[0] + "” has no rule", p: "Its " + e.people + " people get no access." },
    );
    const confL = conf.map(({ e, o }) => ({
      t: "A person left, " + o.receipt,
      p:
        "Directory number " +
        e.subject +
        ". Left on " +
        DT(e.at) +
        ". Confirmed at " +
        HM(e.confirmedAt) +
        " UTC, after each of their items was tried again and refused, on a test copy.",
    }));
    // ---- higher access
    const E1 = s.el["ELV-0001"],
      E2 = s.el["ELV-0002"],
      dec_ = Object.keys(s.el),
      R1 = { ...G.REQUESTS[0], until: s.rq.until, reason: s.rq.reason },
      R2 = G.REQUESTS[1],
      gr = E1 && E1.grant,
      openR = emp ? [] : G.REQUESTS.filter((r) => !s.el[r.id]),
      noAp = openR.filter((r) => !G.approvers(r).length).length;
    const rd = (r) =>
      kv([
        ["Asked by", G.NAME[r.by] + ", " + DT(r.at)],
        ["Role", RN(r.from) + " to " + RN(r.to).toLowerCase()],
        ["Ends", DT(r.until)],
        ["Reason", r.reason],
      ]);
    const doOk = () => {
      if (!ao || E1) return;
      if (quiet("E")) return;
      const r = G.elevate(R1, w_, G.NOW, G.MEMBERS, dec_);
      if (r.refused) {
        tell("E", (REF[r.refused] || "Refused.") + " Nothing changed.");
        return;
      }
      rec(
        "eq",
        "approved ELV-0001 (simulated). E. Quist (demo) would be project lead until " +
          DT(R1.until) +
          ". Reason of the request: " +
          dot(R1.reason),
        "E",
        "Approved (simulated). E. Quist would be project lead for " + G.span(r.ok.minutes) + " and then analyst again.",
        { el: { ...s.el, "ELV-0001": { as: "ok", grant: r.ok } }, nr: "" },
      );
    };
    const doNo = () => {
      if (!ao || E1) return;
      if (quiet("E")) return;
      const q = s.nr.trim();
      if (!q) {
        wrong("nr", "Write a reason. E. Quist will see it.", "nr1517");
        return;
      }
      rec("eq", "refused ELV-0001. Reason: " + dot(q), "E", "Refused. E. Quist stays analyst.", {
        el: { ...s.el, "ELV-0001": { as: "no", why: q } },
        nr: "",
      });
    };
    const doOwn = () => {
      if (!ao || E2) return;
      if (quiet("O")) return;
      const r = G.elevate(R2, w_, G.NOW, G.MEMBERS, dec_);
      tell("O", (REF[r.refused] || "Refused.") + " Nothing changed.");
    };
    const doOut = () => {
      if (!ao || E2) return;
      if (quiet("O")) return;
      rec(
        "own",
        "withdrew their own request ELV-0002.",
        "O",
        "ELV-0002 is withdrawn (simulated). Ask M. Haddad to check the close result.",
        { el: { ...s.el, "ELV-0002": { as: "out" } } },
      );
    };
    const opRe = () => {
      set({ re: true, rd: s.rq.until.slice(0, 10), rt: s.rq.until.slice(11, 16), rr: s.rq.reason, err: {}, mg: {} });
      foc("rd1517");
    };
    const doRe = () => {
      if (!eq || E1 || !s.re) return;
      if (quiet("E")) return;
      const tm = /^(\d{1,2}):(\d\d)$/.exec(s.rt.trim()),
        t_ = tm && +tm[1] < 24 && +tm[2] < 60 ? tm[1].padStart(2, "0") + ":" + tm[2] : null;
      if (!WD(s.rd) || DL(s.rd + "T00:00:00Z") === "" || new Date(s.rd + "T00:00:00Z").toISOString().slice(0, 10) !== s.rd) {
        wrong("rd", "Enter a real date, from 15 to 22 Dec 2026.", "rd1517");
        return;
      }
      if (!t_) {
        wrong("rt", "Enter a time in UTC, such as 17:00.", "rt1517");
        return;
      }
      const u = s.rd + "T" + t_ + ":00Z",
        q = s.rr.trim(),
        r = G.elevate({ ...R1, until: u, reason: q }, "AO", G.NOW, G.MEMBERS, dec_);
      if (r.refused === "reason_missing") {
        wrong("rr", "Write a reason. A. Okafor decides on it.", "rr1517");
        return;
      }
      if (r.refused === "end_in_past") {
        wrong(s.rd === "2026-12-15" ? "rt" : "rd", REF.end_in_past, (s.rd === "2026-12-15" ? "rt" : "rd") + "1517");
        return;
      }
      if (r.refused === "too_long") {
        wrong(s.rd === "2026-12-22" ? "rt" : "rd", REF.too_long, (s.rd === "2026-12-22" ? "rt" : "rd") + "1517");
        return;
      }
      if (r.refused) {
        tell("E", (REF[r.refused] || "Refused.") + " Nothing changed.");
        return;
      }
      if (u === s.rq.until && q === s.rq.reason) {
        tell("E", "This is the same request. Nothing was changed.", { re: false });
        return;
      }
      rec(
        "eq",
        "changed ELV-0001. It now ends " + DT(u) + ". Reason: " + dot(q),
        "E",
        "ELV-0001 is changed (simulated). A. Okafor decides on exactly this content.",
        { re: false, rq: { until: u, reason: q, was: [...s.rq.was, "ends " + DT(s.rq.until) + ", reason: " + dot(s.rq.reason)] } },
      );
    };
    const doWe = () => {
      if (!eq || E1) return;
      if (quiet("E")) return;
      rec("eq", "withdrew ELV-0001.", "E", "ELV-0001 is withdrawn. You stay analyst.", {
        re: false,
        el: { ...s.el, "ELV-0001": { as: "out" } },
      });
    };
    const e1T = !E1
      ? eq
        ? "Waits for A. Okafor."
        : "Waits for your decision."
      : E1.as === "ok"
        ? "Approved (simulated)."
        : E1.as === "no"
          ? "Refused by A. Okafor. Reason: " + dot(E1.why)
          : "Withdrawn by E. Quist.";
    const MSB = (t) => new Date(Date.parse(t) - 1000).toISOString().slice(0, 19) + "Z",
      grL = gr
        ? [MSB(gr.from), gr.from, MSB(gr.until), gr.until].map((t) => ({ k: DL(t) + ", " + t.slice(11, 19), v: RN(G.roleNow(gr, t)) }))
        : [];
    // ---- access list
    const acc = G.MEMBERS.filter((m_) => m_.org === "NW").map((m_) => {
        const lv = G.live(m_),
          up = m_.id === "EQ" && gr,
          dn = m_.last ? Math.floor((Date.parse(G.NOW) - Date.parse(m_.last)) / 86400000) : null,
          q = !lv
            ? "Ended"
            : up
              ? "Project lead until " + DL(gr.until).replace(/ \d+$/, "") + ", simulated"
              : m_.id === "IF" && !old && !emp
                ? "Change pending"
                : dn > G.LIMITS.dormantAfterDays
                  ? "Not used, " + dn + " days"
                  : m_.until && Date.parse(m_.until) - Date.parse(G.NOW) < 30 * 86400000
                    ? "Ends in " + Math.floor((Date.parse(m_.until) - Date.parse(G.NOW)) / 86400000) + " days"
                    : "";
        return {
          a: G.NAME[m_.id] || m_.id + (m_.kind === "external" ? ", outside reviewer" : ", nightly export"),
          b: RN(m_.role) + ({ AO: ". Owner of the organisation", MH: ". Reviewer in Northwind" }[m_.id] || ""),
          c: m_.until ? DL(m_.until) + ", " + HM(m_.until) : "No end date",
          d: DL(m_.last) + ", " + HM(m_.last),
          e: q || "Active",
          col: !lv || /^Not/.test(q) ? REDC : q ? AMB : GRY,
        };
      }),
      nA = acc.filter((x) => x.e !== "Ended").length;
    const rights = ["lead", "preparer", "validator", "auditor", "reader", "service"].map((r) => ({
      a: RN(r),
      b: RL_(G.ROLES[r].rights),
      c: G.mayMap(r).ok
        ? r === "auditor"
          ? "Allowed, but no rule uses it yet"
          : "Yes, with a rule"
        : "Never. By request and approval only",
    }));
    // ---- the only owner
    const ows = [
        { id: "AO", role: "owner", disabled: false },
        { id: "RL", role: "member", disabled: false },
        ...({
          none: [],
          adm: [{ id: "X", role: "admin", disabled: false }],
          off: [{ id: "X", role: "owner", disabled: true }],
          on: [{ id: "X", role: "owner", disabled: false }],
        }[s.oo] || []),
      ],
      oR = G.ownerChange(ows, "AO", s.oa === "rem" ? "remove" : "role", { rem: null, rdr: "viewer", adm: "admin", keep: "owner" }[s.oa]);
    const oT =
        oR.ok === "no_change"
          ? "Nothing changes. A. Okafor stays owner."
          : oR.ok
            ? "Allowed by the rule, because a second owner can sign in. This page changes nothing."
            : "Refused. A. Okafor is the only owner who can sign in.",
      oP = oR.ok
        ? ""
        : s.oo === "none"
          ? "Add a second owner first. An extra administrator is not enough."
          : s.oo === "adm"
            ? "The added administrator is not an owner, so that is not enough. Add a second owner first."
            : "The second owner’s account is closed, so it does not count. Add an owner who can sign in.";
    // ---- outage
    const wk = G.work(D15 + s.sg + ":00Z", D15 + s.nw + ":00Z", OUT, !s.si),
      wkP = { "10:30": "A. Okafor", "09:50": "This person" }[s.sg] || "A new person",
      wkT =
        wkP +
        (wk.ok
          ? " can work until " + HM(wk.until) + " UTC, then not until the directory is back."
          : {
              no_new_sign_in: " cannot sign in. The directory does not answer.",
              ended_no_new_sign_in:
                " has been out since " +
                HM(new Date(Date.parse(D15 + s.sg + ":00Z") + 3600000)) +
                " UTC and cannot sign in until the directory is back.",
              check_silent: " is stopped at once. Every request is refused while the check itself does not answer.",
              sign_in_again: " must sign in again.",
            }[wk.why]),
      wkA = G.work(D15 + "10:30:00Z", D15 + s.nw + ":00Z", OUT, !s.si),
      wkE = " Only emergency access would help, and it does not exist yet.",
      wkD =
        "New people and directory removals wait. " +
        (wkA.ok
          ? "Urgent removals have to be done by hand before " +
            HM(wkA.until) +
            " UTC (proposed). After that only emergency access would help, and it does not exist yet."
          : s.si
            ? "No removal can be done by hand while the check is silent." + wkE
            : "A. Okafor’s session has ended, so no removal can be done by hand." + wkE);
    // ---- access review
    const rv0 = G.review("NW"),
      rv = old ? { ...rv0, findings: rv0.findings.filter((f) => f.code !== "group_no_rule") } : rv0,
      left = G.leftOpen(rv, s.dec),
      nF = rv.findings.length,
      kn = old ? "known " : "",
      GNK = "Group findings are not known until the directory is read again.",
      ev = G.evidence(rv, s.dec),
      allT = (e) => "All " + nF + " " + kn + "findings are decided" + (e.refused ? ", but " + HELD : "") + "." + (old ? " " + GNK : "");
    const doF = (f) => () => {
      if (!G.can(w_, "findings").ok) return;
      if (quiet("R")) return;
      const q = s.fr.trim(),
        r = G.decide(rv, s.dec, f.key, w_, s.fc, q);
      if (r.refused) {
        if (r.refused === "choice_missing") wrong("fc", "Choose one of the answers.", "fg1517");
        else if (r.refused === "reason_missing") wrong("fr", "Write a reason.", "fr1517");
        else
          tell(
            "R",
            (r.refused === "own_access"
              ? "This finding is about your own access. T. Weber decides it."
              : "Only " + G.NAME[f.decider] + " decides this finding.") + " Nothing changed.",
          );
        return;
      }
      const o_ = s.dec[f.key];
      if (o_ && o_.choice === s.fc && o_.reason === q) {
        tell("R", "This is the same decision. Nothing was changed.", { ed2: false, fc: "", fr: "" });
        return;
      }
      const lf = G.leftOpen(rv, r.done).length;
      rec(
        "rev",
        "decided “" + FW_[f.code] + "”: " + s.fc + ". Reason: " + dot(q),
        "R",
        "Decision noted (simulated): " + s.fc + ". " + (lf ? PL(lf, kn + "finding") + " still open." : allT(G.evidence(rv, r.done))),
        {
          dec: r.done,
          was: o_ ? { ...s.was, [f.key]: [...(s.was[f.key] || []), o_.choice + ". Reason: " + dot(o_.reason)] } : s.was,
          fc: "",
          fr: "",
          ed2: false,
          fo: "",
        },
      );
    };
    const fnd = rv.findings.map((f, i) => {
      const id = "f" + i + "1517",
        d = s.dec[f.key],
        mine = w_ === f.decider,
        x = ex(id, s.fo, id),
        form = mine && (!d || s.ed2);
      return {
        ...x,
        tog: once(() => set({ fo: s.fo === id ? "" : id, fc: "", fr: "", ed2: false, err: {}, mg: {} })),
        t: FT[f.code][0],
        st: d ? "Decided: " + d.choice : "Open. " + G.NAME[f.decider] + " decides",
        col: d ? TEA : AMB,
        p: FT[f.code][1](f),
        has: !!d,
        d: d
          ? kv([
              ["Decision", d.choice],
              ["Reason", d.reason],
              ["By", G.NAME[d.who] + ", " + DL(G.NOW)],
              ...(s.was[f.key] || []).map((q, j) => ["Earlier answer " + (j + 1), q]),
            ])
          : [],
        form,
        cs: form ? FT[f.code][2].map((c) => ch(s.fc === c, c, () => set({ fc: c, err: {}, mg: {} }))) : [],
        sv: once(doF(f)),
        chg: mine && !!d && !s.ed2,
        ce: once(() => {
          set({ ed2: true, fc: d ? d.choice : "", fr: d ? d.reason : "", err: {}, mg: {} });
          foc("fr1517");
        }),
        no: !mine,
        nt:
          f.code === "one_owner" && ao
            ? "This finding is about your own access. T. Weber decides it."
            : "Only " + G.NAME[f.decider] + " decides this finding.",
        nb: "Continue as " + G.NAME[f.decider] + " (demo)",
        ng: once(() => {
          set(Object.assign(F0(), { who: f.decider, fo: id }));
          foc(id);
        }),
      };
    });
    const evBT = !ev.refused
        ? ""
        : "The evidence is withheld. " +
          ev.keys
            .map((k) => {
              const f = rv.findings.find((q) => q.key === k) || {},
                t = "“" + FW_[k.split(":").pop()] + "”";
              return (
                (f.decider === w_
                  ? "Correct the finding " + t + ". Its reason contains "
                  : (G.NAME[f.decider] || "Its author") + " has to change the reason of " + t + ". It contains ") +
                AND(ev.words[k].map((x) => "“" + x + "”")) +
                "."
              );
            })
            .join(" ") +
          " Names and record numbers would show who stands behind a reference.",
      erow = ev.refused
        ? []
        : ev.body.rows.map((r) => ({
            a: r.ref,
            b: KW[r.kind],
            c: r.role,
            d: r.ends ? DT(r.ends) : "No end date",
            e: r.findings.length ? r.findings.map((x) => FW_[x]).join(", ") : "None",
          })),
      efnd = ev.refused ? [] : ev.body.findings.map((f) => ({ a: f.about, b: FD(f), c: f.decision, d: f.reason || "None yet" }));
    const nextF = () => {
      const i = rv.findings.findIndex((f) => !s.dec[f.key] && f.decider === w_);
      return i < 0 ? null : "f" + i + "1517";
    };
    // a saved reason that withholds the evidence: only its author can change it
    const bad = ev.refused ? rv.findings.filter((f) => ev.keys.includes(f.key)) : [],
      WHY = (f) => "“" + FW_[f.code] + "”",
      mineB = bad.find((f) => f.decider === w_),
      othB = bad
        .filter((f) => f.decider !== w_)
        .map((f) => " The evidence is withheld until " + G.NAME[f.decider] + " changes the reason of " + WHY(f) + ".")
        .join(""),
      fixB = mineB
        ? [
            "Change the reason of " + WHY(mineB),
            "It contains " + AND(ev.words[mineB.key].map((x) => "“" + x + "”")) + ", so the redacted evidence is withheld.",
            "Open the finding",
            "fr1517",
            {
              fo: "f" + rv.findings.indexOf(mineB) + "1517",
              ed2: true,
              fc: s.dec[mineB.key].choice,
              fr: s.dec[mineB.key].reason,
              err: {},
              mg: {},
            },
          ]
        : null;
    // ---- what waits for the person, used by the Next step tab
    const go2 = (id, o) => () => {
        set(Object.assign({ tab: "primary" }, o || {}));
        foc(id);
      },
      f1 = nextF();
    const after = !E1
      ? [
          "E. Quist’s request waits for your decision",
          "E. Quist (demo) asks to be project lead until " + DT(R1.until) + ". You can approve or refuse it.",
          "Open the request",
          "nr1517",
        ]
      : f1
        ? [
            "Decide the open findings of AR-2026-Q4",
            PL(left.length, "finding") +
              " of " +
              nF +
              " " +
              (left.length === 1 ? "is" : "are") +
              " open. The review is due 31 Dec 2026." +
              (left.includes("owner:one_owner") ? " T. Weber decides the one about the only owner." : ""),
            "Open the next finding",
            f1,
            { fo: f1, fc: "", fr: "", ed2: false, err: {}, mg: {} },
          ]
        : fixB
          ? fixB
          : !E2
            ? [
                "Withdraw your own request",
                "Nobody can approve ELV-0002. M. Haddad can check the result instead.",
                "Open your request",
                "e21517",
              ]
            : [
                "Nothing waits for you",
                (left.length
                  ? "One finding of AR-2026-Q4 is still open. T. Weber decides it."
                  : "All findings of AR-2026-Q4 are decided.") +
                  othB +
                  " Nothing on this page was applied.",
                "Go back to the preview",
                "hd1517",
              ];
    const nT = eq
      ? emp || E1
        ? ["Nothing waits for you", emp ? "You have no open request." : "ELV-0001 is closed. " + e1T, "Go back to the page", "hd1517"]
        : [
            "A. Okafor decides on your request",
            "You asked to be project lead until " + DT(R1.until) + ". Until it is approved you stay analyst.",
            "Open your request",
            "e11517",
          ]
      : tw
        ? emp
          ? ["Nothing waits for you", "AR-2026-Q4 is closed in this example.", "Go back to the page", "hd1517"]
          : f1
            ? [
                "Decide the finding about the only owner",
                "A. Okafor may not decide it, because it is about their own access.",
                "Open the finding",
                f1,
                { fo: f1, fc: "", fr: "", ed2: false, err: {}, mg: {} },
              ]
            : fixB
              ? fixB
              : [
                  "Nothing waits for you",
                  "You decided the finding that is yours." +
                    (left.length ? " A. Okafor decides the other " + (left.length === 1 ? "one." : left.length + ".") : "") +
                    othB +
                    (old ? " " + GNK : ""),
                  "Go back to the review",
                  "hd1517",
                ]
        : emp
          ? ["Nothing waits for you", "This is the example without open changes.", "Go back to the page", "hd1517"]
          : st === "done"
            ? after
            : st === "old"
              ? [nxS[0].replace(/\.$/, ""), nxS[1], "Go to the message about the directory", "bn1517"]
              : [
                  nxS[0].replace(/\.$/, ""),
                  nxS[1],
                  {
                    whatif: "Go to the role choice",
                    late: "Go to the preview",
                    choose: "Choose a new owner",
                    ready: "Go to the preview",
                    differs: "Go to the receipt",
                  }[st],
                  st === "choose" || st === "ready" ? "ow1517" : st === "whatif" ? "hd1517" : "nx1517",
                ];
    if (mute && nT[0] !== "Nothing waits for you" && !(ao && st === "whatif") && !nT[1].includes(SIL)) nT[1] += " " + SIL;
    if (shut && s.tab !== "primary")
      Object.keys(base.is).forEach((q) => {
        base.is[q] = q === "denied";
      }); // the same card on every tab
    const lg = (s.log || []).filter((l) => !l.a_ || ao || (tw && l.a_ === "rev") || (eq && l.a_ === "eq"));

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
        flip("md", "Show who made each item, and when", "Hide who made each item"),
        flip("al", "Show the whole list", "Show only what needs attention"),
        flip("rl", "Show what each role may do", "Hide what each role may do"),
        flip("mt", "Show how a person and a group are matched", "Hide how a person and a group are matched"),
        flip("ev", "Show the redacted evidence", "Hide the redacted evidence"),
        flip("tx", "Show the evidence as text", "Hide the text"),
        flip("em", "Show the emergency steps", "Hide the emergency steps"),
        flip("lm", "Show who sees this and the open limits", "Hide who sees this and the open limits"),
        {
          ok: !shut && !emp,
          shut,
          tw: tw && !emp,
          full: ao && !emp,
          ao,
          revw: (ao || tw) && !emp,
          eqv: eq && !emp,
          emV: !shut && emp,
          emA: ao && emp,
          any: !shut,
          list: ao,
          hdP: !neu,
          prj: "PRJ-028",
          crumb: neu ? "/workspace" : "/workspace/access and /admin (proposed page)",
          h1T: neu
            ? "Access"
            : eq
              ? "Your access to Quarter Close Trial (demo)"
              : tw
                ? "Access review of Quarter Close Trial (demo)"
                : "Who may do what in Quarter Close Trial (demo)",
          h1P: (neu ? "" : "Northwind Analytics (demo), PRJ-028. ") + "Demo clock 15 Dec 2026, 11:00 UTC. Fictional data.",
          k1: String(nA),
          k1s: "1 more has ended",
          k2: old ? "Not known" : String(pend.length),
          k2s: old
            ? "Directory last read at 03:00 UTC"
            : emp
              ? "Nothing waits in the directory"
              : stop.length + " more stopped. None is applied",
          k3: String(openR.length),
          k3s: !openR.length ? "None is open" : noAp ? noAp + " has nobody to approve it" : "A. Okafor may approve it",
          k4: emp ? "Closed" : left.length + " of " + nF,
          k4s: emp
            ? "AR-2027-Q1 opens 15 Mar 2027"
            : old
              ? "Group findings not known, directory data " + sy.text + " old"
              : "AR-2026-Q4, due 31 Dec 2026",
          bnO: old || down,
          bnT: old
            ? "The directory was last read on " + DT(OLDS) + ", " + sy.text + " ago."
            : "Example: the directory has not answered since 10:45 UTC.",
          bnP: old
            ? "Changes after that time are not known here. Removals already confirmed stay confirmed." +
              (ao ? "" : " Only A. Okafor can read it again.")
            : "Nobody can sign in. An open session ends at most 60 minutes after it began." +
              (s.si
                ? " The access check is silent too, so every request is refused at once."
                : ao
                  ? " You signed in at 10:30 UTC, so you can work until 11:30 UTC."
                  : "") +
              " New people and directory removals wait.",
          bnA: old && ao,
          bnD: down && ao,
          doSync: once(doSync),
          doBn: () => {
            set({ sg: "10:30", nw: "11:00", si: false, mg: {} });
            foc("ou1517");
          },
          mD: sayA("D"),
          hT,
          hP,
          grp,
          gc: base.narrow ? "minmax(0, 1fr)" : "minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 1.15fr)",
          tgs: [
            ["reader", "Read-only"],
            ["validator", "Independent validator"],
            ["auditor", "Auditor"],
            ["none", "Leaves the project"],
            ["lead", "Project lead"],
          ].map(([a, b]) => ch(s.to === a, b, () => chO(a === s.to ? {} : { to: a, ck: "none" }))),
          toN,
          made,
          nx: nxS[0],
          nxP: nxS[1],
          own: s.own,
          setOwn: (e) => chO({ own: e.target.value }),
          takeT,
          owV: ["choose", "ready", "done", "differs", "late"].includes(st),
          owN: !["choose", "ready", "done", "differs", "late"].includes(st),
          bM: st === "ready",
          bL: ["choose", "done", "differs"].includes(st),
          bT: st === "done" ? "Record it again (simulated)" : act_ ? "Record this choice (simulated)" : "Record the preview (simulated)",
          doRec: once(doRec),
          lateV: st === "late",
          doRf: once(doRf),
          wfV: st === "whatif",
          doBk: () => {
            chO({ to: "reader", ck: "none" });
            foc("hd1517");
          },
          wdV: !!act_ && st === "done",
          wdM: !!act_ && st === "differs",
          wdT: "Withdraw " + (act_ ? act_.id : ""),
          doWd: once(doWd),
          mP: sayA("P"),
          rcO: !!act_,
          rc: act_
            ? kv([
                ["Receipt", act_.id + ", " + DL(G.NOW) + ", by A. Okafor"],
                ["State", "Simulated, not applied"],
                ["Covers", "DRY-0117: " + act_.n + " items, " + act_.changed + " change"],
                ["SCH-024", CAP(act_.ow)],
                ["Demo fingerprint", act_.content + " (a short label, not a security function)"],
              ])
            : [],
          gnO: gone_.length > 0,
          gn: gone_.map((x) => ({
            t: x.id + ", withdrawn. It covered " + x.changed + " changes, and SCH-024 " + x.ow + ". Fingerprint " + x.content + ".",
          })),
          cks,
          cfT,
          cfC: cfOk ? TEA : "var(--tx)",
          ckp: [
            ["none", "Nothing tried yet"],
            ["link", "The link still opens"],
            ["one", "One item not tried"],
            ["all", "All refused"],
          ].map(([a, b]) => ch(s.ck === a, b, () => set({ ck: a }))),
          ckN: cf.need > 0,
          ckL: cf.need > 0 && s.ck !== "none",
          ckTag:
            s.to === "reader"
              ? ""
              : "This follows the what-if chosen above: " + (s.to === "none" ? "I. Falk leaves the project" : RN(s.to).toLowerCase()) + ".",
          dhT: old
            ? "Not known since 03:00 UTC. " + conf.length + " removal is confirmed."
            : pend.length + " changes are pending, " + stop.length + " are stopped, " + conf.length + " is confirmed.",
          dcT:
            "Northwind directory (demo), IDC-001, is invented. Last read " +
            DT(last) +
            ", " +
            (sy.minutes ? sy.text + " ago" : "just now") +
            ". " +
            (sy.stale ? "That is over the limit of 4 h (proposed)." : "The limit is 4 h (proposed)."),
          pendL,
          stopL,
          confL,
          pN: "Pending in the directory, " + (old ? "not known" : pend.length),
          sN: "Stopped, " + (old ? "not known" : stop.length),
          cN: "Confirmed, " + conf.length,
          dOld: old,
          dNew: !old,
          sk: s.sk,
          setSk: (e) => set({ sk: e.target.value }),
          skT: SGN(s.sk).t,
          skC: SGN(s.sk).ok ? BLU : REDC,
          gv: s.gv,
          setGv: (e) => set({ gv: e.target.value }),
          gvR: Object.entries((G.MAPPING[s.gv] || G.MAPPING[2]).rules).map(([k, v]) => ({ k, v: RN(v) })),
          gvT:
            "Version " +
            s.gv +
            ", from " +
            DT((G.MAPPING[s.gv] || G.MAPPING[2]).from) +
            (s.gv === "2" ? ". In use now." : ". Replaced by version 2."),
          acc: s.al ? acc : acc.filter((x) => x.e !== "Active"),
          accC: (s.al ? "Access list of PRJ-028" : "What to note in the access list of PRJ-028") + ", times in UTC",
          alN: !s.al,
          alX:
            "Not listed: " +
            AND(
              acc
                .filter((x) => x.e === "Active")
                .map((x) => x.a + ", " + x.b.split(". ")[0].toLowerCase())
                .map((x) => x),
            ).replace(/,(?= (project|analyst|indep))/g, " as") +
            ". No end date.",
          accT: nA + " people and services have access. " + (acc.length - nA) + " more has ended.",
          rights,
          e1T,
          e1C: !E1 ? AMB : E1.as === "ok" ? TEA : GRY,
          e1: rd(R1),
          e1W: s.rq.was.length > 0,
          e1w: s.rq.was.map((q, i) => ({ t: "Earlier version " + (i + 1) + ": " + q })),
          e1O: !E1 && ao,
          grO: !!gr,
          grL,
          grT: gr ? "If it were real, what was done with it would be reviewed by " + REVBY(gr.until) + " (2 working days, proposed)." : "",
          nr: s.nr,
          setNr: (e) => set({ nr: e.target.value, err: {}, mg: {} }),
          doOk: once(doOk),
          doNo: once(doNo),
          mE: sayA("E"),
          err,
          e2: rd(R2),
          e2O: !E2,
          e2T: E2 ? "Withdrawn by A. Okafor." : "Nobody can approve this.",
          e2C: E2 ? GRY : REDC,
          doOwn: once(doOwn),
          doOut: once(doOut),
          mO: sayA("O"),
          reN: !E1 && !s.re,
          reY: !E1 && s.re,
          opRe: once(opRe),
          rd: s.rd,
          rt: s.rt,
          rr: s.rr,
          rdW: WD(s.rd),
          setRd: (e) => set({ rd: e.target.value, err: {}, mg: {} }),
          setRt: (e) => set({ rt: e.target.value, err: {}, mg: {} }),
          setRr: (e) => set({ rr: e.target.value, err: {}, mg: {} }),
          doRe: once(doRe),
          doRx: () => {
            set({ re: false, err: {} });
            foc("e11517");
          },
          doWe: once(doWe),
          eqH: gr ? "You would be project lead until " + DT(gr.until) + "." : "You are analyst in this project.",
          eqP: gr
            ? "Then you are analyst again, without anyone doing anything. This approval is simulated."
            : E1
              ? e1T
              : "You asked to be project lead for a time. " + e1T,
          oa: s.oa,
          oo: s.oo,
          setOa: (e) => set({ oa: e.target.value }),
          setOo: (e) => set({ oo: e.target.value }),
          oT,
          oP,
          oC: oR.ok ? TEA : REDC,
          oPO: !!oP,
          sg: s.sg,
          nw: s.nw,
          setSg: (e) => set({ sg: e.target.value }),
          setNw: (e) => set({ nw: e.target.value }),
          si: !!s.si,
          setSi: (e) => set({ si: !!e.target.checked, mg: down ? {} : mg }),
          wkT,
          wkD,
          wkC: wk.ok ? TEA : REDC,
          rvT: left.length
            ? left.length + " of " + nF + " " + kn + "findings " + (left.length === 1 ? "is" : "are") + " open." + (old ? " " + GNK : "")
            : allT(ev),
          rvP:
            rv.checked +
            " entries checked. Opened 14 Dec 2026, due 31 Dec 2026. " +
            (left.length
              ? "A decision is a note. It changes no access." + (ev.refused ? " " + CAP(HELD) + "." : "")
              : old || ev.refused
                ? "The review cannot be closed yet."
                : "The review can now be closed. This demo ends here."),
          fnd,
          fr: s.fr,
          setFr: (e) => set({ fr: e.target.value, err: {}, mg: {} }),
          mR: sayA("R"),
          evBad: !!ev.refused,
          evOk: !ev.refused,
          evBT,
          erow,
          efnd,
          evF2: ev.refused
            ? ""
            : "AR-2026-Q4 on " +
              DL(G.NOW) +
              ". " +
              (old
                ? "Known open findings: " +
                  ev.body.open +
                  ". Group findings are missing: the directory was last read on " +
                  DT(last) +
                  ", " +
                  sy.text +
                  " ago. "
                : "Open findings: " + ev.body.open + ". ") +
              "Limits: " +
              ev.body.limits.dormantAfterDays +
              " days without use, " +
              ev.body.limits.expiringWithinDays +
              " days to the end. Demo fingerprint " +
              ev.fingerprint +
              ".",
          etx: [
            ...(old ? [{ t: "Group findings are not known. The directory was last read on " + DT(last) + "." }] : []),
            ...erow.map((r) => ({
              t: r.a + ": " + r.b.toLowerCase() + ", " + r.c.toLowerCase() + ". End: " + r.d + ". Findings: " + r.e.toLowerCase() + ".",
            })),
            ...efnd.map((r) => ({ t: r.a + ": " + r.b + ". Decision: " + r.c + ". Reason: " + dot(r.d) })),
          ],
          op: s.op,
          setOp: (e) => set({ op: e.target.value }),
          opT: (() => {
            const [a, b] = s.op.split(":"),
              q = G.openProject(a, b);
            return (q.ok ? "Opens " + q.ok + "." : "Not found.") + (a === "EM" ? " " + EMR() : "");
          })(),
          ltV: !s.late && ao && !old && !emp,
          doLt: once(() => {
            if (s.late) return;
            set({
              late: true,
              seen: false,
              to: "reader",
              ck: "none",
              mg: {},
              err: {},
              log: [...(s.log || []), { t: "Example: JOB-0142 started to wait at 11:02 UTC, after the preview.", a_: "dir" }],
            });
            foc("nx1517");
          }),
          emGo: () => {
            set({ emp: false });
            foc("hd1517");
          },
          emH: eq
            ? "You have no open request."
            : tw
              ? "AR-2026-Q4 is closed. There is nothing to decide."
              : "No change, request or finding is waiting.",
          emP: "This is the example without open changes." + (eq ? "" : " The next access review, AR-2027-Q1, opens 15 Mar 2027."),
          emS:
            "This is an example in which " +
            (eq ? "you have no open request." : "nothing is open. The next access review, AR-2027-Q1, opens 15 Mar 2027.") +
            " The button resets the demo and loads this example.",
          log: lg,
          logNone: !lg.length,
          who: w_,
          setWho: (e) => {
            const v = e.target.value;
            if (v === w_ || !PP[v]) return;
            const d = e.target.getRootNode();
            set(Object.assign(F0(), { who: v }));
            if (s.tab !== "primary")
              setTimeout(() => {
                const x = d.querySelector("[data-state-button][aria-pressed=true]");
                if (x) x.focus();
              }, 80);
          },
          nxH: nT[0],
          nxT: nT[1],
          nxB: nT[2],
          dnB: shut ? "Go to the page as " + nm : "See the page as J. Park",
          dnX: shut ? "" : " The button switches this demo to J. Park and resets it.",
          stP:
            "The last reading was on " +
            DT(OLDS) +
            ", " +
            G.sync(OLDS).text +
            " ago. Changes after that time are not known here. Removals already confirmed stay confirmed. This is an example. The button resets the demo and loads it.",
          back: {
            next: go2(nT[3], nT[4]),
            empty: this.back({ who: w_, emp: true }, "hd1517"),
            denied: shut
              ? () => {
                  set({ tab: "primary" });
                  foc("dn1517");
                }
              : this.back({ who: "JP" }, "dn1517"),
            stale: this.back({ who: w_, dir: "old" }, "bn1517"),
            rec: this.back({ who: w_, dir: "down" }, "bn1517"),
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
