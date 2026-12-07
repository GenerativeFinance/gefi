import Link from "next/link";

export default function TradeFinanceDocAiMethodPage() {
  return (
    <main className="sec">
      <div className="wrap stack" style={{ maxWidth: 900, gap: 22 }}>
        <nav aria-label="Breadcrumb" className="sm"><Link href="/explore/models">Models</Link> / <Link href="/explore/models/trade-finance-doc-ai">Trade Finance Doc AI</Link> / Research method</nav>
        <p className="eyebrow">GF-M13 · TRADE FINANCE / DOCUMENT OPERATIONS</p>
        <h1 className="h1">Trade Finance Doc AI: research method</h1>
        <p className="lead">A deterministic reconciliation reference for already-extracted invoice, bill-of-lading and letter-of-credit fields—with source provenance, confidence-based review routing and versioned comparison rules.</p>
        <div className="prov inf"><strong>Research specification, not a live document reader.</strong> The current implementation performs no OCR or document understanding. It does not perform sanctions screening, goods classification or UCP 600 / ISBP compliance determinations. The full experiment remains not run.</div>
        <section className="stack"><h2 className="h2">What the reference implementation does</h2><p>It normalises caller-supplied money, quantities, dates, parties and codes; preserves each field’s page and bounding-box location; routes low-confidence or unparseable values to review; and applies caller-declared equality, tolerance and date rules across a transaction bundle.</p><p>Missing documents, missing fields and fields under review do not produce a “consistent” result. They produce review-required states. Documents received after the information cutoff are withheld from the comparison.</p></section>
        <section className="stack"><h2 className="h2">What it does not do</h2><p>No PDF/image ingestion, OCR, layout or table understanding, LC terms extraction, amendment handling, sanctions or vessel screening, dual-use/goods classification, TBML determination, legal interpretation or autonomous export approval is implemented in this model version.</p></section>
        <section className="stack"><h2 className="h2">Standards context</h2><p>Documentary-credit examination is contextual. UCP 600 Article 14 requires examination on the basis of the documents and provides that data need not be identical if it does not conflict when read in context. ISBP 821 adds practical document-examination guidance. A configurable string/tolerance engine is therefore a review aid, not a complete compliance examiner.</p><p>Electronic bills of lading require reliable identity, control and integrity—not merely scanned pages. DCSA’s B/L standard and UNCITRAL’s Model Law on Electronic Transferable Records are important future interoperability references.</p></section>
        <section className="stack"><h2 className="h2">Validation status</h2><p>The repository contains 12 focused unit-test methods for deterministic arithmetic, normalisation, provenance, cutoff handling, abstention and synthetic metric calculations. These fixtures do not establish extraction accuracy or operational utility. No representative trade-finance gold corpus, registered split, acceptance threshold or full empirical experiment is currently claimed.</p></section>
        <section className="stack"><h2 className="h2">Read the full research</h2><p>The research note covers the implementation audit, standards and interoperability, document AI datasets, risk/compliance boundaries, security controls, evaluation protocol and phased roadmap.</p><p><Link href="https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/trade-finance-doc-ai-research.md">Open the repository research note</Link></p></section>
        <p className="sm mu"><Link href="/explore/models/trade-finance-doc-ai">Back to Trade Finance Doc AI</Link></p>
      </div>
    </main>
  );
}
