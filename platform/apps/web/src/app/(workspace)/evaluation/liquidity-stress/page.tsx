import Link from 'next/link';
import { Shell } from '@/components/m8/shell';
import { LiquidityDecisionView } from '@/components/m8/liquidity-decision-view';
import { liquidityDecisionSelection } from '@/lib/m8/liquidity-decision';
export const metadata = { title: 'Liquidity decision reference — GeFi' };
export default async function Page({ searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) { const p = await searchParams; return <Shell project="Synthetic Ledger Study" active="eval" crumbs={['Evaluation', 'Liquidity decision']} axes={[{ icon: 'db', label: 'Data', value: 'Public exact fixture' }, { icon: 'cpu', label: 'Cash ladder', value: 'Recorded numerical reference' }, { icon: 'flag', label: 'Regulatory acceptance', value: 'Unavailable' }]}><div className="ph"><div><h1>Liquidity decision reference</h1><p>Inspect the first unmet funding obligation, its date and the largest recorded first-gap observation.</p></div><Link className="btn" href="/evaluation">Evaluation</Link></div><LiquidityDecisionView selected={liquidityDecisionSelection(p.case)}/></Shell>; }
