import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const severities = ["info", "low", "moderate", "high", "critical"];

// Reject registry errors and unexpected response shapes rather than treating
// missing advisory data as a clean scan. pnpm 10 uses the advisories format.
export function evaluateAudit(audit, status) {
  if (!audit || audit.error || !audit.advisories || Array.isArray(audit.advisories)
      || typeof audit.advisories !== "object" || !audit.metadata?.vulnerabilities) {
    throw new Error("Incomplete advisory response");
  }
  const counts = audit.metadata.vulnerabilities;
  for (const severity of severities) {
    if (!Number.isSafeInteger(counts[severity]) || counts[severity] < 0) {
      throw new Error(`Invalid advisory count: ${severity}`);
    }
  }
  const findings = Object.values(audit.advisories).map((a) => {
    if (!a || !severities.includes(a.severity) || !a.module_name
        || !a.url || !Array.isArray(a.findings) || !a.findings.length
        || a.findings.some((f) => typeof f.version !== "string"
          || !Array.isArray(f.paths) || !f.paths.length
          || f.paths.some((path) => typeof path !== "string"))) {
      throw new Error("Invalid advisory entry");
    }
    return {
      id: a.github_advisory_id ?? String(a.id),
      package: a.module_name,
      severity: a.severity,
      title: a.title,
      url: a.url,
      patchedVersions: a.patched_versions,
      findings: a.findings,
    };
  });
  const total = severities.reduce((sum, s) => sum + counts[s], 0);
  const actualCounts = Object.fromEntries(severities.map((severity) => [
    severity, findings.filter((f) => f.severity === severity).length,
  ]));
  if (![0, 1].includes(status) || (status === 1 && total === 0)
      || severities.some((severity) => actualCounts[severity] !== counts[severity])) {
    throw new Error(`Audit process/response mismatch (exit ${status})`);
  }
  return {
    counts,
    findings,
    releaseBlocked: counts.high > 0 || counts.critical > 0
      || findings.some((f) => ["high", "critical"].includes(f.severity)),
  };
}

export function applyDispositions(evaluation, dispositions, now = Date.now()) {
  if (!Array.isArray(dispositions)) throw new Error("Invalid dependency dispositions");
  const activeDispositions = dispositions.filter((d) => evaluation.findings.some(
    (f) => f.id === d.advisory && f.package === d.package,
  )).map((d) => {
    if (!["owner", "evidence", "releaseConsequence"].every((key) => typeof d[key] === "string" && d[key])
        || !Number.isFinite(Date.parse(d.expires))) {
      throw new Error("Incomplete dependency disposition");
    }
    return { ...d, expired: now >= Date.parse(d.expires) };
  });
  return {
    ...evaluation, activeDispositions,
    // Dispositions never waive the high/critical gate. Expired unresolved
    // lower-severity dispositions also block until reviewed or patched.
    releaseBlocked: evaluation.releaseBlocked || activeDispositions.some((d) => d.expired),
  };
}

export function runAudit(outputDirectory = "security/reports/production", productionOnly = true) {
  mkdirSync(outputDirectory, { recursive: true });
  const result = spawnSync("pnpm", ["audit", ...(productionOnly ? ["--prod"] : []), "--json"], {
    encoding: "utf8", maxBuffer: 20 * 1024 * 1024,
  });
  // Preserve raw registry output even when parsing or policy evaluation fails.
  writeFileSync(resolve(outputDirectory, "audit.json"), result.stdout ?? "");
  writeFileSync(resolve(outputDirectory, "audit.stderr.log"), result.stderr ?? "");
  const metadata = {
    timestamp: new Date().toISOString(),
    sourceRevision: spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout?.trim(),
    dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" }).stdout?.trim()),
    lockfileSha256: createHash("sha256").update(readFileSync("pnpm-lock.yaml")).digest("hex"),
    node: process.version,
    pnpm: spawnSync("pnpm", ["--version"], { encoding: "utf8" }).stdout?.trim(),
    auditExitCode: result.status,
    dependencyScope: productionOnly ? "production" : "all",
  };
  let code;
  try {
    if (result.error) throw result.error;
    const evaluation = applyDispositions(
      evaluateAudit(JSON.parse(result.stdout), result.status),
      JSON.parse(readFileSync("security/dispositions.json", "utf8")),
    );
    Object.assign(metadata, evaluation);
    console.log(JSON.stringify(evaluation, null, 2));
    code = evaluation.releaseBlocked ? 1 : 0;
  } catch (error) {
    metadata.error = String(error);
    metadata.releaseBlocked = true;
    console.error(`Dependency audit failed closed: ${error}`);
    code = 1;
  }
  writeFileSync(resolve(outputDirectory, "summary.json"), `${JSON.stringify(metadata, null, 2)}\n`);
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runAudit(process.argv[2], !process.argv.includes("--all"));
}
