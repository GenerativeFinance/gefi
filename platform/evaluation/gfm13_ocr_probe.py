"""Run the committed GF-M13 synthetic crop OCR probe with local trusted tools."""
import argparse
import csv
import io
import json
import platform
import shutil
import subprocess
import tempfile
import time
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROTOCOL = ROOT / 'protocols/gfm13-synthetic-ocr-probe-v1.json'


def recognize(engine, image, tessdata):
    started = time.monotonic_ns()
    captured = subprocess.run([engine, str(image), 'stdout', '--tessdata-dir', str(tessdata), '-l', 'eng',
                               '--oem', '1', '--psm', '7', 'tsv'], capture_output=True, text=True, timeout=10)
    elapsed = time.monotonic_ns() - started
    words = []
    if captured.returncode == 0:
        for row in csv.DictReader(io.StringIO(captured.stdout), delimiter='\t'):
            if row['level'] != '5' or not row['text'].strip():
                continue
            left, top, width, height = (int(row[key]) for key in ('left', 'top', 'width', 'height'))
            words.append({'text': row['text'], 'confidence': float(row['conf']),
                          'bboxPixels': [left, top, left + width, top + height]})
    return captured.returncode, elapsed, words


def render(converter, font, text, condition, output):
    command = [converter, '-size', '900x160', 'xc:white']
    if condition != 'erased':
        command += ['-font', str(font), '-fill', 'black', '-pointsize', '72', '-gravity', 'center', '-annotate', '+0+0', text]
    if condition == 'degraded':
        command += ['-resize', '22%', '-blur', '0x1.2', '-resize', '900x160!']
    subprocess.run([*command, '-strip', str(output)], capture_output=True, check=True, timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--font', type=Path, required=True)
    parser.add_argument('--tessdata', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error('attempt output already exists')
    converter, engine = shutil.which('convert'), shutil.which('tesseract')
    if not converter or not engine or not args.font.is_file() or not (args.tessdata / 'eng.traineddata').is_file():
        parser.error('ImageMagick, Tesseract, the font and English language data are required')
    protocol = json.loads(PROTOCOL.read_bytes())
    attempts = []
    with tempfile.TemporaryDirectory(prefix='gfm13-ocr-') as temporary:
        for document, field in protocol['fields'].items():
            for condition in protocol['conditions']:
                image = Path(temporary) / f'{document}-{condition}.png'
                render(converter, args.font, field['text'], condition, image)
                code, elapsed, words = recognize(engine, image, args.tessdata)
                text = ' '.join(word['text'] for word in words)
                exact = text == field['text']
                accepted = bool(words) and all(w['confidence'] >= 90 and
                    0 <= w['bboxPixels'][0] < w['bboxPixels'][2] <= 900 and
                    0 <= w['bboxPixels'][1] < w['bboxPixels'][3] <= 160 for w in words)
                outcome = 'engine_failed' if code else 'abstained' if not accepted else 'exact_accepted' if exact else 'wrong_accepted'
                attempts.append({'documentType': document, 'field': field['field'], 'condition': condition,
                                 'expected': field['text'], 'observed': text, 'words': words, 'engineExitCode': code,
                                 'outcome': outcome, 'acceptAnyReadableExact': exact if words else None,
                                 'imageSha256': sha256(image.read_bytes()).hexdigest(), 'ocrWallNanoseconds': elapsed})
    result = {'scope': 'synthetic_single_field_crops', 'protocolSha256': sha256(PROTOCOL.read_bytes()).hexdigest(),
              'sourceRevision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
              'environment': {'python': platform.python_version(), 'platform': platform.platform(),
                              'tesseract': subprocess.check_output([engine, '--version'], text=True).splitlines()[0],
                              'imageMagick': subprocess.check_output([converter, '-version'], text=True).splitlines()[0],
                              'fontSha256': sha256(args.font.read_bytes()).hexdigest(),
                              'englishDataSha256': sha256((args.tessdata / 'eng.traineddata').read_bytes()).hexdigest()},
              'observations': attempts,
              'counts': {kind: sum(a['outcome'] == kind for a in attempts)
                         for kind in ('exact_accepted', 'wrong_accepted', 'abstained', 'engine_failed')}}
    with args.out.open('x') as stream:
        json.dump(result, stream, indent=2, allow_nan=False)
        stream.write('\n')


if __name__ == '__main__':
    main()
