// The only place an intelligence Worker may call out (#1605, #1614). Cloudflare does not restrict a Worker's egress, so the
// allowlist in isolation.v1.json holds only if every request goes through here. A test refuses `fetch` anywhere else.
import isolation from "../isolation.v1.json" with { type: "json" };

export class EgressRefused extends Error {
  readonly reason: string;
  constructor(reason: string) { super(reason); this.reason = reason; }
}

/** An exact allowlisted `https` address, or a refusal. */
export function allowed(worker: string, address: string, base?: string): URL {
  const hosts = isolation.workers.find((entry) => entry.id === worker)?.egress_hosts ?? [];
  let url: URL;
  try { url = new URL(address, base); } catch { throw new EgressRefused("url_invalid"); }
  if (url.protocol !== "https:") throw new EgressRefused("url_scheme_refused");
  if (url.username || url.password) throw new EgressRefused("url_userinfo_refused");
  if (url.port) throw new EgressRefused("url_port_refused");
  if (!hosts.includes(url.hostname)) throw new EgressRefused("url_host_refused");
  return url;
}

/** GET with redirects followed by hand. The token goes only to the first host, and never again once another host was reached. */
export async function get(worker: string, address: string, token: string | null, maxRedirects = 3, call: typeof fetch = fetch): Promise<Response> {
  let url = allowed(worker, address), carry = token;
  const first = url.hostname;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (url.hostname !== first) carry = null;
    const response = await call(url.href, { method: "GET", redirect: "manual",
      headers: { "User-Agent": "gefi-intel-collector", ...(carry ? { Authorization: `Bearer ${carry}` } : {}) } });
    if (response.status < 300 || response.status > 399) return response;
    const next = response.headers.get("Location");
    await response.body?.cancel();
    if (!next) throw new EgressRefused("redirect_without_location");
    url = allowed(worker, next, url.href);
  }
  throw new EgressRefused("too_many_redirects");
}
