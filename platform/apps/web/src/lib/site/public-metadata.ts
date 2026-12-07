import type { Metadata } from "next";

/** Public URLs use the registered production origin, including in previews.
 * Accept only canonical pathname segments, never request hosts or query data.
 */
export function publicPageMetadata(
  pathname: string,
  page: { title: string; description?: string },
): Metadata {
  if (!/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/.test(pathname)) {
    throw new Error("Public metadata requires a canonical pathname");
  }
  const origin = new URL("https://gefi.io");
  const canonical = new URL(pathname, origin).href;
  return {
    ...page,
    metadataBase: origin,
    alternates: { canonical },
    openGraph: {
      ...page,
      url: canonical,
      siteName: "GeFi",
      type: "website",
    },
  };
}
