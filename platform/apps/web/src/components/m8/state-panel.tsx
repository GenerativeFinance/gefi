import Link from "next/link";
import type { ReactNode } from "react";

/** Shared recovery UI. A state label is not a simulated service response. */
export function StatePanel({ title, children, tone = "info", action }: {
  title: string; children: ReactNode; tone?: "info" | "error" | "warning";
  action?: { href: string; label: string };
}) {
  return <section className={`st${tone === "error" ? " err" : tone === "warning" ? " warn" : ""}`}>
    <h2 className="sm b">{title}</h2><div className="sm mu">{children}</div>
    {action && <Link className="btn s" href={action.href}>{action.label}</Link>}
  </section>;
}
