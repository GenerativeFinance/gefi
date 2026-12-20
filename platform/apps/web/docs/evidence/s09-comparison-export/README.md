# Comparison export keyboard recovery

Tested implementation `c2979beef81424ac1e76d7e8e20ee2eb64ae3c5e` from main `4a7e14802f5c04113ff79eb0e55de62fc6fdaa50`. The previous local browser check rendered the required-scope error while focus remained on the Download button. The export dialog now focuses the error after that element is committed. Repeating the same invalid action focuses the current error. The error names only usable export scopes.

All 1,330 web tests, changed-file lint and the production build passed. Chromium 156 at 1440, 1024 and 390 px verified the no-scope focus error, repeat refusal, keyboard recovery into a scope radio, one downloaded comparison with the exact two run IDs and reversed direction when the pairs were swapped. The same-run and missing-run paths withheld comparison. No page errors or horizontal overflow were observed. The local build used mocked font download responses and disabled the Webpack cache.

[390 px scope error](export-scope-error-390.jpg) · [Browser results](browser-results.json)

From `platform/apps/web`, with a built local preview in demo mode:

```sh
WEB_TEST_URL=http://127.0.0.1:3380 CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium node scripts/comparison-report-browser-check.mjs
```

This is the existing browser-local export of a demo run. The authorized evidence pack, review and report delivery retain their own owner contracts.
