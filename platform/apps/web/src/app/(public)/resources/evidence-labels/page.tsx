import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { EvidenceLegend } from "@/components/site/model-evidence";

/**
 * Evidence-labels legend (#1280 PR 1, #1259 G11-S01). Every evidence chip on a model page links here. The body is
 * generated from the #1289 contract (`@gefi/schemas` evidence-status) and the model evidence register; nothing on it is
 * typed by hand except headings and the two state descriptions in components/site/model-evidence.ts.
 */
export const metadata: Metadata = publicPageMetadata("/resources/evidence-labels", {
  title: "What these labels mean",
  description: "Each evidence label on a GeFi model page, with its meaning, from the shared evidence-status contract.",
});

export default function EvidenceLabelsPage() {
  return (
    <>
      <section className="sec" style={{ paddingTop: 40, paddingBottom: 24 }}>
        <div className="wrap">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/resources">Resources</Link> <span className="mu">/</span> <span aria-current="page">Evidence labels</span>
          </nav>
          <h1 className="h1" style={{ fontSize: "clamp(32px, 5vw, 44px)", marginTop: 18 }}>What these labels mean</h1>
          <p className="lead" style={{ marginTop: 12, maxWidth: 760 }}>
            Each label on a GeFi model page is listed here with its meaning. A label describes recorded evidence; it is not a
            rating and does not mean a model runs, is accurate on market data or is approved for use.
          </p>
        </div>
      </section>
      <section className="sec" style={{ paddingTop: 8 }}>
        <div className="wrap">
          <EvidenceLegend />
          <p className="sm" style={{ marginTop: 32 }}><Link href="/explore/models">Back to the model catalogue</Link></p>
        </div>
      </section>
    </>
  );
}
