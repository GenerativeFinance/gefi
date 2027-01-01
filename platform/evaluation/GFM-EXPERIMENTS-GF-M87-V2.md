# GF-M87 v2: the first run failed (#199)

Plan `evaluation/gfm_protocols/plans/v2.GF-M87.json` (SHA-256 `73fee352adb40c957817927fcf3d0b5e7fadff08736e4af47a42a18d69586d2b`) was registered before its measures ran. It measures `defi-protocol-risk-1.2.0`.

The first and only run ended as **failed**. Eleven of the twelve criteria passed. `list-order-change-count` was 210 of 287, and its limit is 0.

Cause, found after the run: in all 210 cases the only field that differs is `configurationSha256`, the digest of the input. It must change when the lists of the input are reversed. The registered text says "the output changes" and does not leave this field out. So the text of the criterion was wrong, and no tier, amount or score changed.

Two things to know when this run is read:

- The code for `later-record-influence-count` leaves the same digest out. Its registered text leaves out only `ignoredLaterRecords`. By the letter of the text this criterion would fail too, for the same reason.
- No criterion was changed after the run. The result is not admitted, and no project can run this version.

A new registration with two corrected texts needs a decision of the owner. This attempt would stay on record.
