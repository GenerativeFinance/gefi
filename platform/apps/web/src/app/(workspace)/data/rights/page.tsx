import Link from "next/link";
import { DataSourceRegisterView } from "@/components/m8/data-source-register-view";
import { DatasetRightsReader } from "@/components/m8/dataset-rights-reader";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Dataset rights preview — GeFi" };

// Design source: G03-S06 "Dataset rights preview" (#100, #85). The preview reads supplied terms in the browser;
// no current authorization is read from a service. Below it, in its own section, is the repository's committed
// source-terms register (#1252), read from a build-time record. The current decision for a stored snapshot is read by
// the signed-in page /workspace/datasets, which this page links to.
export default function DatasetRightsPage() {
  return (
    <Shell active="data" crumbs={["Data", "Dataset rights preview"]}>
      <div className="ph">
        <div>
          <h1>Dataset rights preview</h1>
          <p>
            Check supplied metadata for permitted uses, output types,
            corrections, and retention. Files stay in this browser. The preview
            tells you what the recorded terms say on a date you choose; it is
            not a current permission from the service.
          </p>
        </div>
      </div>
      <p className="sm mu">
        <span className="chip sim">Browser preview · not current authorization</span>
      </p>
      <DatasetRightsReader />
      <DataSourceRegisterView />
      <section className="card col" aria-labelledby="current-decision-heading">
        <h2 id="current-decision-heading">Where a current decision is read</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          Neither the preview nor the register above is a current permission. The current decision for a stored
          snapshot is read on a separate page that asks the service. You need to be signed in and to have access to the
          project. It covers only snapshots stored in a project, not the file previewed here, and the service may be
          unavailable.
        </p>
        <p>
          <Link className="btn wrap" style={{ minHeight: 44 }} href="/workspace/datasets" prefetch={false}>
            Read the current decision for a stored snapshot (signed-in, service-backed)
          </Link>
        </p>
      </section>
      <nav className="acts" aria-label="Onward">
        <Link className="btn" href="/data#meta-sensitive">
          Back to schema
        </Link>
        <Link className="btn" href="/data">
          Open dataset inputs
        </Link>
      </nav>
    </Shell>
  );
}
