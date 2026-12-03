# Session 02 delivery and provenance

Inventory snapshot against main `cc735f82daeb22eb16e7181bf07be351a0ebb198`.
Here “reachable” means the exact accepted head is an ancestor as checked by
`git merge-base --is-ancestor <head> <ref>`.

| Work | Exact accepted head | Current reachability |
| --- | --- | --- |
| [#211 v1 wire and numeric vectors](https://github.com/GenerativeFinance/gefi/pull/211) | `1d24c7c` | Main |
| [#212 dependency controls](https://github.com/GenerativeFinance/gefi/pull/212), [#214 runtime](https://github.com/GenerativeFinance/gefi/pull/214) | `0c6e154`, `3828722` | Main |
| [#218 v1 fail-closed service and API](https://github.com/GenerativeFinance/gefi/pull/218) | `f506ed9` | Main |
| [#231 genuine Rust service](https://github.com/GenerativeFinance/gefi/pull/231) | `fde18d3af6104908b679e84e83a5e03d26f21662` | `67-session04-integration` and `67-native-proof-gate` |
| [#244 Session 04 integration](https://github.com/GenerativeFinance/gefi/pull/244) | `0fa91c2` | `67-native-proof-gate` and `67-session04-integration` |
| [#245 public research gates](https://github.com/GenerativeFinance/gefi/pull/245) | `63cad1e574b473bf28350472a1765c9a2eb097c0` | `67-session04-integration` at `2d96498517e61c450519b3e477976c1dbe9f85f5` |
| [#247 verifier/dependency CI](https://github.com/GenerativeFinance/gefi/pull/247) | `96bbb878a4fe244efa565b74ee19b6b845f450bc` | `74-genuine-verifier-contract` at `c15b447a33a16654bb9b4dc82ae7ebeda880d0af` |
| [#221/#222 adapter extensions](https://github.com/GenerativeFinance/gefi/pull/222) | `9560023` | Both native integration refs above |
| [#276 financial replay and workbook](https://github.com/GenerativeFinance/gefi/pull/276) | `64921054d169028af02de2ead59499532ef2ac88` | Owner forecast branch and the #282 financial review base |

Promote [#277 canonical CI](https://github.com/GenerativeFinance/gefi/pull/277)
through [#278 registry](https://github.com/GenerativeFinance/gefi/pull/278),
[#279 manifests](https://github.com/GenerativeFinance/gefi/pull/279) and
[#281 evidence](https://github.com/GenerativeFinance/gefi/pull/281).
[#283 datasets](https://github.com/GenerativeFinance/gefi/pull/283) and
[#285 jobs](https://github.com/GenerativeFinance/gefi/pull/285) follow that
sequence. [#286 v2 contract](https://github.com/GenerativeFinance/gefi/pull/286)
depends on #281 and brings forward `e3a47a4` unchanged. The Rust service and
public proof gates can move after #286 with their existing owner commits.
Session 01 owns API acceptance and persistent admission. Session 04 owns
the genuine proof implementation and Linux process enforcement.
[#282](https://github.com/GenerativeFinance/gefi/pull/282) requires the actual
Session 03 owner sources and #261 adapter ancestry. Its historical execution
source and fresh candidate execution are recorded independently.
