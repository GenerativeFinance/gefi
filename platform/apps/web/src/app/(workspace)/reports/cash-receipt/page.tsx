import Link from "next/link";
import { CashReceiptReader } from "@/components/m8/cash-receipt-reader";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Cash receipt inspection — GeFi" };

export default function CashReceiptPage() {
  return (
    <Shell active="reports" crumbs={["Reports", "Cash receipt inspection"]}>
      <div className="ph">
        <div>
          <h1>Cash receipt inspection</h1>
          <p>
            Compare a cash run record and its output artifact on this device. A
            byte match establishes consistency with the supplied file pair. An
            authorized server receipt and a current access check require the
            connected service.
          </p>
        </div>
      </div>
      <CashReceiptReader />
      <Link className="btn" href="/reports">
        Back to reports
      </Link>
    </Shell>
  );
}
