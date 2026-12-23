"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { ACCESS_HREF, missingObject, missingState, type ModelSummary } from "@/lib/m8/missing-object";
import { Shell } from "./shell";

/** #95 workspace not-found: names which object is missing and how to recover, inside the shell. */
export function MissingWorkspaceObject({ models }: { models: ModelSummary[] }) {
  const pathname = usePathname();
  const state = missingObject(pathname, models);
  const copy = missingState(state);
  const heading = useRef<HTMLHeadingElement>(null);
  // Client navigation keeps focus on the activated link; move it to the explanation instead.
  useEffect(() => { heading.current?.focus(); }, [pathname]);
  const modelCrumb = state.kind === "malformed_version" || state.kind === "unoffered_view" ? [state.model.name] : [];
  // An address that is not a model path marks no navigation entry as current.
  const unknownPage = state.kind === "unknown_page";
  return <Shell active={unknownPage ? "" : "registry"} crumbs={unknownPage ? ["Workspace", copy.heading] : ["Models", ...modelCrumb, copy.heading]}>
    <section className="card col" aria-labelledby="missing-heading" data-missing={state.kind} style={{ overflowWrap: "anywhere" }}>
      <h1 id="missing-heading" ref={heading} tabIndex={-1}>{copy.heading}</h1>
      <p>{copy.detail}</p>
      <p className="sm">This is not an access decision: nothing was refused, saved or changed. If you expected a project resource, the access reader shows your current grants.</p>
      <nav aria-label="Recovery">
        <ul className="col" style={{ listStyle: "none", padding: 0 }}>
          {copy.links.map((link, index) => <li key={link.href}>
            <Link className={index === 0 ? "btn p wrap" : "btn wrap"} href={link.href}>{link.label}</Link>
          </li>)}
          <li><Link className="btn wrap" href={ACCESS_HREF}>Check current project access</Link></li>
        </ul>
      </nav>
    </section>
  </Shell>;
}
