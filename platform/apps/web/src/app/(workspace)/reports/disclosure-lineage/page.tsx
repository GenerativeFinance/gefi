import Link from 'next/link';
import { Shell } from '@/components/m8/shell';
import { DisclosureLineageView } from '@/components/m8/disclosure-lineage-view';
import { disclosureSelection } from '@/lib/m8/disclosure-lineage';
export const metadata = { title: 'Disclosure revision lineage — GeFi' };
export default async function Page({ searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const params = await searchParams;
    return <Shell project="Synthetic Ledger Study" axes={[{ icon: "db", label: "Data", value: "Public synthetic reference" }, { icon: "cpu", label: "Compute", value: "Retained API component" }, { icon: "flag", label: "Delivery", value: "Not performed" }]} active="reports" crumbs={['Reports', 'Disclosure lineage']} role="Analyst"><div className="ph"><div><h1>Disclosure revision lineage</h1><p>Inspect which reviewed draft a captured package came from and what delivery evidence is missing.</p></div><Link className="btn" href="/reports">Reports</Link></div><DisclosureLineageView selected={disclosureSelection(params.case)}/></Shell>;
}
