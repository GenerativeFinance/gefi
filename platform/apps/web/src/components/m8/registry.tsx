"use client";
import { FieldsFollowPage } from "@/components/fields-follow-page";
import Link from "next/link";
import Form from "next/form";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  demoResearchAvailability,
  readRegistry,
  MODELS,
  type RegistryQuery,
} from "@/lib/m8/model-workspace";
import { CALCULATOR_SLUG, RESULTS_LINK, resultsHref } from "@/lib/m8/model-results";
import reflow from "./g09-board.module.css";
import styles from "./model-tables.module.css";
import { ResultKindLabel } from "./result-kind-label";
import { StatePanel } from "./state-panel";
export function Registry({
  query,
  source,
}: {
  query: RegistryQuery;
  source: string;
}) {
  const router=useRouter();
  useEffect(()=>{if(document.activeElement!==input.current)setSearch(query.q??"");},[query.q]);
  const result = readRegistry(source, query);
  const [search, setSearch] = useState(query.q ?? "");
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="col" aria-label="Model registry records">
      <Form noValidate action="/models" className="row">
        <input type="hidden" name="source" value={source} />
        <label className="col sm">
          Search models
          <input
            ref={input}
            type="search"
            className="btn"
            name="q"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {search && (
          <button
            className="btn"
            type="button"
            onClick={() => {
              setSearch("");
              input.current?.focus();
                router.push("/models?"+new URLSearchParams({source,class:query.class??"",project:query.project??"",sort:query.sort??"id"}).toString());
            }}
          >
            Clear model search
          </button>
        )}
        <label className="col sm">
          Model class
          <select className="btn" name="class" defaultValue={query.class ?? ""}>
            <option value="">All classes</option>
            {[
              "deterministic",
              "predictive",
              "generative",
              "grounded_narrative",
            ].map((value) => (
              <option key={value} value={value}>
                {value.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="col sm">
          Project
          <select
            className="btn"
            name="project"
            defaultValue={query.project ?? ""}
          >
            <option value="">All demo projects</option>
            {["PRJ-014", "PRJ-011", "PRJ-016"].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="col sm">
          Sort
          <select className="btn" name="sort" defaultValue={query.sort ?? "id"}>
            <option value="id">Model ID</option>
            <option value="name">Name</option>
          </select>
        </label>
        <button className="btn" type="submit">
          Apply filters
        </button>
        <Link className="btn" href="/models?source=demo">
          Reset filters
        </Link>
        <FieldsFollowPage values={{ class: query.class ?? "", project: query.project ?? "", sort: query.sort ?? "id" }} />
      </Form>
      <p className="sm mu">Applied search: {query.q || "all models"}. Choose Apply filters to commit typed changes; clearing applies immediately.</p>
      {result.kind === "unavailable" ? (
        <StatePanel
          title="Persisted registry unavailable"
          tone="warning"
          action={{
            href: "/models?source=demo",
            label: "Choose demo fixtures explicitly",
          }}
        >
          {result.reason}
        </StatePanel>
      ) : (
        <>
          <p role="status" className="sm mu">
            {result.items.length} of {MODELS.length} demo models · across the
            selected project scope
          </p>
          {!result.items.length ? (
            <StatePanel
              title="No matching demo models"
              action={{ href: "/models?source=demo", label: "Reset filters" }}
            >
              Try another name, owner, class or project. This is an empty filter
              result, not a service failure.
            </StatePanel>
          ) : (
            <div
              className="tw"
              tabIndex={0}
              role="region"
              aria-label="Demo model records"
            >
              <table className={`tbl ${styles.names} ${reflow.stack}`}>
                <caption>
                  Typed demo registry · lifecycle, review and execution remain
                  separate
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Model / owner</th>
                    <th scope="col">Project / class</th>
                    <th scope="col">Version</th>
                    <th scope="col">Lifecycle</th>
                    <th scope="col">Review</th>
                    <th scope="col">Execution capability</th>
                    <th scope="col">Next action</th>
                    <th scope="col">Results link opens</th>
                    <th scope="col">Result kind</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((model) => (
                    <tr key={model.id}>
                      <th scope="row">
                        {model.name}
                        <div className="mono sm mu">
                          {model.id} · {model.owner}
                        </div>
                      </th>
                      <td data-label="Project / class">
                        {model.project}
                        <div>{model.modelClass.replaceAll("_", " ")}</div>
                      </td>
                      <td data-label="Version">v{model.version}</td>
                      <td data-label="Lifecycle">{model.lifecycle} · fixture</td>
                      <td data-label="Review">{model.review.replaceAll("_", " ")} · fixture</td>
                      <td data-label="Execution capability">
                        <div className="b">{demoResearchAvailability(model.capability)}</div>
                        {model.reason}
                      </td>
                      <td data-label="Next action">
                        <Link
                          className="btn s"
                          href={`/models/builder?model=${model.id}&source=demo`}
                        >
                          {model.capability === "local_fixture" ? "Open model" : "Inspect model availability"}
                        </Link>
                      </td>
                      {model.id === "MDL-0007" && model.capability === "local_fixture" ? <>
                        <td className={styles.results} data-label="Results link opens">
                          <div>{RESULTS_LINK.calculator.opens}</div>
                          <Link className="btn s" href={resultsHref(CALCULATOR_SLUG)} aria-label={`Open results for ${model.name}`}>
                            Open results
                          </Link>
                        </td>
                        <td data-label="Result kind"><span className="row"><ResultKindLabel kind="demo_fixture" /> or <ResultKindLabel kind="browser_local" /></span></td>
                      </> : <>
                        <td className={styles.results} data-label="Results link opens">{model.name} is unavailable — this model cannot be calculated in the demo workspace. The cash-flow model is not opened in its place.</td>
                        <td data-label="Result kind">None</td>
                      </>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
