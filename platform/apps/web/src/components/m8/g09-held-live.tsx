"use client";
import { useState } from "react";
import { pathProgress } from "@/lib/m8/learning-paths";
import { BoardTiles } from "./g09-board";
import { LearningCommunity } from "./learning-community";
import { useWorkspace } from "./workspace-provider";

/**
 * G09-S13 "Your read marks": the session-only marks this tab really holds, counted over the learning paths.
 * Never a fixed example figure: on a fresh tab it reads 0 of 5.
 */
export function SessionReadMarks() {
  const { moduleDrafts } = useWorkspace();
  const p = pathProgress(moduleDrafts.filter((d) => d.kind === "learning").map((d) => d.scope));
  return <span data-testid="certs-read-marks">{p.marked} of {p.total} steps · this session only · not a completion</span>;
}

/** G09-S14 on /community/groups: the summary tiles with the real number of report drafts kept in page memory. */
export function CommunityGroupsBody({ tiles, label }: { tiles: [string, string][]; label: string }) {
  const [drafts, setDrafts] = useState(0);
  const shown = tiles.map(([k, v]): [string, string] => (k === "Report drafts" ? [k, `${drafts} · kept in page memory only`] : [k, v]));
  return (
    <>
      <BoardTiles tiles={shown} label={label} />
      <LearningCommunity title="Sample discussion prompts" groupsLink={false} onDraftCount={setDrafts} />
    </>
  );
}
