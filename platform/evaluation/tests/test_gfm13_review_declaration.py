"""The model-specific declaration is checked by existing evaluation discovery."""
import ast
import hashlib
import json
from pathlib import Path
import sys
import unittest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / 'services/quant-engine'
sys.path.insert(0,str(QUANT))
from gefi_quant.trade_document_review import VERSION, review_documents

class TradeReviewDeclaration(unittest.TestCase):
    def test_closed_interface_example_and_complete_source_pins(self):
        d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        x=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        for schema in (d['inputSchema'],d['outputSchema']):
            Draft202012Validator.check_schema(schema)
            self.assertIs(schema['additionalProperties'],False)
        Draft202012Validator(d['inputSchema']).validate(x['input'])
        result=review_documents(x['input'])
        self.assertEqual(result,x['output'])
        Draft202012Validator(d['outputSchema']).validate(result)
        pins={r['path']:r['sha256'] for r in [d['producer'],*d['producer']['dependencies']]}
        visited=set()
        def walk(name):
            path=f'services/quant-engine/gefi_quant/{name}.py'
            if path in visited:return
            visited.add(path)
            source=(ROOT/path).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(),pins[path])
            for node in ast.walk(ast.parse(source)):
                if isinstance(node,ast.ImportFrom) and node.level==1 and node.module:walk(node.module.split('.')[0])
        walk('trade_document_review');walk('__init__')
        self.assertEqual(set(pins),visited)
        old=d['evidence']['historical']
        self.assertEqual(hashlib.sha256((ROOT/old['path']).read_bytes()).hexdigest(),old['sha256'])
        self.assertEqual(d['evidence']['productAvailability'],'planned')
