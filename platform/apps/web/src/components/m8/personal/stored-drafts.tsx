"use client";

// My workspace (#1256): drafts of a private report kept in My workspace. A draft is a record of choices (the saved
// run version it cites and the parts of the report), so this panel saves and reopens choices and nothing else: no
// figure, no title and no text is sent. It appears only after the service returned the list of drafts in a form this
// page could read. On a deployment that keeps no drafts the list is refused, this panel shows nothing and sends no
// write, and the report step stays exactly as it is without it. A draft is called saved only for a record the
// service returned. Owner's answers of 25 Dec 2026, which counsel has not reviewed: reports are stored for
// "Only you" only (answer 4), and a report for a project audience stays unavailable (answer 7).
import { useCallback, useEffect, useState } from "react";
import { partNames, reopenChoices, type Reopened, type Selection } from "@/lib/m8/personal-report";
import {
  FILE_BLOCKS, STORED_DRAFT_TEXT, draftProblem, draftState, draftsUnread, heldDraft, keepChecks, listDrafts, readStoredFile, reopenDraft, saveDraft, savedDraftLabel, savedMessage, withDraft, type StoredDraft,
} from "@/lib/m8/personal-stored-report";
import { SAVE_UNSURE, saveProblem, savedAtText, type Fetcher, type Refusal, type RunVersionView } from "@/lib/m8/personal-workspace";
import css from "./personal.module.css";

type Message = { bad: boolean; text: string };
type Choices = Extract<Reopened, { ok: true }>;
type Runs = readonly Pick<RunVersionView, "displayId">[];

export type StoredDrafts = {
  /** True only once the service returned the list of drafts and this page could read it. */
  on: boolean;
  /** True when the list could not be read, so drafts may be stored that this page does not know of. */
  unread: boolean;
  /** The latest version of each stored draft, as the service returned it. */
  list: StoredDraft[];
  /** The draft this page saved or reopened last. A save can continue it as its next version. */
  open: StoredDraft | null;
  busy: boolean;
  /** True from a lost answer until a save is confirmed: that draft may have been stored. */
  unsure: boolean;
  message: Message | null;
  /** The words for what is chosen now: the saved label only while a stored draft holds exactly these choices. */
  state: (selection: Selection | null) => { saved: boolean; text: string };
  save: (choice: Selection, continued: StoredDraft | null) => void;
  reopen: (draft: StoredDraft, runs: Runs, select: (choices: Choices) => void) => void;
  /** Keeps the person's four checks with this stored version. */
  check: (draft: StoredDraft) => void;
  /** Downloads the service's file of this stored version. */
  file: (draft: StoredDraft) => void;
};

/** The stored drafts of the signed-in person, read once when the report step opens. */
export function useStoredDrafts(asks: Fetcher, onRefusal: (refusal: Refusal, said?: string) => void): StoredDrafts {
  const [list, setList] = useState<StoredDraft[] | null>(null);
  const [unread, setUnread] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [unsure, setUnsure] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void listDrafts(controller.signal, asks).then((outcome) => {
      if (controller.signal.aborted) return;
      if (outcome.kind === "signed_out" || outcome.kind === "changed") return onRefusal(outcome);
      // Anything but a list this page could read leaves the report step without drafts: nothing is offered and nothing is sent.
      if (outcome.kind === "ok") setList(outcome.data.reports);
      else setUnread(draftsUnread(outcome));
    });
    return () => controller.abort();
  }, [asks, onRefusal]);

  const save = useCallback((choice: Selection, continued: StoredDraft | null) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    void saveDraft(choice, continued ? { reportId: continued.displayId, basedOn: continued.version } : null, undefined, asks).then((outcome) => {
      setBusy(false);
      if (outcome.kind === "signed_out" || outcome.kind === "changed") return onRefusal(outcome, unsure ? SAVE_UNSURE : "The draft was not saved.");
      if (outcome.kind !== "ok") {
        setMessage({ bad: true, text: saveProblem(draftProblem("save", outcome), unsure) });
        if (outcome.kind === "unconfirmed") setUnsure(true);
        return;
      }
      setUnsure(false);
      setList((before) => (before ? withDraft(before, outcome.data, "first") : before));
      setOpenId(outcome.data.displayId);
      setMessage({ bad: false, text: savedMessage(outcome) });
    });
  }, [asks, busy, unsure, onRefusal]);

  const reopen = useCallback((draft: StoredDraft, runs: Runs, select: (choices: Choices) => void) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    // The draft is read again now, so what is selected is what the service holds at this moment.
    void reopenDraft(draft.displayId, runs, undefined, asks).then((result) => {
      setBusy(false);
      if (result.kind === "signed_out" || result.kind === "changed") return onRefusal(result);
      const latest = result.latest;
      if (latest) setList((before) => (before ? withDraft(before, latest, "same") : before));
      if (result.kind !== "ok") return setMessage({ bad: true, text: result.text });
      setOpenId(result.latest.displayId);
      select(result.choices);
      setMessage({ bad: false, text: result.text });
    });
  }, [asks, busy, onRefusal]);

  const check = useCallback((draft: StoredDraft) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    void keepChecks(draft, undefined, asks).then((outcome) => {
      setBusy(false);
      if (outcome.kind === "signed_out" || outcome.kind === "changed") return onRefusal(outcome, "Your checks were not kept.");
      if (outcome.kind !== "ok") return setMessage({ bad: true, text: draftProblem("save", outcome) });
      setList((before) => (before ? withDraft(before, outcome.data, "same") : before));
      setMessage({ bad: false, text: `Your checks are kept with ${outcome.data.displayId} v${outcome.data.version}. They are not an independent review.` });
    });
  }, [asks, busy, onRefusal]);

  const file = useCallback((draft: StoredDraft) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    void readStoredFile(draft, asks).then((outcome) => {
      setBusy(false);
      if (outcome.kind === "signed_out" || outcome.kind === "changed") return onRefusal(outcome, "Nothing was downloaded.");
      if (outcome.kind !== "ok") return setMessage({ bad: true, text: "reason" in outcome ? outcome.reason : "The service did not find this draft in your workspace. Nothing was downloaded." });
      const url = URL.createObjectURL(new Blob([outcome.bytes], { type: "application/json" })), link = document.createElement("a");
      link.href = url;
      link.download = outcome.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({ bad: false, text: `Download started: ${outcome.name}. The service calculated it from the saved run. SHA-256 ${outcome.sha256}` });
    });
  }, [asks, busy, onRefusal]);

  const drafts = list ?? [];
  return {
    on: list !== null,
    unread,
    list: drafts,
    open: drafts.find((draft) => draft.displayId === openId) ?? null,
    busy,
    unsure,
    message,
    state: (selection) => draftState(drafts, selection, unsure),
    save,
    reopen,
    check,
    file,
  };
}

type PanelProps = {
  drafts: StoredDrafts;
  /** What is chosen in the report step now, or null until a run and a version are chosen. */
  selection: Selection | null;
  /** The service's list of saved runs. A draft is reopened only for a run this list holds. */
  runs: Runs;
  onSelect: (choices: Choices) => void;
  /** Why the four checks cannot be kept yet, or null once the previewed report has every check ticked. */
  unchecked: string | null;
};

export function StoredDraftsPanel({ drafts, selection, runs, onSelect, unchecked }: PanelProps) {
  if (!drafts.on) return null;
  const held = heldDraft(drafts.list, selection);
  const open = drafts.open;
  return (
    <section className={css.panel} aria-labelledby="personal-report-drafts-h" data-testid="personal-report-drafts">
      <h2 id="personal-report-drafts-h" className={css.h2}>Drafts in My workspace</h2>
      <p className={css.muted}>{STORED_DRAFT_TEXT}</p>
      {drafts.list.length === 0 ? (
        !drafts.unsure && <p data-testid="personal-report-drafts-empty">No draft is kept yet.</p>
      ) : (
        <div className={css.scroll} role="region" tabIndex={0} aria-label="Report drafts kept in My workspace">
          <table className={css.table} data-testid="personal-report-drafts-list">
            <thead><tr><th scope="col">Draft</th><th scope="col">Cites</th><th scope="col">Parts</th><th scope="col">Saved</th><th scope="col">Reopen</th></tr></thead>
            <tbody>
              {drafts.list.map((draft) => {
                const choices = reopenChoices(draft, runs);
                return (
                  <tr key={draft.recordId}>
                    <th scope="row">{draft.displayId} v{draft.version}</th>
                    <td>{draft.source.runId} v{draft.source.version}</td>
                    <td>{partNames(draft.contents).join(", ")}</td>
                    <td>{savedAtText(draft.savedAt)}</td>
                    <td>
                      {choices.ok ? (
                        <button type="button" className={css.button} aria-disabled={drafts.busy} aria-label={`Reopen ${draft.displayId}`} onClick={() => drafts.reopen(draft, runs, onSelect)}>
                          Reopen
                        </button>
                      ) : <span className={css.muted}>{choices.reason}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {runs.length > 0 && (
        <>
          <h3 className={css.h3}>Keep what is chosen above</h3>
          {!selection && <p className={css.muted}>Choose a run and a version first. A draft keeps that choice and the parts.</p>}
          {selection && held && (
            <>
              <p data-testid="personal-report-drafts-held">
                <span className={`${css.pill} ${css.pillSaved}`}>{savedDraftLabel(held)}</span> The latest version of this draft holds exactly what is chosen above.
              </p>
              <h3 className={css.h3}>Your checks and the file of this version</h3>
              {held.selfCheck ? <p>You kept your four checks with this version on {savedAtText(held.selfCheck.checkedAt)}. They are not an independent review.</p>
                : held.export.available || held.export.reason === "self_check_required" ? <>
                  <p id="personal-report-checks-why">{unchecked ?? "Every check is ticked. Keep them with this version, and the service gives you its own file of it, also after you come back."}</p>
                  <button type="button" className={css.button} aria-disabled={drafts.busy || unchecked !== null} aria-describedby="personal-report-checks-why" data-testid="personal-report-keep-checks"
                    onClick={() => { if (unchecked === null) drafts.check(held); }}>Keep my checks with {held.displayId} v{held.version}</button></> : null}
              {held.export.available
                ? <button type="button" className={css.button} aria-disabled={drafts.busy} data-testid="personal-report-stored-file" onClick={() => drafts.file(held)}>Download the stored report</button>
                : held.export.reason !== "self_check_required" && <p>{FILE_BLOCKS[held.export.reason]}</p>}
            </>
          )}
          {selection && !held && (
            <>
              <div className={css.row}>
                {open && (
                  <button type="button" className={`${css.button} ${css.primary}`} aria-disabled={drafts.busy} data-testid="personal-report-drafts-continue" onClick={() => drafts.save(selection, open)}>
                    Save as v{open.version + 1} of {open.displayId}
                  </button>
                )}
                <button type="button" className={open ? css.button : `${css.button} ${css.primary}`} aria-disabled={drafts.busy} data-testid="personal-report-drafts-save" onClick={() => drafts.save(selection, null)}>
                  {open ? "Save as a new draft" : "Save draft to My workspace"}
                </button>
              </div>
              <p className={css.muted}>A save sends {selection.runId} v{selection.version} and the names of the chosen parts. It sends no figure.</p>
            </>
          )}
          {drafts.busy && <p role="status">Waiting for My workspace.</p>}
        </>
      )}
      {drafts.message && (
        <p className={`${css.message} ${drafts.message.bad ? css.bad : css.ok}`} role={drafts.message.bad ? "alert" : "status"} data-testid="personal-report-drafts-note">{drafts.message.text}</p>
      )}
    </section>
  );
}
