import { OperationContextView } from '@/components/m8/operation-context-view';
import { Shell } from '@/components/m8/shell';
import type { ContextQuery } from '@/lib/m8/operation-context';
export const metadata = { title: 'Selected operation evidence — GeFi' };
export default async function OperationEvidencePage({ searchParams }: { searchParams: Promise<ContextQuery> }) {
  const query = await searchParams;
  return <Shell active="evidence" crumbs={['Evidence', 'Selected operation']} axes={[{icon:'db',label:'Data',value:'Synthetic operation context'},{icon:'cpu',label:'Compute',value:'Offline preview'},{icon:'shield',label:'Verification',value:'Not integrated'},{icon:'flag',label:'Environment',value:query.kind === 'job' ? 'Research snapshot' : 'Paper deployment example'}]}><div className="ph"><div><h1>Selected operation evidence</h1><p>Evidence for the selected example, without an inferred financial result.</p></div></div><OperationContextView query={query} destination="evidence" /></Shell>;
}
