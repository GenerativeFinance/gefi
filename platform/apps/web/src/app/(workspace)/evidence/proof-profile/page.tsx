import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { EvidenceSchema } from "@gefi/schemas";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import records from "@/lib/m8/public-proof-records.json";

export const metadata = { title: "Proof capability — GeFi" };

const { capability, reconciliation } = records;
const evidence = EvidenceSchema.parse(records.evidence);
const source =
  "https://github.com/GenerativeFinance/gefi/blob/cc735f82daeb22eb16e7181bf07be351a0ebb198/platform/services/";
const comparisons = {
  scalar: {
    name: "Public scalar research fixture",
    reason:
      "Session 04 recorded a passing local proof for this bounded public statement. The application verifier is unavailable for the fixture.",
  },
  classifier: {
    name: "SME classifier · MDL-0012",
    reason:
      "The classifier uses a different model and training relation. The recorded scalar fixture cannot support a request for this classifier.",
  },
  cash: {
    name: "Financial cash-flow · MDL-0007",
    reason:
      "The cash projection has a dated ledger and currency values. The recorded scalar fixture does not cover this workload.",
  },
};

export default async function ProofProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ workload?: string | string[] }>;
}) {
  const { workload = "scalar" } = await searchParams;
  const selected =
    typeof workload === "string" && Object.hasOwn(comparisons, workload)
      ? (workload as keyof typeof comparisons)
      : null;
  return (
    <Shell
      active="evidence"
      crumbs={["Evidence & privacy", "Proof capability"]}
    >
      <div className="ph">
        <div>
          <h1>Proof capability</h1>
          <p>
            Compare a workload with Session 04’s recorded public proof and
            application verifier evidence.
          </p>
        </div>
      </div>
      <Form
        action="/evidence/proof-profile"
        className="card row"
      >
        <label className="col">
          Workload
          <select className="btn" name="workload" defaultValue={selected ?? ""}>
            {!selected && (
              <option value="" disabled>
                Choose a workload
              </option>
            )}
            {Object.entries(comparisons).map(([key, item]) => (
              <option key={key} value={key}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn p">Inspect workload scope</button>
        <FieldsFollowPage values={{ workload: selected ?? "" }} />
      </Form>
      {selected ? (
        <StatePanel
          title={
            selected === "scalar"
              ? "Recorded research fixture"
              : "Unsupported workload"
          }
          tone="warning"
        >
          {comparisons[selected].reason}
        </StatePanel>
      ) : (
        <StatePanel
          title="Unknown workload"
          tone="error"
          action={{
            href: "/evidence/proof-profile",
            label: "Open the public scalar fixture",
          }}
        >
          Choose a recorded workload to inspect its proof requirements.
        </StatePanel>
      )}
      <section className="card col" aria-labelledby="numeric-capability">
        <h2 id="numeric-capability">Recorded numeric proof profile</h2>
        <dl className="kvs">
          <dt>Relation and backend</dt>
          <dd>
            {capability.relation} · {capability.backend}
          </dd>
          <dt>Shape</dt>
          <dd>
            {capability.shape.clients} clients · {capability.shape.features}{" "}
            feature · {capability.shape.samplesPerClient} sample per client ·{" "}
            {capability.shape.steps} step ·{" "}
            {capability.shape.bias ? "with bias" : "without bias"}
          </dd>
          <dt>Optimizer</dt>
          <dd>
            One SGD step · learning rate {capability.optimizer.learningRate}
          </dd>
          <dt>Wire and encoding</dt>
          <dd>
            {evidence.schemaVersion} · scale {capability.encoding.scale} ·{" "}
            {capability.encoding.rounding}
          </dd>
          <dt>Recorded fixture</dt>
          <dd>
            {evidence.runId} · {evidence.status} ·{" "}
            <code>{evidence.sourceRevision}</code>
          </dd>
          <dt>Application verifier</dt>
          <dd>
            v1 {reconciliation.serviceProfile.v1ProofVerification} in the
            recorded reconciliation ·{" "}
            <code>{reconciliation.testedSourceRevision}</code>
          </dd>
        </dl>
        <p className="sm">{evidence.reason}</p>
        <div className="row">
          <a
            className="btn"
            href={source + "zk-prover/fzkml/evidence/evidence.json"}
          >
            Open the recorded scalar evidence
          </a>
          <a
            className="btn"
            href={
              source + "zk-verifier/evidence/main-reconciliation/receipt.json"
            }
          >
            Open the application verifier record
          </a>
        </div>
      </section>
      <section className="card col" aria-labelledby="independent-capabilities">
        <h2 id="independent-capabilities">Independent capability status</h2>
        <dl className="kvs">
          <dt>Training data privacy</dt>
          <dd>
            Public synthetic inputs in the scalar fixture. Tenant privacy
            remains unestablished.
          </dd>
          <dt>Differential privacy</dt>
          <dd>No DP execution or accounting receipt for this workload.</dd>
          <dt>Secure aggregation</dt>
          <dd>
            No authenticated roster or accepted protected aggregation receipt
            for this workload.
          </dd>
          <dt>Hardware attestation</dt>
          <dd>Unsupported by this proof profile.</dd>
          <dt>Application readiness</dt>
          <dd>
            Requires an authorized run binding and the accepted v2 verifier
            receipt.
          </dd>
        </dl>
        <Link className="btn" href="/evidence">
          Open the evidence workspace
        </Link>
      </section>
    </Shell>
  );
}
