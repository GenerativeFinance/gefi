# Verify a GeFi evidence export offline

Use the platform checkout that produced the evidence format. With the CI-pinned
Node.js 24 runtime, install the locked workspace dependencies once. From
`platform/`, verify a downloaded archive:

```sh
pnpm evidence:verify /path/to/export.tar
pnpm evidence:verify /path/to/export.tar --contents-sha256 "$APPROVED_CONTENTS_SHA256"
```

The command works with the installed workspace and local archive. The first
invocation checks the archive format and all included bytes against the enclosed
contents manifest. The second also checks that manifest's SHA-256 against an
independent digest, such as the digest in an authorized export receipt when one
is available. Use that independent source for the anchor.

The JSON result returns `anchored`, both digests, the declared bundle digest,
and each member's inclusion state. `digest_only` records describe withheld
artifacts whose bytes are absent. A valid archive establishes integrity within
the displayed scope. Execution origin, reviewer authority, and proof assurance
come from separate evidence. A customer-controlled archive can pass the same
offline checksum check as a hosted archive.

Exit status 0 means the requested verification passed. Status 1 identifies the
first damaged or missing item, or an unreadable archive. Status 2 means the
command arguments need correction.
