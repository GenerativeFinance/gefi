import type { RunSnapshot } from "@/lib/m8/model-workspace";
import { runName } from "@/lib/m8/run-name";
import { CopyId } from "./g10-copy-id";

/** G10-S02: a run calculated in this tab goes by its name; a demo fixture keeps its short ID. */
export function RunLabel({ run }: { run: RunSnapshot }) {
  return <span className={run.origin === "local_session" ? undefined : "mono"} style={{ overflowWrap: "break-word" }}>{runName(run)}</span>;
}

/** The exact ID with Copy ID, shown once where the page identifies the run. The button is not printed. */
export function RunId({ run }: { run: RunSnapshot }) {
  return (
    <span className="row" style={{ display: "inline-flex", gap: "0 8px" }}>
      <code className="mono" style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>{run.id}</code>
      <span className="no-print"><CopyId value={run.id} /></span>
    </span>
  );
}
