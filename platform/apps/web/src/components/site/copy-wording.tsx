"use client";

import { useState } from "react";
import { createCopier } from "@/lib/site/copy-result";

const copy = createCopier();

/** #1288: copies one accurate sentence about a claim. A polite status says whether it worked; focus stays on the button. */
export function CopyWording({ text, about }: { text: string; about: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="row" style={{ marginTop: "10px" }}>
      <button type="button" className="btn" aria-label={`Copy wording about ${about}`} onClick={() => copy(() => navigator.clipboard.writeText(text), setStatus)}>Copy wording</button>
      <span className="sm" role="status">{status}</span>
    </div>
  );
}
