import Link from "next/link";
import { GovernanceReviewReader } from "@/components/m8/governance-review-reader";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Read a scoped review record — GeFi" };

export default function GovernanceReviewRecordPage() {
  return (
    <Shell active="review" crumbs={["Reviews", "Submitted record"]} role="Review reader" serviceScope axes={[{icon:"db",label:"Data",value:"Current access required"},{icon:"cpu",label:"Compute",value:"Read only · no execution"},{icon:"shield",label:"Verification",value:"Per-record evidence"},{icon:"flag",label:"Environment",value:"Per-record scope"}]}>
      <div className="ph">
        <div>
          <h1>Read a submitted review</h1>
          <p>
            Open a record by ID using the service’s current authorization. This
            view shows the submitted evidence and recorded decisions.
          </p>
        </div>
      </div>
      <GovernanceReviewReader />
      <Link className="btn" href="/reviews">
        Back to reviews
      </Link>
    </Shell>
  );
}
