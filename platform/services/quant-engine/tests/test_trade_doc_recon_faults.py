"""Rules of trade-doc-recon-1.0.0 that no quant-engine test checked before (#1236, #126)."""
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.trade_doc_recon import _money, _party, reconcile_documents
from test_trade_doc_recon import BL, INV, LC, bundle, by_rule, check, fld, fr


class TradeDocReconRules(unittest.TestCase):
    def refused(self, config, code, field):
        with self.assertRaises(NumericalError) as raised:
            reconcile_documents(config)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def with_check(self, *args, **over):
        c = bundle(**over)
        c['ruleSet']['checks'] = [check(*args)]
        return c

    def test_an_amount_has_a_limit_of_ten_to_the_eighteenth_minor_units(self):
        self.assertEqual(_money('USD 10000000000000000.00', {'USD': 2})[0]['amountMinor'], '1000000000000000000')
        self.assertEqual(_money('USD 10000000000000000.01', {'USD': 2}), (None, 'out_of_range'))

    def test_every_legal_form_at_the_end_of_a_name_is_removed(self):
        self.assertEqual(_party('Acme Co. Ltd.', {'CO', 'LTD'})[0]['name'], 'ACME')
        self.assertEqual(_party('Co Acme Ltd', {'CO', 'LTD'})[0]['name'], 'CO ACME')

    def test_a_check_refuses_a_kind_or_tolerance_it_cannot_use(self):
        tolerance = {'lower': '0', 'upper': '0'}
        self.refused(self.with_check('DATES', 'within_tolerance', (BL, 'shipmentDate'), (LC, 'latestShipmentDate'), tolerance),
                     'CHECK_KIND_MISMATCH', 'ruleSet.checks[0]')
        self.refused(self.with_check('PORTS', 'equal', (BL, 'portOfLoading'), (LC, 'portOfLoading'), tolerance),
                     'TOLERANCE_NOT_ALLOWED', 'ruleSet.checks[0].tolerance')

    def test_required_types_and_rule_ids_are_unique(self):
        c = bundle()
        c['requiredDocuments']['documentTypes'] = [INV, BL, INV]
        self.refused(c, 'DUPLICATE_DOCUMENT_TYPE', 'requiredDocuments.documentTypes')
        c = bundle()
        c['requiredDocuments']['ruleId'] = 'BL-LC-REF'
        self.refused(c, 'DUPLICATE_RULE_ID', 'ruleSet.checks.ruleId')

    def test_a_source_box_has_a_width_and_a_height(self):
        for box in (['0.1', '0.2', '0.1', '0.25'], ['0.1', '0.2', '0.4', '0.2']):
            self.refused(bundle(inv={'amount': fld('amount', 'USD 1', bbox=box)}), 'INVALID_SOURCE_BBOX',
                         'documents[0].fields[0].source.bbox')

    def test_a_document_received_on_the_cutoff_day_is_used(self):
        r = reconcile_documents(bundle(bl_received='2026-03-20'))
        self.assertEqual((r['withheldAfterCutoff']['count'], r['missingDocuments']), (0, []))
        self.assertEqual(reconcile_documents(bundle(bl_received='2026-03-21'))['missingDocuments'], [BL])

    def test_the_lower_tolerance_is_below_and_the_upper_above(self):
        # The credit is USD 100,000. With 10 % below and 5 % above, 90,000 to 105,000 is allowed.
        for amount, status in (('90,000.00', 'consistent'), ('89,999.99', 'discrepancy'),
                               ('105,000.00', 'consistent'), ('105,000.01', 'discrepancy')):
            c = self.with_check('AMT', 'within_tolerance', (INV, 'amount'), (LC, 'amount'), {'lower': '0.1', 'upper': '0.05'},
                                inv={'amount': fld('amount', 'USD ' + amount)})
            result = by_rule(reconcile_documents(c))['AMT']
            self.assertEqual(result['status'], status, amount)
            self.assertEqual([fr(result['bounds'][k]) for k in ('lower', 'upper')], [9_000_000, 10_500_000])

    def test_a_zero_reference_gives_a_result_without_a_deviation(self):
        c = self.with_check('QTY', 'within_tolerance', (INV, 'quantity'), (BL, 'quantity'), {'lower': '0', 'upper': '1'},
                            bl={'quantity': fld('quantity', '0 KG')})
        result = by_rule(reconcile_documents(c))['QTY']
        self.assertEqual((result['status'], result['reasons'], result['deviation']), ('discrepancy', ['above_tolerance'], None))


if __name__ == '__main__':
    unittest.main()
