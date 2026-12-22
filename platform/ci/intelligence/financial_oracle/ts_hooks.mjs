// Resolve hook for running @gefi/calc sources directly under Node type stripping: a relative
// "./x.js" import that has no .js file on disk is retried as "./x.ts". Nothing else changes.
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (error) {
    if (/^\.\.?\//.test(specifier) && specifier.endsWith(".js")) return next(`${specifier.slice(0, -3)}.ts`, context);
    throw error;
  }
}
