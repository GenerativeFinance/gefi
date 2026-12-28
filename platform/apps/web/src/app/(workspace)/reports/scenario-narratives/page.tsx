import Link from 'next/link';
import {Shell} from '@/components/m8/shell';
import {ScenarioNarrativeReader} from '@/components/m8/scenario-narrative-reader';
export const metadata={title:'Retained scenario narratives — GeFi'};
export default async function NarrativesPage({searchParams}:{searchParams:Promise<{project?:string|string[];draft?:string|string[]}>}){
 const p=await searchParams;
 return <Shell active="reports" crumbs={['Reports','Scenario narratives']} serviceScope axes={[{icon:'db',label:'Data',value:'Owner API required'},{icon:'cpu',label:'Language',value:'Unavailable'},{icon:'shield',label:'Review',value:'Exact retained revision'},{icon:'flag',label:'Environment',value:'Source-bound component'}]}><div className="ph"><div><h1>Scenario narrative history</h1><p>Inspect the scenario and figures a reviewed narrative actually used.</p></div><Link className="btn" href="/reports">Back to Reports</Link></div><ScenarioNarrativeReader initialProject={typeof p.project==='string'?p.project:''} initialDraft={typeof p.draft==='string'?p.draft:''}/></Shell>;
}
