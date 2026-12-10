import records from "./gfm64-research.json" with { type: "json" };

export const optionsStudies = Object.entries(records).map(([id, record]) => ({ id, title: record.title }));
type Request = string | string[] | undefined;

export function selectOptionsStudy(
  study: Request, attempt: Request, available: Partial<typeof records> = records,
) {
  if (study === undefined && attempt === undefined) return { status: "index" } as const;
  if (
    study === "combined" ||
    (Array.isArray(study) && study.includes("calibration") && study.includes("paper-hedge"))
  ) return { status: "unsupported" } as const;
  if (study !== "calibration" && study !== "paper-hedge") return { status: "unavailable" } as const;
  const record = available[study];
  if (!record || (attempt !== undefined && attempt !== record.attempt)) return { status: "unavailable" } as const;
  return { status: "recorded", id: study, record } as const;
}
