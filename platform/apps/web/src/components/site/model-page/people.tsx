import type { ModelPeople } from "@/lib/site/model-measure";

/** "Contributors and ratings": the owner role on record, if there is one, and the plain facts that nobody is named and nothing is rated. */
export function People({ people }: { people: ModelPeople }) {
  return people.sentences.map((sentence) => <p key={sentence}>{sentence}</p>);
}
