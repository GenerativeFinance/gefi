import { digest } from "@gefi/schemas/domain/common";
import { isAbsolute } from "node:path";
import type { ApprovedProducer } from "./approved-runs.js";
import { pinnedPython, type PythonOutcome } from "./pinned-python.js";

/** `backtest_run` and everything it imports. A changed file is refused until its digest is reviewed here. */
const modules: Record<string, string> = {
  "evaluation/backtest.py": "77ce324ed424324efc70ae56c347fc57e6f81677e129b58694a93a3b132f4c93",
  "evaluation/backtest_run.py": "a758788115e314af754d41e67f9816d7cd5e2db9a855a13d2fd8808e37b8b53a",
  "evaluation/bias_control.py": "d2be33b2d3d320d1fdea4a25b8de7b1e013bc13e0e59c24f664c32742f138128",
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
export const BACKTEST_INPUT = "backtest-input", BACKTEST_VERSION = "backtest-run-1.0.0";
export type BacktestProducer = { approved: ApprovedProducer; preview(input: unknown): Promise<PythonOutcome>; compare(runs: { key: string; output: unknown }[]): Promise<PythonOutcome> };

export async function backtestProducer(python: string): Promise<BacktestProducer> {
  const files = Object.entries(modules).map(([from, sha256]) => ({ file: from.replace(/^evaluation\/|^services\/quant-engine\//, ""), from, sha256 }));
  const { environmentSha256, call } = await pinnedPython(python, files, script, "backtest-environment-v1");
  return {
    approved: { dependencyId: BACKTEST_INPUT, modelVersion: BACKTEST_VERSION, producerSha256: await digest("backtest-module-set-v1", modules), environmentSha256,
      produce: (request, changes) => call({ operation: "run", request, changes }) },
    preview: input => call({ operation: "preview", input }),
    compare: runs => call({ operation: "compare", runs }),
  };
}

/** Backtests are off unless the operator names the interpreter. */
export async function backtestProducerFromEnvironment(env: NodeJS.ProcessEnv): Promise<BacktestProducer | undefined> {
  const python = env.GEFI_BACKTEST_PYTHON;
  if (python === undefined) return;
  if (!isAbsolute(python)) throw new Error("backtest_python_absolute_path_required");
  return backtestProducer(python);
}
