// #2314: what a stored runway says when no number of months exists. The state comes from the checked fields; nothing is estimated here.
import { outputRunwayOutcome } from "@gefi/schemas/domain/runway-outcome";

export const NO_NET_BURN = "No current net burn";

/** The sentences beside a runway without a number of months, or null when the run has one. */
export function runwayOutcomeNote(output: unknown): string[] | null {
  const outcome = outputRunwayOutcome(output);
  if (outcome.state === "finite") return null;
  if (outcome.state === "unavailable") return [`The runway of this run cannot be shown, because its stored fields are missing or do not agree (${outcome.reason}).`];
  const end = outcome.horizon.split("/")[1]!;
  return [
    "Monthly payments are not above monthly receipts at the start, so no number of months can be calculated. This leaves out growth, hiring, funding and dated payments.",
    outcome.zero_cash.state === "observed" ? `The dated projection still reaches zero cash on ${outcome.zero_cash.date}.`
      : `The dated projection does not reach zero cash before ${end}. It says nothing about later dates.`,
  ];
}
