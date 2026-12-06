import { describe, it, expect } from "vitest";
import { REFERENCE_ASSURANCE } from "../../../packages/federation/src/reference-assurance.js";
import { DASHBOARD_ASSURANCE, CAPABILITY_ROWS, STATUS_TEXT, attestationClaim } from "./assurance.js";

describe("dashboard assurance mirrors the API", () => {
  it("shows exactly the reference capability states the API returns", () => {
    expect(DASHBOARD_ASSURANCE).toEqual(REFERENCE_ASSURANCE);
    expect(CAPABILITY_ROWS.map(row => row.key).sort()).toEqual(Object.keys(REFERENCE_ASSURANCE).sort());
  });
  it("labels every status the API can report, so no badge renders empty", () => {
    for (const status of Object.values(REFERENCE_ASSURANCE)) expect(STATUS_TEXT[status], status).toBeTruthy();
  });
  it("never turns a hardware label into verified attestation", () => {
    for (const kind of ["sgx", "nitro", "SGX", "verified"]) expect(attestationClaim(kind)).toMatch(/unverified$/);
    expect(attestationClaim("stub")).toBe("none claimed");
  });
});
