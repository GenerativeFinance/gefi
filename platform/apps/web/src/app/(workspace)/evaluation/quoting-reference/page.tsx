import { Shell } from "@/components/m8/shell";
import { MarketMakingReceipt } from "@/components/m8/market-making-receipt";
import { readMakingArchive } from "@/lib/m8/market-making-receipt";
import evidence from "@/lib/m8/market-making-receipt-evidence.json";
export const metadata={title:"Paper quoting receipts — GeFi"};
export default async function QuotingReference({searchParams}:{searchParams:Promise<{record?:string|string[]}>}){
  const params=await searchParams;
  return <Shell active="eval" crumbs={["Evaluation","Paper quoting receipts"]} axes={[
    {icon:"db",label:"Data",value:"Retained synthetic quotes"},{icon:"cpu",label:"Compute",value:"Readback; no study rerun"},
    {icon:"shield",label:"Verification",value:"Pinned numerical evidence"},{icon:"flag",label:"Environment",value:"Research · simulated"},
  ]}><MarketMakingReceipt read={await readMakingArchive(evidence)} initialId={typeof params.record==="string"?params.record:undefined}/></Shell>;
}
