import { AddressNotice } from "@/components/m8/address-notice";
import { EntitlementRequest } from "@/components/m8/entitlement-request";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";
import { MODELS } from "@/lib/m8/model-workspace";

export const metadata = { title: "Request an entitlement — Marketplace — GeFi" };

// G07-S08 · platform/docs/design/g01-g10/g07-marketplace.md. An unknown model falls back to MDL-0007.
export default async function EntitlementRequestPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const state = firstParam(params.state);
  const wanted = firstParam(params.model);
  const modelId = MODELS.some((m) => m.id === wanted) ? wanted : "MDL-0007";
  const model = MODELS.find((m) => m.id === modelId)!;
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Request an entitlement"]} role="Analyst">
      <AddressNotice values={[
        { what: "model", asked: params.model, known: [modelId], shown: modelId },
        { what: `version of ${modelId}`, asked: params.version, known: [model.version], shown: `version ${model.version}` },
      ]} />
      <EntitlementRequest key={`${modelId}-${state}`} screen={g07Screen("request")} defs={g07Definitions("request")} requested={state} modelId={modelId} />
    </Shell>
  );
}
