import { OperationContextView } from '@/components/m8/operation-context-view';
import { Shell } from '@/components/m8/shell';
import type { ContextQuery } from '@/lib/m8/operation-context';
export const metadata = { title: 'Selected operation evidence — GeFi' };
export default async function OperationEvidencePage({ searchParams }: { searchParams: Promise<ContextQuery> }) {
  return <Shell active="evidence" crumbs={['Evidence', 'Selected operation']}><div className="ph"><div><h1>Selected operation evidence</h1><p>Evidence for the selected example, without an inferred financial result.</p></div></div><OperationContextView query={await searchParams} destination="evidence" /></Shell>;
}
