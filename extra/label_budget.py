"""Measure the actual byte cost of an optional UI label dictionary."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path


def translate(tree, change):
    if isinstance(tree, dict):
        return {k: change(v) if k == 'label' else translate(v, change) for k, v in tree.items()}
    if isinstance(tree, list):
        return [translate(item, change) for item in tree]
    return tree


def encoded(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()


def analyze(doc):
    counts = Counter()

    def collect(label):
        if isinstance(label, str):
            counts[label] += 1
        elif type(label) is int:
            raise ValueError('integer label would be ambiguous')
        return label

    translate(doc, collect)
    mapping = {}
    for label, n in counts.most_common():
        size = len(encoded(label))
        if n * (size - len(str(len(mapping)))) > size + 1:
            mapping[label] = len(mapping)
    dictionary = list(mapping)
    converted = translate(doc, lambda x: mapping.get(x, x) if isinstance(x, str) else x)
    raw, packed = encoded(doc), encoded([dictionary, converted])
    table, payload = json.loads(packed)
    restored = translate(payload, lambda x: table[x] if type(x) is int else x)
    if encoded(restored) != raw:
        raise ValueError('label round trip failed')
    def size(data):
        return len(gzip.compress(data, compresslevel=9, mtime=0))
    return dict(labels=sum(counts.values()), distinct=len(counts), shared=len(dictionary),
                raw=len(raw), withTable=len(packed), saved=len(raw)-len(packed),
                gzip=size(raw), gzipWithTable=size(packed), savedGzip=size(raw)-size(packed))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    ui = Path(__file__).resolve().parents[1] / 'resources/html/js/ui.json'
    cli.add_argument('input', type=Path, default=ui, nargs='?')
    print(json.dumps(analyze(json.loads(cli.parse_args().input.read_bytes())), indent=2))
