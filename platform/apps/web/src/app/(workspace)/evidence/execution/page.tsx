import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { ExecutionReceiptReader } from "@/components/m8/execution-receipt-reader";

export const metadata = { title: "Paper execution evidence — GeFi" };
export default function ExecutionEvidencePage() {
  return <Shell active="evidence" crumbs={["Evidence", "Paper execution"]}>
    <div className="ph"><div><h1>Paper execution evidence</h1><p>Trace the parent order, fills, open remainder, time horizon and frozen policy in one retained record.</p></div></div>
    <ExecutionReceiptReader />
    <p><Link className="btn" href="/evidence/experiment">Back to experiment evidence</Link></p>
  </Shell>;
}
