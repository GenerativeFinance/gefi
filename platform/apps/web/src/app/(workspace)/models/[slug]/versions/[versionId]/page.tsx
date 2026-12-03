import { notFound } from "next/navigation";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { findDefinition } from "@/lib/m8/catalogue";

export const metadata = { title: "Model version unavailable — GeFi" };

export default async function VersionPage({ params }: {
  params: Promise<{ slug: string; versionId: string }>;
}) {
  const { slug, versionId } = await params;
  const model = findDefinition(slug);
  if (!model || !/^[A-Za-z0-9_-]{1,128}$/.test(versionId)) notFound();
  return <Shell active="registry" crumbs={["Models", model.name, "Version"]}>
    <h1>{model.name} version</h1>
    <StatePanel title="Requested version unavailable" tone="warning" action={{
      href: `/models/${model.slug}`, label: "Back to the definition",
    }}>
      The version service is unavailable for {model.experimentId}. Requested identity <code>{versionId}</code>.
    </StatePanel>
  </Shell>;
}
