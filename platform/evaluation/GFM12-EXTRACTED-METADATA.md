# GF-M12 screening on extracted metadata (#125)

Refs #125. Development-only, synthetic. The registered development trace
(`GFM12-DEVELOPMENT-TRACE.md`) screens with authored sidecar metadata and notes that
actual extraction was not measured. `gfm12_extracted_metadata_review.py` closes that
specific gap through the existing `claim_anomaly.screen_claims` interface. It does not
select a threshold, rescore a holdout or alter any retained attempt.

Permitted input: the 60 retained attempt-2 JPEGs only. Each payload must match the
`payloadSha256` in the retained result, and the result must match its receipt
(source `7d2dc98c`, canonical digest checked). Altered, missing or extra files are refused.

| Stage | Metadata | Referred claims | Exact-reuse reasons | Missing-metadata abstentions |
| --- | --- | --- | --- | --- |
| sidecar | authored sidecar; 6 hashes withheld | 29 | 142 | 6 each |
| extracted | bytes only: no EXIF, no admitted timestamps | 29 (identical) | 142 (identical) | 60 each |
| recovered | reviewer requests the 6 withheld hashes from the permitted payloads | 35 (+6 withheld-hash claims) | 206 | 60 each; `hash_missing` 0 |

EXIF time is admitted only with an explicit UTC offset tag. Local EXIF time is treated as missing.
A malformed reviewer timestamp is refused by the producer (`INVALID_TIMESTAMP`).

Every stage returns only `refer_for_human_review`, `automatedDenial: not_supported` and
`decisionAuthority: human_investigator`. Non-referred claims remain
`no_rule_triggered_not_cleared`. Nothing is denied, cleared or found to be fraud.
Recovery restores referral only; human review itself is unperformed.

```sh
PYTHONPATH=evaluation:services/quant-engine python -m gfm12_extracted_metadata_review --out /tmp/gfm12-extracted.json
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm12_extracted_metadata_review.py -v
```

Remaining gates for #125: embedded-metadata payloads (these fixtures carry no EXIF), a
stronger caller hash or vision model, localisation, the S03 workspace review view, and
permitted real data.
