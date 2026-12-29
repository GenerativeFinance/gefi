import { BundleReviewView } from "@/components/m8/review/bundle-review-view";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Evidence review — GeFi" };

type Query = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

export default async function BundleReviewPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  return (
    <Shell active="evidence-review" crumbs={["Reviews", "Evidence review"]} role="Project member" serviceScope axes={[
      { icon: "db", label: "Data", value: "Owner-authorized records" },
      { icon: "cpu", label: "Compute", value: "None on this page" },
      { icon: "shield", label: "Verification", value: "Digests checked in this browser" },
      { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
    ]}>
      <div className="ph"><div>
        <h1>Evidence review</h1>
        <p>Read the evidence behind one stored result, ask for or record an independent decision, and export what was approved.</p>
      </div></div>
      <BundleReviewView projectId={one(query.project)} kind={one(query.kind)} id={one(query.id)} />
    </Shell>
  );
}
