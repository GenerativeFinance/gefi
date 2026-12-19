/** @param {Record<string, string | undefined>} env */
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
  return { mode: env.GEFI_MODE, apiUrl: url.origin };
}
