# GF-M42 joint project-finance stress

`gefi_quant.project_finance_joint_stress.project_finance_joint_stress` runs a
versioned, bounded joint scenario study over a complete existing project-finance
configuration. The registered GF-M42 v1 outcome and the one-driver sensitivity
study retain their own identities. This producer records `experimentStatus:
not_run` per call and returns `UNSUPPORTED_CAPABILITY` for proof-required calls.

- Supply a base with both construction and operating periods. Keep covenant,
  draw, repayment, reserve, distribution and date assumptions explicit.
- Supply a seed (unsigned 32-bit integer), 1–10,000 draws, and 1–32 different
  scenarios. Each scenario contains a unique ID, positive weight in ppm,
  a construction capex multiplier (1–10×), an operating revenue multiplier
  (0–10×), and an operations delay (0–120 periods). Weights sum to 1,000,000 ppm.
- Apply capex and revenue shocks first with existing half-even minor-unit
  posting. Then shift operating cash only, including the shocked receipts.
  The engine reports drivers pushed past the horizon as dropped. The base
  debt actions and test dates are kept contractually fixed.
- Replay the exact project kernel once per scenario and retain its status,
  shortfall, debt tail and covenant evidence. A stopped path retains the
  measured prefix. Later breaches or losses may still be unknown.
- Draw uniformly in `[0, 1,000,000)` with seeded MT19937. Map each draw to the
  cumulative weights in sorted ID order. All three drivers share the same
  scenario selection, so they keep their declared dependence. Report exact
  conditional incidence and observed sample incidence separately. Weighted
  covariance is `Σwxy − (Σwx)(Σwy)` using `w = weightPpm / 1,000,000`.

The two-atom synthetic reference has a 25% joint stress weight and an exact
capex/revenue covariance of −9,375,000,000 ppm². Base sponsor distributions
equal 40 minor units. Joint stress stops with a measured funding shortfall of
80 minor units and an outstanding debt tail of 80. The shortfall includes
the kernel's reserve deficits. It is an accumulated provision measure over
the computed prefix, not a loss estimate or a calibrated probability.

Reproduce from `platform/services/quant-engine` with
`PYTHONPATH=. python -m unittest discover -s tests -p 'test_m42*.py' -v`.
The model-local interface is available to an approved consumer. Registry
activation, permitted empirical input, and authorized project serving remain
independent integration requirements.
