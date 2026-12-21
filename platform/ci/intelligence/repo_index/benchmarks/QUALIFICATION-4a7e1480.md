# Repository context qualification at 4a7e1480

The frozen plan covers 12 tasks on 2,340 indexed symbols at commit 4a7e14802f5c04113ff79eb0e55de62fc6fdaa50.
It uses four development tasks and eight held-out tasks with the same 120-line limit per ranking.
Commit 8e8292e812de38c5ed92a75142ed0024a490b1be freezes the questions, relevance labels, method and budget
before scoring. The semantic comparison uses a declared repository concept vocabulary with exact token matching
and weighted overlap. It has no trained embeddings. The graph baseline uses the original symbol seeds and call
neighbours. Semantic hybrid combines lexical, concept and graph ranks through reciprocal-rank fusion.

| Ranking | Dev recall | Held-out recall | Held-out precision |
|---|---:|---:|---:|
| Lexical | 0.500 | 0.500 | 0.0591 |
| Symbol | 0.875 | 0.125 | 0.0114 |
| Semantic | 0.125 | 0.125 | 0.0024 |
| Graph | 0.750 | 0.000 | 0.0000 |
| Existing hybrid | 0.875 | 0.250 | 0.0136 |
| Semantic hybrid | 0.875 | 0.250 | 0.0139 |

All 12 tasks were scored and all 1,097 returned locator occurrences verified at the specified commit.
Two executions produced byte-identical reports with SHA-256
d5e5c6de8d28cdd9c06657d4842d165398ceb7c93e44de5363f22485db85d877. The existing 16-task historical
benchmark reproduced byte for byte with SHA-256 ff71627801bd04323f3eaa4b50664b1b567c518c026a95e74aa62c1297596fe4.
The held-out sample supports lexical ranking for this population. Concept expansion did not improve recall over the
existing hybrid. Grouped by task intent, lexical held-out recall was 0.500 for L1 and 0.500 for L2, with four tasks
in each group. Semantic recall was 0.250 for L1 and 0.000 for L2.

- **L1 repository-aware assistance.** The provenance tests and citation readback establish a repository grounding
  control. The current graph marks unresolved edges and has no CODEOWNERS file. Exact source verification does not
  establish that a retrieved statement answers the task. The lexical baseline missed half of the held-out targets.
- **L2 supervised engineering.** Incremental indexing from 4583b4ff to 4a7e1480 reused 208 records and parsed
  57 files in the benchmark scope. Its index and graph were identical to a full rebuild. Local tests cover stale
  citations, changed dependency resolution, interrupted publication and rollback. The benchmark did not run a model,
  propose or execute patches, measure engineering outcomes, or confer L2 qualification.
- **API and schema readback.** The current canonical API scan returned 75 routes with zero unresolved path
  expressions under the lexical parser. The canonical Drizzle set contained 35 ordered migrations, 73 modeled
  tables and 196 foreign keys. It reported 24 opaque statements. Across the six discovered migration sets the
  legacy journal still omits 0014_add_reports_table.sql. This is static source evidence. No database was opened.

Reproduce from a clone containing the pinned Git objects.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.repo_index.semantic_benchmark \
  --plan platform/ci/intelligence/repo_index/benchmarks/context-plan-4a7e1480.json \
  --out /tmp/context-result-4a7e1480.json
cmp platform/ci/intelligence/repo_index/benchmarks/context-result-4a7e1480.json /tmp/context-result-4a7e1480.json
```

[Frozen plan](context-plan-4a7e1480.json) · [Full result](context-result-4a7e1480.json)
