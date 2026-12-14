// Node process isolation emits a summary per test file and one final summary.
// Keep only paths and counts in the temporary report. TAP still goes to stdout.
import { relative } from "node:path";

export default async function* webCounts(events) {
  for await (const { type, data } of events) {
    if (type !== "test:summary") continue;
    const file = data.file === undefined ? null : relative(process.cwd(), data.file);
    yield JSON.stringify({ file, success: data.success, counts: data.counts }) + "\n";
  }
}
