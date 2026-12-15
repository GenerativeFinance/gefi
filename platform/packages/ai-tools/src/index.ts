/**
 * Typed financial tools for AI orchestration.
 * The LLM proposes actions; deterministic services perform calculations.
 * Tools never write raw formulas into production tables directly —
 * they return structured, auditable outputs for the control plane to persist.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  CalculationInputError,
  runRunwayCalculation,
  runSensitivityTable,
  validateModelAssumptions,
} from "@gefi/calc";
import { CalculationRequestSchema, UnitSchema, type CalculationRequest, type CalculationResult } from "@gefi/schemas";

export const ToolNameSchema = z.enum([
  "create_model",
  "add_assumption",
  "build_revenue_forecast",
  "calculate_runway",
  "generate_sensitivity_table",
  "calculate_valuation",
  "run_scenario",
  "validate_model",
  "export_model",
]);
export type ToolName = z.infer<typeof ToolNameSchema>;
const numeric=z.number().finite();
const id=z.string().uuid();
const assumption=CalculationRequestSchema.shape.assumptions.element.extend({
 key:z.string().min(1).max(200),value:z.union([numeric,z.string().max(8192),z.boolean()]),
}).strict();
/** Inputs the deterministic runway engine reads as numbers; a proposal must not store them as text or flags. */
export const NUMERIC_FINANCIAL_KEYS=['cash_on_hand','monthly_burn','monthly_revenue'] as const;
const numericKey=(key:string)=>(NUMERIC_FINANCIAL_KEYS as readonly string[]).includes(key);
const calculation=CalculationRequestSchema.extend({assumptions:z.array(assumption).max(2000)}).strict().superRefine((req,ctx)=>{
 const keys=req.assumptions.map(a=>a.key);
 if(new Set(keys).size!==keys.length) ctx.addIssue({code:'custom',message:'duplicate assumption keys'});
 for(const a of req.assumptions) if(numericKey(a.key) && typeof a.value!=='number') ctx.addIssue({code:'custom',message:'numeric financial input required'});
});
export const ToolArgumentSchemas={
 create_model:z.object({organizationId:id,projectId:z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),name:z.string().min(1).max(200)}).strict(),
 add_assumption:z.object({modelId:id,scenarioId:id,key:z.string().min(1).max(200),value:z.union([numeric,z.string().max(8192),z.boolean()]),unit:UnitSchema}).strict()
  .refine(a=>!numericKey(a.key)||typeof a.value==='number',{message:'numeric financial input required',path:['value']}),
 build_revenue_forecast:calculation,calculate_runway:calculation,
 generate_sensitivity_table:CalculationRequestSchema.extend({assumptions:z.array(assumption).max(2000),paramKey:z.string().min(1).max(200).optional(),deltas:z.array(numeric).min(1).max(101).optional()}).strict().superRefine((req,ctx)=>{
  if(!calculation.safeParse({modelId:req.modelId,scenarioId:req.scenarioId,assumptions:req.assumptions}).success || (req.paramKey!==undefined && !req.assumptions.some(a=>a.key===req.paramKey))) ctx.addIssue({code:'custom',message:'invalid sensitivity inputs'});
 }),
 calculate_valuation:z.object({modelId:id,scenarioId:id,arr:numeric.nonnegative(),multiple:numeric.nonnegative()}).strict(),
 run_scenario:calculation,validate_model:calculation,
 export_model:z.object({modelId:id,format:z.enum(['json','parquet'])}).strict(),
} as const;
function finiteResult(value:unknown):boolean {
 if(typeof value==='number') return Number.isFinite(value);
 if(Array.isArray(value)) return value.every(finiteResult);
 if(value && typeof value==='object') return Object.values(value).every(finiteResult);
 return true;
}


export type ToolResult = {
  tool: ToolName;
  ok: boolean;
  result?: unknown;
  error?: string;
  audit: {
    toolCallId: string;
    timestamp: string;
  };
};

function audit(tool: ToolName, ok: boolean, result?: unknown, error?: string): ToolResult {
  return {
    tool,
    ok,
    result,
    error,
    audit: { toolCallId: randomUUID(), timestamp: new Date().toISOString() },
  };
}

export function createModel(input: { organizationId: string; name: string }): ToolResult {
  return audit("create_model", true, {
    id: randomUUID(),
    organizationId: input.organizationId,
    name: input.name,
    version: 1,
    status: "draft",
    changeState: "proposed",
    applied: false,
    createdAt: new Date().toISOString(),
  });
}

export function addAssumption(input: {
  modelId: string;
  scenarioId: string;
  key: string;
  value: number | string | boolean;
  unit: "currency" | "percentage" | "months" | "count" | "ratio";
}): ToolResult {
  return audit("add_assumption", true, {
    id: randomUUID(),
    ...input,
    changeState: "proposed",
    applied: false,
    effectiveFrom: new Date().toISOString(),
  });
}

export function calculateRunway(req: CalculationRequest): ToolResult {
  const warnings = validateModelAssumptions(req);
  if (warnings.some((w) => w.startsWith("missing"))) {
    return audit("calculate_runway", false, undefined, warnings.join("; "));
  }
  return audit("calculate_runway", true, runRunwayCalculation(req));
}

export function generateSensitivityTable(
  req: CalculationRequest,
  paramKey = "monthly_burn",
  deltas = [-0.2, -0.1, 0, 0.1, 0.2],
): ToolResult {
  return audit("generate_sensitivity_table", true, runSensitivityTable(req, paramKey, deltas));
}

export function buildRevenueForecast(req: CalculationRequest): ToolResult {
  const result = runRunwayCalculation(req);
  return audit("build_revenue_forecast", true, {
    calculationId: result.calculationId,
    series: result.series?.map((s) => ({ period: s.period, revenue: s.values.revenue })),
  });
}

export function calculateValuation(input: {
  modelId: string;
  scenarioId: string;
  arr: number;
  multiple: number;
}): ToolResult {
  if (!Number.isFinite(input.arr) || !Number.isFinite(input.multiple) || input.arr < 0 || input.multiple < 0 || !Number.isFinite(input.arr * input.multiple)) {
    return audit("calculate_valuation", false, undefined, "arr and multiple must be non-negative");
  }
  return audit("calculate_valuation", true, {
    calculationId: randomUUID(),
    modelId: input.modelId,
    scenarioId: input.scenarioId,
    enterpriseValue: input.arr * input.multiple,
    engine: "typescript",
    createdAt: new Date().toISOString(),
  });
}

export function runScenario(req: CalculationRequest): ToolResult {
  return { ...calculateRunway(req), tool: "run_scenario" };
}

export function validateModel(req: CalculationRequest): ToolResult {
  const warnings = validateModelAssumptions(req);
  return audit("validate_model", warnings.length === 0, { warnings });
}

export function exportModel(_input: { modelId: string; format: "json" | "parquet" }): ToolResult {
  // A receipt requires stored bytes, a content digest and authorized retrieval.
  // The pure evaluator has no artifact store; it must not fabricate an R2 URI.
  return audit("export_model", false, undefined, "artifact_store_not_configured");
}

/** Dispatch by tool name — used by the canonical API's tool routes (apps/api/src/tool-routes.ts). */
export function invokeTool(name: ToolName, args: unknown): ToolResult {
  if (!ToolNameSchema.safeParse(name).success) return audit(name,false,undefined,"unknown_tool");
  const parsed=ToolArgumentSchemas[name].safeParse(args);
  if(!parsed.success) return audit(name,false,undefined,"invalid_arguments");
  if(name!=="validate_model" && "assumptions" in parsed.data && validateModelAssumptions(parsed.data as CalculationRequest).some(w=>w.startsWith("missing"))) return audit(name,false,undefined,"missing_financial_inputs");
  try {
    const result=dispatch(name,parsed.data as Record<string,unknown>);
    return result.ok && !finiteResult(result.result) ? audit(name,false,undefined,"non_finite_result") : result;
  } catch (error) {
    return audit(name,false,undefined,error instanceof CalculationInputError ? `${error.code}:${error.key}` : "tool_evaluation_failed");
  }
}
/** Casts below occur only after the operation-specific runtime schema succeeds. */
function dispatch(name: ToolName, args: Record<string,unknown>): ToolResult {
  switch (name) {
    case "create_model":
      return createModel(args as { organizationId: string; name: string });
    case "add_assumption":
      return addAssumption(args as Parameters<typeof addAssumption>[0]);
    case "calculate_runway":
      return calculateRunway(args as CalculationRequest);
    case "generate_sensitivity_table":
      return generateSensitivityTable(args as CalculationRequest, args.paramKey as string | undefined, args.deltas as number[] | undefined);
    case "build_revenue_forecast":
      return buildRevenueForecast(args as CalculationRequest);
    case "calculate_valuation":
      return calculateValuation(args as Parameters<typeof calculateValuation>[0]);
    case "run_scenario":
      return runScenario(args as CalculationRequest);
    case "validate_model":
      return validateModel(args as CalculationRequest);
    case "export_model":
      return exportModel(args as { modelId: string; format: "json" | "parquet" });
    default:
      return audit(name, false, undefined, `unknown tool: ${name}`);
  }
}

export type { CalculationResult };
