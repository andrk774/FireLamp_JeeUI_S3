"""FrameLab local serial observer. Optional private MQTT subscription, levels only."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address, IPv4Network
import json
import queue
import threading
import time


def private(value):
    ip = IPv4Address(value)
    if not any(ip in IPv4Network(n) for n in ('192.168.0.0/16', '10.0.0.0/8', '172.16.0.0/12')):
        raise ValueError('Private IPv4 only')
    return str(ip)


def packet(data, retained=False):
    if retained or not data.isdigit() or len(data)>2 or int(data)>16:
        return None
    return b'M '+data+b'\n'


def query(device):
    device.write(b'?\n')
    value = json.loads(device.readline(2048))
    if not isinstance(value, dict) or value.get('frameLab') != 1:
        raise ValueError('Connect FrameLab only')
    return json.dumps(value, allow_nan=False).encode()


def serve(port, max_streams=4):
    if type(max_streams) is not int or not 1 <= max_streams <= 16:
        raise ValueError('stream count must be in 1..16')
    slots = threading.BoundedSemaphore(max_streams)
    stopping = threading.Event()

    class Server(ThreadingHTTPServer):
        def shutdown(self):
            stopping.set()
            super().shutdown()

        def get_request(self):
            client, peer = super().get_request()
            client.settimeout(3)
            return client, peer

    class Handler(BaseHTTPRequestHandler):
        def stream(self):
            if not slots.acquire(blocking=False):
                body = b'{"error":"telemetry stream limit reached"}'
                self.send_response(429)
                self.send_header('Retry-After', '2')
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            try:
                self.send_response(200)
                self.send_header('Content-Type', 'text/event-stream')
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                while not stopping.is_set():
                    data = self.server.snapshot or b'{"offline":true}'
                    self.wfile.write(b'data: ' + data + b'\n\n')
                    stopping.wait(.2)
            except OSError:
                pass
            finally:
                slots.release()

        def do_GET(self):
            if self.path == '/events':
                return self.stream()
            if self.path != '/state':
                self.send_error(404)
                return
            data = self.server.snapshot
            self.send_response(200 if data else 503)
            data = data or b'{"offline":true}'
            self.send_header('Content-Type', 'application/json')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        def log_message(self,*args):
            pass

    server = Server(('127.0.0.1', port), Handler)
    server.snapshot = None
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def main():
    import serial
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', required=True)
    parser.add_argument('--http', type=int, default=8778)
    parser.add_argument('--broker', type=private)
    parser.add_argument('--inputs', action='store_true', help='Arm IR GPIO4 and encoder GPIO6/7')
    parser.add_argument('--fault-cycle', action='store_true')
    args = parser.parse_args()
    with serial.Serial(args.port,115200,timeout=2,write_timeout=1) as device:
        time.sleep(2)
        device.reset_input_buffer()
        first = query(device)
        if args.fault_cycle and json.loads(first)['sensor']:
            raise SystemExit('Reset board before a simulated sensor test')
        if args.inputs:
            for name in ('ir','knob'):
                if not json.loads(first)[name]:
                    device.write(name.encode()+b'\n')
            first = query(device)
        listener = serve(args.http)
        print('GET http://127.0.0.1:%d/state' % listener.server_port, flush=True)
        listener.snapshot = first
        broker = None
        pending = queue.Queue(maxsize=1)
        try:
            if args.broker:
                import paho.mqtt.client as mqtt
                broker = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
                def receive(client, userdata, message):
                    payload = packet(message.payload,message.retain)
                    if payload:
                        try:
                            pending.get_nowait()
                        except queue.Empty:
                            pass
                        pending.put_nowait(payload)
                def connected(client, userdata, flags, reason, properties):
                    if not reason.is_failure:
                        client.subscribe('framelab/brightness')
                broker.on_connect = connected
                broker.on_message = receive
                broker.connect(args.broker,1883,30)
                broker.loop_start()
            start = time.monotonic()
            last = None
            while True:
                if args.fault_cycle:
                    stage = min(int((time.monotonic()-start)//5),3)
                    if stage != last:
                        device.write(b'F %d\n' % ((stage+1)%4))
                        last = stage
                try:
                    device.write(pending.get_nowait())
                except queue.Empty:
                    pass
                listener.snapshot = query(device)
                print(listener.snapshot.decode(), flush=True)
                time.sleep(.2)
        finally:
            if broker:
                broker.disconnect()
                broker.loop_stop()
            listener.shutdown()
            listener.server_close()


if __name__=='__main__':
    main()
