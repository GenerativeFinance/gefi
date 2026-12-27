// #1536 Quarantine an upload and reconcile ledger exceptions: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const R = (() => {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
  const NOW = "2026-12-15T11:00:00Z",
    ms = (t) => Date.parse(t);
  const FIELDS = ["entry_id", "type", "date", "party", "invoice", "currency", "amount", "reverses"];
  const HEADER = ["Entry", "Type", "Date", "Party", "Invoice", "Currency", "Amount", "Reverses"];
  const DIGITS = { USD: 2, CAD: 2, EUR: 2, JPY: 0 },
    TYPES = ["invoice", "receipt", "disbursement", "reversal"];
  const LIMITS = { file: 2000000, part: 256000, parts: 64, rows: 5000, cell: 1000, minutes: 60 }; // [#1882]
  const PROFILE = { decimal: ".", group: ",", date: "YYYY-MM-DD", zone: "Europe/London" };
  const COMMA = { ...PROFILE, decimal: ",", group: "." }; // the "other country's format" test

  const BASE = [
    ["LN-01", "invoice", "2026-11-03", "Hazel Surveys (demo)", "INV-3101", "USD", "4,200.00", ""],
    ["LN-02", "invoice", "2026-11-05", "Linden Logistics (demo)", "INV-3102", "USD", "1.250", ""],
    ["LN-03", "receipt", "2026-11-10", "Hazel Surveys (demo)", "INV-3101", "USD", "2,000.00", ""],
    ["LN-04", "invoice", "2026-11-12", "Rowan Mapping (demo)", "INV-3103", "USD", "480.00", ""],
    ["LN-05", "disbursement", "2026-11-13", "Payroll, field crew (demo)", "", "USD", "9,600.00", ""],
    ["LN-06", "receipt", "2026-11-17", "Hazel Surveys (demo)", "INV-3101", "USD", "2,200.00", ""],
    ["LN-07", "disbursement", "2026-11-18", "+1 Storage (demo)", "", "USD", "1,500.00", ""],
    ["LN-08", "invoice", "2026-11-12", "Rowan Mapping (demo)", "INV-3103", "USD", "480.00", ""],
    ["LN-09", "invoice", "2026-11-24", "Dogwood Farms (demo)", "INV-3107", "USD", "640.00", ""],
    ["LN-10", "invoice", "2026-11-24", "Dogwood Farms (demo)", "INV-3108", "USD", "640.00", ""],
    ["LN-11", "disbursement", "2026-11-25", "Fuel card (demo)", "", "USD", "85.50", ""],
    ["LN-12", "reversal", "2026-11-26", "Fuel card (demo)", "", "USD", "85.50", "LN-11"],
  ];
  const two = BASE.map((r) => (r[0] === "LN-02" ? r.map((v, i) => (i === 6 ? "1,250.00" : v)) : r)),
    three = two.filter((r) => r[0] !== "LN-08");
  const FILES = {
    1: {
      no: 1,
      rows: BASE,
      hidden: [6],
      bytes: 1270,
      grantFrom: "2026-12-15T09:00:00Z",
      grantTo: "2026-12-15T10:00:00Z",
      done: "2026-12-15T09:04:00Z",
      read: "2026-12-15T09:05:00Z",
    },
    2: {
      no: 2,
      rows: two,
      hidden: [],
      bytes: 1263,
      grantFrom: "2026-12-15T09:40:00Z",
      grantTo: "2026-12-15T10:40:00Z",
      done: "2026-12-15T10:06:00Z",
      read: "2026-12-15T10:07:00Z",
    },
    3: {
      no: 3,
      rows: three,
      hidden: [],
      bytes: 1227,
      simulated: true,
      grantFrom: "2026-12-15T11:10:00Z",
      grantTo: "2026-12-15T12:10:00Z",
      done: "2026-12-15T11:14:00Z",
      read: "2026-12-15T11:15:00Z",
    },
  };
  const PERIOD = ["2026-11-01", "2026-11-30"];
  const CONTROL = {
    rows: 11,
    currencies: { USD: { opening_cash: 2400000, opening_receivable: 640000, closing_cash: 1710000, closing_receivable: 941000 } },
  };
  const file = (rows, hidden = []) => ({ rows, hidden }),
    fileFp = (f) => fp({ rows: f.rows, hidden: f.hidden || [] });

  function amount(text, currency, p = PROFILE) {
    const g = esc(p.group),
      d = esc(p.decimal),
      grouped = p.group ? `[0-9]{1,3}(?:${g}[0-9]{3})+` : "(?!)";
    const m = new RegExp(`^(?:([0-9]{1,15}|${grouped})(?:${d}([0-9]+))?)$`).exec(text);
    if (!m || /\n/.test(text)) return { refused: "AMOUNT_INVALID" };
    const part = m[2] || "",
      digits = DIGITS[currency];
    if (part.length > digits) return { refused: "AMOUNT_PRECISION" };
    const minor = Number((p.group ? m[1].split(p.group).join("") : m[1]) + part.padEnd(digits, "0"));
    return Number.isSafeInteger(minor) ? { minor } : { refused: "AMOUNT_INVALID" }; // [demo] the browser stops at 9,007,199,254,740,991 cents
  }
  function dateOf(text, p = PROFILE) {
    if (!/^([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}\/[0-9]{2}\/[0-9]{4})$/.test(text)) return { refused: "DATE_INVALID" };
    const iso = text.includes("-");
    if (iso !== (p.date === "YYYY-MM-DD")) return { refused: "DATE_INVALID" };
    const x = iso ? text.split("-") : text.split("/"),
      [y, m, d] = iso ? x : p.date === "DD/MM/YYYY" ? [x[2], x[1], x[0]] : [x[2], x[0], x[1]];
    const out = `${y}-${m}-${d}`,
      t = new Date(out + "T00:00:00Z");
    return y !== "0000" && !isNaN(t) && t.toISOString().slice(0, 10) === out ? { date: out } : { refused: "DATE_INVALID" };
  }
  const badText = (t) =>
    t.length > LIMITS.cell || /[\x00-\x1f\x7f]/.test(t)
      ? "CELL_INVALID"
      : /^[=@]/.test(t) || /^[+-](?![0-9])/.test(t)
        ? "FORMULA_REFUSED"
        : null;
  const safeText = (v) => (["=", "+", "-", "@"].includes(v.replace(/^[ \t\r\n]+/, "").charAt(0)) || /^[\t\r]/.test(v) ? "'" + v : v);
  function readings(text, currency, p = PROFILE) {
    const [w, part] = text.split(p.decimal),
      n = DIGITS[currency];
    if (amount(text, currency, p).refused !== "AMOUNT_PRECISION") return [];
    const out = [],
      tail = part.slice(n),
      whole = p.group ? w.split(p.group).join("") : w;
    out.push(/^0*$/.test(tail) ? { as: "decimal", minor: Number(whole + part.slice(0, n)) } : { as: "decimal", minor: null });
    if (part.length === 3) out.push({ as: "thousands", minor: Number(whole + part) * 10 ** n });
    return out;
  }

  const FLAGS = {
    hidden_row: "HIDDEN_CONTENT_REFUSED",
    hidden_sheet: "HIDDEN_CONTENT_REFUSED",
    formula: "FORMULA_REFUSED",
    external_link: "EXTERNAL_LINK_REFUSED",
    macro: "ACTIVE_CONTENT_REFUSED",
  };
  function normalize(f, p = PROFILE, header = HEADER, cols = HEADER) {
    if (f.flag) return { refused: FLAGS[f.flag], where: f.flag };
    if ((f.hidden || []).length) return { refused: "HIDDEN_CONTENT_REFUSED", where: "row" };
    for (const [i, r] of [header, ...f.rows].entries())
      for (const v of r) {
        const b = badText(v);
        if (b) return { refused: b, where: "row " + (i + 1) };
      }
    if (new Set(header).size !== header.length || canon([...header].sort()) !== canon([...cols].sort()))
      return { refused: "MAPPING_AMBIGUOUS", where: "header" };
    const out = [];
    for (const [i, cells] of f.rows.entries()) {
      const no = i + 2,
        where = "row " + no,
        no2 = (c) => ({ refused: c, where });
      if (cells.length !== header.length) return no2("ROW_WIDTH");
      const r = {};
      header.forEach((h, j) => {
        r[FIELDS[cols.indexOf(h)]] = cells[j];
      });
      if (!Object.hasOwn(DIGITS, r.currency)) return no2("CURRENCY_UNKNOWN");
      if (
        !TYPES.includes(r.type) ||
        !r.entry_id ||
        !r.party ||
        (r.type === "invoice" || r.type === "receipt") !== !!r.invoice ||
        (r.type === "reversal") !== !!r.reverses
      )
        return no2("FIELD_INVALID");
      const d = dateOf(r.date, p);
      if (d.refused) return no2(d.refused);
      const a = amount(r.amount, r.currency, p);
      if (a.refused) return no2(a.refused);
      out.push({
        entry_id: r.entry_id,
        type: r.type,
        date: d.date,
        party: r.party,
        invoice: r.invoice,
        currency: r.currency,
        minor: a.minor,
        reverses: r.reverses,
        row: no,
        cell: "G" + no,
        text: r.amount,
      });
    }
    return new Set(out.map((r) => r.entry_id)).size !== out.length ? { refused: "ENTRY_DUPLICATE", where: "" } : { rows: out };
  }

  function reconcile(rows, control = CONTROL) {
    const ex = [],
      entries = new Map(rows.map((r) => [r.entry_id, r])),
      cash = {},
      rec = {},
      paid = new Map(),
      undone = new Set(),
      k = (...a) => JSON.stringify(a);
    if (rows.length !== control.rows) ex.push(`row_count:${rows.length}:${control.rows}`);
    const post = (r, s) => {
      const c = r.currency,
        a = s * r.minor;
      if (r.type === "invoice") rec[c] = (rec[c] || 0) + a;
      else if (r.type === "receipt") {
        cash[c] = (cash[c] || 0) + a;
        rec[c] = (rec[c] || 0) - a;
        const q = k(r.party, r.invoice, c);
        paid.set(q, (paid.get(q) || 0) + a);
      } else cash[c] = (cash[c] || 0) - a;
    };
    for (const r of rows)
      if (r.type === "reversal") {
        const o = entries.get(r.reverses);
        if (
          !o ||
          o.type === "reversal" ||
          undone.has(o.entry_id) ||
          o.currency !== r.currency ||
          o.minor !== r.minor ||
          o.party !== r.party ||
          r.date < o.date
        ) {
          ex.push("reversal_unmatched:" + r.entry_id);
          continue;
        }
        undone.add(o.entry_id);
        post(o, -1);
      } else post(r, 1);
    const live = rows.filter((r) => r.type !== "reversal" && !undone.has(r.entry_id)),
      inv = new Map();
    for (const r of live)
      if (r.type === "invoice") {
        const q = k(r.party, r.invoice);
        if (inv.has(q)) ex.push("invoice_duplicate:" + r.entry_id);
        else inv.set(q, r);
      }
    for (const r of live)
      if (r.type === "receipt") {
        const i = inv.get(k(r.party, r.invoice));
        if (!i) ex.push("receipt_unmatched:" + r.entry_id);
        else if (i.currency !== r.currency) ex.push("receipt_currency:" + r.entry_id);
      }
    for (const [q, a] of paid) {
      const [party, no, c] = JSON.parse(q),
        i = inv.get(k(party, no));
      if (i && i.currency === c && a > i.minor) ex.push("invoice_overpaid:" + i.entry_id);
    }
    const totals = {};
    for (const c of [...new Set([...Object.keys(control.currencies), ...Object.keys(cash), ...Object.keys(rec)])].sort(cmp)) {
      const w = control.currencies[c];
      if (!w) {
        ex.push("currency_without_control:" + c);
        continue;
      }
      totals[c] = { closing_cash: w.opening_cash + (cash[c] || 0), closing_receivable: w.opening_receivable + (rec[c] || 0) };
      for (const n of ["closing_cash", "closing_receivable"])
        if (totals[c][n] !== w[n]) ex.push(`${n}_difference:${c}:${totals[c][n] - w[n]}`);
    }
    return { totals, exceptions: ex.sort(cmp) };
  }
  const parse = (f, control = CONTROL, p, h, cols) => {
    const n = normalize(f, p, h, cols);
    return n.refused ? { refused: n.refused } : reconcile(n.rows, control);
  }; // what #1882 returns

  function bridge(f, control = CONTROL, c = "USD") {
    const n = normalize(f);
    if (n.refused) return n;
    const s = (t) => n.rows.filter((r) => r.currency === c && r.type === t).reduce((a, r) => a + r.minor, 0),
      w = control.currencies[c];
    const t = reconcile(n.rows, control).totals[c];
    let back = { cash: 0, receivable: 0 };
    back.cash = t.closing_cash - w.opening_cash - s("receipt") + s("disbursement");
    back.receivable = t.closing_receivable - w.opening_receivable - s("invoice") + s("receipt");
    return {
      cash: {
        opening: w.opening_cash,
        receipts: s("receipt"),
        payments: -s("disbursement"),
        reversed: back.cash,
        closing: t.closing_cash,
        own: w.closing_cash,
        difference: t.closing_cash - w.closing_cash,
      },
      receivable: {
        opening: w.opening_receivable,
        invoices: s("invoice"),
        receipts: -s("receipt"),
        reversed: back.receivable,
        closing: t.closing_receivable,
        own: w.closing_receivable,
        difference: t.closing_receivable - w.closing_receivable,
      },
      rows: n.rows.length,
      ownRows: control.rows,
    };
  }

  function problems(f, p = PROFILE) {
    const out = [],
      add = (code, row, col) =>
        out.push({ code, row, cell: col === undefined ? null : "ABCDEFGH"[col] + row, entry: (f.rows[row - 2] || [])[0] || "" });
    for (const [i, r] of f.rows.entries()) {
      const no = i + 2;
      if ((f.hidden || []).includes(no)) add("HIDDEN_CONTENT_REFUSED", no);
      r.forEach((v, j) => {
        const b = badText(v);
        if (b) add(b, no, j);
      });
      const known = Object.hasOwn(DIGITS, r[5]);
      if (!known) add("CURRENCY_UNKNOWN", no, 5);
      const d = dateOf(r[2], p);
      if (d.refused) add(d.refused, no, 2);
      else if (d.date < PERIOD[0] || d.date > PERIOD[1]) add("OUTSIDE_PERIOD", no, 2);
      if (known) {
        const a = amount(r[6], r[5], p);
        if (a.refused) add(a.refused, no, 6);
      }
    }
    return out;
  }
  const lineOf = (r) => ({
    entry: r.entry_id,
    type: r.type,
    date: r.date,
    party: r.party,
    invoice: r.invoice,
    currency: r.currency,
    minor: r.minor,
  });
  function warnings(f) {
    const n = normalize(f),
      out = [];
    if (n.refused) return out;
    const undone = new Set(n.rows.map((r) => r.reverses).filter(Boolean)),
      inv = n.rows.filter((r) => r.type === "invoice" && !undone.has(r.entry_id));
    inv.forEach((a, i) =>
      inv.slice(i + 1).forEach((b) => {
        if (a.party === b.party && a.date === b.date && a.currency === b.currency && a.minor === b.minor && a.invoice !== b.invoice)
          out.push({ code: "POSSIBLE_DUPLICATE", a, b, key: fp([lineOf(a), lineOf(b)]) });
      }),
    );
    return out;
  }

  const WHO = {
    send: ["R. Lindqvist"],
    own: ["A. Okafor"],
    answer: ["A. Okafor"],
    admit: ["M. Haddad"],
    remove: ["R. Lindqvist", "A. Okafor"],
  };
  const may = (person, act) => WHO[act].includes(person);

  function blocks(x) {
    const out = [];
    if (x.removed) return [{ code: "REMOVED" }];
    if (x.permitted === false) out.push({ code: "PERMISSION_WITHDRAWN" });
    const p = problems(x.f),
      n = normalize(x.f);
    if (p.length || n.refused) return out.concat(p.length ? p : [{ code: n.refused, where: n.where }]);
    // owner decision: any difference above zero blocks until it is explained for exactly this file, or corrected
    const told = !!x.own && x.own.file === fileFp(x.f);
    for (const e of reconcile(n.rows, x.control || CONTROL).exceptions) if (!told) out.push({ code: "exception", text: e });
    for (const w of warnings(x.f)) {
      const a = (x.answers || []).filter((q) => q.key === w.key).at(-1);
      if (!a) out.push({ code: "QUESTION_OPEN", key: w.key });
      else if (a.answer !== "separate") out.push({ code: "CONFIRMED_DUPLICATE", key: w.key });
    }
    return out;
  }
  function own(x, person, reason) {
    if (!may(person, "own")) return { refused: "NOT_CONTROLLER" };
    const n = normalize(x.f),
      e = n.refused ? [] : reconcile(n.rows, x.control || CONTROL).exceptions;
    if (x.removed || !e.length) return { refused: "NO_DIFFERENCE" };
    const r = String(reason || "").trim();
    return r ? { ok: true, owner: person, reason: r, file: fileFp(x.f), exceptions: e } : { refused: "DISPOSITION_REQUIRED" };
  }
  function answer(x, person, key, value, reason) {
    if (!may(person, "answer")) return { refused: "NOT_CONTROLLER" };
    if (x.removed || !warnings(x.f).some((w) => w.key === key)) return { refused: "QUESTION_UNKNOWN" };
    if (!["separate", "duplicate"].includes(value)) return { refused: "ANSWER_REQUIRED" };
    const r = String(reason || "").trim();
    return r ? { ok: true, key, by: person, answer: value, reason: r } : { refused: "REASON_REQUIRED" };
  }
  function admit(x, person, seen) {
    if (!may(person, "admit")) return { refused: person === "R. Lindqvist" ? "SELF_REVIEW" : "NOT_REVIEWER" };
    if ((x.answers || []).some((a) => a.by === person)) return { refused: "ANSWERED_BY_REVIEWER" };
    const b = blocks(x);
    if (b.length) return { refused: "BLOCKED", blocks: b };
    if (seen !== fileFp(x.f)) return { refused: "CONTENT_MISMATCH" };
    return { ok: true, dataset: "DS-081", version: 1, snapshot: "SNAP-0081-v1", fingerprint: seen, by: person };
  }

  const Q = (() => {
    const no = (s, c) => ({ s, refused: c }),
      put = (s, id, u, ok) => ({ s: { ...s, [id]: u }, ok }),
      live = ["queued", "exceptions", "reconciled", "admitted"];
    const open = (s, id, t, ...st) => {
      const u = Object.hasOwn(s, id) ? s[id] : null;
      return !u || u.g.tenant !== t ? { e: "NOT_FOUND" } : st.length && !st.includes(u.state) ? { e: "STATE_REFUSED" } : { u };
    };
    const digest = (c) => fp(c),
      body = (u) =>
        Object.keys(u.parts)
          .map(Number)
          .sort((a, b) => a - b)
          .map((n) => u.parts[n])
          .join("");
    return {
      digest,
      grant(s, id, g) {
        // g: tenant, project, subject, format, size, digest, now, to (ms), corrects, disposition
        if (Object.hasOwn(s, id)) return no(s, "UPLOAD_EXISTS");
        if (
          !["csv", "xlsx"].includes(g.format) ||
          !(g.size > 0 && g.size <= LIMITS.file) ||
          !(g.to - g.now > 0 && g.to - g.now <= LIMITS.minutes * 60000)
        )
          return no(s, "GRANT_INVALID");
        if (g.corrects) {
          const e = s[g.corrects];
          if (!e || e.g.tenant !== g.tenant || e.state !== "exceptions" || e.digest === g.digest) return no(s, "CORRECTION_INVALID");
          if (!g.disposition || !g.disposition.owner || !g.disposition.reason) return no(s, "DISPOSITION_REQUIRED");
        }
        return put(s, id, { g, parts: {}, state: "receiving", digest: "" }, "receiving");
      },
      part(s, id, t, n, data, now) {
        const { u, e } = open(s, id, t, "receiving");
        if (e) return no(s, e);
        if (now >= u.g.to) return no(s, "GRANT_EXPIRED");
        if (!data.length || data.length > LIMITS.part || n < 1 || n > LIMITS.parts) return no(s, "PART_INVALID");
        const had = u.parts[n];
        if (had !== undefined && had !== data) return no(s, "PART_CONFLICT");
        if (body(u).length + (had === undefined ? data.length : 0) > u.g.size) return no(s, "SIZE_EXCEEDED");
        return put(s, id, { ...u, parts: { ...u.parts, [n]: data } }, had === undefined ? "stored" : "already_stored");
      },
      complete(s, id, t, now, permitted) {
        const { u, e } = open(s, id, t, "receiving", "queued");
        if (e) return no(s, e);
        if (u.state === "queued") return { s, ok: "already_complete" };
        if (now >= u.g.to) return no(s, "GRANT_EXPIRED");
        if (!permitted) return no(s, "PERMISSION_WITHDRAWN");
        const b = body(u),
          ks = Object.keys(u.parts)
            .map(Number)
            .sort((x, y) => x - y);
        if (ks.some((k, i) => k !== i + 1) || b.length !== u.g.size) return no(s, "UPLOAD_INCOMPLETE");
        if (digest(b) !== u.g.digest) return no(s, "CONTENT_MISMATCH");
        if (b.startsWith("PK\x03\x04") !== (u.g.format === "xlsx")) return no(s, "FORMAT_MISMATCH");
        if (
          Object.entries(s).some(
            ([k, v]) => k !== id && v.g.tenant === t && v.g.project === u.g.project && v.digest === u.g.digest && live.includes(v.state),
          )
        )
          return no(s, "DUPLICATE_CONTENT");
        return put(s, id, { ...u, parts: {}, digest: u.g.digest, state: "queued" }, "queued");
      },
      read(s, id, t, report) {
        const { u, e } = open(s, id, t, "queued");
        if (e) return no(s, e);
        const st = report.refused ? "refused" : report.exceptions.length ? "exceptions" : "reconciled";
        return put(s, id, { ...u, state: st }, st);
      },
      review(s, id, t, who, dg) {
        const { u, e } = open(s, id, t, "reconciled");
        if (e) return no(s, e);
        if (who === u.g.subject) return no(s, "SELF_REVIEW");
        if (dg !== u.digest) return no(s, "CONTENT_MISMATCH");
        return put(s, id, { ...u, state: "admitted", reviewer: who }, "admitted");
      },
      remove(s, id, t) {
        const { u, e } = open(s, id, t);
        return e ? no(s, e) : put(s, id, { ...u, parts: {}, state: "deleted" }, "deleted");
      },
      expire(s, now) {
        const gone = Object.keys(s)
            .filter((k) => s[k].state === "receiving" && now >= s[k].g.to)
            .sort(cmp),
          o = { ...s };
        gone.forEach((k) => {
          o[k] = { ...s[k], parts: {}, state: "expired" };
        });
        return { s: o, ok: gone };
      },
      selectable: (s, t, p) =>
        Object.keys(s)
          .filter((k) => s[k].state === "admitted" && s[k].g.tenant === t && s[k].g.project === p)
          .sort(cmp),
    };
  })();

  const T = "northwind",
    P = "PRJ-026",
    bytes = (no) => {
      const h = "PK\x03\x04" + fileFp(FILES[no]);
      return h.padEnd(FILES[no].bytes, ".");
    };
  const cut = (b, n = 500) => {
    const a = [];
    for (let i = 0; i < b.length; i += n) a.push(b.slice(i, i + n));
    return a;
  };
  const grantFor = (no, more = {}) => ({
    tenant: T,
    project: P,
    subject: "R. Lindqvist",
    format: "xlsx",
    size: FILES[no].bytes,
    digest: Q.digest(bytes(no)),
    now: ms(FILES[no].grantFrom),
    to: ms(FILES[no].grantTo),
    ...more,
  });
  function resume(minute) {
    const g = grantFor(2),
      at = g.now + minute * 60000,
      ps = cut(bytes(2)),
      id = "UPL-0118";
    let r = Q.grant({}, id, g);
    r = Q.part(r.s, id, T, 1, ps[0], g.now + 60000);
    r = Q.part(r.s, id, T, 2, ps[1], g.now + 120000);
    const early = Q.complete(r.s, id, T, g.now + 180000, true).refused,
      late = Q.part(r.s, id, T, 3, ps[2], at);
    if (late.refused) {
      const sw = Q.expire(r.s, at);
      return { early, refused: late.refused, kept: Object.keys(sw.s[id].parts).length, state: sw.s[id].state };
    }
    const again = Q.part(late.s, id, T, 1, ps[0], at),
      done = Q.complete(again.s, id, T, at, true),
      twice = Q.complete(done.s, id, T, at, true);
    return { early, resent: again.ok, done: done.ok, twice: twice.ok, sent: 1, reused: 2, uploads: Object.keys(twice.s).length };
  }
  function race(first = "A") {
    // two windows, A and B
    const g = grantFor(3),
      other = first === "A" ? "B" : "A",
      b = bytes(3),
      t = g.now + 240000;
    let s = {};
    for (const id of ["A", "B"]) {
      s = Q.grant(s, id, g).s;
      cut(b).forEach((d, i) => {
        s = Q.part(s, id, T, i + 1, d, t).s;
      });
    }
    const a = Q.complete(s, first, T, t, true),
      c = Q.complete(a.s, other, T, t, true);
    let e = Q.read(c.s, first, T, parse(FILES[3]));
    e = Q.review(e.s, first, T, "M. Haddad", g.digest);
    return { first, firstResult: a.ok, second: other, secondResult: c.refused, selectable: Q.selectable(e.s, T, P) };
  }
  function removeQueued() {
    const g = grantFor(3),
      b = bytes(3),
      t = g.now + 240000,
      id = "UPL-0118";
    let s = Q.grant({}, id, g).s;
    cut(b).forEach((d, i) => {
      s = Q.part(s, id, T, i + 1, d, t).s;
    });
    s = Q.complete(s, id, T, t, true).s;
    s = Q.remove(s, id, T).s;
    const r = Q.read(s, id, T, parse(FILES[3])),
      v = Q.review(r.s, id, T, "M. Haddad", g.digest),
      z = Q.grant(r.s, "again", g).s;
    let q = z;
    cut(b).forEach((d, i) => {
      q = Q.part(q, "again", T, i + 1, d, t).s;
    });
    return {
      state: r.s[id].state,
      read: r.refused,
      review: v.refused,
      selectable: Q.selectable(v.s, T, P),
      sentAgain: Q.complete(q, "again", T, t, true).ok,
    };
  }

  const CASES = [
    {
      n: "csv baseline with a split payment",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      e: { totals: { USD: { closing_cash: 194990, closing_receivable: 0 } }, exceptions: [] },
    },
    {
      n: "workbook baseline",
      f: "xlsx",
      p: [".", ",", "YYYY-MM-DD", ","],
      e: { totals: { USD: { closing_cash: 194990, closing_receivable: 0 } }, exceptions: [] },
    },
    {
      n: "european numbers and dates",
      f: "csv",
      p: [",", ".", "DD/MM/YYYY", ";"],
      s: [
        [0, 2, "05/01/2027"],
        [0, 6, "1.250,00"],
        [1, 2, "20/01/2027"],
        [1, 6, "500,00"],
        [2, 2, "25/01/2027"],
        [2, 6, "750,00"],
        [3, 2, "28/01/2027"],
        [3, 6, "300,10"],
      ],
      e: { totals: { USD: { closing_cash: 194990, closing_receivable: 0 } }, exceptions: [] },
    },
    {
      n: "workbook with space-grouped numbers",
      f: "xlsx",
      p: [",", " ", "YYYY-MM-DD", ","],
      s: [
        [0, 6, "1 250,00"],
        [1, 6, "500,00"],
        [2, 6, "750,00"],
        [3, 6, "300,10"],
      ],
      e: { totals: { USD: { closing_cash: 194990, closing_receivable: 0 } }, exceptions: [] },
    },
    {
      n: "european numbers declared as american",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      s: [[0, 6, "1.250,00"]],
      e: "AMOUNT_INVALID",
    },
    { n: "amount that could mean two values", f: "csv", p: [".", ",", "YYYY-MM-DD", ","], s: [[0, 6, "1.250"]], e: "AMOUNT_PRECISION" },
    {
      n: "duplicate invoice",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      a: [["E5", "invoice", "2027-01-05", "Acme Fictional", "INV-1", "USD", "1,250.00", ""]],
      r: 5,
      e: {
        totals: { USD: { closing_cash: 194990, closing_receivable: 125000 } },
        exceptions: ["closing_receivable_difference:USD:125000", "invoice_duplicate:E5"],
      },
    },
    { n: "hidden material line", f: "xlsx", p: [".", ",", "YYYY-MM-DD", ","], w: "hidden_row", e: "HIDDEN_CONTENT_REFUSED" },
    { n: "hidden sheet", f: "xlsx", p: [".", ",", "YYYY-MM-DD", ","], w: "hidden_sheet", e: "HIDDEN_CONTENT_REFUSED" },
    { n: "workbook formula", f: "xlsx", p: [".", ",", "YYYY-MM-DD", ","], w: "formula", e: "FORMULA_REFUSED" },
    { n: "csv formula", f: "csv", p: [".", ",", "YYYY-MM-DD", ","], s: [[3, 3, "=1+1"]], e: "FORMULA_REFUSED" },
    { n: "external link", f: "xlsx", p: [".", ",", "YYYY-MM-DD", ","], w: "external_link", e: "EXTERNAL_LINK_REFUSED" },
    { n: "macro project", f: "xlsx", p: [".", ",", "YYYY-MM-DD", ","], w: "macro", e: "ACTIVE_CONTENT_REFUSED" },
    { n: "impossible date", f: "csv", p: [".", ",", "YYYY-MM-DD", ","], s: [[3, 2, "2027-02-31"]], e: "DATE_INVALID" },
    { n: "day and month exchanged", f: "csv", p: [".", ",", "MM/DD/YYYY", ","], s: [[0, 2, "25/01/2027"]], e: "DATE_INVALID" },
    {
      n: "erp export with an exact reversal",
      f: "erp",
      p: [".", "", "YYYY-MM-DD", "\t"],
      s: [[0, 6, "1250.00"]],
      a: [
        ["E5", "disbursement", "2027-01-29", "Fictional Rent", "", "USD", "40.00", ""],
        ["E6", "reversal", "2027-01-30", "Fictional Rent", "", "USD", "40.00", "E5"],
      ],
      r: 6,
      e: { totals: { USD: { closing_cash: 194990, closing_receivable: 0 } }, exceptions: [] },
    },
    {
      n: "reversal for another amount",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      a: [
        ["E5", "disbursement", "2027-01-29", "Fictional Rent", "", "USD", "40.00", ""],
        ["E6", "reversal", "2027-01-30", "Fictional Rent", "", "USD", "40.01", "E5"],
      ],
      r: 6,
      e: {
        totals: { USD: { closing_cash: 190990, closing_receivable: 0 } },
        exceptions: ["closing_cash_difference:USD:-4000", "reversal_unmatched:E6"],
      },
    },
    {
      n: "invoice paid too much across payments",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      a: [["E5", "receipt", "2027-01-30", "Acme Fictional", "INV-1", "USD", "1.00", ""]],
      r: 5,
      e: {
        totals: { USD: { closing_cash: 195090, closing_receivable: -100 } },
        exceptions: ["closing_cash_difference:USD:100", "closing_receivable_difference:USD:-100", "invoice_overpaid:E1"],
      },
    },
    {
      n: "payment in another currency",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      s: [[2, 5, "CAD"]],
      e: {
        totals: { USD: { closing_cash: 119990, closing_receivable: 75000 } },
        exceptions: [
          "closing_cash_difference:USD:-75000",
          "closing_receivable_difference:USD:75000",
          "currency_without_control:CAD",
          "receipt_currency:E3",
        ],
      },
    },
    {
      n: "two currencies kept apart",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      a: [["E5", "invoice", "2027-01-30", "Acme Fictional", "INV-2", "CAD", "10.00", ""]],
      r: 5,
      x: { CAD: { opening_cash: 0, opening_receivable: 0, closing_cash: 0, closing_receivable: 1000 } },
      e: {
        totals: { CAD: { closing_cash: 0, closing_receivable: 1000 }, USD: { closing_cash: 194990, closing_receivable: 0 } },
        exceptions: [],
      },
    },
    {
      n: "currency without minor units",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      a: [["E5", "invoice", "2027-01-30", "Acme Fictional", "INV-3", "JPY", "1,000", ""]],
      r: 5,
      x: { JPY: { opening_cash: 0, opening_receivable: 0, closing_cash: 0, closing_receivable: 1000 } },
      e: {
        totals: { JPY: { closing_cash: 0, closing_receivable: 1000 }, USD: { closing_cash: 194990, closing_receivable: 0 } },
        exceptions: [],
      },
    },
    {
      n: "erp export with a missing row",
      f: "erp",
      p: [".", "", "YYYY-MM-DD", "\t"],
      s: [[0, 6, "1250.00"]],
      k: 3,
      e: {
        totals: { USD: { closing_cash: 225000, closing_receivable: 0 } },
        exceptions: ["closing_cash_difference:USD:30010", "row_count:3:4"],
      },
    },
    { n: "unknown currency", f: "csv", p: [".", ",", "YYYY-MM-DD", ","], s: [[3, 5, "XYZ"]], e: "CURRENCY_UNKNOWN" },
    {
      n: "two columns with one name",
      f: "csv",
      p: [".", ",", "YYYY-MM-DD", ","],
      h: ["Entry", "Type", "Date", "Party", "Party", "Currency", "Amount", "Reverses"],
      e: "MAPPING_AMBIGUOUS",
    },
    {
      n: "erp export with signed amounts",
      f: "erp",
      p: [".", "", "YYYY-MM-DD", "\t"],
      s: [
        [0, 6, "1250.00"],
        [3, 6, "-300.10"],
      ],
      e: "AMOUNT_INVALID",
    },
  ];
  const CASE_ROWS = [
    ["E1", "invoice", "2027-01-05", "Acme Fictional", "INV-1", "USD", "1,250.00", ""],
    ["E2", "receipt", "2027-01-20", "Acme Fictional", "INV-1", "USD", "500.00", ""],
    ["E3", "receipt", "2027-01-25", "Acme Fictional", "INV-1", "USD", "750.00", ""],
    ["E4", "disbursement", "2027-01-28", "Fictional Rent", "", "USD", "300.10", ""],
  ];
  const ERP = ["DocNo", "DocType", "PostingDate", "Partner", "Reference", "Curr", "Value", "ReversalOf"],
    CC = { opening_cash: 100000, opening_receivable: 0, closing_cash: 194990, closing_receivable: 0 };
  function caseInput(c) {
    let rows = CASE_ROWS.map((r) => [...r]);
    (c.s || []).forEach(([i, j, v]) => {
      rows[i][j] = v;
    });
    if (c.k) rows = rows.slice(0, c.k);
    rows = rows.concat(c.a || []);
    return {
      rows,
      header: c.h || (c.f === "erp" ? ERP : HEADER),
      profile: { decimal: c.p[0], group: c.p[1], date: c.p[2] },
      control: { rows: c.r || 4, currencies: { USD: CC, ...(c.x || {}) } },
    };
  }
  function runCase(c) {
    const i = caseInput(c),
      cols = c.f === "erp" ? ERP : HEADER,
      got = parse({ rows: i.rows, hidden: [], flag: c.w }, i.control, i.profile, i.header, cols),
      want = typeof c.e === "string" ? { refused: c.e } : c.e;
    return { name: c.n, format: c.f, got, want, pass: canon(got) === canon(want) };
  }

  return {
    NOW,
    HEADER,
    DIGITS,
    LIMITS,
    PROFILE,
    COMMA,
    FILES,
    PERIOD,
    CONTROL,
    WHO,
    CASES,
    fp,
    canon,
    file,
    fileFp,
    amount,
    dateOf,
    badText,
    safeText,
    readings,
    normalize,
    reconcile,
    parse,
    bridge,
    problems,
    warnings,
    may,
    blocks,
    own,
    answer,
    admit,
    Q,
    resume,
    race,
    removeQueued,
    caseInput,
    runCase,
  };
})();
const c2 = (c) => {
  const a = Math.abs(c),
    d = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  return (c < 0 ? "\u2212" : "") + d;
};
const kv = (a) => a.map(([k, v]) => ({ k, v }));

const PP = { rl: "R. Lindqvist", mh: "M. Haddad", ao: "A. Okafor", jp: "J. Park" },
  AMB = "var(--wa)",
  REDC = "var(--bad)",
  BLU = "var(--prit)",
  GRY = "var(--control-border)",
  FGC = "var(--tx)";
const M = (c, n) => c + " " + (R.DIGITS[c] === 0 ? (n < 0 ? "\u2212" : "") + Math.abs(n).toLocaleString("en-US") : c2(n)),
  U = (n) => M("USD", n),
  PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  Q_ = (t) => "\u201c" + t + "\u201d",
  ND = (t) => t.replace(" (demo)", "");
const dot = (t) => (/[.?!]$/.test(t) ? t : t + "."),
  WD = (d) => Number(d.slice(8, 10)) + " " + MO[+d.slice(5, 7) - 1] + " " + d.slice(0, 4),
  HM = (z) => z.slice(11, 16),
  TW = (t) => (t === "disbursement" ? "payment" : t);
const FL = R.FILES,
  FP = Object.fromEntries([1, 2, 3].map((n) => [n, R.fileFp(FL[n])])),
  DUPQ = R.warnings(FL[2])[0];
const F0 = () => ({ ow: "", av: "", ar: "", sp: "new", dc: false, err: {}, mg: {} });
const Z0 = () => ({ fn: 2, own: null, ans: [], seen: null, adm: null, del: null, wd: false, ev: [] });
// ---- one reading of the state; headline, figures, lists, buttons and refusals all use these
const X = (Z) => ({ f: FL[Z.fn], own: Z.own, answers: Z.ans, removed: !!Z.del, permitted: !Z.wd }),
  BL = (Z) => R.blocks(X(Z)),
  EXC = (b) => b.filter((x) => x.code === "exception");
const ANW = (v) => (v === "separate" ? "two separate invoices" : "the same invoice twice"),
  ANC = (v) => {
    const t = ANW(v);
    return t[0].toUpperCase() + t.slice(1);
  };
const LAST = (Z) => Z.ans[Z.ans.length - 1] || null,
  QK = (Z) => {
    const a = LAST(Z);
    return JSON.stringify([Z.own ? Z.own.reason : "", a ? a.answer + "|" + a.reason : ""]);
  };
const ST = (Z) => (Z.del ? "gone" : Z.adm ? (Z.wd ? "paused" : "in") : BL(Z).length ? "blocked" : "ready");
const MIS = (Z) => (!Z.seen || Z.del || Z.adm ? "" : Z.seen.fp !== FP[Z.fn] ? "file" : Z.seen.q !== QK(Z) ? "answer" : "");
const DUP = (Z) => {
  const a = LAST(Z);
  return !!a && a.answer !== "separate";
};
// the one place that says what leads on
const NEXT = (Z) => {
  const t = ST(Z);
  if (t === "gone") return { k: "", t: "Nothing is left to decide. A new file would need a new upload number." };
  if (t === "in") return { k: "", t: "Nothing more to decide on this file." };
  if (Z.wd)
    return {
      k: "wd",
      t:
        "Next: permission for the source is given again. On this page it is switched under Demo conditions." +
        (Z.adm ? "" : " " + NEXT(Object.assign({}, Z, { wd: false })).t.replace(/^Next: /, "After that: ")),
    };
  const b = BL(Z);
  if (DUP(Z))
    return {
      k: "fix",
      t:
        "Next: A. Okafor changes the answer, or the upload is deleted. Nothing else leads on: " +
        (Z.fn === 3
          ? "file 3 still has both INV-3107 and INV-3108 and stays blocked."
          : "a corrected file without LN-08 would still have both INV-3107 and INV-3108, so it would be blocked too."),
    };
  if (EXC(b).length) return { k: "own", t: "Next: A. Okafor explains the difference, or R. Lindqvist sends a corrected file." };
  if (b.length) return { k: "ans", t: "Next: A. Okafor answers the question about INV-3107 and INV-3108." };
  return { k: "adm", t: "Next: M. Haddad opens file " + Z.fn + ", checks it and admits it." };
};
// a finding in words
const EX = (e, rows) => {
  const [k, a, b] = e.split(":"),
    r = (rows || []).find((x) => x.entry_id === a),
    n = Number(b);
  if (k === "invoice_duplicate") {
    const o = r && rows.find((x) => x.type === "invoice" && x.party === r.party && x.invoice === r.invoice);
    return r
      ? r.invoice + " of " + ND(r.party) + " is listed twice, in " + o.cell + " and " + r.cell + "."
      : "The same invoice is listed twice.";
  }
  if (k === "closing_receivable_difference")
    return "Customers owe " + M(a, Math.abs(n)) + (n > 0 ? " more" : " less") + " than on Northwind\u2019s own list.";
  if (k === "closing_cash_difference")
    return "Closing cash is " + M(a, Math.abs(n)) + (n > 0 ? " higher" : " lower") + " than on the bank statement.";
  return (
    {
      row_count: () => "The file has " + PL(Number(a), "row") + ", and Northwind expects " + b + ".",
      reversal_unmatched: () => "A reversal does not match the entry that it reverses.",
      invoice_overpaid: () => "An invoice is paid with more than its amount.",
      receipt_unmatched: () => "A receipt has no invoice.",
      receipt_currency: () => "A receipt is in another currency than its invoice.",
      currency_without_control: () => "There is no own total for " + a + ".",
    }[k] || (() => "The totals do not agree.")
  )();
};
// a point before exactly three digits can mark thousands, whatever the digits are
const THO = (t) => (/^[1-9][0-9]{0,2}(\.[0-9]{3})+$/.test(t) ? c2(Number(t.split(".").join("")) * 100) : ""),
  RDW = (t) => {
    const d = R.readings(t, "USD").find((r) => r.as === "decimal"),
      k = THO(t);
    return k
      ? d && d.minor !== null
        ? "It can mean " + c2(d.minor) + " or " + k + ". Write the amount with two decimals."
        : "If the point marks thousands, write " + k + ". As decimals it has too many places, and it is never rounded."
      : "It has more than two decimals. It is never rounded. Write two decimals.";
  };
const PR = (p, f) => {
  const r = f.rows[p.row - 2],
    t = p.cell ? r["ABCDEFGH".indexOf(p.cell[0])] : "";
  return (
    {
      HIDDEN_CONTENT_REFUSED: () => "Row " + p.row + " is hidden (" + TW(r[1]) + ", " + ND(r[3]) + "). Show it and send the file again.",
      AMOUNT_PRECISION: () => "Cell " + p.cell + " says " + Q_(t) + ". " + RDW(t),
      AMOUNT_INVALID: () => "Cell " + p.cell + " says " + Q_(t) + ". This does not match the declared number format.",
      OUTSIDE_PERIOD: () => "Cell " + p.cell + " says " + WD(t) + ". That is outside November 2026.",
      CURRENCY_UNKNOWN: () => "Cell " + p.cell + " says " + Q_(t) + ". No rule exists for this currency.",
      FORMULA_REFUSED: () => "Cell " + p.cell + " holds a formula. It is refused and never run.",
    }[p.code] || (() => "Cell " + p.cell + " cannot be read.")
  )();
};
const RW = {
  HIDDEN_CONTENT_REFUSED: "hidden content",
  FORMULA_REFUSED: "formula",
  EXTERNAL_LINK_REFUSED: "link to another file",
  ACTIVE_CONTENT_REFUSED: "macro",
  AMOUNT_INVALID: "amount does not match the format",
  AMOUNT_PRECISION: "amount with two meanings",
  DATE_INVALID: "date does not exist or match",
  CURRENCY_UNKNOWN: "unknown currency",
  MAPPING_AMBIGUOUS: "two columns with one name",
};
const BW = (b, Z) =>
  b.code === "exception"
    ? { w: "Not explained.", t: EX(b.text, R.normalize(FL[Z.fn]).rows), c: REDC }
    : b.code === "QUESTION_OPEN"
      ? { w: "Question.", t: "Are INV-3107 and INV-3108 two separate invoices? A. Okafor answers.", c: AMB }
      : b.code === "CONFIRMED_DUPLICATE"
        ? { w: "Answer.", t: "A. Okafor answered that INV-3107 and INV-3108 are the same invoice.", c: REDC }
        : b.code === "PERMISSION_WITHDRAWN"
          ? { w: "Permission.", t: "Permission for the source is withdrawn.", c: REDC }
          : { w: "Problem.", t: PR(b, FL[Z.fn]), c: REDC };
// ---- steps: each gives a new state or a refusal, and a refusal changes nothing
const no = (c) => ({ refused: c }),
  TM = (Z) => (Z.fn === 2 ? "11:05" : "11:20"),
  // a demo condition has no time of its own: it says 'After' the step before it, and a later step with that same time says so too
  AFT = (Z, at) => {
    const l = Z.ev[Z.ev.length - 1];
    return l && l.at.startsWith("After ") && l.at.slice(6) >= at ? l.at : at;
  },
  ev = (Z, at, t, o, g) => ({ Z: Object.assign({}, Z, o, { ev: [...Z.ev, { at: AFT(Z, at), t, g: g || t }] }) });
const closed = (Z) => (Z.del ? "gone" : Z.adm ? "admitted" : "");
const OWN = (Z, w, why) => {
  if (!R.may(PP[w], "own")) return no("NOT_CONTROLLER");
  if (closed(Z)) return no(closed(Z));
  if (Z.own) return no("owned");
  const r = R.own(X(Z), PP[w], why);
  return r.refused
    ? r
    : ev(
        Z,
        "11:05",
        "A. Okafor explained the difference in file 2: " + dot(r.reason),
        { own: { by: w, reason: r.reason, file: r.file, at: AFT(Z, "11:05") } },
        "A. Okafor explained the difference in file 2. The explanation was removed with the file.",
      );
};
const SEND = (Z, w, which) => {
  if (!R.may(PP[w], "send")) return no("NOT_SENDER");
  if (closed(Z)) return no(closed(Z));
  if (Z.wd) return no("PERMISSION_WITHDRAWN");
  if (Z.fn !== 2) return no("sent");
  if (which === "same") return no("same");
  return ev(
    Z,
    "11:15",
    "File 3 from R. Lindqvist, complete at 11:14, was read and agrees with the totals. It names file 2 as the one before.",
    { fn: 3 },
  );
};
const ANSW = (Z, w, v, why) => {
  if (!R.may(PP[w], "answer")) return no("NOT_CONTROLLER");
  if (closed(Z)) return no(closed(Z));
  const r = R.answer(X(Z), PP[w], DUPQ.key, v, why);
  if (r.refused) return r;
  const l = LAST(Z);
  if (l && l.answer === r.answer && l.reason === r.reason) return no("unchanged");
  return ev(
    Z,
    TM(Z),
    "A. Okafor answered about INV-3107 and INV-3108: " + ANW(v) + ". Reason: " + dot(r.reason),
    { ans: [...Z.ans, { key: r.key, by: r.by, answer: r.answer, reason: r.reason }] },
    "A. Okafor answered the question about two lines. The answer and the reason were removed with the file.",
  );
};
const OPEN = (Z, w) =>
  !R.may(PP[w], "admit")
    ? no("NOT_REVIEWER")
    : closed(Z)
      ? no(closed(Z))
      : { Z: Object.assign({}, Z, { seen: { fp: FP[Z.fn], no: Z.fn, q: QK(Z) } }) };
const ADMIT = (Z, w) => {
  if (!R.may(PP[w], "admit")) return no(w === "rl" ? "SELF_REVIEW" : "NOT_REVIEWER");
  if (closed(Z)) return no(closed(Z));
  if (!Z.seen) return no("not_opened");
  const r = R.admit(X(Z), PP[w], Z.seen.fp);
  if (r.refused) return r;
  if (MIS(Z)) return no("CONTENT_MISMATCH");
  return ev(Z, "11:30", "M. Haddad admitted file " + Z.fn + ", fingerprint " + r.fingerprint + ", as DS-081 version 1.", {
    adm: { by: w, fp: r.fingerprint, no: Z.fn, snapshot: r.snapshot },
  });
};
const REMOVE = (Z, w) =>
  !R.may(PP[w], "remove")
    ? no("NOT_REMOVER")
    : closed(Z)
      ? no(closed(Z))
      : ev(Z, TM(Z), PP[w] + " deleted UPL-0118. The content, the parts and the read rows were removed.", { del: { by: w }, seen: null });
const WDRAW = (Z) => {
  const l = Z.ev[Z.ev.length - 1],
    h = l ? l.at.replace("After ", "") : "11:00";
  return ev(
    Z,
    "After " + h,
    "Permission for the source was " +
      (Z.wd ? "given again" : "withdrawn") +
      " under Demo conditions, so no person and no reason are recorded.",
    { wd: !Z.wd },
  ).Z;
};
const WHY = (c, Z, r) =>
  (({
    NOT_CONTROLLER: "Only A. Okafor, the controller, can do this.",
    NOT_SENDER: "Only R. Lindqvist can send a file for this upload.",
    NOT_REVIEWER: "Only M. Haddad can admit this file.",
    SELF_REVIEW: "You sent this file, so M. Haddad must admit it.",
    NOT_REMOVER: "Only R. Lindqvist or A. Okafor can delete this upload.",
    gone: "This upload was deleted.",
    admitted: "This file is already admitted.",
    owned: "The difference in this file is already explained.",
    NO_DIFFERENCE: "This file has no difference.",
    sent: "The corrected file is already here.",
    same: "Refused. This is exactly file 2 again, so it corrects nothing.",
    PERMISSION_WITHDRAWN: "Refused. Permission for the source is withdrawn.",
    unchanged: "This answer and reason are already kept.",
    not_opened: "Open the file first.",
    CONTENT_MISMATCH: "The file, an explanation or an answer has changed since you opened it. Open it again.",
    BLOCKED:
      "Not admitted. " +
      PL(((r && r.blocks) || []).length, "point") +
      " still " +
      (((r && r.blocks) || []).length === 1 ? "blocks" : "block") +
      " this file.",
  })[c] || "This is not possible now.") + " Nothing changed.";
// examples for the state tabs, made with the same steps as the buttons
const DO = (...f) =>
    f.reduce((z, g) => {
      const r = g(z);
      return r.Z || z;
    }, Z0()),
  EXA = DO(
    (z) => SEND(z, "rl", "new"),
    (z) => ANSW(z, "ao", "separate", "Two deliveries on one day, both on our own list"),
  );
const EXS = Object.assign({}, EXA, { seen: { fp: FP[2], no: 2, q: QK(Z0()) } });
// ---- totals of a changed list, and tests
const chg = (f, e, j, v) =>
    R.file(
      f.rows.map((r) => (r[0] === e ? r.map((q, i) => (i === j ? v : q)) : r)),
      f.hidden,
    ),
  drp = (f, e) => R.file(f.rows.filter((r) => r[0] !== e));

const TST = {
  none: () => [FL[3]],
  cent: () => [chg(FL[3], "LN-01", 6, "4,200.01")],
  dec: () => [chg(FL[3], "LN-12", 2, "2026-12-01")],
  neg: () => [chg(FL[3], "LN-07", 6, "-1,500.00")],
  pay: () => [drp(FL[3], "LN-05")],
  pay2: () => [drp(FL[2], "LN-05")],
  comma: () => [R.file(FL[1].rows), R.COMMA],
  ln10: () => [drp(FL[3], "LN-10")],
  form: () => [chg(FL[3], "LN-07", 3, "=1+1")],
  cur: () => [chg(FL[3], "LN-11", 5, "CHF")],
};
const TEST = (k) => {
  const [f, p] = TST[k](),
    ps = R.problems(f, p);
  if (ps.length) {
    const a = ps.filter((x) => x.code === "AMOUNT_INVALID").length;
    return {
      t: "Refused. No totals.",
      l:
        k === "comma"
          ? [
              "G3 would read " +
                U(R.amount("1.250", "USD", p).minor) +
                ", but " +
                a +
                " other amounts could not be read. The format holds for the whole file, never for one cell.",
            ]
          : ps.map((x) => PR(x, f)),
    };
  }
  const n = R.normalize(f),
    r = R.reconcile(n.rows);
  if (!r.exceptions.length)
    return {
      t: "Agrees. No difference is left.",
      l: [
        "Closing cash " +
          U(r.totals.USD.closing_cash) +
          ", customers owe " +
          U(r.totals.USD.closing_receivable) +
          ", " +
          PL(n.rows.length, "row") +
          ".",
      ],
    };
  const w = [];
  if (k === "pay2") w.push("The row count now matches by accident, because LN-08 is one too many. A matching count alone proves nothing.");
  if (k === "ln10") w.push("Northwind\u2019s own list holds both invoices, so that list would have to change too.");
  return {
    t: "Blocked by " + PL(r.exceptions.length, "difference") + " until explained or corrected.",
    l: [...r.exceptions.map((e) => EX(e, n.rows)), ...w],
  };
};
const CN = [
  "Plain list with a split payment",
  "Plain workbook",
  "European numbers and dates",
  "Numbers grouped with spaces",
  "European numbers declared as American",
  "Amount with two meanings",
  "Same invoice twice",
  "Hidden row",
  "Hidden sheet",
  "Formula in a workbook",
  "Formula in a list",
  "Link to another file",
  "Macro",
  "Impossible date",
  "Day and month exchanged",
  "Accounting export with an exact reversal",
  "Reversal for another amount",
  "Paid too much across payments",
  "Payment in another currency",
  "Two currencies kept apart",
  "Currency without cents",
  "Missing row",
  "Unknown currency",
  "Two columns with one name",
  "Signed amounts",
];
const KD = { csv: "List", xlsx: "Workbook", erp: "Accounting export" },
  CK = (o) => (o.refused ? "refused" : o.exceptions.length ? "exceptions" : "accepted");
const COUT = (o) => {
  if (o.refused) return "Refused: " + (RW[o.refused] || "cannot be read") + ".";
  const t =
    Object.keys(o.totals)
      .sort((a, b) => (b === "USD") - (a === "USD"))
      .map((c) =>
        c === "USD" || o.totals[c].closing_cash
          ? "Closing cash " + M(c, o.totals[c].closing_cash) + ", owed " + M(c, o.totals[c].closing_receivable)
          : "owed " + M(c, o.totals[c].closing_receivable),
      )
      .join("; ") + ".";
  return (
    (o.exceptions.length ? "Blocked. " : "Accepted. ") +
    t +
    (o.exceptions.length ? " " + o.exceptions.map((e) => EX(e, null)).join(" ") : "")
  );
};
const CR = R.CASES.map((c, i) => {
    const r = R.runCase(c);
    return {
      i,
      k: CK(r.want),
      a: i + 1 + ". " + CN[i],
      b: KD[c.f],
      c: COUT(r.want),
      d: COUT(r.got),
      col: r.pass ? FGC : REDC,
      pass: r.pass,
    };
  }),
  CC_ = (k) => CR.filter((r) => k === "all" || r.k === k).length;
// an amount typed for a test
const TRY = (t) => {
  const a = R.amount(t, "USD");
  if (!a.refused) return { ok: true, t: "Read as " + U(a.minor) + "." };
  return {
    ok: false,
    t:
      "Refused. " +
      (!t.trim()
        ? "The cell is empty. A missing amount is never read as zero."
        : t !== t.trim()
          ? "There is a space before or after the amount."
          : /^[-\u2212+]/.test(t)
            ? "Amounts have no sign. The type says which way the money goes."
            : a.refused === "AMOUNT_PRECISION"
              ? RDW(t)
              : /^[0-9,]+(\.[0-9]*)?$/.test(t) && t.replace(/[^0-9]/g, "").length > 15
                ? "The number is too large."
                : "This amount does not match the declared number format, for example 1,250.00."),
  };
};
// the checks when the last part has arrived, each run once with a file that fails only this one
const CHK = (() => {
  const Q = R.Q,
    B = "PK\x03\x04test",
    run = (o, b, sent, at, ok_, twin) => {
      const g = Object.assign(
        { tenant: "n", project: "p", subject: "s", format: "xlsx", size: b.length, digest: Q.digest(b), now: 0, to: 60000 },
        o,
      );
      let s = {};
      if (twin) {
        s = Q.part(Q.grant(s, "v", g).s, "v", "n", 1, b, 1).s;
        s = Q.complete(s, "v", "n", 2, true).s;
      }
      s = Q.part(Q.grant(s, "t", g).s, "t", "n", 1, sent, 1).s;
      const r = Q.complete(s, "t", "n", at, ok_);
      return r.refused && r.s.t.state === "receiving" ? r.refused : "";
    };
  return [
    ["Permission to send still runs", run({}, B, B, 60000, true), "GRANT_EXPIRED", "send all parts again."],
    ["Permission for the source is valid", run({}, B, B, 2, false), "PERMISSION_WITHDRAWN", "refused, even if complete."],
    ["All parts, exactly the stated size", run({}, B, B.slice(0, 6), 2, true), "UPLOAD_INCOMPLETE", "send what is missing."],
    ["Same fingerprint as stated", run({}, B, B.slice(0, 7) + "X", 2, true), "CONTENT_MISMATCH", "it is another file."],
    ["Content in the stated format", run({}, "plainlist", "plainlist", 2, true), "FORMAT_MISMATCH", "it is not a workbook."],
    ["File not yet in the project", run({}, B, B, 2, true, true), "DUPLICATE_CONTENT", "the first one counts."],
  ].map(([n, got, want, t]) => ({ n, t: got === want ? t : "This test did not run." }));
})();

const START = () =>
  Object.assign(
    {
      who: "ao",
      Z: Z0(),
      emp: false,
      fi: false,
      mo: false,
      mt: false,
      sh: false,
      shf: 2,
      ca: false,
      li: false,
      ce: "1:3",
      ta: "1.250",
      rs: 25,
      rc: "A",
      tk: "cent",
      cf: "all",
      st: "+1 Storage (demo)",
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
      jp = s.who === "jp",
      shut = jp || s.tab === "denied",
      emp = !jp && s.emp,
      ok = !jp && !s.emp,
      nm = PP[s.who],
      err = s.err || {},
      mg = s.mg || {};
    const st = ST(Z),
      live = !Z.del,
      nx = NEXT(Z),
      bl = live && !Z.adm ? BL(Z) : [],
      ec = EXC(bl).length,
      xp = !!Z.own && Z.fn === 2, // the difference is explained, and still in the totals
      oq = bl.filter((q) => q.code === "QUESTION_OPEN").length,
      od = bl.filter((q) => q.code === "CONFIRMED_DUPLICATE").length,
      cur = FL[Z.fn],
      b2 = R.bridge(FL[2]),
      b3 = R.bridge(FL[3]),
      bC = Z.fn === 3 ? b3 : b2,
      dR = bC.receivable.difference,
      dC = bC.cash.difference,
      f3 = Z.fn === 3;
    const say_ = (at) => (mg.at === at ? mg.t : "");
    const tell = (at, id, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc(id + "1536");
    };
    const bad = (q, t, id) => {
      set({ err: { [q]: t }, mg: {} });
      foc((id || q) + "1536");
    };
    const ed = (q) => (e) => set({ [q]: e.target.value, mg: {}, err: err[q] ? {} : err });
    // the second click of a double click never reaches the button that took the place of the first
    const once = (f) => (e) => {
        if (!e || !(e.detail > 1)) f(e);
      },
      chO = (on, t, go) => ch(on, t, once(go));
    const flip = (q, on, off) => ({
      [q + "O"]: s[q],
      [q + "P"]: s[q] ? "true" : "false",
      [q + "T"]: s[q] ? off : on,
      [q + "F"]: once(() => set({ [q]: !s[q] })),
    });
    // every step goes through here: a refusal changes nothing but its message
    const rec = (at, id, r, logT, msg, o) => {
      if (r.refused) {
        tell(at, id, WHY(r.refused, Z, r));
        return;
      }
      act(nm + " " + logT, Object.assign({ Z: r.Z, err: {}, mg: { at, t: typeof msg === "function" ? msg(r.Z) : msg } }, o || {}));
      foc(id + "1536");
    };
    const ask = (w, t, id) =>
      w === s.who
        ? { no: false, yes: true, t: "", b: "", sw: () => {} }
        : {
            no: true,
            yes: false,
            t,
            b: "Continue as " + PP[w] + " (demo)",
            sw: once(() => {
              set(Object.assign(F0(), { who: w }));
              foc(id + "1536");
            }),
          };
    // ---- decision
    const more = (n) => U(Math.abs(n)) + (n > 0 ? " more" : " less") + " owed by customers than Northwind\u2019s own customer list",
      agr = xp ? "The difference in file 2 is explained" : "File " + Z.fn + " agrees with Northwind\u2019s own totals";
    const hT =
      st === "gone"
        ? "No. UPL-0118 was deleted before it was admitted."
        : st === "in"
          ? "Yes, in this demo. DS-081 version 1 can be selected in PRJ-026."
          : st === "paused"
            ? "No new use. Permission for the source of DS-081 version 1 is withdrawn."
            : st === "ready"
              ? "Not yet. " + agr + ". M. Haddad must check it and admit it."
              : "No. UPL-0118 cannot be used yet. " +
                (ec
                  ? "File " + Z.fn + " shows " + more(dR) + ". "
                  : oq || od
                    ? agr + ", but " + (oq ? "one question is still open. " : "A. Okafor answered that one invoice was listed twice. ")
                    : "") +
                (Z.wd ? "Permission for the source is " + (bl.length > 1 ? "also " : "") + "withdrawn." : "");
    const k1 = st === "in" ? "Yes, in this demo" : st === "paused" ? "Paused" : st === "ready" ? "Not yet" : "No",
      k1s =
        st === "in"
          ? "DS-081 version 1, from file " + Z.adm.no
          : st === "paused"
            ? "DS-081 version 1 is kept, new use has stopped"
            : st === "gone"
              ? "UPL-0118 was deleted"
              : st === "ready"
                ? "The second person decides next"
                : "UPL-0118, file " + Z.fn + ", is kept apart";
    const path = [
      [
        "1. Kept apart",
        st === "gone" ? "Deleted" : Z.adm ? "From " + HM(cur.done) + " to 11:30 UTC" : "Since " + HM(cur.done) + " UTC",
        !Z.del,
      ],
      [
        "2. Totals agree or are explained",
        st === "gone" ? "Not reached" : ec ? "No, " + U(dR) + " too much" : xp ? "Explained, " + U(dR) + " too much" : "Yes, to the cent",
        live && !Z.adm ? !ec : !!Z.adm,
      ],
      [
        "3. Second person",
        Z.adm
          ? "M. Haddad admitted file " + Z.adm.no
          : st === "ready"
            ? "M. Haddad can decide now"
            : st === "gone"
              ? "Not reached"
              : "Waits for " + PL(bl.length, "open point"),
        !!Z.adm,
      ],
      [
        "4. Selectable in PRJ-026",
        st === "in" ? "DS-081 version 1" : st === "paused" ? "New use has stopped" : st === "gone" ? "Not reached" : "Not yet",
        st === "in",
      ],
    ].map(([n, t, y], i, a) => ({ n: n + (y ? " (done)" : ""), t, c: y ? BLU : (i === 0 || a[i - 1][2]) && st !== "gone" ? AMB : GRY }));
    const files = [1, 2, ...(f3 ? [3] : [])].map((n) => {
      const f = FL[n];
      return {
        a: "File " + n + (n === Z.fn ? ", current" : ""),
        b: HM(f.grantFrom) + " to " + HM(f.grantTo),
        c: HM(f.done) + ", " + HM(f.read),
        d: f.rows.length + " rows, " + f.bytes.toLocaleString("en-US") + " bytes",
        e: FP[n],
        f:
          n === 1
            ? "Refused, " + PL(R.problems(f).length, "problem") + ". No totals"
            : n === 2
              ? PL(R.parse(f).exceptions.length, "difference") +
                (Z.own ? ", explained" : "") +
                (f3 ? ", replaced by file 3" : Z.adm ? ", admitted" : "")
              : Z.adm
                ? "Agrees, admitted"
                : "Agrees (simulated)",
        col: n === 1 ? REDC : n === 2 ? AMB : BLU,
      };
    });
    const pv = R.problems(FL[1]),
      hist = [
        { at: "08:30", t: "A. Okafor entered Northwind\u2019s own totals." },
        {
          at: "09:05",
          t:
            "File 1 from R. Lindqvist, complete at 09:04, was read and refused" +
            (live ? " because of " + pv.map((x) => (x.cell ? "cell " + x.cell : "hidden row " + x.row)).join(" and ") : "") +
            ".",
        },
        { at: "10:07", t: "File 2 from R. Lindqvist, complete at 10:06, was read. It does not agree." },
        ...Z.ev.map((e) => ({ at: e.at, t: (Z.del ? e.g : e.t) + " (simulated)" })),
      ];
    // ---- cell
    const [cf, cr] = (!f3 && s.ce[0] === "3" ? "1:3" : s.ce).split(":").map(Number),
      cF = FL[cf],
      cR = cF.rows[cr - 2],
      cP = R.problems(cF).filter((x) => x.row === cr),
      cH = cP.some((x) => x.code === "HIDDEN_CONTENT_REFUSED"),
      cA = R.amount(cR[6], "USD"),
      cRd = R.readings(cR[6], "USD"),
      rf = cf === 1;
    const g1 = R.bridge(chg(FL[3], "LN-02", 6, "1.25")),
      nP = R.bridge(drp(FL[2], "LN-05")),
      cmA = R.problems(R.file(FL[1].rows), R.COMMA).filter((x) => x.code === "AMOUNT_INVALID").length;
    const twin = cF.rows
      .map((r, i) => [r, i + 2])
      .filter(([r, i]) => i !== cr && r[1] === "invoice" && cR[1] === "invoice" && r[3] === cR[3] && r[4] === cR[4])[0];
    const ceV = cH ? "Not read" : cRd.length ? "Refused" : U(cA.minor),
      ceT = cH
        ? "The row is hidden, so the whole file was refused."
        : cRd.length
          ? "Refused. Both meanings are possible, and neither is chosen. So the whole file was refused."
          : twin
            ? "The amount is clear. The same invoice of the same customer is also in G" + twin[1] + " (" + twin[0][0] + ")."
            : "The amount is clear, and this invoice is listed once.";
    const ceX = cH
      ? "Left out silently, it would show closing cash of " +
        U(nP.cash.closing) +
        " instead of " +
        U(nP.cash.own) +
        ", " +
        U(nP.cash.difference) +
        " too high."
      : cRd.length
        ? "Guessing 1.25 would leave the customer balance " +
          U(-g1.receivable.difference) +
          " too low. Declaring a decimal comma for the file would make " +
          cmA +
          " other amounts unreadable."
        : "";
    const CE = [
        ["1:3", "File 1, G3"],
        ["1:6", "File 1, row 6"],
        ["2:5", "File 2, G5"],
        ["2:9", "File 2, G9"],
        ...(f3 ? [["3:5", "File 3, G5"]] : []),
      ],
      cS = cf + ":" + cr;
    const shf = s.shf === 3 && !f3 ? 2 : s.shf,
      sF = FL[shf],
      sP = R.problems(sF),
      rows = sF.rows.map((r, i) => {
        const n = i + 2,
          q = sP.find((x) => x.row === n);
        return {
          a: String(n),
          b: r[0] + ", " + TW(r[1]) + (r[7] ? " of " + r[7] : ""),
          c: r[2],
          d: ND(r[3]) + (r[4] ? ", " + r[4] : ""),
          e: r[6],
          f: q
            ? q.code === "HIDDEN_CONTENT_REFUSED"
              ? "Hidden, refused"
              : "Refused"
            : shf === 1
              ? "Not kept"
              : c2(R.amount(r[6], r[5]).minor),
          col: q ? REDC : FGC,
        };
      });
    // ---- totals
    const tb = (a, b, L) =>
      L.map(([q, n]) => ({
        a: n,
        b: c2(a[q]),
        d: c2(b[q]),
        col: q === "difference" && (f3 ? b : a)[q] ? REDC : q === "difference" ? BLU : FGC,
      }));
    const tc = tb(b2.cash, b3.cash, [
        ["opening", "Opening cash"],
        ["receipts", "Receipts"],
        ["payments", "Payments"],
        ["reversed", "Reversed payment"],
        ["closing", "Closing, by the file"],
        ["own", "Closing, own total"],
        ["difference", "Difference"],
      ]),
      tr = tb(b2.receivable, b3.receivable, [
        ["opening", "Opening balance"],
        ["invoices", "Invoices"],
        ["receipts", "Receipts"],
        ["closing", "Closing, by the file"],
        ["own", "Closing, own total"],
        ["difference", "Difference"],
      ]);
    const su = [
      ["Cash", "cash"],
      ["What customers owe", "receivable"],
    ].map(([a, q]) => {
      const g = (f3 ? b3 : b2)[q],
        o = b2[q];
      return {
        a,
        b: c2(o.closing),
        d: c2(b3[q].closing),
        o: c2(o.own),
        x: f3 ? c2(o.difference) + " \u2192 " + c2(g.difference) : c2(g.difference),
        col: g.difference ? REDC : BLU,
      };
    });
    su.push({
      a: "Rows",
      b: String(b2.rows),
      d: String(b3.rows),
      o: String(b2.ownRows),
      x: f3 ? b2.rows - b2.ownRows + " \u2192 " + (b3.rows - b3.ownRows) : String(b2.rows - b2.ownRows),
      col: bC.rows === bC.ownRows ? BLU : REDC,
    });
    const toT = f3
        ? "Yes. File 3 agrees to the cent. In file 2 customers owed " + U(b2.receivable.difference) + " too much."
        : "Cash agrees. What customers owe is " + U(b2.receivable.difference) + " too high in file 2.",
      toR = f3 ? "" : "File 3 has not been sent, so it has no totals yet. ";
    // ---- difference
    const n2 = R.normalize(FL[2]).rows,
      du = n2.filter((r) => r.type === "invoice" && r.invoice === "INV-3103"),
      dup = du.map((r, i) => ({
        w: "Cell " + r.cell + ", row " + r.row,
        n: r.entry_id + ", " + ND(r.party),
        v: U(r.minor),
        d: r.invoice + ", " + WD(r.date) + (i && f3 ? ". Gone in file 3" : ""),
        c: i ? REDC : GRY,
      }));
    const owA = !Z.own && !f3 && !closed(Z),
      owT =
        f3 && !Z.own
          ? "Not needed. The corrected file has no difference."
          : Z.own
            ? "A. Okafor, 15 Dec 2026, " + Z.own.at.replace("After", "after") + " UTC (simulated). Explanation: " + dot(Z.own.reason)
            : "";
    const sdA = !f3 && !closed(Z) && !Z.wd,
      sdT = f3
        ? "File 3 arrived at " + HM(FL[3].done) + " UTC (simulated). It has " + b3.rows + " rows and agrees."
        : closed(Z)
          ? "Not possible any more. This upload is " + (Z.del ? "deleted." : "admitted.")
          : Z.wd
            ? "Not possible while permission for the source is withdrawn."
            : "A new permission to send would run from " +
              HM(FL[3].grantFrom) +
              " to " +
              HM(FL[3].grantTo) +
              " UTC. The corrected file is new and names file 2. File 2 is never edited." +
              (DUP(Z) ? " As answered below, it would be blocked too." : "");
    const owGo = () => {
      if (s.who === "ao" && owA && !s.ow.trim()) {
        bad("ow", "Write an explanation. It is kept with the file.");
        return;
      }
      rec(
        "D",
        "md",
        OWN(Z, s.who, s.ow),
        "explained the difference (simulated).",
        (z) => "The difference is explained. It stays in the totals and no longer blocks file 2. " + NEXT(z).t,
        { ow: "" },
      );
    };
    const sdGo = () =>
      rec("D", "md", SEND(Z, s.who, s.sp), "sent the corrected file 3 (simulated).", (z) => "File 3 was read and agrees. " + NEXT(z).t, {
        sp: "new",
      });
    // ---- question
    const wq = R.warnings(cur)[0],
      la = LAST(Z),
      quT = !la
        ? "Open. Only A. Okafor may answer."
        : "Answered: " +
          ANW(la.answer) +
          "." +
          (DUP(Z) ? " This blocks file " + Z.fn + (f3 ? "." : " and any corrected file that still has both.") : "");
    const quP =
      (la
        ? "Reason: " +
          dot(la.reason) +
          " The answer belongs to these two exact lines. " +
          (f3 ? "They are the same in files 2 and 3. " : "") +
          "A change to either line would end it. "
        : "") +
      "Same customer, date and amount, but different numbers. " +
      (dR ? "This is not part of the " + U(dR) + " difference." : "All totals agree with both lines in.");
    const two2 = [wq.a, wq.b].map((r) => ({
        w: "Cell " + r.cell + ", " + r.entry_id,
        n: r.invoice,
        v: U(r.minor),
        d: ND(r.party) + ", " + WD(r.date),
        c: GRY,
      })),
      l10 = R.bridge(drp(FL[3], "LN-10"));
    const quX =
      "Without " +
      wq.b.entry_id +
      " customers would owe " +
      U(-l10.receivable.difference) +
      " less than on Northwind\u2019s own list. That list would have to change too, and the proposed rules cannot do that.";
    const arGo = () => {
      if (!s.av && !s.ar && la && mg.at === "Q") {
        foc("mq1536");
        return;
      }
      if (s.who === "ao" && !closed(Z)) {
        if (!s.av) {
          bad("av", "Choose one of the two answers.", "qu");
          return;
        }
        if (!s.ar.trim()) {
          bad("ar", "Give a reason. It is kept with the answer.");
          return;
        }
      }
      rec(
        "Q",
        "mq",
        ANSW(Z, s.who, s.av, s.ar),
        (la ? "changed the answer" : "answered the question") + " about two invoices (simulated).",
        (z) =>
          (s.av === "separate" ? "The question is closed. No total changed. " : "The answer is kept. It blocks the file. ") + NEXT(z).t,
        { av: "", ar: "" },
      );
    };
    // ---- second person
    const mi = MIS(Z),
      misT =
        mi === "file"
          ? "You opened file " +
            Z.seen.no +
            " (fingerprint " +
            Z.seen.fp +
            "). File " +
            Z.fn +
            " has replaced it. Nothing was admitted. Open file " +
            Z.fn +
            " before you decide."
          : mi === "answer"
            ? "A. Okafor added an explanation or an answer after you opened the file. Nothing was admitted. Open it again before you decide."
            : "";
    const adT = Z.adm
      ? "M. Haddad admitted file " + Z.adm.no + " at 11:30 UTC (simulated)."
      : st === "ready"
        ? "File " + Z.fn + " is ready for M. Haddad."
        : "Nobody can admit file " + Z.fn + " yet. " + PL(bl.length, "point") + (bl.length === 1 ? " blocks it." : " block it.");
    const adP = Z.adm
      ? "The admission covers exactly this content. Any other file needs a new check."
      : "R. Lindqvist sent the file, so they cannot admit it. A. Okafor stands for the totals, the explanation and the answer, so they cannot either. M. Haddad admits exactly the content they opened.";
    const opY = !!Z.seen && !mi,
      opD = kv([
        ["File", String(Z.fn) + ", " + PL(cur.rows.length, "row")],
        ["Fingerprint", FP[Z.fn]],
        ["Closing cash", U(bC.cash.closing) + (dC ? ", does not agree" : ", agrees")],
        [
          "Customers owe",
          U(bC.receivable.closing) + (dR ? ", " + U(dR) + " too high" + (xp ? ", explained" : ", not explained") : ", agrees"),
        ],
        ...(xp ? [["Explanation", dot(Z.own.reason)]] : []),
        ["Question", la ? ANC(la.answer) + ". " + dot(la.reason) : "Open"],
      ]);
    const opGo = () =>
      rec(
        "M",
        "ad",
        OPEN(Z, s.who),
        "opened file " + Z.fn + " to check it.",
        "File " + Z.fn + " is open. " + (st === "ready" ? "You can admit it." : "It cannot be admitted yet."),
      );
    const adGo = () =>
      rec(
        "M",
        Z.adm ? "ad" : "mm",
        ADMIT(Z, s.who),
        "admitted file " + Z.fn + " as DS-081 version 1 (simulated).",
        "DS-081 version 1 is now selectable in PRJ-026. Nobody outside was told.",
      );
    // ---- interrupted, twice, deleted
    const rs = R.resume(s.rs),
      mn = 580 + s.rs,
      rh = String(Math.floor(mn / 60)).padStart(2, "0") + ":" + String(mn % 60).padStart(2, "0"),
      rc = R.race(s.rc),
      rm = R.removeQueued();
    const rsT = rs.refused ? "Refused. The permission to send ended at 10:40." : "Works. The upload is completed once.",
      rsP = rs.refused
        ? PL(rs.kept, "part") + " kept. A new permission is needed, and all three parts must be sent again."
        : PL(rs.reused, "part") +
          " reused, " +
          rs.sent +
          " sent. Completing it before part 3 came was refused: a part was missing. Sending part 1 again, or completing twice, changes nothing.";
    const mayD = ["rl", "ao"].includes(s.who),
      dlA = !closed(Z);
    const dlGo = () =>
      rec("X", "hd", REMOVE(Z, s.who), "deleted UPL-0118 (simulated).", "", {
        dc: false,
        st: s.st === "+1 Storage (demo)" ? "+1 Example (demo)" : s.st,
        av: "",
        ar: "",
        ow: "",
        mg: {},
      });
    const tk = TEST(s.tk),
      pass = CR.filter((r) => r.pass).length,
      cL = CR.filter((r) => s.cf === "all" || r.k === s.cf),
      CFW = { all: "All", accepted: "Accepted", exceptions: "Blocked, not explained", refused: "Refused" };
    const so = R.safeText(s.st),
      bt = s.st ? R.badText(s.st) : null,
      ty = TRY(s.ta);
    const neu = shut || jp,
      lim = kv([
        ["File size", "At most 2,000,000 bytes, in up to 64 parts of 256,000 bytes"],
        ["Rows", "At most 5,000 on one visible sheet"],
        ["Who sees it", "R. Lindqvist, A. Okafor and M. Haddad. Nobody outside. The raw file has no download"],
        ["Legal entity", "Northwind Field Services Ltd (demo)"],
        ["Payroll", "One total, without names"],
        ["Storage place", "Not decided, see #1520"],
        ["Keeping time", "The life of the project plus 90 days, or until a deletion request. Decided by the owner on 23 Dec 2026 (#1257), not built, not reviewed by counsel"],
        ["Deleting", "Removes the content, the parts and the read rows. This history stays"],
      ]);

    const tie = kv([
      ["For", "Northwind Analytics (demo), PRJ-026"],
      ["Sender", "R. Lindqvist, nobody else"],
      ["Purpose", "Reconciling the November 2026 ledger"],
      ["Format", "Workbook"],
      ["Size", live ? cur.bytes.toLocaleString("en-US") + " bytes, exactly" : "Removed with the file"],
      ["Fingerprint", live ? FP[Z.fn] : "Removed with the file"],
      ["Time", (live ? HM(cur.grantFrom) + " to " + HM(cur.grantTo) + " UTC, never" : "At most") + (live ? " over" : "") + " 60 minutes"],
    ]);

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
        flip("mo", "Show every line from opening to closing", "Hide every line from opening to closing"),
        flip("fi", "Show the files, history, limits and privacy", "Hide the files, history, limits and privacy"),
        flip("sh", "Show the whole sheet and try an amount", "Hide the whole sheet and the test"),
        flip("mt", "Test other changes and names", "Hide the other tests"),
        flip("ca", "Show the 25 cases", "Hide the 25 cases"),
        flip("li", "Show where this page goes further", "Hide where this page goes further"),
        {
          wfF: once(() => set({ wf: !s.wf })),
          is: jp ? m((q) => q === "primary") : base.is,
          ok,
          shut: jp,
          emp,
          live,
          gone: !live,
          su,
          hdP: !neu && s.tab !== "loading",
          crumb: neu ? "/workspace/datasets" : "/data to /workspace/datasets (proposed, neither page can do this today)",
          h1T: neu
            ? "Datasets"
            : s.emp || s.tab === "empty"
              ? "Uploads in PRJ-026, Receivables Intake Trial (demo)"
              : "Upload UPL-0118: ledger for November 2026",
          h1P:
            (neu || s.emp || s.tab === "empty" ? "" : "For PRJ-026, Receivables Intake Trial (demo). Sent by R. Lindqvist. ") +
            "The demo clock is 15 Dec 2026, 11:00 UTC. All data is fictional.",
          k1,
          k1s,
          k2: live ? U(dR) : "Removed",
          k2s: !live
            ? "The totals went with the file"
            : dR
              ? "Customer balance, file " + Z.fn + " shows " + (dR > 0 ? "more" : "less") + (xp ? ", explained" : ", not explained")
              : "File " + Z.fn + " agrees to the cent",
          k3: live ? (dC ? U(bC.cash.closing) : "Agrees") : "Removed",
          k3s: live ? U(bC.cash.closing) + " in file " + Z.fn + " and at the bank" : "The totals went with the file",
          k4: live ? String(bl.length) : "None",
          k4s: !live
            ? "Nothing is waiting"
            : bl.length
              ? [
                  ec ? PL(ec, "difference") + (ec > 1 ? " with one cause" : "") : "",
                  oq ? PL(oq, "question") : "",
                  od ? PL(od, "answer that blocks", "answers that block") : "",
                  Z.wd ? "permission withdrawn" : "",
                ]
                  .filter(Boolean)
                  .join(", ")
              : Z.adm
                ? "The file is admitted"
                : "Only the second person is left",
          hT,
          hP: nx.t,
          path,
          wtS: st === "gone" ? "Deleted" : Z.adm ? "Admitted" : "Cannot be used",
          wtT: st === "gone" ? "Nothing is waiting" : Z.adm ? "Nothing is waiting" : "UPL-0118, file " + Z.fn + (f3 ? " (simulated)" : ""),
          wtD: kv(
            st === "gone"
              ? [["UPL-0118", "Deleted by " + PP[Z.del.by] + " (simulated)"]]
              : Z.adm
                ? [
                    [
                      "UPL-0118",
                      "File " +
                        Z.adm.no +
                        " was admitted. " +
                        (Z.adm.no === 2 ? "File 1 stays refused" : "File 1 stays refused, and file 3 replaced file 2"),
                    ],
                  ]
                : [
                    ["Sent by", "R. Lindqvist, complete at " + HM(cur.done) + " UTC"],
                    ["Holds", PL(cur.rows.length, "row") + ", " + cur.bytes.toLocaleString("en-US") + " bytes, 1 to 30 Nov 2026"],
                    [
                      "Before it",
                      f3 ? "File 1 refused, file 2 does not agree" : "File 1 was refused: hidden row 6 and an unclear amount in G3",
                    ],
                  ],
          ),
          acS: st === "in" ? "Selectable" : st === "paused" ? "On hold" : "Empty",
          acT: Z.adm ? "DS-081 version 1" : "Nothing is accepted yet",
          acP:
            st === "in"
              ? "Any other file still needs its own check."
              : st === "paused"
                ? "It is kept, but nobody can start new work with it until permission for the source is given again."
                : "No run can use the waiting file. " +
                  (st === "gone"
                    ? "It was deleted, so DS-081 was not made."
                    : "Once file " +
                      Z.fn +
                      (f3 || xp ? "" : " is explained or a corrected file is sent, and one of them") +
                      " is admitted, it becomes DS-081 version 1."),
          acI: !!Z.adm,
          acD: Z.adm
            ? kv([
                ["Snapshot", Z.adm.snapshot],
                ["From", "UPL-0118, file " + Z.adm.no],
                ["Admitted by", "M. Haddad, 11:30 UTC (simulated)"],
                ["Fingerprint", Z.adm.fp],
                ...(xp ? [["Difference kept", U(dR) + " too much, explained by A. Okafor"]] : []),
              ])
            : [],
          blY: bl.length > 0,
          blH: "What still blocks file " + Z.fn + ": " + PL(bl.length, "point"),
          bls: bl.map((q) => BW(q, Z)),
          files,
          hist,
          lim,
          inT:
            "File 1 was refused as a whole: " +
            pv.map((x) => (x.cell ? "cell " + x.cell + " can be read in two ways" : "row " + x.row + " is hidden")).join(", and ") +
            ".",
          cells: CE.map(([q, t]) => chO(cS === q, t, () => set({ ce: q }))),
          ceN: "file " + cf + ", cell G" + cr,
          ceW: cR[6],
          ceD: kv([
            ["Sheet, row", "Ledger, row " + cr + (cH ? ", hidden" : "")],
            ["Entry", cR[0] + ", " + TW(cR[1])],
            ["Party", ND(cR[3]) + (cR[4] ? ", " + cR[4] : "")],
            ["Date as written", cR[2]],
            ["Date as read", rf ? "Not kept, the file was refused" : WD(cR[2]) + ", Europe/London"],
            ["Reading rule", "Version 1, proposed"],
          ]),
          ce2: cRd.length > 0 && !cH,
          ceR: cRd.map((x) => ({ t: x.as === "decimal" ? "If the point marks decimals" : "If the point marks thousands", v: U(x.minor) })),
          ce1: cH || !cRd.length,
          ceV,
          ceC: cH || cRd.length ? REDC : FGC,
          ceT,
          ceX,
          ta: s.ta,
          setTa: (e) => set({ ta: e.target.value }),
          taT: ty.t,
          taC: ty.ok ? BLU : REDC,
          shs: [1, 2, ...(f3 ? [3] : [])].map((n) => chO(shf === n, "File " + n, () => set({ shf: n }))),
          shN: String(shf),
          rows,
          f3Y: f3,
          f3N: !f3,
          tc,
          tr,
          toT,
          toR,
          diH:
            f3 || Z.own
              ? "How was the " + U(b2.receivable.difference) + " settled?"
              : "Why does " + U(b2.receivable.difference) + " block, and what ends that?",
          diT: f3
            ? "By a corrected file. File 3 no longer has " + du[1].entry_id + ", and no difference is left."
            : Z.own
              ? "By an explanation. The difference stays in file 2, and it no longer blocks."
              : "One invoice is listed twice, and nobody has explained it yet. An explanation or a corrected file ends the block.",
          dfB: !f3 && !Z.own,
          dup,
          duT:
            "This explains all " +
            PL(R.parse(FL[2]).exceptions.length, "difference") +
            ": one repeated line. Cash is right, because the invoice is not paid yet.",
          owD: !!Z.own || f3,
          owT,
          owA,
          aO: ask("ao", "A. Okafor, the controller, explains a difference.", "ow"),
          ow: s.ow,
          setOw: ed("ow"),
          owGo: once(owGo),
          owM: nx.k === "own",
          owL: nx.k !== "own",
          sdA,
          sdT,
          aS: ask("rl", "R. Lindqvist sends the files for this upload.", "sd"),
          sps: [
            ["new", "The corrected list, without LN-08"],
            ["same", "File 2 again, unchanged"],
          ].map(([q, t]) => chO(s.sp === q, t, () => set({ sp: q, mg: {}, err: {} }))),
          sdGo: once(sdGo),
          mD: say_("D"),
          quT,
          quP,
          two2,
          quX,
          quA: !closed(Z),
          aQ: ask("ao", "Only A. Okafor may answer." + (la ? " The answer can be changed until the file is admitted." : ""), "qu"),
          avs: [
            ["separate", "Two separate invoices"],
            ["duplicate", "The same invoice twice"],
          ].map(([q, t]) => chO(s.av === q, t, () => set({ av: q, mg: {}, err: {} }))),
          ar: s.ar,
          setAr: ed("ar"),
          arB: (la ? "Change" : "Save") + " the answer (simulated)",
          arGo: once(arGo),
          arM: ["ans", "fix"].includes(nx.k),
          arL: !["ans", "fix"].includes(nx.k),
          mQ: say_("Q"),
          adT,
          adP,
          misT: s.who === "mh" ? misT : "",
          adA: !closed(Z),
          aM: ask("mh", "Only M. Haddad can admit it.", "ad"),
          fno: String(Z.fn),
          opY,
          opD,
          opB: !opY,
          opM: st === "ready",
          opL: st !== "ready",
          adB: opY,
          adM: st === "ready",
          adL: st !== "ready",
          opGo: once(opGo),
          adGo: once(adGo),
          adD: !!Z.adm,
          adR: Z.adm
            ? kv([
                [
                  "Now selectable",
                  st === "paused"
                    ? "No. Permission for the source is withdrawn"
                    : "DS-081 version 1, snapshot " + Z.adm.snapshot + ", in PRJ-026",
                ],
                ["Fingerprint", Z.adm.fp],
                ...(xp ? [["Explanation covered", dot(Z.own.reason)]] : []),
                ["Answer covered", ANC(la.answer) + ". " + dot(la.reason)],
              ])
            : [],
          mM: say_("M"),
          rwN: live ? "This ledger has " + cur.rows.length + " rows." : "",
          err,
          rs: String(s.rs),
          setRs: (e) => {
            const v = Math.round(Number(e.target.value));
            if (v >= 3 && v <= 75) set({ rs: v });
          },
          rsL: "Part 3 is sent at " + rh + " UTC",
          rsV: rh + " UTC, " + PL(s.rs, "minute") + " after the start",
          rsT,
          rsP,
          rsC: rs.refused ? REDC : BLU,
          rcs: ["A", "B"].map((w) => chO(s.rc === w, "Window " + w + " first", () => set({ rc: w }))),
          rcT:
            rc.secondResult === "DUPLICATE_CONTENT"
              ? "Window " + rc.first + " is taken in. Window " + rc.second + " is refused: this exact file is already here."
              : "",
          rcP: "After a second person admits it, " + PL(rc.selectable.length, "file is", "files are") + " selectable, not two.",
          rmT: "It is not read and cannot be admitted. " + (rm.selectable.length ? "" : "Nothing becomes selectable."),
          rmP:
            "If it is deleted while being read, the result is thrown away." +
            (rm.sentAgain === "queued" ? " The same file may be sent again later, as a new upload." : ""),
          dlA,
          aD: mayD ? { no: false, yes: true } : ask("rl", "R. Lindqvist or A. Okafor can delete UPL-0118 before it is admitted.", "rm"),
          dcN: !s.dc,
          dcY: s.dc,
          dcT: "This deletes all files of UPL-0118 and what was read from them. It cannot be undone, except with Reset demo.",
          dcGo: once(() => {
            set({ dc: true, mg: {} });
            foc("rm1536");
          }),
          dcNo: once(() => {
            set({ dc: false, mg: {} });
            foc("rm1536");
          }),
          dlGo: once(dlGo),
          dlN: !dlA,
          dlT: Z.del
            ? "UPL-0118 is deleted. Reset demo brings the example back."
            : "UPL-0118 is admitted, so it can no longer be deleted here.",
          mX: say_("X"),
          tie,
          chk: CHK,
          tk: s.tk,
          setTk: (e) => set({ tk: e.target.value }),
          tkT: tk.t,
          tks: tk.l.map((t) => ({ t, c: GRY })),
          so0: live ? "+1 Storage (demo)" : "+1 Example (demo)",
          so1: R.safeText(live ? "+1 Storage (demo)" : "+1 Example (demo)"),
          csT: pass + " of " + CR.length + " test cases come out as written down beforehand.",
          csP:
            CC_("accepted") +
            " are accepted, " +
            CC_("exceptions") +
            " are blocked by a difference that nobody has explained and " +
            CC_("refused") +
            " are refused.",
          cfs: Object.keys(CFW).map((q) => chO(s.cf === q, CFW[q] + " (" + CC_(q) + ")", () => set({ cf: q }))),
          caC: PL(cL.length, "case") + " shown of " + CR.length,
          cases: cL,
          st: s.st,
          setSt: (e) => set({ st: e.target.value }),
          stO: so === "" ? "(empty)" : so,
          stT: !s.st.trim()
            ? "Empty text stays empty."
            : bt === "FORMULA_REFUSED"
              ? "On the way in, this text is refused as a formula."
              : bt
                ? "On the way in, this text is refused."
                : (so !== s.st ? "An apostrophe is added." : "It stays as it is.") +
                  (so !== s.st && /^\s*-[0-9.,]+$/.test(s.st)
                    ? " A negative number becomes text this way, so numbers must be written as numbers."
                    : ""),
          wd: Z.wd, // the second click of a double click on "Reset demo" may land on this box or its text: it changes nothing
          wdTwo: (e) => {
            if (e && e.detail > 1) e.preventDefault();
          },
          setWd: (e) =>
            e && e.nativeEvent && e.nativeEvent.detail > 1
              ? undefined
              : act(
                  Z.wd
                    ? "Demo condition: permission for the source was given again."
                    : "Demo condition: permission for the source was withdrawn.",
                  { Z: WDRAW(Z), mg: {}, err: {} },
                ),
          reset: once(() => {
            set(Object.assign({ wf: false }, START()));
            foc("hd1536");
          }),
          emGo: once(() => {
            set({ emp: false });
            foc("hd1536");
          }),
          who: s.who,
          setWho: (e) => {
            if (e.target.value === s.who) return;
            const d = e.target.getRootNode();
            set(Object.assign(F0(), { who: e.target.value }));
            if (s.tab !== "primary")
              setTimeout(() => {
                const q = d.querySelector("[data-state-button][aria-pressed=true]");
                if (q) q.focus();
              }, 80);
          },
          back: {
            next: this.back({ who: "mh", Z: EXA }, "ad1536"),
            empty: this.back({ emp: true }, "em1536"),
            denied: this.back({ who: "jp" }, "dn1536"),
            stale: this.back({ who: "mh", Z: EXS }, "mis1536"),
            rec: this.back({ who: "rl", rs: 25 }, "rs1536"),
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
