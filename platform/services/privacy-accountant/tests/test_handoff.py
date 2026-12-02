from copy import deepcopy
from dataclasses import asdict
from pathlib import Path
import tempfile
import unittest

from gefi_privacy_accountant import Exposure, GaussianPolicy, account
from gefi_privacy_accountant.handoff import approved_adapter, vectors, verify_result

class ServiceHandoffTests(unittest.TestCase):
    @staticmethod
    def actual(case):
        request = case['request']
        history = [Exposure(**{**e, 'policy': GaussianPolicy(**e['policy'])}) for e in request['exposures']]
        # Match a JSON result crossing the existing private subprocess seam.
        import json
        return json.loads(json.dumps(asdict(account(request['protected_scope_id'], history, request['delta']))))

    def test_positive_vectors_bind_actual_backend_to_independent_references(self):
        for case in vectors():
            if case['expected']['status'] == 'passed':
                with self.subTest(case=case['name']):
                    verify_result(case, self.actual(case))

    def test_rebound_undercharged_or_promoted_result_rejects(self):
        case = next(c for c in vectors() if c['name'] == 'complete_cross_model_history')
        result = self.actual(case)
        for field, replacement in [('protected_scope_id', 'other'), ('delta', .001), ('epsilon', 0),
                                   ('epsilon', True), ('exposure_count', 1), ('duplicate_deliveries', 1),
                                   ('assurance', 'production_private'), ('rdp', [0] * len(result['rdp']))]:
            changed = deepcopy(result); changed[field] = replacement
            with self.subTest(field=field), self.assertRaises(ValueError):verify_result(case, changed)
        changed = {**result, 'verified': True}
        with self.assertRaises(ValueError):verify_result(case, changed)

    def test_exact_owner_adapter_is_required_before_subprocess(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'substituted.py'; path.write_text('raise RuntimeError("must not execute")')
            with self.assertRaisesRegex(ValueError, 'source mismatch'):approved_adapter(path)

    def test_corpus_covers_owner_handoff_without_claiming_a_sampler(self):
        cases = vectors(); names = {c['name'] for c in cases}
        self.assertEqual(len(cases), 15)
        self.assertTrue({'identical_delivery_retry','new_release_identity_same_artifact',
                         'complete_cross_model_history','possible_exposure_survives_failed_response',
                         'same_identity_changed_artifact_digest','unsupported_sampling_rate'} <= names)
        self.assertEqual(sum(c['expected']['status']=='passed' for c in cases), 7)

if __name__ == '__main__':unittest.main()
