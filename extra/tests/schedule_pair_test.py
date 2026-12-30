"""Exercise promotion, timetable dispatch during OTA, recovery and refusal without LAN."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import sys
import json

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import schedule_pair as pair
import fleet

a, b = '192.168.1.51', '192.168.1.52'
base = dict(elf='old', width=16, height=16, uptime_s=74, uiMatch=True,
            effect=2, pwr=True, brtpct=25)


def expect_failure(call):
    try:
        call()
    except (ValueError, RuntimeError, TimeoutError):
        return
    raise AssertionError('unexpected success')


def request(host, path, **kwargs):
    if path == '/catalog':
        return json.dumps([{'id': 2}])
    assert path.startswith('/cmd?')
    sent.append((host, path))
    if host == b and ignore:
        return
    for part in path[5:].split('&'):
        if part in ('off', 'on'):
            state[host]['pwr'] = part == 'on'
        else:
            key, value = part.split('=')
            state[host][key] = int(value)


def deploy(hosts, image, target, apply):
    assert hosts == [a] and image == b'bin' and apply is True
    assert service.active == b and state[b] == base
    service.send(a, '/cmd?brtpct=15')
    assert sent[-1] == (b, '/cmd?brtpct=15')
    if fail:
        raise TimeoutError('OTA')
    state[a]['elf'] = target


with patch.object(fleet, 'request', side_effect=request), \
     patch.object(fleet, 'state', side_effect=lambda h: state[h].copy()), \
     patch.object(fleet, 'deploy', side_effect=deploy) as transfer, patch.object(pair.time, 'sleep'):
    for fail in (True, False):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            sent, ignore = [], False
            state = {a: base.copy(), b: dict(base, pwr=False)}
            service = pair.Pair(a, b, root)
            if fail:
                expect_failure(lambda: service.rollout(b'bin', 'new'))
                assert pair.Pair(a, b, root).active == b
                assert state[b]['pwr'] is True
                expect_failure(lambda: pair.Pair(b, a, root))
            else:
                service.rollout(b'bin', 'new')
                assert pair.Pair(a, b, root).active == a
                assert not state[b]['pwr'] and state[a]['brtpct'] == 15
                service.send(a, '/cmd?off')
                assert sent[-1] == (a, '/cmd?off')
    assert transfer.call_count == 2
    # A 200 response from /cmd is not a power readback. If the spare stays on,
    # restart on the primary and retry only the outstanding shutdown.
    with TemporaryDirectory() as folder:
        root = Path(folder)
        sent, ignore = [], True
        state = {a: dict(base, elf='new'), b: base.copy()}
        (root / 'active.json').write_text(json.dumps(dict(hosts=[a,b], active=b)))
        service = pair.Pair(a, b, root)
        expect_failure(lambda: service.rollout(b'bin', 'new'))
        assert state[b]['pwr'] and service.active == a and sent[-1] == (b, '/cmd?off')
        service.send(a, '/cmd?brtpct=45')
        assert state[a]['brtpct'] == 45
        sent, ignore = [], False
        pair.Pair(a, b, root).rollout(b'bin', 'new')
        assert sent == [(b, '/cmd?off')] and not state[b]['pwr']
        # A later independent use of the spare must not be interrupted.
        sent.clear()
        state[b]['pwr'] = True
        pair.Pair(a, b, root).rollout(b'bin', 'new')
        assert not sent and state[b]['pwr'] and transfer.call_count == 2
    with TemporaryDirectory() as folder:
        root = Path(folder)
        state = {a: dict(base, elf='new'), b: base.copy()}
        (root / 'active.json').write_text(json.dumps(dict(hosts=[a,b], active=b)))
        def lost_ack(host, path, **kwargs):
            result = request(host, path, **kwargs)
            if host == b and path == '/cmd?off':
                raise TimeoutError('lost ack')
            return result
        with patch.object(fleet,'request',side_effect=lost_ack):
            expect_failure(lambda: pair.Pair(a, b, root).rollout(b'bin', 'new'))
        assert not state[b]['pwr']
        sent.clear()
        pair.Pair(a, b, root).rollout(b'bin', 'new')
        assert not sent and transfer.call_count == 2
    for trouble in ({'stream': True}, {'pwr': True}, {'syncActive': True},
                    {'width': 8}, {'uptime_s': 4}, {'uiMatch': False}, {}):
        with TemporaryDirectory() as folder:
            ignore = not trouble
            state = {a: base.copy(), b: {**base, 'pwr': False, **trouble}}
            service = pair.Pair(a, b, Path(folder))
            expect_failure(lambda: service.rollout(b'bin', 'new'))
            assert service.active == a and transfer.call_count == 2
            if ignore:
                assert sent[-1] == (b, '/cmd?off')
    with TemporaryDirectory() as folder:
        path = Path(folder) / 'minutes.json'
        path.write_text(json.dumps({a: 'broken timestamp'}))
        started = []
        cfg = {'zone': 'UTC', 'rules': [{'at': '12:00', 'off': True}]}
        expect_failure(lambda: pair.timeplan.run(cfg, a, path, on_ready=lambda: started.append(1)))
        assert not started
    expect_failure(lambda: pair.Pair(a, a, Path('.')))
print('Schedule pair: promotion, dispatch, restore, persistent failover, 8 refusals passed')
