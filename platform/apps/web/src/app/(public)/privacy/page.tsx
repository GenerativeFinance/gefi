import Link from "next/link";

export default function PrivacyPage() {
  return <article className="max-w-3xl space-y-5">
    <h1 className="text-3xl font-semibold">Privacy and proof scope</h1>
    <p>The workspace describes dataset locations, allowed uses, participant readiness and evidence separately. Its federation preview uses demo metadata.</p>
    <p>A privacy budget needs an identified mechanism and release. Secure aggregation needs a supported protocol and participant configuration. A scalar FZKML proof covers only its stated relation and inputs.</p>
    <Link className="text-cyan-300 underline" href="/evidence">Inspect evidence and capability limits</Link>
  </article>;
}
