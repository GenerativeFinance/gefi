import { notFound } from "next/navigation";
import { Shell } from "@/components/m8/shell";
import { ServiceRecoveryCheck } from "@/components/m8/service-recovery-check";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recovery check — GeFi" };

// Failures already injected per check run; only populated when the check flag is set.
const injected = new Map<string, number>();

/**
 * GF-P14 (#94) check route for the workspace loading state and error boundary. Without
 * GEFI_RECOVERY_CHECK=1 on the server it is the ordinary not-found page, so deployments never expose it.
 * ?delay=ms holds the render (loading state); ?mode=fail-once|fail-always&run=id throws a render error;
 * ?service=401|403|409|429|503&run=id[&retryAfter=s] renders a form whose first owner request gets that status.
 */
export default async function RecoveryCheck({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.GEFI_RECOVERY_CHECK !== "1") notFound();
  const { mode = "ok", run = "default", delay = "0", service, retryAfter } = await searchParams;
  const wait = Math.min(Math.max(Number(delay) || 0, 0), 5000);
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  const limit = mode === "fail-once" ? 1 : mode === "fail-always" ? Number.POSITIVE_INFINITY : 0;
  const count = injected.get(run) ?? 0;
  if (count < limit) {
    injected.set(run, count + 1);
    throw new Error(`recovery check: injected render failure ${count + 1}`);
  }
  return <Shell active="" crumbs={["Programme", "Recovery check"]}>
    <section className="card col" aria-labelledby="recovery-check-heading">
      <h1 id="recovery-check-heading">Recovery check page</h1>
      <p data-recovered={count}>Rendered after {count} injected failure{count === 1 ? "" : "s"}.</p>
    </section>
    {service && <ServiceRecoveryCheck run={run} status={Number(service)} retryAfter={retryAfter ?? null} />}
  </Shell>;
}
