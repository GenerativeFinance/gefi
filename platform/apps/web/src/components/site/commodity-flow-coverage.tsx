import evidence from "@/lib/site/commodity-coverage.json";
import styles from "./commodity-flow-coverage.module.css";

const names = (values: string[]) => values.map((value, index) => <span key={value}>{index > 0 && ", "}<code>{value}</code></span>);

export function CommodityFlowCoverage() {
  return <section className={`sec ${styles.reader}`} id="coverage" aria-labelledby="commodity-coverage-heading" data-testid="commodity-coverage">
    <div className="wrap stack" style={{ gap: 32 }}>
      <div className={styles.group}>
        <h2 className="h2" id="commodity-coverage-heading">Which places, dates and sources does the evidence cover?</h2>
        <p>These are archived study and source-review records, not a live corridor map. Fictional test ports, official source metadata and published inspection records describe different kinds of evidence. None establishes a validated real-port discharge nowcast.</p>
      </div>

      <div className={styles.group} data-testid="commodity-fictional-study">
        <h3 className="h3">Fictional ports in the missing-quantity study</h3>
        <p>{evidence.fictionalStudy.experimentId} uses invented movements in the {names(evidence.fictionalStudy.cargoClasses)} cargo class. Its port names are simulation labels, not real terminals or evidence of geographic coverage.</p>
        <ul className="stack" style={{ gap: 8 }}>
          {evidence.fictionalStudy.phases.map(phase => <li key={phase.phase}>
            <b>{phase.phase === "train" ? "Training" : phase.phase === "development" ? "Development" : "Final holdout"}</b>: {names(phase.ports)}; declared first week starts <time dateTime={phase.firstWeekStart}>{phase.firstWeekStart}</time>, over {phase.weeks} weeks.
          </li>)}
        </ul>
        <p>The retained final record covers {names(evidence.fictionalStudy.finalPorts)}, with week starts <time dateTime={evidence.fictionalStudy.finalWeekStarts.first}>{evidence.fictionalStudy.finalWeekStarts.first}</time> through <time dateTime={evidence.fictionalStudy.finalWeekStarts.last}>{evidence.fictionalStudy.finalWeekStarts.last}</time> ({evidence.fictionalStudy.finalIsoWeeks.first}–{evidence.fictionalStudy.finalIsoWeeks.last}).</p>
        <p className="sm mu">Its complete-target availability dates, <time dateTime={evidence.fictionalStudy.finalTargetMaturityDates.first}>{evidence.fictionalStudy.finalTargetMaturityDates.first}</time> through <time dateTime={evidence.fictionalStudy.finalTargetMaturityDates.last}>{evidence.fictionalStudy.finalTargetMaturityDates.last}</time>, are also simulated. They are not historical provider receipt timestamps or the forecast decision cutoff.</p>
      </div>

      <div className={styles.group} data-testid="commodity-fictional-probes">
        <h3 className="h3">Fictional intake and revision probes</h3>
        <p>The source-vintage checks use these invented load/discharge pairs and explicit UTC replay cutoffs:</p>
        <ul className="stack" style={{ gap: 8 }}>
          {evidence.fictionalProbes.partitions.map(partition => <li key={partition.dischargePort}>
            <code>{partition.loadPort}</code> → <code>{partition.dischargePort}</code>, corridor <code>{partition.corridorId}</code>, ISO week <b>{partition.week}</b>.
            <ul>{partition.cutoffs.map(cutoff => <li key={cutoff}><time dateTime={cutoff}>{cutoff}</time></li>)}</ul>
          </li>)}
        </ul>
        <p>Source labels {names(evidence.fictionalProbes.sourceLabels.map(source => source.sourceId))} are fictional fixture identities. They represent AIS, customs and receiver-roster inputs plus a restricted-satellite control; no satellite imagery or licensed vessel feed was used in these probes.</p>
      </div>

      <div className={styles.group} data-testid="commodity-noaa-scope">
        <h3 className="h3">NOAA: archived metadata, not a measured cargo population</h3>
        <p>The retained catalogue review describes broadcasts dated <time dateTime={evidence.noaa.observationPeriod.from}>{evidence.noaa.observationPeriod.from}</time> through <time dateTime={evidence.noaa.observationPeriod.through}>{evidence.noaa.observationPeriod.through}</time>. The catalogue publication date is <time dateTime={evidence.noaa.cataloguePublicationDate}>{evidence.noaa.cataloguePublicationDate}</time>; the dictionary update is <time dateTime={evidence.noaa.dictionaryUpdated}>{evidence.noaa.dictionaryUpdated}</time>.</p>
        <p>{evidence.noaa.scopeNote} The review inspected metadata, not vessel observation rows. It supplies no verified list of covered discharge ports, measured cargo/discharge quantity, historical per-record delivery clocks or receiver uptime. The AIS Cargo field is a type code, not a measured cargo amount.</p>
      </div>

      <div className={styles.group} data-testid="commodity-usda-scope">
        <h3 className="h3">USDA: published inspections by export region</h3>
        <p>These are recorded official inspection references, not fictional voyages. Export-region inspection statistics are not destination-port discharge measurements.</p>
        <p><b>Historical comparison:</b> source week ending <time dateTime={evidence.inspections.historical.weekEnding}>{evidence.inspections.historical.weekEnding}</time>, in editions {evidence.inspections.historical.editions.map((edition, index) => <span key={edition.editionDate}>{index > 0 && " and "}<time dateTime={edition.editionDate}>{edition.editionDate}</time></span>)}.</p>
        <ul>{evidence.inspections.historical.categories.map(row => <li key={`${row.portRegion}-${row.commodity}`}>{row.portRegion} · {row.commodity}</li>)}</ul>
        <p className="sm mu">Historical row receipt times are not recorded in this reference. An edition date or later server modification date does not establish when each record was available.</p>
        <p><b>Captured reference:</b> source week ending <time dateTime={evidence.inspections.captured.weekEnding}>{evidence.inspections.captured.weekEnding}</time>, edition <time dateTime={evidence.inspections.captured.editionDate}>{evidence.inspections.captured.editionDate}</time>, bytes captured at <time dateTime={evidence.inspections.captured.availableAt}>{evidence.inspections.captured.availableAt}</time>.</p>
        <ul>{evidence.inspections.captured.categories.map(row => <li key={`${row.portRegion}-${row.commodity}`}>{row.portRegion} · {row.commodity}</li>)}</ul>
        <p>The wider metadata describes inspection/certification dates, export port or region, carrier, destination and weight fields. It lacks the stable voyage key, destination discharge and row receipt history needed to join an empirical port/discharge replay.</p>
      </div>

      <div className={styles.group}>
        <h3 className="h3">What remains unavailable</h3>
        <p data-testid="commodity-coverage-limits">No empirical replay sources were admitted in this archived review. A provider-approved voyage/discharge population, receiver evidence, current use rights, authorized execution and empirical validation remain required. Price impact is a separate, unmeasured model. This page makes no source-eligibility decision and displays no cargo quantities or missing-volume estimates.</p>
        <p className="sm">Observed/missing-volume presentation remains separate in <a href="https://github.com/GenerativeFinance/gefi/pull/910">the quantity-reader work in #910</a>. It does not turn the fictional port labels or the metadata inventory into a live coverage map.</p>
      </div>

      <details className={styles.sources}>
        <summary className="b">Study evidence and exact source records</summary>
        <ul className="stack sm" style={{ gap: 12, marginTop: 8 }}>
          {evidence.sources.map(source => <li key={source.id}>
            <a href={source.url}>{source.label}</a><br />SHA-256 <code>{source.sha256}</code>
          </li>)}
        </ul>
      </details>
    </div>
  </section>;
}
