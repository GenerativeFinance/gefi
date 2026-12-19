"""Saved synthetic residency rule/evidence context; not a reportability decision."""
from copy import deepcopy
from .cash import day, NumericalError
from .reference_common import fields, identity, metadata
from . import tax_residency as core

VERSION = 'tax-saved-rule-context-1.0.0'
SCOPE = 'synthetic_unreviewed_not_jurisdiction_law'


def fingerprint(value):
    """Existing model-local configuration serializer, explicitly wrapped payload."""
    return metadata({'requestedAssurance': 'none', 'payload': value}, 'GF-M16', VERSION)['configurationSha256']


def _source(source):
    fields(source, 'documentId revision publishedOn ruleSetRef paragraphRefs scope', 'ruleSource')
    fields(source['ruleSetRef'], 'id version', 'ruleSource.ruleSetRef')
    for value in (source['documentId'], source['revision'], *source['ruleSetRef'].values()):
        identity(value, 'ruleSource.identity')
    day(source['publishedOn'], 'ruleSource.publishedOn')
    refs = source['paragraphRefs']
    if not isinstance(refs, list) or not 1 <= len(refs) <= 20:
        raise ValueError('supplied_paragraph_references_required')
    for ref in refs:
        identity(ref, 'paragraphRefs')
    if len(set(refs)) != len(refs) or source['scope'] != SCOPE:
        raise ValueError('synthetic_unreviewed_source_required')


def save_tax_result(configuration, rule_source):
    fields(configuration, 'asOfDate period ruleSets ruleSetRef facts requestedAssurance', 'savedTax.configuration')
    _source(rule_source)
    if rule_source['ruleSetRef'] != configuration['ruleSetRef']:
        raise ValueError('rule_source_reference_mismatch')
    if day(rule_source['publishedOn'], 'publishedOn') > day(configuration['asOfDate'], 'asOfDate'):
        raise NumericalError('RULE_PACK_NOT_AVAILABLE_AT_ASOF', 'ruleSource.publishedOn')
    result = core.classify_tax_residency(deepcopy(configuration))
    if result['computationStatus'] != 'computed_provisional':
        raise ValueError('computed_research_result_required')
    selected = next(r for r in configuration['ruleSets'] if {'id':r['id'], 'version':r['version']} == configuration['ruleSetRef'])
    facts = configuration['facts']
    supplied = [('presence', fact) for fact in facts['presence']]
    supplied += [(kind, fact) for kind, fact in facts.items() if kind != 'presence' and fact is not None]
    evidence = []
    for kind, fact in sorted(supplied, key=lambda item:item[1]['id']):
        evidence.append({'factId':fact['id'], 'kind':kind, 'sourceId':fact['sourceId'],
                         'recordedDate':fact['recordedDate'], 'suppliedFact':deepcopy(fact),
                         'availability':'withheld_after_asOfDate' if fact['id'] in result['withheldFactIds'] else 'available_as_supplied_not_independently_verified',
                         'usedByTrace':fact['id'] in result['factsUsed']})
    body = {'modelVersion':VERSION, 'classifierVersion':core.VERSION,
            'applicabilityDate':configuration['asOfDate'],
            'applicabilityBasis':'assessment_asOfDate_not_historical_travel_period_law',
            'period':deepcopy(configuration['period']), 'ruleSource':deepcopy(rule_source),
            'selectedRule':deepcopy(selected), 'configuration':deepcopy(configuration), 'result':result,
            'suppliedEvidence':evidence, 'ruleBodyConfigurationSha256':fingerprint(selected),
            'ruleSourceConfigurationSha256':fingerprint(rule_source),
            'evidenceConfigurationSha256':fingerprint(evidence),
            'reportability':'not_assessed', 'reviewStatus':'unreviewed',
            'scope':'public_synthetic_saved_result_not_authorized_project_or_practitioner_assessment'}
    return {**body, 'savedResultId':fingerprint(body)}


def validate_saved_tax_result(saved, selected_result_id):
    fields(saved, 'modelVersion classifierVersion applicabilityDate applicabilityBasis period ruleSource selectedRule configuration result suppliedEvidence ruleBodyConfigurationSha256 ruleSourceConfigurationSha256 evidenceConfigurationSha256 reportability reviewStatus scope savedResultId', 'savedResult')
    if saved['savedResultId'] != selected_result_id or save_tax_result(saved['configuration'], saved['ruleSource']) != saved:
        raise ValueError('saved_tax_result_does_not_match_selected_context')
    return deepcopy(saved)


def read_saved_tax_result(saved, selected_result_id, supplied_current_context=None):
    """Reopen exact historical context; supplied newer rules are hints, never replacements.

    No durable store, current permission or approved jurisdiction-pack service is
    supplied. Production owner must bind trusted selected identities and rights.
    """
    historical = validate_saved_tax_result(saved, selected_result_id)
    comparison = {'relation':'not_assessed', 'appliedToSavedResult':False, 'requiresIndependentReassessment':False}
    if supplied_current_context is not None:
        fields(supplied_current_context, 'ruleSource ruleSet', 'suppliedCurrentContext')
        source, rule = supplied_current_context['ruleSource'], supplied_current_context['ruleSet']
        _source(source)
        core._rule_sets([rule])  # Reuse accepted syntax validator; no new assessment/selection.
        if source['documentId'] != historical['ruleSource']['documentId'] or source['ruleSetRef'] != {'id':rule['id'], 'version':rule['version']}:
            raise ValueError('current_rule_document_or_reference_mismatch')
        same = source == historical['ruleSource'] and rule == historical['selectedRule']
        after = source['publishedOn'] > historical['applicabilityDate']
        future = rule['effectiveFrom'] > historical['applicabilityDate']
        relation = 'same_retained_context' if same else 'later_published_amendment_not_applied' if after else 'future_effective_rule_not_applied' if future else 'different_supplied_rule_not_applied'
        comparison = {'relation':relation, 'suppliedRuleSource':deepcopy(source),
                      'suppliedRule':deepcopy(rule), 'appliedToSavedResult':False,
                      'requiresIndependentReassessment':not same}
    return {'saved':historical, 'suppliedCurrentRuleComparison':comparison,
            'reportability':'not_assessed', 'practitionerSignOff':'not_performed',
            'limitation':'Supplied synthetic rules and facts only; current context never rewrites a saved result. Not tax advice or reportability assessment.'}
