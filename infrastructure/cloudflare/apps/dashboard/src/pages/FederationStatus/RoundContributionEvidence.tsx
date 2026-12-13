import React from "react";
import { Spinner } from "@gefi/ui/Spinner.js";
import type { FederationRound } from "../../api/client.js";
import { describeContributionEvidence } from "../../api/contribution-evidence.js";
import { stubClient } from "../../api/stub-client.js";
import { useApi } from "../../hooks/useApi.js";

export function RoundContributionEvidence({ tenantId, round }: { tenantId: string; round: FederationRound }): React.ReactElement {
  const contributions = useApi(() => stubClient.getTenantContributions(tenantId), [tenantId]);
  const row = contributions.data?.find((entry) => entry.tenantId === tenantId && entry.roundId === round.id);
  const evidence = row ? describeContributionEvidence(row.scoreEvidence) : null;

  return (
    <section id="round-contribution" aria-labelledby="round-contribution-title" className="gf-card" style={{ marginTop: "var(--space-5)" }}>
      <h2 className="gf-card__title" id="round-contribution-title">Contribution evidence for round {round.roundNumber}</h2>
      <p>Reference fixture · tenant {tenantId}</p>
      {contributions.isLoading ? <Spinner /> : contributions.error ? (
        <p role="alert">Contribution history is unavailable.</p>
      ) : row && evidence ? (
        <dl>
          <dt>Recorded method</dt>
          <dd><strong>{evidence.method}</strong>{evidence.detail && <div>{evidence.detail}</div>}</dd>
          <dt>Recorded score</dt><dd className="num">{evidence.hasKnownScore ? row.score : "Unavailable"}</dd>
          <dt>Held-out evaluation</dt><dd>{evidence.evaluation}</dd>
          <dt>Payout eligibility</dt><dd>{evidence.payout}</dd>
        </dl>
      ) : <p role="status">No contribution record for this tenant in the returned history.</p>}
    </section>
  );
}
