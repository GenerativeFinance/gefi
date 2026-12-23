import { Shell } from "./shell";

/**
 * GF-P14 (#94): shown inside the shell while a workspace route renders; it claims no result.
 * Each top-level segment's loading.tsx re-exports it. A segment whose routes call notFound() gets none:
 * a loading boundary starts streaming with status 200, which would turn the #999 not-found 404 into a 200.
 */
export default function WorkspaceLoading({ label, active = "" }: {
  /** The page being loaded, named in the polite status; without it the status stays generic. */
  label?: string;
  /** Navigation entry kept current while the page loads. */
  active?: string;
} = {}) {
  return <Shell active={active} crumbs={["Workspace", "Loading"]}>
    <section className="card col" role="status" aria-live="polite" aria-busy="true" data-recovery="loading">
      <p className="b">{label ? `Loading ${label}…` : "Loading this page…"}</p>
      <p className="sm mu">Nothing has been calculated or changed yet. The page appears here when it is ready.</p>
      <div aria-hidden="true" className="col" style={{ gap: "8px", width: "100%" }}>
        {[72, 96, 56].map(width => <div key={width} style={{ height: "12px", width: `${width}%`, maxWidth: "100%", borderRadius: "6px", background: "var(--ln)" }} />)}
      </div>
    </section>
  </Shell>;
}
