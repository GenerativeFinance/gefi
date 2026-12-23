import { DeveloperProfile } from "@/components/m8/developer-profile";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Developer profile — Marketplace — GeFi" };

// G07-S05 · An unknown address renders the spec’s "No such developer" state inside the page (no 404 boundary).
export default async function DeveloperProfilePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const state = firstParam((await searchParams).state);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Developers", "Profile"]} role="Analyst">
      <DeveloperProfile key={`${slug}-${state}`} screen={g07Screen("profile")} defs={g07Definitions("profile")} slug={slug.slice(0, 80)} requested={state} />
    </Shell>
  );
}
