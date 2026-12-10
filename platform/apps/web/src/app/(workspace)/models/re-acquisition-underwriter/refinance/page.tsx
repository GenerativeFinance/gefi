import Link from 'next/link';
import {Shell} from '@/components/m8/shell';
import {PropertyRefinanceReader} from '@/components/m8/property-refinance-reader';
export const metadata={title:'Retained property refinance — GeFi'};
export default function Page(){return <Shell active="registry" crumbs={['Models','RE Acquisition Underwriter','Refinance']}>
 <div className="ph"><div><h1>Retained property refinance</h1><p>Inspect the selected synthetic financing window and its original property and exit assumptions.</p></div></div>
 <PropertyRefinanceReader/>
 <Link className="btn" href="/models/re-acquisition-underwriter">Back to the model definition</Link>
 </Shell>;}
