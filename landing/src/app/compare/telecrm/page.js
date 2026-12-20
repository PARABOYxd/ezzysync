import ComparePageView, { comparePageMetadata } from "@/components/seo/ComparePageView";
import { getVendorComparePage } from "@/content/comparePages";

/** /compare/telecrm - content lives in content/comparePages.js and content/pageDepth.js. */
const page = getVendorComparePage("telecrm");

export const metadata = comparePageMetadata(page);

export default function CompareTeleCrmPage() {
  return <ComparePageView page={page} />;
}
