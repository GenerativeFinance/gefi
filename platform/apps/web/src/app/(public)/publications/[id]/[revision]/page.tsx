import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicationArticle } from "@/components/site/publication";
import { publicPageMetadata } from "@/lib/site/public-metadata";
import { STANDING_TEXT, STUDIES, findStudy, publicationHref, standing } from "@/lib/site/publications";

type Props = { params: Promise<{ id: string; revision: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => STUDIES.flatMap(({ id, revisions }) => revisions.map((row) => ({ id, revision: String(row.revision) })));

async function read(props: Props) {
  const { id, revision } = await props.params, study = findStudy(id) ?? notFound(), row = study.revisions.find((item) => String(item.revision) === revision) ?? notFound();
  return { study, revision: row.revision };
}
/** One edition, kept for old citations. Search engines are sent to the study's main address. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { study, revision } = await read(props);
  return { ...publicPageMetadata(publicationHref(study.id), { title: `Revision ${revision}: ${study.revisions[revision - 1]!.title}`, description: `Status: ${STANDING_TEXT[standing(study, revision)]}.` }), robots: { index: false } };
}
export default async function PublicationRevisionPage(props: Props) {
  return <PublicationArticle {...await read(props)} />;
}
