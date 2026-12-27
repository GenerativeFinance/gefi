import Link from 'next/link';
import {Shell} from '@/components/m8/shell';
import {GroundedDocumentWorkflow} from '@/components/m8/grounded-document-workflow';
export const metadata={title:'Source-bound documents — GeFi'};
export default async function DocumentsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const params=await searchParams;
  return <Shell active="reports" crumbs={['Reports','Source-bound documents']} role="Document reader" serviceScope axes={[{icon:'db',label:'Data',value:'Owner-authorized records'},{icon:'cpu',label:'Compute',value:'None on this page'},{icon:'shield',label:'Verification',value:'No proof'},{icon:'flag',label:'Environment',value:'Needs a connected service'}]}><div className="ph"><div><h1>Source-bound documents</h1><p>Read financial figures, source versions and outstanding findings before reviewing or downloading a report, memo, disclosure or scenario packet. Language generation is unavailable, full-workload proof is unsupported and no financial approval is established.</p></div><Link className="btn" href="/reports">Back to reports</Link></div>
    <GroundedDocumentWorkflow initialProject={typeof params.project==='string'?params.project:''} initialDraft={typeof params.draft==='string'?params.draft:''}/>
  </Shell>;
}
