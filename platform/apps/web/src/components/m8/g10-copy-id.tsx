"use client";

import { useState } from "react";
import styles from "./g10-reference.module.css";

/** G10-S02 (#96): copies an exact run ID; a polite status says whether it worked. Focus stays on the button. */
export function CopyId({ value, label = "Run ID" }: { value: string; label?: string }) {
  const [status, setStatus] = useState("");
  return <span className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
    <button type="button" className={`btn s ${styles.copy}`} aria-label={`Copy ID ${value}`} data-g10-copy={value} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setStatus(`${label} copied`);
      } catch {
        setStatus(`Could not copy. Select ${value} and copy it.`);
      }
    }}>Copy ID</button>
    <span className="sm mu" role="status" aria-live="polite" data-g10-copy-status>{status}</span>
  </span>;
}
