"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from "react";
import { ASM_0007_V4 } from "@/lib/m8/fixtures";
import {
  baselineDraft,
  draftText,
  initialRuns,
  type RunSnapshot,
} from "@/lib/m8/model-workspace";
import { metadataIdentity, type DatasetVersion } from "@/lib/m8/data-workspace";
import { draftSignature, type LocalDraft } from "@/lib/m8/module-workflows";
import type { Licence } from "@/lib/m8/demo-licence";
import { startPublication, type Publication } from "@/lib/m8/listing-publication";
import { LOCAL_RUN_MARKER } from "@/lib/m8/home-start";
import "./last-control";
type Decision = { choice: string; reason: string };
const WorkspaceContext = createContext<{
  /** Demo records survive workspace route changes; a full reload starts a new session. */
  marketplaceLicences: Readonly<Record<string, Licence>>;
  keepMarketplaceLicence: (licence: Licence) => void;
  marketplacePublication: Publication;
  setMarketplacePublication: Dispatch<SetStateAction<Publication>>;
  moduleDrafts: LocalDraft[];
  keepModuleDraft: (draft: Omit<LocalDraft, "id">) => void;
  datasets: DatasetVersion[];
  addDataset: (dataset: DatasetVersion) => void;
  runs: RunSnapshot[];
  addRun: (run: RunSnapshot) => void;
  draft: Record<string, string>;
  hasEditedAssumptions: boolean;
  setDraft: (draft: Record<string, string>) => void;
  decisions: Record<string, Decision>;
  setDecision: (runId: string, decision: Decision) => void;
  /** Typed but not yet kept review text, per run. Survives in-app navigation, not refresh. */
  reviewDrafts: Record<string, Decision>;
  setReviewDraft: (runId: string, draft: Decision) => void;
} | null>(null);
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [marketplaceLicences, setMarketplaceLicences] = useState<Record<string, Licence>>({});
  const [marketplacePublication, setMarketplacePublication] = useState(startPublication);
  const [moduleDrafts, setModuleDrafts] = useState<LocalDraft[]>([]);
  const [datasets, setDatasets] = useState<DatasetVersion[]>([]);
  const [runs, setRuns] = useState(initialRuns);
  const [draft, setDraft] = useState(baselineDraft);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, Decision>>({});
  const hasEditedAssumptions = ASM_0007_V4.some((a) => draft[a.id] !== draftText(a));
  // G01-S09: only the latest local run's ID is noted for this tab, so Home can say after a reload which run was lost.
  // Inputs and results stay in memory only.
  useEffect(() => {
    const latest = runs.filter((run) => run.origin === "local_session").at(-1);
    if (!latest) return;
    try {
      sessionStorage.setItem(LOCAL_RUN_MARKER, latest.id);
    } catch {
      // Storage refused (private mode or quota): Home then shows first use after a reload.
    }
  }, [runs]);
  useEffect(() => {
    const changed =
      moduleDrafts.length > 0 ||
      datasets.length > 0 ||
      runs.some((run) => run.origin === "local_session") ||
      Object.keys(decisions).length > 0 ||
      Object.values(reviewDrafts).some((item) => item.reason.trim() !== "") ||
      hasEditedAssumptions;
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [runs, hasEditedAssumptions, decisions, reviewDrafts, datasets, moduleDrafts]);
  return (
    <WorkspaceContext.Provider
      value={{
        marketplaceLicences,
        keepMarketplaceLicence: (licence) => setMarketplaceLicences((current) => ({ ...current, [licence.modelId]: licence })),
        marketplacePublication,
        setMarketplacePublication,
        moduleDrafts,
        keepModuleDraft: (draft) =>
          setModuleDrafts((current) =>
            current.some(
              (item) => draftSignature(item) === draftSignature(draft),
            )
              ? current
              : [
                  ...current,
                  Object.freeze({
                    ...draft,
                    id: `LOCAL-DRAFT-${current.length + 1}`,
                    payload: Object.freeze({ ...draft.payload }),
                  }),
                ],
          ),
        datasets,
        addDataset: (dataset) =>
          setDatasets((current) =>
            current.some(
              (record) =>
                metadataIdentity(record) === metadataIdentity(dataset),
            )
              ? current
              : [...current, dataset],
          ),
        runs,
        addRun: (run) =>
          setRuns((current) =>
            current.some((item) => item.signature === run.signature)
              ? current
              : [...current, run],
          ),
        draft,
        hasEditedAssumptions,
        setDraft,
        decisions,
        setDecision: (id, decision) =>
          setDecisions((current) => ({ ...current, [id]: decision })),
        reviewDrafts,
        setReviewDraft: (id, item) =>
          setReviewDrafts((current) => ({ ...current, [id]: item })),
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("WorkspaceProvider required");
  return context;
}
