/**
 * Where a model can run. No model is deployed, so this module says what exists as code, which models have a version in
 * the code of the API, and what must be decided first. It is information only: nothing here starts, requests or prices
 * anything.
 *
 * Every sentence stands beside the recorded words behind it. They come from `model-runs/facts.json`, written by
 * `scripts/build-model-run-facts.mjs` from committed files, each with its sha256 and the place inside it. A changed file
 * fails the test, so that the sentences are read again before the facts are rebuilt.
 *
 * Needs no file system and does not load the evidence register.
 */
import { z } from "zod";
import definitions from "../m8/catalogue-definitions.json" with { type: "json" };
import { findEntry } from "./inventory.ts";
import recorded from "./model-runs/facts.json" with { type: "json" };

export const RUN_FACTS_SCHEMA = "gefi.web.model-run-facts.v1";
/** The first sentence for every model. */
export const NOT_DEPLOYED = "Not deployed. No environment exists for this model.";

/* ---------- the recorded facts ---------- */

/** A committed file, by its path in the repository. */
export type RunSource = Readonly<{ path: string; sha256: string }>;
/** Recorded words. `source` counts from 0 in the `sources` of the facts. */
export type RunFact = Readonly<{ text: string; source: number; place: string }>;
export type RunFacts = Readonly<{
  schema: typeof RUN_FACTS_SCHEMA;
  sources: readonly RunSource[];
  environments: Readonly<{ demo: RunFact; staging: RunFact; realUse: RunFact; review: RunFact; record: RunFact; after: RunFact; checked: RunFact }>;
  demo: Readonly<{
    name: RunFact; kind: RunFact; checked: RunFact;
    services: readonly Readonly<{ name: RunFact; mode: RunFact | null; opens: RunFact | null; today: RunFact }>[];
  }>;
  runner: Readonly<{
    what: RunFact; closed: RunFact; data: RunFact; uncalled: RunFact; missing: RunFact;
    /** `model` is named by a version file. Without one, `tested` is the model whose recorded test ran the calculation. */
    entries: readonly Readonly<{ name: string; version: RunFact; model: RunFact | null; tested: RunFact | null; fault: RunFact | null }>[];
  }>;
  api: readonly Readonly<{ model: string; id: RunFact; version: RunFact }>[];
  first: readonly Readonly<{ id: "hosting" | "real_use"; issue: RunFact; state: readonly RunFact[] }>[];
  calculator: Readonly<{ model: RunFact; id: RunFact; version: RunFact; tested: readonly RunFact[] }>;
}>;

const Text = z.string().trim().min(1);
const Fact = z.strictObject({ text: Text, source: z.int().min(0), place: Text });
const FactsShape: z.ZodType<RunFacts> = z.strictObject({
  schema: z.literal(RUN_FACTS_SCHEMA),
  sources: z.array(z.strictObject({ path: Text, sha256: z.string().regex(/^[a-f0-9]{64}$/) })).min(1),
  environments: z.strictObject({ demo: Fact, staging: Fact, realUse: Fact, review: Fact, record: Fact, after: Fact, checked: Fact }),
  demo: z.strictObject({
    name: Fact, kind: Fact, checked: Fact,
    services: z.array(z.strictObject({ name: Fact, mode: Fact.nullable(), opens: Fact.nullable(), today: Fact })).min(1),
  }),
  runner: z.strictObject({
    what: Fact, closed: Fact, data: Fact, uncalled: Fact, missing: Fact,
    entries: z.array(z.strictObject({ name: Text, version: Fact, model: Fact.nullable(), tested: Fact.nullable(), fault: Fact.nullable() })).min(1),
  }),
  api: z.array(z.strictObject({ model: Text, id: Fact, version: Fact })),
  first: z.array(z.strictObject({ id: z.enum(["hosting", "real_use"]), issue: Fact, state: z.array(Fact).min(1) })).min(1),
  calculator: z.strictObject({ model: Fact, id: Fact, version: Fact, tested: z.array(Fact).min(1) }),
});

/** Every recorded text in the facts, wherever it stands. */
function factsIn(value: unknown): RunFact[] {
  if (value === null || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(factsIn);
  return "source" in value ? [value as RunFact] : Object.values(value).flatMap(factsIn);
}
/** What each service of the local demo is, and what the recorded words on its hosting mean. */
const SERVICES: Readonly<Record<string, Readonly<{ label: string; hosted: boolean; text: string }>>> = Object.freeze({
  web: { label: "Web app", hosted: true, text: "Hosted as the GeFi website." },
  api: { label: "API", hosted: false, text: "Not hosted. Only local builds and container builds exist." },
  quant: { label: "Calculation service", hosted: false, text: "Not hosted. It runs in the demo only." },
  verifier: { label: "Verifier", hosted: false, text: "Not hosted. Only a container image exists." },
  postgres: { label: "Database", hosted: false, text: "Not hosted." },
});
/** What a later review found in a calculation on the runner's list, in plain words. */
const RUNNER_FAULTS: Readonly<Record<string, string>> = Object.freeze({
  "stat-arb-1.0.0": "A later review found a fault in it: it chooses its shares with knowledge from after the training period.",
});
const catalogued = (model: string) => definitions.find((item) => item.experimentId === model) ?? null;

/** Checks the facts: their shape first, then the rules that a shape cannot state. An error names the model, or the part, and the reason. */
export function parseRunFacts(raw: unknown): RunFacts {
  const read = FactsShape.safeParse(raw);
  if (!read.success) {
    const { path, message } = read.error.issues[0];
    const [part, index] = path;
    const row = part === "api" && typeof index === "number" ? (raw as { api: { model?: unknown }[] }).api[index]?.model : null;
    throw new Error(`model_run_facts_shape:${typeof row === "string" ? `${row}:` : ""}${path.join(".")}:${message}`);
  }
  const facts = read.data;
  const refuse = (what: string, reason: string): never => { throw new Error(`model_run_facts_rule:${what}:${reason}`); };
  const uses = new Set(factsIn(facts).map((fact) => fact.source));
  for (const index of uses) if (index >= facts.sources.length) refuse(`source ${index}`, "source_unknown");
  facts.sources.forEach((source, index) => { if (!uses.has(index)) refuse(source.path, "source_not_used"); });
  if (facts.environments.record.text !== "null") refuse("environments", "a_review_record_is_named");
  for (const { name, opens } of facts.demo.services) {
    if (!Object.hasOwn(SERVICES, name.text)) refuse(name.text, "service_without_name");
    if (opens !== null && opens.text !== "127.0.0.1") refuse(name.text, "service_open_to_a_network");
  }
  for (const { version, model, tested, fault } of facts.runner.entries) {
    if (model && tested) refuse(version.text, "model_named_twice");
    if ((fault === null) === Object.hasOwn(RUNNER_FAULTS, version.text)) refuse(version.text, fault ? "fault_without_sentence" : "fault_without_record");
  }
  const listed = [...facts.api.map((item) => item.model), ...facts.runner.entries.flatMap(({ model, tested }) => [model, tested].flatMap((fact) => fact ? [fact.text] : [])), facts.calculator.model.text];
  for (const model of listed) if (!catalogued(model)) refuse(model, "model_not_in_catalogue");
  for (const { model, id } of facts.api) if (facts.api.filter((item) => item.id.text === id.text).length > 1) refuse(model, `api_version_repeats:${id.text}`);
  return facts;
}

/** The checked facts. A changed shape stops the build of the page. */
export const RUN_FACTS: RunFacts = parseRunFacts(recorded);

/* ---------- one model ---------- */

/** The recorded words behind a sentence, with their file and the place inside it. */
export type RunEvidence = RunSource & Readonly<{ text: string; place: string }>;
export type RunStatement = Readonly<{
  /** One or more plain sentences. */
  text: string;
  evidence: readonly RunEvidence[];
  /** The day on which the record says it was checked or written, or null when the words have no date of their own. */
  asOf: RunEvidence | null;
  /** The file that was read and lists nothing for this model, or null. */
  searched: RunSource | null;
}>;
export type RunEnvironment = RunStatement & Readonly<{ id: "local_demo" | "staging" | "real_use"; name: string; state: string }>;
/** A service of the local demo. `runsAs` is its name in the demo's file. */
export type RunService = RunStatement & Readonly<{ runsAs: string; label: string; hosted: boolean }>;
/**
 * A calculation that the closed runner lists. `model` is the model that it belongs to, or null when no record names one.
 * `declared` is false when no version file has that name, so that only a recorded test ties it to the model.
 */
export type RunnerCalculation = RunStatement & Readonly<{ version: string; model: string | null; declared: boolean }>;
export type RunDecision = RunStatement & Readonly<{ id: "hosting" | "real_use"; title: string; issue: string; href: string }>;
export type ModelRunState = Readonly<{
  model: string;
  /** False for every model. The type allows nothing else, so a first deployment needs a change of this module. */
  deployed: false;
  /** The first sentence to print. */
  sentence: typeof NOT_DEPLOYED;
  /** The local demo, the test environment and real use, in that order. */
  environments: readonly RunEnvironment[];
  /** What exists as code: the services of the local demo. They are the same for every model. */
  demo: RunStatement & Readonly<{ services: readonly RunService[] }>;
  /** The code that starts one calculation in its own closed container. `versions` are the calculations of this model on its list. */
  runner: RunStatement & Readonly<{ missing: RunStatement; versions: readonly string[]; own: RunStatement; calculations: readonly RunnerCalculation[] }>;
  /** The versions of this model in the code of the API. */
  api: RunStatement & Readonly<{ versions: readonly Readonly<{ id: string; version: string }>[] }>;
  /** What must be decided before a model can be deployed, in order. */
  first: readonly RunDecision[];
  /** Only for the model with a public calculator: that calculator is another calculation than the tested version. */
  calculator: RunStatement | null;
}>;

const DECISIONS: Readonly<Record<RunDecision["id"], Readonly<{ title: string; text: string }>>> = Object.freeze({
  hosting: { title: "Where the platform runs", text: "Decided on 23 December 2026: the website stays where it is, and the API, the calculations and the database will run together in one region. The region for real use has not been named, and nothing may be set up or paid for yet." },
  real_use: {
    title: "Whether real data may be used",
    text: "No real customer data enters the platform before a security review records the decision \"go\". The review needs evidence for each required check and a test by an outside party.",
  },
});
const joined = (items: readonly string[]): string => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** The link to recorded words on the code host. It opens at the line where the place is a line. */
export const runEvidenceHref = ({ path, place }: Readonly<{ path: string; place: string }>): string =>
  `https://github.com/GenerativeFinance/gefi/blob/main/${path}${/^line \d+$/.test(place) ? `#L${place.slice(5)}` : ""}`;

/** Where one model can run, for a page slug, a catalogue slug or a model id. Throws for an unknown model. */
export function modelRunState(key: string, facts: RunFacts = RUN_FACTS): ModelRunState {
  const slug = findEntry(key)?.sourceSlug ?? key;
  const definition = definitions.find((item) => item.slug === slug || item.experimentId === key);
  if (!definition) throw new Error(`model_run_state_model_unknown:${key}`);
  const model = definition.experimentId;
  const { environments, demo, runner, first, calculator } = facts;
  const cite = ({ text, source, place }: RunFact): RunEvidence => ({ text, ...facts.sources[source], place });
  const says = (text: string, words: readonly RunFact[], asOf: RunFact | null = null): RunStatement =>
    ({ text, evidence: words.map(cite), asOf: asOf && cite(asOf), searched: null });
  const listsNothing = (text: string, file: number | undefined): RunStatement => ({ ...says(text, []), searched: file === undefined ? null : facts.sources[file] });

  const services = demo.services.map(({ name, mode, opens, today }): RunService => {
    const { label, hosted, text } = SERVICES[name.text];
    return { runsAs: name.text, label, hosted, ...says(text, [today, name, ...(mode ? [mode] : []), ...(opens ? [opens] : [])], demo.checked) };
  });
  const own = runner.entries.filter((entry) => (entry.model ?? entry.tested)?.text === model);
  const behind = ({ version, model: declared, tested, fault }: (typeof own)[number]): RunFact[] => [version, declared, tested, fault].flatMap((fact) => fact ? [fact] : []);
  const routed = facts.api.filter((item) => item.model === model);
  const hostedApi = demo.services.flatMap((service) => service.name.text === "api" ? [service.today] : []);
  const testedVersions = calculator.tested.flatMap(({ text }) => text.split("@").slice(1));
  return {
    model, deployed: false, sentence: NOT_DEPLOYED,
    environments: [
      {
        id: "local_demo", name: "Local demo", state: "Exists as code",
        ...says("A simulation that a developer can start on one computer. It is the same for every model and is not an environment for this one.", [environments.demo, demo.kind, demo.name], environments.checked),
      },
      { id: "staging", name: "Test environment", state: "Does not exist", ...says("A hosted copy for tests before real use. It has not been deployed anywhere.", [environments.staging], environments.checked) },
      {
        id: "real_use", name: "Real use", state: "Refused by the code",
        ...says("The API refuses to start for real use. A security review must first record the decision \"go\", and a later change of the code must lift the refusal. No such record exists.",
          [environments.realUse, environments.review, environments.record, environments.after], environments.checked),
      },
    ],
    demo: {
      ...says(`The local demo starts ${services.length} services: ${joined(services.map((service) => service.label.toLowerCase().replace(/^api$/, "API")))}. Only the computer that runs the demo can open it.`,
        [demo.name, ...demo.services.map((service) => service.name), ...demo.services.flatMap((service) => service.opens ? [service.opens] : [])]),
      services,
    },
    runner: {
      ...says("Code exists that starts one calculation from a fixed list in its own closed container. The container gets its input and nothing else: no network, no password and no file of the computer that runs it. It uses made-up data only. Nothing in the platform calls this code yet.",
        [runner.what, runner.closed, runner.data, runner.uncalled]),
      missing: says("The code that would give it the platform's jobs is not in the main copy of the code yet.", [runner.missing]),
      versions: own.map((entry) => entry.version.text),
      own: own.length > 0
        ? says(own.map(({ version, model: declared, fault }) => [
          declared ? `It can start ${version.text}, a version of this model.`
            : `It can start ${version.text}. A recorded test of this model ran that calculation, but this model has no version file with that name.`,
          ...(fault ? [RUNNER_FAULTS[version.text]] : []),
        ].join(" ")).join(" "), own.flatMap(behind))
        : listsNothing("It lists no version of this model.", runner.entries[0]?.version.source),
      calculations: runner.entries.map((entry): RunnerCalculation => {
        const { version, model: declared, tested, fault } = entry;
        const of = declared ?? tested;
        const name = of && `${findEntry(catalogued(of.text)?.slug ?? "")?.name} (${of.text})`;
        const text = declared ? `${version.text} is a version of ${name}.` : tested ? `${version.text} has no version file. A recorded test of ${name} ran it.`
          : `No version file and no recorded test ties ${version.text} to a model.`;
        return { version: version.text, model: of?.text ?? null, declared: declared !== null, ...says([text, ...(fault ? [RUNNER_FAULTS[version.text]] : [])].join(" "), behind(entry)) };
      }),
    },
    api: {
      ...(routed.length > 0
        ? says(`The code of the API lists ${joined(routed.map((item) => item.version.text))}, a version of this model. That API is not hosted, so no visitor can use it.`,
          [...routed.flatMap((item) => [item.id, item.version]), ...hostedApi], demo.checked)
        : listsNothing("The code of the API lists no version of this model.", facts.api[0]?.id.source)),
      versions: routed.map((item) => ({ id: item.id.text, version: item.version.text })),
    },
    first: first.map(({ id, issue, state }) => ({
      id, title: DECISIONS[id].title, issue: issue.text, href: `https://github.com/GenerativeFinance/gefi/issues/${issue.text}`, ...says(DECISIONS[id].text, [...state, issue]),
    })),
    calculator: calculator.model.text !== model ? null
      : says(`The public calculator of this model is a separate calculation: ${calculator.id.text}, version ${calculator.version.text}. The recorded tests ran ${joined(testedVersions)}. They did not measure the calculator.`,
        [calculator.id, calculator.version, ...calculator.tested]),
  };
}

/** One short sentence for an overview. */
export const runGlance = (state: ModelRunState): string => state.api.versions.length === 0 ? state.sentence
  : "Not deployed. The code of the API lists a version of this model, but that API is not hosted.";
