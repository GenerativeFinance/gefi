"use client";
import { useRef, useState } from "react";
import {
  PublicStatementSchema,
  canonicalStatementDigest,
  type PublicStatement,
} from "@gefi/schemas";

export function StatementInspector({
  sample,
  expected,
}: {
  sample: PublicStatement;
  expected: string;
}) {
  const initial = JSON.stringify(sample, null, 2);
  const [input, setInput] = useState(initial);
  const [outcome, setOutcome] = useState("");
  const [digest, setDigest] = useState("");
  const request = useRef(0);

  function edit(value: string) {
    request.current++;
    setInput(value);
    setDigest("");
    setOutcome("");
  }
  async function compare() {
    const current = ++request.current;
    setDigest("");
    let json: unknown;
    try {
      json = JSON.parse(input);
    } catch {
      setOutcome("Invalid JSON. Correct the statement and retry.");
      return;
    }
    const parsed = PublicStatementSchema.safeParse(json);
    if (!parsed.success) {
      setOutcome(
        "Unsupported statement. Use the v1 scalar relation with three bounded client entries.",
      );
      return;
    }
    setOutcome("Computing the public statement digest…");
    try {
      const actual = await canonicalStatementDigest(parsed.data);
      if (request.current !== current) return;
      setDigest(actual);
      setOutcome(
        actual === expected
          ? "Statement matches the canonical fixture digest."
          : "Statement differs from the selected fixture. Its evidence cannot carry over.",
      );
    } catch {
      if (request.current === current)
        setOutcome(
          "Digest computation unavailable in this browser. Retry in a secure context.",
        );
    }
  }
  return (
    <section className="card col" aria-labelledby="scalar-heading">
      <h2 id="scalar-heading" className="b">
        Standalone scalar statement
      </h2>
      <p>
        {sample.schemaVersion} · {sample.relation} · three clients · fixed-point
        scale 16
      </p>
      <p>
        The fixture comes from the shared contract conformance vectors. Compare
        public inputs and the claimed scalar output. Proof execution, privacy
        guarantees and human approval require separate evidence.
      </p>
      <label htmlFor="scalar-input">Public statement JSON</label>
      <textarea
        id="scalar-input"
        className="btn"
        rows={6}
        maxLength={8192}
        value={input}
        onChange={(event) => edit(event.target.value)}
      />
      <div className="row">
        <button type="button" className="btn p" onClick={compare}>
          Compare statement digest
        </button>
        <button type="button" className="btn" onClick={() => edit(initial)}>
          Restore scalar fixture
        </button>
      </div>
      <div role="status">
        {outcome} {digest && <code>{digest}</code>}
      </div>
      <p className="sm mu">
        No proof has been checked for the selected financial model or
        classifier.
      </p>
      <details className="sm">
        <summary style={{ minHeight: 44, paddingBlock: 12 }}>
          Reference digest
        </summary>
        <p className="mono" style={{ overflowWrap: "anywhere" }}>
          SHA-256 {expected}
        </p>
      </details>
    </section>
  );
}
