export type RuntimeConfig = {
  mode: "demo" | "production";
  port: number;
  databaseUrl?: string;
  quantUrl: string;
  verifierUrl: string;
};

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

export function readRuntimeConfig(env: NodeJS.ProcessEnv): RuntimeConfig {
  if (env.GEFI_MODE !== "demo" && env.GEFI_MODE !== "production") {
    throw new Error("GEFI_MODE must explicitly be demo or production; no implicit memory/stub mode");
  }
  const production = env.GEFI_MODE === "production";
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
  return {
    mode: env.GEFI_MODE, port, databaseUrl,
    verifierUrl: serviceUrl("ZK_VERIFIER_URL", env.ZK_VERIFIER_URL ?? (production ? undefined : "http://127.0.0.1:8092"), production),
    quantUrl: serviceUrl("QUANT_ENGINE_URL", env.QUANT_ENGINE_URL ?? (production ? undefined : "http://127.0.0.1:8090"), production),
  };
}

export function requireSupportedRuntime(config: RuntimeConfig): void {
  if (config.mode === "production") {
    // A configured database is not a durable repository, and a listening
    // verifier is not genuine proof verification. Never silently start the
    // current memory-backed API as production even with valid-looking URLs.
    throw new Error("Production startup is unavailable: durable API repositories (#59) and genuine proof verification (#75) are not implemented; use GEFI_MODE=demo only for an explicit simulation");
  }
}
