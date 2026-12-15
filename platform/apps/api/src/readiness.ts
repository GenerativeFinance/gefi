import { createDb } from "@gefi/db";
import type { RuntimeConfig } from "./runtime-config.js";

export type Readiness = {
  ok: boolean;
  service: "gefi-api";
  mode: RuntimeConfig["mode"];
  storage: "memory" | "postgres";
  proofVerification: "simulation" | "unavailable";
  productionReady: false;
  dependencies: Record<string, "ready" | "unavailable" | "not_configured" | "not_configured_demo">;
};

export function createReadiness(config: RuntimeConfig, storage: Readiness["storage"] = "memory", checkIdentity?: () => Promise<void>) {
  const db = config.databaseUrl ? createDb(config.databaseUrl) : undefined;
  const timeoutMs = 2_000;
  async function httpReady(base: string, service: string): Promise<"ready" | "unavailable"> {
    try {
      const response = await fetch(`${base}/ready`, { signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
      if (!response.ok) return "unavailable";
      const result = await response.json();
      // The quant engine and proof verifier have only a demo mode. Staging accepts that report because it never
      // permits simulated proof success itself: its proofVerification is always "unavailable".
      return result.ok === true && result.service === service && result.mode === "demo" ? "ready" : "unavailable";
    } catch { return "unavailable"; }
  }
  return {
    async check(): Promise<Readiness> {
      const staging = config.mode === "staging";
      const database = async (): Promise<"ready" | "unavailable" | "not_configured" | "not_configured_demo"> => {
        if (!db) return staging ? "not_configured" : "not_configured_demo";
        const query = db.$client`select 1 as ready`;
        let timer: ReturnType<typeof setTimeout>;
        try {
          await Promise.race([
            query,
            new Promise((_, reject) => {
              timer = setTimeout(() => { void query.cancel(); reject(new Error("database_timeout")); }, timeoutMs);
            }),
          ]);
          return "ready";
        } catch { return "unavailable"; }
        finally { clearTimeout(timer!); }
      };
      const identityState = checkIdentity
        ? checkIdentity().then(() => "ready" as const, () => "unavailable" as const)
        : staging ? Promise.resolve("not_configured" as const) : undefined;
      const [postgres, quant, verifier, identity] = await Promise.all([
        database(), httpReady(config.quantUrl, "gefi-quant-engine"), httpReady(config.verifierUrl, "gefi-zk-verifier"),
        identityState,
      ]);
      const dependencies = { postgres, quant, verifier };
      const blocking = (state: string | undefined) => state === "unavailable" || state === "not_configured";
      return {
        ok: !blocking(identity) && !Object.values(dependencies).some(blocking) && !(staging && storage !== "postgres"),
        service: "gefi-api", mode: config.mode, storage,
        proofVerification: storage === "postgres" || staging ? "unavailable" : "simulation",
        productionReady: false, dependencies: { ...dependencies, ...(identity && { identity }) },
      };
    },
    async close() { await db?.$client.end({ timeout: 1 }); },
  };
}
