"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { demoState, stateOf, type BoardChart, type BoardRow, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import {
  GRANTS, LEDGER_AS_OF, coverage, dayText, isoFromDayText, lastUseInPeriod, percent1, periodUsage, validatePeriod, type Period,
} from "@/lib/m8/marketplace-board";
import {
  BoardActions, BoardCards, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTable, BoardTiles,
  ExactValuesChart, boardStyles,
} from "./g07-board";

const LIVE = ["recorded", "zero", "notshared", "record", "report"];
const DATASETS = [
  { value: "DS-0131@1", label: "Billing export · DS-0131 · SNP-0031" },
  { value: "DS-0129@1", label: "Bank statement · DS-0129 · SNP-0029 (not shared)" },
];

const href = (dataset: string, p: Period) =>
  `/data/adoption?dataset=${encodeURIComponent(dataset)}&from=${encodeURIComponent(p.from)}&to=${encodeURIComponent(p.to)}`;
/** The statement for the same dataset version and period (G07-S11 keeps both). */
const statementHref = (p: Period) =>
  `/data/statements?provider=PRV-0007&dataset=DS-0131@1&from=${encodeURIComponent(p.from)}&to=${encodeURIComponent(p.to)}`;

/**
 * G07-S10 · Adoption and coverage. A provider view of one dataset version and period. The usage
 * ledger, grants and usage record are G03/G07 design fixtures: no usage ledger exists yet, so
 * every number here is a labelled demo fixture computed in the page.
 */
export function ProviderAdoption({ screen, defs, requested, initial }: {
  screen: BoardScreen; defs: readonly Definition[]; requested: string; initial: { dataset: string; from: string; to: string };
}) {
  const [dataset, setDataset] = useState(DATASETS.some((d) => d.value === initial.dataset) ? initial.dataset : "DS-0131@1");
  const [draft, setDraft] = useState<Period>({ from: initial.from, to: initial.to });
  const [period, setPeriod] = useState<Period>(validatePeriod(draft) ? { from: "2026-12-02", to: "2026-12-10" } : draft);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"period" | "record" | "report">("period");
  const [announce, setAnnounce] = useState("");
  const fromInput = useRef<HTMLInputElement>(null);
  const here = href("DS-0131@1", { from: "2026-12-02", to: "2026-12-10" });
  const demo = demoState(screen, requested, LIVE);
  const offline = demo?.key === "offline";
  const noData = demo && ["noprovider", "denied"].includes(demo.key);
  const ledgerDown = demo?.key === "unavailable";
  const usage = periodUsage(period, demo?.key === "missing" ? ["2026-12-07"] : []);
  const notShared = dataset === "DS-0129@1";
  const liveKey = view !== "period" ? view : notShared ? "notshared" : usage.total === 0 ? "zero" : "recorded";
  const base = stateOf(screen, liveKey);
  const periodText = `${dayText(period.from)} to ${dayText(period.to)}`;
  const liveState = liveKey === "recorded" ? {
    ...base,
    title: `${usage.total} permitted uses of SNP-0031 are recorded for ${periodText}`,
    text: `${usage.grantsUsed} of ${GRANTS.length} active grants were used (${GRANTS.map((g) => usage.byGrant[g.id]).join(" + ")}). ${usage.refused.length} ${usage.refused.length === 1 ? "request was" : "requests were"} refused and counted separately from uses. Two runs of MDL-0007 v1.3, RUN-2291 and RUN-2292, are bound to this exact version. The browser-local run LOCAL-RUN-88b1fd41 read nothing from the dataset and is not counted. Demo fixture: no usage ledger is connected.`,
  } : liveKey === "zero" ? {
    ...base,
    title: `No use was recorded from ${periodText}`,
    text: `Period ${periodText}: the usage ledger fixture holds 0 permitted uses for all three grants. This is a real zero.${usage.refused.length ? ` ${usage.refused.map((r) => r.id).join(", ")} was refused, which is not a use.` : ""}`,
  } : liveKey === "report" ? {
    ...base,
    title: "Report builder: this dataset version and period are not pinned yet",
    text: `The report builder at /reports does not yet accept a dataset version and period as its source, so nothing is pinned: it opens without DS-0131 SNP-0031 or ${periodText}. Choose the source there by hand, or use the exact values on this page. Nothing is sent or scheduled from here.`,
  } : base;

  function apply(event: FormEvent) {
    event.preventDefault();
    if (offline) return;
    const problem = validatePeriod(draft);
    setError(problem);
    if (problem) { fromInput.current?.focus(); return; }
    setPeriod(draft);
    setView("period");
    const next = periodUsage(draft);
    setAnnounce(dataset === "DS-0129@1" ? "Bank statement SNP-0029: not shared" : `${next.total} permitted uses, ${dayText(draft.from)} to ${dayText(draft.to)}`);
    window.history.replaceState(window.history.state, "", href(dataset, draft));
  }

  function showPeriod(p: Period) {
    setDataset("DS-0131@1");
    setDraft(p);
    setPeriod(p);
    setView("period");
    window.history.replaceState(window.history.state, "", href("DS-0131@1", p));
  }

  const count = (n: number) => (ledgerDown ? "Unavailable" : usage.atLeast ? `At least ${n}` : String(n));
  const kv = demo?.kv ?? (notShared ? stateOf(screen, "notshared").kv! : [
    ["Permitted uses in the period", usage.total === 0 ? "0 · the ledger answered" : String(usage.total)],
    ["Grants used", `${usage.grantsUsed} of ${GRANTS.length} (${percent1(usage.grantsUsed, GRANTS.length)})`],
    ["Refused requests", `${usage.refused.length}${usage.refused.length ? ` · ${usage.refused.map((r) => r.id).join(", ")}` : ""}`],
    ["Results that used this version", "2 · RUN-2291, RUN-2292"],
    ["Months covered in the version", `${coverage().present} of ${coverage().months} (${coverage().share})`],
    ["Earnings", "Unavailable · payments not implemented"],
  ]);

  const grantCards = GRANTS.map((g) => {
    const n = usage.byGrant[g.id];
    const revoked = demo?.key === "revoked" && g.id === "GRT-0046";
    return {
      title: `${g.id} · ${g.method}`,
      tag: revoked ? "Revoked · 0 uses" : ledgerDown ? "Unavailable" : n > 0 ? `Used · ${count(n)}` : "Zero",
      tone: revoked ? "warn" : n > 0 ? "ok" : "info",
      rows: [
        ["Recipient", g.recipient],
        ["Permitted uses", ledgerDown ? "Unavailable" : n === 0 ? "0 · the ledger answered" : count(n)],
        ["Share of permitted uses", ledgerDown || usage.atLeast ? "Unavailable · needs the full total" : percent1(n, usage.total)],
        ["Last use (UTC)", ledgerDown ? "Unavailable" : lastUseInPeriod(g.id, period, usage.missingDays) ?? (usage.atLeast ? "No use on the days returned" : "No use in this period")],
      ] as const,
    };
  });

  const ds131: BoardRow = [
    "Billing export · DS-0131 · SNP-0031", "Internal analysis · POL-0131 v1", "3 (1 unused)",
    ledgerDown ? "Unavailable" : usage.atLeast ? `At least ${usage.total} · ${usage.missingDays.map((d) => dayText(d).replace(" 2026", "")).join(", ")} missing` : String(usage.total),
    ledgerDown ? "Unavailable" : String(usage.refused.length),
    "PRJ-014 · MDL-0007 v1.3 · RUN-2291, RUN-2292", "Unavailable · none recorded for this version",
    ledgerDown ? "Unavailable · ledger did not answer" : usage.total === 0 ? "Zero · the ledger answered" : "Recorded",
    { act: "Open statement", to: "statement", href: statementHref(period) },
  ];
  const rows = demo?.rows && demo.key !== "missing" && demo.key !== "unavailable" ? demo.rows
    : notShared ? (stateOf(screen, "notshared").rows ?? []) : [ds131, ...(screen.rows ?? []).slice(1)];

  const chart: BoardChart = {
    title: `Permitted uses per day, ${periodText} (UTC)${usage.missingDays.length ? ` · ${usage.missingDays.map((d) => dayText(d).replace(" 2026", "")).join(", ")} missing` : ""}`,
    unit: "permitted uses", period: "Day", decimals: 0,
    labels: usage.days.map((d) => dayText(d.day).replace(" 2026", "")),
    series: [
      { name: "Direct read · GRT-0044 (SNP-0031)", values: usage.days.map((d) => d["GRT-0044"]) },
      { name: "Aggregate outputs · GRT-0045 (SNP-0031)", values: usage.days.map((d) => d["GRT-0045"]) },
    ],
    note: `${usage.atLeast ? "At least " : ""}${usage.byGrant["GRT-0044"]} direct reads and ${usage.byGrant["GRT-0045"]} aggregate requests, ${usage.total} in all (daily totals ${usage.days.map((d) => d.total ?? "missing").join(", ")}). A 0 is a recorded zero; a missing day reads “missing”, never 0. GRT-0046 had no use. Bank statement SNP-0029 is not charted because it has never been shared. The last day is counted up to 13:40 UTC.`,
  };
  // Recent activity comes from the usage ledger: shown only for the chosen period, and not at all while the ledger is down.
  const activity = screen.tables?.[1] && {
    ...screen.tables[1],
    rows: screen.tables[1].rows.filter((row) => {
      const day = isoFromDayText(String(row[0]));
      return !day || (day >= period.from && day <= period.to);
    }),
  };
  const showChart = !notShared && view === "period" && !(demo?.noChart);

  return (
    <div className="col">
      <BoardNav current="adoption" />
      <BoardHeading screen={screen} ctx={demo?.ctxHere ?? `Provider PRV-0007 Northwind Finance Operations (demo) · ${notShared ? "DS-0129 Bank statement · SNP-0029 · not shared" : "DS-0131 Billing export · SNP-0031 · POL-0131 v1"} · ${periodText} (UTC) · as of ${LEDGER_AS_OF}`}
        chips={<span className="chip ol">{demo?.identity ?? screen.identity}</span>} />
      {demo ? <BoardStateBanner state={demo} demo here={here} live={LIVE} /> : (
        <BoardStateBanner state={liveState} demo={false}
          action={liveKey === "recorded" ? <Link className="btn p" href={statementHref(period)}>Open the statement</Link>
            : liveKey === "zero" || liveKey === "notshared" ? <button type="button" className="btn p" onClick={() => showPeriod({ from: "2026-12-02", to: "2026-12-10" })}>{base.cta}</button>
              : liveKey === "report" ? <><button type="button" className="btn p" onClick={() => setView("period")}>Back to adoption</button><Link className="btn" href="/reports">Open the report builder (no source pinned)</Link></>
                : <button type="button" className="btn p" onClick={() => setView("period")}>Back to the period</button>} />
      )}
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      {!noData && (
        <form className="card col" onSubmit={apply} aria-label="Dataset and period">
          <div className="market-filter-grid">
            <label className={boardStyles.field} htmlFor="adoption-dataset">Dataset version
              <select id="adoption-dataset" className="btn" value={dataset} disabled={offline} aria-describedby={offline ? "adoption-offline" : undefined}
                onChange={(e) => setDataset(e.target.value)}>
                {DATASETS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </label>
            <label className={boardStyles.field} htmlFor="adoption-from">Period from (UTC)
              <input id="adoption-from" ref={fromInput} type="date" className="btn" min="2026-12-02" max="2026-12-10" value={draft.from} disabled={offline}
                aria-invalid={!!error} aria-describedby={error ? "adoption-period-error" : offline ? "adoption-offline" : undefined}
                onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
            </label>
            <label className={boardStyles.field} htmlFor="adoption-to">Period to (UTC)
              <input id="adoption-to" type="date" className="btn" min="2026-12-02" max="2026-12-10" value={draft.to} disabled={offline}
                aria-invalid={!!error} aria-describedby={error ? "adoption-period-error" : offline ? "adoption-offline" : undefined}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
            </label>
          </div>
          {error && <p id="adoption-period-error" className={boardStyles.fieldError} role="alert">{error}</p>}
          {offline && <p id="adoption-offline" className="xs mu">You are offline</p>}
          <button type="submit" className={`btn ${boardStyles.full}`} disabled={offline}>Apply</button>
        </form>
      )}
      {!demo?.noKv && <BoardTiles kv={kv} />}
      {!noData && !notShared && !demo?.noCards && view === "period" && (
        <BoardCards title={`Adoption by grant · DS-0131 SNP-0031 · ${periodText}`} cards={grantCards} />
      )}
      {view === "record" && <BoardCards cards={stateOf(screen, "record").cards ?? []} />}
      {!demo?.noRows && <BoardTable label={screen.tableLabel ?? "Datasets"} cols={screen.cols ?? []} rows={rows} minW={screen.minW} testId="adoption-datasets" />}
      {!noData && screen.tables?.[0] && <BoardTable label={screen.tables[0].title} cols={screen.tables[0].cols} rows={screen.tables[0].rows} minW={screen.tables[0].minW} />}
      {!noData && !ledgerDown && activity && (
        <section aria-labelledby="adoption-activity" className="col" style={{ gap: 8 }}>
          <h2 id="adoption-activity" className="b sm">{activity.title}</h2>
          <div className="tw" role="region" aria-label={activity.title} tabIndex={0}>
            <table className={`tbl sm ${boardStyles.wrapTable}`} style={{ minWidth: 760 }}>
              <thead><tr>{activity.cols.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr></thead>
              <tbody>{activity.rows.length === 0 && <tr><td colSpan={activity.cols.length + 1}>No activity in {periodText}.</td></tr>}{activity.rows.map((row) => (
                <tr key={String(row[0]) + String(row[3])}>
                  {row.map((cell, i) => (i === 0 ? <th key={i} scope="row">{String(cell)}</th> : <td key={i}>{String(cell)}</td>))}
                  <td>{String(row[3]).includes("USE-0131-0020") && (
                    <button type="button" className="btn s" disabled={offline} onClick={() => setView("record")}>
                      Open record<span className="sr-only">, {String(row[0])}, GRT-0044</span>
                    </button>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
      {showChart && !ledgerDown && !noData && <ExactValuesChart chart={chart} testId="adoption-chart" />}
      {!noData && (
        <div className={boardStyles.actions}>
          <button type="button" className="btn" onClick={() => setView("report")}>Generate report</button>
        </div>
      )}
      <BoardActions actions={(screen.actions ?? []).filter(([, to]) => to !== "adoption")} hrefs={{ statement: statementHref(period) }} />
      <BoardStateIndex screen={screen} live={LIVE} here={here} current={demo?.key ?? liveKey} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
