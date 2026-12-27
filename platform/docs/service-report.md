# Internal service report (#1527)

**Status:** tested with 100 synthetic operations. **Nothing in the running platform calls it, no telemetry or alert service is connected,
and it makes no uptime claim.** It exists so that operators can agree on a count before anyone proposes a customer objective.

- **Outcomes come only from the job ledger.** Probes and traces are shown beside them and never change them.
- **The objective is fixed at admission.** A later change applies only to later jobs.
- **Only a verified customer cancellation leaves the count,** and only before the deadline and before any final outcome.
- **Late and overdue work counts as failed.** Work that is not due yet is listed separately.

## The rate is a range

With `G` results on time, `U` outcomes without evidence and `N` due operations, the rate lies between `G/N` and `(G+U)/N`. A target is met or
missed only when both ends agree. There is no rate at all when an organisation could not be read, was read before the window closed, or has a
job without an objective, because then `N` is unknown.

The cost per accepted result includes retries and failed jobs, by currency. It is undefined when nothing was accepted or one cost is unknown.

## What may leave as telemetry

`service-telemetry.ts` exports only values from fixed lists. Anything else becomes `other`, and the number of such values is exported too.
Unknown fields, baggage and exemplars are dropped. Alerts name a journey, a cohort and a cause, and no institution, person, job or amount.

## Not done

- The view under `/admin`, a weekly schedule, and a real alert channel. Alert state is held in memory.
- Owner choices: journeys, deadlines, targets and who responds (#1282).
- A source for "the customer asked for this cancellation". Without one, a cancellation counts as a failure.
