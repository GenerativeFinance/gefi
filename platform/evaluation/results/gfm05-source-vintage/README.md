# GF-M05 source-vintage qualification

This work qualifies inputs for a future port/time replay. The existing `commodity-flow-interface-1.0.0` and both [#731 synthetic missing-quantity attempts](../gfm05-missing-quantity/) retain their original identities. The new probes are limited to source intake and observed-flow reconciliation.

## Provider evidence

[Provider metadata](provider-metadata.json) records three HTTP 200 metadata responses, their byte digests, and the fields and dates visible at capture. The inspection used catalogue and schema material. The forecast population requires additional source records.

| Source | Verified fields and clocks | Qualified use and remaining evidence |
| --- | --- | --- |
| NOAA 2024 AIS catalogue and dictionary | January 1 through December 31, 2024 coverage dates, a catalogue publication date of February 25, 2025, and UTC broadcast time, MMSI, IMO, location, navigational status, draft and cargo type fields. The edition filters out Alaska. Some published vessel attributes incorporate a registry correction. | Useful for retrospective metadata and coverage planning. The broadcast timestamp dates the signal. Per-record release and vintage clocks, receiver denominator, verified voyage identity, cargo quantity and destination discharge are unavailable from these records. |
| USDA Grain Inspections | The table exposes export inspection date and certification date, carrier name, grain, destination, export port and weight in metric tonnes or pounds. Catalogue publication and update timestamps describe the table. | Existing qualification covers attributed agency inspection statistics. The historical report editions demonstrate revisions, with exact first-release bytes unresolved. The prior prospective capture can enter an inspection comparison at its verified capture time. Destination discharge quantity, exact UTC arrival and a stable join key remain unavailable. |

NOAA AccessAIS identifies its application content as CC0 and describes a quarterly update cadence. The Nationwide AIS 2024 catalogue describes coastal and ocean planning use. Evaluation, retention and redistribution require a rights decision for the exact delivery. This work used neither version as a finance replay dataset. [NOAA AccessAIS](https://coast.noaa.gov/accessais/) · [NOAA InPort 2024](https://www.fisheries.noaa.gov/inport/item/73064) · [NOAA data dictionary](https://coast.noaa.gov/data/marinecadastre/ais/data-dictionary.pdf)

The existing USDA record shows the March 21, 2024 Mississippi Gulf wheat value moving from 73 to 190 thousand tonnes across two report editions. Their historical `availableAt` remains null. The December 3, 2026 edition has a conservative verified capture cutoff of December 6 at 10:27:15 UTC. USDA describes service-level certificate data separately as securely accessible to customers for their own service results. [Existing USDA qualification](../../GFM04-GFM05-SOURCE-QUALIFICATION.md) · [Retained USDA report evidence](../point-in-time-source-qualification/usda-grain-inspections.json) · [USDA inspection view metadata](https://agtransport.usda.gov/api/views/sruw-w49i.json) · [USDA certificate access](https://www.ams.usda.gov/services/fgisonline/idw-cert)

## Synthetic intake and observed-flow probes

The public synthetic [fixture](../../fixtures/gfm05-source-vintage-v1.json) and [protocol](../../protocols/gfm05-source-vintage-v1.json) froze at `bb83399a57f6d62c243e2a4ad78a14d4425c678b) before scoring. Discharge ports and ISO weeks are disjoint between the two illustrative roles. These are fixed conformance probes. A future empirical holdout needs a separately frozen population, rules, metrics and thresholds.

- At the first South cutoff, 940 observed barrels came from two non-overlapping voyages. At the first customs receipt, the exact conversion of 158.987294928 m³ to 1,000 barrels replaced the duplicate AIS report and brought the total to 1,040 barrels. The naïve unreconciled total was 1,940 barrels.
- The later customs revision entered at its recorded UTC cutoff and replaced its parent, bringing observed cargo to 1,240 barrels. Backfilling the last vintage would have inflated the earliest cutoff by 300 barrels.
- The independent receiver roster counted two of four segments at first. The third arrived at the revision cutoff, bringing coverage to 3/4 and allowing the observed-volume estimate. The fourth stayed missing. With no published roster, the estimate stayed null even though observed cargo remained visible. The late estimate had source-declared bounds of 1,176 to 1,304 barrels.
- The source qualification withheld an unclocked record and refused the disallowed satellite source. The raw redistribution probe stopped before invoking the producer. These decisions use synthetic permission records. Live grants and archival rights still belong to the dataset owner.

[Attempt 1](attempt-1.json) passed seven of seven probes and all auxiliary checks. Its SHA-256 is `16aece87e7740a00f23f0afe688b7f0b87a02e147c357c14454654e2316307ee`. Receiver segment coverage measures fixture availability. The prior #731 result measured missing-quantity CRPS on synthetic data. Empirical volume MAE and calibrated interval coverage remain unmeasured. Price-impact error needs a separate versioned price model and target.

## Reproduction

```sh
python platform/evaluation/gfm05_source_vintage.py
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_gfm05*.py'
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_commodity_flow*.py'
```

The existing evaluation discovery collects the new tests. They also check exclusive rights expiry, missing prior vintages, delayed rosters, overlapping receiver intervals, unsupported mass-to-volume conversion and discharge-port overlap.

## Exact remaining replay dependencies

Obtain provider-approved voyage and terminal discharge manifests with a persistent join identity, both ports, UTC arrival and discharge, physical units, receipt and revision history, and an independent receiver coverage denominator. Bind their actual rights and digests through the owner dataset, activation and attempt/result interfaces. Keep pricing work separate and verify the authorized workspace presentation using its retained evidence.
