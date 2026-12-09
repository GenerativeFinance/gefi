// Lets `node --test` import @gefi/schemas sources, whose relative imports omit the `.ts` extension
// (Next and vitest resolve them; plain Node does not). Test-only; not used by the app build.
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(`
import { stripTypeScriptTypes } from "node:module";
export async function resolve(specifier, context, next) {
  try {
    const resolved = await next(specifier, context);
    // Shared evidence schemas import JSON as Next does. Plain Node additionally
    // needs the import attribute when exercising the actual receipt reader.
    return resolved.url.endsWith(".json")
      ? { ...resolved, importAttributes: { ...context.importAttributes, type: "json" } }
      : resolved;
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?[jt]s$/.test(specifier))
      return next(specifier + ".ts", context);
    throw error;
  }
}
export async function load(url, context, next) {
  const loaded = await next(url, context);
  // Shared evidence repositories use TypeScript constructor parameter properties.
  // Transform them for Node tests, as Next does for the browser bundle.
  if (url.endsWith(".ts") && loaded.format === "module-typescript")
    return { ...loaded, format: "module", source: stripTypeScriptTypes(
      loaded.source.toString(), { mode: "transform", sourceUrl: url }) };
  return loaded;
}`),
  import.meta.url,
);
