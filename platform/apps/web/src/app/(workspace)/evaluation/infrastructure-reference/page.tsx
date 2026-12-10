import { Shell } from '@/components/m8/shell';
import { InfrastructureLifecycle } from '@/components/m8/infrastructure-lifecycle';
export const metadata = { title: 'Infrastructure maintenance and handback — GeFi' };
export default function InfrastructureReference() {
  return <Shell active="eval" crumbs={['Evaluation', 'Infrastructure lifecycle reference']}>
    <div className="ph"><div><h1>Maintenance and handback</h1><p>GF-M43 · recorded public synthetic cases, not an authorized project run.</p></div></div>
    <InfrastructureLifecycle />
  </Shell>;
}
