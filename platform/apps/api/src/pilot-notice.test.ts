import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PILOT_NOTICE_VERSION, createsRun } from "./pilot-notice";

describe("pilot notice (#1293)", () => {
  it("names the version of the text the web app prints", () => {
    const web = readFileSync(new URL("../../web/src/lib/pilot-notice.ts", import.meta.url), "utf8");
    expect(web).toContain(`version: "${PILOT_NOTICE_VERSION}"`);
  });

  it("covers routes that start a run and leaves reads, reviews and sign-out open", () => {
    for (const path of ["/v1/projects/p/model-registry/v/runs", "/v1/financial/cash-runs", "/v1/projects/p/runs/r/replays", "/v1/projects/p/scenario-comparisons/c/resumptions", "/v1/ai/tools/anything",
      "/v1/projects/p/backtests/previews", "/v1/projects/p/backtests/comparisons", "/v1/projects/p/backtests/studies/s/versions/1/runs"]) {
      expect(createsRun("POST", path), path).toBe(true);
      expect(createsRun("GET", path), path).toBe(false);
    }
    for (const path of ["/v1/browser-sessions/current/acknowledgements", "/v1/browser-sessions/current/revocations", "/v1/financial/cash-runs/r/reviews", "/v1/projects/p/evidence-reviews"]) {
      expect(createsRun("POST", path), path).toBe(false);
    }
  });
});
