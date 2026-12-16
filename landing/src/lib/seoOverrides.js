import overrides from "@/content/seoOverrides.json";

const DEFAULT_OG_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "EzzySync Travel CRM",
};

/**
 * Applies title / description overrides written by the weekly SEO job
 * (content/seoOverrides.json, keyed by path) on top of a page's own
 * metadata, and guarantees consistent Open Graph / Twitter defaults
 * (en_IN locale, siteName, and OG image) across all pages.
 *
 *   export const metadata = withSeo("/pricing", { title: ..., description: ... });
 */
export function withSeo(path, metadata) {
  const o = overrides[path];
  const title = o?.title || metadata.title;
  const description = o?.description || metadata.description;

  const openGraph = metadata.openGraph
    ? {
        siteName: "EzzySync Travel CRM",
        locale: "en_IN",
        ...metadata.openGraph,
        title,
        description,
        images: metadata.openGraph.images?.length ? metadata.openGraph.images : [DEFAULT_OG_IMAGE],
      }
    : undefined;

  const twitter = metadata.twitter
    ? {
        card: "summary_large_image",
        ...metadata.twitter,
        title,
        description,
        images: metadata.twitter.images?.length ? metadata.twitter.images : ["/opengraph-image"],
      }
    : undefined;

  return {
    ...metadata,
    title,
    description,
    ...(openGraph && { openGraph }),
    ...(twitter && { twitter }),
  };
}

/** Last date the job changed a page's title/description, for sitemap lastmod. */
export const overrideDate = (path) => overrides[path]?.updated;
