"""A failed pilot or missing peripheral stops the rollout. All I/O is mocked."""
import sys
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'extra'))
import fleet
fleet.request=lambda *a,**k: (_ for _ in ()).throw(AssertionError('unexpected I/O'))

checklist=root/'profiles/fleet-checklist.json'
hosts=['192.168.1.52','192.168.1.51']
pilot=hosts[1]
checks=fleet.expectations(checklist,hosts,pilot)
new={'elf':'new','uptime_s':75,'width':16,'height':16,'heap_min':40000,'uiMatch':True}
for bad in ({'width':15},{'uiMatch':False},{'heap_min':10}):
    try:fleet.postflight(pilot,{**new,**bad},checks[pilot])
    except (RuntimeError,ValueError):pass
    else:raise AssertionError(bad)
for present in [True,False]:
    with patch.object(fleet,'state',side_effect=[new] if present else [{'elf':'old'}]*3+[new]), \
         patch.object(fleet,'request',return_value=b'{"online":true,"stuck":true}'), \
         patch.object(fleet.time,'sleep'),patch.object(fleet,'upload') as upload:
        try:fleet.deploy(hosts,b'data','new',True,pilot=pilot,checklist=checklist)
        except RuntimeError as error:assert 'ir' in str(error)
        else:raise AssertionError('rollout not blocked')
        if present:upload.assert_not_called()
        else:upload.assert_called_once_with(pilot,b'data')
with patch.object(fleet,'request',return_value=b'{"online":true,"stuck":false}') as request:
    fleet.postflight(pilot,new,checks[pilot])
    fleet.postflight(hosts[0],{**new,'mic':True,'bands':[1,2],'clockOrigin':'RTC'},checks[hosts[0]])
    assert request.call_count==1
print('Fleet pilot, wrong size, heap, optional mic, IR and already-updated pilot OK')
