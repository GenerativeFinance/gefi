import { digest } from "@gefi/schemas/domain/common";
import { isAbsolute } from "node:path";
import type { ApprovedProducer } from "./approved-runs.js";
import { pinnedPython, type PythonOutcome } from "./pinned-python.js";

/** `backtest_run` and everything it imports. A changed file is refused until its digest is reviewed here. */
const modules: Record<string, string> = {
  "evaluation/backtest.py": "77ce324ed424324efc70ae56c347fc57e6f81677e129b58694a93a3b132f4c93",
  "evaluation/backtest_run.py": "373ac1e8d22507332c66c939e35452066fb2fcc132993d27bd8739892db80415",
  "evaluation/bias_control.py": "09a1e1425363f0bf0431cc1af8beea0ef464f0a4d988a05fab5e878078fd0851",
  "evaluation/evaluation_study.py": "fa78daa76faa60e9e40abd336d917c02bc3beb59e84a94f38335dbe435fd220b",
  "evaluation/harness.py": "b5fe928e83e7720d20513f979bdd396c00cc3c584321d3e407e375133643fe12",
  "services/quant-engine/gefi_quant/__init__.py": "363980e4e5217ada9858ec7a9153a181a396396af86cd72c057c6f05f066353b",
  "services/quant-engine/gefi_quant/cash.py": "4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f",
  "services/quant-engine/gefi_quant/directional_common.py": "6cda73bb843566f40f29add5039527a55062d51f3ba0d407b9d0be46a7916d1e",
  "services/quant-engine/gefi_quant/reference_common.py": "92756ad81238b21b7dcd78ed8a7e3262a61d87755ed7ebc03779197f09e1047c",
  "services/quant-engine/gefi_quant/trend_following.py": "5442d2491e629357d4d6330125d010a3106f925c65f4b1eee128b275c045d711",
};
const script = `
import json, sys
sys.path.insert(0, sys.argv[1])
import backtest_run
try:
    json.dump(backtest_run.main(json.load(sys.stdin)), sys.stdout, separators=(",", ":"), allow_nan=False)
except backtest_run.REFUSALS as error:
    print(error.code, file=sys.stderr)
    sys.exit(2)
`;
/** Previews and comparisons are free to ask for, so only a few run at once and the rest are told to try again. */
export const MAX_AT_ONCE = 4, BACKTEST_BUSY = "backtest_busy";
export const BACKTEST_INPUT = "backtest-input", BACKTEST_VERSION = "backtest-run-1.0.0";
export type BacktestProducer = { approved: ApprovedProducer; preview(input: unknown): Promise<PythonOutcome>; compare(runs: { key: string; output: unknown }[]): Promise<PythonOutcome> };

export async function backtestProducer(python: string): Promise<BacktestProducer> {
  const files = Object.entries(modules).map(([from, sha256]) => ({ file: from.replace(/^evaluation\/|^services\/quant-engine\//, ""), from, sha256 }));
  const { environmentSha256, call } = await pinnedPython(python, files, script, "backtest-environment-v1");
  let active = 0;
  const limited = async (request: unknown): Promise<PythonOutcome> => {
    if (active >= MAX_AT_ONCE) return { reason: BACKTEST_BUSY };
    active += 1;
    try { return await call(request); } finally { active -= 1; }
  };
  return {
    approved: { dependencyId: BACKTEST_INPUT, modelVersion: BACKTEST_VERSION, producerSha256: await digest("backtest-module-set-v1", modules), environmentSha256,
      produce: (request, changes) => call({ operation: "run", request, changes }) },
    preview: input => limited({ operation: "preview", input }),
    compare: runs => limited({ operation: "compare", runs }),
  };
}

/** Backtests are off unless the operator names the interpreter. */
export async function backtestProducerFromEnvironment(env: NodeJS.ProcessEnv): Promise<BacktestProducer | undefined> {
  const python = env.GEFI_BACKTEST_PYTHON;
  if (python === undefined) return;
  if (!isAbsolute(python)) throw new Error("backtest_python_absolute_path_required");
  return backtestProducer(python);
}
