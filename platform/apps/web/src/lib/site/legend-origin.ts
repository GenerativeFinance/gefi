/**
 * The model page a reader followed a label from, for the evidence-labels page (#1280).
 *
 * Label chips are plain links, so opening one loads the evidence-labels page as a new document and the browser's
 * referrer names the model page. The site sends `strict-origin-when-cross-origin`, so a same-origin referrer keeps its
 * path. Nothing is stored. An unknown page, another site or no referrer gives null, and no way back is guessed.
 */
export type LegendModel = Readonly<{ slug: string; name: string }>;

const MODEL_PATH = /^\/explore\/models\/([a-z0-9-]+)\/?$/;

export function legendOrigin({ referrer, origin, openedAt, legendPath, models }: {
  referrer: string;
  /** This site's origin. */
  origin: string;
  /** The address this document was loaded at. In-app navigation keeps the first document's referrer, so it must be the legend. */
  openedAt: string;
  legendPath: string;
  models: readonly LegendModel[];
}): LegendModel | null {
  let from: URL;
  let opened: URL;
  try { from = new URL(referrer); opened = new URL(openedAt); } catch { return null; }
  if (from.origin !== origin || opened.origin !== origin || opened.pathname.replace(/\/$/, "") !== legendPath) return null;
  const slug = MODEL_PATH.exec(from.pathname)?.[1];
  return models.find((model) => model.slug === slug) ?? null;
}
