import {Shell} from '@/components/m8/shell';
import {AllowanceBridgeView} from '@/components/m8/allowance-bridge-view';
import {CreditConcentrationView} from '@/components/m8/credit-concentration-view';
import {CreditOutcomeView} from '@/components/m8/credit-outcome-view';
import type {AllowanceQuery} from '@/lib/m8/allowance-bridge';
export const metadata={title:'Versioned allowance bridge — GeFi'};
const target={minHeight:44,display:'inline-flex',alignItems:'center'} as const;
type Query=AllowanceQuery&{outcome?:string|string[]};
// The allowance reader refuses any value it does not expect, so it is given only its own two address values.
export default async function AllowanceBridge({searchParams}:{searchParams:Promise<Query>}){const query=await searchParams;return <Shell active="eval" crumbs={['Evaluation','Allowance bridge']} axes={[{icon:'db',label:'Data',value:'Retained synthetic readbacks'},{icon:'cpu',label:'Compute',value:'Recorded ecl-1.0.0'},{icon:'shield',label:'Policy',value:'Not established'},{icon:'flag',label:'Environment',value:'Research'}]}><div className="ph"><div><h1>Allowance changes and framework horizons</h1><p>Inspect the exact version, source membership and measurement basis behind a retained allowance. Below the allowance records, two separate sections use invented loans: <a href="#credit-outcomes" style={target}>credit outcome checks</a> and a <a href="#credit-concentration" style={target}>concentration study</a>.</p></div></div><AllowanceBridgeView query={{case:query.case,compare:query.compare}}/><CreditOutcomeView params={query}/><CreditConcentrationView/></Shell>;}
