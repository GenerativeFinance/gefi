import Link from "next/link";
import { ConnectorRecoveryFixture } from "@/components/m8/connector-recovery-fixture";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Connector recovery fixture — GeFi" };

export default function ConnectorRecoveryPage() {
  return (
    <Shell active="data" crumbs={["Data", "Connector recovery fixture"]}>
      <div className="ph">
        <div>
          <h1>Connector recovery fixture</h1>
          <p>
            How an expired connector credential, an offline connector and a
            superseded version each block readiness, and what restores it.
            Synthetic and local to this page.
          </p>
        </div>
      </div>
      <ConnectorRecoveryFixture />
      <Link className="btn" href="/data">
        Back to datasets
      </Link>
    </Shell>
  );
}
