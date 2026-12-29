// Text for /admin about what administration the service has today and what it does not (#1517, #1518, #1576).
// Kept here so a test can hold it to the merged routes and to the rule that it shows no amount and no control.
// Route names are written as "GET /v1/members": /admin itself calls none of them, and links to the page that does.

export type ServiceAbility = { action: string; routes: readonly string[]; limit: string; page: { href: string; label: string } };
const PEOPLE = { href: "/workspace/access/people", label: "People in your organisation" }, PROJECTS = { href: "/workspace/access", label: "Your projects" }, ACCESS = { href: "/admin/access", label: "Access changes and reviews" };

/** Routes on main in apps/api/src/member-routes.ts, project-grant-routes.ts and browser-sessions.ts; owner or admin only. */
export const ADMIN_SERVICE_ABILITIES: readonly ServiceAbility[] = [
  { action: "List the organisation's members", routes: ["GET /v1/members"], limit: "Members of your own organisation only.", page: PEOPLE },
  { action: "Change a member's role", routes: ["PUT /v1/members/{userId}"],
    limit: "Only an owner can make someone an owner or change an owner's role. Refused when it would leave the organisation without an owner.", page: PEOPLE },
  { action: "Remove a member", routes: ["POST /v1/members/{userId}/removal"],
    limit: "Also ends that person's sessions and project grants. Only an owner can remove an owner. Refused for the last owner.", page: PEOPLE },
  { action: "List, create and revoke invitations", routes: ["GET /v1/invitations", "POST /v1/invitations", "POST /v1/invitations/{invitationId}/revocations"],
    limit: "The service sends no email. The person who creates an invitation passes the link on. Only an owner can invite an owner.", page: PEOPLE },
  { action: "End another member's browser sessions", routes: ["POST /v1/users/{userId}/browser-sessions/revocations"],
    limit: "Members of your own organisation only.", page: PEOPLE },
  { action: "List, give, change and revoke project grants", routes: ["GET /v1/projects/{projectId}/grants", "PUT /v1/projects/{projectId}/grants/{userId}", "POST /v1/projects/{projectId}/grants/{userId}/revocations"],
    limit: "Only on a project you administer, never more than your own grant, and refused when it would leave the project without an administrator.", page: PROJECTS },
  { action: "Show what a change of someone's access ends, then make it and keep a receipt", routes: ["POST /v1/access-changes/trials", "POST /v1/access-changes", "GET /v1/access-changes"],
    limit: "Covers a role change, a removal and ending one project's access. If the access changed after the look, the change is refused.", page: ACCESS },
  { action: "Ask for temporary access to a project, and decide as the second person", routes: ["GET /v1/access-elevations", "POST /v1/access-elevations", "POST /v1/access-elevations/{elevationId}/decisions", "POST /v1/access-elevations/{elevationId}/end"],
    limit: "At most 24 hours. Nobody can approve their own request.", page: ACCESS },
  { action: "Review who has access, and record it", routes: ["POST /v1/access-reviews"], limit: "Reads and records only. It changes no access.", page: ACCESS },
];

export const ADMIN_SERVICE_ABILITIES_NOTE =
  "The service accepts these requests from an owner or an admin of the organisation, and only where it runs with signed-in identities. A demo service without sign-in refuses them. This page sends none of them. The link after each one opens the page that does, where the service checks your role again.";

export type NoService = { action: string; reason: string };
export const ADMIN_NO_SERVICE: readonly NoService[] = [
  { action: "Approval of a role change, removal or ordinary grant by a second person", reason: "Only temporary project access asks a second person. Any other change by one owner or admin takes effect at once." },
  { action: "Connecting an organisation directory, or mapping its groups to roles", reason: "Nothing for it exists in the service." },
  { action: "Deleting an account or an organisation's records", reason: "No service route deletes them. Removing a member ends access and keeps the records." },
  { action: "Placing or releasing a legal hold", reason: "No service route places or releases a hold." },
  { action: "An exit package of the organisation's records", reason: "Its code is not merged, so there is nothing to request or download." },
  { action: "Creating a credential or sending a notice from this page", reason: "This page creates no credential and sends no notice or email." },
];

/** #1576: the budget view of the design has nothing to read. No amount, bar or control belongs here. */
export const ADMIN_BUDGET_NOTE: readonly string[] = [
  "Budget, allowance, reservations and a usage statement are not available on this page. The service can store a spending limit that an owner or an admin sets, but no page sets one and no job uses it yet.",
  "Code for a quote, a spending cap and a cost calculation exists and is tested with invented prices only. The service refuses every quote until a price list is configured, and it charges nobody.",
  "Billing and subscriptions are held.",
];
export const ADMIN_BUDGET_LINK = { href: "/marketplace/billing", label: "Read why billing is held" } as const;

export const ADMIN_BUDGET_RULES_INTRO =
  "Two rules were decided by the owner on 25 Dec 2026. They are recorded decisions only: GeFi calculates neither of them today, and counsel has not reviewed them.";
export const ADMIN_BUDGET_RULES: readonly string[] = [
  "A failed or cancelled run uses the budget for its measured compute up to the stop, and the rest of the reservation is released.",
  "The cost per result is the total cost, with failed and cancelled runs, divided by the results that finished successfully.",
];
export const ADMIN_BUDGET_RULES_LIMIT =
  "The first rule says what counts against a budget. What a customer pays after a cancellation is a separate decision that is still open.";
