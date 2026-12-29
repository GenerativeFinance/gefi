import type { HonoRequest } from "hono";

/** The most that any route accepts, as in the control proxy. Routes set lower limits of their own. */
export const MAX_REQUEST_BYTES = 1_048_576;

/** Receives the whole body, so that no handler waits for the sender while it holds the institution's lock. False when it is too large:
 * a declared length is refused unread, and one without a length is dropped at the limit. */
export async function receiveBody(request: HonoRequest): Promise<boolean> {
  const raw = request.raw, declared = raw.headers.get("content-length");
  if (raw.method === "GET" || raw.method === "HEAD") return true;
  if (declared !== null && !(Number(declared) <= MAX_REQUEST_BYTES)) return false;
  if (!raw.body) return true;
  const reader = raw.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REQUEST_BYTES) { await reader.cancel().catch(() => undefined); return false; }
    chunks.push(value);
  }
  request.raw = new Request(raw, { body: Buffer.concat(chunks) });
  return true;
}
