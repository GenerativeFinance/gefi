// #1572 Submission and award timeline: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const NOW = "2026-12-15T11:00:00Z",
    NY = "America/New_York",
    ZONES = [NY, "Europe/Brussels", "UTC"],
    ms = (t) => Date.parse(t);
  const PEOPLE = { "R-Lindqvist": "R. Lindqvist", "M-Haddad": "M. Haddad", "A-Okafor": "A. Okafor", "J-Park": "J. Park" };
  const PORTALS = ["https://portal.example.invalid/apply"];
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
  const wall = (utc, zone) => {
    const p = {};
    for (const x of new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utc)))
      p[x.type] = x.value;
    return p.year.padStart(4, "0") + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute;
  };
  function toUtc(local, zone) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local || "")) return { error: "date_invalid" };
    const base = ms(local + ":00Z");
    if (Number.isNaN(base) || new Date(base).toISOString().slice(0, 16) !== local) return { error: "date_invalid" };
    if (local < "2000" || local >= "2100") return { error: "date_invalid" };
    if (!zone) return { error: "timezone_missing" };
    if (!ZONES.includes(zone)) return { error: "timezone_unknown" };
    const hits = new Set();
    for (const near of [-864e5, 864e5]) {
      const offset = ms(wall(base + near, zone) + ":00Z") - (base + near);
      if (wall(base - offset, zone) === local) hits.add(base - offset);
    }
    return hits.size === 1
      ? { utc: new Date([...hits][0]).toISOString().slice(0, 19) + "Z" }
      : { error: hits.size ? "ambiguous_local_time" : "nonexistent_local_time" };
  }
  const ID = /^[A-Za-z0-9_-]{1,128}$/,
    isId = (v) => typeof v === "string" && ID.test(v),
    isFp = (v) => typeof v === "string" && /^[a-f0-9]{16}$/.test(v),
    text = (v, n) => typeof v === "string" && v.length > 0 && v.length <= n;
  const isTime = (v) =>
    typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?Z$/.test(v) &&
    !Number.isNaN(ms(v)) &&
    new Date(ms(v)).toISOString().slice(0, 10) === v.slice(0, 10);
  const isMoney = (v) =>
    !!v &&
    typeof v === "object" &&
    Object.keys(v).sort().join() === "currency,minor" &&
    /^[A-Z]{3}$/.test(v.currency) &&
    typeof v.minor === "string" &&
    /^[1-9][0-9]{0,29}$/.test(v.minor);
  const texts = (v) => Array.isArray(v) && v.every((x) => text(x, 4000)),
    bool = (v) => typeof v === "boolean",
    url = (v) => {
      try {
        new URL(v);
        return typeof v === "string";
      } catch {
        return false;
      }
    };
  const OUT = {
    externalReference: (v) => text(v, 200),
    evidenceDigest: isFp,
    occurredAt: isTime,
    sourceTimeZone: (v) => text(v, Infinity),
  };
  const FIELDS = {
    portal_visited: { portalUrl: url },
    submission_stated: { packageDigest: isFp, noticeRevision: isId, ...OUT, replaces: (v) => v === null || isId(v) },
    acknowledgment_checked: { ...OUT, packageDigest: isFp, matches: bool, discrepancy: (v) => v === null || text(v, 4000) },
    returned_for_changes: OUT,
    withdrawn: OUT,
    declined: OUT,
    award_recorded: {
      ...OUT,
      amount: isMoney,
      restrictions: texts,
      outstandingConditions: texts,
      acceptedTermsDigest: (v) => v === null || isFp(v),
    },
    award_amended: { ...OUT, amount: isMoney, outstandingConditions: texts, acceptedTermsDigest: (v) => v === null || isFp(v) },
  };
  function badField(e) {
    if (!e || !Object.hasOwn(FIELDS, e.kind)) return "kind";
    const f = { id: isId, actorId: isId, recordedAt: isTime, submissionId: isId, ...FIELDS[e.kind] };
    for (const k of Object.keys(f)) if (!Object.hasOwn(e, k) || !f[k](e[k])) return k;
    return Object.keys(e).find((k) => k !== "kind" && !Object.hasOwn(f, k)) || null;
  }
  function view(events, submissionId) {
    const own = events.filter((e) => e.submissionId === submissionId);
    let state = "none",
      award = null,
      lateReceipt = false;
    for (const e of own) {
      if (e.kind === "submission_stated") state = "submission_stated";
      if (e.kind === "acknowledgment_checked") {
        if (state === "submission_stated" || state === "discrepancy") state = e.matches ? "acknowledged" : "discrepancy";
        else lateReceipt = true;
      }
      if (e.kind === "returned_for_changes" || e.kind === "withdrawn" || e.kind === "declined") state = e.kind;
      if (e.kind === "award_recorded")
        award = { ...e.amount, restrictions: e.restrictions, outstandingConditions: e.outstandingConditions };
      if (e.kind === "award_amended" && award) {
        if (e.amount.currency !== award.currency || e.amount.minor !== award.minor) {
          state = "award_disputed";
          continue;
        }
        award = { ...award, outstandingConditions: e.outstandingConditions };
      }
      if ((e.kind === "award_recorded" || e.kind === "award_amended") && state !== "award_disputed")
        state = e.outstandingConditions.length || e.acceptedTermsDigest === null ? "conditional_award" : "confirmed_award";
    }
    const next = {
      none: "preparer",
      submission_stated: "reviewer",
      discrepancy: "preparer",
      acknowledged: "none",
      returned_for_changes: "preparer",
      withdrawn: "none",
      declined: "none",
      conditional_award: "finance_owner",
      confirmed_award: "finance_owner",
      award_disputed: "reviewer",
    }[state];
    return {
      submissionId,
      state,
      portalVisited: own.some((e) => e.kind === "portal_visited"),
      lateReceipt,
      award,
      next,
      cashAvailableChangeMinor: "0",
    };
  }
  function record(events, e, exports, portals = PORTALS) {
    const no = (result) => ({ events, result }),
      field = badField(e);
    if (field) return { events, result: "invalid", field };
    const before = events.find((x) => x.id === e.id);
    if (before) return no(canon(before) === canon(e) ? "duplicate" : "event_id_conflict");
    const yes = () => ({ events: [...events, e], result: "recorded" });
    if (e.kind === "portal_visited") {
      const u = new URL(e.portalUrl);
      return u.search || u.hash || u.username || u.password || !portals.includes(e.portalUrl) ? no("portal_not_approved") : yes();
    }
    if (ms(e.occurredAt) > ms(e.recordedAt)) return no("event_in_future");
    const { state } = view(events, e.submissionId),
      stated = events.find((x) => x.kind === "submission_stated" && x.submissionId === e.submissionId);
    if (e.kind === "submission_stated") {
      if (stated) return no("already_submitted");
      if (!exports.some((x) => x.packageDigest === e.packageDigest && x.noticeRevision === e.noticeRevision))
        return no("package_not_exported");
      const earlier = events.filter((x) => x.kind === "submission_stated");
      if (e.replaces === null) return earlier.some((x) => x.packageDigest === e.packageDigest) ? no("package_already_submitted") : yes();
      const old = earlier.find((x) => x.submissionId === e.replaces);
      if (!old || view(events, e.replaces).state !== "returned_for_changes") return no("resubmission_not_open");
      return old.packageDigest === e.packageDigest
        ? no("resubmission_unchanged")
        : earlier.some((x) => x.replaces === e.replaces)
          ? no("already_resubmitted")
          : yes();
    }
    if (!stated) return no("submission_unknown");
    if (e.kind === "acknowledgment_checked") {
      if (e.actorId === stated.actorId) return no("check_not_independent");
      const same = e.externalReference === stated.externalReference && e.packageDigest === stated.packageDigest;
      if (e.matches !== same || e.matches !== (e.discrepancy === null)) return no("check_inconsistent");
      return events.some(
        (x) => x.kind === "acknowledgment_checked" && x.submissionId === e.submissionId && x.evidenceDigest === e.evidenceDigest,
      )
        ? no("receipt_already_recorded")
        : yes();
    }
    if (e.externalReference !== stated.externalReference) return no("reference_mismatch");
    if (e.kind === "award_amended")
      return state === "conditional_award" || state === "confirmed_award" ? yes() : no("not_allowed_from_" + state);
    if (e.kind === "withdrawn")
      return ["submission_stated", "discrepancy", "acknowledged", "returned_for_changes"].includes(state)
        ? yes()
        : no("not_allowed_from_" + state);
    return state === "acknowledged" ? yes() : no("not_allowed_from_" + state);
  }
  function stage(submission, approvalReasons = [], withdrawnAt = null) {
    const s = submission ? submission.state : "none";
    if (s === "conditional_award" || s === "confirmed_award" || s === "award_disputed") return { stage: "awarded", detail: s };
    if (s === "declined") return { stage: "rejected", detail: "declined_by_funder" };
    if (s === "withdrawn") return { stage: "withdrawn", detail: "withdrawn_after_submission" };
    if (s === "returned_for_changes") return { stage: "draft", detail: "returned_by_funder" };
    if (s !== "none") return { stage: "submitted", detail: s };
    if (withdrawnAt !== null) return { stage: "withdrawn", detail: "withdrawn_before_submission" };
    return approvalReasons.length
      ? { stage: "draft", detail: [...approvalReasons].sort()[0] }
      : { stage: "approved", detail: "ready_for_a_person_to_submit" };
  }
  const doc = (id, title) => ({ id, title, digest: fp({ id, title }) });
  const DOCS = Object.fromEntries(
    [
      doc("DOC-1701", "Portal confirmation page, 24 Sep 2026"),
      doc("DOC-1702", "Portal acknowledgment, 24 Sep 2026"),
      doc("DOC-1703", "Funder notice asking for changes, 14 Oct 2026"),
      doc("DOC-1704", "Portal confirmation page, 28 Oct 2026"),
      doc("DOC-1705", "Portal acknowledgment, 28 Oct 2026"),
      doc("DOC-1706", "Award letter, 1 Dec 2026"),
      doc("DOC-1707", "Paper acknowledgment dated 30 Sep 2026"),
      doc("DOC-1708", "Amendment letter, 14 Dec 2026 (simulated)"),
      doc("DOC-1709", "Letter confirming that the conditions are met (simulated)"),
      doc("DOC-1710", "Signed terms (simulated)"),
      doc("DOC-1711", "Second copy of the award letter (simulated)"),
      doc("DOC-1801", "Portal confirmation page, 10 Nov 2026"),
      doc("DOC-1802", "Funder confirmation of the withdrawal, 23 Nov 2026"),
      doc("DOC-1803", "Paper acknowledgment dated 12 Nov 2026"),
    ].map((d) => [d.id, d]),
  );
  const pack = (app, revision, notice, minor, note) => {
    const content = { application: app, revision, notice, noticeRevision: "r1", requested: { currency: "USD", minor }, note };
    return { ...content, digest: fp(content) };
  };
  const P1 = pack("APP-0017", 1, "NTC-0840", "6000000", "First budget table"),
    P2 = pack("APP-0017", 2, "NTC-0840", "6000000", "Budget table corrected as the funder asked"),
    P3 = pack("APP-0018", 1, "NTC-0861", "2000000", "First budget table");
  const out = (ref, docId, at) => ({ externalReference: ref, evidenceDigest: DOCS[docId].digest, occurredAt: at, sourceTimeZone: NY });
  const step = (id, kind, actorId, recordedAt, submissionId, rest) => ({ id, kind, actorId, recordedAt, submissionId, ...rest });
  const REF1 = "RIF-2026-00418",
    REF2 = "RIF-2026-00502",
    REF3 = "RIF-2026-00577";
  const row = (kind, actorId, at, rest = {}) => ({ kind, actorId, at, ...rest }),
    ev = (e) => row("submission", e.actorId, e.recordedAt, { event: e });
  const prep = (p, t) => [
    row("package", "R-Lindqvist", t[0], { packageDigest: p.digest, revision: p.revision }),
    row("notice", "R-Lindqvist", t[1], { notice: p.notice, noticeRevision: "r1", state: "open" }),
    row("review", "M-Haddad", t[2], { packageDigest: p.digest, revision: p.revision, decision: "approve" }),
    row("export", "A-Okafor", t[3], { packageDigest: p.digest, revision: p.revision, noticeRevision: "r1" }),
  ];
  const ROWS17 = [
    ...prep(P1, ["2026-09-21T14:00:00Z", "2026-09-21T14:10:00Z", "2026-09-22T15:00:00Z", "2026-09-24T13:30:00Z"]),
    ev(step("APP-0017-05", "portal_visited", "A-Okafor", "2026-09-24T13:45:00Z", "APP-0017-S1", { portalUrl: PORTALS[0] })),
    ev(
      step("APP-0017-06", "submission_stated", "A-Okafor", "2026-09-24T14:25:00Z", "APP-0017-S1", {
        packageDigest: P1.digest,
        noticeRevision: "r1",
        ...out(REF1, "DOC-1701", "2026-09-24T14:20:00Z"),
        replaces: null,
      }),
    ),
    ev(
      step("APP-0017-07", "acknowledgment_checked", "M-Haddad", "2026-09-25T09:10:00Z", "APP-0017-S1", {
        ...out(REF1, "DOC-1702", "2026-09-24T14:21:00Z"),
        packageDigest: P1.digest,
        matches: true,
        discrepancy: null,
      }),
    ),
    ev(
      step(
        "APP-0017-08",
        "returned_for_changes",
        "A-Okafor",
        "2026-10-14T16:10:00Z",
        "APP-0017-S1",
        out(REF1, "DOC-1703", "2026-10-14T15:00:00Z"),
      ),
    ),
    ...prep(P2, ["2026-10-26T14:00:00Z", "2026-10-26T14:10:00Z", "2026-10-27T15:00:00Z", "2026-10-28T13:00:00Z"]),
    ev(step("APP-0017-13", "portal_visited", "A-Okafor", "2026-10-28T13:20:00Z", "APP-0017-S2", { portalUrl: PORTALS[0] })),
    ev(
      step("APP-0017-14", "submission_stated", "A-Okafor", "2026-10-28T14:10:00Z", "APP-0017-S2", {
        packageDigest: P2.digest,
        noticeRevision: "r1",
        ...out(REF2, "DOC-1704", "2026-10-28T14:05:00Z"),
        replaces: "APP-0017-S1",
      }),
    ),
    ev(
      step("APP-0017-15", "acknowledgment_checked", "M-Haddad", "2026-10-29T09:30:00Z", "APP-0017-S2", {
        ...out(REF2, "DOC-1705", "2026-10-28T14:06:00Z"),
        packageDigest: P2.digest,
        matches: true,
        discrepancy: null,
      }),
    ),
    ev(
      step("APP-0017-16", "award_recorded", "M-Haddad", "2026-12-02T10:00:00Z", "APP-0017-S2", {
        ...out(REF2, "DOC-1706", "2026-12-01T20:00:00Z"),
        amount: { currency: "USD", minor: "5500000" },
        restrictions: ["Only for costs of PRJ-023, Coastal Flood Study (demo)"],
        outstandingConditions: ["Signed terms", "Budget revised to USD 55,000"],
        acceptedTermsDigest: null,
      }),
    ),
  ];
  const ROWS18 = [
    ...prep(P3, ["2026-11-05T14:00:00Z", "2026-11-05T14:10:00Z", "2026-11-06T15:00:00Z", "2026-11-09T15:00:00Z"]),
    ev(step("APP-0018-05", "portal_visited", "A-Okafor", "2026-11-10T14:40:00Z", "APP-0018-S1", { portalUrl: PORTALS[0] })),
    ev(
      step("APP-0018-06", "submission_stated", "A-Okafor", "2026-11-10T15:10:00Z", "APP-0018-S1", {
        packageDigest: P3.digest,
        noticeRevision: "r1",
        ...out(REF3, "DOC-1801", "2026-11-10T15:05:00Z"),
        replaces: null,
      }),
    ),
    ev(step("APP-0018-07", "withdrawn", "A-Okafor", "2026-11-24T09:00:00Z", "APP-0018-S1", out(REF3, "DOC-1802", "2026-11-23T19:00:00Z"))),
    ev(
      step("APP-0018-08", "acknowledgment_checked", "M-Haddad", "2026-12-04T10:00:00Z", "APP-0018-S1", {
        ...out(REF3, "DOC-1803", "2026-11-12T16:00:00Z"),
        packageDigest: P3.digest,
        matches: true,
        discrepancy: null,
      }),
    ),
  ];
  const INTAKE17 = [
    {
      docId: "DOC-1707",
      submissionId: "APP-0017-S1",
      arrivedAt: "2026-12-11T15:00:00Z",
      loggedBy: "A-Okafor",
      externalReference: REF1,
      occurredAt: "2026-09-30T16:00:00Z",
      sourceTimeZone: NY,
    },
  ];
  const APPS = {
    "APP-0017": {
      id: "APP-0017",
      notice: "NTC-0840",
      awardId: "AWD-0014",
      packages: [P1, P2],
      rows: ROWS17,
      intake: INTAKE17,
      receipts: [],
    },
    "APP-0018": { id: "APP-0018", notice: "NTC-0861", awardId: null, packages: [P3], rows: ROWS18, intake: [], receipts: [] },
  };
  const eventsOf = (app) => app.rows.filter((r) => r.kind === "submission").map((r) => r.event);
  const exportsOf = (app) =>
    app.rows.filter((r) => r.kind === "export").map((r) => ({ packageDigest: r.packageDigest, noticeRevision: r.noticeRevision }));
  const latest = (app) => {
    const s = eventsOf(app)
      .filter((e) => e.kind === "submission_stated")
      .at(-1);
    return s ? view(eventsOf(app), s.submissionId) : null;
  };
  const chain = (rows) => {
    let previous = null;
    return rows.map((r, i) => {
      const x = { ...r, sequence: i + 1, previous };
      previous = x.print = fp(x);
      return x;
    });
  };
  const verify = (kept) => {
    let previous = null;
    for (const [i, x] of kept.entries()) {
      const { print, ...body } = x;
      if (x.sequence !== i + 1 || x.previous !== previous || fp(body) !== print) return { ok: false, line: i + 1 };
      previous = print;
    }
    return { ok: true, lines: kept.length };
  };
  function add(app, e, expected = app.rows.length) {
    const known = eventsOf(app).find((x) => x.id === e.id);
    if (!known && expected !== app.rows.length) return { app, result: "history_moved_on" };
    const r = record(eventsOf(app), e, exportsOf(app));
    if (r.result !== "recorded") return { app, result: r.result, field: r.field };
    return {
      result: "recorded",
      app: {
        ...app,
        rows: [...app.rows, ev(e)],
        intake:
          e.kind === "acknowledgment_checked"
            ? app.intake.filter((d) => !(d.submissionId === e.submissionId && DOCS[d.docId].digest === e.evidenceDigest))
            : app.intake,
      },
    };
  }
  const asOf = (app, at) => ({
    ...app,
    rows: app.rows.filter((r) => ms(r.at) <= ms(at)),
    intake: app.intake.filter((d) => ms(d.arrivedAt) <= ms(at)),
  });
  const sum = (a) => a.reduce((n, v) => n + BigInt(v), 0n);
  function amounts(app) {
    const v = latest(app),
      requested = app.packages.find((p) => app.rows.some((r) => r.kind === "export" && r.packageDigest === p.digest))
        ? app.packages.filter((p) => app.rows.some((r) => r.kind === "export" && r.packageDigest === p.digest)).at(-1).requested.minor
        : null;
    const award = v && v.award ? v.award.minor : null,
      received = sum(app.receipts.map((r) => r.minor)).toString();
    return {
      requested,
      award,
      received,
      cashChange: "0",
      notReceived: award === null ? null : (BigInt(award) - BigInt(received)).toString(),
      belowRequest: award === null || requested === null ? null : (BigInt(requested) - BigInt(award)).toString(),
    };
  }
  const waiting = (app) => {
    const list = [],
      v = latest(app),
      stated = v && eventsOf(app).find((e) => e.kind === "submission_stated" && e.submissionId === v.submissionId);
    if (v && v.state === "submission_stated")
      list.push({ what: "submission", submissionId: v.submissionId, since: stated.recordedAt, who: "M-Haddad" });
    if (v && v.state === "award_disputed")
      list.push({
        what: "dispute",
        submissionId: v.submissionId,
        since: eventsOf(app)
          .filter((e) => e.kind === "award_amended" && e.submissionId === v.submissionId)
          .at(-1).recordedAt,
        who: "M-Haddad",
      });
    for (const d of app.intake)
      list.push({ what: "receipt", docId: d.docId, submissionId: d.submissionId, since: d.arrivedAt, who: "M-Haddad" });
    return list;
  };
  const second = (app) => waiting(app).filter((w) => w.what !== "dispute");
  const days = (since, now = NOW) => Math.floor((ms(now) - ms(since)) / 864e5);
  const discrepancies = (app) =>
    [...new Set(eventsOf(app).map((e) => e.submissionId))]
      .map((id) =>
        eventsOf(app)
          .filter((e) => e.kind === "acknowledgment_checked" && e.submissionId === id)
          .at(-1),
      )
      .filter((e) => e && !e.matches)
      .map((e) => ({ submissionId: e.submissionId, text: e.discrepancy, eventId: e.id }));
  function next(app) {
    const v = latest(app),
      list = waiting(app).map((w) => ({ who: w.who, act: w.what }));
    if (v && ["withdrawn", "declined"].includes(v.state)) return list;
    if (discrepancies(app).length) list.push({ who: "A-Okafor", act: "discrepancy" });
    if (!v || v.state === "returned_for_changes") {
      const used = eventsOf(app)
          .filter((e) => e.kind === "submission_stated")
          .map((e) => e.packageDigest),
        p = app.rows.filter((r) => r.kind === "package").at(-1),
        has = (k) =>
          app.rows.some((r) => r.kind === k && r.packageDigest === p.packageDigest && (k !== "review" || r.decision === "approve"));
      list.push(
        !p || used.includes(p.packageDigest)
          ? { who: "R-Lindqvist", act: "prepare" }
          : has("export")
            ? { who: "A-Okafor", act: "submit" }
            : has("review")
              ? { who: "A-Okafor", act: "export" }
              : { who: "M-Haddad", act: "review_package" },
      );
    } else if (v.state === "acknowledged") list.push({ who: null, act: list.length ? "funder_decides" : "wait_for_funder" });
    else if (v.state === "conditional_award")
      list.push({ who: "A-Okafor", act: v.award.outstandingConditions.length ? "conditions" : "terms" });
    else if (v.state === "confirmed_award") list.push({ who: "A-Okafor", act: "obligations" });
    return list;
  }
  const stageOf = (app) => {
    const v = latest(app),
      p = app.rows.filter((r) => r.kind === "package").at(-1);
    return stage(
      v,
      !v && !(p && app.rows.some((r) => r.kind === "review" && r.packageDigest === p.packageDigest && r.decision === "approve"))
        ? ["not_approved"]
        : [],
    );
  };
  const MAY = {
    "A-Okafor": ["portal_visited", "submission_stated", "returned_for_changes", "withdrawn", "declined"],
    "M-Haddad": ["acknowledgment_checked", "award_recorded", "award_amended"],
    "R-Lindqvist": [],
    "J-Park": [],
  };
  const may = (person, kind) => (MAY[person] || []).includes(kind);
  // [demo, owner rule] a read-only member sees an application only if access to it was given separately. The dates-only view is a proposal of this page
  const visible = (app, person, given = false) =>
    person === "J-Park"
      ? !given
        ? []
        : app.rows
            .filter((r) => r.kind === "submission" && r.event.kind !== "portal_visited")
            .map((r) => ({ kind: r.event.kind, at: r.event.occurredAt }))
      : app.rows;
  const money = (minor) => {
    if (minor === null) return "Not recorded";
    const s = String(minor).padStart(3, "0"),
      c = s.slice(-2);
    return "USD " + s.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ",") + (c === "00" ? "" : "." + c);
  };
  const later = (n, kind, actor, sub, rest) => step("SIM-" + n, kind, actor, NOW, sub, rest),
    usd = (minor) => ({ currency: "USD", minor });
  const STEPS = {
    lateReceipt: later("01", "acknowledgment_checked", "M-Haddad", "APP-0017-S1", {
      ...out(REF1, "DOC-1707", "2026-09-30T16:00:00Z"),
      packageDigest: P1.digest,
      matches: true,
      discrepancy: null,
    }),
    contradiction: later("02", "award_amended", "M-Haddad", "APP-0017-S2", {
      ...out(REF2, "DOC-1708", "2026-12-14T20:00:00Z"),
      amount: usd("5000000"),
      outstandingConditions: ["Signed terms"],
      acceptedTermsDigest: null,
    }),
    conditionsMet: later("03", "award_amended", "M-Haddad", "APP-0017-S2", {
      ...out(REF2, "DOC-1709", "2026-12-14T20:00:00Z"),
      amount: usd("5500000"),
      outstandingConditions: [],
      acceptedTermsDigest: DOCS["DOC-1710"].digest,
    }),
    secondAward: later("04", "award_recorded", "M-Haddad", "APP-0017-S2", {
      ...out(REF2, "DOC-1711", "2026-12-01T20:00:00Z"),
      amount: usd("5500000"),
      restrictions: [],
      outstandingConditions: [],
      acceptedTermsDigest: null,
    }),
    awardOnFirst: later("05", "award_recorded", "M-Haddad", "APP-0017-S1", {
      ...out(REF1, "DOC-1711", "2026-12-01T20:00:00Z"),
      amount: usd("5500000"),
      restrictions: [],
      outstandingConditions: [],
      acceptedTermsDigest: null,
    }),
  };
  const practice = () => ({ ...APPS["APP-0017"], rows: ROWS17.slice(0, 4), intake: [], packages: [P1, P2] });
  const PRACTICE = { visit: "2026-09-24T13:45:00Z", submit: "2026-09-24T14:25:00Z", check: "2026-09-25T09:10:00Z" };
  const WORDS = {
    invalid: "Something is missing or not in the expected form.",
    duplicate: "This record is already in the history. Nothing was added.",
    event_id_conflict: "A different record already uses this number. Nothing was added.",
    history_moved_on: "Someone else saved a record while you were working. Read the new line, then decide again.",
    portal_not_approved: "This address is not the approved portal address, or it carries extra information. The visit was not recorded.",
    event_in_future: "The event is dated after it was recorded. Check the date, time and time zone.",
    already_submitted: "A submission is already recorded for this package.",
    package_not_exported: "This package was not reviewed and exported for this notice revision.",
    package_already_submitted: "This package was already submitted.",
    resubmission_not_open: "A resubmission is possible only after the funder has returned the application.",
    resubmission_unchanged:
      "The package is the same as the one the funder returned. A resubmission needs a new, separately reviewed package.",
    already_resubmitted: "The returned application already has a resubmission.",
    submission_unknown: "No submission is recorded yet, so there is nothing to attach this to.",
    check_not_independent: "The person who recorded the submission cannot check its acknowledgment.",
    check_inconsistent:
      "Your answer does not fit the comparison. If the reference or the package differs, record a discrepancy and say what differs. If both agree, confirm without a discrepancy.",
    receipt_already_recorded: "This acknowledgment was already checked. Nothing was added.",
    reference_mismatch: "The reference is not the one recorded for this submission.",
  };
  const FROM = {
    submission_stated: "the submission is not confirmed yet",
    discrepancy: "a discrepancy is open",
    acknowledged: "there is no award on record",
    returned_for_changes: "the funder returned this submission",
    withdrawn: "the application was withdrawn",
    declined: "the funder declined it",
    conditional_award: "an award is already on record",
    confirmed_award: "an award is already on record",
    award_disputed: "the award amount is in dispute",
    none: "no submission is recorded",
  };
  const say = (result) =>
    WORDS[result] || (String(result).startsWith("not_allowed_from_") ? "Not possible now: " + FROM[result.slice(17)] + "." : result);
  return {
    NOW,
    NY,
    ZONES,
    PEOPLE,
    PORTALS,
    DOCS,
    APPS,
    STEPS,
    PRACTICE,
    REF1,
    REF2,
    REF3,
    P1,
    P2,
    P3,
    fp,
    canon,
    wall,
    toUtc,
    badField,
    view,
    record,
    stage,
    stageOf,
    eventsOf,
    exportsOf,
    latest,
    chain,
    verify,
    add,
    asOf,
    amounts,
    waiting,
    second,
    discrepancies,
    days,
    next,
    may,
    visible,
    money,
    practice,
    say,
    out,
    step,
  };
})();
const AMB = "var(--wa)",
  RED = "var(--bad)",
  BLU = "var(--prit)",
  GRY = "var(--mu)";
const MH = "M-Haddad",
  AO = "A-Okafor",
  RL = "R-Lindqvist",
  JP = "J-Park",
  S1 = "APP-0017-S1",
  S2 = "APP-0017-S2",
  PNM = (p) => R.PEOPLE[p];
const DM = (t, z) => {
  const w = R.wall(Date.parse(t), z || "UTC");
  return Number(w.slice(8, 10)) + " " + MO[Number(w.slice(5, 7)) - 1] + " " + w.slice(0, 4);
};
const ZN = { "America/New_York": "New York", "Europe/Brussels": "Brussels", UTC: "UTC" };
const TM = (t, z) => DM(t, z) + ", " + R.wall(Date.parse(t), z || "UTC").slice(11) + " " + ZN[z || "UTC"],
  HM = (t, z) => R.wall(Date.parse(t), z || "UTC").slice(11) + " " + ZN[z || "UTC"];
const pl_ = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  and_ = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  kv_ = (a) => a.map(([k, v]) => ({ k, v })),
  cap = (t) => t.charAt(0).toUpperCase() + t.slice(1),
  dot = (t) => (/[.?!]$/.test(t) ? t : t + ".");
const SUBN = (id) => ({ [S1]: "first submission", [S2]: "resubmission" })[id] || "submission";
const STW = {
  none: "Nothing submitted",
  submission_stated: "Submitted, not confirmed",
  discrepancy: "A discrepancy is open",
  acknowledged: "Confirmed by the funder",
  returned_for_changes: "Returned for changes",
  withdrawn: "Withdrawn",
  declined: "Declined",
  conditional_award: "Conditional award",
  confirmed_award: "Confirmed award",
  award_disputed: "Award amount in dispute",
};
const stOf = (app) => {
  const v = R.latest(app);
  return v ? v.state : "none";
};
const PR2 = { title: "Second copy sent by the funder (practice)", digest: R.fp({ practice: "second copy" }) },
  PRL = { title: "Funder letter (practice)", digest: R.fp({ practice: "letter" }) };
const docOf = (d) =>
  [...Object.values(R.DOCS), { ...PR2, id: "Practice paper" }, { ...PRL, id: "Practice paper" }].find((x) => x.digest === d);
// what the paper names: package revision 1, revision 2, or no package at all
const NOPK = R.fp({ package: "not stated on the paper" }),
  PKD = (k) => (k === "1" ? R.P1.digest : k === "2" ? R.P2.digest : NOPK);
const revOf = (app, d) => (app.packages.find((p) => p.digest === d) || {}).revision;
const statedOf = (app, id) => R.eventsOf(app).find((e) => e.kind === "submission_stated" && e.submissionId === id);
const acksOf = (app, id) => R.eventsOf(app).filter((e) => e.kind === "acknowledgment_checked" && e.submissionId === id);
// a further acknowledgment that came when the submission was already settled
const isLate = (app, e) => {
  const all = R.eventsOf(app),
    b = all.slice(0, all.indexOf(e));
  return !["submission_stated", "discrepancy"].includes(R.view(b, e.submissionId).state);
};
// the letter that disagrees with the award on record, or null
const other = (app) => {
  const v = R.latest(app);
  return v && v.state === "award_disputed"
    ? R.eventsOf(app)
        .filter((e) => e.kind === "award_amended" && (e.amount.minor !== v.award.minor || e.amount.currency !== v.award.currency))
        .at(-1)
    : null;
};
const termsOf = (app) => {
  const v = R.latest(app);
  if (!v || !v.award) return null;
  const e = R.eventsOf(app)
    .filter(
      (x) =>
        (x.kind === "award_recorded" || x.kind === "award_amended") &&
        x.amount.minor === v.award.minor &&
        x.amount.currency === v.award.currency,
    )
    .at(-1);
  return e.acceptedTermsDigest;
};
const amt = (a) => (a.currency === "USD" ? R.money(a.minor) : R.money(a.minor).replace("USD", a.currency));
// who acts, in words. The headline, the list, the past view and the practice copy all read this
const NEXT = (app, at) => {
  const v = R.latest(app),
    l = R.next(app).map((n) => {
      const it = R.waiting(app).find((w) => w.what === n.act);
      const o = other(app);
      return {
        w: n.who ? PNM(n.who) : n.act === "funder_decides" ? "The funder" : "Nobody here",
        t: {
          receipt: () =>
            "checks the paper acknowledgment " +
            it.docId +
            " for the " +
            SUBN(it.submissionId) +
            ". It has waited " +
            pl_(R.days(it.since, at), "full day") +
            ".",
          submission: () => "checks the acknowledgment of the " + SUBN(it.submissionId) + ".",
          dispute: () => "asks the funder in writing, outside GeFi, whether " + amt(v.award) + " or " + amt(o.amount) + " is right.",
          discrepancy: () => "gets the right document from the funder, outside GeFi.",
          prepare: () => "prepares a new package.",
          review_package: () => "reviews the new package.",
          export: () => "exports the reviewed package.",
          submit: () => "submits the exported package outside GeFi.",
          funder_decides: () => "decides on the application.",
          wait_for_funder: () => "needs to act. The funder decides next.",
          conditions: () => "works on the " + pl_(v.award.outstandingConditions.length, "open condition") + ", outside GeFi.",
          terms: () => "gets the accepted terms, outside GeFi.",
          obligations: () => "lists the duties that come with the award. That list is not part of this page.",
        }[n.act](),
      };
    });
  return l.length
    ? l
    : [
        {
          w: "Nobody",
          t: "acts next. The application is closed." + (R.discrepancies(app).length ? " The discrepancy stays on record." : ""),
        },
      ];
};
const HEAD = (app) => {
  const v = R.latest(app),
    a = R.amounts(app),
    o = other(app),
    none = a.received === "0" ? " No money has arrived." : "";
  return (
    (o
      ? "Two funder letters disagree about the award. " + amt(v.award) + " stays on record until the funder explains " + amt(o.amount) + "."
      : v.state === "confirmed_award"
        ? "The funder confirmed the resubmission and the award of " + amt(v.award) + "."
        : "The funder confirmed the resubmission and made a conditional award of " + amt(v.award) + ".") + none
  );
};
const REASON = (app) => {
  const v = R.latest(app),
    k = acksOf(app, v.submissionId)[0],
    aw = R.eventsOf(app).find((e) => e.kind === "award_recorded"),
    rt = R.eventsOf(app).find((e) => e.kind === "returned_for_changes");
  return (
    "The first submission was returned on " +
    DM(rt.occurredAt) +
    ". " +
    PNM(k.actorId) +
    " compared the acknowledgment of the resubmission with our record on " +
    DM(k.recordedAt) +
    " and recorded the award letter on " +
    DM(aw.recordedAt) +
    "."
  );
};
// five separate steps for each submission; an export or a visit never counts as a submission
const TRACK = (app) =>
  ["APP-0017-S1", "APP-0017-S2"].map((id, i) => {
    const st = statedOf(app, id),
      v = R.eventsOf(app).find((e) => e.kind === "portal_visited" && e.submissionId === id),
      x = app.rows.find((r) => r.kind === "export" && r.packageDigest === st.packageDigest),
      ks = acksOf(app, id),
      k = ks[0],
      w = app.intake.find((d) => d.submissionId === id),
      lt = ks.slice(1).at(-1),
      rt = R.eventsOf(app).find((e) => e.submissionId === id && ["returned_for_changes", "award_recorded"].includes(e.kind)),
      evs = R.eventsOf(app),
      vw = R.view(evs, id);
    const c = (a, at, b, col) => ({ a, b: DM(at), c: b, bd: col || "var(--control-border)" });
    return {
      t: i
        ? "Resubmission, package revision " + revOf(app, st.packageDigest) + ", replaces the first submission"
        : "First submission, package revision " + revOf(app, st.packageDigest),
      cells: [
        c("Package exported", x.at, PNM(x.actorId) + ". Not a submission."),
        c("Portal visited", v.recordedAt, PNM(v.actorId) + ". Not a submission."),
        c("Submission recorded", st.recordedAt, PNM(st.actorId) + ". " + st.externalReference),
        c(
          "Acknowledgment checked",
          k.recordedAt,
          PNM(k.actorId) +
            ". It agrees." +
            (w
              ? " A late paper copy waits for a check."
              : lt
                ? lt.matches
                  ? " A late paper copy agrees too."
                  : " A late paper copy differs."
                : ""),
          w || (lt && !lt.matches) ? AMB : BLU,
        ),
        c(
          rt.kind === "award_recorded" ? "Award recorded" : "Funder’s answer",
          rt.recordedAt,
          rt.kind === "award_recorded"
            ? STW[R.view(evs.slice(0, evs.indexOf(rt) + 1), id).state] +
                ", " +
                amt(rt.amount) +
                "." +
                evs
                  .filter((e) => e.kind === "award_amended" && e.submissionId === id)
                  .map((e) => (e === other(app) ? " In dispute since " : " Confirmed ") + DM(e.recordedAt) + ".")
                  .join("")
            : "Returned for changes",
          vw.state === "award_disputed" ? RED : rt.kind === "award_recorded" ? BLU : "var(--control-border)",
        ),
      ],
    };
  });
// one line of the history: title, status and details
const LINE = (app, r, full) => {
  const e = r.event,
    rev = e && e.packageDigest ? revOf(app, e.packageDigest) : r.revision,
    who = PNM(r.actorId),
    D = [["Recorded", TM(r.at) + " by " + who]];
  let t,
    st,
    col = GRY,
    sub = "";
  if (!e) {
    t = {
      package: "Package revision " + rev + " prepared",
      notice: "Notice " + r.notice + " " + r.noticeRevision + " checked",
      review: "Package revision " + rev + " reviewed",
      export: "Package revision " + rev + " exported",
    }[r.kind];
    st = { package: "Inside GeFi", notice: "Open then", review: "Approved for export", export: "Not a submission" }[r.kind];
    if (rev) D.push(["Package", "Revision " + rev + ", demo fingerprint " + r.packageDigest]);
    if (r.noticeRevision) D.push(["Notice", (r.notice || app.notice) + " revision " + r.noticeRevision]);
    if (r.kind === "export") D.push(["What it means", "A file for a person to submit. GeFi sent nothing."]);
  } else {
    const k = e.kind,
      sn = SUBN(e.submissionId);
    sub = k === "portal_visited" ? "" : ", " + sn;
    if (k === "portal_visited") {
      t = "Portal visited";
      st = "Not a submission";
      D.push(["Address", e.portalUrl], ["What it carried", "No project data, login, filled-in field or attachment"]);
    }
    if (k === "submission_stated") {
      const a = acksOf(app, e.submissionId).find((x) => x.matches);
      t = cap(sn) + " recorded";
      st = a ? "Confirmed " + DM(a.recordedAt) : acksOf(app, e.submissionId).length ? "Discrepancy open" : "Not confirmed";
      col = a ? BLU : AMB;
      sub = ", " + e.externalReference;
    }
    if (k === "acknowledgment_checked") {
      const l = isLate(app, e);
      t = (l ? "Late acknowledgment" : "Acknowledgment") + " checked";
      st = e.matches ? "Agrees" : "Differs";
      col = e.matches ? BLU : AMB;
    }
    if (k === "returned_for_changes") {
      t = "Returned for changes by the funder";
      st = "Returned";
    }
    if (k === "withdrawn") {
      t = "Withdrawal confirmed by the funder";
      st = "Withdrawn";
    }
    if (k === "award_recorded") {
      const c = e.outstandingConditions.length || !e.acceptedTermsDigest;
      t = (c ? "Conditional award" : "Award") + " recorded";
      st = amt(e.amount);
      col = BLU;
    }
    if (k === "award_amended") {
      const o = other(app) === e;
      t = "Later funder letter recorded";
      st = o ? amt(e.amount) + ", in dispute" : "Conditions met";
      col = o ? RED : BLU;
    }
    if (e.occurredAt)
      D.push(
        ["Happened", TM(e.occurredAt, e.sourceTimeZone) + " (" + TM(e.occurredAt) + ")"],
        ["Source time zone", e.sourceTimeZone],
        ["Funder reference", e.externalReference],
      );
    if (e.packageDigest) D.push(["Package", rev ? "Revision " + rev + ", demo fingerprint " + e.packageDigest : "Not stated on the paper"]);
    if (e.noticeRevision) D.push(["Notice", app.notice + " revision " + e.noticeRevision]);
    if (e.replaces) D.push(["Replaces", "The first submission, which the funder returned. This package had its own review."]);
    if (e.discrepancy) D.push(["What differs", e.discrepancy]);
    if (e.amount) D.push(["Amount in the letter", amt(e.amount)]);
    if (e.restrictions) D.push(["Restriction", e.restrictions.join("; ") || "None"]);
    if (e.outstandingConditions)
      D.push(
        ["Open conditions", e.outstandingConditions.join("; ") || "None"],
        ["Accepted terms", e.acceptedTermsDigest ? docOf(e.acceptedTermsDigest).id : "None yet"],
      );
    if (e.evidenceDigest) {
      const d = docOf(e.evidenceDigest);
      D.push(
        ["Evidence", d.id + ", " + d.title + (full ? ". Demo fingerprint " + d.digest : "")],
        [
          "Who may open it",
          full
            ? "A. Okafor and M. Haddad only (proposed). No file is stored here."
            : "A. Okafor and M. Haddad only (proposed). You see the title.",
        ],
      );
    }
  }
  D.push(["Order", "Line " + r.sequence + (r.previous ? ", follows fingerprint " + r.previous : ", the first line")]);
  return { t, s: TM(r.at) + ", " + who + sub, st, col, d: kv_(D) };
};
// what was on record then, the arrived paper included even if it was checked later
const PAST = (app, at) => ({
  ...R.asOf(app, at),
  intake: R.APPS["APP-0017"].intake.filter((d) => Date.parse(d.arrivedAt) <= Date.parse(at)),
});
const CLOSE = R.toUtc("2026-10-30T17:00", R.NY).utc;
// hard cases, each tried on a copy of the kept history
const CASES = (() => {
  const A = R.APPS["APP-0017"],
    B = R.APPS["APP-0018"],
    S = R.STEPS,
    ea = R.eventsOf(A),
    eb = R.eventsOf(B),
    aw = ea.at(-1),
    n1 = (x, at) => {
      const n = NEXT(x, at)[0];
      return n.w + " " + n.t;
    };
  const T = (app, e, a, c, k) => {
    const r = R.add(app, e, k);
    return {
      a,
      b: r.result === "recorded" ? STW[stOf(r.app)] : "Refused",
      c: (r.result === "recorded" ? "" : R.say(r.result) + " ") + (typeof c === "function" ? c(r.app) : c || "Nothing changes."),
    };
  };
  const b1 = R.asOf(B, "2026-11-23T11:00:00Z"),
    sb = eb.find((e) => e.kind === "submission_stated"),
    wd = eb.find((e) => e.kind === "withdrawn"),
    lb = eb.find((e) => e.kind === "acknowledgment_checked"),
    mis = R.days(sb.recordedAt, wd.recordedAt);
  const awB = { ...aw, id: "T1", submissionId: sb.submissionId, externalReference: R.REF3, recordedAt: R.NOW };
  const x15 = R.asOf(A, "2026-12-01T21:00:00Z"),
    one = R.add(x15, aw, 15),
    st2 = ea.find((e) => e.replaces);
  const ck = R.chain(A.rows),
    ch1 = ck.map((r) => ({ ...r }));
  ch1[15] = { ...ch1[15], event: { ...ch1[15].event, amount: { currency: "USD", minor: "6000000" } } };
  const ch2 = R.chain(A.rows);
  ch2.splice(7, 1);
  const vt = (v) => (v.ok ? "Not noticed" : "Break found at line " + v.line);
  return {
    missing: {
      h:
        "APP-0018 (demo) asked for " +
        R.money(R.P3.requested.minor) +
        ". No acknowledgment came for " +
        pl_(mis, "full day") +
        ", then it was withdrawn.",
      rows: [
        {
          a: "The application on 23 Nov 2026",
          b: STW[stOf(b1)],
          c: n1(b1, "2026-11-23T11:00:00Z") + " Nobody can do that until a document arrives.",
        },
        T(
          b1,
          { ...awB, recordedAt: "2026-11-23T11:00:00Z", occurredAt: "2026-11-23T10:00:00Z" },
          "Record an award without an acknowledgment",
          "The acknowledgment has to be checked first.",
        ),
        {
          a: "How long may it be missing?",
          b: "No rule yet",
          c: "Nobody has set a limit, and there is no reminder. The owner has to decide.",
        },
      ],
    },
    late: {
      h: "A late paper belongs to the submission it names. It never changes a later answer of the funder.",
      rows: [
        T(
          A,
          { ...S.lateReceipt, submissionId: S2 },
          "Attach the paper of 30 Sep to the resubmission",
          "It names the first submission and package revision 1.",
        ),
        T(
          A,
          { ...S.lateReceipt, id: "T2", evidenceDigest: R.DOCS["DOC-1702"].digest },
          "Check the acknowledgment of 24 Sep a second time",
          "Nothing changes.",
        ),
        {
          a: "APP-0018: a paper dated " + DM(lb.occurredAt) + " checked on " + DM(lb.recordedAt),
          b: "Kept, still " + STW[stOf(B)].toLowerCase(),
          c: n1(B),
        },
      ],
    },
    letter: {
      h: "The first documented amount stays. A letter with another amount opens a dispute.",
      rows: [
        T(
          A,
          S.contradiction,
          "A letter that says " + amt(S.contradiction.amount),
          (x) => amt(R.latest(x).award) + " and both conditions stay on record. " + n1(x),
        ),
        T(
          A,
          { ...S.contradiction, id: "T3", amount: { currency: "EUR", minor: "5500000" } },
          "A letter that says EUR 55,000",
          "Another currency is another amount, so this is a dispute too.",
        ),
        T(
          R.add(A, S.contradiction).app,
          S.conditionsMet,
          "A letter that the conditions are met, after the dispute",
          "Recording how a dispute ends is not built.",
        ),
      ],
    },
    twice: {
      h: "Awards on record: " + ea.filter((e) => e.kind === "award_recorded").length + ". A second copy never makes a second award.",
      rows: [
        T(A, S.secondAward, "Record a second copy of the award letter"),
        T(A, aw, "Press the save button twice"),
        T(A, S.awardOnFirst, "Record the award on the first submission"),
        T(A, { ...st2, id: "T4", submissionId: "APP-0017-S3" }, "Resubmit the first submission again"),
        T(PAST(A, "2026-10-28T13:20:00Z"), { ...st2, id: "T5", packageDigest: R.P1.digest }, "Resubmit with the returned package"),
      ],
    },
    two: {
      h: "Two people had " + pl_(x15.rows.length, "line") + " on screen and both recorded the award.",
      rows: [
        {
          a: "The first person saves",
          b: one.result === "recorded" ? "Saved as line " + one.app.rows.length : "Refused",
          c: "The award is on record once.",
        },
        T(one.app, { ...aw, id: "T6" }, "The second person saves a moment later", "", 15),
        T(one.app, { ...aw, id: "T6" }, "The second person reads line 16 and tries again", "", 16),
      ],
    },
    gone: {
      h: "APP-0018 (demo) for notice " + B.notice + " was withdrawn. The funder confirmed it on " + DM(wd.occurredAt) + ".",
      rows: [
        { a: "The application now", b: STW[stOf(B)], c: n1(B) },
        T(B, awB, "Record an award"),
        T(B, { ...wd, id: "T7" }, "Withdraw it again"),
        T(B, { ...sb, id: "T8", submissionId: "APP-0018-S2", replaces: sb.submissionId }, "Resubmit it"),
      ],
    },
    changed: {
      h: "Lines cannot be changed or removed. Each line carries the fingerprint of the line before it.",
      rows: [
        { a: "The award in line 16 is changed to USD 60,000", b: vt(R.verify(ch1)), c: "The history is no longer accepted." },
        { a: "Line 8 is removed", b: vt(R.verify(ch2)), c: "The history is no longer accepted." },
        {
          a: "The last line is cut off",
          b: vt(R.verify(ck.slice(0, 15))),
          c: "A known limit. The number of lines has to be kept somewhere else as well.",
        },
      ],
    },
  };
})();
const HCN = [
  ["missing", "Missing acknowledgment"],
  ["late", "Late acknowledgment"],
  ["letter", "Contradictory letter"],
  ["twice", "Duplicate"],
  ["two", "Two people at once"],
  ["gone", "Withdrawn"],
  ["changed", "Changed line"],
];
const normR = (t) => String(t).replace(/\s+/g, "").toUpperCase();
const PF0 = () => ({
  pref: "",
  pd: "",
  pt: "",
  pz: "",
  pp: "1",
  cd: "DOC-1702",
  cr: "",
  cpk: "",
  ca: "",
  cx: "",
  ak: "returned_for_changes",
});
const CK0 = () => ({ ref: R.REF1, pkg: "1", ans: "", dis: "" });
const DONE = (k) => R.add(R.APPS["APP-0017"], R.STEPS[k]).app;
const ANS = {
  returned_for_changes: "Returned for changes",
  declined: "Declined",
  withdrawn: "Withdrawn, confirmed by the funder",
  award_recorded: "Conditional award of USD 55,000",
};
// texts of the state tabs: heading, text, button, and the person the example is for
const TABS = {
  next: [
    "The late acknowledgment is checked",
    "M. Haddad compared DOC-1707 with the first submission, and it agrees (simulated). Nothing waits for a second person. The award and the cash have not changed. A. Okafor acts next, on the two open conditions.",
    "See the record after the check",
    "A. Okafor",
  ],
  empty: [
    "Nothing has happened outside GeFi yet",
    "This is the practice copy: APP-0017 as it stood on 24 Sep 2026, 13:30 UTC. Package revision 1 is exported. No portal visit, submission or acknowledgment is recorded.",
    "Start the practice as A. Okafor",
    "A. Okafor",
  ],
  stale: [
    "An acknowledgment came late",
    "A paper dated 30 Sep 2026 arrived on 11 Dec 2026. It is for the first submission, package revision 1. The resubmission used package revision 2 and is already confirmed. M. Haddad still has to check the paper.",
    "Check it as M. Haddad",
    "M. Haddad",
  ],
  recovery: [
    "Two funder letters disagree",
    "A later letter (simulated) says USD 50,000. The award on record says USD 55,000 and stays. M. Haddad has to get a written explanation outside GeFi. Recording how the dispute ends is not built.",
    "Show the two amounts",
    "M. Haddad",
  ],
};

const START = () => ({
  who: MH,
  ja: false,
  app: R.APPS["APP-0017"],
  pa: R.practice(),
  at: "now",
  prep: false,
  op: "",
  ...CK0(),
  ps: "visit",
  pf: PF0(),
  hc: "missing",
  lt: "conditionsMet",
  err: {},
  mg: {},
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
    const act = (t, o) => set(Object.assign({ log: [...(s.log || []), { t }] }, o || {}));
    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const who = s.who,
      jp = who === JP,
      nm = PNM(who),
      app = s.app,
      pa = s.pa,
      mg = s.mg || {},
      err = s.err || {},
      pf = s.pf,
      evs = R.eventsOf(app),
      v = R.latest(app),
      am = R.amounts(app),
      wt = R.second(app),
      nx = NEXT(app),
      oth = other(app),
      dsc = R.discrepancies(app),
      full = who === AO || who === MH;
    const tell = (at, t, o) => {
        set(Object.assign({ mg: { at, t }, err: {} }, o || {}));
        foc("m" + at + "1572");
      },
      bad = (id, f, t, keep) => {
        set(Object.assign({ err: { [f]: t } }, keep ? {} : { mg: {} }));
        foc(id + "1572");
      };
    // the second click of a double click never reaches a record button
    const once = (f) => (e) => {
      if (!(e && e.detail > 1)) f();
    };
    // errors that depend on several fields together end when any of these fields changes
    const GRP = [
        ["ref", "pkg", "ans", "dis"],
        ["pd", "pt", "pz"],
        ["cd", "cr", "cpk", "ca", "cx"],
      ],
      less = (k) => {
        const g = GRP.find((x) => x.includes(k)) || [k];
        return Object.fromEntries(Object.entries(err).filter(([j]) => !g.includes(j)));
      };
    const ed = (k) => (e) => set({ [k]: e.target.value, mg: {}, err: less(k) }),
      ep = (k) => (e) => set({ pf: { ...pf, [k]: e.target.value }, mg: {}, err: less(k) });
    const swp = (p, id) => {
      set({ who: p, mg: {}, err: {}, ...CK0(), pf: { ...PF0(), ak: pf.ak } });
      if (id) foc(id + "1572");
    };
    const canDo = (k) => [AO, MH].find((p) => R.may(p, k)),
      why = (k) =>
        who === RL
          ? nm + " prepares packages and records nothing here."
          : who === AO
            ? k === "acknowledgment_checked"
              ? nm + " records submissions, so cannot check an acknowledgment."
              : nm + " records submissions, so does not record the award."
            : nm + " checks acknowledgments, so does not record this step.";
    const ask = (k, id) =>
      R.may(who, k)
        ? { no: false, may: true }
        : {
            no: true,
            may: false,
            t: why(k) + " " + PNM(canDo(k)) + " can.",
            b: "Continue as " + PNM(canDo(k)) + " (demo)",
            sw: () => swp(canDo(k), id),
          };
    const refuse = (at, k) => {
      if (jp) return true;
      if (R.may(who, k)) return false;
      tell(at, "Refused. " + why(k) + " " + PNM(canDo(k)) + " can. Nothing changed.");
      return true;
    };
    const wtxt = wt.map((w) => (w.what === "receipt" ? "a late acknowledgment for the " + SUBN(w.submissionId) : "a submission"));
    // the waiting check
    const PKT = (n) => "The record names package revision " + n + ". Correct the package, or choose “It differs” and say what differs.",
      SAME = "The reference and the package are the same as in the record. Choose “It agrees”, or correct the reference or the package.";
    const it = app.intake[0],
      itD = it && R.DOCS[it.docId],
      itS = it && statedOf(app, it.submissionId);
    const check = () => {
      if (refuse("ck", "acknowledgment_checked") || !it) return;
      const r0 = normR(s.ref);
      if (!r0) return bad("ref", "ref", "Enter the reference on the paper.");
      if (r0.length > 200) return bad("ref", "ref", "Use 200 characters or fewer.");
      const okR = r0 === itS.externalReference,
        okP = PKD(s.pkg) === itS.packageDigest,
        same = okR && okP;
      if (!s.ans) return bad("ans", "ans", "Choose whether the paper agrees with the record.");
      if (s.ans === "yes" && !okR)
        return bad(
          "ref",
          "ref",
          "This is not the recorded reference " + itS.externalReference + ". Correct it, or choose “It differs” and say what differs.",
        );
      if (s.ans === "yes" && !okP) return bad("pkg", "pkg", PKT(revOf(app, itS.packageDigest)));
      if (s.ans === "no" && same) return bad("ans", "ans", SAME);
      const dt = s.dis.trim();
      if (s.ans === "no" && !dt) return bad("dis", "dis", "Say what differs.");
      const e = { ...R.STEPS.lateReceipt, externalReference: r0, packageDigest: PKD(s.pkg), matches: same, discrepancy: same ? null : dt },
        r = R.add(app, e);
      if (r.result !== "recorded") return tell("ck", "Refused. " + R.say(r.result));
      const w = R.second(r.app).length;
      act(
        DM(R.NOW) +
          ", " +
          nm +
          ": checked " +
          it.docId +
          " for the " +
          SUBN(it.submissionId) +
          ". " +
          (same ? "It agrees." : "It differs: " + dot(dt)),
        {
          app: r.app,
          at: "now",
          op: "",
          err: {},
          ...CK0(),
          mg: {
            at: "ck",
            t:
              (same
                ? "Acknowledgment recorded. It agrees with the first submission. "
                : "Discrepancy recorded. A. Okafor gets the right document, outside GeFi. ") +
              "The award and the cash have not changed. " +
              (w ? "Still waiting for a second person: " + w + "." : "Nothing is waiting for a second person."),
          },
        },
      );
      foc("mck1572");
    };
    // later letters
    const LT = { contradiction: R.STEPS.contradiction, conditionsMet: R.STEPS.conditionsMet },
      ltL =
        v.state === "award_disputed"
          ? []
          : [
              ["conditionsMet", "Conditions met, " + amt(LT.conditionsMet.amount)],
              ["contradiction", "Another amount, " + amt(LT.contradiction.amount)],
            ].filter(([k]) => !evs.some((e) => e.id === LT[k].id)),
      ltK = ltL.some(([k]) => k === s.lt) ? s.lt : "",
      ltE = LT[ltK];
    const letter = () => {
      if (!ltL.length || refuse("lt", "award_amended")) return;
      if (!ltE) return bad("ltp", "lt", "Choose a letter.", true);
      const r = R.add(app, ltE);
      if (r.result !== "recorded") return tell("lt", "Refused. " + R.say(r.result));
      const o = other(r.app),
        a = R.latest(r.app).award;
      act(
        DM(R.NOW) +
          ", " +
          nm +
          ": recorded letter " +
          docOf(ltE.evidenceDigest).id +
          " (simulated). " +
          (o ? "The award amount is in dispute." : "The award is confirmed."),
        {
          app: r.app,
          lt: "",
          at: "now",
          op: "",
          err: {},
          mg: {
            at: "lt",
            t: o
              ? "Letter recorded. It says " + amt(o.amount) + ", so the amount is in dispute. " + amt(a) + " stays on record."
              : "Letter recorded. The award of " + amt(a) + " is confirmed. Cash received is still " + R.money(am.received) + ".",
          },
        },
      );
      foc("mlt1572");
    };
    // history
    const past = s.at !== "now",
      ap2 = past ? PAST(app, s.at) : app,
      kept = R.chain(ap2.rows),
      prepN = kept.filter((r) => r.kind !== "submission").length,
      shown = kept.filter((r) => s.prep || r.kind === "submission"),
      ver = R.verify(R.chain(app.rows)),
      a2 = R.amounts(ap2),
      pn = NEXT(ap2, past ? s.at : undefined);
    // practice copy
    const pst = stOf(pa),
      psb = statedOf(pa, S1),
      pv = R.eventsOf(pa).some((e) => e.kind === "portal_visited"),
      pks = acksOf(pa, S1),
      pdl = ["DOC-1702", "PR2"].filter((d) => !pks.some((e) => e.evidenceDigest === (d === "PR2" ? PR2 : R.DOCS[d]).digest)),
      pcd = pdl.includes(pf.cd) ? pf.cd : "",
      pans = ["returned_for_changes", "declined", "withdrawn", "conditional_award"].includes(pst);
    const later_ = (t) => {
        const l = pa.rows.at(-1).at;
        return Date.parse(t) > Date.parse(l) ? t : new Date(Date.parse(l) + 72e5).toISOString().slice(0, 19) + "Z";
      },
      pid = () => "PRACTICE-" + (pa.rows.length + 1);
    const pdo = (e, t, o) => {
      const r = R.add(pa, e);
      if (r.result !== "recorded") return tell("pr", "Refused. " + R.say(r.result) + " Nothing changed.");
      act(
        "Practice copy, " + nm + ": " + t,
        Object.assign(
          {
            pa: r.app,
            err: {},
            mg: { at: "pr", t: cap(t) + " Now: " + STW[stOf(r.app)].toLowerCase() + ". The kept history has not changed." },
          },
          o || {},
        ),
      );
      foc("mpr1572");
    };
    const pvis = (u) => () => {
      if (refuse("pr", "portal_visited") || pv || psb) return;
      pdo(R.step("PRACTICE-VISIT", "portal_visited", who, R.PRACTICE.visit, S1, { portalUrl: u }), "recorded a visit to the portal.");
    };
    const inZ = (t) => (pf.pz === "UTC" ? "" : " (" + HM(t, pf.pz) + ")");
    const psub = () => {
      if (refuse("pr", "submission_stated") || psb) return;
      const rf = normR(pf.pref),
        tm = /^(\d{1,2}):(\d{2})$/.exec(pf.pt.trim()) || [],
        AT = R.PRACTICE.submit,
        xp = pa.rows.at(-1).kind === "export" ? pa.rows.at(-1).at : pa.rows.filter((r) => r.kind === "export").at(-1).at;
      if (!rf) return bad("pref", "pref", "Enter the reference the portal gave.");
      if (rf.length > 200) return bad("pref", "pref", "Use 200 characters or fewer.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(pf.pd) || R.toUtc(pf.pd + "T00:00", "UTC").error)
        return bad("pd", "pd", "Enter a real date, such as 24 Sep 2026.");
      if (!tm.length || Number(tm[1]) > 23 || Number(tm[2]) > 59)
        return bad("pt", "pt", "Enter a time from 00:00 to 23:59, such as 10:20.");
      if (!pf.pz) return bad("pz", "pz", "Choose the time zone the portal shows. It is never guessed.");
      const u = R.toUtc(pf.pd + "T" + tm[1].padStart(2, "0") + ":" + tm[2], pf.pz);
      if (u.error)
        return bad(
          "pt",
          "pt",
          u.error === "ambiguous_local_time"
            ? "This time occurred twice that night, when the clocks changed. Enter the UTC time and choose UTC."
            : "This time did not exist that day, because the clocks changed. Check it on the confirmation page.",
        );
      const o = DM(u.utc, pf.pz) === DM(AT, pf.pz) ? "pt" : "pd";
      if (Date.parse(u.utc) > Date.parse(AT))
        return bad(o, o, "This is after the time of recording, " + TM(AT) + inZ(AT) + ". Enter that time or earlier.");
      if (Date.parse(u.utc) < Date.parse(xp))
        return bad(o, o, "The package was exported on " + TM(xp) + inZ(xp) + ". It cannot be submitted earlier.");
      const pk = pa.packages.find((p) => String(p.revision) === pf.pp);
      if (!R.exportsOf(pa).some((x) => x.packageDigest === pk.digest))
        return bad("pp", "pp", R.say("package_not_exported") + " On 24 Sep 2026 only package revision 1 was exported.");
      pdo(
        R.step(pid(), "submission_stated", who, AT, S1, {
          packageDigest: pk.digest,
          noticeRevision: "r1",
          externalReference: rf,
          evidenceDigest: R.DOCS["DOC-1701"].digest,
          occurredAt: u.utc,
          sourceTimeZone: pf.pz,
          replaces: null,
        }),
        "recorded the submission " + rf + ".",
        { pf: PF0() },
      );
    };
    const pchk = () => {
      if (!psb || !pdl.length || refuse("pr", "acknowledgment_checked")) return;
      if (!pcd) return bad("cdp", "cd", "Choose the document to check.", true);
      const rf = normR(pf.cr),
        okR = rf === psb.externalReference,
        okP = PKD(pf.cpk) === psb.packageDigest,
        same = okR && okP,
        tx = pf.cx.trim();
      if (!rf) return bad("cr", "cr", "Enter the reference on the acknowledgment.");
      if (rf.length > 200) return bad("cr", "cr", "Use 200 characters or fewer.");
      if (!pf.cpk) return bad("cpk", "cpk", "Choose the package the acknowledgment names.");
      if (!pf.ca) return bad("ca", "ca", "Choose whether it agrees with the record.");
      if (pf.ca === "yes" && !okR)
        return bad("cr", "cr", "This is not the recorded reference " + psb.externalReference + ". Correct it, or choose “It differs”.");
      if (pf.ca === "yes" && !okP) return bad("cpk", "cpk", PKT(1));
      if (pf.ca === "no" && same) return bad("ca", "ca", SAME);
      if (pf.ca === "no" && !tx) return bad("cx", "cx", "Say what differs.");
      const at = later_(pks.length ? "2026-09-25T15:00:00Z" : R.PRACTICE.check);
      pdo(
        R.step(pid(), "acknowledgment_checked", who, at, S1, {
          externalReference: rf,
          evidenceDigest: (pcd === "PR2" ? PR2 : R.DOCS[pcd]).digest,
          occurredAt: new Date(Date.parse(psb.occurredAt) + 6e4).toISOString().slice(0, 19) + "Z",
          sourceTimeZone: psb.sourceTimeZone,
          packageDigest: PKD(pf.cpk),
          matches: same,
          discrepancy: same ? null : tx,
        }),
        same ? "checked the acknowledgment. It agrees." : "recorded a discrepancy: " + dot(tx),
        { pf: { ...PF0(), cd: "" } },
      );
    };
    const pmk = (k) =>
      R.step(pid(), k, canDo(k), later_("2026-10-14T16:10:00Z"), S1, {
        externalReference: psb ? psb.externalReference : R.REF1,
        evidenceDigest: PRL.digest,
        occurredAt: "2026-10-14T15:00:00Z",
        sourceTimeZone: R.NY,
        ...(k === "award_recorded"
          ? (({ amount, restrictions, outstandingConditions, acceptedTermsDigest }) => ({
              amount,
              restrictions,
              outstandingConditions,
              acceptedTermsDigest,
            }))(R.eventsOf(R.APPS["APP-0017"]).at(-1))
          : {}),
      });
    // both practice documents differ and nothing is settled: only a withdrawal is left
    const pdead = pst === "discrepancy" && !pdl.length,
      DEAD =
        "Both practice documents differ. Only a withdrawal can be recorded now. Start the practice again to check a document that agrees.";
    const pnow = pdead
      ? "Outside this practice, A. Okafor would get the right document from the funder."
      : NEXT(pa)
          .map((n) => n.w + " " + n.t)
          .join(" ") +
        (["returned_for_changes", "conditional_award"].includes(pst)
          ? " This practice has no step for that. Start it again to try another answer."
          : pst === "acknowledged" && !pdl.length && R.discrepancies(pa).length
            ? " This practice has no further document. Step 4 is still open."
            : "");
    const pbl = {
      visit: pv
        ? "The visit is recorded. It says only that a person opened the portal." + (psb ? "" : " Step 2 comes next.")
        : psb
          ? "The visit comes before the submission, which is already recorded. Start the practice again to record one."
          : "",
      submit: psb
        ? R.say("already_submitted") + " Its reference is " + psb.externalReference + "." + (pks.length ? "" : " Step 3 comes next.")
        : "",
      check: !psb
        ? R.say("submission_unknown") + " Do step 2 first."
        : !pdl.length
          ? pdead
            ? DEAD
            : "Both documents have been checked." + (pst === "acknowledged" ? " Step 4 is open." : "")
          : "",
      answer: ((r) =>
        r === "recorded"
          ? ""
          : pdead
            ? DEAD
            : R.say(r) +
              (r === "submission_unknown"
                ? " Do step 2 first."
                : ["submission_stated", "discrepancy"].includes(pst)
                  ? " Check an acknowledgment that agrees first. Until then only a withdrawal can be recorded."
                  : " Start the practice again to try another answer."))(R.add(pa, pmk(pf.ak)).result),
    };
    const pansw = () => {
      if (pbl.answer || refuse("pr", pf.ak)) return;
      pdo(pmk(pf.ak), "recorded the funder’s answer: " + ANS[pf.ak].toLowerCase().replace("usd", "USD") + ".");
    };
    const PK = { visit: "portal_visited", submit: "submission_stated", check: "acknowledgment_checked", answer: pf.ak },
      PI = { visit: "pr", submit: "pref", check: "cr", answer: "ak" },
      hc = CASES[s.hc];
    const vis = R.visible(app, JP, !!s.ja);
    let sbN = 0;
    const mx = Number(am.requested);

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
        ok: !jp,
        jp,
        jpY: jp && !!s.ja,
        jpN: jp && !s.ja,
        // like #1571: without access, not even the application's number or its story is named
        hdN: (jp && !s.ja) || s.tab === "denied",
        ja: !!s.ja,
        setJa: (e) => set({ ja: e.target.checked }),
        jl: [...vis]
          .sort((a, b) => (a.at < b.at ? -1 : 1))
          .map((x) => ({
            a: {
              submission_stated: sbN++ ? "Resubmitted" : "Submitted",
              acknowledgment_checked: "Acknowledgment from the funder",
              returned_for_changes: "Returned for changes",
              award_recorded: "Funder’s decision about the award",
              award_amended: "Later letter from the funder",
            }[x.kind],
            b: TM(x.at, R.NY) + " (" + TM(x.at) + ")",
          })),
        k1l: STW[v.state],
        k1: amt(v.award),
        k1s: oth
          ? "A later letter says " + amt(oth.amount) + ". AWD-0014 (demo)"
          : ((n) => (n ? pl_(n, "open condition") + ". " : "No open condition. "))(v.award.outstandingConditions.length) +
            "AWD-0014 (demo)",
        k2: R.money(am.requested),
        k2s: R.money(am.belowRequest) + " more than the award",
        k3: R.money(am.received),
        k3s: "Not yet received: " + R.money(am.notReceived) + ". An award is not cash.",
        k4: String(wt.length),
        k4s:
          (wt.length
            ? cap(and_(wtxt))
            : dsc.length
              ? "Nothing waits. " + pl_(dsc.length, "discrepancy", "discrepancies") + " open"
              : "Nothing waits") + (oth ? ". The disputed amount waits for the funder" : ""),
        srcT: app.rows.length > R.APPS["APP-0017"].rows.length ? "Demo data with simulated records" : "Demo data",
        hT: HEAD(app),
        hP: REASON(app),
        nx: nx.map((n, i) => ({ n: i ? "Then" : "Next", w: n.w, t: n.t })),
        trk: TRACK(app),
        ckT: String(wt.length),
        ckY: !!it,
        ckN: it
          ? ""
          : dsc.length
            ? "The late paper differs from the record. A. Okafor gets the right document, outside GeFi. Logging a new paper is not part of this example. Reset demo to check this one again."
            : "The late paper was checked on " +
              DM(R.NOW) +
              (past ? ". Choose “Now” in the history to see the line." : " and is in the history below."),
        ckX: oth ? "The disputed award amount is not counted here. It waits for the funder’s explanation, which M. Haddad asks for." : "",
        ckD: it
          ? kv_([
              ["Paper", it.docId + ", " + itD.title],
              ["Arrived", TM(it.arrivedAt) + ", logged by " + PNM(it.loggedBy)],
              ["Waiting", pl_(R.days(it.arrivedAt), "full day")],
              ["It names", "The first submission, package revision " + revOf(app, itS.packageDigest)],
              ["Recorded reference", itS.externalReference],
              ["Dated", TM(it.occurredAt, it.sourceTimeZone) + " (" + HM(it.occurredAt) + ")"],
            ])
          : [],
        aC: ask("acknowledgment_checked", "ref"),
        ref: s.ref,
        setRef: ed("ref"),
        pkg: s.pkg,
        setPkg: ed("pkg"),
        ans: s.ans,
        setAns: ed("ans"),
        disY: s.ans === "no",
        dis: s.dis,
        setDis: ed("dis"),
        ckGo: once(check),
        mck: mg.at === "ck" ? mg.t : "",
        err,
        bars: [
          ["Requested", am.requested, GRY, "solid"],
          [STW[v.state], v.award.minor, BLU, v.state === "confirmed_award" ? "solid" : "dashed"],
          ...(oth && oth.amount.currency === "USD" ? [["Later letter, in dispute", oth.amount.minor, RED, "dashed"]] : []),
          ["Cash received", am.received, "var(--ok)", "solid"],
        ].map(([l, a, c, d]) => ({
          l,
          v: R.money(a),
          w: ((Number(a) * 100) / mx).toFixed(2) + "%",
          b: Number(a) ? "2px " + d + " " + c : "0",
          f: d === "solid" ? c : "transparent",
        })),
        awAlt:
          "Requested " +
          R.money(am.requested) +
          ". " +
          STW[v.state] +
          " " +
          amt(v.award) +
          ". " +
          (oth ? "A later letter says " + amt(oth.amount) + ". " : "") +
          "Cash received " +
          R.money(am.received) +
          ".",
        awD: kv_([
          ["Decided", TM(R.eventsOf(app).find((e) => e.kind === "award_recorded").occurredAt, R.NY)],
          ["Against the request", R.money(am.belowRequest) + " less than requested"],
          ["Restriction", v.award.restrictions.join("; ")],
          [
            "Open conditions",
            v.award.outstandingConditions.length ? v.award.outstandingConditions.join("; ") + ". The letter gives no due date." : "None",
          ],
          ["Accepted terms", ((t) => (t ? docOf(t).id + " (simulated)" : "None yet"))(termsOf(app))],
          [
            "Cash the project can use",
            "Changes by " + R.money(am.cashChange) + ". An award is not cash, and restricted grant money counts as 0.",
          ],
        ]),
        dsY: !!oth,
        ds1: amt(v.award),
        ds1s: "DOC-1706, award letter of " + DM(evs.find((e) => e.kind === "award_recorded").occurredAt) + ". Stays on record.",
        ds2: oth ? amt(oth.amount) : "",
        ds2s: oth
          ? docOf(oth.evidenceDigest).id +
            ", letter of " +
            DM(oth.occurredAt) +
            " (simulated). " +
            (oth.amount.currency === "USD" ? R.money((BigInt(v.award.minor) - BigInt(oth.amount.minor)).toString()) + " less." : "")
          : "",
        ltY: ltL.length > 0,
        lts: ltL.map(([k, t]) => ch(k === ltK, t, () => set({ lt: k, mg: {}, err: {} }))),
        aL: ask("award_amended", "mlb"),
        ltGo: once(letter),
        mlt: mg.at === "lt" ? mg.t : "",
        at: s.at,
        setAt: (e) => set({ at: e.target.value, op: "" }),
        pvY: past,
        pvT: past
          ? "On " +
            TM(s.at) +
            ": " +
            STW[stOf(ap2)].toLowerCase() +
            ". Waiting for a second person: " +
            R.second(ap2).length +
            ". " +
            (a2.award === null ? "No award was on record." : "Award on record: " + R.money(a2.award) + ".") +
            " Next then: " +
            pn.map((n) => n.w + " " + n.t).join(" ")
          : "",
        rows: shown.map((r) =>
          Object.assign(ex("l" + r.sequence, s.op, "l" + r.sequence + "-1572"), LINE(ap2, r, full), {
            tog: () => set({ op: s.op === "l" + r.sequence ? "" : "l" + r.sequence }),
          }),
        ),
        noR: !shown.length
          ? "Nothing happened outside GeFi yet. " + pl_(prepN, "preparation line") + (prepN === 1 ? " is" : " are") + " hidden."
          : "",
        ppT: (s.prep ? "Hide" : "Show") + " the " + pl_(prepN, "preparation line"),
        ppP: s.prep ? "true" : "false",
        ppF: () => set({ prep: !s.prep, op: "" }),
        chT:
          (past ? "Then: " : "") +
          pl_(kept.length, "line") +
          ", " +
          prepN +
          " for preparation and " +
          (kept.length - prepN) +
          " outside GeFi. " +
          (ver.ok
            ? "Every line fits the one before it. A line cut off at the end would not show here."
            : "The history is broken at line " + ver.line + "."),
        clT:
          "Notice " +
          app.notice +
          " r1 of the Regional Resilience Fund (demo) closed on " +
          TM(CLOSE, R.NY) +
          " (" +
          HM(CLOSE) +
          "). The resubmission was made before that.",
        pss: [
          ["visit", "1 Visit the portal", pv],
          ["submit", "2 Record the submission", !!psb],
          ["check", "3 Check the acknowledgment", pks.some((e) => e.matches)],
          ["answer", "4 Record the answer", pans],
        ].map(([k, t, d]) => ch(s.ps === k, t + (d ? ", done" : ""), () => set({ ps: k, mg: {}, err: {} }))),
        pT: "Practice copy: " + STW[pst].toLowerCase() + ".",
        pN: pnow,
        st: { visit: s.ps === "visit", submit: s.ps === "submit", check: s.ps === "check", answer: s.ps === "answer" },
        pB: pbl[s.ps],
        pO: !pbl[s.ps],
        pdE: kv_([
          ["Evidence kept", "DOC-1701, " + R.DOCS["DOC-1701"].title],
          ["Notice", pa.notice + " revision r1"],
          ["Package fingerprint", PKD(pf.pp) + " (demo)"],
        ]),
        pvR: pa.rows.length > 4,
        prw: R.chain(pa.rows)
          .slice(4)
          .map((r) =>
            Object.assign(ex("p" + r.sequence, s.op, "p" + r.sequence + "-pr1572"), LINE(pa, r, full), {
              tog: () => set({ op: s.op === "p" + r.sequence ? "" : "p" + r.sequence }),
            }),
          ),
        aP: pbl[s.ps] ? { no: false, may: false } : ask(PK[s.ps], PI[s.ps]),
        addr: R.PORTALS[0],
        vGo: once(pvis(R.PORTALS[0])),
        vBad: pvis(R.PORTALS[0] + "?project=PRJ-023"),
        pref: pf.pref,
        setPref: ep("pref"),
        pd: pf.pd,
        setPd: ep("pd"),
        pt: pf.pt,
        setPt: ep("pt"),
        pz: pf.pz,
        setPz: ep("pz"),
        pp: pf.pp,
        setPp: ep("pp"),
        sGo: once(psub),
        sDm: () => {
          set({ pf: { ...pf, pref: R.REF1, pd: "2026-09-24", pt: "10:20", pz: R.NY, pp: "1" }, err: {}, mg: {} });
          foc("pref1572");
        },
        pdW: R.toUtc(pf.pd + "T00:00", "UTC").utc ? DM(pf.pd + "T00:00:00Z") : pf.pd ? "Not a usable date yet" : "No date yet",
        cds: pdl.map((d) =>
          ch(d === pcd, d === "PR2" ? PR2.title : d + ", " + R.DOCS[d].title, () => set({ pf: { ...pf, cd: d }, mg: {}, err: {} })),
        ),
        cR: psb
          ? "Recorded: " +
            psb.externalReference +
            ", package revision 1." +
            (pst === "submission_stated" || pst === "discrepancy"
              ? ""
              : ["withdrawn", "declined"].includes(pst)
                ? " The application is closed. A further acknowledgment is kept, and nobody has to act on it."
                : " A further acknowledgment is kept and does not change the status. If it differs, that opens a discrepancy for A. Okafor.")
          : "",
        cr: pf.cr,
        setCr: ep("cr"),
        cpk: pf.cpk,
        setCpk: ep("cpk"),
        ca: pf.ca,
        setCa: ep("ca"),
        cxY: pf.ca === "no",
        cx: pf.cx,
        setCx: ep("cx"),
        cGo: once(pchk),
        cOk: () => {
          set({ pf: { ...pf, cd: pcd || pdl[0], cpk: "1", cr: psb.externalReference, ca: "yes", cx: "" }, err: {}, mg: {} });
          foc("cr1572");
        },
        cNo: () => {
          set({
            pf: {
              ...pf,
              cd: pcd || pdl[0],
              cpk: "1",
              cr: psb.externalReference === R.REF1 ? "RIF-2026-00481" : R.REF1,
              ca: "no",
              cx: "Two digits are swapped",
            },
            err: {},
            mg: {},
          });
          foc("cr1572");
        },
        ak: pf.ak,
        setAk: ep("ak"),
        aGo: once(pansw),
        mpr: mg.at === "pr" ? mg.t : "",
        pRs: once(() => {
          const o = { pa: R.practice(), pf: PF0(), ps: "visit", op: "", err: {}, mg: {} };
          if (pa.rows.length > 4) act("Practice copy: started again.", o);
          else set(o);
          foc("pr1572");
        }),
        hcs: HCN.map(([k, t]) => ch(k === s.hc, t, () => set({ hc: k }))),
        hcH: hc.h,
        hcR: hc.rows,
        who,
        setWho: (e) => {
          if (e.target.value !== who) swp(e.target.value, "who");
        },
        // the tabs show no amount, reference, document or package while J. Park is selected
        tb: Object.fromEntries(
          Object.entries(TABS).map(([k, [h, t, b, w]]) => [
            k,
            jp
              ? {
                  h: "This example is not for J. Park",
                  p:
                    "It is for " +
                    w +
                    ". " +
                    (s.ja
                      ? "J. Park sees only the dates of what happened outside GeFi, so nothing else is shown here."
                      : "J. Park was not given separate access to this application, so nothing is shown here."),
                  b: "See the example as " + w,
                }
              : { h, p: t, b },
          ]),
        ),
        back: {
          next: this.back({ who: AO, app: DONE("lateReceipt") }, "hd1572"),
          emp: this.back({ who: AO }, "pr1572"),
          den: this.back({ who: JP, ja: false }, "jp1572"),
          stale: this.back({ who: MH }, "ref1572"),
          rec: this.back({ who: MH, app: DONE("contradiction") }, "ds1572"),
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
