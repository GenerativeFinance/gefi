import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicationArticle } from "@/components/site/publication";
import { publicPageMetadata } from "@/lib/site/public-metadata";
import { STUDIES, findStudy, publicationHref, publishedRevision, standing } from "@/lib/site/publications";

type Props = { params: Promise<{ id: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => STUDIES.map(({ id }) => ({ id }));

/** The address to cite: it always shows the newest published edition, or the draft while there is none. */
async function read(props: Props) {
  const study = findStudy((await props.params).id) ?? notFound();
  return { study, revision: publishedRevision(study) ?? 1 };
}
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { study, revision } = await read(props), row = study.revisions[revision - 1]!, status = standing(study, revision);
  const page = publicPageMetadata(publicationHref(study.id), { title: status === "current" ? row.title : `${status === "draft" ? "Draft" : "Withdrawn"}: ${row.title}`, description: status === "current" ? row.summary : `This study is ${status === "draft" ? "not published" : "withdrawn"}.` });
  return status === "current" ? page : { ...page, robots: { index: false } };
}
export default async function PublicationPage(props: Props) {
  return <PublicationArticle {...await read(props)} />;
}
