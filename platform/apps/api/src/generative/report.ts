import { AccessError } from '../authorization.js';
import { z } from 'zod';
import { canonical } from '@gefi/schemas/domain/common';
import type { DraftPolicy } from './service.js';
import { evidenceClasses, reconciliationStatus } from './grounding.js';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const configuration = z.object({
  kind: z.enum(['board', 'lp']),
  investorScope: id,
  performanceRunId: id,
  markSnapshotId: id,
  commentaryVersion: id,
}).strict();

export const reportPolicy: DraftPolicy = {
  experimentId: 'GF-M78',
  authorize(admission, context) {
    const config = configuration.parse(context.configuration);
    if (!admission.permissions.includes(`reports:${config.kind}:${config.investorScope}:read`)) {
      throw new AccessError(403, 'report_recipient_scope_required');
    }
  },
  validate(context, sources) {
    const config = configuration.parse(context.configuration);
    if (sources.some(source => canonical(source.payload.period) !== canonical(context.period))) {
      throw new Error('report_period_mismatch');
    }
    if (sources.some(source => source.manifest.body.parameters.investorScope !== config.investorScope)) {
      throw new Error('report_investor_scope_mismatch');
    }

    const role = (name: string) => sources.filter(source => source.manifest.body.parameters.evidenceRole === name);
    const performance = role('performance');
    const [engine] = performance;
    if (performance.length !== 1 || engine.receipt.runId !== config.performanceRunId) {
      throw new Error('pinned_performance_run_required');
    }
    if (role('marks').some(source => source.manifest.body.parameters.markSnapshotId !== config.markSnapshotId)) {
      throw new Error('corrected_mark_snapshot_mismatch');
    }
    if (engine.manifest.body.parameters.markSnapshotId !== config.markSnapshotId) {
      throw new Error('performance_mark_snapshot_mismatch');
    }
    if (role('commentary').some(({ manifest }) =>
      manifest.body.parameters.commentaryVersion !== config.commentaryVersion || manifest.body.parameters.reviewed !== true)) {
      throw new Error('approved_commentary_required');
    }

    const figures = engine.payload.facts.filter(fact => fact.qualifiers.includes('performance_metric')).map(fact => {
      const fee = fact.qualifiers.filter(q => q === 'gross' || q === 'net');
      const realisation = fact.qualifiers.filter(q => q === 'realised' || q === 'unrealised');
      if (fee.length !== 1 || realisation.length !== 1) throw new Error('gross_net_or_realisation_ambiguous');
      return {
        sourceId: engine.sourceId, factId: fact.id, metric: fact.metric, value: fact.value,
        unit: fact.unit, currency: fact.currency, feeBasis: fee[0], realisation: realisation[0],
      };
    });
    if (!figures.length) throw new Error('performance_figures_unavailable');

    const currencyBasis = new Set(figures.flatMap(figure => figure.currency === null ? [] : [figure.currency]));
    const reconciliation = reconciliationStatus(performance) === 'engine_reconciled'
      ? 'engine_reconciled' : 'unavailable_or_failed';
    const missing = ['cash_flows', 'marks', 'commentary'].filter(name => !role(name).length);
    const approvalBlockedReasons = missing.map(name => 'missing_' + name);
    if (reconciliation !== 'engine_reconciled') {
      approvalBlockedReasons.push('performance_reconciliation_unavailable_or_failed');
    }
    if (currencyBasis.size > 1) approvalBlockedReasons.push('performance_currency_mismatch');

    return {
      ...config, figures, reconciliation, evidenceClasses: evidenceClasses(sources),
      sections: ['performance', 'cash_flows', 'marks', 'fees', 'risks', 'commentary'].map(name => ({
        name, status: missing.includes(name) ? 'missing_information' : 'source_bound',
      })),
      missingInformation: missing.map(name => ({ role: name, status: 'missing_source' })),
      approvalBlockedReasons,
      distribution: 'not_performed',
      standardsCertification: 'not_established',
    };
  },
};
