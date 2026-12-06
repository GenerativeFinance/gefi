import copy
import unittest
from gefi_quant.commodity_flows import estimate_flows, estimate_flows_v1_1, evaluate_flows
from gefi_quant.cash import NumericalError


def obs(rid, vessel, source, quantity, unit='barrels', arr='2024-02-20T00:00:00Z', received='2024-02-21T00:00:00Z', err='0.1',
        load='ras-tanura', revision=None, cargo='crude'):
    return dict(recordId=rid, sourceId=source + '-feed', sourceType=source, vesselId=vessel, loadPort=load, dischargePort='ningbo',
                departedAt='2024-02-01T00:00:00Z', arrivedAt=arr, cargoClass=cargo, quantity=str(quantity), unit=unit,
                revisionOf=revision, receivedAt=received, relativeError=err)


def config():
    return dict(asOf='2024-03-10T00:00:00Z', canonicalUnits=dict(crude='barrels', lng='MWh'),
                conversions=[dict(cargoClass='crude', fromUnit='tonnes', toUnit='barrels', factor='7.33', sourceId='api-33-density')],
                corridors=[dict(id='gulf-asia', loadPorts=['ras-tanura'], dischargePorts=['ningbo'])],
                observations=[obs('ais-1', 'V1', 'ais', 2000000),
                              obs('cus-1', 'V1', 'customs', 270000, 'tonnes', received='2024-03-01T00:00:00Z', err='0.02'),
                              obs('cus-1r', 'V1', 'customs', 272000, 'tonnes', received='2024-03-15T00:00:00Z', err='0.02', revision='cus-1'),
                              obs('ais-2', 'V2', 'ais', 1000000, arr='2024-02-21T00:00:00Z', received='2024-02-22T00:00:00Z'),
                              obs('sat-x', 'V3', 'satellite', 900000, load='fujairah'),
                              obs('ais-3', 'V4', 'ais', 500000, arr='2024-02-27T00:00:00Z', received='2024-02-28T00:00:00Z')],
                coverage=[dict(corridorId='gulf-asia', week='2024-W08', fraction='0.9'), dict(corridorId='gulf-asia', week='2024-W09', fraction='0.3')],
                weeks=['2024-W08', '2024-W09'], minCoverage='0.8', overlapToleranceHours=24, requestedAssurance='none')


def cell(r, week, cargo='crude'):
    return next(x for x in r['cells'] if x['week'] == week and x['cargoClass'] == cargo)


class CommodityFlowTests(unittest.TestCase):
    def test_hand_dedup_conversion_and_interval(self):
        c = config(); before = copy.deepcopy(c); r = estimate_flows(c)
        self.assertEqual(c, before)
        w8 = cell(r, '2024-W08')
        # customs 270000 t * 7.33 = 1979100 bbl replaces the AIS duplicate; plus V2 1000000 bbl
        self.assertEqual(w8['estimate'], '2979100.000000000000')
        self.assertEqual((w8['interval']['lower'], w8['interval']['upper']), ('2839518.000000000000', '3118682.000000000000'))
        self.assertEqual(w8['voyages'], 2)
        v1 = next(v for v in r['voyages'] if v['voyageId'] == 'cus-1')
        self.assertEqual((v1['mergedRecordIds'], v1['conversion']), (['ais-1', 'cus-1'], 'declared:api-33-density'))
        self.assertEqual(r['counts'], {'notYetReceived': 1, 'supersededRevisions': 0, 'unmappedLane': 1, 'mergedDuplicates': 1})
        self.assertEqual(r['priceImpact']['status'], 'unavailable')
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_insufficient_coverage_is_null_not_interpolated(self):
        w9 = cell(estimate_flows(config()), '2024-W09')
        self.assertEqual((w9['coverageFlag'], w9['estimate'], w9['interval']), ('insufficient_coverage', None, None))
        self.assertEqual(w9['observedQuantity'], '500000.000000000000')
        lng = cell(estimate_flows(config()), '2024-W08', 'lng')
        self.assertEqual((lng['estimate'], lng['unit']), ('0.000000000000', 'MWh'))

    def test_late_revision_used_only_after_receipt(self):
        c = config(); c['asOf'] = '2024-03-20T00:00:00Z'; r = estimate_flows(c)
        self.assertEqual(cell(r, '2024-W08')['estimate'], '2993760.000000000000')  # 272000*7.33 + 1e6
        self.assertEqual(r['counts']['supersededRevisions'], 1)

    def test_new_version_excludes_provisional_arrival_until_confirmed(self):
        c = config()
        c['observations'] = [
            obs('planned', 'V1', 'ais', 200, received='2024-02-19T00:00:00Z'),
            obs('confirmed', 'V1', 'ais', 150, received='2024-03-01T00:00:00Z', revision='planned'),
        ]
        c['asOf'] = '2024-02-27T00:00:00Z'
        legacy = estimate_flows(c)
        self.assertEqual(legacy['modelVersion'], 'commodity-flows-1.0.0')
        self.assertEqual(cell(legacy, '2024-W08')['observedQuantity'], '200.000000000000')
        revised = estimate_flows_v1_1(c)
        self.assertEqual(revised['modelVersion'], 'commodity-flows-1.1.0')
        self.assertEqual(revised['counts']['provisionalArrival'], 1)
        self.assertEqual(cell(revised, '2024-W08')['observedQuantity'], '0.000000000000')
        c['asOf'] = '2024-03-01T00:00:00Z'
        revised = estimate_flows_v1_1(c)
        self.assertEqual(cell(revised, '2024-W08')['observedQuantity'], '150.000000000000')
        self.assertEqual(revised['voyages'][0]['voyageId'], 'confirmed')

    def test_new_version_missing_coverage_is_unavailable_even_at_zero_floor(self):
        c = config()
        c['coverage'] = []
        c['minCoverage'] = '0'
        revised = estimate_flows_v1_1(c)
        self.assertEqual(revised['priceImpact']['status'], 'unavailable')
        w8 = cell(revised, '2024-W08')
        self.assertEqual(w8['observedQuantity'], '2979100.000000000000')
        self.assertEqual((w8['coverage'], w8['coverageFlag'], w8['estimate'], w8['interval']),
                         (None, 'coverage_unavailable', None, None))

    def test_definitional_unit_conversion(self):
        c = config(); c['observations'] = [obs('m', 'V9', 'ais', '158.987294928', 'm3')]
        self.assertEqual(cell(estimate_flows(c), '2024-W08')['estimate'], '1000.000000000000')

    def test_unit_and_chain_validation(self):
        cases = []
        c = config(); c['observations'][0]['unit'] = 'MWh'; cases.append((c, 'CROSS_DIMENSION_CONVERSION_UNDECLARED'))
        c = config(); c['observations'][0]['unit'] = 'gallons'; cases.append((c, 'UNSUPPORTED_UNIT'))
        c = config(); c['observations'].append(obs('fork', 'V1', 'customs', 1, received='2024-03-02T00:00:00Z', revision='cus-1')); cases.append((c, 'REVISION_FORK'))
        c = config(); c['observations'][2]['receivedAt'] = '2024-02-25T00:00:00Z'; cases.append((c, 'REVISION_CHAIN'))
        c = config(); c['observations'][1]['receivedAt'] = '2024-02-19T00:00:00Z'; cases.append((c, 'CUSTOMS_BEFORE_ARRIVAL'))
        c = config(); c['corridors'].append(dict(id='dup', loadPorts=['ras-tanura'], dischargePorts=['ningbo'])); cases.append((c, 'OVERLAPPING_CORRIDOR'))
        c = config(); c['observations'][0]['quantity'] = '-1'; cases.append((c, 'DECIMAL_RANGE'))
        c = config(); c['observations'].append(copy.deepcopy(c['observations'][0])); cases.append((c, 'DUPLICATE_RECORD'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                estimate_flows(c)
            self.assertEqual(e.exception.code, code)
        c = config(); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(estimate_flows(c)['code'], 'UNSUPPORTED_CAPABILITY')


def evaluation():
    reg = dict(id='m05-reg', registeredAt='2024-01-01T00:00:00Z', splitId='port-time', informationCutoff='2024-02-01T00:00:00Z',
               baselineId='observed-only', thresholds=dict(maxVolumeMae='15'))
    row = dict(corridorId='gulf-asia', port='ningbo', week='2024-W08', split='holdout', estimate='100', actual='110', previousEstimate='90',
               actualPublishedAt='2024-04-01T00:00:00Z')
    return dict(registration=reg, holdout=dict(ports=['ningbo'], fromWeek='2024-W10'), unit='barrels', rows=[
        row, dict(row, port='qingdao', week='2024-W10', estimate=None, actual='50', previousEstimate=None),
        dict(row, week='2024-W11', estimate='200', actual='190', previousEstimate=None),
        dict(row, port='qingdao', week='2024-W05', split='train')])


class CommodityEvaluationTests(unittest.TestCase):
    def test_hand_holdout_metrics(self):
        o = evaluate_flows(evaluation())['overall']
        self.assertEqual((o['cells'], o['estimated'], o['coverageShare']), (3, 2, '0.666666666667'))
        self.assertEqual((o['volumeMae'], o['meanRevisionMagnitude']), ('10.000000000000', '10.000000000000'))

    def test_leakage_rejected(self):
        for i, change, code in [(3, dict(port='ningbo'), 'HOLDOUT_LEAKAGE'), (0, dict(port='qingdao', week='2024-W05'), 'HOLDOUT_UNDECLARED')]:
            c = evaluation(); c['rows'][i].update(change)
            with self.assertRaises(NumericalError) as e:
                evaluate_flows(c)
            self.assertEqual(e.exception.code, code)


if __name__ == '__main__':
    unittest.main()
