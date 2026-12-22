import { describe, expect, it } from "vitest";
import {
  evaluateFundingScope, fundingInstruments, type FundingScopeRequest, type FundingScopeRule,
} from "./funding-scope-reference";

const context: FundingScopeRule["context"] = {
  tenantId: "fixture-tenant", sellerId: "fictional-seller", institutionId: "fictional-institution",
  territory: "fixture-territory", projectRole: "analyst", intendedUse: "research-grant-review",
  compensation: "none", instrument: "grant", action: "review",
};
const request: FundingScopeRequest = {
  ...context, mode: "isolated_fixture", dataClass: "synthetic", evaluatedOn: "2027-02-01",
};
const rule: FundingScopeRule = {
  context, revision: "test-policy-v1", reviewRef: "synthetic-review-1",
  effectiveFrom: "2027-02-01", effectiveUntilExclusive: "2027-03-01", disposition: "allow_fixture_review",
};

describe("isolated grant scope reference", () => {
  it("returns only the operator-facing evidence fields for the exact fixture review", () => {
    expect(evaluateFundingScope(request, [rule])).toEqual({
      outcome: "fixture_review_permitted", reason: "isolated_review_only",
      tenantId: "fixture-tenant", instrument: "grant", action: "review", evaluatedOn: "2027-02-01",
      policyRevision: "test-policy-v1", reviewRef: "synthetic-review-1",
    });
  });

  it.each([
    { tenantId: "other-tenant" }, { territory: "other-region" }, { institutionId: "other-institution" },
    { sellerId: "other-seller" }, { projectRole: "reviewer" }, { intendedUse: "different-use" },
  ])("requires a matching review scope for %o", change => {
    expect(evaluateFundingScope({ ...request, ...change }, [rule]).reason).toBe("scope_not_reviewed");
  });

  it.each([
    { mode: "pilot" }, { mode: "institutional" }, { dataClass: "customer_financial" },
    { action: "read" }, { action: "change" }, { action: "download" }, { action: "queue" },
    { compensation: "fixed_service_fee" },
  ])("never releases a fixture rule for %o", change => {
    expect(evaluateFundingScope({ ...request, ...change }, [rule]).reason).toBe("outside_fixture_scope");
  });

  it("keeps the funding instruments separate", () => {
    for (const instrument of fundingInstruments.filter(name => name !== "grant")) {
      expect(evaluateFundingScope({ ...request, instrument }, [
        { ...rule, context: { ...context, instrument } },
      ]).outcome).toBe("blocked");
    }
  });

  it("blocks missing, expired, future and conflicting reviews", () => {
    expect(evaluateFundingScope(request, []).reason).toBe("scope_not_reviewed");
    expect(evaluateFundingScope({ ...request, evaluatedOn: "2027-01-31" }, [rule]).reason).toBe("scope_review_inactive");
    expect(evaluateFundingScope({ ...request, evaluatedOn: "2027-03-01" }, [rule]).reason).toBe("scope_review_inactive");
    expect(evaluateFundingScope(request, [rule, { ...rule, revision: "v2", disposition: "block" }]).reason)
      .toBe("scope_review_conflict");
    expect(evaluateFundingScope(request, [{ ...rule, revision: "denied-v1", disposition: "block" }])).toMatchObject({
      reason: "blocked_by_review", policyRevision: "denied-v1",
    });
  });

  it("blocks each gated action for analysts, reviewers, owners, admins and viewers", () => {
    for (const projectRole of ["analyst", "reviewer", "owner", "administrator", "viewer"]) {
      for (const action of [
        "investor_introduction", "lender_introduction", "personalized_advice", "securities_placement", "transaction_fee",
        "order_routing", "escrow", "payment", "payout", "external_submission", "partner_referral",
      ]) {
        expect(evaluateFundingScope({ ...request, projectRole, action }, [
          { ...rule, context: { ...context, projectRole, action } },
        ]).reason).toBe("activity_disabled");
      }
    }
    expect(evaluateFundingScope({ ...request, compensation: "transaction_fee" }, [rule]).reason).toBe("activity_disabled");
  });

  it("fails closed on invalid clocks, unexpected actions and counsel payload fields", () => {
    expect(evaluateFundingScope({ ...request, evaluatedOn: "2027-02-29" }, [rule]).reason).toBe("invalid_request");
    expect(evaluateFundingScope({ ...request, action: "send_files" }, [rule]).reason).toBe("invalid_request");
    const blocked = evaluateFundingScope(request, [{ ...rule, counselDocument: "confidential fixture" }]);
    expect(blocked.reason).toBe("invalid_policy");
    expect(JSON.stringify(blocked)).not.toContain("confidential fixture");
  });
});
