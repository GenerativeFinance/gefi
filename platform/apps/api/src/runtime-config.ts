import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { P0_GATE_ROWS } from "./release-gate-rows.generated.js";

export type RuntimeMode = "demo" | "staging" | "production";
export type RuntimeConfig = {
  mode: RuntimeMode;
  port: number;
  databaseUrl?: string;
  quantUrl: string;
  verifierUrl: string;
  /** Staging only: the address `serve.ts` binds (`GEFI_BIND_HOST`). */
  bindHost?: string;
};

/**
 * The committed reference to the security gate review record that authorizes production (#1287), as a file name
 * under platform/docs/security/gate-reviews/. `null` until a real review records "go"; never set by a session.
 */
export const PRODUCTION_GATE_RECORD: string | null = null;
export const GATE_REVIEW_DIRECTORY = new URL("../../../docs/security/gate-reviews/", import.meta.url);

/** A missing staging precondition, named so operators and tests can tell them apart. */
export class StagingPreconditionError extends Error {
  constructor(public precondition: string, detail: string) { super(`${precondition}: ${detail}`); }
}

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const WILDCARD_HOSTS = new Set(["0.0.0.0", "::", "[::]", "*"]);

function serviceUrl(name: string, value: string | undefined, production: boolean): string {
  if (!value) throw new Error(`${name} is required`);
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`${name} must be an absolute HTTP(S) URL`); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash
      || url.pathname !== "/") throw new Error(`${name} must be an HTTP(S) origin without credentials, path, query or fragment`);
  const host = url.hostname.toLowerCase();
  if (production && (host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.")
      || ["[::1]", "[::]", "0.0.0.0"].includes(host))) {
    throw new Error(`${name} cannot use a loopback or wildcard address in production`);
  }
  return url.origin;
}

/** Staging starts only with every durable precondition; each missing one is refused by name (#1271). */
function stagingPreconditions(env: NodeJS.ProcessEnv, databaseUrl: string | undefined): string {
  if (!databaseUrl) throw new StagingPreconditionError("staging_database_required", "DATABASE_URL must name PostgreSQL; staging never uses memory storage");
  const organization = env.GEFI_ORGANIZATION_ID?.toLowerCase();
  if (!organization || !UUID.test(organization)) {
    throw new StagingPreconditionError("staging_organization_required", "GEFI_ORGANIZATION_ID must be a provisioned organization UUID");
  }
  if (!env.GEFI_IDENTITY_SOCKET || !env.GEFI_IDENTITY_AUDIENCE?.trim()) {
    throw new StagingPreconditionError("staging_identity_verifier_required", "GEFI_IDENTITY_SOCKET and GEFI_IDENTITY_AUDIENCE must name the private identity verifier");
  }
  if (!env.GEFI_IDENTITY_ENVIRONMENT?.trim()) {
    throw new StagingPreconditionError("staging_accepted_issuers_required", "GEFI_IDENTITY_ENVIRONMENT must select the accepted-issuer configuration (#1272)");
  }
  const bindHost = env.GEFI_BIND_HOST?.trim();
  if (!bindHost || WILDCARD_HOSTS.has(bindHost.toLowerCase())) {
    throw new StagingPreconditionError("staging_bind_host_required", "GEFI_BIND_HOST must name one private address; unset and wildcard addresses are refused");
  }
  if (!env.QUANT_ENGINE_URL || !env.ZK_VERIFIER_URL) {
    throw new StagingPreconditionError("staging_services_required", "QUANT_ENGINE_URL and ZK_VERIFIER_URL must be set explicitly; staging has no local defaults");
  }
  return bindHost;
}

export function readRuntimeConfig(env: NodeJS.ProcessEnv): RuntimeConfig {
  if (env.GEFI_MODE !== "demo" && env.GEFI_MODE !== "staging" && env.GEFI_MODE !== "production") {
    throw new Error("GEFI_MODE must explicitly be demo, staging or production; no implicit memory/stub mode");
  }
  const mode: RuntimeMode = env.GEFI_MODE;
  const production = mode === "production";
  if (production && env.NODE_ENV !== "production") throw new Error("Production mode requires NODE_ENV=production");
  const portText = env.PORT ?? "8787";
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }
  const databaseUrl = env.DATABASE_URL || undefined;
  if (production && !databaseUrl) throw new Error("DATABASE_URL is required in production");
  if (databaseUrl) {
    let url: URL;
    try { url = new URL(databaseUrl); } catch { throw new Error("DATABASE_URL must be a PostgreSQL URL"); }
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || url.pathname === "/") {
      throw new Error("DATABASE_URL must identify a PostgreSQL host and database");
    }
  }
  const bindHost = mode === "staging" ? stagingPreconditions(env, databaseUrl) : undefined;
  const local = mode === "demo";
  return {
    mode, port, databaseUrl,
    verifierUrl: serviceUrl("ZK_VERIFIER_URL", env.ZK_VERIFIER_URL ?? (local ? "http://127.0.0.1:8092" : undefined), production),
    quantUrl: serviceUrl("QUANT_ENGINE_URL", env.QUANT_ENGINE_URL ?? (local ? "http://127.0.0.1:8090" : undefined), production),
    ...(bindHost && { bindHost }),
  };
}

/** The address `serve.ts` listens on. Demo keeps its rule; staging binds only its configured address. */
export function bindHostname(config: RuntimeConfig, storage: "memory" | "postgres"): string {
  if (config.mode === "staging") {
    if (!config.bindHost || WILDCARD_HOSTS.has(config.bindHost.toLowerCase())) {
      throw new StagingPreconditionError("staging_bind_host_required", "GEFI_BIND_HOST must name one private address");
    }
    return config.bindHost;
  }
  // Durable demo state stays on loopback.
  return storage === "postgres" ? "127.0.0.1" : "0.0.0.0";
}

export type GateRecordCheck = { allowed: true; record: string } | { allowed: false; reason: string };

/** Production is permitted only by a committed reference to an existing `decision: go` review record (#1287). */
export function productionGate(
  reference: string | null = PRODUCTION_GATE_RECORD,
  read: (name: string) => string | undefined = name => {
    const file = new URL(name, GATE_REVIEW_DIRECTORY);
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  },
): GateRecordCheck {
  if (!reference) return { allowed: false, reason: "no security gate review record is referenced" };
  if (basename(reference) !== reference || !reference.endsWith(".md") || reference === "README.md") {
    return { allowed: false, reason: "the gate review reference must be one record file name" };
  }
  let text: string | undefined;
  try { text = read(reference); } catch { text = undefined; }
  if (text === undefined) return { allowed: false, reason: `gate review record ${reference} does not exist` };
  const decision = text.split(/\r?\n/, 1)[0]?.trim();
  if (decision !== "decision: go") return { allowed: false, reason: `gate review record ${reference} does not record "decision: go"` };
  return { allowed: true, record: reference };
}

export function openP0Rows(rows = P0_GATE_ROWS): string[] {
  return rows.filter(row => row.result !== "passed").map(row => row.id);
}

export function requireSupportedRuntime(config: RuntimeConfig, gate: GateRecordCheck = productionGate()): void {
  if (config.mode !== "production") return;
  if (gate.allowed) return;
  // Never silently start production: the security gate review (#1287) has not recorded "go".
  throw new Error(`Production startup is unavailable: ${gate.reason}. Open P0 security gate rows (platform/security/release-gates.json): ${openP0Rows().join(", ") || "none"}. Use GEFI_MODE=staging for durable pre-release testing or GEFI_MODE=demo for an explicit simulation`);
}
