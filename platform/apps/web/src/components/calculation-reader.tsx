"use client";

import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import type { CalculationResult } from "@gefi/schemas";
import { useEffect, useState } from "react";
import {
  localCalculationOrigin,
  readCalculation,
  type CalculationRead,
} from "@/lib/calculation-reader";

export function CalculationReader({ id }: { id: string }) {
  const [origin, setOrigin] = useState<string | null | undefined>();
  const [receipt, setReceipt] = useState<CalculationRead | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(
    () => setOrigin(localCalculationOrigin(location.hostname, process.env.NEXT_PUBLIC_API_BASE ?? "")),
    [],
  );
  useEffect(() => {
    if (!origin || !id) return;
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    readCalculation(origin, id, controller.signal)
      .then((result) => {
        if (active) setReceipt(result);
      })
      .catch(() => {
        if (active)
          setReceipt({
            kind: "error",
            message: controller.signal.aborted
              ? "The calculation request timed out."
              : "Could not reach the local calculation service.",
          });
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [origin, id, attempt]);
  return (
    <section
      className="space-y-3 rounded-xl border border-slate-700 p-5"
      aria-label="Existing API calculation"
    >
      <h2 className="text-xl font-semibold">
        Retrieve a local API calculation
      </h2>
      <p>
        The development API holds records in memory until it restarts. This
        lookup reads an existing result by ID. Authenticated project history is
        unavailable.
      </p>
      {origin === undefined ? (
        <p role="status">Checking local configuration…</p>
      ) : origin === null ? (
        <p role="status">
          The calculation reader requires both the website and the API on
          loopback addresses.
        </p>
      ) : (
        <>
          <Form action="/workspace" className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1">
              Calculation UUID
              <input
                className="block w-full rounded border border-slate-500 p-2"
                name="calculation"
                defaultValue={id}
                required
              />
            </label>
            <button className="rounded border border-cyan-400 px-3 py-2">
              Retrieve calculation
            </button>
            <FieldsFollowPage values={{ calculation: id }} />
          </Form>
          {id && !receipt && <p role="status">Retrieving calculation…</p>}
          {receipt?.kind === "error" && (
            <>
              <p role="alert">{receipt.message}</p>
              <button
                className="text-cyan-300 underline"
                onClick={() => {
                  setReceipt(null);
                  setAttempt((value) => value + 1);
                }}
              >
                Retry lookup
              </button>
            </>
          )}
          {receipt?.kind === "ready" && (
            <div className="space-y-3 break-words">
              <p role="status">
                Retrieved calculation {receipt.result.calculationId}
              </p>
              <dl>
                <dt>Model</dt>
                <dd>{receipt.result.modelId}</dd>
                <dt>Scenario</dt>
                <dd>{receipt.result.scenarioId}</dd>
                <dt>Engine and record version</dt>
                <dd>
                  {receipt.result.engine} · v{receipt.result.version}
                </dd>
                <dt>Created (UTC)</dt>
                <dd>{receipt.result.createdAt}</dd>
              </dl>
              {receipt.result.runway && (
                <dl>
                  <dt>Static runway · flat net burn</dt>
                  <dd data-testid="demo-static-runway">
                    {receipt.result.runway.staticEstimate.status === "unbounded"
                      ? "Unbounded under flat net burn"
                      : `${receipt.result.runway.staticEstimate.months.toLocaleString("en-US", { maximumFractionDigits: 1 })} months`}
                  </dd>
                  <dt>Projected zero cash · deterministic demo</dt>
                  <dd data-testid="demo-zero-cash">
                    {receipt.result.runway.zeroCashCrossing.status === "not_reached"
                      ? `Not reached within ${receipt.result.runway.horizonMonths} months`
                      : receipt.result.runway.zeroCashCrossing.period === 0
                        ? "At opening"
                        : `Month ${receipt.result.runway.zeroCashCrossing.period}`}
                  </dd>
                </dl>
              )}
              <h3 className="font-semibold">Returned metrics</h3>
              <dl>
                {Object.entries(receipt.result.metrics).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>
                      {value === -1 && key === "runway_months"
                        ? "Unbounded under flat net burn (engine code −1)"
                        : value === -1 && key === "break_even_month"
                          ? "Break-even not reported (engine code −1)"
                          : String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
              {receipt.result.warnings.map((warning, i) => (
                <p key={i}>Engine warning · {warning}</p>
              ))}
              <p>
                This legacy result carries no approval, proof or artifact
                receipt.
              </p>
              <RetrievedResultFile result={receipt.result} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RetrievedResultFile({ result }: { result: CalculationResult }) {
  const [file, setFile] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | undefined;
    try {
      const packet = {
        source: "/workspace?calculation=" + result.calculationId,
        retention: "Local API memory until restart",
        review: "not_recorded",
        verification: "not_measured",
        result,
      };
      url = URL.createObjectURL(
        new Blob([JSON.stringify(packet, null, 2)], {
          type: "application/json",
        }),
      );
      setFile(url);
    } catch {
      setFailed(true);
    }
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [result]);
  if (failed)
    return (
      <p role="alert">
        The file could not be prepared. Reload this calculation to retry.
      </p>
    );
  return (
    file && (
      <a
        className="text-cyan-300 underline"
        href={file}
        download={result.calculationId + "-api-result.json"}
      >
        Download retrieved calculation (JSON)
      </a>
    )
  );
}
