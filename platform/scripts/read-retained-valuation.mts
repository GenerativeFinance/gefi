import { readFileSync, statSync } from "node:fs";
import { compareRetainedValuations, readRetainedValuation, type RetainedValuation } from "../packages/schemas/src/domain/retained-valuation.ts";

function readFile(path: string) {
  if (!statSync(path).isFile()) throw new Error("valuation_file_unreadable");
  return readFileSync(path);
}

function records(metadataPath: string, artifactPath: string): RetainedValuation {
  const { manifest, attempt, receipt, anchor } = JSON.parse(readFile(metadataPath).toString("utf8"));
  return { manifest, attempt, receipt, anchor, bytes: readFile(artifactPath) };
}

async function main() {
  const paths = process.argv.slice(2);
  if (paths.length !== 2 && paths.length !== 4) {
    console.error("usage: read-retained-valuation.mts <records.json> <artifact.json> [<candidate-records.json> <candidate-artifact.json>]");
    return 2;
  }
  try {
    const original = records(paths[0]!, paths[1]!);
    if (paths.length === 2) {
      console.log(JSON.stringify(await readRetainedValuation(original)));
      return 0;
    }
    const result = await compareRetainedValuations(original, records(paths[2]!, paths[3]!));
    console.log(JSON.stringify(result));
    return result.payloadMatch ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = /^(?:valuation_[a-z_]+|manifest_digest_mismatch)$/.test(message) ? message : "valuation_evidence_unreadable";
    console.log(JSON.stringify({ ok: false, error: code }));
    return 1;
  }
}

process.exitCode = await main();
