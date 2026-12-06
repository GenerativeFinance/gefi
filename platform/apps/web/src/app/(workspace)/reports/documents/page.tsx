import Link from 'next/link';
import {Shell} from '@/components/m8/shell';
import {GroundedDocumentWorkflow} from '@/components/m8/grounded-document-workflow';
export const metadata={title:'Source-bound documents — GeFi'};
export default async function DocumentsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const params=await searchParams;
  return <Shell active="reports" crumbs={['Reports','Source-bound documents']} role="Document reader" persistenceNotice="Persistence: owner API required" workspaceNotice="Document access, review and export use the owner API. Demo navigation does not grant access." axes={[{icon:'db',label:'Data',value:'Owner API required'},{icon:'cpu',label:'Language',value:'Unavailable'},{icon:'shield',label:'Full-workload proof',value:'Unsupported'},{icon:'flag',label:'Financial approval',value:'Not established'}]}><div className="ph"><div><h1>Source-bound documents</h1><p>Read financial figures, source versions and outstanding findings before reviewing or downloading a report, memo, disclosure or scenario packet.</p></div><Link className="btn" href="/reports">Back to reports</Link></div>
    <GroundedDocumentWorkflow initialProject={typeof params.project==='string'?params.project:''} initialDraft={typeof params.draft==='string'?params.draft:''}/>
  </Shell>;
}
