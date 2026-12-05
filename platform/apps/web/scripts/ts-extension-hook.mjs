// Lets `node --test` import @gefi/schemas sources, whose relative imports omit the `.ts` extension
// (Next and vitest resolve them; plain Node does not). Test-only; not used by the app build.
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?[jt]s$/.test(specifier))
      return next(specifier + ".ts", context);
    throw error;
  }
}`),
  import.meta.url,
);
