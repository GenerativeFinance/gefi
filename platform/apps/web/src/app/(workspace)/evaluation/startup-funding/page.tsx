import { Shell } from '@/components/m8/shell';
import { StartupFundingComparison } from '@/components/m8/startup-funding-comparison';
export const metadata = { title: 'Startup cash and funding scenarios — GeFi' };
export default async function StartupFunding({searchParams}:{searchParams:Promise<{fundraising?:string|string[]}>}) {
 const {fundraising}=await searchParams;
 return <Shell active="eval" crumbs={['Evaluation','Startup funding reference']} axes={[{icon:'db',label:'Data',value:'Public synthetic fixtures'},{icon:'cpu',label:'Compute',value:'Recorded GF-M31'},{icon:'shield',label:'Verification',value:'Cash reference checks'},{icon:'flag',label:'Environment',value:'Research'}]}>
  <div className="ph"><div><h1>Compare startup funding scenarios</h1><p>Two operating cost plans under one explicitly selected fundraising assumption.</p></div></div>
  <StartupFundingComparison assumption={fundraising} route="/evaluation/startup-funding" />
 </Shell>;
}
