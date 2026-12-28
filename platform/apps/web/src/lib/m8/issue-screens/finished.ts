// #1513: the issues whose finished screen is in the app, with the design notes from each board. An issue without an
// entry here still shows its first reference from issue-designs.json.
import s1 from "./notes-s1.json";
import s2 from "./notes-s2.json";
import s3 from "./notes-s3.json";
import s4 from "./notes-s4.json";
import s5 from "./notes-s5.json";
import s6 from "./notes-s6.json";
import s7 from "./notes-s7.json";
import s8 from "./notes-s8.json";
import s9 from "./notes-s9.json";

export interface ScreenNote { title: string; paragraphs: string[]; items: string[]; ordered: boolean }
export interface FinishedDesign { n: number; title: string; line: string; notes: ScreenNote[] }

/** By roadmap section, in the order of ISSUE_SECTIONS. */
export const FINISHED_BY_SECTION: readonly (readonly FinishedDesign[])[] = [s1, s2, s3, s4, s5, s6, s7, s8, s9];

export function finishedDesign(n: number): FinishedDesign | null {
  return FINISHED_BY_SECTION.flat().find((d) => d.n === n) ?? null;
}
