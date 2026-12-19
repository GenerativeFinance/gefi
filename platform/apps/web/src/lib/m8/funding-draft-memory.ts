/**
 * G09-S04 draft pledges, kept in this tab's JavaScript memory only. Never written to
 * localStorage or sessionStorage, never sent; a refresh clears them. A draft pledge
 * changes no total: it is not a recorded pledge.
 */
export type DraftPledge = Readonly<{ id: string; sponsor: string; cents: number; agreement: "draft" | "none"; to: string }>;

let drafts: DraftPledge[] = [];
const listeners = new Set<() => void>();

export function draftPledges(): readonly DraftPledge[] {
  return drafts;
}

export function keepDraftPledge(pledge: Omit<DraftPledge, "id">): DraftPledge {
  const same = drafts.find((d) => d.sponsor === pledge.sponsor && d.cents === pledge.cents && d.agreement === pledge.agreement && d.to === pledge.to);
  if (same) return same;
  const kept = Object.freeze({ ...pledge, id: `DRAFT-PLEDGE-${drafts.length + 1}` });
  drafts = [...drafts, kept];
  listeners.forEach((l) => l());
  return kept;
}

export function subscribeDraftPledges(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
