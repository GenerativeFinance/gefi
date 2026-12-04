import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";

export const workspaceIdentity = z.object({
  organizationId: z.uuid(),
  userId: z.uuid(),
  roles: z.array(z.string().min(1)).min(1),
});

export const workspaceProjects = z.object({
  organizationId: z.uuid(),
  projectIds: z.array(Id),
});

export const workspaceAccess = workspaceIdentity.extend({
  projectIds: workspaceProjects.shape.projectIds,
});

export type WorkspaceAccess = z.infer<typeof workspaceAccess>;
