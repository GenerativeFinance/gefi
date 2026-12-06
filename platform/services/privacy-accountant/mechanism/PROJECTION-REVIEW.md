# Discrete component → conditional RDP review — Refs #64

S01 requested evidence for the separately versioned OpenDP discrete mechanism
before approving any projection into the existing Gaussian policy/accountant.
`projection_review.py` now supplies an executable, parameter-only comparison.
It samples no noise, reads no participant inputs, and performs no release or
ledger operation. The existing randomized mechanism and durable conformance
gates remain separate evidence.

The mathematical review obligation is explicit: a rho-zCDP bound supplies an
RDP bound alpha*rho at each order. The component's fixed public-slot zero-out
adjacency gives sensitivity at most its exact integer clipping radius. The
script calls the actual pinned OpenDP0.16.0 privacy map at that radius, sums
those returned rho bounds, and compares alpha*rho against the actual existing
dp-accounting0.6.0 curve from S01's unchanged stdin adapter. Comparisons use
exact rational representations of the returned floats, with no accepting
tolerance. This does not replace either backend or certify all floating-point
parameters. See [Bun and Steinke's zCDP definition](https://arxiv.org/abs/1605.02065)
and the [versioned OpenDP measure interface](https://docs.rs/opendp/0.16.0/opendp/combinators/fn.make_zCDP_to_approxDP.html).

Seven executed public parameter configurations cover sigma0.01,0.5,2,1000;
mixed-model composition of sigma2 and4; minimum1/65536 clipping grid radius;
and maximum64slots/64coordinates/C1024. All thirteen existing RDP orders
dominate the actual component bounds in each configuration. The maximum-noise
case has a zero margin at some orders; no strictly positive safety margin is
claimed. This finite selection is not exhaustive over continuous parameters.

Eight negative cases reject an understated curve, a changed tighter-noise
policy, another protected scope, an unapproved accountant version, a lost
composed release, an unsupported component shape and actual absence of each
backend. Absence is exercised with CPython `-S`, not a skipped test or a
manufactured successful result. The comparisons check conditional bounds;
they do not establish protected-unit enrollment, authorized data access or a
complete durable history.

Run with the two original independently hash-locked environments:

```sh
/mechanism-venv/bin/python platform/services/privacy-accountant/mechanism/projection_review.py \
  --accountant-python /accountant-venv/bin/python --out /tmp/new-projection-review
```

Do not merge the dependency locks: the accountant pins wrapt1.17.2 while the
mechanism pins wrapt2.5.2. A fresh attempted combined install failed dependency
resolution; that failure is retained. The successful run preserves the existing
process separation and locks. Both environments used CPython3.11.14.

Tested source `0aa4fa212643067990e20381a23d2228f6264120`, main base
`e7e032f64eb2a83017abb9adf0e382b35ff8b0f3`: **15 executed review cases, zero
skips**. Full parameter policies, actual OpenDP rho values, exact margins,
accountant results, source/lock/adapter hashes and native library hash are in
`evidence/projection-review/parameter-review/report.json`.

Separately, the existing actual randomized component gate passed **10/10** and
the owner PostgreSQL ledger composition passed **6/6**, zero skips, on the same
component source. Owner code is `9327b595a27d158f67fc9c961b67275ca8786299`;
no API/ledger/migration code differs from main. PostgreSQL18.6 on task-owned
loopback port57424, Node24.22.3, locked tsx4.23.15, macOS26.5.2arm64.
The six cases stage actual randomized public bytes, retain one release identity
under two concurrent reservations, refuse changed bytes, charge possible
disclosure once under two racers, refuse refund after disclosure and retain
the receipt/expenditure across a repository reconnect. One exposure is charged
epsilon2.2141091678455336 at delta1e-5; both owner and component still report
`blocked_sampler_unavailable`. This is the public-synthetic trusted-curator
conformance mode, not a protected-data deployment.

S01 still must review/approve the projection and discrete policy identity,
protected-unit-to-slot enrollment, immutable scope/parameters, production
runtime and replacement of the ordinary round's legacy counter. Cross-model
history, one protected unit obtaining multiple slots, current release authority
and complete exposure retention belong to that owner boundary. A passed review
report cannot authorize it. S02 owns any canonical collection/promotion; no
shared schema, CI or production flag changes here. S03 should display numerical
accounting, actual component execution and production release approval separately.
