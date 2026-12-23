import { Shell } from "@/components/m8/shell";
import { SuggestionPreferences } from "@/components/m8/suggestion-preferences";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Suggestion preferences — Marketplace — GeFi" };

// G07-S06 · platform/docs/design/g01-g10/g07-marketplace.md
export default async function SuggestionPreferencesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = firstParam((await searchParams).state);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Preferences"]} role="Analyst">
      <SuggestionPreferences key={state} screen={g07Screen("prefs")} defs={g07Definitions("prefs")} requested={state} />
    </Shell>
  );
}
