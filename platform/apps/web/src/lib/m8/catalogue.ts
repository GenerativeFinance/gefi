import definitions from "./catalogue-definitions.json" with { type: "json" };

import acceptedCatalogue from "../../../../../packages/schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "@gefi/schemas/domain/models";

export { definitions };
export const acceptedDefinitions = validateRegistry(acceptedCatalogue);

export type CatalogueDefinition = (typeof definitions)[number];

export const families = [...new Set(definitions.map(model => model.category))].sort();

/** `otherNames`: further names a model is known by, searched like its own. */
export function filterDefinitions(query: string, family: string, otherNames: (slug: string) => readonly string[] = () => []) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return definitions.filter(model => (!family || model.category === family)
    && words.every(word => [model.name, model.experimentId, model.id, model.slug, model.category, model.wing, ...otherNames(model.slug)]
      .some(value => value.toLowerCase().includes(word))));
}

export function findDefinition(slug: string) {
  return definitions.find(model => model.slug === slug);
}
