import Link from "next/link";
import { CalculationReader } from "@/components/calculation-reader";

export const metadata = { title: "Model workspace — GeFi" };

export default async function WorkspacePage({ searchParams }: {
  searchParams: Promise<{ calculation?: string | string[] }>;
}) {
  const { calculation } = await searchParams;
  return <section className="flex max-w-3xl min-w-0 flex-col gap-6">
    <h1 className="text-3xl font-semibold">Model workspace</h1>
    <p><Link className="text-cyan-300 underline" href="/workspace/access">Open authorized workspace</Link></p>
    <p>Open the demo builder to edit assumptions and compare local cash-flow snapshots.</p>
    <Link className="text-cyan-300 underline" href="/models/builder?source=demo&model=MDL-0007">Open Atlas demo builder</Link>
    <CalculationReader key={JSON.stringify(calculation)} id={typeof calculation === "string" ? calculation : ""} />
  </section>;
}
