import { createHash, randomBytes } from "node:crypto";

/**
 * Test-only stand-in for Session 04's transport coordinator at its release hook. It follows the published
 * policy: open an attempt, send only on a matching 2xx with time left on the lease, then record the outcome.
 * `crash` holds the process at a boundary so the test can SIGKILL it there.
 */
type Fixture = {
  apiUrl: string; token: string; grantId: string; receiverUrl: string; content: string; transportEpoch: string;
  bindingHash: string; contextDigest: string; recipientFingerprint: string; crash: "after-open" | "after-send" | null;
};

async function call(fixture: Fixture, body: unknown) {
  const response = await fetch(`${fixture.apiUrl}/internal/v1/transport-grants/${fixture.grantId}`, {
    method: "POST", headers: { authorization: `Bearer ${fixture.token}`, "content-type": "application/json" },
    body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(8_000),
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

const hold = () => new Promise<never>(() => { setInterval(() => undefined, 60_000); });

async function run() {
  const fixture = JSON.parse(process.argv[2]) as Fixture;
  for (const url of [fixture.apiUrl, fixture.receiverUrl]) {
    if (new URL(url).hostname !== "127.0.0.1") throw new Error("This fixture requires local endpoints");
  }
  const attemptNonce = randomBytes(32).toString("hex");
  const opened = await call(fixture, { command: "open_attempt", bindingHash: fixture.bindingHash, contextDigest: fixture.contextDigest,
    recipientFingerprint: fixture.recipientFingerprint, transportEpoch: fixture.transportEpoch, attemptNonce });
  if (opened.status !== 201 && opened.status !== 200) {
    // Fail closed: no grant, no send.
    console.log(`refused:${String(opened.body.error)}`);
    return;
  }
  const attemptNumber = opened.body.attemptNumber as number;
  const leaseLeft = Date.parse(String(opened.body.leaseUntil)) - Date.now();
  const outcome = async (value: string, detailCode: string) => {
    const result = await call(fixture, { command: "record_outcome", attemptNumber, attemptNonce, outcome: value, detailCode });
    console.log(`recorded:${attemptNumber}:${value}:${result.status}`);
  };
  if (opened.body.bindingHash !== fixture.bindingHash || opened.body.recipientFingerprint !== fixture.recipientFingerprint ||
    createHash("sha256").update(fixture.content).digest("hex") !== opened.body.artifactDigest || leaseLeft < 500) {
    await outcome("not_sent", "attempt_binding_unusable");
    return;
  }
  console.log(`opened:${attemptNumber}`);
  if (fixture.crash === "after-open") await hold();
  try {
    const response = await fetch(fixture.receiverUrl, { method: "POST", body: fixture.content, redirect: "error",
      headers: { "content-type": "application/octet-stream" }, signal: AbortSignal.timeout(Math.max(1, leaseLeft - 100)) });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`receiver_${response.status}`);
  } catch {
    await outcome("send_error", "receiver_unavailable");
    return;
  }
  console.log(`sent:${attemptNumber}`);
  if (fixture.crash === "after-send") await hold();
  await outcome("handed_off", "receiver_accepted");
}

run().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
