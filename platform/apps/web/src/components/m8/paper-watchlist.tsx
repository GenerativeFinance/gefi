"use client";
// G04-S02 · Watchlist. A working list in React state: add (validated against the demo instrument list), remove with
// undo, and search. Prices come from the frozen snapshot on every render, never from the list. Nothing is stored,
// sent or ordered; the list lasts while this tab is open.
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BoardScreen } from "@/lib/m8/paper-portfolio-board";
import { countMessage, hrefFor } from "@/lib/m8/paper-portfolio-board";
import {
  EXAMPLE_WATCHLIST, addToWatchlist, matchesWatch, removeFromWatchlist, undoRemove, watchCounts, watchRow, type WatchEntry,
} from "@/lib/m8/paper-portfolio-tools";
import { PaperBoardScreen, useBoardState, type BoardNavItem } from "./paper-board-screen";
import styles from "./paper-board.module.css";

type Prices = "read" | "loading" | "unavailable";
type Removed = { entry: WatchEntry; index: number } | null;

function setup(state: string): { list: WatchEntry[]; prices: Prices; sym: string; removed: Removed; marked: string | null; error: string | null } {
  const base = { list: [...EXAMPLE_WATCHLIST], prices: "read" as Prices, sym: "", removed: null as Removed, marked: null as string | null, error: null as string | null };
  switch (state) {
    case "empty": return { ...base, list: [] };
    case "saved": return { ...base, list: [{ symbol: "VEA", note: "Candidate for an international sleeve" }, ...EXAMPLE_WATCHLIST] };
    case "unknown": return { ...base, sym: "VAE", error: "“VAE” is not in the supported instrument list. Nothing was added and no look-alike symbol was substituted." };
    case "duplicate": return { ...base, sym: "NVDA", marked: "NVDA" };
    case "noprices": return { ...base, prices: "unavailable" };
    case "loading": return { ...base, prices: "loading" };
    case "removed": { const r = removeFromWatchlist(EXAMPLE_WATCHLIST, "SCHD"); return { ...base, list: r.list, removed: r.removed }; }
    default: return base;
  }
}

export function PaperWatchlist({ screen, initialState, nav }: { screen: BoardScreen; initialState: string; nav: BoardNavItem[] }) {
  const [key, setKey] = useBoardState(screen, initialState, "state", next => changeState(next));
  const first = setup(initialState);
  const [list, setList] = useState<WatchEntry[]>(first.list);
  const [prices, setPrices] = useState<Prices>(first.prices);
  const [sym, setSym] = useState(first.sym);
  const [note, setNote] = useState("");
  const [removed, setRemoved] = useState<Removed>(first.removed);
  const [marked, setMarked] = useState<string | null>(first.marked);
  const [error, setError] = useState<{ field: "sym" | "note"; text: string } | null>(first.error ? { field: "sym", text: first.error } : null);
  const [status, setStatus] = useState("");
  const [alert, setAlert] = useState("");
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<string | null>(null);
  const symRef = useRef<HTMLInputElement>(null), noteRef = useRef<HTMLInputElement>(null), undoRef = useRef<HTMLButtonElement>(null), searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  useEffect(() => {
    if (!focus) return;
    if (focus === "sym") symRef.current?.focus(); else if (focus === "note") noteRef.current?.focus(); else if (focus === "undo") undoRef.current?.focus();
    else tableRef.current?.querySelector<HTMLElement>(`[data-symbol="${focus}"]`)?.focus();
    setFocus(null);
  }, [focus]);

  function changeState(next: string) {
    const s = setup(next);
    setKey(next); setList(s.list); setPrices(s.prices); setSym(s.sym); setNote(""); setRemoved(s.removed); setMarked(s.marked);
    setError(s.error ? { field: "sym", text: s.error } : null); setStatus(""); setAlert(""); setQuery("");
  }
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = addToWatchlist(list, sym, note);
    setMarked(null); setAlert(""); setStatus("");
    if (!result.ok) {
      if (result.reason === "invalid") { setError({ field: result.field, text: result.message }); setStatus("Fix the highlighted fields. Nothing was saved."); setFocus(result.field); }
      else if (result.reason === "unknown") { setError({ field: "sym", text: result.message }); setAlert(result.message); setFocus("sym"); }
      else { setError(null); setMarked(result.symbol); setAlert(result.message); setQuery(""); setFocus(result.symbol); }
      return;
    }
    setError(null); setList(result.list); setSym(""); setNote(""); setRemoved(null); setQuery("");
    setStatus(`${result.symbol} kept in this browser tab. Nothing was sent, and no order or alert was created.`);
    setFocus(result.symbol);
  }
  function remove(symbol: string) {
    const r = removeFromWatchlist(list, symbol);
    setList(r.list); setRemoved(r.removed); setMarked(null);
    setStatus(`${symbol} removed. Undo available. Nothing was sold and PF-01 did not change.`);
    setFocus("undo");
  }
  function undo() {
    if (!removed) return;
    setList(undoRemove(list, removed)); setStatus(`${removed.entry.symbol} is back on your watchlist with its note.`);
    setFocus(removed.entry.symbol); setRemoved(null);
  }

  const shown = list.filter(e => matchesWatch(e, query));
  const counts = watchCounts(list);
  const kv: [string, string][] = list.length === 0 ? [["Symbols saved", "0"], ["Kept", "In this browser tab only · not stored, not shared"]] : [
    ["Symbols saved", String(counts.total)],
    ["Priced at Nov 30, 2026 close", prices === "read" ? String(counts.priced) : prices === "loading" ? "Loading" : "Unavailable — snapshot not read"],
    ["No price / stale / unsupported", prices === "read" ? `${counts.missing} / ${counts.stale} / ${counts.unsupported}` : prices === "loading" ? "Loading" : "Not calculated"],
    ["Kept", "In this browser tab only · not stored, not shared"],
  ];

  const table = <section className="col" aria-label="Watchlist symbols">
    <div className={styles.search}>
      <label>Find a symbol or name<input ref={searchRef} className="btn" type="search" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === "Escape") setQuery(""); }} /></label>
      <button type="button" className="btn s" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>Clear filter</button>
      <p className="sm mu" role="status" aria-live="polite">{countMessage(shown.length, list.length, "symbols", query)}</p>
    </div>
    {list.length === 0 ? <p className="sm">No symbols saved yet. Add one below; nothing is added for you. Suggestions from PF-01: VTI, MSFT, AAPL, NVDA, BND, GOOGL.</p>
      : <div className="tw" role="region" aria-label="Your watchlist, prices at the frozen snapshot" tabIndex={0}>
        <table ref={tableRef} className="tbl" style={{ minWidth: 880 }}>
          <caption className={styles.sr}>Your watchlist, prices at the frozen snapshot</caption>
          <thead><tr>{["Symbol", "In PF-01", "Last price USD", "Price time", "Change since 31 Oct 2026 close", "Status", "Actions"].map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{shown.map(e => {
            const r = watchRow(e.symbol, prices);
            const heldRow = r.inPf !== "Not held";
            return <tr key={e.symbol} className={marked === e.symbol ? "sel" : undefined}>
              <th scope="row" tabIndex={-1} data-symbol={e.symbol} style={{ whiteSpace: "normal" }}>{e.symbol} · {r.name}{e.note && <span className="xs mu"><br />{e.note}</span>}</th>
              <td>{r.inPf}</td><td className="num">{r.last}</td><td>{prices === "read" ? r.time : r.last === "Loading" ? "Loading" : "—"}</td><td className="num">{r.change}</td>
              <td style={{ whiteSpace: "normal" }}>{prices === "unavailable" ? "Snapshot not read" : prices === "loading" ? "Loading" : r.status}{marked === e.symbol ? " · Already saved" : ""}</td>
              <td><div className={styles.rowActs}>
                {heldRow && <Link className={`btn s ${styles.rowAct}`} href={hrefFor("journal", undefined, `showing ${e.symbol} entries`)}>Transactions for {e.symbol}</Link>}
                <button type="button" className={`btn s ${styles.rowAct}`} onClick={() => remove(e.symbol)}>Remove {e.symbol} from watchlist</button>
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    {list.length > 0 && shown.length === 0 && <p className="sm">No symbol matches “{query}”.</p>}
    {removed && <p className="sm row wrap" style={{ gap: 8 }}>{removed.entry.symbol} removed from this list only.
      <button ref={undoRef} type="button" className={`btn s ${styles.rowAct}`} onClick={undo}>Undo (put {removed.entry.symbol} back)</button></p>}
  </section>;

  const form = <section className="card col" aria-labelledby="wl-add-h">
    <h2 className="b" id="wl-add-h">Add symbol to watchlist</h2>
    <form className={styles.form} noValidate onSubmit={add}>
      <label htmlFor="wl-sym">Symbol to add</label>
      <input ref={symRef} id="wl-sym" className="btn" value={sym} aria-invalid={error?.field === "sym"} aria-describedby="wl-sym-h" autoComplete="off"
        onChange={e => { setSym(e.target.value); setError(null); }} />
      <p id="wl-sym-h" className={`xs ${error?.field === "sym" ? styles.err : "mu"}`}>{error?.field === "sym" ? error.text : "Enter a symbol of 1 to 5 letters with no spaces or digits, for example VEA."}</p>
      <label htmlFor="wl-note">Why you are watching it (optional, kept with the entry)</label>
      <input ref={noteRef} id="wl-note" className="btn" value={note} aria-invalid={error?.field === "note"} aria-describedby="wl-note-h"
        onChange={e => { setNote(e.target.value); setError(null); }} />
      <p id="wl-note-h" className={`xs ${error?.field === "note" ? styles.err : "mu"}`}>{error?.field === "note" ? error.text : "Keep the note to 80 characters or fewer, or leave it empty."}</p>
      <div className={styles.actions}><button type="submit" className="btn p">Add symbol to watchlist</button></div>
      <p className="xs mu">Adding a symbol does not buy it, does not subscribe to anything and does not set an alert. In this build the list is not stored: it is kept in this tab until you leave or reload.</p>
    </form>
    <p role="status" aria-live="polite" className="sm">{status}</p>
    <p role="alert" className={`sm ${styles.err}`}>{alert}</p>
  </section>;

  return <PaperBoardScreen screen={screen} screenKey="watchlist" stateKey={key} onStateChange={changeState} nav={nav} kv={kv}
    tableSlot={<>{table}{form}</>} formSlot={null}
    afterStatus={["saved", "returned", "storage"].includes(key) ? <p className="sm call wa">Designed behaviour, shown as a labelled example: this build keeps the list in this tab only. Browser or account storage for watchlists is not built, so a reload starts from the example list.</p> : undefined} />;
}
