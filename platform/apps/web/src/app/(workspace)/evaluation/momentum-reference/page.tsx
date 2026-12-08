import Link from "next/link";
import {Shell} from "@/components/m8/shell";
import {MomentumAdjustments} from "@/components/m8/momentum-adjustments";
export const metadata={title:"Momentum price-adjustment evidence — GeFi"};
export default function MomentumReference(){
  return <Shell active="eval" crumbs={["Evaluation","Momentum adjustment evidence"]} axes={[
    {icon:"db",label:"Data",value:"Retained synthetic records"},{icon:"cpu",label:"Compute",value:"Recorded; no replay"},
    {icon:"shield",label:"Verification",value:"Source authenticity unavailable"},{icon:"flag",label:"Environment",value:"Research"}]}>
    <div className="ph"><div><h1>Momentum price-adjustment evidence</h1><p>Trace a recorded ranking to its price boundaries, split snapshot and delisting dates.</p></div><Link href="/evaluation#momentum-evidence">Back to evaluation</Link></div>
    <MomentumAdjustments/>
  </Shell>;
}
