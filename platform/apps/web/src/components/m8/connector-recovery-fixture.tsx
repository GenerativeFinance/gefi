"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_FIXTURE_KEY,
  DRAFT_HREF,
  FIXTURE_VERSIONS,
  connectorReadiness,
  type CredentialState,
} from "@/lib/m8/connector-recovery";

/**
 * Synthetic expired-credential journey (#100). The simulated credential state
 * belongs to one exact version: it is held by a child keyed on the selection,
 * so changing version can never show the previous version's status.
 */
export function ConnectorRecoveryFixture({
  request,
  onCredentialChange,
}: {
  /** Opens a version from outside (a provider connection row) and moves focus to its outcome. */
  request?: { key: string; seq: number } | null;
  /** Reports the simulated credential of the version shown, so a connection list can read the same state. */
  onCredentialChange?: (key: string, credential: CredentialState) => void;
} = {}) {
  const [selected, setSelected] = useState(DEFAULT_FIXTURE_KEY);
  // Focus moves only after a recovery action, never on first load.
  const [focusNext, setFocusNext] = useState(false);
  const [focusToken, setFocusToken] = useState(0);
  useEffect(() => {
    if (!request) return;
    setFocusNext(true);
    setSelected(request.key);
    setFocusToken(request.seq);
  }, [request]);
  return (
    <section className="card col" aria-labelledby="h-connector-fixture">
      <h2 id="h-connector-fixture" className="b">Synthetic connector readiness</h2>
      <p className="sm mu">
        Synthetic fixture only. No real connector, credential, roster entry or
        policy is read or changed, nothing is shown from cache and nothing is
        stored: reloading returns every version to its starting state.
      </p>
      <label className="col sm">
        Synthetic dataset version
        <select
          className="btn"
          value={selected}
          onChange={(event) => {
            setFocusNext(false);
            setFocusToken(0);
            setSelected(event.target.value);
          }}
        >
          {FIXTURE_VERSIONS.map((v) => (
            <option key={v.key} value={v.key}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
      <VersionReadiness
        key={selected}
        versionKey={selected}
        focusOnMount={focusNext}
        focusToken={focusToken}
        onCredentialChange={onCredentialChange}
        onOpen={(target) => {
          setFocusNext(true);
          setSelected(target);
        }}
      />
    </section>
  );
}

function VersionReadiness({
  versionKey,
  focusOnMount,
  focusToken,
  onCredentialChange,
  onOpen,
}: {
  versionKey: string;
  focusOnMount: boolean;
  focusToken: number;
  onCredentialChange?: (key: string, credential: CredentialState) => void;
  onOpen: (target: string) => void;
}) {
  const [credential, setCredential] = useState<CredentialState>("expired");
  const [moved, setMoved] = useState(focusOnMount);
  const heading = useRef<HTMLHeadingElement>(null);
  const outcome = connectorReadiness(versionKey, credential);
  useEffect(() => {
    if (moved) heading.current?.focus();
  }, [moved, credential]);
  // An outside request for the version already shown still moves focus to its outcome.
  useEffect(() => {
    if (focusToken) heading.current?.focus();
  }, [focusToken]);
  useEffect(() => {
    onCredentialChange?.(versionKey, credential);
  }, [onCredentialChange, versionKey, credential]);
  const id = `h-connector-outcome`;
  const recovery = outcome.recovery;
  return (
    <div className="col" data-verdict={outcome.verdict}>
      <section
        className={`st${outcome.tone === "error" ? " err" : outcome.tone === "warning" ? " warn" : ""}`}
        aria-labelledby={id}
      >
        <div role="status">
          <h3 id={id} ref={heading} tabIndex={-1} className="sm b">
            {versionKey.replace("@", " v")}: {outcome.title}
          </h3>
          {outcome.reasons.map((reason) => (
            <p key={reason} className="sm mu">
              {reason}
            </p>
          ))}
          <p className="sm mu">Execution: unavailable in this fixture.</p>
          {(recovery.kind === "wait_for_custodian" || recovery.kind === "none") && (
            // No control can recover here, so the guidance is part of the announced outcome.
            <p className="sm">{recovery.label}</p>
          )}
        </div>
      </section>
      {recovery.kind === "reauthorise" || recovery.kind === "expire_again" ? (
        <button
          className="btn"
          type="button"
          onClick={() => {
            setCredential(recovery.kind === "reauthorise" ? "restored" : "expired");
            setMoved(true);
          }}
        >
          {recovery.label}
        </button>
      ) : recovery.kind === "open_current" ? (
        <button className="btn" type="button" onClick={() => onOpen(recovery.target)}>
          {recovery.label}
        </button>
      ) : null}
      {outcome.verdict === "connector_offline" && (
        <Link className="btn" href={DRAFT_HREF}>Prepare a local draft</Link>
      )}
      {outcome.verdict === "credential_restored" && (
        <Link className="btn" href={DRAFT_HREF}>Describe the dataset</Link>
      )}
    </div>
  );
}
