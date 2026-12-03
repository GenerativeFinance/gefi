"use client";

import { useRef, useState, type FormEvent } from "react";
import { compareVersionFiles } from "@/lib/m8/version-comparison";

const fields = [
  "Baseline version",
  "Baseline manifest",
  "Comparison version",
  "Comparison manifest",
] as const;
type Comparison = Awaited<ReturnType<typeof compareVersionFiles>>;

export function VersionComparison({ definitionId }: { definitionId: string }) {
  const [result, setResult] = useState<Comparison | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const generation = useRef(0);
  function clear() {
    generation.current++;
    setResult(null);
    setError("");
    setPending(false);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const files = fields.map((name) => form.get(name));
    clear();
    if (files.some((file) => !(file instanceof File) || !file.size)) {
      setError("Choose all four input files.");
      return;
    }
    const current = generation.current;
    setPending(true);
    try {
      const comparison = await compareVersionFiles(
        files as [File, File, File, File],
        definitionId,
      );
      if (generation.current === current) setResult(comparison);
    } catch (error) {
      if (generation.current === current)
        setError(
          error instanceof Error
            ? error.message
            : "Files could not be compared.",
        );
    } finally {
      if (generation.current === current) setPending(false);
    }
  }
  return (
    <section className="card col" aria-label="Local model version comparison">
      <form
        className="col"
        aria-busy={pending}
        onSubmit={submit}
        onReset={clear}
      >
        {fields.map((name) => (
          <label key={name} className="col">
            {name}
            <input
              className="btn"
              type="file"
              name={name}
              accept=".json,application/json"
              required
              onChange={clear}
            />
          </label>
        ))}
        <div className="row">
          <button className="btn p" disabled={pending}>
            Compare selected versions
          </button>
          <button className="btn" type="reset">
            Clear selected files
          </button>
        </div>
      </form>
      {pending && (
        <p role="status">
          Reading version files and checking manifest digests…
        </p>
      )}
      {error && (
        <p role="alert" className="call wa">
          {error}
        </p>
      )}
      {result && (
        <section className="col" aria-label="Version differences">
          <h2>
            {result.baseline.version.version} and{" "}
            {result.comparison.version.version}
          </h2>
          <p role="status">
            {result.rows.filter((row) => row.changed).length} fields changed.
          </p>
          <dl className="kvs">
            <dt>Calculation</dt>
            <dd>
              {result.rows.some(
                (row) => row.changed && row.impact === "calculation",
              )
                ? "Run the calculation or evaluation again for the comparison version. The baseline results remain tied to its original inputs."
                : "The compared calculation inputs match. Check for a recorded result for the comparison version."}
            </dd>
            <dt>Review</dt>
            <dd>
              {result.rows.some((row) => row.changed && row.impact === "review")
                ? "Check the changed policy, capability or evidence in the comparison version’s review."
                : "Look up the comparison version’s review before release."}
            </dd>
          </dl>
          <dl className="kvs">
            <dt>Tenant and project</dt>
            <dd>
              {result.baseline.manifest.body.scope.tenantId} /{" "}
              {result.baseline.manifest.body.scope.projectId}
            </dd>
            <dt>Baseline identities</dt>
            <dd>
              {result.baseline.version.id} ·{" "}
              <code>{result.baseline.manifest.manifestId}</code>
            </dd>
            <dt>Comparison identities</dt>
            <dd>
              {result.comparison.version.id} ·{" "}
              <code>{result.comparison.manifest.manifestId}</code>
            </dd>
          </dl>
          <div
            className="tw"
            tabIndex={0}
            role="region"
            aria-label="Version comparison table"
          >
            <table className="tbl">
              <caption>
                Values from the selected version and manifest records
              </caption>
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Baseline</th>
                  <th scope="col">Comparison</th>
                  <th scope="col">Difference</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>
                      <pre className="wrap-json">
                        {JSON.stringify(row.before, null, 2)}
                      </pre>
                    </td>
                    <td>
                      <pre className="wrap-json">
                        {JSON.stringify(row.after, null, 2)}
                      </pre>
                    </td>
                    <td>
                      {row.changed
                        ? row.impact === "calculation"
                          ? "Recalculate"
                          : "Check review"
                        : "Same"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Evaluation, review, and executable availability require current
            service responses. The supplied evidence IDs are references.
          </p>
        </section>
      )}
    </section>
  );
}
