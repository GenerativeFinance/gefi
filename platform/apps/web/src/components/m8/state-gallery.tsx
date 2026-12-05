"use client";
import { useState } from "react";
import { StatePanel } from "./state-panel";
const STATES = {
  loading:
    "Waiting for a future connected service; this is a state preview, not an active request.",
  empty: "No records exist in this preview. Choose a supported demo template.",
  filtered_empty: "No records match the filter. Clear filters to recover.",
  partial:
    "Some sources are missing. Unavailable values are not replaced with zero.",
  stale:
    "The input version changed after this result. Recalculate before using a new snapshot.",
  unavailable:
    "This service or capability is not connected. No fixture fallback was applied.",
  no_access:
    "Permission-denied design state only; actual server authorization is not implemented by a visual control.",
  invalid:
    "Correct the input associated with the error. Preserve the user’s draft.",
  failed:
    "A future service request failed; no successful receipt should be invented.",
  local_success:
    "A local draft was retained in memory only; no backend action is implied.",
  unsupported_proof:
    "The selected relation is unsupported. A standalone proof cannot validate it.",
  simulated_pass:
    "Simulated pass is a fixture result, never a real Verified state.",
};
export function StateGallery() {
  const [state, setState] = useState<keyof typeof STATES>("unavailable");
  return (
    <section className="card col">
      <h2 className="b">Shared state and metric vocabulary</h2>
      <label className="col sm">
        Preview state
        <select
          className="btn"
          value={state}
          onChange={(event) =>
            setState(event.target.value as keyof typeof STATES)
          }
        >
          {Object.keys(STATES).map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      </label>
      <div role="status">
        <StatePanel
          title={state.replaceAll("_", " ")}
          tone={["invalid", "failed"].includes(state) ? "error" : "info"}
        >
          {STATES[state]}
        </StatePanel>
      </div>
      <div className="tw" role="region" tabIndex={0} aria-label="Metric states">
        <table className="tbl">
          <caption>
            Distinct metric states; no NaN, bare units or fabricated zero
          </caption>
          <thead>
            <tr>
              <th>Meaning</th>
              <th>Display</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Known zero</th>
              <td>USD 0 · measured zero in this example</td>
            </tr>
            <tr>
              <th scope="row">Unknown</th>
              <td>— · source value unknown</td>
            </tr>
            <tr>
              <th scope="row">Unavailable</th>
              <td>— · service unavailable</td>
            </tr>
            <tr>
              <th scope="row">Not measured</th>
              <td>— · measurement has not run</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="sm mu">
        These are component previews. None is an authorization event, actual
        running job or cryptographic receipt.
      </p>
    </section>
  );
}
