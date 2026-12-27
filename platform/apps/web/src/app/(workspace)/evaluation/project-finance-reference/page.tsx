import {Shell} from '@/components/m8/shell';
import {ProjectScenarioReference} from '@/components/m8/project-scenario-reference';
import {ProjectFundingView} from '@/components/m8/project-funding-view';
import type {ProjectScenarioQuery} from '@/lib/m8/project-scenario';
export const metadata={title:'Project scenario timing — GeFi'};
export default async function ProjectScenarioPage({searchParams}:{searchParams:Promise<ProjectScenarioQuery>}){
 return <Shell active="eval" crumbs={['Evaluation','Project finance reference']} axes={[{icon:'db',label:'Data',value:'Public synthetic fixture'},{icon:'cpu',label:'Compute',value:'Recorded reference output'},{icon:'shield',label:'Evidence',value:'Receipt for timing; digests for funding cases'},{icon:'flag',label:'Environment',value:'Research reference'}]}><div className="ph"><div><h1>Project timing and covenant inputs</h1><p>Reopen a retained scenario without replacing its original configuration. A separate synthetic reference below shows unpaid debt before the coverage ratio and what each loan can lend.</p></div></div><ProjectScenarioReference query={await searchParams}/>
  {/* Outside the scenario reader on purpose: a query it refuses neither hides nor changes this section (#1560). */}
  <ProjectFundingView/></Shell>;
}
