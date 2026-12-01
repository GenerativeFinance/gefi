# Legacy shells and migration policy

[ADR-0001](docs/architecture/ADR-0001-canonical-platform.md) is the current
architecture decision. All new product and design work targets
**`platform/apps/web`** and **`platform/apps/api`**. The API currently runs via
Node; a Workers adapter is staged, not an existing deployment path.

Root Jekyll, `/app` previews, the Cloudflare dashboard, playground and archived
React/Express implementation are requirement/content sources. Keep old hosts
and sources until accepted cutover; do not create new Jekyll product surfaces.
Necessary transitional backend/security maintenance remains allowed.

The [source URL map](docs/architecture/legacy-route-map.csv) includes all 92 root
model pages and older content/routes. Existing canonical catalogue cards do not
establish imported content, model-detail routes or feature parity. No redirects
or DNS cutover are activated by this policy. Follow the seven
[migration tasks](docs/architecture/migration-tasks.md), with accepted equivalents,
context/ID preservation and rollback before retirement.
