import { DatasetSetup } from "@/components/m8/dataset-setup";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Set up a dataset — GeFi" };

export default function DatasetSetupPage() {
  return <Shell active="data" crumbs={["Data", "Set up a dataset"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Synthetic files only" },
    { icon: "shield", label: "Terms", value: "Never wider than the source allows" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Set up a dataset</h1>
      <p>Say who may send your organization&apos;s files, create a dataset for them, and set what it may be used for.</p></div></div>
    <DatasetSetup />
  </Shell>;
}
