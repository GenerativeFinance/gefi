# Retained execution observations

- Initial projection construction refused a structural comparison because JSON.stringify compared differently ordered keys in decoded artifact/projection objects. Fixed with Node isDeepStrictEqual, preserving all archived bytes and arithmetic. This was display-tool construction, not a model result.
- Initial focused run passed6/7 with one ENOENT in the kernel-identity test: its relative path climbed one directory too far. A preceding edit command used the wrong working-directory-relative path. The source path was corrected;7/7 pass. Original focused failure log retained. No assertion or pin was relaxed.
- Dependency installation in the network-restricted sandbox could not resolve registry.npmjs.org and was stopped; the authorized frozen-lockfile install passed using pnpm10.33.3.
- Initial production build could not fetch existing Google Fonts in the network-restricted sandbox; the authorized network build passed. Font/dependency definitions and locks unchanged.
- Initial browser pass at3afaace9 passed all three widths. One bounded visual/copy refinement separated standardized surprise from declared scale, strengthened the heading and explained narrow-screen table scrolling. Finalcde450d1 passed with actual ArrowRight horizontal scrolling as well. Mobile final screenshots retain the tested table-scroll position.

No numerical study was scored, retried or promoted. #389/#411 historical evidence and #865/#915 candidate outcomes remain unchanged.
