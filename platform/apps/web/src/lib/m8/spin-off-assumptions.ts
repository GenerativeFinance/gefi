import { z } from "zod";
import { bytesDigest, canonical, immutable } from "@gefi/schemas/domain/common";
const amount=z.string().regex(/^-?\d+$/),sha=z.string().regex(/^[a-f0-9]{64}$/);
const facts=z.object({parentAllocationMinor:amount,spinAllocationMinor:amount,parentCostMinor:amount,parentStrandedMinor:amount,eliminatedMinor:amount,parentCashMinor:amount,spinCashMinor:amount,combinedCashMinor:amount}).strict();
const source=z.object({revision:z.string().regex(/^[a-f0-9]{40}$/),path:z.string(),sha256:sha}).strict();
const side=z.object({id:z.string(),basis:z.enum(["usage","revenue"]),drivers:z.array(amount).length(2),facts,observedPointer:z.string(),allocationPointer:z.string()});
const payload=z.object({schema:z.literal("gefi.spin-off.assumption-explanation.v1"),sources:z.object({study:source,plan:source,appendix:source}).strict(),producerVersion:z.literal("spin-off-1.0.0"),
  currency:z.literal("USD"),minorDigits:z.literal(2),scope:z.literal("retained_public_synthetic_comparison_not_new_scenario_or_authorized_run"),
  before:side.strict(),after:side.extend({releasePointer:z.string(),allocationEvidence:z.literal("inherited_unchanged_reference_inputs_and_output")}).strict(),
  referenceFacts:facts,transitionFeeMinor:amount,combinedResidualMinor:amount}).strict();
export async function readSpinOffAssumptions(value:unknown){
  try{
    const data=z.object({payload,payloadSha256:sha}).strict().parse(value);
    const expected="f62d82814999c225916f591b9c1905ffa014fe3cb6f668fca67324bbb9759657";
    if(data.payloadSha256!==expected || await bytesDigest(new TextEncoder().encode(canonical(data.payload)))!==expected)throw new Error("The explanation differs from the pinned retained evidence.");
    const p=data.payload;
    const delta=Object.fromEntries(Object.keys(p.before.facts).map(key=>{const k=key as keyof z.infer<typeof facts>;return [k,(BigInt(p.after.facts[k])-BigInt(p.before.facts[k])).toString()];})) as z.infer<typeof facts>;
    return {state:"available" as const,data:immutable(p),delta:immutable(delta),decision:"review_named_assumptions_not_approval_or_execution" as const};
  }catch(e){return {state:"unavailable" as const,reason:e instanceof z.ZodError?"The retained assumption, result, units or source identity is missing.":e instanceof Error?e.message:"Assumption evidence unavailable."};}
}
export type SpinOffAssumptionRead=Awaited<ReturnType<typeof readSpinOffAssumptions>>;
