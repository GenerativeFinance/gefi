import Link from "next/link";
import { AuthorizedCashReview } from "@/components/m8/authorized-cash-review";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Authorized cash result review — GeFi" };

// Connects the owner's scoped cash routes (#415) and project model registry (#416).
export default function AuthorizedCashReviewPage() {
  return (
    <Shell active="review" crumbs={["Reviews", "Authorized cash result"]} role="Project member" serviceScope axes={[
      { icon: "db", label: "Data", value: "Owner-authorized records" },
      { icon: "cpu", label: "Compute", value: "Recorded exact cash runs" },
      { icon: "shield", label: "Verification", value: "Per-result checks below" },
      { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
    ]}>
      <div className="ph">
        <div>
          <h1>Authorized cash result review</h1>
          <p>
            Open a recorded exact cash run in a project you are authorized for, request an independent review, and
            download only the approved bytes. The owner API decides access on every request; the browser re-verifies
            each SHA-256.
          </p>
        </div>
      </div>
      <p className="sm mu">
        Models, runs, artifacts and review decisions on this route are stored by the owner service. Reloading
        rereads them under current access; displayed values reflect the last authorized read. Download rechecks
        the review, current access and policy. An earlier approval grants no continuing access.
      </p>
      <p className="sm mu">
        An approved review attests the exact recorded result bytes only. It is not a proof, a model evaluation or a
        deployment promotion, and it does not approve a report, memo or funding application. <Link href="/reviews">Return to the demo review packet</Link>
      </p>
      <AuthorizedCashReview />
    </Shell>
  );
}
