"""Keep a Linux-managed timetable running on a spare Pro while its primary updates."""
import argparse
import json
import os
from pathlib import Path
import threading
import time

import fleet
import timeplan


def available(host):
    state = fleet.state(host)
    fleet.ready(host, state)
    if (state.get('uptime_s', 0) < 65 or not state.get('uiMatch') or
            state.get('syncActive') or state.get('playlist') or state.get('sleep')):
        raise RuntimeError('requires stable independent Pro devices with no active sleep timer or show')
    return state


def catalog(host):
    items = json.loads(fleet.request(host, '/catalog', limit=256*1024))
    return {item['id'] for item in items}


def check_pair(source, dest):
    a, b = available(source), available(dest)
    ids = catalog(source)
    if (not ids or a['effect'] not in ids or ids != catalog(dest)
            or (a['width'], a['height']) != (b['width'], b['height'])):
        raise RuntimeError('check dimensions and effect catalogs')
    return a


def copy_scene(source, dest, before_send=None):
    current = check_pair(source, dest)
    level = timeplan.number(current['brtpct'], 0, 100)
    effect = timeplan.number(current['effect'], 0, 65535)
    power = 'on' if current['pwr'] else 'off'
    if before_send:
        before_send()
    fleet.request(dest, f'/cmd?effect={effect}&brtpct={level}&{power}')
    for attempt in range(5):
        time.sleep(0.4)
        seen = available(dest)
        if (seen['pwr'] == current['pwr'] and seen['effect'] == effect and
                abs(seen['brtpct']-level) <= 1):
            return
    raise RuntimeError('standby did not confirm the scene')


class Pair:
    def __init__(self, primary, spare, directory):
        self.hosts = [fleet.local(primary), fleet.local(spare)]
        if self.hosts[0] == self.hosts[1]:
            raise ValueError('two distinct IP addresses required')
        self.file = directory / 'active.json'
        self.lock = threading.Lock()
        self.active = primary
        self.pending_off = False
        if self.file.exists():
            saved = json.loads(self.file.read_text())
            if saved['hosts'] != self.hosts or saved['active'] not in self.hosts:
                raise ValueError('different device pair in this directory')
            self.active = saved['active']
            self.pending_off = saved.get('pending_off', False)
            if type(self.pending_off) is not bool or (self.pending_off and self.active != primary):
                raise ValueError('invalid standby shutdown record')

    def _save(self, active, pending_off):
        # Commit both facts together before changing the routing of live commands.
        pending = self.file.with_suffix('.tmp')
        with pending.open('w',encoding='utf-8') as f:
            json.dump(dict(hosts=self.hosts, active=active, pending_off=pending_off), f)
            f.flush()
            os.fsync(f.fileno())
        pending.replace(self.file)
        self.active, self.pending_off = active, pending_off
        parent=os.open(self.file.parent, os.O_RDONLY)
        try:
            os.fsync(parent)
        finally:
            os.close(parent)

    def _finish_return(self):
        if not self.pending_off:
            return
        spare = self.hosts[1]
        if available(spare)['pwr'] is not False:
            fleet.request(spare, '/cmd?off')
            for _ in range(5):
                time.sleep(0.4)
                if available(spare)['pwr'] is False:
                    break
            else:
                raise RuntimeError('standby did not confirm power off, retry the same rollout')
        self._save(self.active, False)

    def send(self, host, path):
        with self.lock:
            if host != self.hosts[0]:
                raise ValueError('wrong timetable')
            return fleet.request(self.active, path)

    def move(self, dest):
        with self.lock:
            if dest not in self.hosts:
                raise ValueError('unknown destination')
            if self.active == dest:
                available(dest)
                self._finish_return()
                return
            if self.pending_off:
                available(self.active)
                self._finish_return()
            spare = self.hosts[1]
            def reserve():
                # Do not claim an already lit spare. Persist cleanup *before*
                # sending the first command, even if its response is lost.
                if available(spare)['pwr'] is not False:
                    raise RuntimeError('spare already in use')
                self._save(self.active, True)
            try:
                copy_scene(self.active, dest, reserve if dest == spare else None)
                self._save(dest, dest != spare)
            except Exception:
                if dest == spare and self.pending_off:
                    self._finish_return()
                raise
            print('Schedule active on', dest, flush=True)
            self._finish_return()

    def rollout(self, image, target):
        primary, spare = self.hosts
        if available(primary)['elf'] != target:
            self.move(spare)
            fleet.deploy([primary], image, target, apply=True)
        if available(primary)['elf'] != target:
            raise RuntimeError('primary build mismatch')
        self.move(primary)


def main():
    import fcntl
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('timetable', type=Path)
    p.add_argument('primary', type=fleet.local)
    p.add_argument('spare', type=fleet.local)
    p.add_argument('directory', type=Path, help='private, persistent directory of this pair')
    p.add_argument('--run', action='store_true', help='send scheduled commands')
    p.add_argument('--apply', nargs=3, type=Path, metavar=('BIN', 'SIG', 'PUBLIC_KEY'))
    args = p.parse_args()
    if args.apply and not args.run:
        p.error('--apply also requires --run')
    config = json.loads(args.timetable.read_text(encoding='utf-8'))
    today = timeplan.dt.datetime.now(timeplan.ZoneInfo(config['zone'])).date()
    if not 1 <= len(config['rules']) <= 100:
        p.error('expected 1 to 100 rules')
    timeplan.timeline(config, today, 2)
    pair = Pair(args.primary, args.spare, args.directory)
    if not args.run:
        check_pair(*pair.hosts)
        print('Compatible. No changes made.')
        return
    with (args.directory / 'scheduler.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        pair = Pair(args.primary, args.spare, args.directory)
        available(pair.active)
        pair.move(pair.active)  # Finish a pending shutdown even without --apply.
        launch = None
        if args.apply:
            image, signature, key = (path.read_bytes() for path in args.apply)
            target = fleet.verify(image, signature, key)

            def update():
                try:
                    pair.rollout(image, target)
                    print('Update confirmed', flush=True)
                except Exception as exc:
                    print('Update stopped:', exc, 'Schedule remains on', pair.active, flush=True)

            launch = threading.Thread(target=update).start
        timeplan.run(config, args.primary, args.directory / 'minutes.json',
                     dispatch=pair.send, on_ready=launch)


if __name__ == '__main__':
    main()
