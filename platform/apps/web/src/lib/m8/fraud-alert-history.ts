import fixture from "./fraud-alert-history-fixture.json";

/**
 * #123 read-only decision history for retained GF-M10 development alerts. Each history shows what
 * one synthetic alert's decision could use at its cutoff and what a later cutoff shows, without
 * rewriting the decision. Nothing here rescores, labels, escalates or blocks a payment.
 */
type Separation = { cutoff: string; status: string; pathEntities: string[] | null; pathEdgeIds: string[] | null; withheldPathEdgeIds: string[] | null };
export type AlertHistory = {
  id: string; label: string; caseId: string; inputSha256: string; transactionId: string; payer: string;
  splitAt: string; evaluationEnd: string;
  bridge: { edgeId: string; at: string; from: string; to: string } | null;
  decision: {
    at: string; rank: number; ruleScore: number; payerHistory: string; amountMinor: string;
    points: { rule: string; points: number; supportingEdgeIds: string[] }[];
    label: "fraud" | "legit" | null; labelAvailable: boolean;
  };
  separationAtDecision: Separation | null;
  separationLater: Separation | null;
  lateLabel: { label: string; labelledAt: string } | null;
};
export const alertHistories = fixture as unknown as {
  dataKind: "synthetic_development"; stage: string; currency: string; minorDigits: number;
  source: { revision: string; profile: string; result: string; resultSha256: string; resultCanonicalSha256: string };
  histories: AlertHistory[];
};

/** Demo perspectives only. Choosing one never changes anyone's real access. */
export const PERSPECTIVES = {
  investigator: { name: "Fraud investigator", detail: "Demo perspective with evidence access: sees edges, entities and identity paths." },
  viewer: { name: "Workspace viewer", detail: "Demo perspective without evidence access: sees outcomes and times only." },
} as const;
export type Perspective = keyof typeof PERSPECTIVES;

export type HistorySelection =
  | { kind: "index"; perspective: Perspective }
  | { kind: "history"; history: AlertHistory; perspective: Perspective }
  | { kind: "unavailable"; perspective: Perspective; reason: string };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? undefined : value);

export function historySelection(alert: string | string[] | undefined, as: string | string[] | undefined): HistorySelection {
  const perspectiveValue = one(as) ?? "investigator";
  const perspective: Perspective = perspectiveValue in PERSPECTIVES ? perspectiveValue as Perspective : "viewer";
  if (one(as) !== undefined && !(perspectiveValue in PERSPECTIVES))
    return { kind: "unavailable", perspective, reason: "This perspective is not one of the demo perspectives. Evidence stays withheld." };
  if (alert === undefined) return { kind: "index", perspective };
  const history = alertHistories.histories.find(item => item.id === one(alert));
  return history ? { kind: "history", history, perspective }
    : { kind: "unavailable", perspective, reason: "No retained alert history has this identifier." };
}

export const historyHref = (id: string | null, perspective: Perspective) => {
  const query = new URLSearchParams();
  if (id) query.set("alert", id);
  if (perspective !== "investigator") query.set("as", perspective);
  const text = query.toString();
  return `/models/fraud-graph/alert-history${text ? `?${text}` : ""}`;
};

export type TimelineEntry = { at: string; title: string; detail: string; afterDecision: boolean; evidence: string | null };

const statusText: Record<string, string> = {
  holdout_connected_to_training: "connected to a training account",
  disconnected_holdout_verified: "separated from training accounts",
};

/** Retained facts in time order. Entries after the decision are marked as not used by it. */
export function historyTimeline(history: AlertHistory): TimelineEntry[] {
  const { decision } = history;
  const after = (at: string) => Date.parse(at) >= Date.parse(decision.at);
  const entries: TimelineEntry[] = [];
  if (history.bridge) {
    const admitted = !after(history.bridge.at);
    entries.push({
      at: history.bridge.at, afterDecision: !admitted,
      title: admitted ? "Device bridge admitted before the decision" : "Device bridge recorded at or after the decision",
      detail: admitted ? "Shared-device evidence available to the decision." : "Not admitted at the decision; edges at or after a cutoff cannot enter its score or evidence.",
      evidence: `${history.bridge.edgeId}: ${history.bridge.from} → ${history.bridge.to}`,
    });
  }
  entries.push({
    at: decision.at, afterDecision: false,
    title: `Alert decision · rank ${decision.rank} · ${decision.ruleScore} uncalibrated rule points`,
    detail: decision.points.length ? `Rules met: ${decision.points.map(point => `${point.rule.replace("rule:", "")} (${point.points})`).join(", ")}.`
      : `No rule met. The payer is ${decision.payerHistory}, so its score is a default, not an observation.`,
    evidence: decision.points.length ? decision.points.map(point => `${point.rule}: ${point.supportingEdgeIds.join(", ")}`).join(" · ") : null,
  });
  if (history.separationAtDecision) {
    const separation = history.separationAtDecision;
    entries.push({
      at: separation.cutoff, afterDecision: false,
      title: `Identity check at the decision: ${statusText[separation.status] ?? separation.status}`,
      detail: separation.withheldPathEdgeIds ? "A path to a training account exists only through edges withheld at this cutoff." : "Checked over admitted edges only.",
      evidence: separation.pathEntities ? `Path ${separation.pathEntities.join(" → ")} via ${separation.pathEdgeIds!.join(", ")}`
        : separation.withheldPathEdgeIds ? `Withheld path edges ${separation.withheldPathEdgeIds.join(", ")}` : null,
    });
  }
  if (history.separationLater) {
    const separation = history.separationLater;
    entries.push({
      at: separation.cutoff, afterDecision: true,
      title: `Identity check at the later cutoff: ${statusText[separation.status] ?? separation.status}`,
      detail: "A later view. It does not change the decision's score, rank or evidence.",
      evidence: separation.pathEntities ? `Path ${separation.pathEntities.join(" → ")} via ${separation.pathEdgeIds!.join(", ")}` : null,
    });
  }
  if (history.lateLabel) {
    entries.push({
      at: history.lateLabel.labelledAt, afterDecision: true,
      title: `Delayed adjudication received: ${history.lateLabel.label}`,
      detail: "Admitted exactly at evaluation end, so it is not counted. The evaluation keeps this alert unlabelled.",
      evidence: null,
    });
  } else {
    entries.push({
      at: history.evaluationEnd, afterDecision: true,
      title: decision.labelAvailable ? `By evaluation end: adjudication ${decision.label} admitted earlier` : "By evaluation end: no adjudication admitted",
      detail: "Evaluation counts adjudications admitted strictly before evaluation end. The retained trace does not give the admission time.",
      evidence: null,
    });
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => Date.parse(a.entry.at) - Date.parse(b.entry.at) || a.index - b.index)
    .map(({ entry }) => entry);
}

export type Uncertainty = { state: "separation_failed" | "inconclusive" | "consistent"; heading: string; detail: string };

/** What a reviewer may conclude. Missing or later-arriving evidence never resolves to a finding. */
export function historyUncertainty(history: AlertHistory): Uncertainty {
  if (history.lateLabel)
    return { state: "inconclusive", heading: "Inconclusive · no adjudication counted",
      detail: `The only adjudication (${history.lateLabel.label}) was admitted exactly at evaluation end. The evaluation treats this alert as unlabelled; the delayed label is shown, not counted.` };
  const atDecision = history.separationAtDecision?.status;
  const later = history.separationLater?.status;
  if (atDecision === "holdout_connected_to_training")
    return { state: "separation_failed", heading: "Separation failed at the decision",
      detail: "The decision's evidence already connected this payer to a training account. Results for this alert cannot count as a disconnected holdout." };
  if (atDecision === "disconnected_holdout_verified" && later === "holdout_connected_to_training")
    return { state: "inconclusive", heading: "Inconclusive · connected only after the decision",
      detail: "Separated at the decision, connected at the later cutoff by an edge recorded at or after the decision. The recorded decision stays as made; the later connection is not used by it and resolves nothing on its own." };
  return { state: "consistent", heading: "Decision and later evidence agree", detail: "The later cutoff shows the same separation as the decision." };
}
