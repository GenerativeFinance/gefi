/**
 * #95 distinct missing-object states for workspace routes. A workspace route that calls notFound()
 * gets one of these, chosen from the requested path, instead of a generic page. None of them is an
 * access decision: access refusals come from the project access reader.
 */
/** `publicSlug`: the address the public site uses for the model, where it differs from the registry's. */
export type ModelSummary = { slug: string; name: string; experimentId: string; publicSlug?: string };

export type MissingObject =
  | { kind: "unknown_model"; slug: string; suggestions: ModelSummary[] }
  | { kind: "malformed_version"; model: ModelSummary; versionId: string }
  | { kind: "unoffered_view"; model: ModelSummary; view: string }
  | { kind: "unknown_page"; path: string };

export const ACCESS_HREF = "/workspace/access";
export const REGISTRY_HREF = "/models";

const decode = (segment: string) => {
  try { return decodeURIComponent(segment); } catch { return segment; }
};

/** Up to three catalogue models: the one with the requested public address, then most shared words first, then catalogue order. */
export function suggestModels(slug: string, models: ModelSummary[]): ModelSummary[] {
  const words = [...new Set(slug.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length >= 3))];
  if (!words.length) return [];
  return models
    .map((model, index) => ({ model, index, shared: model.publicSlug === slug ? Infinity : words.filter(word => model.slug.split("-").includes(word)).length }))
    .filter(item => item.shared > 0)
    .sort((a, b) => b.shared - a.shared || a.index - b.index)
    .slice(0, 3)
    .map(item => item.model);
}

export function missingObject(pathname: string, models: ModelSummary[]): MissingObject {
  const segments = pathname.split("?")[0].split("/").filter(Boolean).map(decode);
  if (segments[0] !== "models" || segments.length < 2) return { kind: "unknown_page", path: pathname };
  const slug = segments[1];
  const model = models.find(item => item.slug === slug);
  if (!model) return { kind: "unknown_model", slug, suggestions: suggestModels(slug, models) };
  if (segments[2] === "versions" && segments.length === 4) return { kind: "malformed_version", model, versionId: segments[3] };
  return { kind: "unoffered_view", model, view: segments.slice(2).join("/") };
}

export type RecoveryLink = { href: string; label: string };
export type MissingState = { heading: string; detail: string; links: RecoveryLink[] };

/** Copy and recovery links for each state. The first link is the most direct recovery. */
export function missingState(state: MissingObject): MissingState {
  switch (state.kind) {
    case "unknown_model": {
      const [first] = state.suggestions;
      return {
        heading: "Model not found",
        detail: first?.publicSlug === state.slug
          ? `“${state.slug}” is the public site’s address for ${first.name} (${first.experimentId}). The model has another address in this registry.`
          : `No model in the registry has the identifier “${state.slug}”. The link may be mistyped or out of date.`,
        links: [
          ...state.suggestions.map(model => ({ href: `/models/${model.slug}`, label: `Open ${model.name} (${model.experimentId})` })),
          { href: REGISTRY_HREF, label: "Browse the model registry" },
        ],
      };
    }
    case "malformed_version":
      return {
        heading: "Version identifier not recognised",
        detail: `${state.model.name} exists, but “${state.versionId}” is not a well-formed version identifier. Identifiers use letters, digits, hyphens and underscores, up to 128 characters.`,
        links: [
          { href: `/models/${state.model.slug}`, label: `Return to ${state.model.name}` },
          { href: REGISTRY_HREF, label: "Browse the model registry" },
        ],
      };
    case "unoffered_view":
      return {
        heading: "View not offered for this model",
        detail: `${state.model.name} exists, but it does not offer a “${state.view}” view.`,
        links: [
          { href: `/models/${state.model.slug}`, label: `Return to ${state.model.name}` },
          { href: REGISTRY_HREF, label: "Browse the model registry" },
        ],
      };
    case "unknown_page":
      return {
        heading: "Workspace page not found",
        detail: `No workspace page exists at this address (${state.path}).`,
        links: [
          { href: "/home", label: "Return to Home" },
          { href: REGISTRY_HREF, label: "Browse the model registry" },
        ],
      };
  }
}
