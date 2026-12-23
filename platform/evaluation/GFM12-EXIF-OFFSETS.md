# Synthetic claim-image EXIF offsets

The existing retained JPEG study intentionally used images without embedded
EXIF. This separate research reader tests offset-bearing bytes using four
synthetic regression cases and the existing claim referral function. The
archived extraction, study and screening rules remain pinned.

- A capture at 12:00 with +02:30 is 09:30 UTC. A modification at 09:30 with
  −01:00 is 10:30 UTC and triggers the reviewed modification-after-report
  reason when reported at 09:00 UTC.
- A June 5 capture at 00:30 with +02:00 becomes June 4 at 22:30 UTC. A
  date-only June 5 loss has no attached timezone. The adapter preserves
  the normalized instant for review and withholds it from the legacy
  pre-loss rule rather than creating a day-boundary false positive.
- Missing or malformed timestamps or offsets, and the unknown offset
  marker −00:00, give a missing-time abstention. Offset-bearing instants
  must have a valid calendar date and a supported explicit offset.
- The reader accepts bounded JPEG fixtures. The metadata parser uses a
  20,000,000-byte and 40,000,000-pixel research limit.

From `platform/` on Python 3.12.14 and Pillow 13.0.0:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation:services/quant-engine \
  python3 -m unittest discover -s evaluation/tests -p test_gfm12_claim_exif_offsets.py -v
```

Four tests passed. Editable metadata can reflect camera clock drift, edits,
or legitimate re-encoding. The fixture interpretation is intentionally
narrow. It supplies a human review reason, never an automated denial,
clearance or fraud finding. Authentic metadata provenance, permitted image
data, localization quality and independent investigator review remain open.
