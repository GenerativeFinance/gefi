/** A case example must never replace a result explicitly selected by another journey. */
export function governanceEntry(query: Record<string, string | string[] | undefined>) {
  const keys = ['run', 'model', 'compare', 'source'] as const;
  if (keys.some(key => Array.isArray(query[key]))) return { kind: 'unavailable' as const, reason: 'Repeated financial context is ambiguous. Reopen one exact result; no case or different result was substituted.' };
  const run = typeof query.run === 'string' ? query.run : undefined;
  const model = typeof query.model === 'string' ? query.model : undefined;
  const compare = typeof query.compare === 'string' ? query.compare : undefined;
  const source = typeof query.source === 'string' ? query.source : undefined;
  if (source !== undefined && source !== 'demo') return { kind: 'unavailable' as const, reason: 'A linked governance case for this persisted or unknown source is unavailable. Use the authorized submitted-record reader; no sample fallback was applied.' };
  if (!run && (model !== undefined || compare !== undefined || query.run !== undefined)) return { kind: 'unavailable' as const, reason: 'An exact run identifier is required to keep this financial result selected. No default run or sample case was opened.' };
  return run ? { kind: 'financial' as const, run, model, compare, source: 'demo' } : { kind: 'case' as const };
}
