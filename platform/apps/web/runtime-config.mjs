/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ mode: "demo" | "staging" | "production", apiUrl: string, apiHeaders?: Record<string, string> }}
 */
export function readWebConfig(env) {
  // staging (#1293) is the pilot deployment: like production it needs an explicit, non-loopback API address.
  if (env.GEFI_MODE !== "demo" && env.GEFI_MODE !== "staging" && env.GEFI_MODE !== "production") {
    throw new Error("GEFI_MODE must explicitly be demo, staging or production");
  }
  const value = env.API_INTERNAL_URL ?? (env.GEFI_MODE === "demo" ? "http://127.0.0.1:8787" : undefined);
  if (!value) throw new Error(`API_INTERNAL_URL is required in ${env.GEFI_MODE}`);
  let url;
  try { url = new URL(value); } catch { throw new Error("API_INTERNAL_URL must be an absolute HTTP(S) origin"); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("API_INTERNAL_URL must be an HTTP(S) origin without credentials, path, query or fragment");
  }
  const host = url.hostname.toLowerCase();
  if (env.GEFI_MODE !== "demo" && (host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.")
      || ["[::1]", "[::]", "0.0.0.0"].includes(host))) {
    throw new Error(`API_INTERNAL_URL cannot use a loopback or wildcard address in ${env.GEFI_MODE}`);
  }
  const apiHeaders = readApiAccess(env, url);
  return { mode: env.GEFI_MODE, apiUrl: url.origin, ...(apiHeaders && { apiHeaders }) };
}

/**
 * The Cloudflare Access service token that lets this server, and nothing else, reach an API behind a tunnel (#1283).
 * @param {Record<string, string | undefined>} env
 * @param {URL} url
 */
function readApiAccess(env, url) {
  const id = env.API_ACCESS_CLIENT_ID;
  const secret = env.API_ACCESS_CLIENT_SECRET;
  if (id === undefined && secret === undefined) return;
  if (![id, secret].every((value) => value && /^[\x21-\x7e]+$/.test(value))) {
    throw new Error("API_ACCESS_CLIENT_ID and API_ACCESS_CLIENT_SECRET must be set together");
  }
  if (url.protocol !== "https:") throw new Error("API_ACCESS_CLIENT_SECRET is only sent over HTTPS");
  return { "cf-access-client-id": String(id), "cf-access-client-secret": String(secret) };
}
