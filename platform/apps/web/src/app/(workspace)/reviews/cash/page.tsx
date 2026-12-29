import Link from "next/link";
import { AuthorizedCashReview } from "@/components/m8/authorized-cash-review";
import { Shell } from "@/components/m8/shell";
import { SIGN_IN_OPTIONS } from "@/lib/m8/service-state-copy";

export const metadata = { title: "Authorized cash result review — GeFi" };

// Connects the owner's scoped cash routes (#415) and project model registry (#416).
export default function AuthorizedCashReviewPage() {
  return (
    <Shell active="authorized-cash" crumbs={["Reviews", "Authorized cash result"]} role="Project member" serviceScope axes={[
      { icon: "db", label: "Data", value: "Owner-authorized records" },
      { icon: "cpu", label: "Compute", value: "Recorded exact cash runs" },
      { icon: "shield", label: "Verification", value: "Per-result checks below" },
      { icon: "flag", label: "Environment", value: "Needs a connected service · which one is not stated" },
    ]}>
      <div className="ph">
        <div>
          <h1>Authorized cash result review</h1>
          <p>
            Open a recorded exact cash run in a project you are authorized for, request an independent review, and
            download only the approved file. The service decides access on every request, and your browser checks each
            file again against its recorded digest (SHA-256).
          </p>
        </div>
      </div>
      <div className="row">
        <Link className="btn" style={{ minHeight: 44 }} href="/reviews">Return to the demo review packet</Link>
        <Link className="btn" style={{ minHeight: 44 }} href={SIGN_IN_OPTIONS.href}>{SIGN_IN_OPTIONS.label}</Link>
      </div>
      <p className="sm mu">
        Models, runs, files and review decisions on this page are stored by the service. Reloading reads them again
        under your current access; displayed values reflect the last authorized read. Download checks the review,
        your current access and the policy again. An earlier approval grants no continuing access.
      </p>
      <p className="sm mu">
        An approved review attests the exact recorded result bytes only. It is not a proof, a model evaluation or a
        deployment promotion, and it does not approve a report, memo or funding application.
      </p>
      <AuthorizedCashReview />
    </Shell>
  );
}
