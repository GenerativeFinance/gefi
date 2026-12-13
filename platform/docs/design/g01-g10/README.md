# G01–G10 screen designs

Implementation specifications for the G01–G10 journeys and role screens, exported from the design canvas "GeFi — Financial models, results and privacy" (published 10 Dec 2026; summary on #94). Each file lists, per screen: route, heading, every named state with its message and primary action, field and financial definitions, chart-to-table access, keyboard and focus order, 390/320 behaviour, existing pages reused, and the board's dependencies, unresolved decisions and acceptance evidence. `data/` holds the same boards as JSON.

Rules carried from the design:

- Financial model results and privacy are the product; FZKML appears only in data sharing (G03), as one optional method beside the other eligible methods.
- Held commercial functions (trading, funding, publishing, granting access, deployment release) are decision panels, not working controls.
- Every record is a fictional fixture. Unknown values show an em dash and a reason, never 0.
- Not validated: screen readers, a 200% zoom sweep, physical devices, signed-in tenant paths.

| Board | Title | Screens | States | Gated | Spec |
|---|---|---|---|---|---|
| G01 | Access and navigation | 16 | 104 | 0 | [g01-access.md](g01-access.md) |
| G02 | Financial model discovery, result, comparison, review, report and export | 17 | 96 | 0 | [g02-results.md](g02-results.md) |
| G03 | Provider intake and sharing | 17 | 118 | 1 | [g03-provider.md](g03-provider.md) |
| G04 | Investor paper portfolio | 15 | 104 | 3 | [g04-portfolio.md](g04-portfolio.md) |
| G05 | Developer work: my models, versions, release, data coverage, training jobs, approvals, environments, monitoring and shared assignments | 14 | 142 | 1 | [g05-developer.md](g05-developer.md) |
| G06 | Regulator and reviewer workflow | 14 | 121 | 1 | [g06-regulator.md](g06-regulator.md) |
| G07 | Marketplace and provider value | 14 | 105 | 3 | [g07-marketplace.md](g07-marketplace.md) |
| G08 | Reports and collaboration | 14 | 143 | 0 | [g08-reports.md](g08-reports.md) |
| G09 | Funding and learning decisions | 14 | 97 | 5 | [g09-decisions.md](g09-decisions.md) |
| G10 | Shared components and accessible states | 14 | 90 | 1 | [g10-components.md](g10-components.md) |
| **Total** | | **149** | **1120** | **15** | |
