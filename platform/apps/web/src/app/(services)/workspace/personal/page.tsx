import { PersonalWorkspace } from "@/components/m8/personal/personal-workspace";
import { VIEW_NAMES, personalView } from "@/lib/m8/personal-workspace";

type Query = Promise<Record<string, string | string[] | undefined>>;

async function address(searchParams: Query) {
  const query = await searchParams;
  const one = (name: string) => (typeof query[name] === "string" ? (query[name] as string) : undefined);
  return { step: one("step"), run: one("run"), version: one("v"), view: one("view") };
}

/** The tab names the view, so three different pages of My workspace are not announced alike. No part of the address is repeated. */
export async function generateMetadata({ searchParams }: { searchParams: Query }) {
  return { title: `${VIEW_NAMES[personalView(await address(searchParams))].title} — GeFi` };
}

/**
 * My workspace (#1256): a private space for one signed-in person. The address chooses the view and never carries a
 * figure: ?step=save, ?view=report, ?run=RUN-0001&v=1, or nothing for the list of saved runs. The reader asks the service
 * who is signed in before it shows anything; where the deployment does not offer personal workspaces it says so.
 */
export default async function PersonalWorkspacePage({ searchParams }: { searchParams: Query }) {
  return <PersonalWorkspace {...await address(searchParams)} />;
}
