import Link from "next/link";
import { pendingFact, type PendingFactId } from "@/lib/site/pending-facts";

/**
 * An unconfirmed public fact (#328): says so, names who confirms it and when its status
 * was recorded, and links to the open-items list with what a visitor can do meanwhile.
 * `detail` also prints that meanwhile text in place.
 */
export function PendingFact({ id, detail = false }: { id: PendingFactId; detail?: boolean }) {
  const fact = pendingFact(id);
  return (
    <span className="pending" data-pending={id}>
      <Link href={`/legal#open-${id}`} className="st down pending-chip">Not confirmed yet</Link>
      <span className="xs mu">
        {" "}{fact.ownerName} · as of {fact.asOf}
        {detail && <>. {fact.meanwhile}</>}
      </span>
    </span>
  );
}
