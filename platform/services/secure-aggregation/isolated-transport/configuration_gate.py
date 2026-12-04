"""Run the required public configuration/TLS and existing transport component checks."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import platform
import ssl
import subprocess
import sys
import time
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE/'tests'))
from pilot import run
import test_transport_config


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    root = Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],cwd=HERE,text=True).strip())
    source = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
    files = [HERE/p for p in ['role.py','pilot.py','configuration_gate.py','tests/test_policy.py','tests/test_transport_config.py','tests/test_recipient_trust.py']]
    if sys.flags.optimize or subprocess.check_output(['git','status','--porcelain','--',*[str(f.relative_to(root)) for f in files]],cwd=root,text=True).strip():
        raise SystemExit('committed source and enabled assertions required')
    args.out.mkdir(parents=True,exist_ok=False)
    started = time.monotonic()
    stream = io.StringIO()
    tests = unittest.defaultTestLoader.discover(str(HERE/'tests'),pattern='test_*.py')
    result = unittest.TextTestRunner(stream=stream,verbosity=2).run(tests)
    (args.out/'tests.txt').write_text(stream.getvalue())
    (args.out/'tls-observations.json').write_text(json.dumps(test_transport_config.TLS_OBSERVATIONS,indent=2)+'\n')
    if not result.wasSuccessful() or result.skipped or result.testsRun != 15:
        raise SystemExit('public configuration/TLS gate failed; retained actual transcript')
    # A named public transport fixture, with no native-proof claim attached.
    existing = run(bytes(128),args.out/'existing-transport.json')
    if len(existing['cases']) != 26:
        raise SystemExit('existing transport case count drift')
    report = {'status':'passed','sourceRevision':source,'testsRun':result.testsRun,'skipped':0,'existingTransportCases':len(existing['cases']),
        'sourceSha256':{str(f.relative_to(root)):hashlib.sha256(f.read_bytes()).hexdigest() for f in files},
        'runtime':{'python':platform.python_version(),'ssl':ssl.OPENSSL_VERSION,'platform':platform.platform(),'certificateTool':subprocess.check_output(['openssl','version'],text=True).strip()},
        'wallSeconds':time.monotonic()-started,'profile':'public-artifact-transport-component-v1',
        'scope':'Separate processes on one trusted host, public zero-byte fixture content (128 bytes); no native proof verified.',
        'privateAggregation':'blocked_native_packet_and_key_codec_unavailable','durableRelease':'not_run_owner_interface_required',
        'limitations':['Volatile in-memory delivery state; no exactly-once disclosure or durable release claim.','Dates and EKU are checked by actual TLS; role/context/rotation policy is checked after authenticated handshake.','Revocation is the trusted role list for this run; provisioning, live reload and independent-host deployment remain separate.']}
    (args.out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    (args.out/'artifacts.sha256.json').write_text(json.dumps({f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in args.out.iterdir() if f.is_file()},indent=2)+'\n')
    print(json.dumps({'status':'passed','sourceRevision':source,'tests':result.testsRun,'existingTransportCases':26,'skipped':0}))


if __name__ == '__main__':
    main()
