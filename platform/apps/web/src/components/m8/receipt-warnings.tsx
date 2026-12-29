"use client";

import { useEffect, useState } from "react";
import type { OutputReceipt } from "@gefi/schemas/domain/manifests";
import type { Failure, Outcome } from "@/lib/m8/project-model-registry";
import { runwayWarningText } from "@/lib/m8/runway-compare";
import { readReceiptWarnings, type StoredWarnings } from "@/lib/m8/valuation-history";

export const failureText: Record<Failure, string> = {
  signed_out: "Sign in again to read saved valuations.",
  denied: "This session does not have permission to read this valuation resource.",
  not_found: "This model, scenario or run is unavailable in the selected history. Check the link and your project access.",
  invalid_identity: "The valuation link has an invalid model, scenario or run identifier.",
  unavailable: "The valuation service could not complete this read. Try again.",
  malformed: "The returned valuation records could not be matched. Check this history again.",
};

/** What the stored output itself says about warnings. A failed read is never worded as "no warnings". */
export function ReceiptWarnings({ receipt, level: Heading, className }: { receipt: OutputReceipt; level: "h2" | "h5"; className: string }) {
  const [answer, setAnswer] = useState<Outcome<StoredWarnings>>();
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readReceiptWarnings(receipt, controller.signal).then(result => { if (!controller.signal.aborted) setAnswer(result); }).catch(() => {});
    return () => controller.abort();
  }, [receipt, refresh]);
  return <div className="space-y-1" data-testid="receipt-warnings">
    <Heading className="font-semibold">Warnings kept with this run</Heading>
    {!answer ? <p role="status">Reading the stored warnings…</p>
      : answer.kind !== "ok" ? <>
        <p role="status">The stored warnings could not be read, so this run may have some. {answer.kind === "malformed"
          ? "The answer did not match this receipt." : failureText[answer.kind]}</p>
        <button type="button" className={className} onClick={() => { setAnswer(undefined); setRefresh(value => value + 1); }}>Read warnings again</button>
      </>
        : answer.data.warningsStatus === "reported" ? <ul className="list-disc space-y-1 break-words pl-5">
          {answer.data.warnings?.map((code, index) => <li key={index}>{runwayWarningText(code)}</li>)}</ul>
          : <p>{answer.data.warningsStatus === "none_reported" ? "The model reported no warnings."
            : answer.data.warningsStatus === "unreadable" ? "The stored warnings are not readable. Download the artifact to inspect it."
              : "This model does not report warnings in its output. That does not mean there is nothing to check."}</p>}
  </div>;
}
