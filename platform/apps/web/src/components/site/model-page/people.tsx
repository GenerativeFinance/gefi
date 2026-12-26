import { MAINTAINER, measureSourceHref, ownerRoleSentence, type ModelPeople } from "@/lib/site/model-measure";
import { partAnchor, partTitle } from "@/lib/site/model-page-parts";
import styles from "./model-page.module.css";
import { PageLink, SourceLink } from "./pieces";

/** "Contributors and ratings": GeFi as the maintainer, the owner role on record, if there is one, and the plain facts that nobody is named and nothing is rated. */
export function People({ people }: { people: ModelPeople }) {
  const { roles, sentences } = people;
  return <>
    {sentences.map((sentence) => {
      const role = roles.find((item) => ownerRoleSentence(item) === sentence);
      return <p key={sentence}>{sentence === MAINTAINER ? <b>{sentence}</b> : sentence}{role && <> <SourceLink href={measureSourceHref(role)}>Read the version file</SourceLink></>}</p>;
    })}
    <p className={styles.small}>What can be checked today is the outcome of each test: <PageLink href={`#${partAnchor("tests")}`}>{partTitle("tests")}</PageLink></p>
  </>;
}
