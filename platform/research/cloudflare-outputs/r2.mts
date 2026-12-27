import type { OutputObjects } from "../../apps/api/src/output-store.js";

type Fetch = (path: string, init?: { method: string; body?: Uint8Array }) => Promise<{ status: number; arrayBuffer(): Promise<ArrayBuffer>; json(): Promise<any> }>;

/** `OutputObjects` over the private Worker. Every unexpected answer throws, so the caller retries instead of guessing. */
export function r2Objects(fetch: Fetch): OutputObjects {
  const expect = async (path: string, init: { method: string; body?: Uint8Array } | undefined, ...allowed: number[]) => {
    const response = await fetch(path, init);
    if (!allowed.includes(response.status)) throw new Error("output_storage_unavailable");
    return response;
  };
  return {
    create: async (key, bytes) => (await expect(`/${key}`, { method: "PUT", body: bytes }, 201, 412)).status === 201,
    async read(key) { const response = await expect(`/${key}`, undefined, 200, 404); return response.status === 200 ? new Uint8Array(await response.arrayBuffer()) : null; },
    list: async prefix => (await expect(`/?prefix=${encodeURIComponent(prefix)}`, undefined, 200)).json(),
    remove: async key => { await expect(`/${key}`, { method: "DELETE" }, 204); },
  };
}
