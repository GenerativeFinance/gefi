/**
 * Demo licence for one marketplace version (#106). Three questions stay separate:
 *
 * - Entitlement: may this workspace use the version, and until when? (a demo record, never a charge)
 * - Execution: can the version actually run here, and where? (depends on the runtime, not on the licence)
 * - Capital: how much money does the licence put to work? (always none; a paper account is funded separately)
 *
 * A licence can be in force while nothing can run (MDL-0012), and a runnable model can be
 * unlicensed. Nothing here talks to a billing service: there is no approved price, so a paid
 * subscription cannot start and no charge, invoice or refund is ever shown.
 */
import { PF_01 } from "./fixtures.ts";
import { MODELS, type ModelRecord } from "./model-workspace.ts";
import { marketListing } from "./marketplace.ts";

export const DEMO_TODAY = "2026-12-07";
export const TRIAL_DAYS = 14;

export type EntitlementState = "none" | "trial" | "paused" | "canceled_at_period_end" | "expired";

export const ENTITLEMENT_LABEL: Record<EntitlementState, string> = {
  none: "No entitlement",
  trial: "Demo trial",
  paused: "Paused",
  canceled_at_period_end: "Cancelled at period end",
  expired: "Expired",
};

/** The taxonomy the brief asks for, with what each state means for access. "Active (paid)" cannot occur. */
export const ENTITLEMENT_TAXONOMY: ReadonlyArray<{ state: EntitlementState | "active"; label: string; access: string; supported: boolean }> = [
  { state: "trial", label: "Demo trial", access: `Research use for ${TRIAL_DAYS} days. No price, no charge.`, supported: true },
  { state: "active", label: "Active (paid)", access: "Not available: no price or term has been approved, and no payment provider is connected.", supported: false },
  { state: "paused", label: "Paused", access: "No use while paused. The end date does not move.", supported: true },
  { state: "canceled_at_period_end", label: "Cancelled at period end", access: "Use continues until the end date, then stops. Can be undone before then.", supported: true },
  { state: "expired", label: "Expired", access: "No use. Ending does not delete results already made.", supported: true },
];

export type Licence = Readonly<{
  modelId: string;
  version: string;
  state: EntitlementState;
  id: string | null;
  start: string | null;
  end: string | null;
  /** The demo calendar date; advanced only by the "move to the end date" simulation. */
  today: string;
  /** An entitlement this version already used, from the marketplace fixtures. */
  previous: { id: string; ended: string } | null;
}>;

export type LicenceAction = "start_trial" | "pause" | "resume" | "cancel" | "undo_cancel" | "reach_end";

export const ACTION_LABEL: Record<LicenceAction, string> = {
  start_trial: `Start ${TRIAL_DAYS}-day demo trial`,
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel at period end",
  undo_cancel: "Keep the trial (undo cancel)",
  reach_end: "Simulate reaching the end date",
};

export type LicenceResult = Readonly<{ licence: Licence; done: boolean; message: string }>;

const model = (id: string): ModelRecord => {
  const record = MODELS.find((m) => m.id === id);
  if (!record) throw new Error(`No model ${id}`);
  return record;
};

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dateText(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function startLicence(modelId: string): Licence {
  const record = model(modelId);
  const entitlement = marketListing(modelId).entitlement;
  return {
    modelId,
    version: record.version,
    state: "none",
    id: null,
    start: null,
    end: null,
    today: DEMO_TODAY,
    previous: entitlement.state === "expired" ? { id: entitlement.id, ended: entitlement.ended } : null,
  };
}

export function availableLicenceActions(l: Licence): LicenceAction[] {
  switch (l.state) {
    case "none":
      return ["start_trial"];
    case "trial":
      return ["pause", "cancel", "reach_end"];
    case "paused":
      return ["resume", "reach_end"];
    case "canceled_at_period_end":
      return ["undo_cancel", "reach_end"];
    case "expired":
      return [];
  }
}

/** Applies one action. Refusals return the unchanged licence and say why and what to do instead. */
export function licenceAct(l: Licence, action: LicenceAction): LicenceResult {
  const refuse = (message: string): LicenceResult => ({ licence: l, done: false, message });
  if (!availableLicenceActions(l).includes(action)) {
    if (action === "start_trial" && l.state === "expired")
      return refuse(`This trial has ended. A second demo trial for v${l.version} is not offered; ask the publisher about terms.`);
    return refuse(`${ACTION_LABEL[action]} is not possible while the entitlement is ${ENTITLEMENT_LABEL[l.state].toLowerCase()}.`);
  }
  switch (action) {
    case "start_trial": {
      if (l.previous)
        return refuse(
          `This workspace already used a demo entitlement for ${l.modelId} (${l.previous.id}, ended ${l.previous.ended}). A new trial is not offered; ask the publisher about terms.`,
        );
      const end = addDays(l.today, TRIAL_DAYS);
      const licence = { ...l, state: "trial" as const, id: `ENT-DEMO-${l.modelId.slice(4)}-T1`, start: l.today, end };
      return { licence, done: true, message: `Demo trial ${licence.id} started for v${l.version}. It ends ${dateText(end)}. Nothing was charged.` };
    }
    case "pause":
      return { licence: { ...l, state: "paused" }, done: true, message: `Paused. Research use stops until you resume; the end date stays ${dateText(l.end!)}.` };
    case "resume":
      return { licence: { ...l, state: "trial" }, done: true, message: `Resumed. Research use continues until ${dateText(l.end!)}.` };
    case "cancel":
      return { licence: { ...l, state: "canceled_at_period_end" }, done: true, message: `Cancelled at period end. Research use continues until ${dateText(l.end!)}, then stops.` };
    case "undo_cancel":
      return { licence: { ...l, state: "trial" }, done: true, message: `Cancellation undone. The trial continues until ${dateText(l.end!)}.` };
    case "reach_end":
      return {
        licence: { ...l, state: "expired", today: l.end! },
        done: true,
        message: `Demo date moved to ${dateText(l.end!)}. ${l.id} has expired; results already made are kept.`,
      };
  }
}

export type Availability = Readonly<{ allowed: boolean; reason: string }>;

/** Execution depends on two independent things: an entitlement in force and a runtime that exists. */
export function executionState(l: Licence): { research: Availability; paper: Availability; live: Availability; runtime: string } {
  const record = model(l.modelId);
  const inForce = l.state === "trial" || l.state === "canceled_at_period_end";
  const runtime = record.capability === "local_fixture" ? "Bounded local fixture calculator in this browser" : `Not connected: ${record.reason}`;
  const entitlementReason =
    l.state === "none" ? "No entitlement for this version." : l.state === "paused" ? "The entitlement is paused." : l.state === "expired" ? `The entitlement ended ${dateText(l.end!)}.` : "";
  const research: Availability = !inForce
    ? { allowed: false, reason: entitlementReason }
    : record.capability !== "local_fixture"
      ? { allowed: false, reason: `Licensed, but nothing can run here. ${record.reason}.` }
      : { allowed: true, reason: "Runs the sample calculation in the research workspace (Model Builder)." };
  return {
    runtime,
    research,
    paper: {
      allowed: false,
      reason: record.capability === "local_fixture" ? "This is a cash-flow model; it produces no orders for a paper portfolio." : "No runtime, so no signals for a paper portfolio.",
    },
    live: { allowed: false, reason: "Live execution is not implemented. A licence never routes to live trading." },
  };
}

/** Capital is never touched by a licence. The paper account's fixture cash is shown unchanged as proof. */
export function capitalAllocation() {
  return {
    allocated: 0,
    statement: "None. A licence grants use of a model version; it does not move or reserve money.",
    paperCash: PF_01.cash,
  };
}
