import Link from "next/link";
import { CAPABILITIES, latestObservation } from "@/lib/m8/capability-register";

/** #112: one entry per real operation, listed rather than tabled so each reflows on a phone. */
export function CapabilityRegister() {
  return (
    <section className="card col" aria-labelledby="register-heading">
      <div className="ch">
        <h2 id="register-heading" className="b">Capability register</h2>
        <span className="sm mu">{CAPABILITIES.length} operations · an observation appears only when its check ran at that revision</span>
      </div>
      <ul className="col" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {CAPABILITIES.map((capability) => {
          const seen = latestObservation(capability.id);
          return (
            <li key={capability.id} className="st" data-testid={`capability-${capability.id}`}>
              <h3 className="sm b" id={`cap-${capability.id}`}>{capability.operation}</h3>
              <dl className="sm" aria-labelledby={`cap-${capability.id}`}>
                <dt className="mu">Route</dt>
                <dd><Link href={capability.route}>{capability.route}</Link></dd>
                <dt className="mu">Request</dt>
                <dd className="mono xs">{capability.endpoint ?? "None · stays in this browser"}</dd>
                <dt className="mu">Environment</dt>
                <dd>{capability.environment}</dd>
                <dt className="mu">Evidence</dt>
                <dd className="mono xs">platform/apps/web/{capability.evidence}</dd>
                <dt className="mu">Latest observation</dt>
                <dd data-testid={`observation-${capability.id}`}>
                  {seen ? (
                    <>
                      <span className={`chip ${seen.result === "passed" ? "ok" : "bad"}`}>{seen.result === "passed" ? "Passed" : "Failed"}</span>{" "}
                      {seen.date} at <span className="mono">{seen.revision}</span> · {seen.summary}
                    </>
                  ) : (
                    <>
                      {/* Name the missing field: no recorded run of this capability's evidence check, at any revision. */}
                      <span className="chip">Not observed</span> No recorded run of <span className="mono xs">{capability.evidence}</span> at any revision
                    </>
                  )}
                </dd>
                <dt className="mu">Operator action</dt>
                <dd>{capability.operatorAction}</dd>
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
