# GF-M88 numerical handoff — monte-carlo-1.0.0

Refs #200. Entry point `gefi_quant.monte_carlo.monte_carlo` generates correlated
synthetic geometric **dimensionless index** paths, not minor-unit cash flows or
trained generative forecasts. Explicit currency is null; no FX/asset calibration
is inferred. Every configuration field is required. Initial finite positive
levels <=1e12, integer annual drift/volatility PPM, actual-day/365 steps, dates,
correlation, path counts and RNG identity must be supplied.

Arithmetic SDE drift uses log increment `(mu - sigma²/2)*dt + sigma*sqrt(dt)*Z`;
log-return-mean mode uses `mu*dt` instead. Volatility is annualized. A correlation
matrix must be symmetric within 1e-12, unit diagonal, finite and PSD within
1e-12 Cholesky tolerance; singular valid matrices are supported. Limits: eight
states, 120 steps, 20,000 paths, 250,000 total state updates, five retained paths.
Nonfinite paths or out-of-range analytic moments fail; no failed path is silently
removed from the denominator. Successful results report zero failed samples.

The RNG is `pcg32-xsh-rr-64-32-box-muller-v1`: 64-bit modular state and standard
PCG32 initialization, explicit uint64 seed and 63-bit stream; open-interval
uniforms `(uint32+.5)/2^32`; cosine then cached sine Box–Muller normals. The
[official PCG reference](https://www.pcg-random.org/using-pcg-c-basic.html) provides
the independent seed42/stream54 six-word vector used in tests. This is a
deterministic simulation RNG, not a security/entropy claim. Floating transcendental
replay requires the recorded Python/platform math environment, not a promise of
cross-platform bitwise equality. No dependency on NumPy's changing RNG defaults.

Summaries include sample mean/variance/second moment, analytic GBM moments,
mean-path, selected sample paths and type-7 interpolated terminal quantiles.
Mean SE is sample standard deviation / sqrt(n), unavailable for n=1. Quantile SE
uses sixteen nonoverlapping equal batches for n>=256; unused remainder paths are
declared in batchPathsUsed. This estimates Monte Carlo sampling uncertainty, not
market/model uncertainty or a calibrated confidence level. No universal convergence
threshold is invented. Wall time is measured by the fixture/reference runner,
outside the pure deterministic result.

`monte-carlo-reference-protocol.json` froze seed, stream, 8,192 paths and analytic
moment tolerances before sampling: mean error <=5 analytic SE +1e-10; second-moment
error <=5 analytic second-moment SE +1e-8. Five methods collect official RNG,
zero-volatility, drift distinction, analytic moment, replay/prefix, invalid/PSD
correlation and resource cases. Actual reference observations retain analytic
values, measured errors, units, runtime, criteria and status. This is a partial
synthetic reference check, **not** full GF-M88 or learned-generator evaluation.
The inherited stack collects 77 Python methods and retains 43 TS preview tests.

GF-M88 remains `not_run`; complete-workload proof unsupported. Shared #73 accepted
result ingestion, #81 registry/contracts, #67 tiers, tenant quotas, durable jobs
and UI remain with their owners. Proof-required unsupported requests must be
blocked by those adapters, never stamped with an unrelated proof. No Student-t,
empirical bootstrap, calibrated P50/P90 or measured investment utility is claimed.
