"use client";
import type { ComponentProps } from "react";
import { runAxes } from "@/lib/m8/result-kind";
import { Shell } from "./shell";
import { useWorkspace } from "./workspace-provider";

type Props = Omit<ComponentProps<typeof Shell>, "axes"> & { runId?: string; compareId?: string; modelId?: string; source?: string };

/** The shell of a page about runway runs. Its header labels follow the runs this tab holds, so a run that was cleared on reload is not called calculated. */
export function RunShell({ runId = "RUN-2291", compareId, modelId = "MDL-0007", source = "demo", ...shell }: Props) {
  const { runs } = useWorkspace();
  const held = (id?: string) => modelId === "MDL-0007" && source === "demo" ? runs.find((run) => run.id === id) : undefined;
  return <Shell {...shell} axes={runAxes(held(runId), held(compareId))} />;
}
