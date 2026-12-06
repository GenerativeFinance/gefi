# Federation #102 hosted acceptance and shared style recovery

Cloudflare deployment940ac9a9-7886-48df-a9ea-ce9bcc67b34b at https://940ac9a9.gefi-1ns.pages.dev succeeded15:07:42Z on6December2026, source51fffe90d491d045ce1314e40fb0acabfef2f15d. That exact #570 head is contained in main2ae51128; federation production files are unchanged. An earlier successful main deploymentf5447347 was checked and correctly rejected as evidence for this slice: it predates #570 and does not contain the finishing source. No untested main deployment is claimed.

## Actual hosted finding

Connected Chrome/CUA followed public landing→Demo workspace→Home→Federations. At1440/1024/390 the exact fixture DS records and separately labelled SIM setup were present. Unsupported aggregation focused its invalid field; hypothetical retry focused fed-example-result and retained distinct attempt/checkpoint semantics. Browser readbacks and initial JPEGs are retained in hosted-recovery.json and retry-*.jpg.

This found the same public stylesheet leak as #597/#460: the inherited .st white-space:nowrap makes the Start service not integrated paragraph escape its parent. Actual document width was1779 at1440 and1550 at1024;390 remained contained due the public media override. DOM inspection showed the offending paragraph's computed white-space:nowrap. These are failures, not passing layout evidence. The first restore observation used an overly specific expected status phrase; the UI actually says Harbor restored in the fixture:1 of4 eligible. The corrected matrix below uses that observed phrase.

## Corrected source and observations

No federation code changed. #492 sourcef228d0c321c55edc21baef06281d294447ced355 scopes public status styles to :where(.site). Its current-main build at localhost:4026 followed the same normal landing→Home→Federations path. Actual measured1440/1024/390 matrices now have document scroll width equal to viewport width, with all blocker notices white-space:normal.

At each required width:

- Fixture Harbor dropout gives0/4; restore gives1/4, quorum3 still not met and live connectivity explicitly unclaimed.
- Unsupported secure aggregation marks/focuses its exact field. Correcting to the FedAvg illustration permits review of the separate4/4 hypothetical SIM metadata, never the blocked DS records.
- Same-attempt continuation retains the dropout source identity; new-attempt retry creates a distinct SIM retry from checkpoint4/10 and retains the original source snapshot. Both actions focus fed-example-result. Exact source/result IDs, configuration, stages, contributions and disclosures are in fixed-recovery.json.
- At390 the stage table is760px inside322px; keyboard ArrowRight changes scrollLeft0→1.5 with focus retained. Quorum4 refuses continuation after dropout. The disconnected story shows readiness Unknown; its labelled status-refresh preview retains the same SIM-FED-03-DISCONNECTED identity,4/4 hypothetical metadata, no observed service recovery, no resulting model version, verification not integrated and evaluation not_run. Readbacks are in quorum-disconnected-keyboard.json.

No captured page errors. No network participant call, model generation, owner API mutation, proof or financial approval occurred. This remains the issue's explicitly permitted teaching prototype. Existing full11-state/local navigation evidence and89-test execution remain historical in the parent README. The current #492 candidate actually passed160/160 tests, typecheck/lint/build; outputs are under s03-shell/route-style-2026-12-06, not relabelled as a hosted run.

## Acceptance state

The UI's new complete layout depends on #492 integration and exact-head Pages readback. #102 remains open, Refs #102. Accepted production round/roster/policy/attempt adapters and S04 privacy remain separate owner gates; this evidence does not promote the SIM story to connected execution. Public source bytes, provenance and scope are preserved. No duplicate federation implementation or standalone speculative runtime was added.
