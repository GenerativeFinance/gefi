import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";
import { PF01_JOURNAL_MISSING_INCOME, journalTableRows, reconcileJournal } from "@/lib/m8/paper-portfolio-history";

export const metadata = { title: "Transactions · Paper portfolio — GeFi" };
export default async function TransactionsPage({ searchParams }: { searchParams: BoardSearchParams }) {
  // The dated journal and the "does not reconcile" example are computed from the journal entries, not copied.
  return <PaperBoardRoute screenKey="journal" crumb="Transactions" params={await searchParams}
    rowsByState={{ fixture: journalTableRows(), mismatch: journalTableRows(reconcileJournal(PF01_JOURNAL_MISSING_INCOME)) }} />;
}
