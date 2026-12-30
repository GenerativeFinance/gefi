// #1522: the stored result of a finished job, read through the owner API proxy.
//   GET /api/control/v1/projects/:projectId/jobs/:jobId/result
import { bytesDigest } from "@gefi/schemas/domain/common";
import { failureFor, type Failure, type Outcome } from "./project-model-registry.ts";
import { JOB_FAILURES } from "./project-jobs.ts";

export type JobResult = { bytes: Uint8Array<ArrayBuffer>; sha256: string; text: string };

/** The file exactly as it is stored. It is refused when it does not match the checksum that the service sent with it. */
export async function readJobResult(projectId: string, jobId: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Outcome<JobResult>> {
  let response: Response;
  try {
    response = await fetcher(`/api/control/v1/projects/${encodeURIComponent(projectId)}/jobs/${encodeURIComponent(jobId)}/result`,
      { cache: "no-store", signal, headers: { accept: "application/json" } });
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable", status: null };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return { kind: failureFor(response.status), status: response.status };
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = new Uint8Array(await response.arrayBuffer()); }
  catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable", status: null }; // The connection ended before the whole file arrived.
  }
  const sha256 = await bytesDigest(bytes);
  if (response.headers.get("x-content-sha256") !== sha256) return { kind: "malformed", status: response.status };
  try { return { kind: "ok", data: { bytes, sha256, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) } }; }
  catch { return { kind: "malformed", status: response.status }; }
}

export const RESULT_FAILURES: Record<Failure, string> = {
  ...JOB_FAILURES,
  signed_out: "Sign in again to read the result.",
  not_found: "The result cannot be read. You may no longer have access to it, or this service does not offer results of jobs.",
  unavailable: "The job service did not answer, so the result is not shown. The stored result has not changed.",
  malformed: "The file does not match its checksum, so it is not shown.",
};

const SHOWN = 4_000;
/** The start of the text, unchanged: a number that is read and written again can lose digits. */
export function resultStart(text: string): { text: string; whole: boolean } {
  const characters = [...text.slice(0, SHOWN * 2)];
  return characters.length <= SHOWN && text.length <= SHOWN * 2 ? { text, whole: true } : { text: characters.slice(0, SHOWN).join(""), whole: false };
}
