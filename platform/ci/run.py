#!/usr/bin/env python3
"""Canonical CI runner. Persist normalized results, never raw test payloads."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import datetime
import fnmatch
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import socket
import time
import urllib.request

import failures
import rust_targets

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / "ci-results"
POSTGRES_FIXTURES = {
    "test-persistence.sh": {
        "postgres-persistence": "src/repository.test.ts",
        "postgres-connection-limits": "src/connection-limits.test.ts",
        "postgres-authorization": "tests/authorization.test.ts",
        "postgres-route-authorization": "tests/route-authorization.test.ts",
        "postgres-browser-sessions": "tests/browser-sessions.test.ts",
        "postgres-audit-scope": "tests/audit-scope.test.ts",
        "postgres-audit-chain": "tests/audit-chain.test.ts",
        "postgres-tenant-exit": "tests/tenant-exit.test.ts",
        "postgres-project-administration": "tests/project-administration.test.ts",
        "postgres-access-review": "tests/access-review.test.ts",
        "postgres-agent-interface": "tests/agent-interface.test.ts",
        "postgres-access-elevations": "tests/access-elevations.test.ts",
        "postgres-member-administration": "tests/member-administration.test.ts",
        "postgres-personal-workspace": "tests/personal-workspace.test.ts",
        "postgres-job-dispatch": "tests/job-dispatch.test.ts",
        "postgres-output-store": "tests/output-store.test.ts",
        "postgres-calculation-jobs": "tests/calculation-jobs.test.ts",
        "postgres-recovery-checkpoint": "tests/recovery-checkpoint.test.ts",
        "postgres-recovery-driver": "tests/recovery-driver.test.ts",
        "postgres-identity": "tests/identity-composition.test.ts",
        "postgres-contribution": "tests/contributions.test.ts",
        "postgres-tools": "tests/tools.test.ts",
        "postgres-tool-projects": "tests/tool-projects.test.ts",
        "postgres-acceptance": "tests/acceptance.test.ts",
        "postgres-run-lineage": "tests/run-attempt-lineage.test.ts",
        "postgres-governance": "tests/governance.test.ts",
        "postgres-grounding": "tests/generative-grounding.test.ts",
        "postgres-billing": "tests/billing.test.ts",
        "postgres-billing-scenarios": "tests/billing-scenarios.test.ts",
        "postgres-token-allowance": "tests/token-allowance.test.ts",
        "postgres-assistance-metering": "tests/assistance-metering.test.ts",
        "postgres-spend-cap": "tests/spend-cap.test.ts",
        "postgres-service-report": "tests/service-report.test.ts",
        "postgres-verifier": "tests/genuine-verifier.test.ts",
        "postgres-migration-order": "tests/migration-order.test.ts",
        "postgres-connection-loss": "tests/connection-loss.test.ts",
        "postgres-restore": "src/restore.test.ts",
        "postgres-restore-check": "tests/restore-check.test.ts",
    },
    "test-genuine-verifier-live.sh": {
        "postgres-native-verifier": "tests/genuine-verifier-live.test.ts",
    },
    "test-privacy-ledger.sh": {
        "postgres-privacy": "tests/privacy-ledger.test.ts",
    },
    "test-privacy-mechanism.sh": {
        "postgres-privacy-mechanism": "tests/privacy-mechanism-ledger.test.ts",
    },
    "test-row-level-security.sh": {
        "postgres-row-level-security": "tests/row-level-security.test.ts",
        "postgres-row-level-security-routes": "tests/route-authorization.test.ts",
        "postgres-database-load": "tests/database-load.test.ts",
        "postgres-valuation-history": "tests/valuation-history.test.ts",
    },
    "test-run-manifests.sh": {
        "postgres-run-manifests": "tests/run-manifests.test.ts",
    },
    "test-cash-runs.sh": {
        "postgres-cash": "tests/cash-runs.test.ts",
    },
    "test-runway-runs.sh": {
        "postgres-runway": "tests/runway-runs.test.ts",
    },
    "test-portfolio-runs.sh": {
        "postgres-portfolio": "tests/portfolio-runs.test.ts",
    },
    "test-dataset-rights.sh": {
        "postgres-datasets": "tests/dataset-rights.test.ts",
        "postgres-generated-snapshots": "tests/generated-snapshots.test.ts",
    },
    # #194/#195: the GF-M82 restart readback and the GF-M83 retained-evidence suites ran only by hand.
    "test-irrbb-runs.sh": {
        "postgres-irrbb": "tests/irrbb-runs.test.ts",
    },
    # #1569-#1573: stored funding applications through the restricted application role, then a server restart.
    "test-funding-records.sh": {
        "postgres-funding-records": "tests/funding-records.test.ts",
        "postgres-funding-records-restart": "tests/funding-records-restart.test.ts",
        "postgres-funding-routes": "tests/funding-routes.test.ts",
        "postgres-award-accounts": "tests/award-accounts.test.ts",
        "postgres-sponsored-work": "tests/sponsored-work.test.ts",
    },
    # #1551-#1553, #1556: stored institutional reports from real cash runs, then a dump restored into a new database.
    "test-institutional-reports.sh": {
        "postgres-institutional-reports": "tests/institutional-reports.test.ts",
        "postgres-institutional-reports-restore": "tests/institutional-reports-restore.test.ts",
        "postgres-institutional-schedules": "tests/institutional-schedules.test.ts",
        "postgres-access-changes": "tests/access-changes.test.ts",
        "postgres-cash-data": "tests/cash-data.test.ts",
        "postgres-dataset-setup": "tests/dataset-setup.test.ts",
        "postgres-withheld-figures": "tests/withheld-figures.test.ts",
        "postgres-funding-gaps": "tests/funding-gaps.test.ts",
        "postgres-project-questions": "tests/project-questions.test.ts",
        "postgres-grant-shortlist": "tests/grant-shortlist.test.ts",
        "postgres-institutional-journey": "tests/institutional-journey.test.ts",
        "postgres-institutional-journey-restore": "tests/institutional-journey-restore.test.ts",
    },
    # #1536: uploaded files in quarantine through the restricted application role, then a server restart.
    "test-dataset-uploads.sh": {
        "postgres-dated-views": "tests/dated-views.test.ts",
        "postgres-dataset-uploads": "tests/dataset-uploads.test.ts",
        "postgres-dataset-uploads-restart": "tests/dataset-uploads-restart.test.ts",
    },
    # #1557: audit exports through the restricted application role, then a server restart.
    "test-audit-exports.sh": {
        "postgres-audit-exports": "tests/audit-exports.test.ts",
        "postgres-audit-exports-restart": "tests/audit-exports-restart.test.ts",
    },
    # #1555: the stored control register through the restricted application role, then a server restart.
    "test-control-records.sh": {
        "postgres-control-records": "tests/control-records.test.ts",
        "postgres-control-records-restart": "tests/control-records-restart.test.ts",
        "postgres-control-register-routes": "tests/control-register-routes.test.ts",
    },
    "test-deposit-evidence.sh": {
        "postgres-deposit-evidence": "tests/deposit-retention-evidence.test.ts",
        "postgres-deposit-readback-restart": "tests/deposit-readback-restart.test.ts",
        "postgres-deposit-readback-restored": "tests/deposit-readback-restart.test.ts",
    },
    # GF-M27 recapitalization and GF-M31 startup financing: writer, PostgreSQL restart, reader. Their scripts ran only by
    # hand, and the default db run collected just the one pin each file keeps for a missing database.
    "test-recap-runs.sh": {
        "postgres-recap": "tests/recap-runs.test.ts",
    },
    "test-startup-runs.sh": {
        "postgres-startup": "tests/startup-runs.test.ts",
    },
    # #82/#1216: keyed model and scenario creation across two API instances (writer), PostgreSQL restart, reader. Both
    # phases name the same three cases; the migration 0029 pin passes in the writer phase.
    "test-model-scenario-idempotency.sh": {
        "postgres-model-scenario-idempotency": "tests/model-scenario-idempotency.test.ts",
    },
    # #1543: the model-use register through the restricted application role, then a server restart and a new process.
    "test-model-use.sh": {
        "postgres-model-use": "tests/model-use.test.ts",
        "postgres-model-use-restart": "tests/model-use-restart.test.ts",
        # #2308: cash runs of a version that the register has stopped.
        "postgres-cash-model-use": "tests/cash-model-use.test.ts",
        "postgres-cash-model-use-restart": "tests/cash-model-use-restart.test.ts",
    },
    # #1547: the durable final-holdout register, through the restricted role and across a server crash.
    "test-holdout-studies.sh": {
        "postgres-holdout-studies": "tests/holdout-studies.test.ts",
    },
    # #1542: saved model definitions, through the restricted role and across a server crash.
    "test-model-definitions.sh": {
        "postgres-model-definitions": "tests/model-definitions.test.ts",
    },
    # #1542: saved runs on an approved definition, with the approval checked again as each one starts.
    "test-approved-runs.sh": {
        "postgres-approved-runs": "tests/approved-runs.test.ts",
    },
    # #1548: project backtests over HTTP: stored input, approval, saved attempts, comparison and a server crash.
    "test-backtest-studies.sh": {
        "postgres-backtest-studies": "tests/backtest-studies.test.ts",
    },
    "test-project-evidence.sh": {
        "postgres-basel-project-policy": "tests/basel-project-policy.test.ts",
        "postgres-credit-project-evidence": "tests/credit-project-evidence.test.ts",
        "postgres-debt-runtime-boundary": "tests/debt-runtime-boundary.test.ts",
        "postgres-ecl-project-readback": "tests/ecl-project-readback.test.ts",
        "postgres-experiment-history": "tests/experiment-history.test.ts",
        "postgres-fund-cash": "tests/fund-cash-runs.test.ts",
        "postgres-liquidity-project-execution": "tests/liquidity-project-execution.test.ts",
        "postgres-registered-model-runs": "tests/registered-model-runs.test.ts",
        "postgres-renewable-run-boundary": "tests/renewable-run-boundary.test.ts",
        "postgres-reserving-interval-evidence": "tests/reserving-interval-evidence.test.ts",
        "postgres-securitization-run-binding": "tests/securitization-run-binding.test.ts",
    },
    # #1279: the venture round pack through the project API, each run reproduced from its stored bundle.
    "test-venture-round-pack.sh": {
        "postgres-venture-round-pack": "tests/venture-round-pack.test.ts",
        # #2310: saved scenario comparisons, interrupted and resumed with real runs.
        "postgres-scenario-comparisons": "tests/scenario-comparisons.test.ts",
    },
    # #1575: stored revisions, approvals and decisions on suggestions, through the restricted role and across a server crash.
    "test-runway-rehearsal.sh": {
        "postgres-runway-rehearsal-first": "tests/runway-rehearsal.test.ts",
        "postgres-runway-rehearsal-second": "tests/runway-rehearsal.test.ts",
        "postgres-runway-rehearsal-restored": "tests/runway-rehearsal-restored.test.ts",
    },
    "test-assisted-records.sh": {
        "postgres-assisted-records": "tests/assisted-records.test.ts",
    },
}
POSTGRES_SUITES = {name: suite for fixture in POSTGRES_FIXTURES.values() for name, suite in fixture.items()}
POSTGRES_WITH_RESTORE = {
    "postgres-audit-scope", "postgres-audit-chain",
    "postgres-tools", "postgres-tool-projects", "postgres-acceptance", "postgres-governance", "postgres-grounding",
    "postgres-billing", "postgres-billing-scenarios", "postgres-verifier", "postgres-privacy", "postgres-run-manifests",
    "postgres-cash", "postgres-runway", "postgres-generated-snapshots", "postgres-irrbb", "postgres-run-lineage",
    "postgres-browser-sessions",
    "postgres-recap", "postgres-startup", "postgres-model-scenario-idempotency",
}
# #64: phases a script runs between seeding and restore, each reported to "<check>-<phase>.json". Every phase reports
# the same test inventory, so a phase that was skipped, or never wrote its report, leaves the check unpassed.
POSTGRES_EXTRA_PHASES = {
    "postgres-privacy": ("restart",),
}
# #195: cases a report must name as passed, by report. These suites register their database case only when the
# script hands them the database (and, for the readback, the writer's handoff), next to an input check that needs
# neither. With the variable lost the report held the input check alone and counted as 1 of 1 passed.
_DEPOSIT_READBACK = ("GF-M83 deposit readback after a database restart returns the selected retained version, "
                     "cohort and receipt and refuses stale or mismatched reads")
_RUNWAY_REHEARSAL = (
    "runs as an application role that cannot bypass row-level security",
    "gives the committed answer and digest twice, also when the fields come in another order",
    "refuses every changed trace with the reason of the shared case, and keeps the manual path",
    "explains no withheld result, no run of another project or tenant, and no project outside the synthetic list",
    "withholds the answer when access, the source or the version ends while the model is answering",
    "shows a stored explanation only while its evidence stands, and stores no figure",
)
POSTGRES_LIVE_CASES = {
    "postgres-backtest-studies": tuple(f"project backtests over HTTP {title}" for title in (
        "previews, saves, approves, runs and reopens one study without calculating twice",
        "a changed scope needs a new approval, and a caller cannot supply an input to a run",
        "refuses unusable inputs with the model's reason and saves nothing",
        "compares two builds on two feeds, shows the reversal and refuses what cannot be compared",
        "a missing permission, another project and another tenant learn nothing",
        "the database keeps inputs as stored and refuses a digest that is not theirs",
        "a crashed server and a lost attempt change no saved result",
    )),
    "postgres-approved-runs": tuple(f"saved runs on approved definitions {title}" for title in (
        "runs the real calculation once per request and saves what it was approved on",
        "a caller cannot supply the approved request, another input or another version",
        "a draft, rejected or withdrawn definition starts nothing, and a saved result says its approval is gone",
        "a withdrawal under way when the run starts wins, even when it is made outside the application's lock",
        "a withdrawal during the calculation stops the next one and marks the one that finishes",
        "two deliveries of one request start one calculation, and a key cannot be reused for another",
        "a result for another definition or input, or one that cannot be stored, is saved as a failure",
        "a missing permission, another project and another tenant are refused alike",
        "the database refuses an unapproved or unpinned run, a chosen approval and any rewrite",
        "after a crash the lost attempt stays, and its retry needs an approval that still stands",
    )),
    "postgres-model-definitions": tuple(f"saved model definitions on PostgreSQL {title}" for title in (
        "two editors saving from one version get one new version and a conflict that says what changed",
        "an approval covers its content, ends with a material change and returns with the approved content",
        "an approved version hands a pinned calculation exactly the input it names, and nothing once that changes",
        "an unsound definition, a missing permission, another project and another tenant are refused",
        "the database itself refuses rewrites, gaps, forks and an author's own approval",
        "versions, approvals and conflicts survive a crashed server",
    )),
    "postgres-holdout-studies": tuple(f"durable holdout register on PostgreSQL {title}" for title in (
        "two racing jobs get one reservation, and the winner's second delivery and a crashed server change nothing",
        "a mismatched retry, a missing permission, another project and another tenant get no labels and no hint",
        "a colleague cannot cancel a reservation and take the holdout",
        "a report gives no digest to test guesses against until the labels were read",
        "a revoked grant stops the next read of labels",
        "every unsuccessful attempt is kept, and cancelling gives the holdout back only before the labels were read",
        "a reproduction links to its original and adds no independent evaluation",
        "overlap is found by entity and date across renames and projects, and names only projects the reader can see",
        "an adaptive follow-up stays exploratory until a separate reviewer approves a fresh cohort; retirement keeps its reason",
        "the database itself refuses a second reservation, a skipped exposure and any rewrite",
        "agrees with the SQLite reference on the same sequence of calls",
    )),
    "postgres-dated-views": tuple("dated input views on PostgreSQL " + case for case in (
        "keeps the first release and the revision as two views with their own ranking",
        "explains a late publication, a holiday, a clock change, a second delivery and a retraction, exactly as Python does",
        "does not let a file say when it arrived, or publish something after it arrived",
        "reads the original file before its correction was available, and the corrected one after",
        "asks for the right at every read, and stops for good when a file is withdrawn",
        "keeps others out, and refuses writes that skip the service",
    )),
    "postgres-funding-gaps": tuple("funding gaps from stored cash results on PostgreSQL " + case for case in (
        "calculates from the approved results alone, and Python agrees to the digest",
        "agrees with Python on generated schedules, and on which ones it refuses",
        "refuses a result that is not approved, belongs elsewhere, or uses data from after the cutoff",
        "lets a funding package cite only a gap that GeFi calculated",
        "compares ways to close a gap from its stored figures, and shows them only while the gap may be shown",
        "stops reading a gap when a review, the source bytes or the data right changes",
    )),
    "postgres-award-accounts": tuple("award accounts on PostgreSQL " + case for case in (
        "gives the same bytes as the Python reference, and refuses the same records",
        "shows what is outstanding and unspent for USD 100,000, with USD 40,000 received and USD 15,000 spent",
        "splits one cost between awards but never charges it twice, and books one transfer once",
        "keeps an approved report for its known recipient when an invoice is corrected, and asks for a new review",
        "names what is left of each award before a day, for the opening balance of a funding need",
        "stops counting a cost whose document may no longer be used, and names an overdue milestone",
        "stops an award's books when the funder changes the terms, until the new terms are entered",
        "keeps the books from others, and refuses writes that skip the service",
        "stops when a stored version was altered",
    )),
    "postgres-sponsored-work": tuple("sponsored work on PostgreSQL " + case for case in (
        "saves exactly the previewed terms in the chosen project, and one of two edits at the same time",
        "shows an offer only to the people it names",
        "gives an exclusive task to one of two claims at the same time, and a competition to both",
        "keeps the deliverable, the conflict and every reason through rejection, dispute and acceptance",
        "does not qualify a model, start one or pay anybody when work is accepted",
        "keeps what was asked, promised and received apart, by currency",
        "answers somebody who lost access with nothing, and lets the sponsor go on without them",
        "refuses writes that skip the service, and keeps other institutions out",
        "stops when a stored step was altered",
    )),
    "postgres-grant-shortlist": tuple("private grant shortlist on PostgreSQL " + case for case in (
        "compares the calls a person read with the project's own facts, by deadline",
        "agrees with the Python reference on the four conditions they share",
        "lets a person prepare only for an open call without an unmet condition",
        "marks a decision as outdated when the notice or the project's facts change",
        "keeps the list from other projects and institutions, and refuses writes that skip the service",
        "sets each call beside the stored gap, until the data behind the gap may not be used",
        "stops when a stored version was altered",
    )),
    "postgres-audit-exports": tuple("audit exports on PostgreSQL " + case for case in (
        "exports 251 events once each while new ones arrive, and a saved copy verifies on its own",
        "filters by date, role, action, object and result, and calls only a complete export full history",
        "asks for the grant again at every page and records each refused attempt",
        "keeps a protected record out, and closes an export that already contained it",
        "shows a changed, missing or reordered source event instead of serving a different page",
        "limits an auditor to one project, and leaves out what names no project or another one",
        "lets only an owner or admin decide, never for themselves, and shows an auditor only their own",
        "keeps the other organization out, and the database refuses what the service would",
    )),
    "postgres-audit-exports-restart": (
        "audit exports after a restart computes the same frozen export from the stored chain",
    ),
    "postgres-dataset-uploads": tuple("uploaded files in quarantine on PostgreSQL " + case for case in (
        "resumes an interrupted upload, reconciles it, and lets only a second person make it selectable",
        "records refusals and exceptions, and resolves an exception only with a corrected file that names it",
        "queues one of two simultaneous imports of the same file, from two API processes",
        "refuses an expired grant and deletes abandoned parts, but keeps a finished file",
        "deletes a file while it is queued, and an admitted file's snapshot can no longer be used",
        "asks for the right again at every step, so a revoked or expired right stops later access",
        "refuses an unregistered source, a wrong schema, other content, bad input and a reused key",
        "takes a whole file in staging from someone who never accepted the synthetic-data notice, and still checks the member and the project",
        "keeps the other organisation out and refuses writes that skip the service",
    )),
    "postgres-dataset-uploads-restart": (
        "uploaded files after a restart reads the admitted file and finishes the review that was waiting",
    ),
    "postgres-funding-records": tuple("funding records on PostgreSQL " + case for case in (
        "runs as an application role that cannot bypass row-level security",
        "takes one application from a bound calculation to an award and its obligations without changing cash",
        "stops the export when the calculation, the notice, the reviewer or the package changes",
        "needs a new review when the notice facts change after the approval",
        "does not let one reviewer outvote another, or a package someone else may review",
        "lets the reviewer read exactly what they approve",
        "shows a changed package after a return as its own draft, linked to the first submission",
        "makes no file after the submission was withdrawn",
        "starts the obligations again when the funder's terms change",
        "says nothing about an application id that another project uses",
        "keeps the preparer, the reviewer, outsiders and the other organization apart",
        "writes a retried request once across two processes and refuses a reused key",
        "refuses a direct writer who skips the rules, edits history or reaches another organization",
        "notices a stored row that was changed behind its back",
        "lets only the operator role delete content, and keeps every digest",
    )),
    "postgres-funding-records-restart": (
        "funding records after a PostgreSQL restart keeps the award, its obligations and the digests of deleted content",),
    "postgres-funding-routes": tuple("funding applications over HTTP on PostgreSQL " + case for case in (
        "refuses a funder that is not fictional, before anything is stored",
        "takes an approved calculation through review, a manual submission, an award and its obligations, without moving cash",
        "stops the export after a changed deadline, a rejection, a withdrawn call or a withdrawn application",
        "stops a person whose access was revoked at the next request, and shows nothing to anyone outside",
    )),
    "postgres-institutional-reports": tuple("institutional reports on PostgreSQL " + case for case in (
        "runs as an application role that cannot bypass row-level security",
        "releases a report only after the panel approves, with every figure taken from the stored run",
        "keeps dissent, conditions and a changed decision with the report",
        "refuses a report from an unapproved run, another project's run, a small panel or the preparer's own review",
        "gives one named reader only the approved figures, and tells nobody else that the copy exists",
        "lets a project use a calculation internally without letting its report leave the project",
        "does not let two copies give away together what one may not",
        "lets dissent that was taken back stay back when its author loses access",
        "tells a reader again when something else happens after they confirmed a notice",
        "lets only a person whose role reviews results record or clear an error",
        "answers about a copy as if it did not exist until it is approved, and to anyone but its reader",
        "gives the same figures to a new panel, and refuses a revision that changes nothing",
        "stops a copy that was rejected, expired or approved by somebody who left, and stops the run's author from reviewing",
        "answers in the shapes the web page reads",
        "records one opening for a retried request across two processes, and refuses a reused key",
        "stops at download time for a lapsed reviewer, a former member, a revoked copy and a withdrawn report",
        "holds everything that uses a wrong run, then corrects it with exact differences and a read notice",
        "stops a report while an important question is open, and asks it again of a corrected version",
        "refuses a direct writer who skips the rules, edits history or reaches another organization",
        "stops when a stored figure was changed behind its back",
        "stops when a recorded error was edited to look like a release",
        "stops every delivery when the data provider withdraws its permission, and hands the result to the restore test",
    )),
    "postgres-institutional-reports-restore": (
        "institutional reports after a database restore reads the same history and still refuses the withdrawn data",),
    "postgres-institutional-schedules": tuple("scheduled institutional reports on PostgreSQL " + case for case in (
        "issues one report for a period, however many processes ask",
        "refuses a period that is early, missed, paused, stale or not covered by the run",
        "keeps generation, approval, availability and retrieval apart for each reader",
        "keeps issued periods when the schedule changes",
        "stops the copies of a reader who is taken off the schedule",
        "refuses holidays that fill a month, and lists schedules whose report was deleted",
        "stops a period on a recorded error and delivers the corrected version again",
        "refuses a direct writer who issues a period twice or names another report",
        "sweeps a due period only when exactly one approved run covers it, once however many sweepers ask",
        "stops the remaining copies when the data provider withdraws before delivery",
    )),
    "postgres-access-changes": tuple("changing one person's access on PostgreSQL " + case for case in (
        "shows what a removal would end, and changes nothing",
        "makes the confirmed change once, keeps the receipt, and closes everything it named",
        "ends one project and leaves the rest when only a grant is revoked",
        "asks again when the access changed after the trial",
        "names the projects a person no longer manages after a role change",
        "refuses the last owner, a stronger role, a stranger and an incomplete request",
        "is held to the same rules by the database, and a receipt cannot be changed",
    )),
    "postgres-cash-data": tuple("files a cash model may use on PostgreSQL " + case for case in (
        "calculates nothing until a second person has allowed the file, and one person cannot do both",
        "keeps last month's report released when next month's file replaces the file, and calculates on the new one",
        "ends the use at once, withholds every result, and does not bring back what ended when files are allowed again",
        "refuses a request that no longer holds: a withdrawn file, a lapsed request, a requester who lost access, a wrong currency",
        "lets only somebody other than the file's sender decide, whoever asked",
        "tells nobody outside the project, or in another institution, that anything is here",
        "is held to the same rules by the database, keeps its history, and names every step without its words",
    )),
    "postgres-project-questions": tuple("questions about results and applications on PostgreSQL " + case for case in (
        "keeps an approval of a cash result back until somebody else answers the question about an assumption",
        "stops an application until a question is answered, and asks it again of a corrected version with both amounts",
        "lists open questions by due date without their text, and drops them when the person or the data loses access",
        "answers only people with a part in the project, and takes only questions that can be answered",
        "keeps the record: a changed row stops the approval, and nobody rewrites, skips or forges a step",
    )),
    "postgres-withheld-figures": tuple("every request that shows a figure of one result " + case for case in (
        "answers every request while the permission holds, and names the ones that show a figure",
        "withholds every figure while the model is recalled",
        "withholds every figure once the permission has expired",
        "answers a person whose access was revoked with nothing, and the others as before",
        "answers a person whose access has expired with nothing, and the others as before",
        "stops everything that leaves the project, or that rests on the review, when a reviewer leaves",
        "withholds every figure for good when the provider withdraws the data",
    )),
    "postgres-dataset-setup": tuple("an institution's own dataset on PostgreSQL " + case for case in (
        "lets the project's manager say who may send files, and nobody else",
        "creates a dataset once, with terms no wider than the source allows",
        "carries a file from that dataset to a calculated result without an operator",
        "withholds earlier results as soon as the terms change, and stops new files when they end",
        "stops a person from sending as soon as they are no longer named, or may no longer write",
        "ends the right to send with the access it rests on, and does not bring it back",
        "follows new terms and a withdrawn file at once when it says what may be done",
        "answers nobody outside the project, writes nothing in another institution, and names every step",
    )),
    "postgres-institutional-journey": tuple("one institution's case on stored records " + case for case in (
        "calculates on authorized data, and a report waits for its reviewers",
        "gives a second institution, where the same people work, a report of its own",
        "carries the same run into a funding application that a second person approves",
        "does not let permission to calculate become permission to send a result out",
        "takes the institution's own ledger file through quarantine into a reviewed report, and lets no copy leave",
        "stops the application when the call closes, its deadline passes or a reviewer leaves",
        "records an opening once when the server dies before it answers and the request is sent again",
        "stops the report, the copy and the application on one recorded error, and carries the correction through",
        "exports once for a person to submit, and records what the funder said without changing cash",
        "keeps a failed calculation as a failure that nothing can be built on",
        "refuses work over the request limit and records none of it",
        "stops everything made with a recalled model, and brings the same report back when the recall is lifted",
        "switches calculation off without losing a record, and back on to the same report",
        "gives an auditor the record of the case without a name or an amount, and stops when the grant is revoked",
        "stops new deliveries when the data provider withdraws, keeps the history, and hands it to the restore test",
    )),
    "postgres-institutional-journey-restore": (
        "the institution's case after a database restore keeps the report, the application, the award and the audit events, and still refuses both deliveries",
        "the institution's case after a database restore lets the institution leave with the same package from either database, without the figures its provider withdrew"),
    "postgres-control-records": tuple("control records on PostgreSQL " + case for case in (
        "keeps unknown, excluded and in-scope obligations apart and leaves partial evidence unresolved",
        "turns a failed test into a case that closes only after an independent retest",
        "reopens the case and the test when the policy changes, and still shows the earlier days",
        "shows a restricted auditor only the granted entities and stops when the grant ends",
        "asks a person for evidence by a day, takes the answer from the file, and waits again when it is taken back",
        "gives each reader a file of exactly what they may see, and records that it was made",
        "writes a retried request once across two processes and refuses a reused key",
        "refuses a direct writer who skips the rules, edits history or reaches another organization",
        "lets only the operator role delete content, and keeps every digest",
    )),
    "postgres-control-records-restart": (
        "control records after a PostgreSQL restart keeps the open case and the digests of deleted content",),
    "postgres-control-register-routes": tuple("control register over HTTP on PostgreSQL " + case for case in (
        "refuses an obligation that does not say it is synthetic, before anything is stored",
        "runs obligation, applicability, owner, evidence, failed test, exception, case, independent retest and close through the API",
        "writes a retried request once, refuses a reused key with other content, and needs a key",
        "shows a reader only the entities a reviewer granted, until the grant ends, and nothing to anyone else",
    )),
    "postgres-venture-round-pack": tuple(
        f"venture round pack {experiment} runs through the project API and reproduces identically from its stored bundle"
        for experiment in ("GF-M31", "GF-M32", "GF-M38")),
    "postgres-scenario-comparisons": tuple("saved scenario comparisons " + case for case in (
        "uses the restricted role",
        "resumes after a restart from two pages with one stored run for each slot, and reopens without a calculation",
        "finds a run that was stored before the connection was lost, instead of calculating it again",
        "keeps the runs of unchanged slots in a new revision and runs only the changed one",
        "refuses a plan before anything runs",
        "lets others with access read, only its maker resume, and nobody after the access ends",
        "attaches no result when the project is archived or the permission ends while a slot runs",
        "refuses another run's identity, a changed row and a step out of order in the database",
        "keeps finished runs and refuses the rest after the model or the engine changed",
    )),
    "postgres-deposit-evidence": ("GF-M83 retained deposit evidence serves the exact retained cohort, version and "
                                  "receipt after restart and stops at revocation",),
    "postgres-deposit-readback-restart": (_DEPOSIT_READBACK,),
    "postgres-deposit-readback-restored": (_DEPOSIT_READBACK,),
    **{f"postgres-runway-rehearsal-{database}": tuple(f"rehearsed runway explanations on PostgreSQL {title}" for title in _RUNWAY_REHEARSAL)
       for database in ("first", "second")},
    "postgres-runway-rehearsal-restored": tuple(f"rehearsed runway explanations on PostgreSQL in a restored copy {title}" for title in (
        "gives the same digest and the same stored text from a restored copy with its rows in another order",
        "shows nothing once the source is corrected, the activation is revoked, or the result is withheld or damaged",
    )),
    "postgres-assisted-records": tuple(f"stored review of suggestions {title}" for title in (
        "every accepted field is a stored revision with its suggestion and its person; a rejected one is only a decision",
        "two people accepting from one revision get one new revision and a conflict",
        "a model can neither accept nor approve, and an editor cannot approve their own paragraph",
        "content saved again in another record still cannot be approved by the person who wrote it",
        "an approval names the digest that was read, and new text, another figure or another source needs a new one",
        "changed or missing evidence stops the step and stores nothing",
        "a revoked grant, a removed member and a withdrawn source stop new approvals",
        "a missing permission, another project and another tenant are refused alike",
        "the database refuses an editor's approval, a gap, a missing model version and any rewrite",
        "the database refuses a false digest, an ungranted reviewer and an event nothing supports",
        "the triggers read the real tables, whatever temporary tables a session makes",
        "history survives a crashed server, and altered content is refused",
    )),
    "postgres-recovery-driver": (
        "recovery driver as the operator role dumps and restores every organisation without superuser rights and leaves "
        "the application role confined",
    ),
    "postgres-route-authorization": (
        "route inventory and two-tenant authorization against PostgreSQL runs the default route matrix as the fixture superuser",
    ),
    "postgres-row-level-security-routes": (
        "route inventory and two-tenant authorization against PostgreSQL runs the route matrix as the restricted application role "
        "without BYPASSRLS (#1274)",
    ),
    "postgres-row-level-security": (
        "forced row-level security through the restricted application role live: cross-tenant reads are empty, "
        "cross-tenant writes are refused, and no tenant setting sees and writes nothing",
        "forced row-level security through the restricted application role after a pg_dump/pg_restore copy made by "
        "the operator role, the application role is still confined",
    ),
    "postgres-model-use": tuple("model-use register on PostgreSQL " + case for case in (
        "runs as an application role that cannot bypass row-level security",
        "opens a traceable case for delayed labels, distribution shift, a revised feed and a breached loss limit and shows a fallback or nothing",
        "invalidates every waiting release of a suspended version and its dependents and keeps released history and dissent",
        "reinstates only after remediation, new evidence and a separate validator",
        "suspends a claim whose evidence or exception has expired or whose activation was revoked",
        "starts no new run of a version that the register has suspended, or whose approved uses have all lapsed",
        "suspends one use on its review date, keeps other uses of the version and needs a new reviewer to bring it back",
        "keeps two institutions that use the same build for different purposes apart",
        "settles races between suspension, reinstatement and release without losing either side",
        "carries one use over HTTP from its thresholds to a shown result and a withdrawn one, with the same rules and no leaked detail",
        "refuses edits, cross-tenant rows and writes that skip the rules, from the application role itself",
    )),
    "postgres-cash-model-use": tuple("cash runs under the model-use register on PostgreSQL " + case for case in (
        "runs as an application role that cannot bypass row-level security",
        "finds the governing use by the project's exact version id and never by the catalogue version's name",
        "refuses a suspended version on both routes before the calculation and keeps recorded results readable",
        "stores nothing when the version is suspended during the calculation, and the same key works after reinstatement",
        "stops at the exact review date, also when it passes during the calculation, unless another use is current",
        "answers a caller without the rights as before, so the refusal tells them nothing about the case",
        "treats an approximate rerun as a new calculation and an exact replay as a check of the recorded bytes",
        "leaves a suspended version and one recorded run for the restart check",
    )),
    "postgres-cash-model-use-restart": (
        "cash runs under the model-use register after a PostgreSQL restart refuses new runs, returns the recorded one and calculates again once the version is reinstated",
    ),
    "postgres-model-use-restart": (
        "model-use register after a PostgreSQL restart keeps the case, the invalidated release, the runs and the dissent and still "
        "withholds the claim",
    ),
    "postgres-basel-project-policy": (
        "binds the computed model, permitted pack snapshot and currency in a scoped result, then enforces "
        "revocation",
    ),
    "postgres-credit-project-evidence": (
        "reopens both retained outcomes through authenticated project evidence and receipt routes",
    ),
    "postgres-debt-runtime-boundary": (
        "retains v1 through the PostgreSQL API while the separate construction version remains unavailable",
        "runs debt-1.0.0 in a project on adopted evidence and an activation, and stores the recorded study's results",
    ),
    "postgres-registered-model-runs": tuple(
        f"registered models in a project {experiment} returns its recorded study's results" for experiment in (
            "GF-M02", "GF-M03", "GF-M04", "GF-M05", "GF-M07", "GF-M08", "GF-M09", "GF-M13", "GF-M14", "GF-M17", "GF-M18", "GF-M21", "GF-M22", "GF-M23", "GF-M24", "GF-M28", "GF-M29", "GF-M30", "GF-M33", "GF-M34", "GF-M35", "GF-M36", "GF-M37", "GF-M40", "GF-M41", "GF-M42", "GF-M43", "GF-M44", "GF-M45", "GF-M46", "GF-M47", "GF-M49", "GF-M50", "GF-M52", "GF-M53", "GF-M54", "GF-M55", "GF-M57", "GF-M58", "GF-M60", "GF-M61", "GF-M62", "GF-M63", "GF-M65", "GF-M66", "GF-M67", "GF-M69", "GF-M70", "GF-M73", "GF-M75", "GF-M77", "GF-M83", "GF-M86", "GF-M88", "GF-M89", "GF-M90", "GF-M92")),
    "postgres-ecl-project-readback": (
        "reopens two retained CECL cases through durable project evidence and verifies each allowance receipt",
    ),
    "postgres-experiment-history": (
        "experiment history against PostgreSQL pages one experiment's results in a stable order, keeps projects apart and "
        "stops when access ends",
    ),
    "postgres-fund-cash": (
        "activated valuation runs in PostgreSQL GF-M39 adopts actual producer evidence, executes with receipt, "
        "and enforces scope",
        # #1231: a stored run stops being served as soon as its reader loses access.
        "activated valuation runs in PostgreSQL #1231 SR-01: removing the membership denies every stored-run "
        "read on the next request, and re-adding restores it",
        "activated valuation runs in PostgreSQL #1231 SR-02: revoking the project grant denies every stored-run "
        "read without disclosure, and restoring it serves them",
        "activated valuation runs in PostgreSQL #1231 SR-03: after a tenant switch, the same person sees nothing "
        "of workspace A's stored run in workspace B",
        "activated valuation runs in PostgreSQL #1231 SR-04: an identity with no membership in the organization "
        "is denied every stored-run read",
    ),
    "postgres-liquidity-project-execution": (
        "refuses new liquidity attempts with a current project snapshot through the configured valuation API",
    ),
    "postgres-assistance-metering": tuple(f"metered assistance on PostgreSQL {title}" for title in (
        "does no paid work while assistance is off or no price is known, and keeps the manual path",
        "holds every attempt before the call and settles once with what was used",
        "lets concurrent requests near a cap take only what is there, in tokens and in cost",
        "never calls twice for one request, and refuses its key for anything else",
        "gives everything back when the provider was not called",
        "retries inside the same hold and counts the failed attempt",
        "keeps an unknown charge until the provider's record is known",
        "holds a timed-out call and takes the late report without its text",
        "counts use beyond the hold, begins no further attempt and shows no negative balance",
        "does not call again after a restart, and closes what a stopped process left",
        "withholds the text after access is lost, and still counts the use",
        "counts a request that crosses the month in the month in which it began",
        "reports stage times, and cost per accepted answer with the failed work in it",
        "keeps institutions apart and leaves a whole audit chain",
    )),
    "postgres-renewable-run-boundary": (
        "records exact authorized project-route refusals without minting a renewable attempt or receipt",
    ),
    "postgres-reserving-interval-evidence": (
        "Supplemental GF-M92 project evidence serves the exact failed replay with its candidate version under "
        "live project authorization",
    ),
    "postgres-securitization-run-binding": (
        "retains exact selection/input on the real project refusal path without fabricating a project attempt",
    ),
}
FINANCIAL_HELPER_SUITES = ("financial-owner-observations", "financial-owner-reference-admission", "gfm-experiment-admission",
                           "model-declarations", "model-cards", "registered-studies",
                           "experiment-coverage", "gfm-research-admission", "gfm-research-study",
                           "gfm-replay", "gfm-admission-bundle", "gfm-manifest-v2", "gfm-research-handoff",
                           "study-protocol-check", "evidence-reproduce", "evidence-benchmark",
                           # Each API route names a commit that holds its files (#2323). It needs the full history, like the study checks.
                           "valuation-sources")
RESEARCH_REFERENCE_SUITES = {"participant-enrollment": "matrix.test.mts", "privacy-evidence-crosswalk": "crosswalk.test.mts",
                             "reward-dispatch": "matrix.test.mts"}
FINANCIAL_LANGUAGES = ("typescript", "python")
CONTRIBUTION_ASSURANCE = {"proof": "not_run", "privacy": "not_run", "payout": "not_run"}


def contribution_study_identity(report):
    """Identify the reviewed public study and the snapshot produced by this runtime."""
    protocol = report["protocol"]
    identity = {"method": report["method"], "protocol_id": protocol["id"], "protocol_version": protocol["version"],
                "protocol_digest": report["protocol_digest"], "snapshot_id": report["snapshot_id"]}
    if identity != {"method": "exact-uniform-fixed-predictor-coalition-shapley-v1",
                    "protocol_id": "contribution-fixed-predictors", "protocol_version": "v2",
                    "protocol_digest": "9662271e3ea828f711e6ddacb965d62a0421b0c85f983d96575656ecd96ae87c",
                    "snapshot_id": "public-synthetic-v1"}:
        return None
    snapshot_digest = report["snapshot_digest"]
    if not isinstance(snapshot_digest, str) or not re.fullmatch(r"[0-9a-f]{64}", snapshot_digest):
        return None
    return {**identity, "snapshot_digest": snapshot_digest}


# Suites that run at the same time print their whole output one after the other.
PRINTING = threading.Lock()


def execute(command, cwd=ROOT, timeout=600, env=None):
    try:
        result = subprocess.run(command, cwd=cwd, text=True, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, timeout=timeout, env=env)
        with PRINTING:
            print(result.stdout, end="", flush=True)
        return result.returncode, result.stdout
    except FileNotFoundError:
        return 127, "required executable missing"
    except subprocess.TimeoutExpired:
        return 124, "required command timed out"


def counts(total, passed, failed=0, skipped=0):
    return {"collected": total, "passed": passed, "failed": failed, "skipped": skipped}


def valid_counts(value):
    return (isinstance(value, dict) and all(type(value.get(k)) is int and value[k] >= 0 for k in ("collected", "passed", "failed", "skipped"))
            and value["collected"] == value["passed"] + value["failed"] + value["skipped"]
            and value["collected"] > 0 and value["passed"] > 0 and value["failed"] == 0
            and value["skipped"] == 0)


SOURCES = None  # set by main(): importing this module, or a unit test of a lane, never writes into a real run's sources


def retain_source(lane, group, kind, raw, root, file=None, phase="run"):
    """Keep one check's reporter output inside this job for the informational sidecar (intelligence/lane_assertions.py).

    `raw` is the output text or the report's path. Nothing here can change a check: any problem means no source is
    kept, which the sidecar records as `not_retained` or `refused`.
    """
    if SOURCES is None:
        return
    try:
        data = raw.encode() if isinstance(raw, str) else Path(raw).read_bytes()
        relative = root.resolve().relative_to(ROOT.resolve().parent).as_posix()
        folder = SOURCES / lane
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{group}.{phase}.raw").write_bytes(data)
        (folder / f"{group}.{phase}.json").write_text(json.dumps({
            "group": group, "phase": phase, "format": kind, "file": file, "sha256": hashlib.sha256(data).hexdigest(),
            "root": relative, "absolute_root": str(root.resolve())}))
    except Exception as error:  # noqa: BLE001 - informational only, so it must never fail a lane
        print(f"assertion source not kept for {group}: {type(error).__name__}", flush=True)


def test_status(code, value):
    return "passed" if code == 0 and valid_counts(value) else "failed"


def named_gate_passed(raw, suite):
    matches = [r for r in raw.get("testResults", []) if r.get("name", "").endswith("/" + suite)]
    return bool(matches) and all(r.get("assertionResults") and all(a.get("status") == "passed" for a in r["assertionResults"]) for r in matches)


def web_test_command(web=None):
    """The web package's own `test` script, run with a TAP reporter: the hosted count covers every file it tests.

    Globs are expanded here, without a shell. A script of another shape, or a glob matching no file, fails closed.
    """
    web = web or ROOT / "apps/web"
    script = json.loads((web / "package.json").read_text())["scripts"]["test"]
    tokens = shlex.split(script)
    if tokens[:1] != ["node"] or tokens.count("--test") != 1 or any(set(t) & set("|&;<>`$") for t in tokens):
        raise ValueError(f"web_test_script_unrecognised:{script}")
    at = tokens.index("--test")
    files = []
    for pattern in tokens[at + 1:]:
        if pattern.startswith("-"):
            raise ValueError(f"web_test_script_unrecognised:{script}")
        matched = sorted(str(path.relative_to(web)) for path in web.glob(pattern))
        if not matched:
            raise ValueError(f"web_test_glob_empty:{pattern}")
        files += matched
    return [*tokens[:at + 1], "--test-reporter=tap", *files], files


def node_test_counts(output, suite_path):
    """Require one complete Node TAP summary; truncated output fails closed."""
    # Node reports an empty test file itself as one passing test. Require a
    # declared test as well, so an accidentally emptied fixture cannot go green.
    declared = re.findall(r"^# Subtest: (.+)$", output, re.MULTILINE)
    if suite_path is not None and not any(Path(name).name != Path(suite_path).name for name in declared):
        return counts(0, 0)
    values = {}
    for key in ("tests", "pass", "fail", "cancelled", "skipped", "todo"):
        matches = re.findall(r"^# " + key + r" (\d+)$", output, re.MULTILINE)
        if len(matches) != 1:
            return counts(0, 0)
        values[key] = int(matches[0])
    return counts(values["tests"], values["pass"], values["fail"] + values["cancelled"], values["skipped"] + values["todo"])


def web_report(path, files, tap):
    """Require a nonempty clean summary per entry file and a matching final total."""
    if len(set(files)) != len(files):
        return {}, "web_duplicate_input"
    per_file = {}
    total = None
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            file, values = row["file"], row["counts"]
            keys = ("tests", "passed", "failed", "cancelled", "skipped", "todo")
            if total is not None or any(type(values[k]) is not int or values[k] < 0 for k in keys):
                return {}, "web_summary_invalid"
            value = counts(values["tests"], values["passed"], values["failed"] + values["cancelled"],
                           values["skipped"] + values["todo"])
            if row["success"] is not True or not valid_counts(value):
                return {}, f"web_summary_not_clean:{file or 'total'}"
            if file is None:
                total = value
            elif file not in files or file in per_file:
                return {}, "web_unexpected_or_repeated_file"
            else:
                per_file[file] = value["passed"]
    except (OSError, TypeError, KeyError, ValueError):
        return {}, "web_summary_unreadable"
    for file in files:
        if file not in per_file:
            return {}, f"web_missing_file_summary:{file}"
    if total is None or total != tap or total["passed"] != sum(per_file.values()):
        return {}, "web_summary_total_mismatch"
    return dict(sorted(per_file.items())), None


def web_check(web=None):
    """Run TAP and structured per-file counts together, preserving the package's import hook."""
    web = web or ROOT / "apps/web"
    command, files = web_test_command(web)
    with tempfile.TemporaryDirectory(prefix="gefi-web-") as directory:
        path = Path(directory).resolve() / "summary.jsonl"
        reporter = Path(__file__).resolve().with_name("web-counts.mjs").as_uri()
        at = command.index("--test-reporter=tap") + 1
        command[at:at] = ["--test-reporter-destination=stdout", f"--test-reporter={reporter}",
                          f"--test-reporter-destination={path}"]
        cases = path.with_name("cases.jsonl")  # informational only: read by the sidecar, never by this check
        command[at + 3:at + 3] = ["--test-reporter=" + Path(__file__).resolve().with_name("web-cases.mjs").as_uri(),
                                  f"--test-reporter-destination={cases}"]
        code, output = execute(command, web)
        retain_source("typescript", "web-tests", "node-events", cases, web)
        value = node_test_counts(output, None)
        per_file, reason = web_report(path, files, value)
    check = {"name": "web-tests", "status": test_status(code, value), "exit_code": code, "counts": value,
             "files": len(files), "passed_by_file": per_file,
             "scope": "the web package's own test script (UI libraries and fixtures); not financial model experiment evidence"}
    if reason and check["status"] == "passed":
        check.update(status="failed", reason=failures.clip(reason), counts=counts(0, 0))
    return explain(check, failures.from_output(output, web))


def identity():
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()
    # Hash checked-in and untracked source, excluding ignored caches/data/secrets.
    names = subprocess.check_output(["git", "ls-files", "-co", "--exclude-standard", "-z", "platform", ".github", "tasks/prompt-library.json"], cwd=ROOT.parent).split(b"\0")
    digest = hashlib.sha256()
    for name in sorted(set(names) - {b""}):
        path = ROOT.parent / os.fsdecode(name)
        if path.is_file():
            digest.update(name + b"\0" + hashlib.sha256(path.read_bytes()).digest())
    versions = {"python": platform.python_version()}
    for name in ("node", "pnpm", "rustc", "cargo"):
        try:
            versions[name] = subprocess.check_output([name, "--version"], text=True, stderr=subprocess.DEVNULL).strip()
        except (FileNotFoundError, subprocess.CalledProcessError):
            versions[name] = "unavailable"
    return {"revision": git("rev-parse", "HEAD"), "dirty": bool(git("status", "--porcelain")),
            "source_sha256": digest.hexdigest(), "runtimes": versions}


def producer():
    """#1223: the run, attempt and job that wrote a report. Required refuses a report of another or an unknown run.

    `job` is the workflow job key; `job_id` is the numeric check-run id when the job passes it in CI_CHECK_RUN_ID.
    Outside Actions the run fields are None, and Required shows such a report as producer_unknown.
    """
    env = os.environ
    value = {"run_id": env.get("GITHUB_RUN_ID") or None, "run_attempt": env.get("GITHUB_RUN_ATTEMPT") or None,
             "job": env.get("GITHUB_JOB") or None,
             "created_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    job_id = env.get("CI_CHECK_RUN_ID") or env.get("CI_JOB_ID")
    if job_id:
        value["job_id"] = job_id
    return value


def file_sha256(path):
    try:
        return hashlib.sha256(Path(path).read_bytes()).hexdigest()
    except OSError:
        return None


# Check reasons that mean the evidence was never produced, as opposed to a test or command that ran and failed (#967).
ABSENT_REASONS = ("not_run", "not_run_after:", "preflight_failed:", "tool_missing")


def default_reason(check):
    """A reason for a non-passed check that did not state one: never blank, never a fixed sentence."""
    if check["status"] == "blocked":
        return "tool_missing" if check.get("exit_code") == 127 else "not_run"
    code = check.get("exit_code")
    if type(code) is int and code != 0:
        return f"exit_code:{code}"
    if check.get("counts") is not None and not valid_counts(check["counts"]):
        return "counts_invalid"
    return f"status:{check['status']}"


def explain(check, detail=None, prefix="test_failed"):
    """Attach the first failure and a reason to a check that did not pass; a passed check is returned unchanged."""
    if check["status"] == "passed":
        return check
    if detail and "failure" not in check:
        check["failure"] = detail
    if "reason" not in check:
        if detail and (detail.get("test_id") or "").startswith("TS") and detail.get("file"):
            check["reason"] = f"compile_error:{detail['message']}"
        elif detail and (detail.get("test_id") or detail.get("message")):
            check["reason"] = failures.clip(f"{prefix}:{detail.get('test_id') or '-'}: {detail.get('message') or ''}".rstrip(": "))
        elif check.get("exit_code") == 0 and check.get("counts") is not None and not valid_counts(check["counts"]):
            check["reason"] = "counts_invalid"
    return check


def write_report(lane, checks):
    RESULTS.mkdir(exist_ok=True)
    for check in checks:
        if check["status"] != "passed" and not check.get("reason"):
            check["reason"] = default_reason(check)
    report = {"lane": lane, **identity(), "producer": producer(), "checks": checks,
              "status": "passed" if checks and all(c["status"] == "passed" for c in checks) else "failed"}
    if lane == "financial":
        # #1223: ties the lane report to the evidence set it was written with (null when no summary was written).
        report["summary_sha256"] = file_sha256(RESULTS / "financial-conformance" / "summary.json")
    first = next((check for check in checks if check["status"] != "passed"), None)
    if first is not None:
        report["first_failure"] = failures.record(lane, first, report)
        failures.write(RESULTS / "first-failure.json", report["first_failure"])
    (RESULTS / f"{lane}.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"lane": lane, "status": report["status"], "checks": checks}, indent=2))
    return 0 if report["status"] == "passed" else 1


def command_check(name, command, cwd=ROOT):
    code, output = execute(command, cwd)
    check = {"name": name, "status": "blocked" if code == 127 else ("passed" if code == 0 else "failed"), "exit_code": code, "counts": None}
    return explain(check, failures.from_output(output, cwd if cwd != ROOT else None), prefix="command_failed")


def _vitest_counts(raw):
    """Reconcile per-file assertion evidence before the temporary reports are discarded."""
    fields = ("numTotalTests", "numPassedTests", "numFailedTests", "numPendingTests", "numTodoTests")
    totals = [raw[k] for k in fields[:-1]] + [raw.get("numTodoTests", 0)]
    if any(type(n) is not int or n < 0 for n in totals):
        raise ValueError("invalid Vitest totals")
    if not isinstance(raw.get("testResults"), list):
        raise ValueError("missing Vitest files")
    observed = {"passed": 0, "failed": 0, "skipped": 0, "pending": 0, "todo": 0}
    files = set()
    failed_file = False
    for result in raw["testResults"]:
        name = result["name"]
        if not isinstance(name, str) or not name.strip() or name in files:
            raise ValueError("ambiguous Vitest file")
        files.add(name)
        if result.get("status", "passed") not in ("passed", "failed"):
            raise ValueError("invalid Vitest file status")
        failed_file |= result.get("status") == "failed"
        rows = result["assertionResults"]
        if not isinstance(rows, list) or (not rows and result.get("status") != "failed"):
            raise ValueError("missing Vitest assertions")
        names = set()
        for row in rows:
            full_name = row["fullName"]
            # Parameterized rows must have unique expanded names within their file. Vitest itself accepts a repeated
            # title (it.each without a placeholder), so the refusal names the file and the title to change.
            if not isinstance(full_name, str) or not full_name.strip() or full_name in names:
                raise ValueError(f"ambiguous Vitest assertion: {failures.repo_path(name) or Path(name).name} "
                                 f"has a blank or repeated test name {full_name!r}")
            names.add(full_name)
            observed[row["status"]] += 1
    if totals != [sum(observed.values()), observed["passed"], observed["failed"],
                  observed["skipped"] + observed["pending"], observed["todo"]]:
        raise ValueError("Vitest assertion totals disagree")
    # Keep an actual failed report available for first-failure diagnostics.
    if not observed["failed"] and (failed_file or raw.get("success", True) is not True
                                   or raw.get("numFailedTestSuites", 0) != 0):
        return counts(0, 0)
    return counts(*totals[:3], totals[3] + totals[4])


def vitest_report(path):
    try:
        report_text = path.read_bytes()
    except OSError:
        return {}, counts(0, 0)
    try:
        raw = json.loads(report_text)
        return raw, _vitest_counts(raw)
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        # Distinguish a present but invalid record from a command with no evidence. The refusal travels as a
        # file-level message (failures.vitest_failure reads it), so the check says what was refused instead of
        # ending as a bare counts_invalid with zero collected tests.
        detail = str(error) if isinstance(error, ValueError) else f"malformed Vitest report ({type(error).__name__})"
        return {"testResults": [{"name": "", "status": "failed", "assertionResults": [],
                                 "message": f"vitest_report_rejected: {detail}"}]}, counts(0, 0)


def postgres_phase(path, suite):
    raw, totals = vitest_report(path)
    reports = raw.get("testResults", [])
    if len(reports) != 1 or not reports[0].get("name", "").endswith("/" + suite):
        return None
    assertions = reports[0].get("assertionResults", [])
    outcomes = {test.get("fullName"): test.get("status") for test in assertions}
    if (not outcomes or None in outcomes or len(outcomes) != len(assertions)
            or len(outcomes) != totals["collected"]
            or set(outcomes.values()) - {"passed", "failed", "skipped", "pending", "todo"}
            or list(outcomes.values()).count("passed") != totals["passed"]):
        return None
    return outcomes


def postgres_counts(phases):
    if not phases or any(not phase or phase.keys() != phases[0].keys()
                         or "passed" not in phase.values() for phase in phases):
        return counts(0, 0)
    passed = failed = skipped = 0
    for test in phases[0]:
        statuses = [phase[test] for phase in phases]
        # A stateful and a restore invocation can discover the same tests. A
        # filtered-out test is covered only when another phase actually runs it.
        if "failed" in statuses or statuses.count("passed") > 1:
            failed += 1
        elif "passed" in statuses:
            passed += 1
        else:
            skipped += 1
    return counts(len(phases[0]), passed, failed, skipped)


# Runs beside the other database scripts: it takes about as long as all of them together. On a slow hosted runner it needed
# 9 min 53 s of the usual 10 minutes, so it has 15. The lane's own limit in the workflow is unchanged.
POSTGRES_LONGEST = "test-persistence.sh"


def postgres_checks():
    """Run every database script, the longest beside the rest, and report the checks in the registry's order.

    Each script starts its own server and database, and only the longest uses fixed API ports, so two never share state."""
    with tempfile.TemporaryDirectory(prefix="gefi-postgres-") as directory:
        env = {**os.environ, "GEFI_POSTGRES_REPORT_DIR": directory}
        env.setdefault("TEST_CASH_PYTHON", sys.executable)
        env.setdefault("TEST_RUNWAY_PYTHON", sys.executable)
        env.setdefault("TEST_RUNWAY_REHEARSAL_PYTHON", sys.executable)
        env.setdefault("TEST_IRRBB_PYTHON", sys.executable)
        env.setdefault("TEST_DEPOSIT_PYTHON", sys.executable)
        env.setdefault("TEST_RECAP_PYTHON", sys.executable)
        env.setdefault("TEST_STARTUP_PYTHON", sys.executable)
        env.setdefault("TEST_PROJECT_EVIDENCE_PYTHON", sys.executable)
        env.setdefault("TEST_VENTURE_ROUND_PACK_PYTHON", sys.executable)

        def fixture(script):
            checks, suites = [], POSTGRES_FIXTURES[script]
            code, output = execute(["bash", f"scripts/{script}"], env=env, timeout=900 if script == POSTGRES_LONGEST else 600)
            # #967: one script runs several suites, and its exit code fails all of them. Name the script and its own
            # first error once, and tell a suite that passed its own tests from one that never ran.
            shared = failures.from_output(output) if code != 0 else None
            if shared:
                shared = dict(shared, message=failures.clip(f"{script}: {shared['message']}"))
            for name, suite in suites.items():
                paths = [Path(directory) / f"{name}.json"]
                paths += [Path(directory) / f"{name}-{phase}.json" for phase in POSTGRES_EXTRA_PHASES.get(name, ())]
                if name in POSTGRES_WITH_RESTORE:
                    paths.append(Path(directory) / f"{name}-restore.json")
                phases = [postgres_phase(path, suite) for path in paths]
                for path in paths:
                    phase = path.stem.removeprefix(name).lstrip("-") or "run"
                    retain_source("typescript", name, "vitest-json", path, ROOT, phase=phase)
                value = postgres_counts(phases)
                absent = [case for path, phase in zip(paths, phases)
                          for case in POSTGRES_LIVE_CASES.get(path.stem, ()) if (phase or {}).get(case) != "passed"]
                check = {"name": name, "status": "failed" if absent else test_status(code, value), "exit_code": code,
                         "counts": value, "script": script}
                if check["status"] != "passed":
                    own = failures.first(*(failures.vitest_failure(vitest_report(path)[0]) for path in paths))
                    if own:
                        explain(check, own)
                    elif code != 0 and valid_counts(value):
                        explain(check, shared or failures.failure(message=f"{script} exited {code}"))
                        check["reason"] = f"failed_by_shared_script:{script}"
                    elif code != 0:
                        explain(check, shared or failures.failure(message=f"{script} exited {code}"))
                        check["reason"] = f"not_run_after:{script}"
                    elif absent and valid_counts(value):
                        # Everything the report names passed; the case that reads the database is not among them.
                        check["reason"] = failures.clip(f"not_run:live case absent from the report: {absent[0]}")
                    else:
                        explain(check)
                checks.append(check)
            return checks

        with ThreadPoolExecutor(max_workers=1) as pool:
            longest = pool.submit(fixture, POSTGRES_LONGEST)
            found = {script: fixture(script) for script in POSTGRES_FIXTURES if script != POSTGRES_LONGEST}
            found[POSTGRES_LONGEST] = longest.result()
        return [check for script in POSTGRES_FIXTURES for check in found[script]]


def typescript():
    # The web package's tests run first: they need only the frozen install, take seconds, and hold the capability-register
    # assertion that was the first failure of most failed TypeScript jobs. Every later check still runs and is counted.
    checks = [web_check()]
    # Do not invoke workspace placeholder test scripts. Each suite must collect.
    for package in ("schemas", "audit-events", "db", "api", "calc", "ai-tools"):
        with tempfile.TemporaryDirectory(prefix="gefi-vitest-") as directory:
            output = Path(directory) / "result.json"
            command = ["pnpm", "--filter", f"@gefi/{package}", "exec", "vitest", "run", "--reporter=json", f"--outputFile={output}"]
            if package == "api": command += ["--exclude", "src/zk-verifier.integration.test.ts"]
            if package == "db":
                for suite in POSTGRES_SUITES.values():
                    command += ["--exclude", suite]
            code, log = execute(command)
            raw, value = vitest_report(output)
            retain_source("typescript", f"typescript-{package}", "vitest-json", output, ROOT / ("apps" if package == "api" else "packages") / package)
            checks.append(explain({"name": f"typescript-{package}", "status": test_status(code, value), "exit_code": code, "counts": value},
                                  failures.first(failures.vitest_failure(raw), failures.from_output(log, ROOT / "packages" / package))))
            if package in ("api", "schemas"):
                for name, gate in json.loads((ROOT / "ci/gates.json").read_text()).items():
                    if gate["status"] == "implemented" and gate["suite"].startswith(f"{'apps' if package == 'api' else 'packages'}/{package}/"):
                        checks.append({"name": name, "status": "passed" if named_gate_passed(raw, gate["suite"]) else "failed", "counts": None})
    # The database suites mostly wait for servers to start and stop, so the compiler, lint and production build run beside
    # them. On a slow runner the job was cancelled at its limit during the build, after every suite had passed. These
    # three stay one after the other: the build writes files the web package's typecheck reads.
    with ThreadPoolExecutor(max_workers=1) as pool:
        compiled = pool.map(lambda entry: command_check(*entry), (
            ("typescript-typecheck", ["pnpm", "typecheck"]),
            ("web-lint", ["pnpm", "--filter", "@gefi/web", "lint"]),
            ("platform-build", ["pnpm", "build"])))
        checks += postgres_checks()
        replay_suite = "financial-replay-consumer.test.mts"
        code, output = execute(["pnpm", "--filter", "@gefi/api", "exec", "tsx", "--test", "--test-reporter=tap",
                                "../../ci/tests/" + replay_suite])
        value = node_test_counts(output, replay_suite)
        retain_source("typescript", "postgres-financial-replay-consumer", "node-tap", output, ROOT / "ci/tests", replay_suite)
        checks.append(explain({"name": "postgres-financial-replay-consumer", "status": test_status(code, value), "counts": value,
                       "scope": "actual PostgreSQL grants and receipts with public synthetic producer inputs"}, failures.from_output(output)))
        # Contribution review (#67): the public research report reviewed into evidence through the shared schemas.
        review_suite = "review.test.mts"
        code, output = execute(["pnpm", "--filter", "@gefi/api", "exec", "tsx", "--test", "--test-reporter=tap",
                                "../../services/fl-coordinator/contribution-evaluation/tests/" + review_suite])
        value = node_test_counts(output, review_suite)
        retain_source("typescript", "contribution-review-tests", "node-tap", output,
                      ROOT / "services/fl-coordinator/contribution-evaluation/tests", review_suite)
        checks.append(explain({"name": "contribution-review-tests", "status": test_status(code, value), "exit_code": code, "counts": value},
                              failures.from_output(output)))
        # Allocation stability (#90): re-runs the registered public synthetic study and counts each retained check. The runner
        # checks its registered protocol and kernels against git history, so a shallow checkout fails rather than skipping.
        stability_suite = "allocation-stability.test.mts"
        code, output = execute(["pnpm", "--filter", "@gefi/api", "exec", "tsx", "--test", "--test-reporter=tap",
                                "../../services/fl-coordinator/contribution-evaluation/tests/" + stability_suite])
        value = node_test_counts(output, stability_suite)
        retain_source("typescript", "contribution-allocation-stability-tests", "node-tap", output,
                      ROOT / "services/fl-coordinator/contribution-evaluation/tests", stability_suite)
        checks.append(explain({"name": "contribution-allocation-stability-tests", "status": test_status(code, value), "exit_code": code,
                               "counts": value, "scope": "public synthetic cohorts only; no payout, approval or model value"},
                              failures.from_output(output)))
        # Test-only references in research/ (#63, #64, #90) and the table that maps privacy labels to their tests. Nothing ran
        # them, and the table had gone stale (#1224).
        for name, suite in RESEARCH_REFERENCE_SUITES.items():
            code, output = execute(["pnpm", "--filter", "@gefi/api", "exec", "tsx", "--test", "--test-reporter=tap",
                                    f"../../research/{name}/{suite}"])
            value = node_test_counts(output, suite)
            checks.append(explain({"name": f"research-{name}-tests", "status": test_status(code, value), "exit_code": code, "counts": value,
                                   "scope": "test-only reference; no privacy, enrolment or payment claim"}, failures.from_output(output)))
        checks += compiled
    return write_report("typescript", checks)


# Processes of the Python lane that run at once, over all its suites: one for each core of a hosted runner.
PYTHON_PROCESS_LIMIT = 4
PYTHON_PROCESSES = threading.BoundedSemaphore(PYTHON_PROCESS_LIMIT)


def run_python_suite(folder, pattern, extra_paths=(), exclude=(), each=(), python=None, log=None):
    if each:
        # Every file that a pattern in `each` names is its own process with its own time limit. The other files are dealt
        # out over eight more. The named files are the slowest, so they start first: one that starts last runs alone at the end.
        # The counts are the sums, and a part that collected nothing empties the whole suite.
        names = sorted(path.name for path in folder.glob(pattern))
        own = [name for name in names if any(fnmatch.fnmatch(name, one) for one in each)]
        rest = [name for name in names if name not in own and not any(fnmatch.fnmatch(name, one) for one in exclude)]
        files = [part for part in (*([name] for name in own), *(rest[start::8] for start in range(8))) if part]
        logs = [[] for _ in files]
        with ThreadPoolExecutor(max_workers=PYTHON_PROCESS_LIMIT) as pool:
            parts = list(pool.map(lambda part, lines: run_python_suite(folder, pattern, extra_paths, [name for name in names if name not in part], python=python, log=lines),
                                  files, logs))
        if log is not None:
            log.extend(line for lines in logs for line in lines)
        value = counts(*(sum(part[key] for _, part in parts) for key in ("collected", "passed", "failed", "skipped")))
        return next((code for code, _ in parts if code), 0), value if all(part["collected"] for _, part in parts) else counts(0, 0)
    # Federation and quant-engine expose different modules named gefi_quant.
    # unittest discovery must give each suite its own Python import state.
    worker = """import fnmatch, json, sys, unittest
from pathlib import Path

output, folder, pattern, exclude, *import_paths = sys.argv[1:]
sys.path[:0] = import_paths
excluded = json.loads(exclude)

class SuiteLoader(unittest.TestLoader):
    # Partition filenames before import so a broken module is reported by only its owning suite.
    def _match_path(self, path, full_path, pattern):
        return super()._match_path(path, full_path, pattern) and not any(
            fnmatch.fnmatch(path, rule) for rule in excluded)

sys.stdout.reconfigure(line_buffering=True)  # keeps a test's own output before unittest's closing lines
suite = SuiteLoader().discover(folder, pattern=pattern, top_level_dir=folder)
result = unittest.TextTestRunner(verbosity=2).run(suite)
failed = len(result.failures) + len(result.errors) + len(result.unexpectedSuccesses)
skipped = len(result.skipped) + len(result.expectedFailures)
Path(output).write_text(json.dumps(dict(collected=result.testsRun, passed=result.testsRun - failed - skipped,
                                       failed=failed, skipped=skipped)))
sys.exit(0 if result.wasSuccessful() else 1)
"""
    with tempfile.TemporaryDirectory(prefix="gefi-python-suite-") as directory:
        report = Path(directory) / "result.json"
        with PYTHON_PROCESSES:  # The time limit starts when the process does, not while it waits for its turn.
            code, output = execute([python or sys.executable, "-c", worker, str(report), str(folder), pattern, json.dumps(list(exclude)),
                                    *map(str, extra_paths), str(ROOT / "evaluation"), str(ROOT / "services/contracts"), str(ROOT / "ci")])
        if log is not None:
            log.append(output)
        try:
            value = json.loads(report.read_text())
        except (OSError, ValueError):
            value = counts(0, 0)
    return code, value


def python_tests():
    groups = (
        # In one process these took 578 s of the 600 s a process may take, on a slow hosted runner. The three named are the slowest.
        ("python-ci-tests", ROOT / "ci/tests", "test_*.py", (), (),
         ("test_import_closure_ratchet.py", "test_pages_smoke.py", "test_merge_applicability.py")),
        ("python-service-contract-tests", ROOT / "services/contracts/tests", "test_*.py"),
        ("python-simulation-boundary-tests", ROOT / "services/fl-coordinator", "test_simulation_boundary.py"),
        # quant-engine is an import root here: evaluation references call the gefi_quant producers they check, and a
        # module whose bytes are pinned by retained evidence cannot add the path itself.
        # The GF-M files run a whole registered experiment for each fault they test. In one process with the others they
        # reached the limit of 600 s on a hosted runner, and each new model adds one. The other two are the slowest of the
        # rest. The rest reached the limit too, so it runs in eight parts.
        ("python-evaluation-tests", ROOT / "evaluation/tests", "test_*.py", (ROOT / "services/quant-engine",), (),
         ("test_gf_m*.py", "test_gfm_experiments.py", "test_holdout_register.py")),
        # Pure-Python federation and transport boundaries that no lane collected before (#67). The native fzkml suites
        # stay in their own native tier because they need those artifacts. The privacy-accountant suites follow below.
        ("python-fl-mechanism-tests", ROOT / "services/fl-coordinator", "test_mechanism_path.py"),
        ("python-contribution-evaluation-tests", ROOT / "services/fl-coordinator/contribution-evaluation/tests", "test_*.py",
         (ROOT / "services/fl-coordinator/contribution-evaluation",)),
        ("python-secure-aggregation-transport-tests", ROOT / "services/secure-aggregation/isolated-transport/tests", "test_*.py",
         (ROOT / "services/secure-aggregation/isolated-transport",)),
        # Packet bridge validation, strict mTLS handshakes (#596) and the v2 candidate gate's refusals. Standard library
        # and the openssl CLI only; the native candidate itself is not built here, and its absence is a tested refusal.
        ("python-secure-aggregation-packet-tests", ROOT / "services/secure-aggregation/packet-transport/tests", "test_*.py",
         (ROOT / "services/secure-aggregation/packet-transport",)),
        # GF-M61..M68 numerical invariants (relative-value and trading-research
        # producers). Arithmetic checks only; not predictive or investment evidence.
        ("python-relative-value-model-tests", ROOT / "services/quant-engine/tests", "test_m6[1-8]_*.py", (ROOT / "services/quant-engine",)),
        # GF-M42..M45 follow-on adapters over the merged project-finance producers.
        ("python-project-finance-adapter-tests", ROOT / "services/quant-engine/tests", "test_m4[2-5]_*.py", (ROOT / "services/quant-engine",)),
        # Every other quant-engine test module (#67): numerical, protocol and frozen-evaluation invariants that were not
        # collected by any required job. The two groups above keep their own counts and are excluded here.
        ("python-quant-engine-tests", ROOT / "services/quant-engine/tests", "test_*.py", (ROOT / "services/quant-engine",),
         ("test_m6[1-8]_*.py", "test_m4[2-5]_*.py")),
        # GF-M19 liquidation and GF-M20 real options: version declarations held to their producers, reconciliation and
        # restricted-policy invariants, and the published worked examples. Arithmetic checks only. Kept out of tests/ because
        # they need jsonschema from ci/requirements.lock, which the calc package's bare-python producer discovery lacks.
        ("python-valuation-model-tests", ROOT / "services/quant-engine/declaration-tests", "test_m[12][90]_*_declaration.py", (ROOT / "services/quant-engine",)),
        # GF-M49-FA schedule and GF-M50-SC stress declarations held to their worked cases and retained attempt bytes (#161).
        # The failed GF-M49-FA outcome is asserted as failed; arithmetic checks only.
        ("python-study-execution-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_study_execution_declarations.py", (ROOT / "services/quant-engine",)),
        # GF-M39 and GF-M90 declaration tests need the CI jsonschema environment.
        # GF-M39 additionally imports tests/reference_study.py to replay the archived inputs.
        ("python-fund-cash-dispersion-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_fund_cash_dispersion_declaration.py", (ROOT / "services/quant-engine", ROOT / "services/quant-engine/tests")),
        ("python-lp-treasury-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_lp_treasury_declaration.py", (ROOT / "services/quant-engine",)),
        # basel-rwa-1.0.1, kyb-graph-1.1.0 and fraud-graph-transaction-1.0.0 declarations held to their builder and producers. They need the CI jsonschema environment and import builders and helpers from tests/.
        ("python-s11-version-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_s11_version_declarations.py", (ROOT / "services/quant-engine", ROOT / "services/quant-engine/tests")),
        # The GF-M51, GF-M52, GF-M55 and GF-M62 1.1.0 declarations held to their builder and producers. They need the CI jsonschema environment and import the builder from tests/.
        ("python-owner-decision-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_owner_decision_declarations.py", (ROOT / "services/quant-engine", ROOT / "services/quant-engine/tests")),
        # GF-M16 tax-residency-1.1.0: the undeclared-jurisdiction field, the unchanged 1.0.0 results and its declaration. It needs the CI jsonschema environment and imports its builder from tests/.
        ("python-tax-residency-110-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_tax_residency_110.py", (ROOT / "services/quant-engine", ROOT / "services/quant-engine/tests")),
        # GF-M12 claim-anomaly and claim-image 1.1.0: decisionAuthority on every output and the declaration. It needs the CI jsonschema environment and imports its builder and the 1.0.0 test fixtures from tests/.
        ("python-gfm12-decision-authority-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_gfm12_decision_authority_110.py", (ROOT / "services/quant-engine", ROOT / "services/quant-engine/tests")),
        # GF-M64 vol-arb-black76-residual-1.1.0 declaration (#176): schemas, worked example and pins. It needs the CI
        # jsonschema environment and imports the float-tolerant comparison from tests/test_m64_vol_arb_width.py.
        ("python-vol-arb-width-declaration-tests", ROOT / "services/quant-engine/declaration-tests",
         "test_vol_arb_width_declaration.py", (ROOT / "services/quant-engine", ROOT / "services/quant-engine/tests")),
        # Verifier HTTP byte meters and runtime-identity scoping (#80). Standard library only; no verifier binary.
        ("python-zk-verifier-conformance-tests", ROOT / "services/zk-verifier/conformance-tests", "test_*.py",
         (ROOT / "services/zk-verifier/conformance-tests",)),
    )
    # The privacy accountant and the OpenDP mechanism each pin CPython 3.11 and their own hash-locked wheels, so each
    # runs under the interpreter of its own environment, named by an environment variable. A missing interpreter is
    # blocked, never skipped, so Required fails rather than passing without them.
    pinned = (
        ("python-privacy-accountant-tests", ROOT / "services/privacy-accountant/tests", "CI_ACCOUNTANT_PYTHON",
         (ROOT / "services/privacy-accountant",)),
        ("python-privacy-mechanism-tests", ROOT / "services/privacy-accountant/mechanism/tests", "CI_MECHANISM_PYTHON",
         (ROOT / "services/privacy-accountant/mechanism",)),
    )
    def suite(name, folder, pattern, *extra, python=None):
        log = []
        code, value = run_python_suite(folder, pattern, *extra, python=python, log=log)
        retain_source("python", name, "unittest-verbose", "".join(log), folder)
        return explain({"name": name, "status": test_status(code, value), "exit_code": code, "counts": value},
                       failures.unittest_failure("".join(log)))

    def group(entry):
        name, folder, *_ = entry
        if not folder.is_dir():
            return {"name": name, "status": "blocked", "counts": counts(0, 0)}
        return suite(*entry)

    def pinned_group(entry):
        name, folder, variable, paths = entry
        python = os.environ.get(variable)
        if not folder.is_dir() or not python or not Path(python).is_file():
            return {"name": name, "status": "blocked", "counts": counts(0, 0), "reason": f"{variable} names no interpreter"}
        return suite(name, folder, "test_*.py", paths, python=python)

    # Two suites run at a time, and a suite in parts runs several processes. One after the other the suites took 8 to 14 minutes,
    # and on a slow runner the job was cancelled at its limit after every suite had passed. PYTHON_PROCESSES keeps the total to
    # the runner's cores. The report keeps the order of the tables above.
    with ThreadPoolExecutor(max_workers=2) as pool:
        ordinary, separate = pool.map(group, groups), pool.map(pinned_group, pinned)
        checks = [*ordinary, *separate]
    return write_report("python", checks)


def rust():
    checks = []
    for service, manifest in ((service, crate["manifest"]) for service, crate in rust_targets.CRATES.items()):
        checks.append(command_check(f"{service}-format", ["cargo", "fmt", "--manifest-path", manifest, "--", "--check"]))
        checks += [command_check(f"{service}-clippy", ["cargo", "clippy", "--locked", "--manifest-path", manifest, "--all-targets", "--", "-D", "warnings"])]
        code, output = execute(["cargo", "test", "--locked", "--manifest-path", manifest])  # one line per case, for the sidecar
        retain_source("rust", f"{service}-tests", "cargo-test", output, (ROOT / manifest).parent)
        matches = re.findall(r"test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored;", output)
        passed, failed, skipped = (sum(int(m[i]) for m in matches) for i in range(3))
        value = counts(passed + failed + skipped, passed, failed, skipped)
        failed_test = re.search(r"^---- (\S+) stdout ----$", output, re.M)
        targets = rust_targets.passed_by_target(service, output)
        check = {"name": f"{service}-tests", "status": "blocked" if code == 127 else test_status(code, value), "exit_code": code, "counts": value,
                 "targets": targets}
        # The crate total stays positive when one target ran nothing; each mandatory target needs its own passing case.
        idle = [target for target, passed in targets.items() if not passed]
        if check["status"] == "passed" and idle:
            check.update(status="failed", reason=f"not_run:cargo test target ran no passing case: {idle[0]}")
        checks.append(explain(check, failures.failure(test_id=failed_test.group(1), message="cargo test reported FAILED") if failed_test else None))
    return write_report("rust", checks)



def contracts():
    build = command_check("verifier-build", ["cargo", "build", "--locked", "--manifest-path", "services/zk-verifier/Cargo.toml"])
    checks = [build]
    if build["status"] != "passed":
        checks.append({"name": "live-typescript-rust", "status": "blocked", "counts": counts(0, 0), "reason": "preflight_failed:verifier-build"})
        return write_report("contracts", checks)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = {**os.environ, "GEFI_MODE": "demo", "ZK_VERIFIER_BIND": f"127.0.0.1:{port}"}
    with tempfile.TemporaryFile() as log:
        process = subprocess.Popen([str(ROOT / "services/zk-verifier/target/debug/gefi-zk-verifier")], env=env, stdout=log, stderr=log)
        try:
            url = f"http://127.0.0.1:{port}"
            for _ in range(100):
                if process.poll() is not None: raise RuntimeError("verifier exited before readiness")
                try:
                    with urllib.request.urlopen(url + "/health", timeout=1) as response:
                        if response.status == 200: break
                except OSError: time.sleep(0.1)
            else: raise RuntimeError("verifier readiness timeout")
            with tempfile.TemporaryDirectory() as directory:
                output = Path(directory) / "result.json"
                old = os.environ.get("TEST_ZK_VERIFIER_URL")
                os.environ["TEST_ZK_VERIFIER_URL"] = url
                try:
                    code, _ = execute(["pnpm", "--filter", "@gefi/api", "exec", "vitest", "run", "src/zk-verifier.integration.test.ts", "--reporter=json", f"--outputFile={output}"])
                finally:
                    if old is None: os.environ.pop("TEST_ZK_VERIFIER_URL", None)
                    else: os.environ["TEST_ZK_VERIFIER_URL"] = old
                raw, value = vitest_report(output)
                retain_source("contracts", "live-typescript-rust", "vitest-json", output, ROOT / "apps/api")
                if not raw:
                    # #967: no report was written, so nothing was asserted: absent evidence, not a failed count.
                    checks.append({"name": "live-typescript-rust", "status": "blocked", "counts": value, "exit_code": code,
                                   "reason": "not_run:live contract report was not written",
                                   "scope": "live v1 HTTP unavailable and invalid-request envelopes"})
                else:
                    checks.append(explain({"name": "live-typescript-rust", "status": test_status(code, value), "counts": value, "scope": "live v1 HTTP unavailable and invalid-request envelopes"},
                                          failures.vitest_failure(raw)))
        except (OSError, ValueError, RuntimeError) as error:
            checks.append({"name": "live-typescript-rust", "status": "failed", "counts": counts(0, 0), "reason": type(error).__name__})
        finally:
            process.terminate()
            try: process.wait(timeout=5)
            except subprocess.TimeoutExpired: process.kill(); process.wait()
    return write_report("contracts", checks)


def release():
    # Readiness inventory is NOT executed proof evidence. Keep release red until
    # each blocked capability has an implemented exact-artifact executable gate.
    gates = json.loads((ROOT / "ci/gates.json").read_text())
    checks = []
    for name, gate in gates.items():
        checks.append({"name": name, "status": "blocked", "counts": None,
                       "reason": gate.get("reason", "Fast regression exists, but exact-artifact release execution is not wired."), "issue": gate["issue"]})
    return write_report("release", checks)


def contribution_research():
    study = ROOT / "services/fl-coordinator/contribution-evaluation/experiment.py"
    expected = {"baseline", "manipulated_count", "duplicate_content_new_identity", "sybil_split_same_total_count", "cohort_without_c"}
    identity_fields = {}
    with tempfile.TemporaryDirectory(prefix="gefi-contribution-research-") as temporary:
        output = Path(temporary) / "contribution.json"
        code, _ = execute([sys.executable, str(study), "--bootstrap", "80", "--out", str(output)], timeout=120)
        try:
            raw = output.read_bytes()
            report = json.loads(raw)
            scenarios = report["scenarios"]
            access = report["access_cost"]
            observations = report["observations"]
            revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
            study_identity = contribution_study_identity(report)
            complete = (report["source_revision"] == revision and study_identity is not None
                        and set(scenarios) == expected and access["private_data_read"] is False
                        and access["actual_holdout_reads"] == len(expected) and access["holdout_scenarios_predeclared"] is True
                        and access["immutable_attempts"] == len(expected) and access["private_epsilon"] is None
                        and access["production_disclosure_authorization"] == "unavailable"
                        and all(scenario["evaluation_contract"]["proof_status"] == "not_run" for scenario in scenarios.values())
                        and access["bootstrap_index_vectors_per_game"] == 80)
            value = counts(0, 0)
            if complete:
                # Use the owner's contribution-sensitivity v2 efficiency and count-independence criteria.
                passed = sum(0 <= scenario["efficiency_residual"] <= 1e-10
                             and (name != "manipulated_count" or observations["count_manipulation_score_delta"] == 0)
                             for name, scenario in scenarios.items())
                value = counts(len(scenarios), passed, len(scenarios) - passed)
                RESULTS.mkdir(exist_ok=True)
                (RESULTS / "research-contribution.json").write_bytes(raw)
                identity_fields = {"artifact_sha256": hashlib.sha256(raw).hexdigest(), "artifact_bytes": len(raw),
                                   "study": study_identity, "assurance": CONTRIBUTION_ASSURANCE}
        except (OSError, ValueError, KeyError, TypeError):
            value = counts(0, 0)
    return {"name": "public-contribution-sensitivity", "status": test_status(code, value), "exit_code": code, "counts": value, **identity_fields,
            "scope": "fixed predictors on public synthetic data; proof, privacy and payout were not executed"}


def research():
    sys.path.insert(0, str(ROOT / "services/fl-coordinator"))
    from coordinator import run_round
    results = [run_round(num_clients=3, seed=seed, simulation=True) for seed in range(10)]
    passed = sum(0 <= row["accuracy"] <= 1 and len(row["update_commitments"]) == 3
                 and row["simulation"] is True and row["proof_verified"] is False
                 and row["private_aggregation"] is False and row["differential_privacy"] == "unavailable"
                 for row in results)
    value = counts(len(results), passed, len(results) - passed)
    # Only synthetic aggregate metrics; never publish updates, datasets or witnesses.
    return write_report("research", [{"name": "synthetic-fedavg-seeds", "status": test_status(0, value), "counts": value,
                                     "accuracy_range": [min(r["accuracy"] for r in results), max(r["accuracy"] for r in results)],
                                     "scope": "synthetic prototype only; no privacy or proof acceptance claim"},
                                    contribution_research()])


def financial_report(path, revision):
    try:
        report = json.loads(path.read_text())
    except (OSError, ValueError):
        return False, {}
    if not isinstance(report, dict) or report.get("sourceRevision") != revision:
        return False, {}
    observed = {}
    suites = report.get("suites")
    if isinstance(suites, dict):
        fields = ("collected", "passed", "failed", "skipped")
        for name in FINANCIAL_LANGUAGES:
            suite = suites.get(name)
            if isinstance(suite, dict) and all(type(suite.get(key)) is int and suite[key] >= 0 for key in fields):
                observed[name] = counts(*(suite[key] for key in fields))
    digests = (report.get("sourceDigest"), report.get("environmentDigest"))
    bound = report.get("status") == "passed" and all(isinstance(value, str) and re.fullmatch("[a-f0-9]{64}", value)
                                                   for value in digests)
    return bound, observed


def financial():
    log = []
    code, value = run_python_suite(ROOT / "ci/tests", "test_financial_owner_evidence.py", log=log)
    retain_source("financial", "financial-owner-evidence-tests", "unittest-verbose", "".join(log), ROOT / "ci/tests")
    checks = [explain({"name": "financial-owner-evidence-tests", "status": test_status(code, value),
                       "exit_code": code, "counts": value}, failures.unittest_failure("".join(log)))]
    tsx = ["pnpm", "--filter", "@gefi/api", "exec", "tsx"]
    # The ENG-28 snapshot handoff (#426) commits its split, units and manifest but not its 5.9 MB records file, which
    # its producer regenerates deterministically (standard library, about five seconds; the file is gitignored). The
    # handoff suite checks the regenerated rows against the committed manifest, so it runs here instead of skipping.
    handoff = {**os.environ, "PYTHONPATH": os.pathsep.join(str(ROOT / p) for p in ("evaluation", "services/quant-engine"))}
    code, output = execute([sys.executable, "evaluation/eng28_handoff.py"], env=handoff)
    checks.append(explain({"name": "eng28-handoff-regenerate", "status": "passed" if code == 0 else "failed", "exit_code": code,
                           "counts": None}, failures.from_output(output), prefix="command_failed"))
    for name in FINANCIAL_HELPER_SUITES:
        suite = f"{name}.test.mts"
        env = {**os.environ, "ENG28_HANDOFF_ROOT": str(ROOT)} if name == "gfm-research-handoff" else None
        code, output = execute([*tsx, "--test", "--test-reporter=tap", f"../../ci/tests/{suite}"], env=env)
        value = node_test_counts(output, suite)
        retain_source("financial", f"{name}-tests", "node-tap", output, ROOT / "ci/tests", suite)
        checks.append(explain({"name": f"{name}-tests", "status": test_status(code, value), "exit_code": code, "counts": value},
                              failures.tap_failure(output)))

    code, bound, observed = None, False, {}
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    evidence = RESULTS / "financial-conformance"
    blocking = next((check for check in checks if check["status"] != "passed"), None)
    if blocking is None:
        env = {**os.environ, "GEFI_PYTHON": os.environ.get("GEFI_PYTHON", sys.executable)}
        # It executes every registered experiment twice: 4 minutes on a usual hosted runner, 2.6 times that on a slow one.
        code, _ = execute([*tsx, "../../ci/financial-conformance.mts"], timeout=780, env=env)
        bound, observed = financial_report(evidence / "summary.json", revision)
        absent = financial_absence(evidence, code)
    else:
        # #967: the preflight block stays; record why conformance did not run, never a stand-in summary.json.
        absent = {"stage": "preflight", "blocking_check": blocking["name"], "message": blocking.get("reason") or default_reason(blocking),
                  "sourceRevision": revision}
        failures.write(evidence / "not-run.json", absent)
    for name in FINANCIAL_LANGUAGES:
        value = observed.get(name, counts(0, 0))
        check = {"name": f"financial-{name}", "status": "blocked", "counts": value}
        if code is not None:
            check.update(status=test_status(code, value) if bound else "failed", exit_code=code)
        if check["status"] != "passed":
            if blocking is not None:
                check["reason"] = f"preflight_failed:{blocking['name']}"
                check["failure"] = blocking.get("failure") or failures.failure(message=absent["message"])
            elif bound:
                pass  # The summary is bound and passed; write_report states the exit code or counts that failed.
            elif absent:
                check["reason"] = failures.clip(f"not_run:{absent.get('stage')}: {absent.get('message')}")
                check["failure"] = failures.failure(test_id=absent.get("stage"), message=absent.get("message"))
            else:
                stage, message = financial_failure(evidence / "summary.json", revision)
                check["reason"] = failures.clip(f"conformance_failed:{stage}: {message}")
                check["failure"] = failures.failure(test_id=stage, message=message)
        checks.append(check)
    return write_report("financial", checks)


def financial_absence(evidence, code):
    """The conformance run's own `not-run.json`, or one recorded here when it left no summary at all."""
    if (evidence / "summary.json").is_file():
        return None
    try:
        absent = json.loads((evidence / "not-run.json").read_text())
        if isinstance(absent, dict) and absent.get("stage"):
            return absent
    except (OSError, ValueError):
        pass
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    absent = {"stage": "conformance-start", "message": f"financial-conformance.mts exited {code} without summary.json or not-run.json",
              "sourceRevision": revision}
    failures.write(evidence / "not-run.json", absent)
    return absent


def financial_failure(path, revision):
    """(stage, message) from a failed summary.json of this revision; what is missing is said, not guessed."""
    try:
        report = json.loads(path.read_text())
    except (OSError, ValueError):
        return "summary", "summary.json unreadable"
    if not isinstance(report, dict):
        return "summary", "summary.json is not an object"
    if report.get("sourceRevision") != revision:
        return "summary", f"summary.json is for {report.get('sourceRevision')}, not {revision}"
    if report.get("status") == "passed":
        return "summary", "summary.json passed without the source and environment digests or full suite counts"
    return str(report.get("stage") or "unknown"), str(report.get("message") or "conformance failed without a message")


def containers(event=None, smoke=None):
    """#963: build and smoke the container stack when the change reaches a Docker context, else say why not.

    The applicability check always passes and always carries a reason; Required rejects an affected change
    whose smoke is missing or failed. A manual dispatch (or any event other than a PR or a push) runs the
    full smoke, because HEAD^1..HEAD does not describe what it is validating.
    """
    import containers as context

    event = os.environ.get("GITHUB_EVENT_NAME", "") if event is None else event
    force = None if event in ("", "pull_request", "push") else f"{event} event"
    decision = context.assess(force_reason=force)
    checks = [{"name": "container-applicability", "status": "passed", "counts": None, **decision}]
    if decision["affected"]:
        output = Path(os.environ.get("CI_CONTAINER_SMOKE_OUTPUT", RESULTS / "containers-smoke"))
        command = smoke or [sys.executable, "scripts/docker-smoke.py", "--output", str(output)]
        code, _ = execute(command, timeout=2700)
        checks.append({"name": "container-smoke", "status": "passed" if code == 0 else "failed", "exit_code": code,
                       "counts": None, "reason": f"docker-smoke.py exited {code}; step reports in {output.name}/"})
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as stream:
            stream.write(f"## Platform / Containers\n\n{decision['reason']}\n")
            for image, paths in decision["images"].items():
                stream.write(f"- {image}: {len(paths)} matched path(s)\n")
            if decision["affected"]:
                stream.write(f"\ncontainer-smoke: {checks[-1]['status']} (exit {checks[-1]['exit_code']})\n")
    return write_report("containers", checks)


def main():
    from benchmark_profiles import PROFILES, run_profile

    parser = argparse.ArgumentParser()
    parser.add_argument("lane", choices=["typescript", "python", "rust", "contracts", "containers", "release", "research", "financial", "benchmark"])
    parser.add_argument("--profile", choices=sorted(PROFILES), help="Explicit optional benchmark profile")
    parser.add_argument("--enable-benchmark", action="store_true", help="Measure the selected benchmark; otherwise retain skipped/unmeasured evidence")
    args = parser.parse_args()
    if args.lane == "benchmark":
        if not args.profile:
            parser.error("benchmark requires --profile (see --help)")
        return run_profile(args.profile, args.enable_benchmark, root=ROOT, results=RESULTS, execute=execute, identity=identity)
    if args.profile or args.enable_benchmark:
        parser.error("benchmark flags require the benchmark lane")
    global SOURCES
    SOURCES = RESULTS / "assertion-sources"
    shutil.rmtree(SOURCES / args.lane, ignore_errors=True)  # never read a previous run's output
    return {"typescript": typescript, "python": python_tests, "rust": rust, "contracts": contracts, "containers": containers,
            "release": release, "research": research, "financial": financial}[args.lane]()


if __name__ == "__main__":
    raise SystemExit(main())
