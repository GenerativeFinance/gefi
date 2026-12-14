# Initial tooling failures retained

No financial outcome, score, threshold or archive was revised.

- Initial web runtime suite:341/341 passed (11 new tests at that point), focused lint passed.
- Initial TypeScript check:exit2 with nine TS18048 diagnostics (`f` possibly undefined at lines105,106 twice,114,116,117,119 twice,144). Replaced guarded lookup with `find(...) ?? fail("window_identity")`. Runtime refusal and all assertions remain. Final342/342 includes the additional zero-selected/nonempty-family distinction, and typecheck passes.
- Initial discovery command `node --import tsx --test ci/tests/registered-studies.test.mts` from platform failed before collection:ERR_MODULE_NOT_FOUND, because tsx belongs to the API workspace.
- Correct normal CI entry `pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../ci/tests/registered-studies.test.mts` then hit sandbox EPERM opening `/var/folders/.../tsx-501/8512.pipe` before collection. Authorized local-IPC execution of that unchanged command passed5/5, captured in shared-discovery-tests.txt. No test or discovery rule was weakened.

These are software/tooling failures, not failed statistical attempts. Original study failed attempt001 remains intact in the separate archive.
