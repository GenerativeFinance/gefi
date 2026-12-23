"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { demoState, g07Href, stateOf, type BoardChart, type BoardRow, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import {
  GRANTS, LEDGER_AS_OF, LEDGER_AS_OF_DAY, UNAVAILABLE_PAID, UNAVAILABLE_RATE, dayText, illustration, money2, periodUsage, reconciliation,
  statementCsv, statementKind, type Period,
} from "@/lib/m8/marketplace-board";
import {
  BoardActions, BoardCards, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTable, BoardTiles,
  ExactValuesChart, boardStyles,
} from "./g07-board";

const LIVE = ["unavailable", "nostatement", "zero", "accrued", "paid"];
const STATEMENT_PERIOD_ERROR = "Choose an end on or after the start, and no later than 10 Dec 2026";
const METHOD: Record<string, string> = { "GRT-0044": "direct read", "GRT-0045": "aggregate outputs", "GRT-0046": "aggregate outputs" };

const href = (p: Period) =>
  `/data/statements?provider=PRV-0007&dataset=DS-0131@1&from=${encodeURIComponent(p.from)}&to=${encodeURIComponent(p.to)}`;
const validIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/**
 * G07-S11 · Usage and revenue statement. Usage is counted from the demo usage fixture; every
 * amount reads "Unavailable" because no agreement, price or payout service exists. The 0.50 USD
 * illustration is labelled as such and is never presented as a statement.
 */
export function ProviderStatement({ screen, defs, requested, initial }: {
  screen: BoardScreen; defs: readonly Definition[]; requested: string; initial: Period;
}) {
  const startPeriod = validIso(initial.from) && validIso(initial.to) && initial.from <= initial.to && initial.to <= LEDGER_AS_OF_DAY
    ? initial : { from: "2026-12-02", to: "2026-12-10" };
  const [draft, setDraft] = useState<Period>(startPeriod);
  const [period, setPeriod] = useState<Period>(startPeriod);
  const [error, setError] = useState<string | null>(null);
  const [explain, setExplain] = useState<"zero" | "accrued" | "paid" | null>(null);
  const [announce, setAnnounce] = useState("");
  const fromInput = useRef<HTMLInputElement>(null);
  const here = href({ from: "2026-12-02", to: "2026-12-10" });
  const demo = demoState(screen, requested, LIVE);
  const missing = demo?.key === "missing" ? ["2026-12-07"] : [];
  const kind = statementKind(period, missing);
  const usage = periodUsage(period, missing);
  const offline = demo?.key === "offline";
  const noLedger = demo?.key === "noledger";
  const denied = demo?.key === "denied";
  const liveKey = explain ?? (kind === "none" ? "nostatement" : "unavailable");
  const base = stateOf(screen, liveKey);
  const periodText = `${dayText(period.from)} to ${dayText(period.to)}`;
  const liveState = liveKey === "unavailable"
    ? { ...base, text: `${usage.total} permitted uses are counted for ${periodText} (demo usage fixture). No commercial agreement or approved price exists for DS-0131 and no payout service is connected, so Rate, Accrued and Paid read “Unavailable” with the reason on every line. They do not read 0.00: zero would claim that a rate was applied and gave nothing.` }
    : liveKey === "nostatement" ? { ...base, title: `No statement exists for ${periodText}` } : base;
  const exportOff = offline || noLedger || denied || kind !== "open";
  const exportReason = offline ? "Export is off while offline." : kind === "incomplete" ? "Export is off: the statement is incomplete (a day is missing)."
    : kind === "none" ? "There is no statement to export for this period." : noLedger ? "Export is off: the usage ledger did not answer." : denied ? "You may not read this statement." : "";

  function apply(event: FormEvent) {
    event.preventDefault();
    if (offline) return;
    if (!validIso(draft.from) || !validIso(draft.to) || draft.to < draft.from || draft.to > LEDGER_AS_OF_DAY) {
      setError(STATEMENT_PERIOD_ERROR);
      fromInput.current?.focus();
      return;
    }
    setError(null);
    setPeriod(draft);
    setExplain(null);
    const nextKind = statementKind(draft);
    setAnnounce(nextKind === "none"
      ? `Statement for ${dayText(draft.from)} to ${dayText(draft.to)}: no statement`
      : `Statement for ${dayText(draft.from)} to ${dayText(draft.to)}: open, usage only, amounts unavailable`);
    window.history.replaceState(window.history.state, "", href(draft));
  }

  function exportStatement() {
    if (exportOff) return;
    const file = statementCsv(period, usage);
    const url = URL.createObjectURL(new Blob([file.body], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
    setAnnounce(`Saved ${file.name} on this device. Nothing was sent.`);
  }

  const usageCell = (n: number) => (noLedger ? "Unavailable · the usage ledger did not answer" : usage.atLeast ? `At least ${n} permitted uses · ${usage.missingDays.map(dayText).join(", ")} missing` : n === 0 ? "0 permitted uses (zero)" : `${n} permitted uses`);
  const lines: BoardRow[] = [
    ...GRANTS.map(({ id }) => [
      `${id} · ${METHOD[id]}`, "DS-0131 · SNP-0031", "POL-0131 v1 · internal analysis · no commercial agreement", usageCell(usage.byGrant[id]),
      UNAVAILABLE_RATE, usage.byGrant[id] === 0 && !noLedger ? "Unavailable (no rate to multiply; not 0.00)" : "Unavailable", UNAVAILABLE_PAID,
      noLedger ? "Usage unavailable" : usage.byGrant[id] > 0 ? "Usage recorded · not priced" : "Active grant · unused",
    ]),
    ["No line", "DS-0129 · SNP-0029", "Rights unknown · no grant can exist", "Not shared (not zero)", "Not applicable", "Not applicable", "Not applicable", "Not shared"],
    ["Total", "1 dataset version with usage", "No agreement", noLedger ? "Unavailable" : usage.atLeast ? `At least ${usage.total} permitted uses` : `${usage.total} permitted uses`,
      "Unavailable", "Unavailable", "Unavailable", kind === "incomplete" ? "Incomplete · 1 day missing" : `Open · as of ${LEDGER_AS_OF}`],
  ];

  const ill = illustration(usage);
  const rec = reconciliation(usage);
  const cards = [
    {
      title: "Illustration only · 0.50 USD per permitted use · 20% platform fee", tag: "Not an approved price", tone: "off",
      rows: [
        ...ill.lines.map((l) => [`${l.grant} · ${METHOD[l.grant]}`, `${l.uses} × 0.50 = ${money2(l.gross)} gross − ${money2(l.fee)} fee = ${money2(l.net)} net · paid 0.00 · outstanding ${money2(l.outstanding)}`] as const),
        [`Total (${ill.lines.length} lines)`, `${ill.total.uses} uses · ${money2(ill.total.gross)} gross − ${money2(ill.total.fee)} fee = ${money2(ill.total.net)} net · paid 0.00 · outstanding ${money2(ill.total.outstanding)}`] as const,
      ],
      off: "Paid 0.00 in the illustration means a payout service answered with no payout. Today no payout service exists, so the statement above says “Unavailable”.",
    },
    screen.cards?.[1],
    {
      title: `Reconciliation with the usage ledger, ${periodText}`, tag: rec.complete ? `Difference ${rec.difference}` : "Incomplete", tone: rec.complete ? "ok" : "warn",
      rows: [
        ["Recorded events", `${rec.events} in the ledger = ${rec.permitted} permitted uses + ${rec.refused} refused requests`],
        ["Refused requests (never billable)", `${rec.refused}${usage.refused.length ? ` · ${usage.refused.map((r) => r.id).join(", ")}` : ""} · 0 statement lines`],
        ["Permitted uses", `Ledger ${rec.permitted} · statement ${rec.lines.join(" + ")} = ${rec.statement} · difference ${rec.difference}`],
        ["Days with a ledger answer", `${usage.days.length - usage.missingDays.length} of ${usage.days.length}${rec.complete ? " · complete to date" : " · incomplete"}`],
        ["Amounts", "Not held by the ledger; unavailable on the statement until a rate exists"],
      ] as const,
    },
  ].filter(Boolean) as NonNullable<BoardScreen["cards"]>;

  const chart: BoardChart = {
    ...screen.chart!,
    labels: ill.lines.map((l) => l.grant),
    series: [{ name: "Net accrued, illustrative (USD)", values: ill.lines.map((l) => l.net / 100) }],
    note: `Illustration only. ${ill.lines.map((l) => `${l.grant} would accrue ${money2(l.net)} USD`).join(", ")}; together ${money2(ill.total.net)} USD. A 0.00 here is a real zero under the illustrative rate. None of these amounts exists today: with no approved price the statement shows “Unavailable”.`,
  };
  const showBody = !denied && kind !== "none";

  return (
    <div className="col">
      <BoardNav current="statement" />
      <BoardHeading screen={screen} ctx={demo?.ctxHere ?? `Provider PRV-0007 Northwind Finance Operations (demo) · DS-0131 Billing export · SNP-0031 · ${periodText} (UTC) · ${kind === "none" ? "no statement" : "open period"} · USD · as of ${LEDGER_AS_OF}`}
        chips={<span className="chip ol">{demo?.identity ?? screen.identity}</span>} />
      {demo ? <BoardStateBanner state={demo} demo here={here} live={LIVE} /> : (
        <BoardStateBanner state={liveState} demo={false}
          action={explain ? (
            <>
              <button type="button" className="btn p" onClick={() => setExplain(null)}>Back to today’s statement</button>
              {explain === "paid" && <Link className="btn" href={g07Href("billing", "paid")}>Open the held decision</Link>}
            </>
          ) : kind === "none" ? (
            <button type="button" className="btn p" onClick={() => { const p = { from: "2026-12-02", to: "2026-12-10" }; setDraft(p); setPeriod(p); window.history.replaceState(window.history.state, "", href(p)); }}>Show Dec 2026 to date</button>
          ) : <Link className="btn p" href={g07Href("billing")}>What must be decided first</Link>} />
      )}
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      {!denied && (
        <form className="card col" onSubmit={apply} aria-label="Provider, dataset and period">
          <div className="market-filter-grid">
            <label className={boardStyles.field} htmlFor="statement-dataset">Provider and dataset
              <select id="statement-dataset" className="btn" disabled={offline} defaultValue="PRV-0007|DS-0131@1">
                <option value="PRV-0007|DS-0131@1">PRV-0007 · DS-0131 Billing export · SNP-0031</option>
              </select>
            </label>
            <label className={boardStyles.field} htmlFor="statement-from">Period from (UTC)
              <input id="statement-from" ref={fromInput} type="date" className="btn" max="2026-12-10" value={draft.from} disabled={offline}
                aria-invalid={!!error} aria-describedby={error ? "statement-period-error" : undefined}
                onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
            </label>
            <label className={boardStyles.field} htmlFor="statement-to">Period to (UTC)
              <input id="statement-to" type="date" className="btn" max="2026-12-10" value={draft.to} disabled={offline}
                aria-invalid={!!error} aria-describedby={error ? "statement-period-error" : undefined}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
            </label>
          </div>
          {error && <p id="statement-period-error" className={boardStyles.fieldError} role="alert">{error}</p>}
          <button type="submit" className={`btn ${boardStyles.full}`} disabled={offline}>Apply</button>
        </form>
      )}
      {!demo?.noKv && <BoardTiles kv={demo?.kv ?? (kind === "none" ? [
        ["Period", periodText], ["Statement", "None · nothing could be used"], ["Permitted uses", "Not applicable · DS-0131 registered 2 Dec 2026"], ["Amounts", "Not applicable"],
      ] : [
        ["Period", `${periodText} · open, to date`],
        ["Permitted uses", String(usage.total)],
        ["Agreement and price", "None · unavailable"],
        ["Accrued", "Unavailable (not 0.00)"],
        ["Paid", UNAVAILABLE_PAID],
        ["Statement state", "Usage only · not final"],
      ])} />}
      {showBody && !demo?.noRows && (
        <BoardTable label={`${screen.tableLabel} · ${periodText}`} cols={screen.cols ?? []} rows={demo?.key === "zero" || demo?.key === "accrued" ? demo.rows ?? lines : lines} minW="1100px" testId="statement-lines" />
      )}
      {showBody && !noLedger && (
        <div role="group" aria-label="Explain the words on a statement" className={boardStyles.actions}>
          <button type="button" className="btn s" aria-pressed={explain === "zero"} onClick={() => setExplain("zero")}>What a real zero is</button>
          <button type="button" className="btn s" aria-pressed={explain === "accrued"} onClick={() => setExplain("accrued")}>What “accrued” would be</button>
          <button type="button" className="btn s" aria-pressed={explain === "paid"} onClick={() => setExplain("paid")}>Why nothing reads “paid”</button>
        </div>
      )}
      {showBody && !demo?.noCards && <BoardCards title={screen.cardsTitle} cards={cards} />}
      {!denied && screen.tables?.map((t) => <BoardTable key={t.title} label={t.title} cols={t.cols} rows={t.rows} minW={t.minW} />)}
      {showBody && !demo?.noChart && <ExactValuesChart chart={chart} testId="statement-chart" />}
      {!denied && (
        <div className={boardStyles.actions}>
          <button type="button" className="btn" aria-disabled={exportOff || undefined} aria-describedby={exportOff ? "statement-export-reason" : undefined}
            onClick={exportStatement} data-testid="statement-export">Export this statement</button>
          <span id="statement-export-reason" className="xs mu">{exportOff ? exportReason : "Saves a CSV of exactly this period on this device; the file name says “usage only · not final · demo”."}</span>
        </div>
      )}
      <BoardActions actions={screen.actions ?? []} hrefs={{ adoption: `/data/adoption?dataset=DS-0131@1&from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}` }} />
      <BoardStateIndex screen={screen} live={LIVE} here={here} current={demo?.key ?? liveKey} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
