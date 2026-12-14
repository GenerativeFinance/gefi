"use client";

import { useEffect, useRef } from "react";
import { errorReference } from "@/lib/m8/route-recovery";

/**
 * GF-P14 (#94): the last-resort fallback when the root layout itself fails. It replaces the whole
 * document, so it carries its own html and plain styles and offers only a retry and a way home.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const reference = errorReference(error.digest);
  useEffect(() => { heading.current?.focus(); }, [error]);
  const button = { font: "inherit", padding: "8px 14px", borderRadius: "8px", border: "1px solid #4b5563", background: "#1f2937", color: "#f9fafb", cursor: "pointer" } as const;
  return <html lang="en">
    <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#0b1020", color: "#e5e7eb" }}>
      <main style={{ maxWidth: "40rem", margin: "0 auto", padding: "32px 20px", overflowWrap: "anywhere" }}>
        <h1 ref={heading} tabIndex={-1} style={{ fontSize: "22px" }}>GeFi could not load</h1>
        <p>The application failed before any page could be shown. Nothing was saved or changed by this failure.</p>
        {reference && <p style={{ fontSize: "13px", color: "#9ca3af" }}>Error reference {reference}</p>}
        <p style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
          <button type="button" style={button} onClick={() => reset()}>Retry</button>
          <a style={{ ...button, textDecoration: "none" }} href="/home">Return to workspace home</a>
        </p>
      </main>
    </body>
  </html>;
}
