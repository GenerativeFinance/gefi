import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/m8/shell";
import { DevelopmentAssumptionComparison } from "@/components/m8/development-assumption-comparison";
import { VersionComparison } from "@/components/m8/version-comparison";
import { findDefinition } from "@/lib/m8/catalogue";

export const metadata = { title: "Compare model versions — GeFi" };

export default async function CompareVersionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ developmentLeft?: string | string[]; developmentRight?: string | string[] }>;
}) {
  const model = findDefinition((await params).slug);
  if (!model) notFound();
  const { developmentLeft, developmentRight } = await searchParams;
  return (
    <Shell
      active="registry"
      crumbs={["Models", model.name, "Compare versions"]}
    >
      <div className="ph">
        <div>
          <h1>Compare {model.name} versions</h1>
          <p>
            Select a model version file and matching run manifest for each side.
            Files stay on this device. Current tenant authorization and version
            availability require the connected workspace.
          </p>
        </div>
      </div>
      {model.experimentId === "GF-M45" && (
        <DevelopmentAssumptionComparison leftId={developmentLeft} rightId={developmentRight} />
      )}
      <VersionComparison definitionId={model.id} />
      <Link className="btn" href={`/models/${model.slug}`}>
        Back to the definition
      </Link>
    </Shell>
  );
}
