import { CalculationResultSchema, type CalculationResult } from "@gefi/schemas";
import { z } from "zod";

export type CalculationRead =
  | { kind: "ready"; result: CalculationResult }
  | { kind: "error"; message: string };

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function localCalculationOrigin(hostname: string, configured: string) {
  try {
    const url = new URL(configured);
    if (
      loopback.has(hostname) &&
      loopback.has(url.hostname) &&
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    )
      return url.origin;
  } catch {
    /* A missing or invalid endpoint makes the reader unavailable. */
  }
  return null;
}

export async function readCalculation(
  origin: string,
  id: string,
  signal: AbortSignal,
): Promise<CalculationRead> {
  if (!z.uuid().safeParse(id).success)
    return {
      kind: "error",
      message: "Enter the full calculation UUID from the local API.",
    };
  const response = await fetch(new URL("/v1/calculations/" + id, origin), {
    signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) {
    const message =
      response.status === 404
        ? "Calculation missing. Check the ID and whether the API restarted."
        : response.status === 401
          ? "Session expired or sign-in required."
          : response.status === 403
            ? "Access to this calculation was denied."
            : "Calculation service unavailable. Check the local API and retry.";
    return { kind: "error", message };
  }
  // The stored row uses id, whereas the calculation response schema uses calculationId.
  const stored = z
    .object({ id: z.uuid(), warnings: z.array(z.string()) })
    .passthrough()
    .safeParse(await response.json().catch(() => null));
  if (!stored.success || stored.data.id !== id)
    return {
      kind: "error",
      message:
        "The service returned an invalid or mismatched calculation record.",
    };
  const parsed = CalculationResultSchema.safeParse({
    ...stored.data,
    calculationId: stored.data.id,
    series: stored.data.series ?? undefined,
  });
  return parsed.success
    ? { kind: "ready", result: parsed.data }
    : {
        kind: "error",
        message: "The calculation record failed schema validation.",
      };
}
