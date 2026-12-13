import { RelayConfigurationError, relayConfigFromEnvironment, startIdentityRelay } from "./identity-relay.js";

// Operator entry point: `pnpm --filter @gefi/api identity-relay`. See docs/canonical-authorization.md.
try {
  const config = relayConfigFromEnvironment(process.env);
  const relay = await startIdentityRelay(config);
  // Paths and the upstream origin are operator configuration; neither is logged.
  console.log("gefi identity relay listening; forwarding POST /v1/verify to the configured gefi-auth origin");
  let stopping = false;
  const stop = (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    void relay.close().then(() => { console.log(`gefi identity relay stopped (${signal})`); process.exit(0); });
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
} catch (error) {
  console.error(error instanceof RelayConfigurationError ? error.message : "The identity relay could not start");
  process.exit(1);
}
