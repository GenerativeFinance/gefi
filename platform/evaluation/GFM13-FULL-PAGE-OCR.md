# GF-M13 full-page synthetic OCR

The [registered protocol](protocols/gfm13-synthetic-full-page-ocr-v1.json)
was committed at `5cb5aee0` before implementation and measurement. Twelve
full pages cover commercial invoice, bill of lading, letter of credit and
inspection certificate templates under normal, low-contrast and erased-value
conditions. Recognition takes the complete page image. The extractor finds
recognized printed labels and retains the value-only box and confidence.
The scorer compares those boxes with independently collected drawing bounds.

The existing bundle confidence checker consumes the actual extracted values,
page fingerprints and coordinates. It can mark a referenced field for review
and never approves export. The old supplied-field corpus and single-field
Tesseract crop probe retain their separate data and engine identities.

## Final synthetic attempt

[Attempt 1](results/gfm13-synthetic-full-page-ocr/attempt-1.json) passed the
preregistered document-level extraction criteria at implementation `1a37ad17`.
It accepted 31 of 32 present fields with exact text and qualifying location.
All 31 accepted fields were correct. All four erased controls abstained, as
did the low-contrast invoice date. The 12 clean fields were all accepted.
The confidence-free baseline had the same counts in this population.

| Document | Present | Exact accepted | Erased abstentions |
| --- | ---: | ---: | ---: |
| Commercial invoice | 8 | 7 | 1 |
| Bill of lading | 8 | 8 | 1 |
| Letter of credit | 8 | 8 | 1 |
| Inspection certificate | 8 | 8 | 1 |

Median recognition plus process startup was 259 ms for clean pages, 248 ms
for low contrast, and 253 ms for erased-value controls. The receipt retains
page digests, recognized lines, value boxes, confidence, missed locations,
latency and native driver identity. A restricted shell blocked the local
framework before recognition; the final population ran once after confirming
the framework on a separate development page.

The retained results apply to these synthetic printed-label forms and this
Vision revision. Operational extraction and discrepancy performance need
permitted representative bundles, independently annotated layouts and review
outcomes. S01 still owns authorized source admission, execution and receipt
retrieval. S03 can show score, source page, value box, and the review state
when the capability is admitted.

Run from `platform/` on a macOS system with Vision revision 3:

```sh
work="$(mktemp -d)"
swiftc -O evaluation/tools/gfm13_vision_ocr.swift -o "$work/ocr"
PYTHONPATH=services/quant-engine python evaluation/gfm13_full_page_ocr.py \
  --driver "$work/ocr" --out "$work/attempt.json"
```

Use a fresh preregistered corpus for a changed candidate or a new empirical claim.
