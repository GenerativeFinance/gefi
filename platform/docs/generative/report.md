# Board and LP report grounding (#190 / GF-M78)

**Evidence status (2026-12-07):** The *deterministic financial-facts* GF-M78
synthetic study is recorded as **passed** in
[GFM-EXPERIMENTS-S03](../../evaluation/GFM-EXPERIMENTS-S03.md).
The complete investor-facing reporting product is still **not runnable / not
evaluated** in the [public catalogue](https://gefi.io/explore/models/board-lp-report-generator).
These are separate statements: passing numeric tests does not prove a language
provider, correctly permissioned report workflow, ILPA/GIPS compliance or actual
investor distribution. The operational research and release gates are in the
[Board & LP Report Generator research specification](board-lp-report-research.md).

## Current bounded component

Capability board-lp-report-generator pins kind (board/lp), investorScope,
performanceRunId, markSnapshotId and commentaryVersion. Every source binds that
investor scope and the exact reporting period. Current server Admission must
include reports:<kind>:<investorScope>:read at generation, tool calls, commit,
read, review and export, including the independently resolved export recipient.
Reviewer scope revocation invalidates approval; unauthorized attempt history is
filtered. These are current server permissions, never frontend-selected roles.

One actual performance-engine output supplies figures and reconciliation residual.
Each performance_metric fact must explicitly declare exactly one gross/net label
and one realised/unrealised label. The component preserves values and units; it
never estimates fund performance. Mandatory cash_flows, marks and reviewed
commentary source roles and exact mark/commentary versions govern approval.
Missing or nonreconciled outputs remain draft gaps. Corrected source snapshots
invalidate earlier citations and approval; regeneration creates a new unapproved
revision. Exports recheck current recipient/data rights and perform no distribution.
A standards label is not certification.

## Known blockers and scope of evidence

The common durable citation/review component is tested with public synthetic
sources. The [producer-to-document workflow evidence](document-workflow-evidence.md)
also documents a blocker: the current durable project grants cannot ordinarily
provision the report-specific scope, so the remaining positive integration cases
use **fixture-only** authority. Actual live fund administration/provider inputs,
permitted language-provider evaluation, full financial-statement/ILPA mapping,
independent human report assessment and an authorized production recipient path
remain unproven. Attempts at unavailable complete-workload assurance must block.

Do not cite **GF-M78 passed** as if full AI-report accuracy were measured; do not
claim a “52-second” median, 100% live reconciliation, audited distribution logs,
firm-wide GIPS compliance, or an approved/distributed LP letter from these tests.
The existing output truth is **distribution: not_performed**; product-level
availability remains research-only.
