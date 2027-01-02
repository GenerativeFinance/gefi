import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import type { ModelVersion } from "@gefi/schemas/domain/models";
import { inputPlace, modelContract, type ModelContract } from "@gefi/schemas/domain/model-contract";
import { z } from "zod";
import type { ManifestBodyV2 } from "@gefi/schemas/domain/manifests";
import { runProducerCommand } from "./cash-producer.js";
import fundRuntime from "./fund-cash-runtime.json" with { type: "json" };
import { fundCashContract } from "./fund-cash-contract.js";
import type { DataRequirement } from "./run-input-origin.js";

// Reviewed declaration revision. The declaration and every imported module are verified independently.
// Every `sourceRevision` names a commit that holds the route's declaration and modules, because each run stores it. A new
// route needs such a commit first: commit the model's files, then register the route. ci/tests/valuation-sources.test.mts checks it.
const valuationSourceRevision = "fed44fd537d693ddaac007bafb2c602cd1d75c1c";
const quant = new URL("../../../services/quant-engine/", import.meta.url);
type CatalogueSpec = {
  definitionId: string;
  module: string;
  entry?: string;
  tag: string;
  /** The declaration file without `.json`, when it is not named after the version. */
  declaration?: string;
  declarationDigest: string;
  dependencies: readonly string[];
  sourceRevision: string;
  contract?: "fund";
};
const catalogue: Record<string, CatalogueSpec> = {
  "liquidation-1_0_0": {
    sourceRevision: valuationSourceRevision,
    definitionId: "model-liquidation-valuation", module: "liquidation", tag: "liquidation-1.0.0",
    declarationDigest: "6b61235d67b4f279b4f0b37cc564170394209a1fbf2ea6d69bf0434202a0f31a",
    dependencies: ["debt", "cap_table", "discounting", "waterfall"],
  },
  "irrbb-1_0_0": {
    // GF-M82's admitted producer; the declaration and producer were last changed at this revision.
    sourceRevision: "259c6c911fcd33b817720668969efa3b73ba52c1",
    definitionId: "model-irrbb-alm-modeler", module: "irrbb", tag: "irrbb-1.0.0",
    declarationDigest: "8c30a2799fe67f545da0def004f3e98a81490818414ec18c5f86488e56aa2ce7",
    dependencies: ["grounding", "reference_common"],
  },
  "real-options-1_0_0": {
    sourceRevision: valuationSourceRevision,
    definitionId: "model-real-options-valuation", module: "real_options", tag: "real-options-1.0.0",
    declarationDigest: "cb0f94725e825d121e98f2fc2b4c511d7989d3fd9efad01fb3d8b3d93808f988",
    dependencies: ["debt"],
  },
  "recapitalization-1_0_0": {
    // GF-M27's admitted entry (`recapitalization`), declared at this revision.
    sourceRevision: "8a502ff2525e40bcd326611435a98cbb90c45acc",
    definitionId: "model-recapitalization-model", module: "recapitalization", tag: "recapitalization-1.0.0",
    declarationDigest: "89ebe4b7c47ddbfca5d9c8d940134fe79850358634224356017b640ee34445e8",
    dependencies: ["debt", "cap_table", "discounting"],
  },
  "debt-1_0_0": {
    // GF-M48's admitted producer (entry `debt_schedule`). `debt` is the module itself, so it is not a dependency here.
    sourceRevision: "5bcc8c735e2a1d8481d52874b7691a35f0bcc721",
    definitionId: "model-debt-schedule-engine", module: "debt", entry: "debt_schedule", tag: "debt-1.0.0",
    declarationDigest: "faf50ffcd564ab5130707b3aba532ca498077b41a2a51b0382115180e4ecece2",
    dependencies: [],
  },
  "growth-equity-1_0_0": {
    sourceRevision: "d2bfd9b83910dd1efbf44d9adee8f6a30c2ec56c",
    definitionId: "model-growth-equity-model", module: "growth_equity", tag: "growth-equity-1.0.0",
    declarationDigest: "c99c5d0af9a179375b68c613a7d9da5f645189f623b7c818100f860f0fd08de3",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "fund_performance", "sparse_dated_returns", "waterfall"],
  },
  "project-finance-1_0_0": {
    sourceRevision: "f159d7f37d0eee09d4cb3f9a870b4ede293158f8",
    definitionId: "model-project-finance-modeler", module: "project_finance", tag: "project-finance-1.0.0",
    declarationDigest: "e9809350428e5c9276804e10efadc62aa9d81b87163c23c7736a999126131d8b",
    dependencies: ["dated_returns", "debt", "discounting"],
  },
  "ipo-1_0_0": {
    sourceRevision: "de6086112432b4f9eb29c15808ce07f0315fc9ba",
    definitionId: "model-ipo-model", module: "ipo", tag: "ipo-1.0.0",
    declarationDigest: "d86c45eabb42654a8dd199fd7b989330953086450796a2e3b4a792bae06e825b",
    dependencies: ["cap_table", "debt", "discounting"],
  },
  "infrastructure-1_0_0": {
    sourceRevision: "58341579730a159924cbd75651af053ab0fc048a",
    definitionId: "model-infrastructure-investment-modeler", module: "infrastructure", tag: "infrastructure-1.0.0",
    declarationDigest: "d23edaf1024a842c6ad87bb82160b9a93e684f1205ec8bbdaca110cd09868c16",
    dependencies: ["dated_returns", "debt", "discounting", "project_finance"],
  },
  "renewable-1_1_0": {
    sourceRevision: "f12a5ee394c9de6ccee896e7d6b2ba2d35013789",
    definitionId: "model-renewable-project-modeler", module: "renewable", entry: "renewable_v1_1", tag: "renewable-1.1.0",
    declarationDigest: "a5b20d5671fc95d0d67fd13ab2b4b9630aa44bb8f3668b5993e10a52e32fb405",
    dependencies: ["dated_returns", "debt", "discounting", "project_finance"],
  },
  "re-development-1_0_0": {
    sourceRevision: "2904cd2061187e92f9e02cc421275ed78f25bb59",
    definitionId: "model-re-development-modeler", module: "re_development", tag: "re-development-1.0.0",
    declarationDigest: "becda54657aad6cd5a19f3131e0c4b7290db02c8d85019fec78cd5083f6b808e",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "fund_performance", "sparse_dated_returns"],
  },
  "re-underwriting-1_0_0": {
    sourceRevision: "4f4e886db1360aac36eba021b9b1a026aa8b10a5",
    definitionId: "model-re-acquisition-underwriter", module: "real_estate", entry: "underwrite_acquisition", tag: "re-underwriting-1.0.0",
    declarationDigest: "f29127e1745394285f2df380507555ff770780d732be8893bcd449f57c10070c",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting"],
  },
  "lease-buy-1_0_0": {
    sourceRevision: "a9482fc09bc444782bba7d306d7196a834530dd2",
    definitionId: "model-lease-vs-buy-analyzer", module: "lease_buy", entry: "lease_vs_buy", tag: "lease-buy-1.0.0",
    declarationDigest: "a3a45407448b5b6938d6bee27200213a5b60827944284944633d8e81f556d57b",
    dependencies: ["debt", "discounting"],
  },
  "merger-1_0_0": {
    // GF-M21 to GF-M23: deal arithmetic on supplied terms. None of them forecasts a synergy or an exit value.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-merger-model", module: "merger", tag: "merger-1.0.0",
    declarationDigest: "9979b05fcad8e85fec5757a17af4155f7a37947250c76a47e56c221313c43efa",
    dependencies: ["cap_table", "debt", "discounting", "purchase_allocation"],
  },
  "mbo-1_1_0": {
    // The declaration leaves out cap_table, which fund_performance and waterfall import.
    sourceRevision: "f12a5ee394c9de6ccee896e7d6b2ba2d35013789",
    definitionId: "model-mbo-model", module: "mbo", entry: "mbo_dated_vesting", tag: "mbo-1.1.0",
    declarationDigest: "ff7739a33a3e83b1e30c5856a25d3ece45b09c9e8d944b6b7b675ad35c4a14d8",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "fund_performance", "lbo", "sparse_dated_returns", "waterfall"],
  },
  "accretion-dilution-1_0_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-accretion-dilution", module: "accretion_dilution", tag: "accretion-dilution-1.0.0",
    declarationDigest: "3edeac27d65a3551b9e1f8daac41e985bb6c24d916ebaaa7b7d6275b8808fd37",
    dependencies: ["cap_table", "debt", "discounting", "merger", "purchase_allocation"],
  },
  "lbo-1_0_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-lbo-model", module: "lbo", tag: "lbo-1.0.0",
    declarationDigest: "c75fdd4afb2606592fbc2e5b3e1e2aa9cfb23c62a2776b095537ced72b30c4f0",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "fund_performance", "sparse_dated_returns"],
  },
  "credit-memo-facts-1_1_0": {
    sourceRevision: "f12a5ee394c9de6ccee896e7d6b2ba2d35013789",
    definitionId: "model-ic-credit-memo-generator", module: "credit_memo_thresholds", entry: "credit_memo_thresholds", tag: "credit-memo-facts-1.1.0",
    declarationDigest: "9d4bfe4f96e48262f6f2ed09d74753497542663ef7a8c8a1738e174d0a2ff610",
    dependencies: ["credit_memo_facts", "grounding", "reference_common"],
  },
  "l2-replay-exact-clock-1_0_0": {
    sourceRevision: "f12a5ee394c9de6ccee896e7d6b2ba2d35013789",
    definitionId: "model-hft-signal-research-engine", module: "hft_exact_clock", entry: "hft_exact_clock", tag: "l2-replay-exact-clock-1.0.0",
    declarationDigest: "aea6b4d8de817a49bfded81655eee00dbe089f08db94dba830edd1999d5c08a1",
    dependencies: ["hft_signal", "reference_common"],
  },
  "esg-materiality-1_2_0": {
    sourceRevision: "f12a5ee394c9de6ccee896e7d6b2ba2d35013789",
    definitionId: "model-esg-materiality-scorer", module: "esg_materiality_120", entry: "esg_materiality", tag: "esg-materiality-1.2.0",
    declarationDigest: "610cf48ace3e8297c2d7cee7e924d01acc5d0c544b622226673a44c3eb7fe951",
    dependencies: ["esg_materiality", "esg_materiality_110", "grounding", "reference_common"],
  },
  "regulatory-change-1_2_0": {
    sourceRevision: "f12a5ee394c9de6ccee896e7d6b2ba2d35013789",
    definitionId: "model-regulatory-change-summariser", module: "regulatory_change_120", entry: "regulatory_change", tag: "regulatory-change-1.2.0",
    declarationDigest: "1d0984ca8f4b63ca2fee91a48bf07e1e82f5d96204dc30024bc8b66fc33e5fd1",
    dependencies: ["grounding", "reference_common", "regulatory_change", "regulatory_change_110"],
  },
  "monte-carlo-1_1_0": {
    sourceRevision: "f5bc826b542de935010c67ae5a8f4fc21259831a",
    definitionId: "model-monte-carlo-simulation-service", module: "monte_carlo_110", entry: "monte_carlo", tag: "monte-carlo-1.1.0",
    declarationDigest: "e46be97fdd38b997729ed4b739fe07918ee618e848b2c8c8d8d857e400cc5df4",
    dependencies: ["cap_table", "debt", "discounting", "monte_carlo", "reference_common"],
  },
  "reserving-1_1_0": {
    sourceRevision: "efa8bbb69a94dd800d335096e4b72b7d8a56fc62",
    definitionId: "model-reserving-engine", module: "reserving_110", entry: "reserving", tag: "reserving-1.1.0",
    declarationDigest: "866a70918ab9bfb8513e726510b128b2b78b33a42eaa1620e1e4024d5117c090",
    dependencies: ["reference_common", "reserving"],
  },
  "calendar-spread-1_3_0": {
    sourceRevision: "87785e5ade59f88a373a4b7399507356cc8c4214",
    definitionId: "model-calendar-spread-optimizer", module: "calendar_spread_130", entry: "calendar_spread", tag: "calendar-spread-1.3.0",
    declarationDigest: "7305f9ef116890c6e4c8a1a1ffde2f67058d0ef809848ec2eeff546bfa09d223",
    dependencies: ["calendar_spread", "calendar_spread_110", "calendar_spread_120", "quote_iv", "reference_common"],
  },
  "fx-triangular-cycle-1_1_0": {
    sourceRevision: "f12a5ee394c9de6ccee896e7d6b2ba2d35013789",
    definitionId: "model-fx-triangular-arbitrage-scanner", module: "fx_triangular_110", entry: "fx_triangular", tag: "fx-triangular-cycle-1.1.0",
    declarationDigest: "9cc356296012f58d8f202a38978920e979146e26e384d1a236d538f3fac04103",
    dependencies: ["fx_triangular", "reference_common"],
  },
  "merger-arbitrage-spread-1_0_0": {
    // GF-M61 and GF-M65: research on supplied prices and events. Neither sends an order or reads a market.
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-merger-arbitrage-tracker", module: "merger_arbitrage", tag: "merger-arbitrage-spread-1.0.0",
    declarationDigest: "f4d49c5d115cc8c3b21a662e3c5a97c6f973365b783b47a4927985bede2c0f89",
    dependencies: ["reference_common"],
  },
  "avellaneda-stoikov-replay-1_0_0": {
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-market-making-engine", module: "market_making", tag: "avellaneda-stoikov-replay-1.0.0",
    declarationDigest: "35b2c4304fd38d133432766e61f14fae5be5ab8c9c1a28a71eb6243a2cab37a0",
    dependencies: ["reference_common"],
  },
  "vc-portfolio-1_0_0": {
    // GF-M33 adds up supplied holdings before fees. It checks no mark and reports to nobody.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-vc-portfolio-tracker", module: "vc_portfolio", tag: "vc-portfolio-1.0.0",
    declarationDigest: "bdc22677980e60326fae9dc87c3fd46032faabc989bc86ed6115cbf0877e9475",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "fund_performance", "sparse_dated_returns"],
  },
  "portfolio-optimiser-1_0_0": {
    // GF-M02 finds the best weights under supplied limits. It forecasts no return and no risk.
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-portfolio-optimiser", module: "portfolio_optimiser", tag: "portfolio-optimiser-1.0.0",
    declarationDigest: "a2a8ce4a69d68be76dff768f99252f3e0e04e382a226d99f5a7a00d0c9b33466",
    dependencies: ["portfolio_math", "reference_common"],
  },
  "liquidity-stress-1_0_0": {
    // GF-M07 plays supplied payments day by day and stops before the first one that cannot be met. It moves no money.
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-liquidity-stress-engine", module: "liquidity_stress", tag: "liquidity-stress-1.0.0",
    declarationDigest: "bc79063873347c0a5d406cf90c921c6b88e624c1c36dbd9cf811c7c54a52982f",
    dependencies: ["reference_common"],
  },
  "risk-parity-1_0_1": {
    // GF-M70 finds the weights that match supplied shares of the risk. It places no order and borrows nothing.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-risk-parity-allocator", module: "risk_parity", tag: "risk-parity-1.0.1",
    declarationDigest: "62b2d670ce54f263e156db100bbbc4cf7d9182c1c5f00f48c50d9dafc57ab17e",
    dependencies: ["portfolio_math", "portfolio_optimiser", "reference_common"],
  },
  "fund-performance-1_0_1": {
    // GF-M40 1.0.1 keeps its rate as text, so that the stated residual holds. It is not fund-performance-1.0.0.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-fund-performance-engine", module: "fund_performance_101", entry: "fund_performance", tag: "fund-performance-1.0.1",
    declarationDigest: "c1943f3bc93594975ad7b9369ce475b0082dcfdd492a8fd8fb80772c5c523227",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "fund_performance"],
  },
  "cap-table-1_0_0": {
    // GF-M34 replays supplied share events. It is no share register, and it issues nothing.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-cap-table-manager", module: "cap_table", tag: "cap-table-1.0.0",
    declarationDigest: "85be67ab4775d598ca827abc9a957704588146f44b3b931ba8b5d835992efb77",
    dependencies: ["debt", "discounting"],
  },
  "follow-on-1_0_0": {
    // GF-M37 compares supplied exit values. Its weights are no probabilities, and it decides nothing.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-follow-on-advisor", module: "follow_on", tag: "follow-on-1.0.0",
    declarationDigest: "50bf18b07869be47fc25a41340ac72907dc455a290b19da9cd337563e7dd7c7b",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "fund_performance", "sparse_dated_returns"],
  },
  "capital-budgeting-1_0_1": {
    // GF-M41 1.0.1 checks the capital that 1.0.0 only repeats. It approves no project.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-capital-budgeting-engine", module: "capital_budgeting_101", entry: "capital_budget", tag: "capital-budgeting-1.0.1",
    declarationDigest: "44e8421c619e589d7d0f5234240063a6df36a74f95d94bce8164da626a31b91b",
    dependencies: ["capital_budgeting", "debt", "discounting"],
  },
  "waterfall-1_0_0": {
    // GF-M35 shares supplied proceeds between supplied classes. It reads no charter and pays nobody.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-waterfall-distribution", module: "waterfall", entry: "distribute_waterfall", tag: "waterfall-1.0.0",
    declarationDigest: "47c9627768dcc639834779aec9b8c2963e6a448102a9766dc89c9412741ade2d",
    dependencies: ["cap_table", "debt", "discounting"],
  },
  "conversion-1_0_0": {
    // GF-M36 converts supplied SAFE and note terms in one round. It reads no contract and issues no share.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-safe-note-conversion", module: "conversion", entry: "convert_instruments", tag: "conversion-1.0.0",
    declarationDigest: "95f6aefd8c190877bc88a8ec2ef2d9cf1624b705a3326fed9a153a8ddeaf6f4b",
    dependencies: ["cap_table", "debt", "discounting"],
  },
  "value-low-vol-1_2_0": {
    sourceRevision: "f8fadf6a3c6085e974cb8c097f80a723dc3684c7",
    definitionId: "model-value-low-vol-screener", module: "value_low_vol_120", entry: "value_low_vol_screen", tag: "value-low-vol-1.2.0",
    declarationDigest: "2247ff1a3db6c18e7ed7ba122c805e2325ab26a5344e36e28866138cabb6bbe9",
    dependencies: ["directional_common", "reference_common", "value_low_vol"],
  },
  "multifactor-ranking-1_2_0": {
    sourceRevision: "f8fadf6a3c6085e974cb8c097f80a723dc3684c7",
    definitionId: "model-multifactor-ranking-engine", module: "multifactor_ranking_120", entry: "multifactor_ranking", tag: "multifactor-ranking-1.2.0",
    declarationDigest: "131c354c478951fc17ceb2b4e9a94c740c5ae995d29b08315723e159649865ca",
    dependencies: ["directional_common", "multifactor_ranking_110", "ranking_eval", "reference_common"],
  },
  "cross-sectional-reversion-1_2_0": {
    sourceRevision: "f8fadf6a3c6085e974cb8c097f80a723dc3684c7",
    definitionId: "model-cross-sectional-mean-reversion", module: "cross_sectional_reversion_120", entry: "cross_sectional_reversion", tag: "cross-sectional-reversion-1.2.0",
    declarationDigest: "0176b1a993724774550a03c0892881a8414be3b86020336ec1d35e524e15097b",
    dependencies: ["cross_sectional_reversion", "cross_sectional_reversion_110", "directional_common", "position_accounting", "reference_common"],
  },
  "reversal-detector-1_2_0": {
    sourceRevision: "f8fadf6a3c6085e974cb8c097f80a723dc3684c7",
    definitionId: "model-reversal-detector", module: "reversal_detector_120", entry: "reversal_detector", tag: "reversal-detector-1.2.0",
    declarationDigest: "94175e4021308c58d0a360c6c68a7d3225b903671b88a4de22b1a24c3122b46f",
    dependencies: ["reference_common", "reversal_detector", "reversal_detector_110", "strategy_common"],
  },
  "commodity-flow-interface-1_1_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-commodities-flow-nowcast", module: "commodity_flow_110", entry: "estimate_observed_flows", tag: "commodity-flow-interface-1.1.0",
    declarationDigest: "4bd7914c5cdc126ef603345f7ef775f7ddff5f609e8cab2f6218300f791d0749",
    dependencies: ["commodity_flow_interface", "commodity_flows", "forecast_common", "reference_common"],
  },
  "filing-sentiment-1_1_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-sentiment-from-filings", module: "filing_sentiment_110", entry: "analyse_filing", tag: "filing-sentiment-1.1.0",
    declarationDigest: "14decd3fdce61f44da543f68393a6ae05414002ca29456fb8ded0efbac256977",
    dependencies: ["filing_sentiment", "forecast_common", "reference_common"],
  },
  "trade-doc-recon-1_2_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-trade-finance-doc-ai", module: "trade_doc_120", entry: "reconcile_documents", tag: "trade-doc-recon-1.2.0",
    declarationDigest: "47613e2ef20a664f7508ea73e92512fd5a6f8a637b93a51f71573465d33ed9c1",
    dependencies: ["latency_probe", "reference_common", "trade_doc_110", "trade_doc_bundle", "trade_doc_presentation", "trade_doc_recon"],
  },
  "vendor-risk-1_2_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-vendor-risk-aiops", module: "vendor_risk_120", entry: "assess_vendors", tag: "vendor-risk-1.2.0",
    declarationDigest: "ee0ce315fdb588232f7b7f2b5b7aed1ef48853b65aa10de24b81a8167aa32398",
    dependencies: ["reference_common", "vendor_risk", "vendor_risk_coverage"],
  },
  "payment-router-1_0_0": {
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-cross-border-payment-router", module: "payment_router", entry: "recommend_route", tag: "payment-router-1.0.0",
    declarationDigest: "83825020dd12c52bbfb6d742a7084280cc0b1bb9add55d1ac8d64836cf14a518",
    dependencies: ["reference_common"],
  },
  "macro-signal-1_2_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-global-macro-signal-engine", module: "macro_signal_120", entry: "macro_signal", tag: "macro-signal-1.2.0",
    declarationDigest: "ab0151c4fd31f55e5f4304b70996134d832766868d4a42e49ef470a841af8dc7",
    dependencies: ["macro_signal", "macro_signal_110", "reference_common", "strategy_common"],
  },
  "breakout-1_1_0": {
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-breakout-signal-engine", module: "breakout_freshness", entry: "breakout_signals_with_freshness", tag: "breakout-1.1.0",
    declarationDigest: "47879268e1787dcd3d7c7dc8e9aab50f7615d625fe16cad6779ebd61e2b37df3",
    dependencies: ["breakout", "directional_common", "reference_common"],
  },
  "yield-curve-forecast-1_0_0": {
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-yield-curve-forecaster", module: "yield_curve_forecast", entry: "curve_forecast", tag: "yield-curve-forecast-1.0.0",
    declarationDigest: "9ddf470ed5da0ffd3086c7cce63f48aebf87523333144a810b140af9eff842f1",
    dependencies: ["forecast_common", "reference_common", "yield_curve"],
  },
  "mortgage-hazard-1_1_0": {
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-mortgage-default-prepay", module: "mortgage_dated_path", entry: "project_mortgage_path", tag: "mortgage-hazard-1.1.0",
    declarationDigest: "82c5e998a833861e8b0ec3ed7e96d50f17ab9860eb9a03ea052a0fe22e9896b7",
    dependencies: ["forecast_common", "glm_fit", "mortgage_hazard", "reference_common"],
  },
  "securitization-1_2_0": {
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-securitization-modeler", module: "securitization_120", entry: "model_securitization", tag: "securitization-1.2.0",
    declarationDigest: "1ba187e930c3b26679fd754b575a0ddd3eac64fb5451c8feb10499f7344a9c2f",
    dependencies: ["cap_table", "dated_returns", "debt", "discounting", "reference_common", "securitization", "waterfall"],
  },
  "stat-arb-causal-1_0_0": {
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-statistical-arbitrage-engine", module: "stat_arb_causal", entry: "stat_arb_causal", tag: "stat-arb-causal-1.0.0",
    declarationDigest: "7050aa5e257e84073ade247f343ceef8cc80a4fed54006f586f7943f5aa2afbe",
    dependencies: ["reference_common", "stat_arb", "strategy_common"],
  },
  "pairs-financing-ledger-1_1_0": {
    // GF-M58 replays trades on supplied prices. Version 1.0.0 trades on rounding noise, so it is not offered.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-pairs-trading-engine", module: "pairs_financing_110", entry: "pairs_financing", tag: "pairs-financing-ledger-1.1.0",
    declarationDigest: "872a2a3a752272f46fe8d598cc1e539a37d9a3db256a3fdb1f6bac6166b8bb2e",
    dependencies: ["reference_common", "strategy_common"],
  },
  "paper-book-execution-1_0_0": {
    // GF-M73 replays fixed plans on supplied quotes. It learns nothing and sends no order.
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-rl-execution-agent", module: "paper_book_execution", entry: "replay_paper_execution", tag: "paper-book-execution-1.0.0",
    declarationDigest: "7cdbc4633fd4de2255033d381dd60af2506f553df9e6a13a985a90b0cff30f17",
    dependencies: ["execution_sim", "reference_common"],
  },
  "strategy-joint-lots-1_0_0": {
    // GF-M75 lists every allowed set of whole-lot positions of one to three assets. It proposes positions and sends no order.
    sourceRevision: "61d787a315a1883012273075efe56de12951be94",
    definitionId: "model-strategy-construction-engine", module: "strategy_joint_lots", entry: "construct_joint_lots", tag: "strategy-joint-lots-1.0.0",
    declarationDigest: "7b97d1bb9eb07886162f8b76c7dd8073ff8ae014b078ee29c218fa772e8ec184",
    dependencies: ["portfolio_math", "reference_common", "strategy_construction", "strategy_nonlinear_costs", "strategy_outcomes"],
  },
  "fixed-income-arb-1_0_1": {
    // GF-M60 1.0.1 takes its spread and label from the exact yields. It is not fixed-income-arb-1.0.0, and it sends no order.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-fixed-income-arbitrage-engine", module: "fixed_income_arb_101", entry: "fixed_income_arb", tag: "fixed-income-arb-1.0.1",
    declarationDigest: "c8e020a8a83de07c18f4246e1e4753b3a7c550f3bd27f6a450fa7ef012a61924",
    dependencies: ["fixed_income_arb", "reference_common", "strategy_common"],
  },
  "depeg-monitor-1_0_0": {
    // GF-M86 compares supplied quotes with a reference value. It reads no market and sends no alert.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-stablecoin-depeg-monitor", module: "depeg_monitor", tag: "depeg-monitor-1.0.0",
    declarationDigest: "deaace1267d7575dcea45987671ce9f737bd42afbc50aed8ffc3852fffb91cec",
    dependencies: ["reference_common"],
  },
  "quote-iv-black76-1_0_0": {
    // GF-M89's volatility of each supplied option price. The term curve that builds on it is a separate program.
    sourceRevision: "5028c32ab20e42a27e5cceae98f2fa18c9acf952",
    definitionId: "model-volatility-surface-service", module: "quote_iv", tag: "quote-iv-black76-1.0.0",
    declarationDigest: "b7916f7e4788f3f2d22da3ce19ca84adbed987ae3f334bebe3e865d107435818",
    dependencies: ["reference_common"],
  },
  "purchase-allocation-1_0_0": {
    // GF-M28's admitted entry: arithmetic on supplied fair values, not a valuation or an accounting opinion.
    sourceRevision: "a17360c4b0017d91920bdf19b9e520b1fbfd33b1",
    definitionId: "model-purchase-price-allocation", module: "purchase_allocation", tag: "purchase-allocation-1.0.0",
    declarationDigest: "db4bb350afb1df5de172c4e4952775237e7f777fe8adbef169c1f2d39254b5d5",
    dependencies: ["cap_table", "debt", "discounting"],
  },
  "working-capital-1_0_0": {
    // GF-M49's admitted producer. Its declaration file has another name than its version.
    sourceRevision: "8748ada93b714926e79918034471a72357bf792f",
    definitionId: "model-working-capital-forecaster", module: "working_capital", entry: "forecast_working_capital", tag: "working-capital-1.0.0", declaration: "working-capital-accounting-1.0.0",
    declarationDigest: "73c4afc7375e14f3d0a634a4a0de84f4a904532e12515854c64285752034af12",
    dependencies: [],
  },
  "deposit-behavior-1_0_0": {
    sourceRevision: "a2099594aa887a027e8d5e550eb5868dbd42806c",
    definitionId: "model-deposit-behavior-model", module: "deposit_behavior", tag: "deposit-behavior-1.0.0",
    declarationDigest: "e9e5728c48da2dc8f45527802372236372b4f8f7614299090428d174cd72fcde",
    dependencies: ["grounding", "reference_common"],
  },
  "lp-treasury-1_0_0": {
    sourceRevision: "c6c03d8b8ad3d03aba486ebe7b4d9b95e0ce56a9",
    definitionId: "model-lp-treasury-cash-management", module: "lp_treasury", tag: "lp-treasury-1.0.0",
    declarationDigest: "f635e7b420dfefa462d5a4eae06a8051284d786c7cc486b520e43056588d9da0",
    dependencies: ["reference_common"],
  },
  "runway-1_0_0": {
    sourceRevision: "05364875563f2dff947689bfa979229f56c0136e",
    definitionId: "model-startup-runway-tracker", module: "runway", tag: "runway-1.0.0",
    declarationDigest: "2c7c31dcc095de4531006b1fd42b17d88a3cedb2fadbcc458ee85df7b3d99915",
    dependencies: ["runway_worker"],
  },
  "fund-cash-model-1_0_0": {
    definitionId: "model-fund-cash-flow-modeler", module: "fund_cash_model", tag: "fund-cash-model-1.0.0",
    declarationDigest: fundRuntime.declarationDigest, sourceRevision: fundRuntime.sourceRevision, contract: "fund",
    dependencies: Object.keys(fundRuntime.moduleHashes).filter(name => !["__init__", "cash", "debt", "fund_cash_model"].includes(name)),
  },
  "spin-off-1_0_0": {
    definitionId: "model-spin-off-model", module: "spin_off", tag: "spin-off-1.0.0",
    sourceRevision: "475908a2c524099807b127ce323b7877deb8605e",
    declarationDigest: "1330be6ac4ce0e987813fb0a910bd40ff6a40f70184b8cf75f09e602cf1e6386",
    dependencies: ["debt", "cap_table", "waterfall", "discounting"],
  },
  "carve-out-1_0_0": {
    definitionId: "model-carve-out-model", module: "carve_out", tag: "carve-out-1.0.0",
    sourceRevision: "475908a2c524099807b127ce323b7877deb8605e",
    declarationDigest: "5cf8985cbc607e31d54088040c40a7422e8b779cf51f5c81ff72a666c9077b73",
    dependencies: ["debt", "spin_off", "cap_table", "waterfall", "discounting"],
  },
  "startup-1_0_0": {
    // GF-M31's admitted producer (entry `startup_model`); declaration and producer last changed at this revision.
    sourceRevision: "2abe4c40457c3ecf4fc5372892b9a078a11c73db",
    definitionId: "model-startup-financial-model", module: "startup", entry: "startup_model", tag: "startup-1.0.0",
    declarationDigest: "639029ea95adcfdc901e502ac88d9d4c7833c2fe0b9b2a60abd6c49dfe728b1c",
    dependencies: ["debt", "runway", "working_capital"],
  },
  "vc-valuation-1_0_0": {
    // GF-M32 imports its field checks from `debt` and its exact ratios from `discounting`.
    definitionId: "model-vc-method-valuation", module: "vc_valuation", tag: "vc-valuation-1.0.0",
    declarationDigest: "37d872e340c3799283ce5616777d0f8f0b18487a762ed0d12df73de563ea5268",
    sourceRevision: "2abe4c40457c3ecf4fc5372892b9a078a11c73db", dependencies: ["debt", "discounting"],
  },
};
const moduleHashes: Record<string, string> = {
  ...fundRuntime.moduleHashes,
  __init__: "363980e4e5217ada9858ec7a9153a181a396396af86cd72c057c6f05f066353b",
  cash: "4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f",
  grounding: "ba3a5972b90fe10feb162934d77bd9a6bc6ff71b27ff3d11890efa09c07c34a8",
  irrbb: "89659e006ef6f59aad84cb46194bbd45850537390afd126c07336021c915b099",
  reference_common: "92756ad81238b21b7dcd78ed8a7e3262a61d87755ed7ebc03779197f09e1047c",
  debt: "18276846e0c79251db3592852e7f48a186d57b2ea0c1b8979fa636510a4d353e",
  cap_table: "13e8cc0364e68d18dcf2e99e56135548fc60ae88b05e61c05a21dd647ed8f985",
  discounting: "0eab1f18be249193f5f89490cb1cccc44ab2e630fdc719fa14cab9d7381ba05f",
  follow_on: "5b194c403e469336d5f4e8a7add7b683c4fa55e88a9dd0d4df0ae452687fefb2",
  capital_budgeting: "0e296de5a76223256ba276ec8d5f517c5b8487af7beb503e81ef31a5fc0942c8",
  capital_budgeting_101: "9133ae4e0975850d919a77e2c84a887fd41100d1eb5250f7bb52cf0e0658118a",
  waterfall: "011dae66a4615a70a6830d497373fe30ed780183840a68fc7450dd1f2fe48221",
  liquidation: "146513091a4fb0e83bf400e3998976ff7853d4fc228daec6ea3698b9d5dedeb1",
  recapitalization: "261a1cbe56f352781e25b85072efc2f3ce8f4179f74e247db5e5cee164620694",
  real_options: "35bc7359082ef884ad284b54a68f628e275bf7c99653c64bfc028f69bfb72209",
  runway: "0cdc98aabe7602421f2b05be8fb78b4e2a7a7fdf791ce66376289086ebc3a075",
  runway_worker: "ffd5ba9c7bae4af555000af59da8d134634ee5ad7826ad374fc7505bb417d8a8",
  spin_off: "6796201ec4836c95fd7d04887754a2b709d28f79e82e9433e6dd947e5d090638",
  carve_out: "304445efd92608da44657aaa2c82d5fcc764b5141f5089ad2af95760a9e9cecc",
  startup: "53ea9bfe9b8a040ceb1567f658b30b39df87e3083069fd4b7f2055ca1afb4a01",
  vc_valuation: "9da59aef0cb1cd99f89cbb0e894e8a52cf41cacff189fe75d05d7bcc87e06017",
  growth_equity: "4242d56e7b11b3cd481e3c66a440baa698fd2aee034b03d63a3eb711e3c695a3",
  vc_portfolio: "0807d67ce6a7a6db3c3935e51c8c152bbed3fddd7b77999a3c179a15a00f5393",
  liquidity_stress: "875cc18907b8bbf16675e5d6d36856b860f54daa5a676d47a4bf14da8ddfc208",
  portfolio_math: "c4e6a30f885ef5b8a05f5504730c5af1666bee880b0ca8c6ad8dfd0555fc51fc",
  portfolio_optimiser: "129680e6fb75180270c2426a5394f5647df3b2ef79d624240dd97366b0bb01e3",
  risk_parity: "673ebe12a7a8e1ee2548ce1bd29b045480f00cc29d3a730d8b0bdcf996983bf8",
  fund_performance_101: "a0a77e55ccd81ca59c83fd6a8dda88875510af5a026ece67af813444a348a2da",
  fund_performance: "2eee47c886329768bcdac977e013fc7247edfd988ff0cb28a0a2030c1634dd23",
  sparse_dated_returns: "776166804f53bac8a74d2ab81c6e87eb08f637432917f325b25d6b13eb956e31",
  project_finance: "221030b2df6be12d4ca55bc6425023f40974f1283b95b5a809cfb2631b3ce3b5",
  ipo: "bb986d9a6cd1350964353cb82ac79f028ad7ad3b78ced05b12f23b82a7e7f4e9",
  infrastructure: "e9a8d39eee9c7e0ffad508731b26402cfc9763a1c1de40d4d86c3b40a6310294",
  re_development: "05ee9d3273131966fbb86e937719e6c76c111121e85cbe9baf06329803c54ae1",
  real_estate: "4995dd4635da06900af4b61dc2e6c86c180b475a8a6d93e9a0e0be5a574223cc",
  purchase_allocation: "0bcbb992862ad878b629ab28a93ffa6768e7384d94f0177724028fea3f75263b",
  merger: "3dc3abac120f0c3438d919f1721586d2af5765a9466daf1886cdea79eaa1a7c4",
  accretion_dilution: "225488b0ff69298bc472c569849ce058cf42d8f23805405adf7c74f1ec48b408",
  lbo: "0957d99edc0a90d1d4517414d3b85d8cc3df1e1c9614c75e242bafd4f5edfaba",
  merger_arbitrage: "a96cb754061c74bc4c28a9cd22bb14271a2b27e35de4ea4e84a4ef66d8891b34",
  market_making: "a22e489e1b8b76232d9cc239a8cb2c8510e523d9703b4e037e689dac7983e77d",
  conversion: "1b13872c453abd506ca30e48e2914b6ffb308f7e03e2a9e6def8ebc1a5752f9b",
  execution_sim: "fe5b812aab97930b31735801e2165bf4ca76067468bd9828a3899ab9d53537a1",
  pairs_financing_110: "31b526d263163a59d327c49a9e87aedfb9be030803d4ce3921d647fc5379b88d",
  paper_book_execution: "eb4dc8aa7348b379bb727bab89337ba1b5e873723639d27b9f8fa717c89e9be1",
  strategy_construction: "44cc482db23082de5290df61bbfa84f1336bf8f63fbe093420542780e1227b16",
  strategy_joint_lots: "0b62741056429ad7bc7e6e0e110754bc5b96a585eba3197670b98c9316b10329",
  strategy_nonlinear_costs: "8377de2812ff2bec9769719930d3caf97d0b347a8088598b38770632a1a2003c",
  strategy_outcomes: "71d8ab995cde84839c4f6611baf0c524e045005e560516daaeeee0db233e6b4a",
  forecast_common: "ef8438dcbc7be2adc02c7bb952f5ee4d3058a35b41af9f8ef7192551f1590fb9",
  glm_fit: "68504c989576fe258942c7ee6f199e20ab07165fe77c87191ee718607163dc77",
  mortgage_dated_path: "beaa408b384998d68c0b4df6923ad446c7a0915b4ed90c23c4fbfac7299ff417",
  mortgage_hazard: "ff61cae7f4f61ec60b6376c5fb18164ed8e95ea7bcc536a06fdf52e2b7489f1d",
  yield_curve: "355c986481bc9c4d4b0c06c85b0a213cdb26ea548884485e57288f9cfde23c8f",
  yield_curve_forecast: "83c8aff1b7de56824599d7c2f9459193cfa31abe08505ef7915147497388b29c",
  breakout: "a462cd09fab78f9b128fa0461e6ec95b4455bf9fb7875a77b5411730382c6202",
  directional_common: "6cda73bb843566f40f29add5039527a55062d51f3ba0d407b9d0be46a7916d1e",
  breakout_freshness: "b3b3d6970bb51ff84c6b10bf9acf78f28ee0a8fa29e1c98fe35614ceb2152773",
  macro_signal: "f4adf1c63eceac99c4d5df0791f0d01d0dee26ab672cd51fec38b8e9fdb35fcb",
  macro_signal_110: "234cdaaf65adba07d8c7ae34feb21ef58ed332889b533e01755bbdf4ccd952ba",
  macro_signal_120: "f8a6cbf73216b270bd1ae0dbe469c3ea40ffd6e7471a1a14a9c088423eb25baa",
  payment_router: "25f16a81bbee2a38e1565ae79fa9951532c67e1eb1645b1bb7697b2d92b58a19",
  vendor_risk: "a5129619eb0de15ab01e0bd5ef99acff9aed728abc2dd80c45ff37692ce7257b",
  vendor_risk_coverage: "063353176d911e5ec7f0d2e176a9c67538a1374de25aeed3e7ca941cc7322e1a",
  vendor_risk_120: "de09da1b3404feb2e64b0b1d921a6b9bc88d3493b23494c41f4fec2dcb90a35f",
  latency_probe: "adaf829766c7fd5a6677c4c6fd9052f4f07ea677fc824c93a15e54848f23b7e4",
  trade_doc_110: "660aaa7cb2e2dafb5be2912c2907be0bb61644eca8a9f1047d738d135ec44227",
  trade_doc_bundle: "c273b04057d188885b520615fbf98c4a2851bce893ac23c11f5ef286a1b19689",
  trade_doc_presentation: "f44421e3faf3303d5d0492eb8b0fbb6f66a62720db8c08eefa3789a75ba59cb6",
  trade_doc_recon: "246503bb28185a6d2e2162030ac53611960001d1f0d209924c38e3d68f992e45",
  trade_doc_120: "7bb6e7cb34b5f1658e87de499838c8dc996839c770ddfafcebde2411a72bb962",
  filing_sentiment: "f01d4fe03546bf66e92eec0f997a6f0ee81d4fe34f65ad3d8542b1286d2cc06b",
  filing_sentiment_110: "b3e336e02d4c81e3925be6de3068f5d51086b5cab65122d6f6430276dacf63f8",
  commodity_flow_interface: "8f19d58f3fab6b2e76a7a9b4adc5d38188b7eef235c1da082f67c6820276d418",
  commodity_flows: "5ade9d9e1a30eeb0a183dbc69d6cc000d83081a5af4fd70e65b2c524aa52ebe6",
  commodity_flow_110: "c29f1e64ce2841df3be6f0f8f42ffd05ca7c3d49a131e2261c73e01e4a827863",
  reversal_detector: "6882f4a9965dbee116714638ecfba1b84da5250349318a66c7c629510afc672a",
  reversal_detector_110: "08807ccbf462a52dc95ed5a6a97b2431fbe4c4473d7a7884604fc6a622df7bed",
  reversal_detector_120: "535fe81bbbfd211fe74a3375de8c4d11e251e712d5a558e7fdcebca75c603f14",
  cross_sectional_reversion: "1eb43874e475c20eb2959dff0471514139c3f384800a6a368ba0529b9ea299d0",
  cross_sectional_reversion_110: "a2dd3603180899efda49327958a8494f3678527a383f4dc605cb31d0f0bf6808",
  position_accounting: "feb9fbc276c1748263f3ffec0826820c388c84d7b5f9104de59e9f86cbc55a90",
  cross_sectional_reversion_120: "ed1852d3e6f9c47cc3770978cd493ea2feb582f3c915883df633d19389bee83e",
  multifactor_ranking_110: "7790153251525f01a6d1a65d63e68835d1d0e32797a79e6598ea484014f0847d",
  ranking_eval: "b35983814f82d99661e54b0855cc8546c1551987714612bf613dde7c96e4f7f7",
  multifactor_ranking_120: "f81679c804deb860a4d8a2bbb9a71e02eb7cfcd985bb47cb2c3cab78bca00267",
  value_low_vol: "d160bed7f965b6b24b6690eef640c1ab7b7624b1423659f46413f07f69b6f481",
  value_low_vol_120: "e1a2444794e4d5172d22061d18a7ffbaf149b04397687e5bd2390148398939e6",
  renewable: "fa0122a9386f1b8b2608d6edb11d89723873a4100a34202c58e0dc94bc298693",
  fx_triangular: "26385de604564d02c7e6cec439b8e0f303212dee39d46ebaa1a35599a2883abf",
  fx_triangular_110: "12276521cffd3d656ff7a18cf376ff15841072c8505cc52ac57e2cdd2bb6486f",
  calendar_spread: "2325882ed398025f6a9e715f306eaae514e9232b070bc38bd0a93c5fe18277e6",
  calendar_spread_110: "03dde404423403878f3d41a2339d2754b5c4cc0f8bbe20d47c9301cd6fe10abb",
  calendar_spread_120: "e5632bbd86c3a96ed44b85676ff3fc6386b512d9571e82d5d3f212c1d6f0c54a",
  calendar_spread_130: "179fd937936d3cab9450f3245f709ea3139bf67deff800cfd16a118511829d75",
  credit_memo_facts: "0f7f2e50f343c3b0a83a7c08accf400e7373a244b815752606c7f01b8583f493",
  credit_memo_thresholds: "0de345ac738b4302e9c8bf73318efd29b47730396e238dfaf2dc28ba62b52653",
  mbo: "62b50707d12ff08b6b6d11407c164c32c81115e97640df8e8fb6f05733739180",
  hft_signal: "718c276b9211d5395e4f3bc4593ba554bbe835468edec944a5b1c40ff914aa8e",
  hft_exact_clock: "80dbbfafdcea36074ada344e3d34b07951e535af5794634a918d39b23808786b",
  esg_materiality: "8f374d39c59344cd94f9bd1cef94ed68653e3aee3fe4d36397c3a6ed770067e4",
  esg_materiality_110: "6bc4a2b7795da2bad40402521970b5b5a42bc497be32d92442ae9d48c2b0b5ab",
  esg_materiality_120: "511a425eb013f33248eaadd1e8a6f0a2102c3867bcf73327a603d2e7dbca5837",
  regulatory_change: "866c6f7774a75b414ffd5736701f057d809bec73c712bf66f0008ca489d67c07",
  regulatory_change_110: "1349aef5b220402bdf034720fe45fa7daaceb21c64b30419ae465252c577e13e",
  regulatory_change_120: "aa83a39b99342e29a054f724004d33450b502535389fd3571d2216e3d3338b6c",
  monte_carlo: "712dd169623a6937a554797d8c1b8dd22428fa7de52f5c524408dbc37c29e22b",
  monte_carlo_110: "da947f5dce4f581c9383429a7da45943f98c09c8ea2b20d31d1998bbc3ebb23d",
  reserving: "23066fc5ef322a718a2d98373d42838181e75e769f8dfcfb77794f249c2670af",
  reserving_110: "d45f83822ddfc2f0135906998963cd5f0b3d8d542d0f18895edb0f07935cc7c2",
  dated_returns: "ed4222f26d63663e59233d06acee2043d3f18e55de2c1f6f855a6830db85e661",
  securitization: "265d1678e8bcb87c011e7f2a30f3f4274aca3e43eedf6b8384cb3b3f3bea837e",
  securitization_120: "511db86e3b525dbde82288689d905e93bfd9c9937ac664caa1e01db69d5392a3",
  stat_arb: "0eaaf02e42082d89998cf80d22c10d345487b8e36455912c96b137013ab2f8cf",
  stat_arb_causal: "9418e10416921aaa12977bf314b627c9cc2ee2735f3f1a556fb9ece5b057e397",
  strategy_common: "10a575985ec3393779d213850008103f4824de5766ada7ff2978a72cc08504c4",
  fixed_income_arb: "be96cc8151ebf5951fb79c577fcbaa2d5cc1973e2d56fb809138e3c39e479f03",
  fixed_income_arb_101: "2aa852f4c639335b1a9f967a8b67efbd42295fea959d19d15f284b17572e90ff",
  depeg_monitor: "6f37a6cbf1c047f72a7695a35c088298e963440b99643c0e16040b64c66173c5",
  quote_iv: "3a65656b655dafc16584633dcc8e3b5f64811e8643d40fb5eb25f7d2e022b877",
  deposit_behavior: "420918ba557ae8975e4991c8756c6e1a416a1aeffc8cdb4f497cd15ff26cb51a",
  lp_treasury: "e80850c095468cab42e84820db423e7e4a5dba0b4de8cec283a54a83ad25494e",
  lease_buy: "694a37cf6744b59239b2a46269e8b858a2ac6f6edb7733622974572b59982209",
  working_capital: "bcdf8bc7ff7dbd879b689b74a6cd79aa3c484c186095298d5ff6fbf278e3ef28",
};
const run = `
import importlib, json, sys
sys.path.insert(0, sys.argv[1])
from gefi_quant.cash import NumericalError
module = importlib.import_module("gefi_quant." + sys.argv[2])
try:
    result = getattr(module, sys.argv[3])(json.load(sys.stdin))
    json.dump(result, sys.stdout, separators=(",", ":"), allow_nan=False)
except NumericalError as error:
    print(error.code, json.dumps(str(error.field)[:512]), sep="\\n", file=sys.stderr)
    sys.exit(2)
`;

const runRunway = `
import sys
sys.path.insert(0, sys.argv[1])
from gefi_quant.runway_worker import main
raise SystemExit(main())
`;

/** Fund keeps debt ahead of the primary module; runway and others keep main's dependency order. */
const loadedModules = (spec: CatalogueSpec) => spec.contract === "fund"
  ? ["__init__", "cash", "debt", spec.module, ...spec.dependencies]
  : ["__init__", "cash", spec.module, ...spec.dependencies];

/** The files behind each route, and the commit that its runs name as their source (#2323). */
export const valuationSources = () => Object.entries(catalogue).map(([id, spec]) => ({ id, sourceRevision: spec.sourceRevision, files: [
  { path: `declarations/${spec.declaration ?? spec.tag}.json`, sha256: spec.declarationDigest },
  ...loadedModules(spec).map(name => ({ path: `gefi_quant/${name}.py`, sha256: moduleHashes[name]! })),
] }));

export const valuationArtifactBytes = 4 * 1024 * 1024;
export const supportsValuationVersion = (versionId: string) => Object.hasOwn(catalogue, versionId);

export type ValuationProducer = {
  definitionId: string;
  tag: string;
  sourceRevision: string;
  sourceDigest: string;
  engine: ModelVersion["engine"];
  configuration: ModelVersion["configuration"];
  environmentDigest: string;
  /** What a manifest v2 records of the runner: the interpreter and every module it loads beyond the standard library. */
  runtimeProfile: ManifestBodyV2["runtimeProfile"];
  dependencies: ManifestBodyV2["dependencies"];
  /** #1278: whether this version needs a bound dataset. Undefined while its declaration has no accountability record. */
  dataRequirement: DataRequirement | undefined;
  /** What a screen needs to know about this version, read from the pinned declaration above. */
  contract: ModelContract;
  produce(input: Record<string, unknown>, signal?: AbortSignal): Promise<{ output: unknown; exitCode: 0 } | { reason: string; exitCode: number | null; place?: string | null }>;
};
export type ValuationProducers = ReadonlyMap<string, ValuationProducer>;

const Requirement = z.enum(["none", "snapshot"]);
const Accountability = z.object({ declarationSha256: z.string(), dataRequirement: Requirement });

/** The version's declared data need (#1278): inline in its declaration, or in a companion record, which must name that declaration. */
async function dataRequirement(tag: string, declaration: Buffer, declarationDigest: string): Promise<DataRequirement | undefined> {
  const inline = (JSON.parse(declaration.toString("utf8")) as { dataRequirement?: unknown }).dataRequirement;
  if (inline !== undefined) return Requirement.parse(inline);
  const text = await readFile(new URL(`declarations/accountability/${tag}.json`, quant), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return;
    throw error;
  });
  if (text === undefined) return;
  const record = Accountability.parse(JSON.parse(text));
  if (record.declarationSha256 !== declarationDigest) throw new Error("valuation_accountability_mismatch");
  return record.dataRequirement;
}

/** The input schema as a check of shapes. Its conditions between fields are left out, because the reader does not know them: what this refuses, the schema refuses too. */
export const inputShape = (schema: unknown) => z.fromJSONSchema(JSON.parse(JSON.stringify(schema, (key, value: unknown) =>
  ["if", "then", "else"].includes(key) ? undefined : value)) as Parameters<typeof z.fromJSONSchema>[0]);

export async function valuationOptionsFromEnvironment(env: NodeJS.ProcessEnv): Promise<ValuationProducers | undefined> {
  const python = env.GEFI_VALUATION_PYTHON;
  if (python === undefined) return;
  if (!isAbsolute(python)) throw new Error("valuation_python_absolute_path_required");
  const runtime = await runProducerCommand(python, ["-I", "-S", "--version"], 4096);
  if (runtime.exitCode !== 0 || !/^Python 3\.(?:1[1-9]|[2-9][0-9])\./.test(runtime.stdout)) {
    throw new Error("valuation_pinned_runtime_unavailable");
  }
  const executableDigest = await bytesDigest(await readFile(python));
  const environmentDigest = await digest("valuation-python-environment-v1", {
    python: runtime.stdout.trim(), executableDigest, arch: process.arch, platform: process.platform,
  });
  return new Map(await Promise.all(Object.entries(catalogue).map(async ([id, spec]) => {
    const declaration = await readFile(new URL(`declarations/${spec.declaration ?? spec.tag}.json`, quant));
    if (await bytesDigest(declaration) !== spec.declarationDigest) throw new Error("valuation_declaration_unapproved");
    const contract = spec.contract === "fund" ? fundCashContract(JSON.parse(declaration.toString("utf8"))) : undefined;
    // GF-M32 declares closed JSON input and output schemas in its pinned declaration.
    const declared = spec.module === "vc_valuation" ? JSON.parse(declaration.toString("utf8")) as {
      inputSchema: Parameters<typeof z.fromJSONSchema>[0]; outputSchema: Parameters<typeof z.fromJSONSchema>[0];
    } : undefined;
    const inputSchema = declared && z.fromJSONSchema(declared.inputSchema);
    const outputSchema = declared && z.fromJSONSchema(declared.outputSchema);
    const names = loadedModules(spec);
    // The list above already has `cash`. A repeated name would only show later, as a refused run.
    if (new Set(names).size !== names.length) throw new Error("valuation_producer_module_repeated");
    const entries = await Promise.all(names.map(async name => {
      const bytes = await readFile(new URL(`gefi_quant/${name}.py`, quant));
      if (await bytesDigest(bytes) !== moduleHashes[name]) throw new Error("valuation_producer_source_unapproved");
      return [name, bytes] as const;
    }));
    const requirement = await dataRequirement(spec.tag, declaration, spec.declarationDigest);
    const primary = entries.find(([name]) => name === spec.module)![1];
    const shape = () => inputShape(producer.contract.inputSchema);
    const producer: ValuationProducer = {
      definitionId: spec.definitionId, tag: spec.tag, sourceRevision: spec.sourceRevision, environmentDigest,
      runtimeProfile: { interpreter: runtime.stdout.trim(), executableSha256: executableDigest, arch: process.arch, platform: process.platform, imageDigest: null },
      // `-I -S` with the pinned module copies below: no site-packages, so the modules are the whole dependency set.
      dependencies: { kind: "stdlib_only", modules: names.map(name => ({ name: name === "__init__" ? "gefi_quant" : `gefi_quant.${name}`, sha256: moduleHashes[name]! }))
        .sort((a, b) => a.name.localeCompare(b.name)) },
      dataRequirement: requirement,
      contract: modelContract(JSON.parse(declaration.toString("utf8")), requirement),
      sourceDigest: await digest("valuation-module-set-v1", Object.fromEntries(names.map(name => [name, moduleHashes[name]]))),
      engine: { id: `gefi_quant-${spec.module}`, sha256: moduleHashes[spec.module], bytes: primary.length, mediaType: "text/x-python" },
      configuration: { id: `${id}-declaration`, sha256: spec.declarationDigest, bytes: declaration.length, mediaType: "application/json" },
      async produce(input, signal) {
        if (signal?.aborted) return { reason: "valuation_request_cancelled", exitCode: null };
        try { contract?.input(input); } catch { return { reason: "FUND_INPUT_CONTRACT", exitCode: null }; }
        if (inputSchema && !inputSchema.safeParse(input).success) return { reason: "valuation_input_invalid", exitCode: null };
        if (await bytesDigest(await readFile(python)) !== executableDigest) return { reason: "valuation_python_changed", exitCode: null };
        const dir = await mkdtemp(join(tmpdir(), "gefi-valuation-"));
        try {
          const packagePath = join(dir, "gefi_quant");
          await mkdir(packagePath, { mode: 0o700 });
          await Promise.all(entries.map(([name, content]) => writeFile(join(packagePath, `${name}.py`), content, { mode: 0o600 })));
          const entrypoint = spec.module === "runway" ? runRunway : run;
          const entry = spec.entry ?? spec.module;
          const result = await runProducerCommand(python, ["-I", "-S", "-B", "-c", entrypoint, dir, spec.module, entry],
            valuationArtifactBytes, canonical(input), signal);
          if (signal?.aborted) return { reason: "valuation_request_cancelled", exitCode: result.exitCode };
          if (result.stopped) return { reason: `valuation_${result.stopped}_limit_reached`, exitCode: result.exitCode };
          if (result.exitCode !== 0) {
            const [code = "", named = "null"] = result.stderr.trim().split("\n");
            if (result.exitCode !== 2 || !/^[A-Z_]{1,64}$/.test(code)) {
              // Some engines stop with an error on a missing field or a wrong shape. The published schema can then say where.
              const wrong = shape().safeParse(input).error?.issues[0];
              return wrong ? { reason: "valuation_input_invalid", exitCode: result.exitCode, place: inputPlace(producer.contract.inputSchema, wrong.path.join(".")) }
                : { reason: "valuation_producer_execution_failed", exitCode: result.exitCode };
            }
            return { reason: code, exitCode: result.exitCode, place: inputPlace(producer.contract.inputSchema, JSON.parse(named)) };
          }
          if (spec.module === "runway" && result.stderr !== "") {
            return { reason: "valuation_producer_response_invalid", exitCode: 0 };
          }
          try {
            // Python writes a zero amount with a minus sign as -0.0. It is the same number, and a stored record holds only one zero.
            const output: unknown = JSON.parse(result.stdout, (_, value: unknown) => Object.is(value, -0) ? 0 : value);
            await contract?.output(output, input);
            if (outputSchema && !outputSchema.safeParse(output).success) return { reason: "valuation_producer_response_invalid", exitCode: 0 };
            return { output, exitCode: 0 };
          } catch {
            return { reason: "valuation_producer_response_invalid", exitCode: 0 };
          }
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      },
    };
    return [id, producer] as const;
  })));
}
