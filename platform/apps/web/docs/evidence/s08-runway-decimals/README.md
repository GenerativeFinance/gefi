# Runway input validation

Source `d124618df10a87d877117f3bab369952c1ee447d` from main `4a7e14802f5c04113ff79eb0e55de62fc6fdaa50`. The public cash-flow calculator and workspace builder apply the same numeric policy. All inputs in this readback are synthetic.

- USD accepts plain digits or comma groups of three. Fractional USD uses a period. `5,400,000` and ` 180000 ` are accepted. Amounts range from 0 to 1,000,000,000,000 USD.
- Rates use percentage points with a period for decimals. A trailing percent sign is optional. An outer space is allowed. Commas and internal whitespace are refused. Monthly growth must be above −100% and at most 100%. Gross margin ranges from 0% to 100%.
- A browser language change leaves this convention in force. A successful `2.5` entry displays 2.5% per month and stores 0.025 in both the assumption and explanation of the JSON download. The 3% regression has 20 months of runway and first closes below zero in September 2028.
- An invalid entry remains visible, receives visible keyboard focus with its linked correction, and prevents a new result or download. The prior snapshot stays labeled out of date.

The independent rate test checked 1,100 dot variants against an integer oracle and required a field error for every one of the 1,100 comma variants. Chromium 156 on Linux covered en-US at 1440 px, en-GB at 1024 px, de-DE at 390 px, fr-FR at 320 px, and Chromium page zoom at 200% with an effective width of 390 px. Each public case typed and pasted a comma rate, corrected it, and read back the actual download. The workspace builder passed a separate 390 px keyboard check. The existing keep/reopen/carry journey passed at 1440, 390 and 320 px.

[Desktop rate interpretation](runway-interpretation-1440.jpg) · [Mobile correction and focus](runway-invalid-390.jpg) · [Browser observations](runway-browser.json)

From `platform/apps/web`, with a built local preview in demo mode:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/site/runway-inputs.test.mjs src/lib/site/runway-outcome.test.mjs src/lib/m8/model-workspace.test.mjs
WEB_TEST_URL=http://127.0.0.1:3374 WEB_TEST_EVIDENCE=/tmp/gefi-runway-decimals node scripts/runway-decimals-browser-check.mjs
WEB_TEST_URL=http://127.0.0.1:3374 WEB_TEST_EVIDENCE=/tmp/gefi-runway-keep node scripts/runway-keep-browser-check.mjs
```

The local build used mocked font download responses and disabled the Webpack cache for the constrained runner. Keyboard focus, described errors and overflow were checked in Chromium. Physical phone keyboards, Safari, Firefox, screen-reader speech and hosted pilot readback remain untested. Reviewer roles are financial QA and accessibility.
