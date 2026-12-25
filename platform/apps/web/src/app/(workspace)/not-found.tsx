import { MissingWorkspaceObject } from "@/components/m8/missing-workspace-object";
import { definitions } from "@/lib/m8/catalogue";
import { findEntry } from "@/lib/site/inventory";

export const metadata = { title: "Not found — GeFi" };

/** #95 workspace not-found for routes that call notFound(); the missing object is named, not guessed. */
export default function WorkspaceNotFound() {
  const models = definitions.map(({ slug, name, experimentId }) => {
    const publicSlug = findEntry(slug)?.slug;
    return { slug, name, experimentId, ...(publicSlug !== slug && { publicSlug }) };
  });
  return <MissingWorkspaceObject models={models} />;
}
