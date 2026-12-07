import Link from "next/link";
import { Suspense } from "react";
import { WorkspaceAccessPanel } from "@/components/m8/workspace-access-panel";

export const metadata = { title: "Authorized workspace — GeFi" };

export default function WorkspaceAccessPage() {
  return (
    <section className="max-w-3xl space-y-6">
      <h1 className="text-3xl font-semibold">Authorized workspace</h1>
      <Suspense fallback={<p role="status">Checking workspace access…</p>}><WorkspaceAccessPanel /></Suspense>
      <Link className="text-cyan-300 underline" href="/explore/models">
        Browse the public model catalogue
      </Link>
    </section>
  );
}
