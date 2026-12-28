import { getCloudflareContext } from "@opennextjs/cloudflare";

const names = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GEFI_MODE", "API_INTERNAL_URL", "GEFI_IDENTITY_ENVIRONMENT",
  "API_ACCESS_CLIENT_ID", "API_ACCESS_CLIENT_SECRET"] as const;

/** Read deployment bindings at request time. Plain Next local runs use their own environment. */
export function runtimeBindings(): Record<string, string | undefined> {
  let source: Record<string, unknown>;
  try {
    source = getCloudflareContext().env as Record<string, unknown>;
  } catch {
    source = process.env;
  }
  const env: Record<string, string | undefined> = {};
  for (const name of names) {
    const value = source[name];
    if (typeof value === "string") env[name] = value;
  }
  return env;
}
