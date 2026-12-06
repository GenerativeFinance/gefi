import { OperationContextView } from '@/components/m8/operation-context-view';
import { Shell } from '@/components/m8/shell';
import type { ContextQuery } from '@/lib/m8/operation-context';
export const metadata = { title: 'Selected operation review — GeFi' };
export default async function OperationReviewPage({ searchParams }: { searchParams: Promise<ContextQuery> }) {
  return <Shell active="review" crumbs={['Reviews', 'Selected operation']}><div className="ph"><div><h1>Selected operation review</h1><p>Deployment and job context with explicit missing result bindings.</p></div></div><OperationContextView query={await searchParams} destination="reviews" /></Shell>;
}
