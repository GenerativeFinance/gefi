/** The sections of a long page as links: a list on a wide screen, a closed list on a phone. Each id belongs to a heading with tabIndex -1, so a link also moves focus. */
export function OnThisPage({ sections }: { sections: readonly (readonly [id: string, label: string])[] }) {
  const list = <ul className="sm">{sections.map(([id, label]) => <li key={id}><a href={`#${id}`}>{label}</a></li>)}</ul>;
  return (
    <nav className="card toc" aria-label="On this page">
      <div className="toc-wide"><p className="sm b">On this page</p>{list}</div>
      <details><summary className="sm b">On this page</summary>{list}</details>
    </nav>
  );
}
