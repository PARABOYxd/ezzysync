import { notFound } from "next/navigation";
import ComparePageView, { comparePageMetadata } from "@/components/seo/ComparePageView";
import { comparePages, getComparePage } from "@/content/comparePages";

/** /compare/excel, /compare/generic-crm - see content/comparePages.js. */
export const dynamicParams = false;

export function generateStaticParams() {
  return comparePages.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const page = getComparePage(slug);
  return page ? comparePageMetadata(page) : {};
}

export default async function ComparePage({ params }) {
  const { slug } = await params;
  const page = getComparePage(slug);
  if (!page) notFound();
  return <ComparePageView page={page} />;
}
