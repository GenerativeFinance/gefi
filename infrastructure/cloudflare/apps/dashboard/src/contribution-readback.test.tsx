import React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { legacyScoreEvidence } from "../../../workers/api/src/handlers/federation/score-evidence.js";
import { describeContributionEvidence } from "./api/contribution-evidence.js";
import { createLiveClient } from "./api/live-client.js";
import { stubClient } from "./api/stub-client.js";
import { AuthProvider } from "./auth/AuthContext.js";
import FederationStatus from "./pages/FederationStatus/index.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("tenant contribution readback", () => {
  it("reads the tenant path, unwraps the Worker envelope, and retains per-row evidence", async () => {
    const tenantId = "tenant/with space";
    const contributions = [
      { tenantId, roundId: "round-1", score: 0.25, scoreEvidence: legacyScoreEvidence(0) },
      { tenantId, roundId: "round-2", score: -0.08, scoreEvidence: legacyScoreEvidence(8) },
      { tenantId, roundId: "round-3", score: 0.73 },
    ];
    const fetcher = vi.fn(async () => Response.json({ ok: true, tenant_id: tenantId, contributions }));
    vi.stubGlobal("fetch", fetcher);
    const client = createLiveClient(() => "fixture-token", "https://api.invalid");

    await expect(client.getTenantContributions(tenantId)).resolves.toEqual(contributions);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      "https://api.invalid/v1/federation/contributions/tenant%2Fwith%20space",
      { headers: { Authorization: "Bearer fixture-token", "Content-Type": "application/json" } },
    );
  });

  it.each([
    { ok: true, tenant_id: "other", contributions: [] },
    { ok: true, tenant_id: "tenant-a", contributions: [{ tenantId: "other", roundId: "round-1", score: 1 }] },
    { ok: true, tenant_id: "tenant-a", contributions: [{ tenantId: "tenant-a", roundId: "round-1", score: "1" }] },
    { ok: true, tenant_id: "tenant-a", contributions: {} },
  ])("rejects malformed or cross-tenant responses %#", async (payload) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(payload)));
    const client = createLiveClient(() => null, "https://api.invalid");
    await expect(client.getTenantContributions("tenant-a")).rejects.toMatchObject({ status: 502, code: "invalid_contributions_response" });
  });

  it("surfaces the Worker's authorization error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: false, error: "forbidden" }, { status: 403 })));
    const client = createLiveClient(() => null, "https://api.invalid");
    await expect(client.getTenantContributions("tenant-a")).rejects.toMatchObject({ status: 403, code: "forbidden" });
  });

  it("reads evaluation and eligibility independently from a recognized method", () => {
    expect(describeContributionEvidence(legacyScoreEvidence(-1))).toMatchObject({
      method: "Method evidence unavailable", hasKnownScore: false, evaluation: "Not run", payout: "Ineligible",
    });
    expect(describeContributionEvidence({ ...legacyScoreEvidence(0), heldOutEvaluation: undefined, payoutEligible: true }))
      .toMatchObject({ method: "Declared sample-count share", evaluation: "Unavailable", payout: "Eligibility unavailable" });
  });
});

describe("federation dashboard contribution evidence", () => {
  it("shows both supported methods and missing evidence for the same tenant across rounds", async () => {
    const calls = vi.spyOn(stubClient, "getTenantContributions");
    const user = userEvent.setup();
    render(<AuthProvider><FederationStatus /></AuthProvider>);
    const selectRound = async (round: number) => {
      await user.click(await screen.findByRole("button", { name: `View contribution evidence for round ${round}` }));
      return within(screen.getByRole("region", { name: `Contribution evidence for round ${round}` }));
    };

    const declared = await selectRound(10);
    expect(await declared.findByText("Declared sample-count share")).toBeVisible();
    expect(declared.getByText("Share of unverified, self-reported sample counts.")).toBeVisible();
    expect(declared.getByText("Not run")).toBeVisible();
    expect(declared.getByText("Ineligible")).toBeVisible();
    expect(declared.getByText("0.25")).toBeVisible();

    const alignment = await selectRound(9);
    expect(await alignment.findByText("Experimental consensus alignment")).toBeVisible();
    expect(alignment.getByText(/target derived from participant updates/)).toBeVisible();
    expect(alignment.getByText("Not run")).toBeVisible();
    expect(alignment.getByText("Ineligible")).toBeVisible();
    expect(alignment.getByText("-0.08")).toBeVisible();
    expect(screen.queryByText("0.25")).toBeNull();

    const missing = await selectRound(8);
    expect(await missing.findByText("Method evidence unavailable")).toBeVisible();
    expect(missing.getAllByText("Unavailable")).toHaveLength(2);
    expect(missing.getByText("Eligibility unavailable")).toBeVisible();
    expect(missing.queryByText("0.73")).toBeNull();
    expect(missing.queryByText("Ineligible")).toBeNull();
    expect(calls.mock.calls).toEqual([["tenant-acme"], ["tenant-acme"], ["tenant-acme"]]);
    expect(screen.queryByText(/Shapley Score|Reward \(ETH\)|Leaderboard/)).toBeNull();
  });

  it("shows an empty result when the returned round or tenant differs", async () => {
    vi.spyOn(stubClient, "getTenantContributions").mockResolvedValue([
      { tenantId: "other-tenant", roundId: "round-0001", score: 1, scoreEvidence: legacyScoreEvidence(0) },
      { tenantId: "tenant-acme", roundId: "round-0002", score: 1, scoreEvidence: legacyScoreEvidence(0) },
    ]);
    render(<AuthProvider><FederationStatus /></AuthProvider>);
    await userEvent.click(await screen.findByRole("button", { name: "View contribution evidence for round 10" }));
    expect(await screen.findByText("No contribution record for this tenant in the returned history.")).toBeVisible();
    expect(screen.queryByText("Declared sample-count share")).toBeNull();
  });
});
