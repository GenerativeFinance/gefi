import {Shell} from '@/components/m8/shell';
import {AllowanceBridgeView} from '@/components/m8/allowance-bridge-view';
import type {AllowanceQuery} from '@/lib/m8/allowance-bridge';
export const metadata={title:'Versioned allowance bridge — GeFi'};
export default async function AllowanceBridge({searchParams}:{searchParams:Promise<AllowanceQuery>}){return <Shell active="eval" crumbs={['Evaluation','Allowance bridge']} axes={[{icon:'db',label:'Data',value:'Retained synthetic readbacks'},{icon:'cpu',label:'Compute',value:'Recorded ecl-1.0.0'},{icon:'shield',label:'Policy',value:'Not established'},{icon:'flag',label:'Environment',value:'Research'}]}><div className="ph"><div><h1>Allowance changes and framework horizons</h1><p>Inspect the exact version, source membership and measurement basis behind a retained allowance.</p></div></div><AllowanceBridgeView query={await searchParams}/></Shell>;}
