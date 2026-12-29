# The model run screen

`/workspace/models?project=…&version=…` runs any version that the API can run in a project ([#1542](https://github.com/GenerativeFinance/gefi/issues/1542)).
The page has no list of models. It reads the version's served contract
(`GET /v1/projects/:projectId/model-registry/:versionId/contract`) and builds the form, the checks, the tables and the
charts from it. A new runnable version needs no change here, only its page record. The startup runway (GF-M38) and the fund forecast (GF-M31)
keep their own forms.

## What it does

| Part | Behaviour |
| --- | --- |
| Inputs | One field per declared input, with its unit. Amounts stay digit strings. The form starts empty; nothing is filled in. |
| Checks | The whole declared schema, conditions between fields included. The first wrong field gets the focus and nothing is sent. A schema rule the page does not know is an error, not a pass. The model's own financial rules still apply in the service. |
| Run | One idempotency key per request. After a lost answer, the same inputs go out with the same key, so no second run is stored. |
| Result | Shown only when the stored bytes match their receipt. `blocked`, `inconclusive` and refused runs say so and give the model's reason. |
| Main results | Shown first, in the words of the model's page record (`lib/site/model-records`), with one passage on how it calculates. Only a record of the version that ran is used; without one, all single values show at once. |
| Charts | Every table with a date or index axis. It opens on a main result when the table holds one. Dated payments are bars. The exact values stand in a table below each chart. |
| Comparison | Inputs and figures that differ between two runs, with the exact change, and both runs in each chart. |
| Sensitivity | One input changed by −2, −1, 0, 1 and 2 steps of 5, 10 or 20%. Each point is a stored run. It is not a probability. |
| Saved runs | Any stored run of the version can be opened, compared, or put back into the form with the input it kept. |
| Replay | The service calculates the run again and compares the bytes. A match shows that the result can be repeated, not that it is right. |
| Export | The stored result (JSON, the exact bytes), one table (CSV) and the inputs (JSON). |

An amount is written with a currency only when the run states exactly one. Otherwise it stays in minor units.

## When it offers no form

- The version has no current activation in the project, or the service has no runtime for it.
- The version needs a dataset snapshot (`dataRequirement: "snapshot"`). Those runs start from the project's datasets page.
- The project has no workspace model to store the run under.

## Access

Every read and write goes through the project's own API routes and their checks. What is typed stays in memory while
another tab is open, and belongs to one organization, user, project and version. Results are dropped when the tab is
left and are read again after access is checked.

## Checks

- `apps/web/src/lib/m8/model-run-form.test.mjs` builds a form for every published declaration and reopens every recorded
  study input of the runnable versions unchanged.
- `apps/web/src/lib/m8/model-run.test.mjs` covers mismatched answers, altered bytes, replays, exact figures and exports.
- `apps/web/src/lib/m8/model-run-summary.test.mjs` requires main results for every version that the API can run.
- `pnpm test:model-run-browser` drives the page against the real API, PostgreSQL and the pinned Python model, at 1440 and
  390 px, on a recorded synthetic study. It needs a local PostgreSQL and is not part of the hosted tiers.
