"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  checkSavedCashReport,
  type MatchedCashReceipt,
  type SavedReportCheck,
} from "@/lib/m8/cash-report";

const RESULT_TITLE: Record<SavedReportCheck["kind"], string> = {
  match: "The saved report matches the two source files",
  resaved: "Same values, but the file was changed or saved again",
  mismatch: "The saved report does not match the two source files",
  "another-run": "The saved report was made from a different run",
  error: "The saved report could not be checked",
};

/**
 * Checks a downloaded private cash report against the run record and artifact already matched on
 * this page (#1552). Rendered only while both files match, so changing either removes the result.
 */
export function CashReportReopen({
  record,
  receipt,
}: {
  record: File;
  receipt: MatchedCashReceipt;
}) {
  const [saved, setSaved] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<SavedReportCheck | null>(null);
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (check) heading.current?.focus(); }, [check]);

  function clear() {
    generation.current++;
    setBusy(false);
    setCheck(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved) return;
    clear();
    const ticket = generation.current;
    setBusy(true);
    let outcome: SavedReportCheck;
    try {
      outcome = await checkSavedCashReport(saved, record, receipt);
    } catch {
      outcome = {
        kind: "error",
        message:
          "The saved file could not be read, or the report could not be rebuilt from the two source files. Check the files and retry.",
      };
    }
    if (ticket !== generation.current) return;
    setCheck(outcome);
    setBusy(false);
  }

  return (
    <section className="col" aria-labelledby="crr-title" data-testid="cash-report-reopen" style={{ minWidth: 0 }}>
      <h2 id="crr-title">Check a saved cash report</h2>
      <p>
        Choose a report file you downloaded from this page earlier. It is rebuilt here from the run
        record and output artifact above and compared byte for byte. The file stays in this browser
        and nothing is stored.
      </p>
      <form className="col" onSubmit={submit} aria-busy={busy}>
        <label className="col">
          Saved report file (JSON, at most 4 MiB)
          <input
            className="btn"
            style={{ minHeight: 44, maxWidth: "100%" }}
            type="file"
            accept=".json,application/json"
            required
            onChange={(event) => {
              clear();
              setSaved(event.currentTarget.files?.[0] ?? null);
            }}
          />
        </label>
        <div>
          <button className="btn" style={{ minHeight: 44 }} disabled={busy}>
            Check saved report
          </button>
        </div>
      </form>
      <p role="status" className="sm" data-testid="cash-report-reopen-status">
        {busy ? "Checking the saved report…" : check ? `${RESULT_TITLE[check.kind]}.` : ""}
      </p>
      {check && (
        <div
          className={"col call" + (check.kind === "match" ? "" : " wa")}
          data-testid="cash-report-reopen-result"
          style={{ minWidth: 0, overflowWrap: "anywhere", flexDirection: "column", alignItems: "stretch" }}
        >
          <h3 ref={heading} tabIndex={-1}>{RESULT_TITLE[check.kind]}</h3>
          {check.kind === "error" && <p>{check.message}</p>}
          {check.kind === "match" && (
            <p>Every byte is the same as the report rebuilt from the run record and output artifact above.</p>
          )}
          {check.kind === "resaved" && (
            <p>
              Each value reads the same as the rebuilt report, but the bytes differ: for example the
              spacing, the order of the fields or a repeated field. This is not a full match.
            </p>
          )}
          {check.kind === "another-run" && (
            <p>
              The file names run {check.savedRunId}. The files above are for run {receipt.run.runId}.
              The run or the output artifact it names is different, or those details were changed in
              the file. Inspect the two source files of that run to check it.
            </p>
          )}
          {check.kind === "mismatch" && (
            <>
              <p>
                {check.total === 1 ? "1 field differs." : `${check.total} fields differ.`}
                {check.total > check.differences.length && ` The first ${check.differences.length} are listed.`}{" "}
                A file written by an earlier or later version of this page can also differ.
              </p>
              <div className="tw" tabIndex={0} role="region" aria-label="Fields that differ" style={{ minWidth: 0 }}>
                <table className="tbl">
                  <caption>Saved report against the rebuilt report</caption>
                  <thead>
                    <tr>
                      <th scope="col">Field</th>
                      <th scope="col">In the saved file</th>
                      <th scope="col">Rebuilt from the source files</th>
                    </tr>
                  </thead>
                  <tbody>
                    {check.differences.map((item, index) => (
                      <tr key={index}>
                        <th scope="row">{item.field}</th>
                        <td>{item.saved}</td>
                        <td>{item.rebuilt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {"settings" in check && (
            <p>
              The file says: purpose {check.settings.purpose}, audience {check.settings.audience}, source
              classification {check.settings.classification}. These three are written only in the file, so
              this check cannot tell if any of them was changed.
            </p>
          )}
          {check.kind === "match" && (
            <p>
              A match shows only that the report agrees with the two files you chose. It does not show
              that those files came from the server or that anyone reviewed the report. It is not an
              approval or permission to share.
            </p>
          )}
          {check.kind !== "error" && (
            <p>
              SHA-256 of the saved file: <code>{check.sha256}</code>. Compare it with one you noted earlier.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
