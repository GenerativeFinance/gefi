"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReviewScope } from "@gefi/schemas/domain/evidence-bundle";
import { exportGate, type SubjectReviews } from "@/lib/m8/bundle-review";
import { downloadPack, type PackDownload } from "@/lib/m8/evidence-pack-download";
import { SCOPES, scopeLabel } from "@/lib/m8/review-scopes";

type Result = { kind: "idle" } | { kind: "loading" } | { kind: "refused"; pack: Exclude<PackDownload, { kind: "verified" }> }
  | { kind: "ready"; pack: Extract<PackDownload, { kind: "verified" }>; url: string };

/** Downloads the approved evidence pack, checks it here, and offers the file only when every check passes (#1295). */
export function ExportPanel({ projectId, view, name }: { projectId: string; view: SubjectReviews; name?: string }) {
  const id = useId();
  const [scope, setScope] = useState<ReviewScope>(() => SCOPES.find((entry) => view.states[entry.scope] === "approved")?.scope ?? "numerical_validation");
  const [result, setResult] = useState<Result>({ kind: "idle" });
  const url = useRef<string | null>(null);
  const clear = () => { if (url.current) URL.revokeObjectURL(url.current); url.current = null; };
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; clear(); }; }, []);
  const gate = exportGate(view, scope);

  async function download() {
    clear();
    setResult({ kind: "loading" });
    const pack = await downloadPack(projectId, view.subject, scope, view.bundle.bundleDigest);
    if (!live.current) return;
    if (pack.kind !== "verified") return setResult({ kind: "refused", pack });
    url.current = URL.createObjectURL(new Blob([pack.bytes as BlobPart], { type: "application/x-tar" }));
    setResult({ kind: "ready", pack, url: url.current });
  }

  return (
    <section className="card col" aria-labelledby={`${id}h`} data-testid="export-panel" style={{ gap: 12 }}>
      <h2 id={`${id}h`} className="h3s">Export the evidence pack{name && `: ${name.toLowerCase()}`}</h2>
      <label className="col" style={{ maxWidth: 420 }}>Approved use
        <select className="ctx" style={{ height: 44, maxWidth: "none" }} value={scope} onChange={(event) => { clear(); setResult({ kind: "idle" }); setScope(event.currentTarget.value as ReviewScope); }}>
          {SCOPES.map((entry) => <option key={entry.scope} value={entry.scope}>{entry.label}</option>)}
        </select>
      </label>
      <p id={`${id}why`} data-state={gate.state.id}><span className="b">{scopeLabel(scope)}: {gate.state.title}.</span> <span className="mu">{gate.state.meaning}</span></p>
      <div><button type="button" className="btn p" style={{ minHeight: 44 }} aria-describedby={`${id}why`} disabled={!gate.allowed || result.kind === "loading"} onClick={download}>Download and check the pack</button></div>
      <div role="status" className="col any" data-testid="export-result" data-state={result.kind === "refused" ? `export-${result.pack.kind}` : `export-${result.kind}`}>
        {result.kind === "loading" && <p>Downloading and checking…</p>}
        {result.kind === "refused" && <Refused pack={result.pack} />}
        {result.kind === "ready" && <Ready pack={result.pack} url={result.url} />}
      </div>
    </section>
  );
}

function Refused({ pack }: { pack: Exclude<PackDownload, { kind: "verified" }> }) {
  return <>
    <p className="b">{pack.title}</p>
    {"detail" in pack && <p>{pack.detail}</p>}
    {pack.kind === "refused" && <p>Code: <code>{pack.error}</code></p>}
    {"header" in pack && pack.header && <p className="mono xs">Digest sent: {pack.header}{pack.computed && <><br />Digest of the bytes received: {pack.computed}</>}</p>}
  </>;
}

function Ready({ pack, url }: { pack: Extract<PackDownload, { kind: "verified" }>; url: string }) {
  const included = pack.rows.filter((row) => row.disposition === "Included").length;
  return <>
    <p className="b">{pack.anchored ? "Every file in the pack matches its digest, and the contents list matches the digest the service sent."
      : "Every file in the pack matches its own contents list. The service sent no separate digest, so an edit to both could not be detected."}</p>
    <div><a className="btn p" style={{ minHeight: 44 }} href={url} download={pack.fileName}>Save {pack.fileName}</a></div>
    <dl className="kvs">
      <dt>Pack SHA-256</dt><dd className="mono xs">{pack.sha256}</dd>
      <dt>Contents SHA-256</dt><dd className="mono xs">{pack.contentsSha256}</dd>
      <dt>Files</dt><dd>{included} included, {pack.rows.length - included} listed by digest only</dd>
    </dl>
    <details>
      <summary style={{ padding: "6px 0", cursor: "pointer" }}>Show the contents list</summary>
      <ul className="xs" style={{ margin: 0, paddingLeft: 16 }}>
        {pack.rows.map((row) => <li key={row.path} style={{ padding: "4px 0" }}><span className="mono">{row.path}</span> · {row.bundleItem} · {row.disposition === "Included" ? row.rightsReason : `${row.disposition}: ${row.rightsReason}`} · <span className="mono">{row.sha256}</span></li>)}
      </ul>
    </details>
    <h3 className="h3s">Check and repeat it without this service</h3>
    <p>In a checkout of the repository, from <code>platform/</code>, after <code>pnpm install</code>. No network is needed.</p>
    <pre className="mono xs" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 }} data-testid="offline-commands">{pack.command}{"\n"}pnpm evidence:reproduce {pack.fileName}</pre>
    <p className="sm mu">The first command checks the bytes. The second runs the model again and compares the output. It answers &quot;identical&quot; only with the interpreter the run used.</p>
  </>;
}
