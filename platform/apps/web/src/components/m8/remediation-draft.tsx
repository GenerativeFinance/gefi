"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

type SavedDraft = { version: number; text: string };
const textLimit = 2048;

function readDraft(key: string): SavedDraft | null {
  const draft = JSON.parse(sessionStorage.getItem(key) ?? "null") as SavedDraft | null;
  return draft && Number.isSafeInteger(draft.version) && draft.version > 0
    && typeof draft.text === "string" && draft.text.trim() && draft.text.length <= textLimit ? draft : null;
}

/** Unsaved editor text for the same exact result. It is never shown as a saved revision. */
function readUnsaved(key: string): string | null {
  const value = JSON.parse(sessionStorage.getItem(key) ?? "null") as { text?: unknown } | null;
  return value && typeof value.text === "string" && value.text.length <= textLimit ? value.text : null;
}

function writeUnsaved(key: string, text: string | null) {
  try {
    if (text === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify({ text }));
  } catch {
    /* Storage unavailable: the text stays in the editor for this page only. */
  }
}

export function RemediationDraft({ binding, artifact, source, proposal }: {
  binding: readonly string[];
  artifact: string;
  source: ReactNode;
  proposal: string;
}) {
  const key = `gefi:remediation-draft:v1:${JSON.stringify(binding)}`;
  const unsavedKey = `gefi:remediation-draft-unsaved:v1:${JSON.stringify(binding)}`;
  const textId = useId();
  const [saved, setSaved] = useState<SavedDraft | null>(null);
  const [ready, setReady] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const editButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const restoreFocus = useRef(false);
  // Reopening restored unsaved text must not take focus on page load.
  const skipFocus = useRef(false);

  useEffect(() => {
    try {
      setSaved(readDraft(key));
    } catch {
      setNotice("The browser could not restore a remediation draft.");
    }
    try {
      const unsaved = readUnsaved(unsavedKey);
      if (unsaved !== null) {
        skipFocus.current = true;
        setText(unsaved);
        setEditing(true);
        setNotice("Unsaved remediation text from earlier in this tab was restored. It has not been saved.");
      }
    } catch {
      writeUnsaved(unsavedKey, null);
    }
    setReady(true);
  }, [key, unsavedKey]);

  useEffect(() => {
    if (editing && skipFocus.current) skipFocus.current = false;
    else if (editing) input.current?.focus();
    else if (restoreFocus.current) {
      editButton.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing]);

  function endEdit(message: string) {
    writeUnsaved(unsavedKey, null);
    restoreFocus.current = true;
    setEditing(false);
    setError("");
    setNotice(message);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const proposed = text.trim();
    if (!proposed) {
      setError("Enter the proposed remediation before saving.");
      input.current?.focus();
      return;
    }
    try {
      const prior = readDraft(key);
      const draft = prior?.text === proposed ? prior : { version: (prior?.version ?? 0) + 1, text: proposed };
      sessionStorage.setItem(key, JSON.stringify(draft));
      setSaved(draft);
      endEdit(`Draft revision ${draft.version} saved in this tab. No decision was recorded.`);
    } catch {
      setError("The browser could not save this draft. The text remains in the editor.");
    }
  }

  return (
    <section className="col" aria-label="Reviewer remediation draft" data-testid="remediation-draft">
      <p className="sm"><b>Reviewer remediation draft</b> · {artifact}</p>
      <p className="sm">Source passage · {source}</p>
      <p className="xs mu">Saved drafts, and text being edited, can reopen in this tab while this exact result is available. Saving a draft leaves the finding open and records no decision.</p>
      {saved && (
        <p className="sm" data-testid="saved-remediation-draft" style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
          <b>Unsubmitted draft revision {saved.version}</b> · {saved.text}
        </p>
      )}
      {editing ? (
        <form className="col" onSubmit={save}>
          <label htmlFor={textId}>Proposed remediation</label>
          <textarea className="btn" id={textId} rows={4} ref={input} maxLength={textLimit}
            value={text} aria-invalid={Boolean(error)} aria-describedby={error ? `${textId}-error` : undefined}
            onChange={(event) => { setText(event.target.value); setError(""); writeUnsaved(unsavedKey, event.target.value); }} />
          {error && <p role="alert" className="sm bad-t" id={`${textId}-error`}>{error}</p>}
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button className="btn" type="submit">Save remediation draft</button>
            <button className="btn" type="button" onClick={() => endEdit("Editing cancelled. The saved draft has not changed.")}>Cancel editing</button>
          </div>
        </form>
      ) : (
        <button ref={editButton} className="btn" type="button" disabled={!ready}
          onClick={() => { setText(saved?.text ?? proposal); setNotice(""); setEditing(true); }}>
          Edit remediation draft
        </button>
      )}
      {notice && <p role="status" className="sm">{notice}</p>}
    </section>
  );
}
