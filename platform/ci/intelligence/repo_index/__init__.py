"""Local, commit-pinned repository intelligence (INT-06, #1630-#1634).

Standard library plus the `git` command only. Nothing here reads the working tree, calls a network service or
touches Cloudflare resources; see README.md for schemas, limits, recovery and rollback.
"""
