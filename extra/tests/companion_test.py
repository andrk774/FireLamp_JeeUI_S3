"""Offline tests. Pass a Pro binary to include image validation."""
import json
import sys
from pathlib import Path
from unittest.mock import patch
import numpy as np
import yaml
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from cryptography.exceptions import InvalidSignature

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
import fleet
from companion import spectrum

for path in (root/'automation').glob('*.yaml'):
    assert yaml.safe_load(path.read_text())
assert json.loads((root/'automation/matter.json').read_text())['filter']['include'][0]['value']=='light.firelamp'
assert spectrum(np.zeros(2048),16,16) == bytes(768)
assert any(spectrum(np.sin(np.arange(2048)*.1),32,12))
for host in ['8.8.8.8', 'localhost', '127.0.0.1', '169.254.169.254']:
    try:
        fleet.local(host)
        raise AssertionError(host)
    except ValueError:
        pass

hosts = ['192.168.1.1','192.168.1.2']
with patch.object(fleet, 'state', return_value={'elf':'old'}), patch.object(fleet,'upload') as upload:
    fleet.deploy(hosts,b'', 'new')
    upload.assert_not_called()
    upload.side_effect = RuntimeError
    try:
        fleet.deploy(hosts,b'', 'new',True)
        raise AssertionError('must stop')
    except RuntimeError:
        assert upload.call_count == 1
if len(sys.argv)>1:
    image=Path(sys.argv[1]).read_bytes()
    key=Ed25519PrivateKey.generate()
    pub=key.public_key().public_bytes(Encoding.PEM,PublicFormat.SubjectPublicKeyInfo)
    signature=key.sign(image)
    assert fleet.verify(image,signature,pub) == image[176:208].hex()
    try:
        fleet.verify(image[:-1],signature,pub)
        raise AssertionError('must reject')
    except InvalidSignature:
        pass
print('Companion OK')
from PIL import Image
from companion import perimeter
screen=Image.new('RGB',(4,4))
screen.putpixel((0,0),(255,0,0))
screen.putpixel((3,3),(0,255,0))
edge=perimeter(screen,4,4,5,0,False)
assert len(edge)==48 and edge[:3]==bytes([255,0,0]) and edge[24:27]==bytes([0,255,0])
assert perimeter(screen,4,4,5,1,False)==edge[3:]+edge[:3]
assert perimeter(screen,4,4,5,0,True)[-3:]==edge[:3]
