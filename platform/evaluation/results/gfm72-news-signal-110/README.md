# GF-M72, attempt 1: failed

`first-result.json` is the first result of the registered plan `gfm_protocols/plans/GF-M72.json` (#184). It is kept as it came out. It was made at commit `79a81855e634e545cd951a48a9046f517e15368c`, with the engine `sentiment_signal_110.py` (SHA-256 `000dcc6e…`) and the measuring code `gfm_measures/gf_m72.py` (SHA-256 `24c1ebaf…`).

| Criterion | Result |
| --- | --- |
| Reference checks | 114 of 114 |
| Groups, signals, reports behind a signal, reports left out, order of the lists, later texts, refusals, repeated execution | 0 mismatches |
| State and settings of the answer | 1 of 56, so the experiment **failed** |

The plan and its thresholds were not changed.

**A fault of the engine.** For a decision on 1 January of the year 1, the engine gave the day back as `1-01-01T00:00:00Z`, without the leading zeros. Every year before 1000 was affected. The fault sits in a helper of version 1.0.0 that version 1.1.0 used. Version 1.1.0 now writes the day itself, always with four digits for the year. No signal was wrong.

The engine version was still a draft. It had no declaration and could not be run in a project, so it kept its number 1.1.0. The admitted result comes from the corrected engine. The measuring code did not change.

The receipt of the hand study was made with the first engine and is kept too. It repeats the wrong day in one case, `a_window_before_the_first_year`. All 114 checks hold for both engines.

## Waiting for the owner

The model is not admitted. The recorded receipt and the corrected engine differ in that one case. So `test_every_frozen_case_conforms_or_is_a_declared_refusal` in `test_news_signal_110_declaration.py` fails, and a project run of the study would not give back the recorded answers.

`record_reference_study.py` refuses to write a second receipt for the same study. A new study would need a new plan. Only the repository owner can allow either.
