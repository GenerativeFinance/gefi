"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LEARNING_DOCS, PUBLISHED_METHODS, searchLearningDocs, searchPublishedMethods, searchTerms } from "@/lib/m8/learning-content";
import { RESOURCE_GUIDES, searchResourceGuides } from "@/lib/site/resource-guides";
import { ReferencePathStep } from "./learning-paths";

// The public site's compact .st badges remain loaded after client navigation.
// Learning notices are prose, including at desktop/tablet widths.
const noticeStyle = { whiteSpace: "normal", overflowWrap: "anywhere" } as const;

function useBrowserOffline() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update(); window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return offline;
}

function LearningDiagram({ offline }: { offline: boolean }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const caption = useRef<HTMLElement>(null);
  return <figure className="col" style={{ margin: 0 }}>
    {failed ? <><p className="st sm" style={noticeStyle} role="status">Diagram unavailable. Text equivalent: opening cash plus inflows minus outflows equals closing cash, which becomes the next period&apos;s opening cash.</p><button type="button" className="btn" disabled={offline} onClick={() => { setAttempt(n => n + 1); setFailed(false); }}>Retry diagram{offline ? " after reconnecting" : ""}</button></>
      // The caption is always available, including when an image cannot be retrieved.
      // eslint-disable-next-line @next/next/no-img-element
      : <img src={`/learning/runway-flow.svg${attempt ? `?retry=${attempt}` : ""}`} width={720} height={160} style={{ width: "100%", height: "auto" }} alt="Opening cash and net cash flow feed closing cash, which opens the next period." onError={() => setFailed(true)} onLoad={() => { if (attempt) caption.current?.focus(); }} />}
    <figcaption ref={caption} tabIndex={-1} className="xs mu">Text equivalent: opening cash + inflows − outflows = closing cash. Carry that balance into the next period. All amounts must share the same currency and period convention.</figcaption>
  </figure>;
}

export function LearningLibrary({ documentId }: { documentId?: string }) {
  const offline = useBrowserOffline();
  const initial = LEARNING_DOCS.find(doc => doc.id === documentId);
  const [selected, setSelected] = useState(initial?.id ?? LEARNING_DOCS[0].id);
  const [query, setQuery] = useState("");
  const [moveFocus, setMoveFocus] = useState(false);
  const search = useRef<HTMLInputElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const doc = LEARNING_DOCS.find(item => item.id === selected)!;
  const matches = searchLearningDocs(query);
  const outside = !matches.some(item => item.id === selected);
  useEffect(() => { setSelected(LEARNING_DOCS.find(item => item.id === documentId)?.id ?? LEARNING_DOCS[0].id); }, [documentId]);
  useEffect(() => { if (moveFocus) { heading.current?.focus(); setMoveFocus(false); } }, [selected, moveFocus]);
  function clear() { setQuery(""); search.current?.focus(); }
  return <section className="col" aria-labelledby="learning-reference-heading">
    <h2 id="learning-reference-heading" className="b">Documentation and reference</h2>
    <p className="sm mu">Read supported behavior, input conventions, errors and limits. These references explain the current interfaces; they do not grant access or imply an action has run.</p>
    {offline && <p className="st warn sm" style={noticeStyle} role="status">Your browser reports offline. Loaded reference text and search still work; related-page actions are withheld until you reconnect. Being online later does not itself establish current service access.</p>}
    {documentId && !initial && <p className="st warn sm" style={noticeStyle} role="alert">Reference “{documentId}” was not found. The default runway reference is shown explicitly; choose a published reference below.</p>}
    <label className="col sm">Search documentation<input ref={search} className="btn" type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <p className="sm" role="status">{matches.length} of {LEARNING_DOCS.length} references</p>
    {query && <button className="btn" type="button" onClick={clear}>Clear documentation search</button>}
    <div className="g2" style={{ alignItems: "start" }}>
      <nav className="col" aria-label="Documentation results">
        {matches.length ? matches.map(item => <button className="btn wrap" style={{ textAlign: "left", justifyContent: "flex-start" }} key={item.id} type="button" aria-pressed={item.id === selected} onClick={() => { setSelected(item.id); setMoveFocus(true); }}>{item.title} · {item.role}</button>)
          : <p className="st sm" style={noticeStyle}>No matching documentation. Try cash, rights, proof or release, or clear the search. The currently open reference is identified separately.</p>}
      </nav>
      <article className="card col" aria-labelledby="open-reference-heading" style={{ minWidth: 0 }}>
        {outside && <p className="st warn sm" style={noticeStyle}>Open reference outside these search results. Clear search to put it back in the results; its content has not changed.</p>}
        <h3 className="b" id="open-reference-heading" tabIndex={-1} ref={heading}>{doc.title}</h3>
        <p className="sm"><b>Applies to:</b> {doc.contract}</p>
        <p className="xs mu">{doc.scope}</p>
        <ReferencePathStep docId={doc.id} />
        {doc.paragraphs.map(p => <p className="sm" key={p}>{p}</p>)}
        {doc.id === "runway" && <LearningDiagram offline={offline} />}
        <h4 className="sm b">Worked convention / interface reference</h4>
        <pre className="xs" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxWidth: "100%" }}>{doc.example}</pre>
        <h4 className="sm b">Errors and recovery</h4><ul className="sm">{doc.errors.map(error => <li key={error}>{error}</li>)}</ul>
        <h4 className="sm b">Limits</h4><ul className="sm">{doc.limitations.map(limit => <li key={limit}>{limit}</li>)}</ul>
        <nav className="col sm" aria-label="Related learning actions">{doc.related.map(link => offline ? <span key={link.href}>{link.label} · unavailable while offline</span> : <Link key={link.href} href={link.href}>{link.label}</Link>)}</nav>
      </article>
    </div>
  </section>;
}

export function ResourcesSearch() {
  const offline = useBrowserOffline();
  const [text, setText] = useState("");
  const query = searchTerms(text).join(" ");
  const search = useRef<HTMLInputElement>(null);
  const references = searchLearningDocs(query);
  const guides = searchResourceGuides(query);
  const methods = searchPublishedMethods(query);
  const articles = [
    ...guides.map(guide => ({ href: `/resources/guides/${guide.slug}`, title: guide.title, kind: guide.kind, appliesTo: guide.appliesTo })),
    ...methods,
  ];
  const total = references.length + articles.length;
  return <section className="wrap" aria-labelledby="reference-search-heading" style={{ marginTop: 24, marginBottom: 32 }}>
    <h2 id="reference-search-heading" className="h3">Search published resources</h2>
    <p className="sm mu">{RESOURCE_GUIDES.length} published finance guides, {PUBLISHED_METHODS.length} methods and {LEARNING_DOCS.length} engineering references are searchable. A published method does not mean its model can be run. Draft and in-preparation articles are excluded.</p>
    {offline && <p role="status">Your browser reports offline. Search the loaded index now; reconnect to open another page.</p>}
    <label className="sm" style={{ display: "grid", gap: 8 }}>Search guides, methods and references
      <input ref={search} type="search" className="btn" style={{ minWidth: 0, width: "100%", boxSizing: "border-box", textAlign: "left" }} value={text} onChange={e => setText(e.target.value)} />
    </label>
    <p className="sm" role="status">{total} published resource{total === 1 ? "" : "s"} found</p>
    {text && <button className="btn" onClick={() => { setText(""); search.current?.focus(); }} type="button">Clear resource search</button>}
    {total ? <div className="g2" style={{ marginTop: 18, alignItems: "start" }}>
      <div>
        <h3 className="b sm">Finance guides and methods ({articles.length})</h3>
        {articles.length ? <ul className="sm" style={{ marginTop: 10, display: "grid", gap: 8 }}>
          {articles.map(article => <li key={article.href}>{offline ? <span>{article.title} · unavailable while offline</span> : <Link href={article.href}>{article.title}</Link>} · {article.kind} · {article.appliesTo}</li>)}
        </ul> : <p className="sm mu" style={{ marginTop: 10 }}>No matching guides or methods.</p>}
      </div>
      <div>
        <h3 className="b sm">Engineering references ({references.length})</h3>
        {references.length ? <ul className="sm" style={{ marginTop: 10, display: "grid", gap: 8 }}>
          {references.map(doc => <li key={doc.id}>{offline ? <span>{doc.title} · unavailable while offline</span> : <Link href={`/learn?doc=${doc.id}#learning-reference-heading`}>{doc.title}</Link>} · {doc.contract}</li>)}
        </ul> : <p className="sm mu" style={{ marginTop: 10 }}>No matching references.</p>}
      </div>
    </div> : <p>No published resources match this search. Try runway, shortfall, scenarios or evidence, or clear the search.</p>}
  </section>;
}
