import { DatasetUploads } from "@/components/m8/dataset-uploads";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Files for a dataset — GeFi" };

export default function DatasetUploadsPage() {
  return <Shell active="dataset-uploads" crumbs={["Data", "Files for a dataset"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Synthetic files only" },
    { icon: "shield", label: "Review", value: "A second person accepts each file" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Files for a dataset</h1>
      <p>Send a file, compare it with totals from your own books, and let a second person accept it. Until then nothing can use it.</p></div></div>
    <DatasetUploads />
  </Shell>;
}
