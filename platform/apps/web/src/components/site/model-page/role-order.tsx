import type { ReactElement } from "react";
import { OnThisPage } from "@/components/m8/on-this-page";
import { partAnchor, type ModelPartId } from "@/lib/site/model-page-parts";
import styles from "./role-order.module.css";

type PartEntry = Readonly<{ id: ModelPartId; title: string }>;

/**
 * The parts of a model page with their list of links. The finished parts are the children, in the order `parts`, then
 * `fixed`: the place of a child says which part it is. Its key is the id of the part, but only on the server. A browser
 * component gets most children as references without a key.
 */
export function RoleOrder({ parts, fixed, children }: {
  /** The parts whose order may change. */
  parts: readonly PartEntry[];
  /** The parts that always stand last. */
  fixed: readonly PartEntry[];
  children: readonly ReactElement[];
}) {
  return <>
    <div className={styles.list}><OnThisPage sections={[...parts, ...fixed].map(({ id, title }) => [partAnchor(id), title] as const)} /></div>
    {children}
  </>;
}
