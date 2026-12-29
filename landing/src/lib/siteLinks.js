import { featurePages, solutionPages } from "@/content/seoPages";
import { comparePages } from "@/content/comparePages";
import { getAllPosts, getPost } from "@/lib/blog";
import internalLinks from "@/content/internalLinks.json";
import { getTemplate } from "@/content/templates";

export const SITE_URL = "https://www.ezzysync.com";

/** Human label for any internal path, used wherever we render a link list. */
const staticLabels = {
  "/": "Home",
  "/features": "All features",
  "/integrations": "Integrations",
  "/solutions": "Who it's for",
  "/templates": "Free templates",
  "/pricing": "Pricing",
  "/free-itinerary-builder": "Free itinerary builder",
  "/compare/zoho": "EzzySync vs Zoho CRM",
  "/compare/telecrm": "EzzySync vs TeleCRM",
  "/blog": "Blog",
  "/about": "About",
  "/contact": "Contact sales",
};

export function linkLabel(path) {
  if (staticLabels[path]) return staticLabels[path];
  const [, section, slug] = path.split("/");
  if (section === "features") return featurePages.find((p) => p.slug === slug)?.label;
  if (section === "solutions") {
    // Lower-case only the first letter, so acronyms survive ("For tour operators & DMCs").
    const label = solutionPages.find((p) => p.slug === slug)?.label || "";
    return `For ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  }
  if (section === "blog") return getPost(slug)?.title;
  if (section === "templates") return getTemplate(slug)?.label;
  if (section === "compare") return comparePages.find((p) => p.slug === slug)?.label;
  return undefined;
}

/**
 * Keyword -> page map (content/internalLinks.json). Blog posts link to the
 * pages whose phrases they mention; markdown posts also get inline links.
 * The weekly SEO job adds entries for keywords that are close to page 1.
 */
export const keywordLinks = [...internalLinks].sort((a, b) => b.phrase.length - a.phrase.length);

/** Product pages relevant to a piece of text, most specific match first. */
export function pagesForText(text, limit = 3) {
  const haystack = text.toLowerCase();
  const out = [];
  for (const { phrase, href } of keywordLinks) {
    if (haystack.includes(phrase) && !out.includes(href)) out.push(href);
    if (out.length === limit) break;
  }
  return out;
}

const topicsOf = (p) => new Set(pagesForText(`${p.title} ${p.metaDescription} ${p.keyword || ""}`, 6));

/**
 * Posts to show under a post: first the ones that share most product topics
 * with it, then the next ones in the list, going round to the start. The
 * second half guarantees every post is linked from others; taking the newest
 * four each time left older posts with a single incoming link.
 */
export function getRelatedPosts(slug, limit = 4) {
  const posts = getAllPosts();
  const at = posts.findIndex((p) => p.slug === slug);
  if (at === -1) return posts.slice(0, limit);
  const mine = topicsOf(posts[at]);
  const following = [...posts.slice(at + 1), ...posts.slice(0, at)];
  const shared = (p) => [...topicsOf(p)].filter((t) => mine.has(t)).length;
  const onTopic = [...following].sort((a, b) => shared(b) - shared(a)).slice(0, Math.floor(limit / 2));
  return [...onTopic, ...following.filter((p) => !onTopic.includes(p))].slice(0, limit);
}
