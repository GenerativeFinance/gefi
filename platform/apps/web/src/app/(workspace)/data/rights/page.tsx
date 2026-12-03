import Link from "next/link";
import { DatasetRightsReader } from "@/components/m8/dataset-rights-reader";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Dataset rights preview — GeFi" };

export default function DatasetRightsPage() {
  return (
    <Shell active="data" crumbs={["Data", "Dataset rights preview"]}>
      <div className="ph">
        <div>
          <h1>Dataset rights preview</h1>
          <p>
            Check supplied metadata for permitted uses, output types,
            corrections, and retention. Files stay in this browser.
          </p>
        </div>
      </div>
      <DatasetRightsReader />
      <Link className="btn" href="/data">
        Back to datasets
      </Link>
    </Shell>
  );
}
