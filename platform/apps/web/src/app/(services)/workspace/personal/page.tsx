import { PersonalWorkspace } from "@/components/m8/personal/personal-workspace";

export const metadata = { title: "My workspace — GeFi" };

type Query = Promise<Record<string, string | string[] | undefined>>;

/**
 * My workspace (#1256): a private space for one signed-in person. The address chooses the view and never carries a
 * figure: ?step=save, ?run=RUN-0001&v=1, or nothing for the list of saved runs. The reader asks the service who is
 * signed in before it shows anything; where the deployment does not offer personal workspaces it says so.
 */
export default async function PersonalWorkspacePage({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  const one = (name: string) => (typeof query[name] === "string" ? (query[name] as string) : undefined);
  return <PersonalWorkspace step={one("step")} run={one("run")} version={one("v")} view={one("view")} />;
}
