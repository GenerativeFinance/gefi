import {
  Digest,
  Id,
  Revision,
  Status,
  Timestamp,
} from "@gefi/schemas/domain/common";
import { z } from "zod";
import data from "./owner-evaluation.json";

const profileSchema = z.object({
  profile: Id,
  version: Id,
  scope: z.literal("public_synthetic_reference"),
  status: Status,
  experiment_status: Status,
  proof_status: Status,
  privacy_status: Status,
  producer: z.string(),
  fixture: z.string(),
  fixture_sha256: Digest,
  baseline_id: Id,
  cost_basis: z.string(),
  horizon: z.string(),
  design: z.string(),
  protocol: z.object({
    protocol_digest: Digest,
    splits: z.object({
      train: z.array(Id),
      validation: z.array(Id),
      test: z.array(Id),
    }),
    excluded: z.array(z.object({ id: Id, reason: z.string() })),
  }),
  metrics: z.record(
    Id,
    z.object({
      unit: z.string(),
      matched: z.number().int().nonnegative(),
      denominator: z.number().int().positive(),
    }),
  ),
  observations: z
    .array(
      z.object({
        id: Id,
        information_cutoff: Timestamp,
        criteria: z.record(
          Id,
          z.object({
            matches: z.boolean(),
            expected: z.json().optional(),
            actual: z.json().optional(),
          }),
        ),
      }),
    )
    .min(1),
});

export const ownerEvaluation = z
  .object({
    source_revision: Revision,
    source_tree_sha256: Digest,
    receipt_sha256: Digest,
    python_version: z.string(),
    profiles: z.array(profileSchema).min(1),
  })
  .parse(data);

export const profileLabels: Record<string, string> = {
  "cash-owner-reference": "Exact cash flow",
  "vc-portfolio-owner-reference": "Venture portfolio",
};

export const criterionLabels: Record<string, string> = {
  "period-balances": "Period closing balances",
  "cash-crossing-and-runway-tags": "Cash crossing and runway states",
  "pending-receipt-balance": "Pending receipts",
  "complete-owner-artifact": "Complete serialized artifact",
  "exact-cash-and-nav": "Cash and net asset value",
  "position-units-and-rational-multiples": "Position units and exact multiples",
};
