// #1522 Durable run drawer with retries and cancellation: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const R = (() => {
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
  const at = (hms) => Date.parse("2026-12-15T" + hms + "Z"),
    hms = (t) => new Date(t).toISOString().slice(11, 19);
  const NOW = at("11:00:00"),
    DEADLINE = 15 * 60000,
    RETRIES = 3;
  const PROJECT = "PRJ-014";
  const RIGHTS = {
    lindqvist: ["jobs:write", "runs:read", "runs:write"],
    okafor: ["jobs:write", "jobs:recover", "runs:read"],
    haddad: ["runs:read"],
    park: ["runs:read"],
    viewer: ["runs:read"],
    "wk-1": ["jobs:work", "runs:write"],
    "wk-2": ["jobs:work", "runs:write"],
    service: ["jobs:recover"],
  };
  const REQUEST = { run: "RUN-2360", model: "GF-M38 runway-1.0.0", assumptions: "ASM-0007 v4", limitMinutes: 20 };
  const NEXT = {
    preparing: ["training", "proving", "evaluating"],
    training: ["proving", "verifying", "evaluating"],
    proving: ["verifying"],
    verifying: ["evaluating"],
    evaluating: ["publishing"],
    publishing: ["completed"],
  };
  const ended = (s) => s === "completed" || s === "failed" || s === "canceled";
  const no = (refused) => ({ refused });
  const world = (o = {}) => ({ slots: 1, policy: true, jobs: [], outputs: [], stopped: {}, deliveries: [], revoked: {}, ...o });
  const can = (w, who, right) => !w.revoked[who] && (RIGHTS[who] || []).includes(right);
  const job = (w, id) => w.jobs.find((j) => j.id === id);
  const used = (w) => w.jobs.reduce((n, j) => n + (j.lease !== null ? j.slots : 0), 0);
  function commit(j, t, reason = null) {
    const e = { rev: j.events.length, stage: j.stage, at: t, reason, attempt: j.attempt };
    j.events.push(e);
    return { ok: true, job: j };
  }
  const owned = (j, who, gen, t) => !ended(j.stage) && j.worker === who && j.gen === gen && j.lease !== null && t < j.lease;
  function launch(w, who, t, key, id, request, o = {}) {
    if (!can(w, who, "jobs:write")) return no("not_found");
    const digest = fp({ id, key, project: PROJECT, request }),
      before = w.jobs.find((j) => j.key === key);
    if (before) return before.digest === digest ? { ok: true, again: true, job: before } : no("idempotency_conflict");
    if (!w.policy) return no("job_policy_unavailable");
    if (job(w, id)) return no("job_exists");
    const j = {
      id,
      key,
      request,
      digest,
      by: who,
      stage: "queued",
      attempt: 0,
      gen: 0,
      lease: null,
      started: null,
      worker: null,
      accepted: null,
      overBudget: false,
      slots: 1,
      tries: 3,
      leaseSeconds: 300,
      wallSeconds: request.limitMinutes * 60,
      events: [],
      ...o,
    };
    w.jobs.push(j);
    return commit(j, t);
  }
  const receipt = (j) => ({ id: j.id, project: PROJECT, digest: j.digest, at: j.events[0].at });
  function waiting(j, t) {
    if (j.stage !== "queued") return null;
    const e = j.events[j.events.length - 1];
    return { ref: fp(["job-dispatch", PROJECT, j.id, e.rev]), until: e.at + DEADLINE, expired: t >= e.at + DEADLINE };
  }
  const pending = (w, t) =>
    w.jobs
      .map((j) => waiting(j, t))
      .filter((x) => x && !x.expired)
      .map((x) => x.ref);
  const expired = (w, t) => w.jobs.map((j) => ({ id: j.id, ...waiting(j, t) })).filter((x) => x.expired);
  const ANSWERS = { claimed: "ack", not_pending: "ack", refused: "ack", expired: "dead", busy: "retry", unavailable: "retry" };
  function claim(w, who, t, ref, down) {
    if (down) return "unavailable";
    if (!/^[a-f0-9]{16}$/.test(String(ref))) return "refused";
    const j = w.jobs.find((x) => {
      const p = waiting(x, t);
      return p && p.ref === ref;
    });
    if (!j) return "not_pending";
    if (!can(w, who, "jobs:work")) return "refused";
    if (waiting(j, t).expired) return "expired";
    if (j.attempt >= j.tries) return "unavailable";
    const until = (j.started === null ? t : j.started) + j.wallSeconds * 1000;
    if (t >= until) {
      j.stage = "failed";
      commit(j, t, "wall_limit_exceeded");
      return "not_pending";
    }
    if (!w.policy) return "refused";
    if (used(w) + j.slots > w.slots) return "busy";
    j.attempt++;
    j.gen++;
    j.stage = "preparing";
    if (j.started === null) j.started = t;
    j.lease = Math.min(until, t + j.leaseSeconds * 1000);
    j.worker = who;
    commit(j, t);
    return "claimed";
  }
  function deliver(w, who, t, ref, down = false) {
    const target = w.jobs.find((j) => j.events.some((e) => e.stage === "queued" && fp(["job-dispatch", PROJECT, j.id, e.rev]) === ref));
    const answer = claim(w, who, t, ref, down),
      d = {
        at: t,
        who,
        ref,
        job: target ? target.id : null,
        answer,
        next: ANSWERS[answer],
        attempt: target && answer === "claimed" ? target.attempt : null,
      };
    w.deliveries.push(d);
    return d;
  }
  function worker(w, who, t, id, gen, act) {
    const j = job(w, id);
    if (!can(w, who, "jobs:work") || !j) return no("not_found");
    return owned(j, who, gen, t) ? act(j) : no("stale_worker_lease");
  }
  const beat = (w, who, t, id, gen) =>
    worker(w, who, t, id, gen, (j) => {
      if (j.stage === "cancel_requested") return no("cancellation_requested");
      if (!w.policy) return no("job_policy_unavailable");
      const until = Math.min(j.started + j.wallSeconds * 1000, t + j.leaseSeconds * 1000);
      if (until <= j.lease) return { ok: true, job: j };
      j.lease = until;
      return commit(j, t, "lease_renewed");
    });
  const measure = (w, who, t, id, gen) =>
    worker(w, who, t, id, gen, (j) => (w.policy ? commit(j, t, "measurements_recorded") : no("job_policy_unavailable")));
  const save = (w, who, t, id, gen, file) =>
    worker(w, who, t, id, gen, (j) => {
      if (j.stage === "cancel_requested") return no("cancellation_requested");
      if (w.outputs.some((o) => o.job === id && o.attempt === j.attempt)) return no("output_conflict");
      w.outputs.push({ id: file, job: id, attempt: j.attempt, at: t });
      return { ok: true, job: j };
    });
  const stopKey = (id, attempt) => id + "/" + attempt;
  function confirmStop(w, t, id, evidence) {
    const j = job(w, id),
      k = stopKey(id, j.attempt);
    if (!j.attempt || w.stopped[k]) return no("nothing_to_confirm");
    w.stopped[k] = { at: t, evidence };
    return { ok: true, job: j };
  }
  const advance = (w, who, t, id, gen, stage, file) =>
    worker(w, who, t, id, gen, (j) => {
      if (!(NEXT[j.stage] || []).includes(stage)) return no("invalid_job_transition");
      if (!w.policy) return no("job_policy_unavailable");
      if (stage === "completed") {
        if (!w.outputs.some((o) => o.id === file && o.job === id && o.attempt === j.attempt)) return no("output_not_committed");
        if (!w.stopped[stopKey(id, j.attempt)]) return no("worker_stop_unconfirmed");
        j.accepted = file;
        j.worker = null;
        j.lease = null;
      }
      j.stage = stage;
      return commit(j, t);
    });
  function cancel(w, who, t, id) {
    const j = job(w, id);
    if (!can(w, who, "jobs:write") || !j) return no("not_found");
    if (ended(j.stage) || j.stage === "cancel_requested") return { ok: true, unchanged: true, job: j };
    j.stage = j.lease === null ? "canceled" : "cancel_requested";
    return commit(j, t);
  }
  const endCancel = (w, who, t, id, gen) =>
    worker(w, who, t, id, gen, (j) => {
      if (j.stage !== "cancel_requested") return no("cancellation_not_requested");
      if (!w.stopped[stopKey(id, j.attempt)]) return no("worker_stop_unconfirmed");
      j.stage = "canceled";
      j.worker = null;
      j.lease = null;
      j.gen++;
      return commit(j, t);
    });
  function recover(w, who, t, id) {
    const j = job(w, id);
    if (!can(w, who, "jobs:recover") || !j) return no("not_found");
    if (j.lease === null || t < j.lease) return no("lease_not_expired");
    if (!w.stopped[stopKey(id, j.attempt)]) return no("worker_stop_unconfirmed");
    const over = t >= j.started + j.wallSeconds * 1000;
    j.stage = j.stage === "cancel_requested" ? "canceled" : j.stage === "failed" || over || j.attempt >= j.tries ? "failed" : "queued";
    j.worker = null;
    j.lease = null;
    j.gen++;
    return commit(j, t, "lease_expired");
  }
  function redriveCheck(w, who, t, ref) {
    if (!can(w, who, "jobs:recover")) return no("not_found");
    const j = w.jobs.find((x) => {
      const p = waiting(x, t);
      return p && p.ref === ref;
    });
    if (!j) return no("not_found");
    if (!waiting(j, t).expired) return no("dispatch_not_expired");
    if (!w.policy) return no("job_policy_unavailable");
    if (j.attempt >= j.tries || j.overBudget || (j.started !== null && t >= j.started + j.wallSeconds * 1000))
      return no("job_budget_exhausted");
    return { ok: true, job: j };
  }
  const sameRegion = (queue, dead) => [...queue].sort().join() === [...dead].sort().join();
  function status(w, id, t) {
    const j = job(w, id),
      s = j.stage,
      stop = !!w.stopped[stopKey(id, j.attempt)];
    if (s === "queued")
      return waiting(j, t).expired ? { key: "expired", word: "Waiting for approval to send again" } : { key: "waiting", word: "Waiting" };
    if (s === "cancel_requested") return { key: "stopping", word: "Stopping", stop };
    if (s === "canceled") return { key: "stopped", word: "Stopped" };
    if (s === "completed") return { key: "completed", word: "Completed" };
    if (s === "failed")
      return j.lease !== null ? { key: "failing", word: "Failed, stop not confirmed" } : { key: "failed", word: "Failed" };
    return t >= j.lease ? { key: "silent", word: "Worker not responding" } : { key: "running", word: "Running" };
  }
  const mayCancel = (w, who, id, t) =>
    can(w, who, "jobs:write") && ["waiting", "expired", "running", "silent"].includes(status(w, id, t).key);
  const counts = (w, id) => ({
    deliveries: w.deliveries.filter((d) => d.job === id).length,
    attempts: job(w, id).attempt,
    repeats: w.deliveries.filter((d) => d.job === id && d.answer === "not_pending").length,
    faults: w.deliveries.filter((d) => d.job === id && d.next === "retry").length,
    saved: w.outputs.filter((o) => o.job === id).length,
    accepted: job(w, id).accepted ? 1 : 0,
  });
  function sees(w, who, id) {
    const none = { job: false, result: null };
    if (who === "park") return none;
    const j = job(w, id);
    if (!j) return none;
    return { job: can(w, who, "jobs:write"), result: can(w, who, "runs:read") ? j.accepted : null };
  }
  const KEY = "northwind-runway-2360",
    ID = "JR-0381";
  const refNow = (w, id, t) => {
    const p = waiting(job(w, id), t);
    return p && p.ref;
  };
  function story() {
    const w = world();
    let A, B;
    const go = (r) => {
      if (r.refused) throw new Error(r.refused);
      return r;
    };
    go(launch(w, "lindqvist", at("10:48:00"), KEY, ID, REQUEST));
    A = refNow(w, ID, at("10:48:00"));
    deliver(w, "wk-1", at("10:48:02"), A);
    go(advance(w, "wk-1", at("10:48:06"), ID, 1, "evaluating"));
    go(launch(w, "lindqvist", at("10:48:20"), KEY, ID, REQUEST));
    deliver(w, "wk-2", at("10:48:40"), A);
    go(confirmStop(w, at("10:53:20"), ID, "TR-0380"));
    go(recover(w, "service", at("10:53:30"), ID));
    B = refNow(w, ID, at("10:53:30"));
    deliver(w, "wk-2", at("10:53:32"), B, true);
    deliver(w, "wk-2", at("10:53:45"), B);
    go(advance(w, "wk-2", at("10:53:50"), ID, 3, "evaluating"));
    go(beat(w, "wk-2", at("10:57:00"), ID, 3));
    deliver(w, "wk-1", at("10:57:10"), B);
    w.refs = { A, B };
    return w;
  }
  function parked() {
    const w = world();
    launch(w, "lindqvist", at("10:40:00"), "test-30", "TJ-30", { test: 30, limitMinutes: 20 });
    const ref = refNow(w, "TJ-30", at("10:40:00"));
    ["10:40:01", "10:40:31", "10:41:01", "10:41:31"].forEach((x) => deliver(w, "wk-1", at(x), ref, true));
    w.ref = ref;
    w.deadAt = at("10:41:31");
    return w;
  }
  function tenJobs(per = 20) {
    const w = world({ slots: 10 });
    let t = at("10:00:00");
    for (let n = 1; n <= 10; n++) launch(w, "lindqvist", t, "test-" + n, "TJ-" + String(n).padStart(2, "0"), { test: n, limitMinutes: 20 });
    const committed = pending(w, t).length,
      queue = [],
      send = (n) => {
        const r = pending(w, t).slice(0, n);
        queue.push(...r);
        return r.length;
      };
    const sent = [send(0), send(5), send(10)],
      refs = [...new Set(queue)];
    for (let k = 0; k < per * refs.length; k++) {
      t += 100;
      deliver(w, k % 2 ? "wk-1" : "wk-2", t, refs[k % refs.length]);
    }
    let results = 0;
    for (const j of w.jobs) {
      const [who, gen, f] = [j.worker, j.gen, "RCP-" + j.id];
      t += 100;
      advance(w, who, t, j.id, gen, "evaluating");
      advance(w, who, t, j.id, gen, "publishing");
      save(w, who, t, j.id, gen, f);
      confirmStop(w, t, j.id, "test");
      if (advance(w, who, t, j.id, gen, "completed", f).ok) results++;
    }
    const c = (a) => w.deliveries.filter((d) => d.answer === a).length;
    return {
      committed,
      sent,
      distinct: refs.length,
      jobs: w.jobs.length,
      deliveries: w.deliveries.length,
      claimed: c("claimed"),
      repeats: c("not_pending"),
      attempts: w.jobs.reduce((n, j) => n + j.attempt, 0),
      results,
      duplicates: results - new Set(w.jobs.map((j) => j.accepted)).size,
      waiting: pending(w, t).length,
    };
  }
  const POINTS = ["Claim the job"];
  for (const s of ["training", "proving", "verifying", "evaluating", "publishing"])
    POINTS.push("Renew the claim", "Report use", "Move to " + s);
  POINTS.push("Renew the claim", "Report use", "Save the result file", "Publish as accepted");
  function pause(point, cancelFirst) {
    const w = world(),
      id = "TJ",
      last = POINTS.length - 1;
    let t = at("10:00:00");
    launch(w, "lindqvist", t, "k", id, { limitMinutes: 20 });
    const ref = refNow(w, id, t);
    const step = (n) => {
      t += 1000;
      const x = POINTS[n],
        g = job(w, id).gen;
      return n === 0
        ? deliver(w, "wk-1", t, ref)
        : x === "Renew the claim"
          ? beat(w, "wk-1", t, id, g)
          : x === "Report use"
            ? measure(w, "wk-1", t, id, g)
            : x === "Save the result file"
              ? save(w, "wk-1", t, id, g, "F")
              : n === last
                ? advance(w, "wk-1", t, id, g, "completed", "F")
                : advance(w, "wk-1", t, id, g, x.slice(8));
    };
    for (let n = 0; n < point; n++) step(n);
    if (point === last) confirmStop(w, t, id, "test");
    let r;
    if (cancelFirst) {
      t += 1000;
      cancel(w, "lindqvist", t, id);
      r = step(point);
    } else {
      r = step(point);
      t += 1000;
      cancel(w, "lindqvist", t, id);
    }
    const j = job(w, id),
      first = j.stage,
      held = used(w),
      early = first === "cancel_requested" && point !== last ? endCancel(w, "wk-1", t, id, j.gen).refused : null;
    if (first === "cancel_requested") {
      if (!w.stopped[stopKey(id, 1)]) confirmStop(w, t, id, "test");
      t += 1000;
      endCancel(w, "wk-1", t, id, j.gen);
    }
    const late = advance(w, "wk-1", t, id, Math.max(1, j.gen), "completed", "F").refused;
    return {
      point: point + 1,
      step: POINTS[point],
      order: cancelFirst ? "cancel first" : "step first",
      answer: r.refused || r.answer || "done",
      after: first,
      held,
      early,
      final: j.stage,
      slot: used(w),
      accepted: j.accepted ? 1 : 0,
      late,
    };
  }
  function pauseAll() {
    const rows = [];
    for (const c of [true, false]) for (let p = 0; p < POINTS.length; p++) rows.push(pause(p, c));
    const n = (f) => rows.filter(f).length;
    return {
      rows,
      cases: rows.length,
      stopped: n((r) => r.final === "canceled"),
      completed: n((r) => r.final === "completed"),
      neverStarted: n((r) => r.after === "canceled"),
      heldUntilStop: n((r) => r.after === "cancel_requested" && r.held === 1 && r.slot === 0),
      acceptedAfterStop: n((r) => r.final === "canceled" && r.accepted),
    };
  }
  const batch = (answers) => ({
    done: answers.filter((a) => ANSWERS[a] === "ack").length,
    again: answers.filter((a) => ANSWERS[a] === "retry").length,
    dead: answers.filter((a) => ANSWERS[a] === "dead").length,
  });
  const outage = (faults, retries = RETRIES) => ({ deliveries: Math.min(faults + 1, retries + 1), dead: faults > retries });
  return {
    fp,
    at,
    hms,
    NOW,
    DEADLINE,
    RETRIES,
    PROJECT,
    RIGHTS,
    REQUEST,
    KEY,
    ID,
    ANSWERS,
    POINTS,
    world,
    can,
    job,
    used,
    launch,
    receipt,
    waiting,
    refNow,
    pending,
    expired,
    deliver,
    beat,
    measure,
    save,
    confirmStop,
    advance,
    cancel,
    endCancel,
    recover,
    redriveCheck,
    sameRegion,
    status,
    mayCancel,
    counts,
    sees,
    story,
    parked,
    tenJobs,
    pause,
    pauseAll,
    batch,
    outage,
  };
})();
const T = R.at,
  HM = R.hms,
  ID = R.ID,
  FILE = "RCP-2360-2",
  RUN = "RUN-2360",
  AMB = "var(--wa)",
  BLU = "var(--prit)",
  GRY = "var(--mu)",
  DAY = "15 Dec 2026";
const WHO = { L: "R. Lindqvist", O: "A. Okafor", H: "M. Haddad", P: "J. Park", V: "Demo viewer (no name)" },
  KEYW = { L: "lindqvist", O: "okafor", H: "haddad", P: "park", V: "viewer" },
  NAME = Object.fromEntries(Object.keys(KEYW).map((k) => [KEYW[k], WHO[k]]));
const PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  kv = (a) => a.map(([k, v]) => ({ k, v })),
  LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const SEND = (w, id) =>
  w.jobs
    .find((j) => j.id === id)
    .events.filter((e) => e.stage === "queued")
    .map((e) => R.refNow({ jobs: [{ id, stage: "queued", events: [e] }] }, id, e.at))
    .pop();
const DO = {
  stop: (w, t, a) => {
    const who = a.who || "lindqvist",
      r = a.no ? { refused: "not_found" } : R.cancel(w, who, t, ID);
    w.req.push({ at: t, who, end: r.refused ? "refused" : r.unchanged ? "late" : "done" });
    return r;
  },
  tj0: (w, t) => {
    R.launch(w, "lindqvist", t - 1000, "test-21", "TJ-21", { test: 21, limitMinutes: 20 });
    return R.deliver(w, "wk-1", t, SEND(w, "TJ-21"));
  },
  tj: (w, t) => R.deliver(w, "wk-1", t, SEND(w, "TJ-21")),
  pub: (w, t) => R.advance(w, "wk-2", t, ID, 3, "publishing"),
  save: (w, t) => R.save(w, "wk-2", t, ID, 3, FILE),
  fin: (w, t) => R.advance(w, "wk-2", t, ID, 3, "completed", FILE),
  proof: (w, t) => R.confirmStop(w, t, ID, "TR-0381"),
  end: (w, t) => R.endCancel(w, "wk-2", t, ID, 3),
  back: (w, t) => R.recover(w, "service", t, ID),
  old: (w, t) => R.deliver(w, "wk-1", t, SEND(w, ID)),
};
const WAIT = () => {
  const w = R.world();
  R.launch(w, "lindqvist", T("10:48:00"), R.KEY, ID, R.REQUEST);
  return w;
};
const mk = (b, acts, rev) => {
  const w = b === "wait" ? WAIT() : R.story();
  w.req = [];
  acts.forEach((a) => DO[a.k](w, T(a.t), a));
  Object.assign(w.revoked, rev || {});
  return w;
};
const TOLD = {
  output_not_committed: "Refused. No result file is saved yet.",
  worker_stop_unconfirmed: "Refused. There is no proof yet that the work has ended.",
  cancellation_requested: "Refused. A stop has been asked for.",
  invalid_job_transition: "Refused. A stop has been asked for, so no result is accepted.",
  not_found: "Refused. Not found.",
  job_policy_unavailable: "Refused. The rules no longer allow this run.",
};
const AGAIN = (w, d) => w.deliveries.some((x) => x !== d && x.ref === d.ref && x.at < d.at);
const SAY = (k, r, w) => {
  const j = R.job(w, ID);
  if (r.refused)
    return r.refused === "stale_worker_lease"
      ? j.stage === "canceled"
        ? "Refused. The run is already stopped."
        : "Refused. This worker’s period has ended."
      : r.refused === "lease_not_expired"
        ? "Too early. The worker’s period runs until " + HM(j.lease) + "."
        : TOLD[r.refused] || "Refused.";
  if (r.answer === "not_pending" && !AGAIN(w, r)) return "No longer needed. Nothing was started.";
  if (r.answer)
    return r.answer === "claimed"
      ? r.job + " gets the free slot."
      : r.answer === "busy"
        ? "The slot is in use. " + r.job + " waits and its message comes again."
        : "Repeat. Nothing was started.";
  if (k === "stop")
    return r.unchanged
      ? j.stage === "completed"
        ? "Completed before the stop request. The request changed nothing. No entry was added."
        : "Nothing changed. No entry was added."
      : j.stage === "canceled"
        ? "Stopped at once. Nothing was started."
        : "Stop request recorded. Work may still be running.";
  return (
    {
      pub: "The calculation is done. The result is being saved.",
      save: "Result file " + FILE + " saved. Not accepted yet.",
      fin: "Completed. " + FILE + " is the accepted result.",
      proof: "Proof TR-0381 (demo) recorded. The run is not closed yet.",
      end: "Stopped. The slot is free.",
      back: "Stopped. The slot is free.",
    }[k] || "Done."
  );
};
const HOLD = (w) => {
    const j = w.jobs.find((x) => x.lease !== null);
    return j ? (j.id === ID ? RUN : j.id) : "";
  },
  SLOT = (w) => R.used(w) + " of " + w.slots;
const ORD = {
  A: {
    t: "Stop asked first",
    base: "run",
    k: [1, 4, 5, 6],
    s: [
      ["tj0", "11:00:11", "Test job TJ-21 asks for the slot"],
      ["stop", "11:00:20", ""],
      ["tj", "11:00:23", "TJ-21 asks again"],
      ["save", "11:00:25", "The worker tries to save a result"],
      ["end", "11:00:30", "The worker reports “stopped” without proof"],
      ["proof", "11:00:50", "Proof arrives that the work has ended"],
      ["end", "11:00:52", "The worker reports “stopped”"],
      ["tj", "11:00:53", "TJ-21 asks again"],
      ["fin", "11:01:00", "A late result of attempt 2 arrives"],
      ["old", "11:01:02", "The old message is delivered again"],
    ],
  },
  B: {
    t: "Completed first",
    base: "run",
    k: [2, 3, 5, 6],
    s: [
      ["pub", "11:00:05", "Attempt 2 finishes its calculation"],
      ["fin", "11:00:06", "The worker reports “completed” without a file"],
      ["save", "11:00:08", "The worker saves the result file"],
      ["fin", "11:00:09", "The worker reports “completed” without proof"],
      ["proof", "11:00:12", "Proof arrives that the work has ended"],
      ["fin", "11:00:14", "The worker reports “completed”"],
      ["stop", "11:00:20", ""],
    ],
  },
  S: {
    t: "File saved, then stop",
    base: "run",
    k: [1, 2, 4, 5],
    s: [
      ["pub", "11:00:05", "Attempt 2 finishes its calculation"],
      ["save", "11:00:08", "The worker saves the result file"],
      ["stop", "11:00:10", ""],
      ["proof", "11:00:12", "Proof arrives that the work has ended"],
      ["fin", "11:00:14", "The worker reports “completed”"],
      ["end", "11:00:16", "The worker reports “stopped”"],
    ],
  },
  C: {
    t: "No proof in time",
    base: "run",
    k: [0, 2, 3, 5],
    s: [
      ["stop", "11:00:20", ""],
      ["back", "11:01:59", "The service tries to take the run back"],
      ["back", "11:02:05", "The service tries again, still no proof"],
      ["proof", "11:02:30", "Proof arrives that the work has ended"],
      ["end", "11:02:31", "The worker reports “stopped”"],
      ["back", "11:02:32", "The service takes the run back"],
    ],
  },
  D: {
    t: "Stopped before it started",
    base: "wait",
    k: [0, 1],
    s: [
      ["stop", "11:00:20", ""],
      ["old", "11:00:30", "The message is delivered after the stop"],
    ],
  },
  X: { t: "Refused request of R. Lindqvist", base: "run", k: [0], s: [["stop", "11:00:20", ""]] },
};
const PLAY = (k, who) => {
  const o = { ...ORD[k] },
    w = mk(o.base, []),
    no = k === "X";
  o.acts = o.s.map(([a, t]) => ({ k: a, t, who, no: no && a === "stop" }));
  o.rows = o.s.map(([a, t, b], i) => {
    const r = DO[a](w, T(t), o.acts[i]),
      h = HOLD(w);
    return {
      key: o.k.includes(i),
      a: t,
      b: b || NAME[who] + " asks to stop",
      c: SAY(a, r, w),
      d: R.status(w, ID, T(t)).word,
      e: SLOT(w) + (h ? ", " + h : ", free"),
    };
  });
  const c = R.counts(w, ID),
    st = R.status(w, ID, T(o.s[o.s.length - 1][1])),
    ask = R.job(w, ID).events.find((e) => e.stage === "cancel_requested"),
    end = R.job(w, ID).events.find((e) => e.stage === "canceled");
  o.sum = no
    ? "In this order the access of R. Lindqvist has ended, so their stop request is refused and answered “not found”. The run goes on: " +
      st.word +
      " at the end of the order. A. Okafor could still ask to stop it then."
    : st.key === "completed"
      ? "Ends as Completed. The result was accepted before the stop request, so the request changed nothing. This order is called “completed before cancel”."
      : "Ends as Stopped, with " +
        (c.saved ? PL(c.saved, "file") + " saved and " : "") +
        PL(c.accepted, "accepted result") +
        ". " +
        (ask
          ? "The slot stayed in use for " + Math.round((end.at - ask.at) / 1000) + " seconds after the request."
          : "No worker had started it, so there was nothing to prove and no slot was used.");
  return o;
};
const ORDW = {};
["lindqvist", "okafor"].forEach((q) => {
  ORDW[q] = {};
  Object.keys(ORD).forEach((k) => {
    if (k !== "X") ORDW[q][k] = PLAY(k, q);
  });
});
const ORDX = PLAY("X", "lindqvist");
const TRY = [
  [
    "wk-1 sends a result as attempt 1",
    "11:00:02",
    (w) => R.advance(w, "wk-1", T("11:00:02"), ID, 1, "publishing"),
    "Refused. Attempt 1 was taken back. Attempt 2 counts.",
  ],
  [
    "wk-1 saves a result file as attempt 1",
    "11:00:02",
    (w) => R.save(w, "wk-1", T("11:00:02"), ID, 1, FILE),
    "Refused. Nothing was saved.",
  ],
  [
    "wk-1 claims to hold worker number 3",
    "11:00:02",
    (w) => R.advance(w, "wk-1", T("11:00:02"), ID, 3, "publishing"),
    "Refused. The number is right, but wk-2 holds it.",
  ],
  [
    "wk-2 uses the old worker number 1",
    "11:00:02",
    (w) => R.advance(w, "wk-2", T("11:00:02"), ID, 1, "publishing"),
    "Refused. The worker is right, but the number is old.",
  ],
  [
    "wk-2 loses its right to work",
    "11:00:02",
    (w) => {
      w.revoked["wk-2"] = true;
      return R.advance(w, "wk-2", T("11:00:02"), ID, 3, "publishing");
    },
    "Refused. Rights are checked at every step.",
  ],
  [
    "The rules no longer allow the run",
    "11:00:02",
    (w) => {
      w.policy = false;
      return R.advance(w, "wk-2", T("11:00:02"), ID, 3, "publishing");
    },
    "Refused. The rules are read again at every step.",
  ],
  [
    "wk-2 renews when its period ends",
    "11:02:00",
    (w) => R.beat(w, "wk-2", T("11:02:00"), ID, 3),
    "Refused. At the end itself it is already too late.",
  ],
  ["wk-2 renews one second earlier", "11:01:59", (w) => R.beat(w, "wk-2", T("11:01:59"), ID, 3), "Accepted. This attempt still counts."],
].map(([a, t, f, c]) => {
  const w = R.story(),
    b = JSON.stringify(R.job(w, ID)),
    r = f(w),
    ok = !r.refused,
    same = b === JSON.stringify(R.job(w, ID));
  if (ok === /^Refused/.test(c)) throw new Error("check " + a);
  return { a, b: t, c, d: same ? "Unchanged" : "New period until " + HM(R.job(w, ID).lease), ok };
});
const TEN = { 1: R.tenJobs(1), 20: R.tenJobs(20) },
  PAUSE = R.pauseAll(),
  PTAB = R.POINTS.map((x, i) => {
    const f = (o) => PAUSE.rows.find((r) => r.point === i + 1 && r.order === o),
      q = (r) => (r.final === "completed" ? "Completed" : r.after === "canceled" ? "Stopped before a start" : "Stopped after proof");
    return { a: i + 1 + ". " + x, b: q(f("cancel first")), c: q(f("step first")) };
  });
const DW = {
    claimed: "Attempt started",
    not_pending: "Repeat, nothing started",
    busy: "Slot in use, comes again",
    unavailable: "Service not reachable, comes again",
    refused: "Refused",
    expired: "Too late",
  },
  NEXTW = { ack: "Finished with", retry: "Comes again later", dead: "Goes to the undelivered list" };
const ANSW = [
  ["claimed", "A worker starts an attempt"],
  ["not_pending", "The job is no longer waiting for this message"],
  ["refused", "Not valid, or the right was withdrawn"],
  ["busy", "No free slot"],
  ["unavailable", "The service cannot be reached"],
  ["expired", "15 minutes have passed"],
].map(([k, b]) => ({
  a: {
    claimed: "Claimed",
    not_pending: "Repeat, or no longer needed",
    refused: "Refused",
    busy: "Slot in use",
    unavailable: "Not reachable",
    expired: "Too late",
  }[k],
  b,
  c: NEXTW[R.ANSWERS[k]],
}));
const BATCH = R.batch(["claimed", "busy", "not_pending", "unavailable", "refused"]),
  PK = R.parked(),
  PKJ = R.job(PK, "TJ-30"),
  PKC = R.counts(PK, "TJ-30"),
  PKU = R.waiting(PKJ, R.NOW).until;
const RED2 = (c) => {
  const w = R.parked(),
    t = c === "early" ? T("10:54:59") : R.NOW;
  if (c === "rules") w.policy = false;
  if (c === "limits") R.job(w, "TJ-30").overBudget = true;
  if (c === "region")
    return R.sameRegion(["us"], ["eu"])
      ? "Matches."
      : "Refused by the proposed region rule: the waiting messages are in the US and the undelivered list is in the EU. Both must be the same.";
  const r = R.redriveCheck(w, c === "who" ? "lindqvist" : "okafor", t, w.ref);
  return r.ok
    ? "All checks pass at " + HM(t) + " for A. Okafor. It is still not sent: sending again is not available."
    : {
        not_found: "Refused, answered as “not found”. R. Lindqvist may not send a message again. Only A. Okafor could approve it.",
        dispatch_not_expired:
          "Refused at " + HM(t) + ". The deadline is " + HM(PKU) + ". Until then the message is still retried in the normal way.",
        job_policy_unavailable: "Refused. The rules are read again, and they no longer allow this job.",
        job_budget_exhausted: "Refused. The job has used up its attempts, time or use limit.",
      }[r.refused];
};
const DONE = ORDW.lindqvist.B.acts.slice(0, 6);
const START = () =>
  Object.assign({
    who: "L",
    rev: {},
    base: "run",
    acts: [],
    seen: 0,
    clk: "",
    emp: false,
    lost: false,
    shut: false,
    cf: false,
    rc: false,
    ss: false,
    hi: false,
    ord: "A",
    lim: "20",
    asm: "v4",
    key: "same",
    ta: false,
    per: "20",
    pa: false,
    os: false,
    or: false,
    to: false,
    an: false,
    ck: false,
    flt: "4",
    rdc: "ok",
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

    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });

    const kw = KEYW[s.who],
      nm = WHO[s.who],
      rev = Object.fromEntries(
        Object.keys(s.rev)
          .filter((q) => s.rev[q])
          .map((q) => [q, true]),
      ),
      vis = s.acts.slice(0, s.seen),
      stale = s.seen < s.acts.length;
    const tOf = (a, c) => Math.max(R.NOW, c ? T(c) : 0, ...a.map((x) => T(x.t))),
      tN = tOf(s.acts, s.clk),
      tv = stale ? tOf(vis) : tN;
    const F = mk(s.base, s.acts, rev),
      W = mk(s.base, vis, rev),
      may = R.can(W, kw, "runs:read") && s.who !== "P",
      see = R.sees(W, kw, ID),
      full = see.job,
      none = !full && !may,
      res = !full && may,
      rf = res ? R.sees(F, kw, ID).result : null;
    const emp = full && s.emp,
      shut = full && !s.emp && !(s.lost && s.who === "L") && s.shut,
      lost = full && !emp && s.lost && s.who === "L",
      ok = full && !emp && !lost && !shut;
    const j = R.job(W, ID),
      st = R.status(W, ID, tv),
      k_ = st.key,
      c = R.counts(W, ID),
      mayStop = ok && R.mayCancel(W, kw, ID, tv),
      holder = HOLD(W),
      mine = W.deliveries.filter((d) => d.job === ID),
      late_ = mine.filter((d) => d.answer === "not_pending" && !AGAIN(W, d)).length;
    const ev = (x) => j.events.find((e) => e.stage === x),
      asked = ev("cancel_requested") || (k_ === "stopped" ? ev("canceled") : null),
      miss = asked ? null : W.req[W.req.length - 1] || null,
      closed = ev("canceled") || ev("completed"),
      proof = W.stopped[ID + "/" + j.attempt],
      first = (proof1) => W.stopped[ID + "/" + proof1];
    const claims = j.events.filter((e) => e.stage === "preparing"),
      taken = j.events.find((e) => e.stage === "queued" && e.rev),
      wkOf = (n) => (W.deliveries.find((d) => d.job === ID && d.attempt === n) || {}).who,
      sim = s.acts.length || s.clk ? " (simulated)" : "";
    const mg = s.mg || {},
      say_ = (at) => (mg.at === at ? mg.t : ""),
      tell = (at, id, t, o) => {
        set(Object.assign({ mg: { at, t } }, o || {}));
        foc(id + "1522");
      },
      note_ = (t, x) => DAY + ", " + HM(t) + ": " + x,
      logd = (x) => [...(this.state.log || []), { t: x }];
    // ---- the live run: every button checks the stored record again before it changes anything
    const once = (f) => (e) => {
        if (e && e.detail > 1) return;
        f();
      },
      tick = (t, n) => Math.min(t + n, Math.max(t, T("11:01:00"))); // a double click counts once; repeated questions never run past the worker’s period
    const live = () => {
      const q = this.state;
      return { q, w: mk(q.base, q.acts, rev), t: tOf(q.acts, q.clk) };
    };
    const step = (ks, who, why) => {
      const { q, t } = live();
      const add = ks.map(([x, g]) => ({ k: x, t: HM(t + g * 1000), who })),
        acts = [...q.acts, ...add];
      set({ acts, seen: acts.length, clk: "", lost: false, cf: false, rc: false, mg: {}, log: logd(note_(tOf(acts), why) + endL(q)) });
      foc("hd1522");
    };
    const stopGo = () => {
      const { q, w, t } = live();
      if (!q.cf || !R.can(w, kw, "jobs:write")) return;
      const t2 = q.acts.length || q.clk ? t + 2000 : t + 20000,
        a = { k: "stop", t: HM(t2), who: kw },
        acts = [...q.acts, a],
        r = R.cancel(w, kw, t2, ID);
      if (r.refused) return;
      if (r.unchanged) {
        set({
          acts,
          seen: acts.length,
          clk: "",
          cf: false,
          rc: false,
          mg: {
            at: "D",
            t:
              (r.job.stage === "completed" ? "Completed before your stop request. " : "") +
              "Your request changed nothing. No entry was added.",
          },
          log: logd(
            note_(
              t2,
              nm +
                " asked to stop " +
                RUN +
                ". It had already " +
                (r.job.stage === "completed" ? "completed" : "been asked to stop") +
                ", so nothing changed (simulated).",
            ),
          ),
        });
        foc("md1522");
      } else step([["stop", (t2 - t) / 1000]], kw, nm + " asked to stop " + RUN + " (simulated).");
    };
    const proofGo = () => {
      const { w, t } = live();
      if (R.status(w, ID, t).key !== "stopping" || R.status(w, ID, t).stop) return;
      step([["proof", 30]], "", "Proof TR-0381 (demo) arrived that attempt " + R.job(w, ID).attempt + " has ended (simulated).");
    };
    const endGo = () => {
      const { w, t } = live(),
        x = R.status(w, ID, t);
      if (x.key !== "stopping") return;
      if (!x.stop) {
        const m = "The worker reported “stopped” without proof. Refused. " + RUN + " is still Stopping, and the slot stays in use.";
        return tell(
          "D",
          "md",
          m,
          this.state.mg && this.state.mg.t === m
            ? {}
            : { log: logd(note_(t, "The worker reported “stopped” without proof. Refused (simulated).")) },
        );
      }
      step([["end", 2]], "", "The run was closed after the proof (simulated).");
    };
    const winGo = () => {
      const { w, t } = live();
      if (R.status(w, ID, t).key !== "running") return;
      step(
        [
          ["pub", 5],
          ["save", 8],
          ["proof", 12],
          ["fin", 14],
        ],
        "",
        "Attempt 2 finished and its result was accepted (simulated).",
      );
    };
    const zero = () => {
      const q = this.state;
      if (!q.acts.length && !q.clk) return;
      set({
        acts: [],
        seen: 0,
        clk: "",
        cf: false,
        rc: false,
        ss: false,
        mg: {},
        log: logd(DAY + ": Went back to 11:00:00, before the simulated steps."),
      });
      foc("hd1522");
    };
    const LR = !R.can(W, "lindqvist", "jobs:write"),
      ORD0 = ORDW[kw] || ORDW.lindqvist,
      ORDS = LR ? { ...ORD0, X: ORDX } : ORD0,
      oK = ORDS[s.ord] ? s.ord : "A"; // the orders are replayed for the person who looks
    const endL = (q) => (q.lost ? " This ended the example “Answer lost”." : ""); // a change to the run ends the example, looking and closing do not
    const example = (v) => {
      const q = this.state,
        l = v === "lost",
        b = v === "wait" ? "wait" : "run",
        a = v === "done" ? DONE : [],
        back = l && q.rev.lindqvist;
      if (
        !l &&
        !q.lost &&
        !q.emp &&
        !q.shut &&
        q.base === b &&
        !q.clk &&
        q.acts.length === a.length &&
        q.acts.every((x, i) => x === a[i]) &&
        q.seen === a.length
      ) {
        foc("hd1522");
        return;
      }
      if (l && q.lost && q.who === "L" && !back && !q.shut) {
        foc("ls1522");
        return;
      }
      set({
        base: b,
        acts: a,
        seen: a.length,
        clk: "",
        lost: l,
        ...(l ? { who: "L", rev: { ...q.rev, lindqvist: false } } : {}),
        emp: false,
        shut: false,
        mg: {},
        cf: false,
        rc: false,
        log: logd(
          DAY +
            ": Loaded the example “" +
            { run: "Running, attempt 2", wait: "Still waiting", done: "Completed", lost: "Answer lost" }[v] +
            "”. " +
            (l ? "It begins at 10:48:00." : "The page starts again from it.") +
            (back ? " The access of R. Lindqvist was given back for it." : ""),
        ),
      });
      foc(l ? "ls1522" : "hd1522");
    };
    const shutGo = () => {
        set({ shut: true, seen: this.state.acts.length, mg: {}, cf: false, rc: false, ss: false });
        foc("op1522");
      },
      openGo = () => {
        set({ shut: false, seen: this.state.acts.length });
        foc("hd1522");
      };
    const readGo = () => {
      const { q, w, t } = live(),
        o = q.seen < q.acts.length;
      tell(
        "D",
        "md",
        o
          ? "Read again at " + HM(t) + " UTC. The run has changed since your last reading. It is now " + R.status(w, ID, t).word + "."
          : "Read again at " + HM(t) + " UTC. Nothing has changed.",
        { seen: q.acts.length, cf: false },
      );
    };
    const loadO = () => {
      const o = ORDS[oK],
        acts = o.acts,
        no = oK === "X",
        q = this.state;
      if (q.base === o.base && q.acts === acts && q.seen === acts.length) {
        foc("hd1522");
        return;
      }
      set({
        base: o.base,
        acts,
        seen: acts.length,
        clk: "",
        lost: false,
        cf: false,
        rc: false,
        mg: no
          ? {
              at: "D",
              t: "The stop request of R. Lindqvist was refused and answered “not found”, because their access has ended. Nothing changed.",
            }
          : {},
        log: logd(
          DAY +
            ": Loaded the order “" +
            o.t +
            "” on the page, " +
            (no ? "" : "with " + NAME[acts.find((x) => x.k === "stop").who] + " asking to stop, ") +
            "starting again from 11:00:00 (simulated)." +
            (no ? " The access of R. Lindqvist has ended, so their stop request was refused." : "") +
            endL(q),
        ),
      });
      foc(no ? "md1522" : "hd1522");
    };
    // ---- headline, reason and next step from one status
    const slotW =
        holder === RUN ? "The slot stays in use." : holder ? "The slot has gone to test job " + holder + "." : "The slot is free.",
      till = j.lease ? HM(j.lease) : "",
      most = j.started ? HM(j.started + j.wallSeconds * 1000) : "",
      dl0 = k_ === "waiting" ? HM(R.waiting(j, tv).until) : "";
    const TXT = {
      running: [
        "Yes, " + RUN + " is running. Attempt " + j.attempt + " of " + j.tries + " counts. You do not need to start it again.",
        "You can ask to stop it. The slot stays in use until there is proof that the work has ended. If you leave it, the whole run may last until " +
          most +
          " at the latest. Worker " +
          j.worker +
          " must renew its hold by " +
          till +
          " and can do so again. Attempt 1 no longer counts: its worker went silent, and the service took the run back at " +
          (taken ? HM(taken.at) : "") +
          ".",
      ],
      waiting: [
        "Not yet. " + RUN + " is waiting. No worker has started it.",
        "It is saved, and you do not need to start it again. A stop takes effect at once, because no work has begun and no slot is in use. A worker may still pick it up until " +
          dl0 +
          ".",
      ],
      stopping: [
        RUN + " is stopping. It is not stopped yet.",
        asked
          ? "A stop was asked for at " +
            HM(asked.at) +
            ". " +
            (st.stop
              ? "Proof that the work has ended has arrived, but the run is not closed yet. "
              : "There is no proof yet that the work has ended, so work may still be running. ") +
            slotW
          : "",
      ],
      stopped: [
        c.attempts ? "No, " + RUN + " is stopped. No result was accepted." : "No, " + RUN + " was stopped before it started.",
        (c.attempts
          ? "There is proof that the work has ended" + (proof ? ", received at " + HM(proof.at) : "") + ". "
          : "Nothing was started, so there was no work to end. ") +
          slotW +
          (c.saved && !c.accepted
            ? " " + PL(c.saved, "file was", "files were") + " saved before the stop. It was not accepted, and nobody is offered it."
            : ""),
      ],
      completed: [
        "No, " + RUN + " is no longer running. It has completed.",
        "Attempt " +
          j.attempt +
          " counts. Its result receipt " +
          j.accepted +
          " is recorded, but the result has not been reviewed, so no figure is shown. " +
          (miss && miss.end === "late"
            ? "It completed at " + HM(closed.at) + ", before the stop request of " + HM(miss.at) + ", so that request changed nothing. "
            : "A stop request now changes nothing. ") +
          slotW,
      ],
    };
    const tx = TXT[k_] || [RUN + ": " + st.word + ".", "Read the record again."],
      other = holder && holder !== RUN,
      slotL = holder
        ? (other ? "Test job " : "") + holder + " is using the slot, " + SLOT(W) + "."
        : "The slot is free, " + SLOT(W) + " in use.",
      clT = other ? RUN + " is " + st.word.toLowerCase() + ". " + slotL : tx[0], // the list answers for every job, not only for this run
      IC = { running: "▶", waiting: "○", stopping: "◐", stopped: "■", completed: "✓" };
    const three = [
      [
        "Stop asked",
        asked
          ? HM(asked.at)
          : !miss
            ? "Not asked"
            : miss.end === "late"
              ? "Asked " + HM(miss.at) + ", after completion. Not recorded"
              : "Asked " + HM(miss.at) + " by " + NAME[miss.who] + ". Refused, “not found”",
        asked,
      ],
      [
        "Stop proven",
        proof ? HM(proof.at) + ", " + proof.evidence + " (demo)" : k_ === "stopped" ? "Not needed, no work had begun" : "No proof yet",
        proof || (k_ === "stopped" && !c.attempts),
      ],
      [k_ === "completed" ? "Completed, slot released" : "Stopped, slot released", closed ? HM(closed.at) : "Not yet", closed],
    ].map(([a, b, d]) => ({ a, b, i: d ? "✓" : "○", c: d ? BLU : GRY }));
    const NX = stale
      ? {
          h: "Read the record again first",
          p: "This page shows the record of " + HM(tv) + " UTC. It is now " + HM(tN) + " UTC, and the run may have finished since.",
          b: "Go to “Read again”",
          id: "rd1522",
        }
      : emp
        ? {
            h: "There is no run to decide on",
            p: "No background run is listed for this project in this example.",
            b: "Back to the empty page",
            id: "em1522",
          }
        : lost
          ? {
              h: "Ask again with the same request",
              p: "The first answer was lost. The same request returns the original receipt and starts nothing twice.",
              b: "Go to the lost answer",
              id: "ls1522",
            }
          : shut
            ? {
                h: "Open the run",
                p: clT + " Open it to see what happened and what you can do.",
                b: "Go to the list of runs",
                id: "op1522",
              }
            : {
                running: {
                  h: "Decide whether " + RUN + " should go on",
                  p:
                    "It is running, attempt " +
                    j.attempt +
                    " of " +
                    j.tries +
                    ". Leave it alone, or ask to stop it. Do not start it again.",
                  b: "Go to “Ask to stop”",
                  id: "ak1522",
                },
                waiting: {
                  h: "Wait, or stop it now",
                  p: "No worker has started " + RUN + " yet. A stop takes effect at once.",
                  b: "Go to “Ask to stop”",
                  id: "ak1522",
                },
                stopping: {
                  h: st.stop ? "Wait until the run is closed" : "Wait for the proof",
                  p: st.stop
                    ? "The proof is here. " + RUN + " becomes Stopped when the worker reports it."
                    : "You cannot speed this up. " +
                      RUN +
                      " becomes Stopped only after proof that the work has ended. Until then the slot stays in use.",
                  b: "See the next step",
                  id: "sm1522",
                },
                stopped: {
                  h: "Stopped. Decide whether you still need the result",
                  p: "No result was accepted. Calculating it again needs a new run with its own key. Starting a run is not available here.",
                  b: "See what happened",
                  id: "tl1522",
                },
                completed: {
                  h: "Completed. The result still needs a review",
                  p:
                    "Receipt " +
                    j.accepted +
                    " is recorded, not reviewed. M. Haddad, the reviewer, can read the receipt. The review itself takes place outside this page.",
                  b: "Open the result receipt",
                  id: "rc1522",
                },
              }[k_] || { h: "Read the record again", p: "", b: "Go back", id: "hd1522" };
    // ---- drawing
    const A0 = T("10:47:30"),
      A1 = T("11:03:00"),
      px = (t) => (((t - A0) / (A1 - A0)) * 100).toFixed(2) + "%",
      wd = (a, b) => ((Math.max(0, b - a) / (A1 - A0)) * 100).toFixed(2) + "%",
      run = s.base === "run",
      cEnd = claims[0] ? claims[0].at + 300000 : 0;
    const gM = [
      { l: px(T("10:48:00")), y: "31px", c: BLU, r: "2px", f: BLU },
      ...(run ? [{ l: px(T("10:48:20")), y: "31px", c: BLU, r: "2px", f: "transparent" }] : []),
      ...(asked
        ? [{ l: px(asked.at), y: "31px", c: AMB, r: "2px", f: AMB }]
        : miss
          ? [{ l: px(miss.at), y: "31px", c: AMB, r: "2px", f: "transparent" }]
          : []),
      ...W.deliveries
        .filter((d) => d.job === ID)
        .map((d) => ({
          l: px(d.at),
          y: "101px",
          c: d.answer === "claimed" ? BLU : GRY,
          r: "99px",
          f: d.answer === "claimed" ? BLU : "transparent",
        })),
    ];
    const e2 = claims[1] ? (proof ? proof.at : Math.min(tv, j.lease || tv)) : 0,
      gB = [
        ...(claims[0]
          ? [
              {
                l: px(claims[0].at),
                w: wd(claims[0].at, cEnd),
                y: "146px",
                f: "transparent",
                b: "1px dashed " + GRY,
                t: "Attempt 1, wk-1, taken back",
                c: GRY,
              },
            ]
          : []),
        ...(claims[1]
          ? [
              {
                l: px(claims[1].at),
                w: wd(claims[1].at, e2),
                y: "196px",
                f: "var(--s3)",
                b: "2px solid " + BLU,
                t: "Attempt 2, wk-2, " + (k_ === "stopped" ? "stopped" : "counts"),
                c: "var(--tx)",
              },
              ...(j.lease && j.lease > e2
                ? [
                    {
                      l: px(e2),
                      w: wd(e2, j.lease),
                      y: "196px",
                      f: "transparent",
                      b: "1px dashed " + (k_ === "stopping" ? AMB : BLU),
                      t: "",
                      c: GRY,
                    },
                  ]
                : []),
            ]
          : []),
      ];
    const tl = (l, y, a, side, co) => ({
      l: side === "l" ? "calc(" + l + " - 10px)" : l === "0" ? "0" : "calc(" + l + " + 10px)",
      tr: side === "l" ? "translateX(-100%)" : "none",
      y,
      a,
      c: co || GRY,
    });
    const gT = [
      tl("0", "8px", "Requests", "", "var(--tx)"),
      tl(px(T(run ? "10:48:20" : "10:48:00")), "30px", run ? "10:48:00 launched, answer lost. 10:48:20 asked again" : "10:48:00 launched"),
      ...(asked
        ? [tl(px(asked.at), "8px", "Stop asked " + HM(asked.at), "l", AMB)]
        : miss
          ? [tl(px(miss.at), "8px", "Stop asked " + HM(miss.at) + (miss.end === "late" ? ", after completion" : ", refused"), "l", AMB)]
          : []),
      tl("0", "76px", "Messages delivered: " + c.deliveries + ". Filled means an attempt started", "", "var(--tx)"),
      ...(claims[0]
        ? [
            tl(px(first(1) ? first(1).at : cEnd), "142px", "Silent. Stop proven " + HM(first(1).at)),
            tl(px(first(1).at), "158px", "Taken back " + HM(taken.at)),
          ]
        : [
            tl(
              "0",
              "150px",
              k_ === "waiting" ? "No attempt yet. The message waits until " + dl0 : "No attempt was started",
              "",
              "var(--tx)",
            ),
          ]),
      ...(claims[1]
        ? [
            tl(
              px(tv),
              "226px",
              st.word + (j.lease ? ", " + j.worker + " must renew by " + till : " " + (closed ? HM(closed.at) : "")),
              "l",
              k_ === "stopping" ? AMB : "var(--tx)",
            ),
          ]
        : []),
    ];
    const gX = ["10:48", "10:50", "10:52", "10:54", "10:56", "10:58", "11:00", "11:02"].map((x) => ({ l: px(T(x + ":00")), t: x }));
    // ---- one merged history. Deliveries and entries keep their own numbers
    const EN = (e, i) =>
      e.stage === "queued"
        ? i
          ? ["Taken back by the service, waiting again", "The first worker went silent. There was proof that its work had ended"]
          : ["Launched and saved", "Receipt " + ID]
        : e.reason === "lease_renewed"
          ? ["Worker period renewed", "wk-2 holds the run until " + HM(Math.min(e.at + 300000, j.started + j.wallSeconds * 1000))]
          : e.stage === "preparing"
            ? ["Attempt " + e.attempt + " starts", "Worker " + wkOf(e.attempt) + ", number " + (2 * e.attempt - 1)]
            : e.stage === "evaluating"
              ? ["Attempt " + e.attempt + " calculates", ""]
              : e.stage === "publishing"
                ? ["Calculation done", "The result is being saved"]
                : e.stage === "completed"
                  ? ["Completed", "Accepted result " + j.accepted]
                  : e.stage === "cancel_requested"
                    ? ["Stop asked", "Stopping. The slot stays in use"]
                    : ["Stopped", c.attempts ? "The slot was freed" : "Nothing was started"];
    const HI = [
      ...j.events.map((e, i) => ({
        at: e.at,
        o: 1,
        a: HM(e.at),
        n: "Entry " + (i + 1),
        b: EN(e, i)[0],
        d: EN(e, i)[1] || "No other change",
      })),
      ...W.deliveries
        .filter((d) => d.job === ID)
        .map((d, i) => ({
          at: d.at,
          o: 0,
          a: HM(d.at),
          n: "Delivery " + (i + 1),
          b: "Message reaches " + d.who,
          d: d.answer === "not_pending" && !AGAIN(W, d) ? "No longer needed, nothing started" : DW[d.answer],
        })),
      ...W.req
        .filter((x) => x.end !== "done")
        .map((x) => ({
          at: x.at,
          o: 0,
          a: HM(x.at),
          n: "No entry",
          b: NAME[x.who] + " asks to stop",
          d:
            x.end === "late"
              ? "Already " + (k_ === "completed" ? "completed" : "asked") + ". Nothing changed"
              : "Refused, answered “not found”. Nothing changed",
        })),
      ...(run
        ? [
            { at: T("10:48:20"), o: 0, a: "10:48:20", n: "No entry", b: "R. Lindqvist asks again", d: "Same receipt " + ID },
            { at: cEnd, o: 0, a: HM(cEnd), n: "No entry", b: "Worker period of attempt 1 ends", d: "wk-1 had gone silent" },
          ]
        : []),
      ...Object.values(W.stopped).map((x) => ({
        at: x.at,
        o: 0,
        a: HM(x.at),
        n: "Proof",
        b: x.evidence + " (demo)",
        d: "The work of attempt " + (x.evidence === "TR-0380" ? 1 : 2) + " has ended",
      })),
      ...W.outputs
        .filter((o) => o.job === ID)
        .map((o) => ({
          at: o.at,
          o: 0,
          a: HM(o.at),
          n: "File",
          b: o.id + " saved",
          d: o.id === j.accepted ? "Accepted later" : "Not accepted",
        })),
    ].sort((a, b) => a.at - b.at || a.o - b.o);
    const mom = HI.filter((x) => !/^Delivery/.test(x.n) && !/calculates/.test(x.b)).map((x) => ({ a: x.a, b: x.b + ". " + x.d + "." })),
      gA =
        "Timeline from 10:48 to " +
        HM(tv) +
        " UTC. " +
        mom.map((x) => x.a + ": " + x.b).join(" ") +
        " " +
        PL(c.deliveries, "message delivery", "message deliveries") +
        ", " +
        PL(c.attempts, "attempt") +
        ". Status now: " +
        st.word +
        ".";
    // ---- ask again
    const chg = [...(s.lim !== "20" ? ["lim"] : []), ...(s.asm !== "v4" ? ["asm"] : [])],
      rq = { ...R.REQUEST, limitMinutes: +s.lim, assumptions: "ASM-0007 " + s.asm },
      ky = s.key === "same" ? R.KEY : "northwind-runway-2360-b",
      rFp = R.fp({ id: ID, key: ky, project: R.PROJECT, request: rq }),
      aft =
        {
          running: "It is running, attempt " + j.attempt + ".",
          waiting: "It is still waiting.",
          stopping: "It is stopping.",
          stopped: "That run is stopped, and asking again does not restart it.",
          completed: "That run has completed.",
        }[k_] || "";
    const askGo = () => {
      if (s.who !== "L" || mg.at === "Q") {
        foc("mq1522");
        return;
      }
      const { w, t: t0 } = live(),
        t = tick(t0, 5000),
        r = R.launch(w, kw, t, ky, ID, rq);
      let x = "";
      if (r.ok)
        x =
          "Same receipt " +
          ID +
          ", saved at " +
          HM(R.receipt(r.job).at) +
          ". " +
          PL(w.jobs.filter((q) => q.id === ID).length, "job") +
          ", still " +
          PL(r.job.events.length, "entry", "entries") +
          ". Nothing was started. " +
          (stale ? "Read the record again to see its status." : aft);
      else if (r.refused === "idempotency_conflict")
        x =
          "This key already belongs to a request with " +
          LST([...(s.lim !== "20" ? ["a 20-minute limit"] : []), ...(s.asm !== "v4" ? ["assumptions ASM-0007 v4"] : [])]) +
          ". Nothing was started. To run the changed request, a new run with its own key is needed.";
      else
        x = "Receipt " + ID + " already belongs to the first request. Nothing was started. A request with a new key needs a new receipt.";
      if (stale && r.ok) x = x.replace(", still " + PL(r.job.events.length, "entry", "entries"), "");
      tell("Q", "mq", x, {
        clk: HM(t),
        log: logd(
          note_(t, nm + " asked again" + (chg.length || s.key !== "same" ? " with a change. Refused" : ". Same receipt") + " (simulated)."),
        ),
      });
    };
    const setQ = (q) => (e) => set({ [q]: e.target.value, mg: mg.at === "Q" ? {} : mg });
    // ---- people
    const WT = ["L", "O", "H", "V", "P"].map((q) => {
      const y = KEYW[q],
        v = R.sees(W, y, ID),
        gone = !!rev[y],
        rd = R.can(W, y, "runs:read") && q !== "P",
        no_ = gone ? "No, access ended" : "No";
      return {
        a: WHO[q] + { L: ", analyst", O: ", treasurer and owner", H: ", reviewer", V: "", P: ", read-only" }[q],
        b: v.job ? "Yes" : no_,
        c: v.job ? (R.mayCancel(W, y, ID, tv) ? "Yes" : "Not now: " + st.word.toLowerCase()) : no_,
        d: !rd ? no_ : v.result ? "Yes, " + v.result : k_ === "stopped" ? "Nothing to read, no result" : "Yes, once there is one",
      };
    });
    const te = TEN[s.per],
      ra = R.outage(+s.flt),
      O2 = R.job(F, ID),
      s2 = R.status(F, ID, tN);
    if (!full && s.tab !== "primary")
      Object.keys(base.is).forEach((q) => {
        base.is[q] = q === "denied";
      }); // same card on every tab without access to the run
    const neu = !full || s.tab === "denied",
      lst = emp || shut || s.tab === "empty",
      sm = ok && !stale && k_ === "stopping";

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
        full,
        osO: s.os,
        ok,
        none,
        res,
        emp,
        lost,
        shut,
        shutGo,
        openGo: once(openGo),
        clT,
        clP:
          (other ? "" : slotL + " ") +
          RUN +
          " was launched " +
          DAY +
          " by R. Lindqvist, receipt " +
          ID +
          ". Closing it changed nothing in the run. Opening it reads the stored record again and starts nothing.",
        hdP: full ? !["denied", "loading"].includes(s.tab) : false,
        crumb: "/deployments/jobs (proposed page)",
        h1T: neu ? "Background runs" : lst ? "Background runs of Atlas Runway Plan" : "Background run " + RUN,
        h1P:
          (neu || lst
            ? ""
            : lost
              ? "Atlas Runway Plan. "
              : "Demo run of the runway model GF-M38 in Atlas Runway Plan, launched " +
                DAY +
                " by R. Lindqvist. Slowed on purpose: this model normally answers at once. ") +
          (none ? "" : "Demo clock: " + (full ? "11:00 UTC" : DAY + ", 11:00 UTC") + ". ") +
          "All data is fictional.",
        ic: IC[k_] || "△",
        k1: st.word,
        k1s:
          ({
            running: "Worker " + j.worker + " must renew by " + till,
            waiting: "No worker has started it",
            stopping: st.stop ? "Proof received, waiting for the run to be closed" : "You need proof before it counts as stopped",
            stopped: c.attempts ? "With proof that the work has ended" : "Before any work began",
            completed: "The result is recorded, not reviewed",
          }[k_] || "") + (stale ? ". Read at " + HM(tv) : ""),
        k2: k_ === "stopped" ? "None" : j.attempt ? "Attempt " + j.attempt + " of " + j.tries : "None yet",
        k2s:
          k_ === "stopped" && j.attempt
            ? "Attempt " + j.attempt + " was stopped, no result accepted"
            : taken
              ? "Attempt 1 was taken back at " + HM(taken.at)
              : k_ === "waiting"
                ? "The run has not started"
                : "Nothing was started",
        k3: c.deliveries + " and " + c.attempts,
        k3s: c.deliveries
          ? [
              c.repeats > late_ || !late_ ? PL(c.repeats - late_, "delivery", "deliveries") + " repeated" : "",
              late_ ? PL(late_, "delivery", "deliveries") + " no longer needed" : "",
              c.faults ? c.faults + " not reachable" : "",
            ]
              .filter(Boolean)
              .join(", ")
          : "No message has reached a worker",
        k4: SLOT(W) + " used",
        k4s:
          holder === RUN
            ? "By " + RUN + (k_ === "stopping" ? " until the run is closed" : "")
            : holder
              ? "By test job " + holder + ", not by " + RUN
              : "Free for the next run",
        hT: tx[0],
        hP: tx[1],
        three,
        rdT: "Read from the stored record at " + HM(tv) + " UTC, " + DAY + sim + ". The copy in your browser is not used.",
        stale,
        stT: "Read at " + HM(tv) + " UTC. It is now " + HM(tN) + " UTC, and the run may have finished since. Read again before you decide.",
        askM: mayStop && !s.cf && !stale,
        askL: mayStop && !s.cf && stale,
        askGo2: once(() => {
          set({ cf: true, mg: {} });
          foc("cf1522");
        }),
        rdM: stale,
        rdL: !stale,
        readGo,
        cfO: mayStop && s.cf,
        cfT:
          k_ === "waiting"
            ? "No worker has started it, so it stops at once."
            : "The slot stays in use until there is proof that the work has ended. After your request no result is accepted, even if a file is already saved.",
        stopGo: once(stopGo),
        cfX: once(() => {
          set({ cf: false });
          foc("ak1522");
        }),
        mD: say_("D"),
        ssO: s.ss,
        ssP: s.ss ? "true" : "false",
        ssT: (s.ss ? "Hide" : "Show") + " what a second browser sees",
        ssF: () => set({ ss: !s.ss }),
        ssL: kv([
          ["Read at", HM(tN) + " UTC"],
          ["Receipt", ID + ", saved " + HM(O2.events[0].at)],
          ["Status", s2.word + (O2.attempt ? ", attempt " + O2.attempt + " of " + O2.tries : "")],
          ["Entries", String(O2.events.length)],
        ]),
        ssN: stale
          ? "It differs from this page, which was read at " + HM(tv) + ". The second browser read the record later."
          : "The same as on this page. Both read the stored record, and opening it started nothing.",
        rcB: !!j.accepted,
        rcO: !!j.accepted && s.rc,
        rcP: s.rc ? "true" : "false",
        rcT: (s.rc ? "Hide" : "Open") + " the result receipt",
        rcF: () => set({ rc: !s.rc }),
        rcL: j.accepted
          ? kv([
              ["Receipt", j.accepted],
              ["From", "Attempt " + j.attempt + " of " + RUN],
              ["Accepted", DAY + ", " + HM(closed.at) + " UTC"],
              ["Reviewed", "No. No figure is shown until a review"],
            ])
          : [],
        smO: ok && !stale && (sm || k_ === "running" || s.acts.length > 0 || !!s.clk || s.base === "wait"),
        smP: sm && !st.stop,
        smE: sm && st.stop,
        smW: ok && !stale && k_ === "running",
        smZ: s.acts.length > 0 || !!s.clk,
        smR: s.base === "wait",
        runGo: once(() => example("run")),
        smT: sm
          ? st.stop
            ? "The proof is here. The worker can now close the run."
            : "Two things can happen next. Only proof leads to Stopped."
          : k_ === "running"
            ? "What if the run finishes before you ask?"
            : s.acts.length
              ? "These steps were simulated."
              : "This example shows a run that no worker has picked up.",
        proofGo: once(proofGo),
        endGo: once(endGo),
        winGo: once(winGo),
        zero: once(zero),
        tlT: c.attempts
          ? PL(c.deliveries, "message delivery", "message deliveries") + ", but only " + PL(c.attempts, "attempt") + " to calculate."
          : "The run was saved. No attempt " + (k_ === "waiting" ? "has started yet." : "was started."),
        tlP: run
          ? "The answer to the launch was lost, because the page stops waiting after 5 seconds. Asking again returned the same receipt. " +
            wkOf(1) +
            " then went silent, so the service took the run back and " +
            wkOf(2) +
            " started attempt 2."
          : "This is the example of a run that no worker has picked up.",
        gA,
        gM,
        gB,
        gT,
        gX,
        nowL: px(tv),
        mom,
        hiO: s.hi,
        hiP: s.hi ? "true" : "false",
        hiT: (s.hi ? "Hide" : "Show") + " every entry and delivery",
        hiF: () => set({ hi: !s.hi }),
        HI,
        hiC:
          PL(j.events.length, "entry", "entries") + " and " + PL(c.deliveries, "delivery", "deliveries") + " of " + RUN + ", times in UTC",
        ords: Object.keys(ORDS).map((q) => ch(oK === q, ORDS[q].t, () => set({ ord: q }))),
        oR: ORDS[oK].rows.filter((x) => s.os || x.key),
        osB: ORDS[oK].rows.some((x) => !x.key),
        osP: s.os ? "true" : "false",
        osT: s.os ? "Show only the main steps" : "Show all " + ORDS[oK].rows.length + " steps",
        osF: () => set({ os: !s.os }),
        oS: ORDS[oK].sum,
        oC:
          "Order: " +
          (oK === "X" ? ORDX.t.replace("Refused", "refused") : ORDS[oK].t.toLowerCase()) +
          (ORDS[oK].base === "wait" ? ", if no worker had picked up the run" : ""),
        loadO: once(loadO),
        lim: s.lim,
        asm: s.asm,
        key: s.key,
        setLim: setQ("lim"),
        setAsm: setQ("asm"),
        setKey: setQ("key"),
        qL: s.who === "L",
        qN: s.who !== "L",
        qC: s.who !== "L" && !LR,
        qT: "Only R. Lindqvist, who launched this run, can ask again." + (LR ? " Their access to this project has ended." : ""),
        qGo: () => {
          set({ who: "L", mg: {}, cf: false, rc: false });
          foc("qa1522");
        },
        laT: LR
          ? "Nothing starts twice."
          : "Nothing starts twice. The same request returns receipt " + ID + " of " + HM(j.events[0].at) + ".",
        orO: s.or,
        orP: s.or ? "true" : "false",
        orT: (s.or ? "Hide" : "Show") + " the original receipt",
        orF: () => set({ or: !s.or }),
        askGo: once(askGo),
        mQ: say_("Q"),
        fpT:
          rFp === j.digest
            ? "Demo fingerprint of this request: " + rFp + ". It is the same as the original."
            : "Demo fingerprint of this request: " + rFp + ". The original has " + j.digest + ".",
        rL: kv([
          ["Receipt", ID],
          ["Saved", DAY + ", " + HM(j.events[0].at) + " UTC"],
          [
            "Request",
            RUN +
              ", " +
              R.REQUEST.model +
              ", " +
              R.REQUEST.assumptions +
              ", whole run at most " +
              R.REQUEST.limitMinutes +
              " minutes from its first start",
          ],
          ["Repeat key", R.KEY],
          ["Valid for", "Northwind and Atlas Runway Plan only"],
          ["Demo fingerprint", j.digest],
        ]),
        tr: TRY,
        taO: s.ta,
        taP: s.ta ? "true" : "false",
        taT: (s.ta ? "Hide" : "Show") + " all " + TRY.length + " tries",
        taF: () => set({ ta: !s.ta }),
        trT:
          "No. " +
          TRY.filter((x) => !x.ok).length +
          " of " +
          TRY.length +
          " tries are refused" +
          (k_ === "running" ? ". Only the worker that holds attempt 2 could change the run." : " while attempt 2 is running."),
        trP:
          (k_ === "running"
            ? ""
            : ({
                waiting: "Above, no attempt has started, so no worker can change the result.",
                stopping: "Above, a stop has been asked for, so no result is accepted any more.",
              }[k_] || "Above, the run has ended, so no worker can change it any more.") +
              " The tries belong to the running example, not to this state. ") +
          "Example: " +
          TRY[0].a +
          " at " +
          TRY[0].b +
          ". " +
          TRY[0].c +
          " Right, worker, attempt and worker period are checked at every step. The tries use the record as it stood at 11:00:00.",
        pers: [
          ch(s.per === "20", "20 deliveries each", () => set({ per: "20" })),
          ch(s.per === "1", "1 delivery each", () => set({ per: "1" })),
        ],
        teT: te.jobs + " jobs, " + te.deliveries + " deliveries, " + te.attempts + " attempts, " + te.results + " accepted results.",
        teO: s.to,
        teP: s.to ? "true" : "false",
        teB: (s.to ? "Hide" : "Show") + " how they were sent",
        teF: () => set({ to: !s.to }),
        teL: kv([
          ["Jobs saved", String(te.committed)],
          ["Sender 1", (te.sent[0] || "None") + " sent. It stopped before sending"],
          ["Sender 2", te.sent[1] + " sent. It stopped before noting it"],
          ["Sender 3", te.sent[2] + " sent, so none is lost"],
          ["Started", te.claimed + " deliveries started an attempt"],
          ["Repeats", te.repeats ? te.repeats + " started nothing" : "None"],
          ["Duplicate results", te.duplicates ? String(te.duplicates) : "None"],
        ]),
        paT:
          PAUSE.cases +
          " cases: " +
          PAUSE.stopped +
          " stopped, " +
          PAUSE.completed +
          " completed, " +
          (PAUSE.acceptedAfterStop || "no") +
          " result after a stop.",
        paP:
          "A worker was paused before each of " +
          R.POINTS.length +
          " steps. The stop request came just before or just after that step. In " +
          PAUSE.heldUntilStop +
          " cases the slot stayed in use until there was proof. In " +
          PAUSE.neverStarted +
          " the run was stopped before it started.",
        paO: s.pa,
        paX: s.pa ? "true" : "false",
        paB: (s.pa ? "Hide" : "Show") + " all " + R.POINTS.length + " steps",
        paF: () => set({ pa: !s.pa }),
        PTAB,
        anO: s.an,
        anP: s.an ? "true" : "false",
        anT: (s.an ? "Hide" : "Show") + " the six possible answers",
        anF: () => set({ an: !s.an }),
        ckO: s.ck,
        ckP: s.ck ? "true" : "false",
        ckT: (s.ck ? "Hide" : "Show") + " the checks before sending again",
        ckF: () => set({ ck: !s.ck }),
        ANSW,
        baT:
          "Each message is handled on its own. Of five test messages, " +
          BATCH.done +
          " are finished with and " +
          BATCH.again +
          " come again.",
        flt: s.flt,
        setFlt: (e) => set({ flt: e.target.value }),
        flT:
          PL(ra.deliveries, "delivery", "deliveries") +
          ". " +
          (ra.dead
            ? "None got through. After " + R.RETRIES + " retries the message goes to the undelivered list, and the job is still waiting."
            : ra.deliveries === 1
              ? "It gets through the first time."
              : "The last one gets through."),
        pkT: "Test job TJ-30 was not delivered: " + PL(PKC.deliveries, "delivery", "deliveries") + ", " + PL(PKC.attempts, "attempt") + ".",
        pkP:
          "Its message has been on the undelivered list since " +
          HM(PK.deadAt) +
          ", and its deadline passed at " +
          HM(PKU) +
          ". The job is not lost. Its status is “" +
          R.status(PK, "TJ-30", R.NOW).word +
          "”.",
        rdc: s.rdc,
        setRdc: (e) => set({ rdc: e.target.value }),
        rdcT: RED2(s.rdc),
        wtC: "Rights, with the status read at " + HM(tv) + " UTC",
        WT,
        rsT: rf ? "One accepted result receipt: " + rf + "." : "There is no accepted result receipt for you to read.",
        rsY: !!rf,
        rsL: rf
          ? kv([
              ["Receipt", rf],
              ["Reviewed", "No. No figure is shown until a review"],
            ])
          : [],
        emGo: () => {
          set({ emp: false });
          foc("hd1522");
        },
        lsGo: () => {
          if (!this.state.lost) return;
          tell(
            "D",
            "md",
            "You got the same receipt " +
              ID +
              ", saved at 10:48:00. No second run was started. The page now shows the record as read at " +
              HM(tN) +
              " UTC.",
            {
              lost: false,
              shut: false,
              log: logd(DAY + ", 10:48:20: " + nm + " asked again after the lost answer. Same receipt (example)."),
            },
          );
        },
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who) set({ who: e.target.value, shut: false, mg: {}, cf: false, rc: false, ss: false });
        },
        acB: s.who === "V" || s.who === "L",
        acT: (rev[kw] ? "Give access back to " : "End the access of ") + (s.who === "V" ? "this viewer" : nm) + " (simulated)",
        acF: once(() => {
          set({
            rev: { ...this.state.rev, [kw]: !rev[kw] },
            lost: s.who === "L" ? false : s.lost,
            mg: {},
            cf: false,
            rc: false,
            ss: false,
            log: logd(
              DAY + ": The access of " + nm + (rev[kw] ? " was given back" : " ended") + " (simulated)." + (s.who === "L" ? endL(s) : ""),
            ),
          });
          foc("ac1522");
        }),
        exv: "",
        setEx: (e) => {
          if (e.target.value) example(e.target.value);
        },
        nxH: NX.h,
        nxP: NX.p,
        nxB: NX.b,
        dnH: res ? "Only accepted result receipts are open to you" : "There is nothing here for you to see",
        dnP: full
          ? "This is all that a person without access reads. No run, model, count or status is named, and a run that does not exist gives the same answer. The button resets the demo and opens the page as J. Park."
          : res
            ? "On this page you can read receipts of accepted results, not the status of a run."
            : "Your access does not cover this page. If you think it should, ask the owner of your organisation.",
        dnB: full ? "See the page as J. Park" : "Back to the page",
        stH: "The status may be out of date",
        stP: stale
          ? "This page was read at " + HM(tv) + " UTC. The run may have finished since. Read again before you decide."
          : "Read at 11:00:00 UTC. The run may have finished since. Read again before you decide.",
        back: {
          next: () => {
            set({ tab: "primary", rc: NX.id === "rc1522" || s.rc });
            foc(NX.id === "ak1522" && s.cf ? "cf1522" : NX.id);
          },
          empty: this.back({ emp: true }, "em1522"),
          denied: full
            ? this.back({ who: "P" }, "dn1522")
            : () => {
                set({ tab: "primary" });
                foc(res ? "rs1522" : "dn1522");
              },
          stale: this.back({ acts: DONE, seen: 0, clk: "11:00:20" }, "st1522"),
          rec: this.back({ lost: true }, "ls1522"),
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
