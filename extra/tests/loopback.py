"""Opt-in tests with real loopback sockets. See extra/gateway/README.md."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import http.client
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
import threading
import time
from types import SimpleNamespace
import unittest

EXTRA = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EXTRA))
from bridge import artnet
import pixel_relay
import lamp_gateway
from lamp_gateway_test import CFG, Lamp, mqttx_read


class ArtNet(unittest.TestCase):
    def test_poll_862(self):
        """A bad probe must not consume the controller's discovery budget."""
        ready = threading.Event()
        config = dict(protocol='artnet', pixels=171, first=15, sources=1, queue=0,
                      push='strict', art_sync=False, wait_ms=120, merge='priority')
        args = SimpleNamespace(bind='127.0.0.1', protocol='artnet', source=['127.0.0.2'],
                               seconds=1, capture=None, art_poll=True, output=['sink'])
        frames = []
        def listen():
            with ExitStack() as stack:
                class LocalRelay(pixel_relay.Relay):
                    def advance(self, stamp):
                        ready.set()
                        super().advance(stamp)
                relay = LocalRelay(config, lambda _, data: frames.append(data))
                pixel_relay.monitor(args, config, relay, stack)

        endpoint = (args.bind, 6454)
        poll = b'Art-Net\0\0\x20\0\x0e\0\0'
        image = b'\1\2\3'*171
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client, ThreadPoolExecutor(1) as pool:
            client.bind((args.source[0], 6454))
            client.settimeout(.6)
            task = pool.submit(listen)
            if not ready.wait(2):
                task.result()
                self.fail("Art-Net receiver did not start")
            client.sendto(poll[:10], endpoint)
            for packet in artnet(image, 1, 15):
                client.sendto(packet, endpoint)
            client.sendto(poll, endpoint)
            for i in (0, 1):
                reply, peer = client.recvfrom(1024)
                self.assertEqual(peer, endpoint)
                self.assertEqual(len(reply), 239)
                self.assertEqual(reply[:10], b'Art-Net\0\0\x21')
                self.assertEqual(reply[26:44].rstrip(b'\0'), b'FireLamp Relay')
                self.assertIn(b'15..16', reply[44:108])
                self.assertEqual((reply[173], reply[174], reply[182], reply[211]), (1, 128, 128, i+1))
                self.assertEqual(reply[18]*256 + reply[19]*16 + reply[190], 15+i)
            client.sendto(poll, endpoint)
            client.settimeout(.08)
            with self.assertRaises(socket.timeout):
                client.recvfrom(1024)
            task.result()
        self.assertIn(image, frames)


HOST = '127.0.0.1'
BASE = 'flgw/desk/'


class Broker(unittest.TestCase):
    """Real broker, gateway transport and SQLite, with a simulated lamp HTTP API."""

    def setUp(self):
        from paho.mqtt import client as mqtt
        self.mqtt = mqtt
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.lamp = Lamp()
        self.clients = []
        self.port = self.free_port()
        cfg = dict(listeners={'default': dict(type='tcp', bind=f'{HOST}:{self.port}')},
                   plugins={'amqtt.plugins.authentication.AnonymousAuthPlugin': {'allow_anonymous': True}})
        (self.root/'broker.yaml').write_text(json.dumps(cfg))
        self.launch('amqtt', '-c', 'broker.yaml', port=self.port)
        self.a = self.peer('a')

    def free_port(self):
        with socket.socket() as sock:
            sock.bind((HOST, 0))
            return sock.getsockname()[1]

    def launch(self, *args, port=None):
        log = self.root/f'{args[0]}-{len(self.clients)}-{time.monotonic_ns()}.log'
        with log.open('wb') as output:
            child = subprocess.Popen(args, cwd=self.root, stdout=output, stderr=subprocess.STDOUT,
                                     env=dict(PATH=os.environ['PATH'], HOME=str(self.root)))
        def stop():
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(3)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
        self.addCleanup(stop)
        if port is not None:
            def listening():
                if child.poll() is not None:
                    self.fail(log.read_text())
                with socket.socket() as check:
                    return check.connect_ex((HOST, port)) == 0
            self.wait_for(listening, args[0])
        return log

    def wait_for(self, condition, label):
        deadline = time.monotonic()+7
        while not condition():
            if time.monotonic() > deadline:
                self.fail(f'Timeout waiting for {label}')
            for c in self.clients:
                self.assertEqual(c.loop(timeout=.01), self.mqtt.MQTT_ERR_SUCCESS)
            if not self.clients:
                time.sleep(.02)

    def connect(self, client):
        subscribed = threading.Event()
        def on_subscribe(c, user, mid, reasons, props):
            self.assertFalse(any(reason.is_failure for reason in reasons))
            subscribed.set()
        client.on_subscribe = on_subscribe
        client.connect(HOST, self.port)
        self.clients.append(client)
        self.addCleanup(client.disconnect)
        self.wait_for(subscribed.is_set, 'SUBACK')

    def peer(self, name, topic=None):
        c = self.mqtt.Client(self.mqtt.CallbackAPIVersion.VERSION2, client_id=name)
        c.inbox = []
        c.on_connect = lambda *args: c.subscribe(topic or BASE+'ack/'+name, qos=1)
        c.on_message = lambda client, _, msg: c.inbox.append((msg.topic, json.loads(msg.payload)))
        self.connect(c)
        return c

    def start_gateway(self):
        self.db = sqlite3.connect(self.root/'receipts.db')
        self.addCleanup(self.db.close)
        gateway = lamp_gateway.Gateway(CFG, self.db, None, self.lamp)
        self.gw = lamp_gateway.mqtt_client(SimpleNamespace(user=None, tls_ca=None), gateway)
        self.connect(self.gw)

    def stop_gateway(self):
        self.gw.disconnect()
        self.clients.remove(self.gw)
        self.db.close()

    def send(self, client, name, identifier, data, kind='scene', age=0, retain=False):
        event = dict(client=name, id=identifier, ts=int(time.time())-age, ttl=30, data=data)
        return client.publish(BASE+'in/'+kind, json.dumps(event), qos=1, retain=retain)

    def ack(self, client, name, identifier, result):
        self.wait_for(lambda: client.inbox, 'ack/'+name)
        topic, receipt = client.inbox.pop(0)
        self.assertEqual((topic, receipt['id'], receipt['result']), (BASE+'ack/'+name, identifier, result))
        return receipt

    def test_retained_876(self):
        self.lamp.state['on'] = False
        delivery = self.send(self.a, 'a', 'old', dict(on=True), age=600, retain=True)
        self.wait_for(delivery.is_published, 'retained command')
        for _ in range(2):
            self.start_gateway()
            self.ack(self.a, 'a', 'old', 'retained')
            self.stop_gateway()
        self.assertFalse(self.lamp.state['on'])
        self.assertFalse(self.lamp.posts)

    def test_paired_clients_877(self):
        b = self.peer('b')
        self.start_gateway()
        for left, right in [('dimmer', 'power'), ('same', 'same')]:
            self.send(self.a, 'a', left, dict(bri=45))
            self.send(b, 'b', right, dict(on=False))
            self.assertFalse(self.ack(self.a, 'a', left, 'confirmed').get('duplicate'))
            self.assertFalse(self.ack(b, 'b', right, 'confirmed').get('duplicate'))
        self.assertEqual(self.lamp.state['bri'], 45)
        self.assertFalse(self.lamp.state['on'])

    def test_redelivery_878(self):
        for retry in [False, True]:
            self.start_gateway()
            self.send(self.a, 'a', 'step', dict(next=True))
            receipt = self.ack(self.a, 'a', 'step', 'confirmed')
            self.assertEqual(receipt.get('duplicate', False), retry)
            self.stop_gateway()
        self.assertEqual(len(self.lamp.posts), 1)
        self.assertEqual(self.lamp.state['seg'][0]['fx'], 2)

    def test_expired_879(self):
        self.start_gateway()
        self.send(self.a, 'a', 'late', dict(on=False), age=600)
        receipt = self.ack(self.a, 'a', 'late', 'expired')
        self.assertEqual(receipt['clock'], 'system')
        self.assertTrue(600 <= receipt['age'] <= 607)
        self.assertFalse(self.lamp.posts)

    def automation(self, kind, events):
        self.start_gateway()
        for i, data in enumerate(events):
            self.send(self.a, 'a', str(i), data, kind)
            self.ack(self.a, 'a', str(i), 'accepted')

    def test_virtual_printer_893(self):
        jobs = ['PrintStarted', 'PrintPaused', 'PrintCancelled', 'PrintStarted', 'PrintDone']
        self.automation('print', (dict(event=name) for name in jobs))
        self.assertEqual(self.lamp.notes, ['Печать', 'Пауза', 'Отмена', 'Печать', 'Готово'])

    def test_virtual_obs_894(self):
        toggles = [('stream', True), ('record', True), ('record', False), ('stream', False)]
        self.automation('obs', (dict(output=k, active=v) for k, v in toggles))
        self.assertEqual([s.strip() for s in self.lamp.notes], ['> LIVE', '> LIVE * REC', '> LIVE', 'STOP'])

    def test_ntfy_895(self):
        port = self.free_port()
        (self.root/'ntfy.yml').write_text('{}')
        self.launch('ntfy', 'serve', '--config', 'ntfy.yml', '--listen-http', f'{HOST}:{port}', port=port)
        private = 'local-test-body-do-not-forward'
        conn = http.client.HTTPConnection(HOST, port, timeout=3)
        self.addCleanup(conn.close)
        conn.request('POST', '/mail', private)
        posted = json.load(conn.getresponse())
        conn.request('GET', '/mail/json?poll=1')
        events = [json.loads(line) for line in conn.getresponse() if line.strip()]
        self.assertEqual([m['id'] for m in events], [posted['id']])
        self.assertEqual(events[0]['message'], private)
        monitor = self.peer('audit', BASE+'#')
        self.automation('ntfy', (dict(topic=m['topic']) for m in events))
        self.assertEqual(self.lamp.notes, ['@'])
        self.wait_for(lambda: any(t == BASE+'ack/a' for t, _ in monitor.inbox), 'audit ack')
        self.assertNotIn(private, json.dumps(monitor.inbox))
        self.assertNotIn(private, ''.join(self.db.iterdump()))

    def test_mqttx_898(self):
        watch = self.peer('audit', BASE+'in/#')
        data = json.loads(mqttx_read.PROFILE.read_text())
        logs = {row['topic']: self.launch(*cmd, '-p', str(self.port))
                for row, cmd in zip(data, mqttx_read.commands(HOST, data), strict=True)}
        for topic, log in logs.items():
            self.wait_for(lambda: 'Subscribed to '+topic in log.read_text(), topic)
        self.start_gateway()
        self.send(self.a, 'a', 'night', dict(bri=42))
        self.ack(self.a, 'a', 'night', 'confirmed')
        self.send(self.a, 'a', 'late', dict(on=False), age=600)
        self.ack(self.a, 'a', 'late', 'expired')
        self.wait_for(lambda: '"bri":42' in logs[BASE+'state'].read_text(), 'MQTTX state')
        self.wait_for(lambda: '"result":"expired"' in logs[BASE+'errors'].read_text(), 'MQTTX errors')
        self.wait_for(lambda: len(watch.inbox) >= 2, 'audit commands')
        self.assertEqual([(msg['client'], msg['id']) for _, msg in watch.inbox],
                         [('a', 'night'), ('a', 'late')])


if __name__ == '__main__':
    unittest.main(verbosity=2)
