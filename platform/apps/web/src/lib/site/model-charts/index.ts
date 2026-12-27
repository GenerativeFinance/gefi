/**
 * The recorded chart rows of the model pages, one file per model, written by `scripts/build-model-charts.mjs`.
 *
 * Server only: a page loads the file of its own model and passes on the one view that it shows. Every import below is
 * dynamic, so opening one model never loads another. Nothing is read from disk at run time.
 */
import { z } from "zod";
import { CHART_SCHEMA, viewProblems, type ModelCharts } from "../model-chart.ts";

/** Checks a text without changing it, so that a recorded text keeps its spaces. */
const Text = z.string().regex(/\S/, "empty text");
const Value = z.string().min(1).nullable();
const Statement = z.strictObject({ text: Text, source: Text, place: Text });
const Index = z.int().min(0);
const Role = z.enum(["input", "result", "actual", "comparison", "limit"]);
const Form = z.enum(["decimal", "fraction"]);

const View = z.strictObject({
  id: Text, title: Text, shows: Text, doesNotShow: Text,
  form: z.enum(["line", "bars", "table"]),
  unit: Text.nullable(),
  units: z.array(z.strictObject({ label: Text, stated: z.array(Statement) })),
  order: z.strictObject({
    label: Text, kind: z.enum(["date", "month", "quarter", "step", "size", "probability", "name"]), unit: Text.nullable(),
    from: z.enum(["field", "key", "position"]), field: z.string().nullable(), first: z.int().nullable(), repeats: Text.nullable(),
  }),
  sources: z.array(z.strictObject({ id: Text, path: Text, sha256: z.string().regex(/^[a-f0-9]{64}$/) })).min(1),
  lists: z.array(z.strictObject({ source: Text, place: z.string(), recorded: Index, kept: Index, subset: Text.nullable() })).min(1),
  series: z.array(z.strictObject({
    id: Text, label: Text, role: Role, unit: Text, list: Index, field: z.string(), number: Form, opening: z.boolean(),
  })),
  columns: z.array(z.strictObject({
    id: Text, label: Text, role: z.enum([...Role.options, "note"]), unit: Text.nullable(), list: Index, field: z.string(), value: z.enum([...Form.options, "text"]),
  })),
  levels: z.array(z.strictObject({ id: Text, label: Text, unit: Text, value: Text, source: Text, place: Text })),
  periods: z.discriminatedUnion("by", [
    z.strictObject({ by: z.literal("year") }), z.strictObject({ by: z.literal("month") }),
    z.strictObject({ by: z.literal("rows"), rows: Index }), z.strictObject({ by: z.literal("column"), column: Text }),
  ]).nullable(),
  missing: Text.nullable(),
  test: z.strictObject({
    name: Text, recorded: Text.nullable(), outcome: z.enum(["not_run", "blocked", "failed", "passed", "inconclusive"]).nullable(),
    source: Text.nullable(), place: Text.nullable(), note: Text.nullable(), because: z.array(Statement),
  }),
  data: z.strictObject({ label: Text, stated: Statement.nullable() }),
  rows: z.array(z.strictObject({
    order: Text, name: Text.optional(), at: z.array(z.union([Index, z.string()]).nullable()), values: z.array(Value), cells: z.array(Value),
  })),
});
const Charts: z.ZodType<ModelCharts> = z.strictObject({
  schema: z.literal(CHART_SCHEMA), model: z.string().regex(/^GF-M\d{2}$/), slug: Text, views: z.array(View).min(1),
});

/** Checks one chart file: its shape first, then every rule of `viewProblems`. An error names the model and the reason. */
export function parseModelCharts(raw: unknown, model: string): ModelCharts {
  const read = Charts.safeParse(raw);
  if (!read.success) {
    const { path, message } = read.error.issues[0];
    throw new Error(`model_charts_shape:${model}:${path.join(".")}:${message}`);
  }
  const charts = read.data;
  if (charts.model !== model) throw new Error(`model_charts_other_model:${model}:${charts.model}`);
  const ids = charts.views.map((view) => view.id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated) throw new Error(`model_charts_view_repeats:${model}:${repeated}`);
  for (const view of charts.views) {
    const [problem] = viewProblems(view);
    if (problem) throw new Error(`model_charts_rule:${model}:${view.id}:${problem}`);
  }
  return charts;
}

/** One entry per chart file. To add a model, add its file and its line. */
const FILES: Readonly<Record<string, () => Promise<{ default: unknown }>>> = Object.freeze({
  "GF-M01": () => import("./gf-m01.json"),
  "GF-M02": () => import("./gf-m02.json"),
  "GF-M03": () => import("./gf-m03.json"),
  "GF-M04": () => import("./gf-m04.json"),
  "GF-M05": () => import("./gf-m05.json"),
  "GF-M06": () => import("./gf-m06.json"),
  "GF-M07": () => import("./gf-m07.json"),
  "GF-M08": () => import("./gf-m08.json"),
  "GF-M09": () => import("./gf-m09.json"),
  "GF-M10": () => import("./gf-m10.json"),
  "GF-M11": () => import("./gf-m11.json"),
  "GF-M12": () => import("./gf-m12.json"),
  "GF-M13": () => import("./gf-m13.json"),
  "GF-M14": () => import("./gf-m14.json"),
  "GF-M15": () => import("./gf-m15.json"),
  "GF-M16": () => import("./gf-m16.json"),
  "GF-M17": () => import("./gf-m17.json"),
  "GF-M18": () => import("./gf-m18.json"),
  "GF-M19": () => import("./gf-m19.json"),
  "GF-M20": () => import("./gf-m20.json"),
  "GF-M21": () => import("./gf-m21.json"),
  "GF-M22": () => import("./gf-m22.json"),
  "GF-M23": () => import("./gf-m23.json"),
  "GF-M24": () => import("./gf-m24.json"),
  "GF-M25": () => import("./gf-m25.json"),
  "GF-M26": () => import("./gf-m26.json"),
  "GF-M27": () => import("./gf-m27.json"),
  "GF-M28": () => import("./gf-m28.json"),
  "GF-M29": () => import("./gf-m29.json"),
  "GF-M30": () => import("./gf-m30.json"),
  "GF-M31": () => import("./gf-m31.json"),
  "GF-M32": () => import("./gf-m32.json"),
  "GF-M33": () => import("./gf-m33.json"),
  "GF-M34": () => import("./gf-m34.json"),
  "GF-M35": () => import("./gf-m35.json"),
  "GF-M36": () => import("./gf-m36.json"),
  "GF-M37": () => import("./gf-m37.json"),
  "GF-M38": () => import("./gf-m38.json"),
  "GF-M39": () => import("./gf-m39.json"),
  "GF-M40": () => import("./gf-m40.json"),
  "GF-M41": () => import("./gf-m41.json"),
  "GF-M42": () => import("./gf-m42.json"),
  "GF-M43": () => import("./gf-m43.json"),
  "GF-M44": () => import("./gf-m44.json"),
  "GF-M45": () => import("./gf-m45.json"),
  "GF-M46": () => import("./gf-m46.json"),
  "GF-M47": () => import("./gf-m47.json"),
  "GF-M48": () => import("./gf-m48.json"),
  "GF-M49": () => import("./gf-m49.json"),
  "GF-M50": () => import("./gf-m50.json"),
  "GF-M51": () => import("./gf-m51.json"),
  "GF-M52": () => import("./gf-m52.json"),
  "GF-M53": () => import("./gf-m53.json"),
  "GF-M54": () => import("./gf-m54.json"),
  "GF-M55": () => import("./gf-m55.json"),
  "GF-M56": () => import("./gf-m56.json"),
  "GF-M57": () => import("./gf-m57.json"),
  "GF-M58": () => import("./gf-m58.json"),
  "GF-M59": () => import("./gf-m59.json"),
  "GF-M60": () => import("./gf-m60.json"),
  "GF-M61": () => import("./gf-m61.json"),
  "GF-M62": () => import("./gf-m62.json"),
  "GF-M63": () => import("./gf-m63.json"),
  "GF-M64": () => import("./gf-m64.json"),
  "GF-M65": () => import("./gf-m65.json"),
  "GF-M66": () => import("./gf-m66.json"),
  "GF-M67": () => import("./gf-m67.json"),
  "GF-M68": () => import("./gf-m68.json"),
  "GF-M69": () => import("./gf-m69.json"),
  "GF-M70": () => import("./gf-m70.json"),
  "GF-M71": () => import("./gf-m71.json"),
  "GF-M72": () => import("./gf-m72.json"),
  "GF-M73": () => import("./gf-m73.json"),
  "GF-M74": () => import("./gf-m74.json"),
  "GF-M75": () => import("./gf-m75.json"),
  "GF-M77": () => import("./gf-m77.json"),
  "GF-M78": () => import("./gf-m78.json"),
  "GF-M79": () => import("./gf-m79.json"),
  "GF-M80": () => import("./gf-m80.json"),
  "GF-M81": () => import("./gf-m81.json"),
  "GF-M82": () => import("./gf-m82.json"),
  "GF-M83": () => import("./gf-m83.json"),
  "GF-M84": () => import("./gf-m84.json"),
  "GF-M85": () => import("./gf-m85.json"),
  "GF-M86": () => import("./gf-m86.json"),
  "GF-M87": () => import("./gf-m87.json"),
  "GF-M88": () => import("./gf-m88.json"),
  "GF-M89": () => import("./gf-m89.json"),
  "GF-M90": () => import("./gf-m90.json"),
  "GF-M91": () => import("./gf-m91.json"),
  "GF-M92": () => import("./gf-m92.json"),
});

/** The models that have a chart file, in catalogue order. */
export const CHART_MODELS: readonly string[] = Object.freeze(Object.keys(FILES));

/** The checked chart file of one model, or null when the model has none. Takes the model id, such as "GF-M31". */
export async function loadModelCharts(model: string): Promise<ModelCharts | null> {
  if (!Object.hasOwn(FILES, model)) return null;
  return parseModelCharts((await FILES[model]()).default, model);
}

/** Why a model has no chart file, as one sentence for its page. */
const REASONS: Readonly<Record<string, string>> = Object.freeze({
  "GF-M76": "No chart: the records of this model hold no table of numbers.",
});

/** The reason why a model has no chart, as one sentence, or null for a model with a chart file and for an unknown id. */
export const noChartReason = (model: string): string | null => Object.hasOwn(REASONS, model) ? REASONS[model] : null;
