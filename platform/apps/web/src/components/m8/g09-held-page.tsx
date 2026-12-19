import Link from "next/link";
import { Shell } from "./shell";
import { boardScreen, boardHref, type ScreenKey, type BoardState } from "@/lib/m8/g09-decisions";
import { BoardActions, BoardStateNotice, BoardTableView, BoardTiles, DemoStateLinks, HeldDecision } from "./g09-board";
import { FocusHeadingOnMount } from "./g09-client";
import { SessionReadMarks } from "./g09-held-live";

/**
 * G09 gated decision concept (S08, S09, S10, S13, S14 groups): the held function as a decision panel with its
 * owner, prerequisites and options. Nothing on the page collects, awards, pays, invests, certifies or admits anyone.
 */
export function G09HeldPage({ screen: key, path, state, active, crumbs, children, omitMainTable = false, omitTiles = false }: {
  screen: ScreenKey; path: string; state: string | null; active: string; crumbs: string[]; children?: React.ReactNode;
  /** When the children already render the main fixture table as a working component. */
  omitMainTable?: boolean;
  /** When the children render the tiles themselves with live values. */
  omitTiles?: boolean;
}) {
  const screen = boardScreen(key);
  const chosen: BoardState = screen.states.find((s) => s.key === state) ?? screen.states[0];
  const rows = chosen.rows ?? screen.rows ?? [];
  return (
    <Shell active={active} crumbs={crumbs}>
      <FocusHeadingOnMount id="g09-h1" />
      <div className="ph">
        <div>
          <h1 id="g09-h1" tabIndex={-1}>{screen.h1}</h1>
          <p>{screen.lede}</p>
        </div>
      </div>
      <p className="xs mu" data-testid="g09-context">
        <span className="chip ol">{screen.chip}</span> {screen.ctx} · all records are fictional demo fixtures
      </p>
      <BoardStateNotice state={chosen} demo={chosen.key !== screen.states[0].key} testId="g09-state" />
      {screen.kv && !omitTiles && (
        <BoardTiles
          label={`${screen.h1} at a glance`}
          // "Your read marks" is the reader's own session count, never the board's example figure.
          tiles={(chosen.kv ?? screen.kv).map(([k, v]): [string, React.ReactNode] => (k === "Your read marks" ? [k, <SessionReadMarks key={k} />] : [k, v]))}
        />
      )}
      {children}
      {screen.cards && (
        <section className="col" aria-labelledby="g09-cards">
          <h2 className="b" id="g09-cards">{screen.cardsTitle}</h2>
          <div className="g3">
            {screen.cards.map((card) => (
              <article className="card col" key={card.title}>
                <h3 className="b sm">{card.title}</h3>
                <span className={`chip ${card.tone === "off" ? "ol" : "ok"}`} style={{ alignSelf: "flex-start" }}>{card.tag}</span>
                <dl className="kvs sm">
                  {card.rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}
                </dl>
                {card.act && card.to ? (
                  <Link className="btn wrap" style={{ minHeight: 44 }} href={boardHref(card.ctx?.includes("paper bot") ? "brief-bot" : card.to)}>{card.act}</Link>
                ) : (
                  <p className="sm mu">{card.off}</p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
      {screen.cols && !omitMainTable && (
        <BoardTableView id="g09-main" testId="g09-main-table" table={{ title: screen.tableLabel ?? "", cols: screen.cols, rows }} />
      )}
      {(screen.tables ?? []).map((t, i) => <BoardTableView key={t.title} id={`g09-t${i}`} table={t} />)}
      {screen.gate && <HeldDecision gate={screen.gate} id="g09-gate" />}
      <DemoStateLinks title="States on this screen" path={path} states={screen.states} current={state} />
      {screen.actions && <BoardActions actions={screen.actions} />}
    </Shell>
  );
}
