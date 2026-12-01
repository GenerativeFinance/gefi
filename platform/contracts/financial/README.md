# Exact cash receipts for cashflow-1.0.0 (#65)

Import `@gefi/schemas/financial-cash-v1`. This publishes Session 03's PR #224
input/result shapes without editing calc or quant implementations or recalculating
financial cash flows. Source and reported execution revisions are retained in the
fixture metadata; local tests validate schema/admission, not numerical execution.

Money remains canonical signed Int64 minor-unit strings; currency and minorDigits
are explicit. Growth is integer monthly parts-per-million. Calendar context,
unique dated events and complete monthly horizons are required. Static runway is
an exact rational/unbounded tag; projected threshold/zero crossings are separate
observed/not_reached tags. No missing value is represented by -1/NaN/Infinity.
Currency syntax does not establish an authoritative ISO exponent catalogue.

CashFlowArtifactV1 (`gefi.financial-result.v1`) binds the typed input/result to
trusted tenant/project, run/attempt/manifest, engine/source/environment identity
and an immutable input digest. It is a model-result artifact, not a second
experiment envelope. Store its actual JSON bytes using the existing OutputReceipt
and reference that receipt from the single #73 evidence envelope under a typed
financial artifact role. Do not cast exact money or rational runway into the old
numeric-only metrics record. Statistical/count metrics remain separately typed;
review, experiment, proof and privacy approval are not asserted by this payload.

Session 01 must resolve trusted bindings/current permissions, attach actual bytes
and adopt the core through API/tool/persistence adapters. Session 05 must render
points and separate crossing/static states. Legacy defaults are still migration
targets; #65 stays open until those integrations land. All GF catalogue experiments
remain not_run. Numerical truth still needs Session 03's independent engine tests.
