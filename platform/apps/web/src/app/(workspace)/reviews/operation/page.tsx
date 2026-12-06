import { OperationContextView } from '@/components/m8/operation-context-view';
import { Shell } from '@/components/m8/shell';
import type { ContextQuery } from '@/lib/m8/operation-context';
export const metadata = { title: 'Selected operation review — GeFi' };
export default async function OperationReviewPage({ searchParams }: { searchParams: Promise<ContextQuery> }) {
  const query = await searchParams;
  return <Shell active="review" crumbs={['Reviews', 'Selected operation']} axes={[{icon:'db',label:'Data',value:'Synthetic operation context'},{icon:'cpu',label:'Compute',value:'Offline preview'},{icon:'shield',label:'Verification',value:'Not integrated'},{icon:'flag',label:'Environment',value:query.kind === 'job' ? 'Research snapshot' : 'Paper deployment example'}]}><div className="ph"><div><h1>Selected operation review</h1><p>Deployment and job context with explicit missing result bindings.</p></div></div><OperationContextView query={query} destination="reviews" /></Shell>;
}
