import source from "../../../../../../tasks/prompt-library.json" with { type: "json" };

export const definitions = source.models.map(({ id, num, slug, name, category, wing }) => ({
  id,
  experimentId: `GF-M${num}`,
  slug,
  name,
  category,
  wing,
}));

export type CatalogueDefinition = (typeof definitions)[number];

export const families = [...new Set(definitions.map(model => model.category))].sort();

export function filterDefinitions(query: string, family: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return definitions.filter(model => (!family || model.category === family)
    && words.every(word => [model.name, model.experimentId, model.id, model.slug, model.category, model.wing]
      .some(value => value.toLowerCase().includes(word))));
}

export function findDefinition(slug: string) {
  return definitions.find(model => model.slug === slug);
}
