import Link from "next/link";
import { WorkspaceAccessPanel } from "@/components/m8/workspace-access-panel";

export const metadata = { title: "Authorized workspace — GeFi" };

export default function WorkspaceAccessPage() {
  return (
    <section className="max-w-3xl space-y-6">
      <h1 className="text-3xl font-semibold">Authorized workspace</h1>
      <Link className="btn" href="/sign-in">Sign in or manage your session</Link>
      <WorkspaceAccessPanel confirmAssumptionDiscard />
      <Link className="block text-cyan-300 underline" href="/workspace/models">
        Open the model versions of an authorized project
      </Link>
      <Link className="block text-cyan-300 underline" href="/workspace/datasets">
        Select a dataset snapshot for a new run
      </Link>
      <Link className="text-cyan-300 underline" href="/explore/models">
        Browse the public model catalogue
      </Link>
    </section>
  );
}
