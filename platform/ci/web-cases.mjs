// One JSON line per node:test event, for the informational per-test records (intelligence/assertions.py, #1610).
// Titles, nesting and outcomes only: no error text. No verdict reads this file, and it must never stop the run,
// so an event that cannot be written is left out. The extractor then finds that the totals differ and refuses the source.
const KINDS = { "test:start": "start", "test:pass": "pass", "test:fail": "fail", "test:summary": "summary" };

export default async function* webCases(events) {
  const root = process.cwd() + "/";
  for await (const event of events) {
    let line = "";
    try {
      const kind = KINDS[event.type], data = event.data;
      if (kind !== undefined) {
        const file = typeof data.file === "string" && data.file.startsWith(root) ? data.file.slice(root.length) : data.file ?? null;
        line = JSON.stringify(kind === "summary" ? { kind, file, tests: data.counts.tests }
          : { kind, file, nesting: data.nesting, name: data.name, suite: data.details?.type === "suite",
              skip: data.skip !== undefined && data.skip !== false, todo: data.todo !== undefined && data.todo !== false }) + "\n";
      }
    } catch {
      line = "";
    }
    if (line) yield line;
  }
}
