# GF-M61 point-in-time merger replay

Seven invented deals exercise the unchanged #730 mixed-consideration declaration. Terms, deadline changes, market marks and supplied forecasts use their registered publication dates. The producer receives only public terms and timeline events at the decision cutoff, with its outcome set to pending. Terminal outcomes and supplied settlement values enter the evaluation record separately. Changing future terms, release contents, and terminal dates and values left all seven signal decisions unchanged. [Registered population](protocols/gfm61-merger-availability-v1.json) · [Declaration PR](https://github.com/GenerativeFinance/gefi/pull/730)

The revision to the April announcement is effective May 2. It enters the repriced completed deal on its May 10 publication date, giving a $16 cash leg and a $30 stock leg. The other repricing is effective June 1 and public June 10, so its June 5 signal uses `v1`. The delayed completed deal uses its published July 10 expected-close date. The pre-announcement row has no public signal. The second delayed deal retains its signal and remains unscored because its terminal label arrives after the September 1 evaluation cutoff. Dates and values are synthetic.

## Settlement scenario and probability sensitivity

Amounts are USD per target share. Gross spread adds cash and marked stock consideration and subtracts the target entry mark. Each scenario discounts its payoff with the declared `0.99` factor and subtracts the fixed `$0.20` cost. Expected payoff at a fixed close probability subtracts the weighted failure haircut, discount drag and fixed cost from the gross spread. These are unhedged scenarios with supplied costs.

| Deal | Gross spread | Net close scenario | Net failure scenario | Expected at 25% | Expected at 50% | Expected at 75% |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Completed | 2.00 | 1.30 | −10.58 | −7.61 | −4.64 | −1.67 |
| Withdrawn | 4.60 | 3.884 | −12.55 | −8.4415 | −4.333 | −0.2245 |
| Delayed, then completed | 3.00 | 2.32 | −9.56 | −6.59 | −3.62 | −0.65 |
| Repriced, then completed | 2.00 | 1.34 | −10.54 | −7.57 | −4.60 | −1.63 |
| Repriced, then withdrawn | 4.00 | 3.30 | −13.53 | −9.3225 | −5.115 | −0.9075 |
| Delayed, unresolved at label cutoff | 4.00 | 3.33 | −10.53 | −7.065 | −3.60 | −0.135 |

For the repriced completed deal, the 50% baseline produces a $6 failure haircut, $0.40 discount drag and $0.20 cost against a $2 gross spread. The resulting expected net is −$4.60 per share. The producer's conditional breakeven level stays separate from the frozen caller probability used in scoring.

## Brier and scored population

Five eligible terminal labels enter every score, with three completions and two withdrawals. The other two cases remain in the report. The supplied probabilities score **0.219**. The walk-forward Beta(1,1) baseline scores **2/9 ≈ 0.2222**. The fixed 25%, 50% and 75% assumptions score **0.3625**, **0.2500** and **0.2625**, respectively. The March 1 completion publication is excluded from the March 1 forecast's baseline. The March 20 delayed-deal signal sees that prior completion but has no access to the future withdrawal label, giving it a walk-forward baseline of `2/3`. The results measure scoring conformance on five controlled labels. Empirical calibration and uncertainty remain unmeasured. [Full retained records](results/gfm61-merger-availability-v1.json)

## Reproduce

Registration `f90354f8d26ea4f48c69d14dc84a2ed0e7dec3e9` was published before scoring at `828f88f1d96fef1a22c3e003bdc7cdfe19a4e1b2` with CPython 3.12.14 on Linux. Retained result SHA-256 `14fea334358a814d331eca0d3532bf04b85003d0ab9633ce5549dfd2202e23fc`.

From `platform`:

```bash
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p 'test_merger_availability_replay.py'
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_m61_merger*.py'
python evaluation/merger_availability_replay.py --verify evaluation/results/gfm61-merger-availability-v1.json
out=$(mktemp -d)
timeout 20s python evaluation/merger_availability_replay.py --out "$out/replay.json"
cmp "$out/replay.json" evaluation/results/gfm61-merger-availability-v1.json
```

Empirical GF-M61 remains `not_run`. It needs permitted timestamped terms, amendments, quotes and resolutions, including failed and unresolved deals, plus an out-of-time study with calibration uncertainty and financing, borrow and execution costs where applicable. Authorized workspace execution, durable per-attempt evidence and genuine availability and failure states also remain open. [#173](https://github.com/GenerativeFinance/gefi/issues/173)
