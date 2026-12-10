import { canonical } from "@gefi/schemas/domain/common";
import {
  attemptsResponse, DocumentError, documentCall, verifyDocument,
  type DocumentAttempt, type DocumentFact, type DocumentProjection, type VerifiedDocument,
} from "./grounded-document";

type MemoFact = { fact: DocumentFact; source: DocumentProjection["sources"][number] };
const memo = "ic-credit-memo-generator";

function claims(document: DocumentProjection) {
  const sources = new Map(document.sources.map(source => [source.sourceId, source]));
  const rows = new Map<string, MemoFact>();
  for (const fact of document.draft.facts) {
    const source = sources.get(fact.citation.sourceId);
    if (!source) throw new DocumentError(502, "document_citation_mismatch");
    const key = canonical([source.sourceId, fact.id]);
    if (rows.has(key)) throw new DocumentError(502, "ambiguous_memo_claim");
    rows.set(key, { fact, source });
  }
  return rows;
}

export function compareMemoRevisions(before: VerifiedDocument, after: VerifiedDocument, attempts: DocumentAttempt[]) {
  const previous = before.data, current = after.data;
  const { projectId, modelId, period } = current.context;
  const inScope = (context: DocumentProjection["context"]) =>
    context.projectId === projectId && context.modelId === modelId && canonical(context.period) === canonical(period);
  const earlierAttempt = attempts.find(row => row.id === previous.attemptId);
  const latestAttempt = attempts.find(row => row.id === current.attemptId);
  const related = current.parentDraftId === previous.id ||
    (latestAttempt && earlierAttempt && latestAttempt.parentAttemptId === earlierAttempt.id && earlierAttempt.capability === memo &&
      latestAttempt.capability === memo && inScope(earlierAttempt.input.context) && inScope(latestAttempt.input.context));
  if (previous.capability !== memo || current.capability !== memo || previous.id === current.id ||
    !inScope(previous.context) || !related) throw new DocumentError(400, "memo_revision_pair_mismatch");

  const beforeClaims = claims(previous), afterClaims = claims(current);
  const keys = new Set([...beforeClaims.keys(), ...afterClaims.keys()]);
  return [...keys].flatMap(key => {
    const earlier = beforeClaims.get(key), later = afterClaims.get(key);
    if (canonical(earlier?.fact ?? null) === canonical(later?.fact ?? null)) return [];
    return [{ key, earlier, later }];
  });
}

export type MemoRevisionPair = { before: VerifiedDocument; after: VerifiedDocument; changes: ReturnType<typeof compareMemoRevisions> };

export async function readMemoComparison(current: VerifiedDocument, beforeId: string, organizationId: string, signal: AbortSignal) {
  const { projectId } = current.data.context;
  const read = async (id: string) =>
    verifyDocument(await documentCall("drafts/" + encodeURIComponent(id), signal), { id, projectId, organizationId });

  // Revalidate the open revision first. Callers clear the current view if it fails.
  const after = await read(current.data.id);
  if (after.data.digest !== current.data.digest) throw new DocumentError(409, "stale_source_citation");
  return {
    after,
    async readEarlier(): Promise<MemoRevisionPair> {
      const before = await read(beforeId);
      const attempts = after.data.parentDraftId === before.data.id ? [] : attemptsResponse.parse(
        await documentCall("attempts?projectId=" + encodeURIComponent(projectId), signal),
      );
      return { before, after, changes: compareMemoRevisions(before, after, attempts) };
    },
  };
}
