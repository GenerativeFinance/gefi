import Link from "next/link";
import { DatasetRightsReader } from "@/components/m8/dataset-rights-reader";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Dataset rights preview — GeFi" };

// Design source: G03-S06 "Dataset rights preview" (#100, #85). The preview reads supplied terms in the browser;
// no current authorization is read from a service.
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
