/**
 * Legacy demonstration reservation counter. This does not calculate RDP or
 * establish differential privacy. The protected-scope ledger consumes the
 * supported external accountant separately; ordinary release stays blocked.
 */
export type PrivacyBudgetState = {
  modelId: string;
  epsilonTotal: number;
  epsilonSpent: number;
  delta: number;
  accountantVersion: string;
  updatedAt: Date;
};

export function createBudget(
  modelId: string,
  epsilonTotal = 4.0,
  delta = 1e-5,
): PrivacyBudgetState {
  return {
    modelId,
    epsilonTotal,
    epsilonSpent: 0,
    delta,
    accountantVersion: "gefi-rdp-basic-v0",
    updatedAt: new Date(),
  };
}

export function canSpend(budget: PrivacyBudgetState, epsilon: number): boolean {
  return Number.isFinite(epsilon) && epsilon > 0 && budget.epsilonSpent + epsilon <= budget.epsilonTotal + 1e-12;
}

export function spendEpsilon(budget: PrivacyBudgetState, epsilon: number): PrivacyBudgetState {
  if (!canSpend(budget, epsilon)) {
    throw new Error("privacy_budget_exhausted");
  }
  budget.epsilonSpent += epsilon;
  budget.updatedAt = new Date();
  return budget;
}

export function remaining(budget: PrivacyBudgetState): number {
  return Math.max(0, budget.epsilonTotal - budget.epsilonSpent);
}
