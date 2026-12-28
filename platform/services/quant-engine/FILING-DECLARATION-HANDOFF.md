# Filing language measurement declaration

Refs #116 #81. `filing-sentiment-1.0.0`, registry ID
`filing-sentiment-1_0_0`, model definition `model-sentiment-from-filings`, entry
`gefi_quant.filing_sentiment.analyse_filing`. The producer and its original
tests remain unchanged. This adds the missing model-local declaration, not a
competing shared registry or envelope. Capability is `deterministic`.

The complete five-file Python import closure and original reference test bytes
are SHA-256 pinned. The closed input/output JSON schemas and examples live in
`declarations/filing-sentiment-1.0.0{,-example}.json`. Sixteen synthetic interfaces
cover counts, signed tone, original offsets, amendment/prior identity, future
and other-issuer exclusions, no comparator, empty/malformed/OCR/language
abstention, partial coverage, neutral and tied tone, longest match, negation
window, legacy scope and proof refusal. Seven semantic refusal records and
eight collected declaration methods supplement the unchanged ten producer/
evaluation methods. They are conformance, not statistical corpus measurements.

## Supported interface and mathematical interpretation

This interface selects an English caller-versioned lexicon, single-token
negations, at most five prior filings and eight sections per filing, each at
most 32768 Unicode code points with a 512-character title. The unchanged
producer accepts a larger population; it is outside this bounded declaration.
No latency or memory limit is inferred from these shape bounds.

Each original section is plain text already supplied by the caller. `html_text`
and `ocr_text` identify source format; this function performs neither HTML
sanitization nor OCR. Escape quotes as text in the product. The ASCII regex
tokenizer does not provide language-aware Unicode tokenization. Matching is
case insensitive and chooses the longest non-overlapping token phrase.
Punctuation/sentence boundaries do not reset matching or the preceding-token
negation window; a cross-sentence phrase can enter counts without fitting
inside a displayed sentence. These known lexical limitations remain explicit.

Offsets are zero-based, half-open **Unicode code-point** indices relative to
the exact section text. JavaScript string offsets use UTF-16 code units: in
`📊 Café improved.`, the `improved` evidence is `[7,15)` in the producer and
`[8,16)` in UTF-16. S03 must convert using the original text (e.g. slice
`Array.from(text)` by code points) rather than applying code-point indices to
`text.slice`. Do not normalize, trim or replace the section before highlighting.

Counts are integer lexical hits, not probabilities. The example's fourteen
ASCII tokens contain positive1, negative2, uncertainty1, litigious1 and
forward-looking1. Net tone is `(1-2)/(1+2) = -0.333333333333`. Each ratio uses
exact fractions and twelve-place half-even display. Sentence labels can share
evidence: summing all repeated displayed evidence would double count hits.
Per1000Words is `1000*hits/words`, null with no token. Net tone is null with no
tone hit; tied nonzero counts yield zero. Source coverage is measured-section
characters / supplied-section characters, not annotation validity or source
authority. Empty total text gives null, unsupported nonempty text zero, and
the partial example gives `102/112 = 0.910714285714`.

The latest strictly earlier same-issuer publication is selected; future,
simultaneous and other-issuer inputs are excluded/counted. Ties use supplied
version then input order. Same filing ID is labeled amendment but the producer
does not establish a monotone or authenticated version chain. Earlier tone1
compared with current-1/3 yields change-4/3. The configuration digest binds all
supplied bytes, including excluded records; it is not an authorization receipt.

## Owner integration and remaining criteria

S06 must use the existing authorized model workflow to bind the permitted
filing snapshot, original section bytes, issuer/version/publication identity,
lexicon content/version and current tenant rights to the declared model/source,
configuration, worker environment and generated artifacts. Schema validation
does not replace semantic execution or grant access. Reject ambiguous terms,
duplicate section IDs, malformed calendar times and foreign authority fields;
execute the pinned producer and validate its result. Do not trust a caller's
`verified` flag, quote, digest or amendment label as source authority.

S02 owns counted canonical collection and experiment admission; these tests
are under the existing evaluation suite and never score a final NLP holdout.
S03 should present the document measurement, cited source passages, units,
prior comparator, abstention and scope. It must not turn this deterministic
lexicon into calibrated confidence, future returns or a generic trained model.
No shared API/database/schema/CI/UI changes are made in this slice.

The original issue requires permitted, issuer-separated, time-ordered manually
annotated filings, including malformed/scanned cases, before statistical
scoring. No such approved corpus, annotation agreement, classifier or registered
holdout is available here. Reference `evaluate_spans` tests exercise F1 and
leakage arithmetic only; they do not establish a GF-M03 result. Class
probabilities stay null, calibration `unavailable_unscored_lexicon`, experiment
`not_run`, full-workload proof unsupported. Proof-required returns blocked /
`UNSUPPORTED_CAPABILITY`. No return-prediction, public catalogue F1/IR/latency,
training-corpus or production-availability claim is substantiated by this PR.
Authorized shared execution/result envelopes, owner-approved corpus/evaluation
and supported result UI remain prerequisites; #116 stays open.

## Probability calibration check (`sentiment-calibration-1.0.0`)

`gefi_quant.sentiment_calibration.evaluate_sentiment_calibration` checks declared class probabilities against held-out reviewer labels. It runs no classifier. The lexicon above still has no probabilities, and its calibration stays unavailable.

The caller supplies documents with publication times, labelled training passages, and holdout passages with one probability for each of `negative`, `neutral` and `positive`. The result has the Brier score, the reliability of each class in the declared bins, and the calibration error. The same figures are given for a baseline that always forecasts the training class shares. All values are exact fractions.

- **Time:** the classifier freeze, the registration of bins and limits, and every training publication and label must be before `holdoutStart`. Holdout publications and labels must not be after `evaluationCutoff`. A breach is refused.
- **Separation:** an issuer, a document or an identical text on both sides is refused. Remove near duplicates first with `near_duplicate_split`.
- **Left out of the score:** missing, ambiguous and disputed labels and missing probabilities. Each passage is listed with its reasons, and nothing is imputed.
- **Counts:** passages of one filing are not independent, so scored passages, documents and issuers are shown together.
- **Verdict:** `inconclusive` below any declared minimum. Otherwise `passed` needs every class within the calibration limit and a Brier score better than the baseline by more than the declared margin.

A `passed` verdict describes agreement with the supplied labels. It is not a GF-M03 result and says nothing about returns. The worked example has four scored passages and is `inconclusive`. GF-M03 stays `not_run`: there is still no permitted corpus, reviewer agreement measure or registered classifier.
