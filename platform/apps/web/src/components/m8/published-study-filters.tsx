"use client";
import { FieldsFollowPage } from "@/components/fields-follow-page";
import { createContext, useContext, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  filterStudies, searchParamsRecord,
  type PublishedStudySummary, type StudyFilterName, type StudyFilterOptions,
} from "@/lib/m8/published-study-filter";

// The published-study filters change only the URL's query, in the browser, with the History API (which Next.js keeps in
// step with useSearchParams). A router navigation would re-request and re-render this whole page for every filter or
// run change; on this page's large streamed payload such same-route transitions can stall without ever committing.
// Without JavaScript the form still submits as an ordinary GET to the same address.

const path = "/evaluation/evidence";
const filterLabels: Record<StudyFilterName, string> = { family: "Model family", outcome: "Recorded outcome", period: "Forecast origin year" };
const filterNames = Object.keys(filterLabels) as StudyFilterName[];

type Selection = ReturnType<typeof filterStudies>;
const SelectionContext = createContext<Selection | null>(null);

function useSelection() {
  const selection = useContext(SelectionContext);
  if (!selection) throw new Error("Published study filters need PublishedStudySelection");
  return selection;
}

/** Applies the URL's published-study filters to the recorded studies for everything inside it. */
export function PublishedStudySelection({ studies, options, children }: {
  studies: readonly PublishedStudySummary[]; options: StudyFilterOptions; children: ReactNode;
}) {
  const search = useSearchParams();
  const selection = filterStudies(studies, options, searchParamsRecord(new URLSearchParams(search.toString())));
  return <SelectionContext.Provider value={selection}>{children}</SelectionContext.Provider>;
}

/** Renders a published study only while the current filters include it. */
export function PublishedStudy({ id, children }: { id: string; children: ReactNode }) {
  return useSelection().matches.some((study) => study.id === id) ? children : null;
}

const plainClick = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** The filter form, the count of shown studies and the empty-result message. */
export function PublishedStudyFilters({ options }: { options: StudyFilterOptions }) {
  const { filters, invalid, matches, total } = useSelection();
  const run = useSearchParams().get("run");
  const reset = run ? `${path}?${new URLSearchParams({ run })}` : path;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) query.append(name, String(value));
    window.history.pushState(null, "", `${path}?${query}`);
  }
  function clear(event: MouseEvent<HTMLAnchorElement>) {
    if (!plainClick(event)) return;
    event.preventDefault();
    window.history.pushState(null, "", reset);
  }

  return (
    <>
      <form action={path} method="get" onSubmit={apply} className="card col" aria-label="Filter published studies">
        {run && <input type="hidden" name="run" value={run} />}
        <div className="row" style={{ flexWrap: "wrap", alignItems: "end", gap: 10 }}>
          {filterNames.map((name) => (
            <label className="col sm" key={name}>
              {filterLabels[name]}
              <select className="btn" name={name} defaultValue={filters[name]}>
                <option value="">Any</option>
                {options[name].map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          ))}
          <button className="btn p" type="submit">Apply filters</button>
          <a className="btn" href={reset} onClick={clear}>Clear filters</a>
          <FieldsFollowPage values={filters} />
        </div>
        <p className="xs mu">Year matches any recorded forecast origin. Studies without dated origins have their own option.</p>
      </form>

      {invalid && <p className="sm">Unrecognized or repeated filter values were ignored.</p>}
      <p role="status" className="sm">Showing {matches.length} of {total} published studies</p>
      {!matches.length && <p className="sm">No published studies match these filters. Change or clear a filter to see more.</p>}
    </>
  );
}
