import ComparePageView, { comparePageMetadata } from "@/components/seo/ComparePageView";
import { getVendorComparePage } from "@/content/comparePages";

/** /compare/zoho - content lives in content/comparePages.js and content/pageDepth.js. */
const page = getVendorComparePage("zoho");

export const metadata = comparePageMetadata(page);

export default function CompareZohoPage() {
  return <ComparePageView page={page} />;
}
