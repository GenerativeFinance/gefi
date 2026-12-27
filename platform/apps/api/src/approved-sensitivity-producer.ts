import { digest } from "@gefi/schemas/domain/common";
import type { ApprovedProducer } from "./approved-runs.js";
import { pinnedPython } from "./pinned-python.js";

/** `approved_sensitivity` and everything it imports. A changed file is refused until its digest is reviewed here. */
const modules: Record<string, string> = {
  __init__: "363980e4e5217ada9858ec7a9153a181a396396af86cd72c057c6f05f066353b",
  cash: "4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f",
  debt: "18276846e0c79251db3592852e7f48a186d57b2ea0c1b8979fa636510a4d353e",
  discounting: "0eab1f18be249193f5f89490cb1cccc44ab2e630fdc719fa14cab9d7381ba05f",
  vc_valuation: "9da59aef0cb1cd99f89cbb0e894e8a52cf41cacff189fe75d05d7bcc87e06017",
  venture_sensitivity: "ceb6c088c7c5a1ea3a43a505a61b12472f391f240987c269ca02f0f26f0dfbcc",
};
const run = `
import json, sys
sys.path.insert(0, sys.argv[1])
from gefi_quant.cash import NumericalError
from gefi_quant.venture_sensitivity import approved_sensitivity
try:
    given = json.load(sys.stdin)
    json.dump(approved_sensitivity(given["request"], given["changes"]), sys.stdout, separators=(",", ":"), allow_nan=False)
except NumericalError as error:
    print(error.code, file=sys.stderr)
    sys.exit(2)
`;

export async function approvedSensitivityProducer(python: string): Promise<ApprovedProducer> {
  const files = Object.entries(modules).map(([name, sha256]) => ({ file: `gefi_quant/${name}.py`, from: `services/quant-engine/gefi_quant/${name}.py`, sha256 }));
  const { environmentSha256, call } = await pinnedPython(python, files, run, "approved-sensitivity-environment-v1");
  return { dependencyId: "vc-valuation-input", modelVersion: "vc-valuation-1.0.0", producerSha256: await digest("approved-sensitivity-module-set-v1", modules),
    environmentSha256, produce: (request, changes) => call({ request, changes }) };
}
