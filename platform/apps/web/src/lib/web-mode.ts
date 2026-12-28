import { connection } from "next/server";
import { runtimeBindings } from "./runtime-bindings";
import type { WebMode } from "./pilot-notice";

/**
 * The deployment's mode, read for each request, because one build serves every mode (#1293). `connection` keeps the page
 * from being rendered once at build time. The API proxy refuses a missing or unknown mode, so nothing can run there.
 */
export async function webMode(): Promise<WebMode> {
  await connection();
  const mode = runtimeBindings().GEFI_MODE;
  return mode === "staging" || mode === "production" ? mode : "demo";
}
