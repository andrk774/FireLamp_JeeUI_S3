"""Run with Node.js and Python jsonschema installed."""
import json
from pathlib import Path
import subprocess

import jsonschema


def test_stage():
    base = Path(__file__).parent
    catalog = json.loads(subprocess.check_output(['node', base / 'stage-unit.cjs']))
    schema = json.loads((base / 'stage-schema.json').read_text(encoding='utf-8'))
    jsonschema.validate(catalog, schema)


if __name__ == '__main__':
    test_stage()
    print('Stage engine, media, queue, font and catalog schema passed')
