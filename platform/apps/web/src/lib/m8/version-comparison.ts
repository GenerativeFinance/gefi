import { canonical } from "@gefi/schemas/domain/common";
import {
  verifyManifest,
  type RunManifest,
} from "@gefi/schemas/domain/manifests";
import { ModelVersion } from "@gefi/schemas/domain/models";

const FILE_LIMIT = 256 * 1024;
type VersionBinding = { version: ModelVersion; manifest: RunManifest };

async function readJson(file: File) {
  if (file.size > FILE_LIMIT)
    throw new Error("Each input file must be at most 256 KiB.");
  try {
    return JSON.parse(await file.text()) as unknown;
  } catch {
    throw new Error("The selected files must contain valid JSON.");
  }
}

async function readBinding(
  versionFile: File,
  manifestFile: File,
  definitionId: string,
  label: string,
): Promise<VersionBinding> {
  const parsed = ModelVersion.safeParse(await readJson(versionFile));
  if (!parsed.success)
    throw new Error(
      `${label} version does not match the shared model version schema.`,
    );
  const version = parsed.data;
  const manifestInput = await readJson(manifestFile);
  const manifest = await verifyManifest(manifestInput).catch(() => {
    throw new Error(`${label} manifest failed schema or digest validation.`);
  });
  const body = manifest.body;
  if (
    version.definitionId !== definitionId ||
    body.modelDefinitionId !== definitionId ||
    body.modelVersionId !== version.id ||
    canonical(body.engine) !== canonical(version.engine) ||
    body.environmentDigest !== version.environment.sha256
  ) {
    throw new Error(
      `${label} version, definition, engine, environment or manifest identities disagree.`,
    );
  }
  return { version, manifest };
}

export async function compareVersionFiles(
  files: readonly [File, File, File, File],
  definitionId: string,
) {
  const [baseline, comparison] = await Promise.all([
    readBinding(files[0], files[1], definitionId, "Baseline"),
    readBinding(files[2], files[3], definitionId, "Comparison"),
  ]);
  const left = baseline.manifest.body;
  const right = comparison.manifest.body;
  if (
    left.scope.tenantId !== right.scope.tenantId ||
    left.scope.projectId !== right.scope.projectId
  ) {
    throw new Error(
      "The manifests belong to different tenant or project scopes.",
    );
  }
  if (
    baseline.version.id === comparison.version.id ||
    baseline.version.version === comparison.version.version
  ) {
    throw new Error("Choose two distinct immutable versions of this model.");
  }
  const fields = [
    {
      label: "Engine artifact",
      impact: "calculation",
      before: baseline.version.engine,
      after: comparison.version.engine,
    },
    {
      label: "Configuration artifact",
      impact: "calculation",
      before: baseline.version.configuration,
      after: comparison.version.configuration,
    },
    {
      label: "Environment artifact",
      impact: "calculation",
      before: baseline.version.environment,
      after: comparison.version.environment,
    },
    {
      label: "Source revision and digest",
      impact: "calculation",
      before: [left.sourceRevision, left.sourceDigest],
      after: [right.sourceRevision, right.sourceDigest],
    },
    {
      label: "Dataset snapshots",
      impact: "calculation",
      before: left.datasets,
      after: right.datasets,
    },
    {
      label: "Run parameters",
      impact: "calculation",
      before: left.parameters,
      after: right.parameters,
    },
    {
      label: "Numerical semantics",
      impact: "calculation",
      before: left.numericalSemanticsId,
      after: right.numericalSemanticsId,
    },
    {
      label: "Data transforms",
      impact: "calculation",
      before: left.transforms,
      after: right.transforms,
    },
    {
      label: "Execution limits",
      impact: "review",
      before: left.ceilings,
      after: right.ceilings,
    },
    {
      label: "Policies and requested assurance",
      impact: "review",
      before: { policies: left.policies, assurance: left.requestedAssurance },
      after: { policies: right.policies, assurance: right.requestedAssurance },
    },
    {
      label: "Declared capabilities",
      impact: "review",
      before: baseline.version.capabilities,
      after: comparison.version.capabilities,
    },
    {
      label: "Referenced evidence IDs",
      impact: "review",
      before: baseline.version.acceptedEvidenceIds,
      after: comparison.version.acceptedEvidenceIds,
    },
  ] as const;
  return {
    baseline,
    comparison,
    rows: fields.map((field) => ({
      ...field,
      changed: canonical(field.before) !== canonical(field.after),
    })),
  };
}
