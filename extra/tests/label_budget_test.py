from pathlib import Path
import sys
import json
root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / 'extra'))
from label_budget import analyze

ui = analyze(json.loads((root / 'resources/html/js/ui.json').read_bytes()))
assert ui['labels'] > ui['distinct'] and ui['shared'] > 0 and ui['saved'] > 0
repeat = analyze([{'label': 'Кнопка 🏡', 'other': 1}] * 5 + [{'label': False}, {'label': None}])
assert repeat['labels'] == 5 and repeat['shared'] == 1
assert analyze({'label': 'x'})['shared'] == 0
try:
    analyze({'label': 0})
except ValueError:
    pass
else:
    raise AssertionError('ambiguous label')
print('Lossless label table:', ui)
