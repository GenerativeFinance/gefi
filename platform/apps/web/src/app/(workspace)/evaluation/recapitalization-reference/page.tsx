import { Shell } from '@/components/m8/shell';
import { RecapDatedComparison } from '@/components/m8/recap-dated-comparison';
export const metadata={title:'Dated recapitalization comparison — GeFi'};
export default async function RecapPage({searchParams}:{searchParams:Promise<{scenario?:string|string[]}>}){
 const {scenario}=await searchParams;
 return <Shell active="eval" crumbs={['Evaluation','Recapitalization reference']} axes={[{icon:'db',label:'Data',value:'Public synthetic fixtures'},{icon:'cpu',label:'Compute',value:'Retained GF-M27'},{icon:'shield',label:'Verification',value:'Financial reference checks'},{icon:'flag',label:'Environment',value:'Research'}]}>
  <div className="ph"><div><h1>Recapitalization · dated before and after</h1><p>Compare debt maturities, closing cash and supplied headroom under identified financing terms.</p></div></div><RecapDatedComparison scenario={scenario}/>
 </Shell>;
}
