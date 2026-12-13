import {Shell} from '@/components/m8/shell';
import {DebtMaturityView} from '@/components/m8/debt-maturity-view';
import type {MaturityQuery} from '@/lib/m8/debt-maturity';
export const metadata={title:'Debt maturity reference — GeFi'};
export default async function DebtMaturities({searchParams}:{searchParams:Promise<MaturityQuery>}){
 const query=await searchParams;
 return <Shell active="eval" crumbs={['Evaluation','Debt maturities']} axes={[{icon:'db',label:'Data',value:'Public synthetic fixtures'},{icon:'cpu',label:'Compute',value:'Recorded debt-1.0.0'},{icon:'shield',label:'Verification',value:'Dated output readback'},{icon:'flag',label:'Environment',value:'Research'}]}><div className="ph"><div><h1>Debt maturities and concentration</h1><p>Inspect dated principal exposures and the repayments behind a maturity wall.</p></div></div><DebtMaturityView query={query}/></Shell>;
}
