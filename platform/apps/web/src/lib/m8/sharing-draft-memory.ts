// G03-S10 → G03-S11: the draft grant and its review record are held in this module's memory only. They survive moving
// between pages inside GeFi in this tab and are gone on a reload, a new tab or closing the tab. Nothing is written to
// browser storage, so nothing about the grant outlives the visit. The free-text note is never kept (storableDraft).
import type { StoredGrantDraft } from "./sharing-grant.ts";

export type ReviewedDraft = { fingerprint: string; draft: StoredGrantDraft | null; confirmed: boolean };

let grantDraft: StoredGrantDraft | null = null;
let reviewed: ReviewedDraft | null = null;

const copy = <T>(value: T): T => (value === null ? value : structuredClone(value));

export function keptGrantDraft(): StoredGrantDraft | null { return copy(grantDraft); }
export function keepGrantDraft(draft: StoredGrantDraft): void { grantDraft = copy(draft); }
export function keptReview(): ReviewedDraft | null { return copy(reviewed); }
export function keepReview(value: ReviewedDraft): void { reviewed = copy(value); }
/** For tests: start from an empty memory, as a reload does. */
export function forgetSharingDrafts(): void { grantDraft = null; reviewed = null; }
