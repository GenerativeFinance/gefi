import Link from "next/link";
import type { ReactNode } from "react";

/** Shared recovery UI. A state label is not a simulated service response. */
export function StatePanel({ title, children, tone = "info", action, headingLevel = 2 }: {
  title: string; children: ReactNode; tone?: "info" | "error" | "warning";
  action?: { href: string; label: string };
  /** Heading level inside the page outline; nested panels pass the level below their section heading. */
  headingLevel?: 2 | 3 | 4;
}) {
  const Heading = `h${headingLevel}` as const;
  return <section className={`st${tone === "error" ? " err" : tone === "warning" ? " warn" : ""}`}>
    <Heading className="sm b">{title}</Heading><div className="sm mu">{children}</div>
    {action && <Link className="btn s" href={action.href}>{action.label}</Link>}
  </section>;
}
