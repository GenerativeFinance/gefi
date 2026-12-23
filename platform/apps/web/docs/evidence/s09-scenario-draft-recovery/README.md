# Scenario Studio request draft recovery

The preview tested `e62db31e5444262f1462b14edffedd259d5d5974` on main `4a7e14802f5c04113ff79eb0e55de62fc6fdaa50`. It used the existing public synthetic ENG-28 reference. Kept configurations record their producer and source hash. The list and selected variant reopen on reload in the same tab. Invalid or stale stored versions are withheld and can be cleared. If a storage write fails, all editor values remain available for correction or retry.

All 1,335 web tests passed with zero skips. The production Next.js build and changed-file lint passed. Chromium 156 on Linux passed the existing edit/cancel/review journey, completed-navigation Back, reload, earlier variant restore, removal, stale-source refusal, visible focus recovery and no control API writes at 1440, 1024 and 390 px. A separate 390 px case verified a refused storage write. The constrained local build used mocked font downloads and disabled the Webpack cache.

[390 px restored configurations](restored-390.jpg) · [Browser result log](browser-results.txt)

From `platform/apps/web`, with a local production build running in demo mode:

```sh
npm test
WEB_TEST_URL=http://127.0.0.1:3378 CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium node scripts/scenario-draft-browser-check.mjs
```

Generation, project-scoped draft storage, dataset authority and job receipts remain unavailable in this configuration editor. The comparison transition race remains covered by #1583. Screen-reader speech and physical devices were outside this run.
