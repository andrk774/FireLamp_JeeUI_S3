"""A PC receiver for FireLamp's existing 16-bin, non-retained MQTT messages."""
import argparse
import json
from pathlib import Path
import re
import socket
import time
from bridge import layout
from fleet import local
from integration import bands
from pixel_movie import packets


def frame(row, energies):
    width,height=row['width'],row['height']
    limit=255*row['gain']//100
    out=bytearray()
    for y in range(height):
        for x in range(width):
            start=16*x//width
            peak=max(energies[start:max(start+1,16*(x+1)//width)])
            level=max(0,min(255,peak*height-255*(height-1-y)))
            value=limit*level//255
            out.extend((value if y*4<height else 0,value if y else value//4,value*y//height))
    return bytes(out)


def receive(payload,retained,rows,send):
    if retained or not isinstance(payload,bytes) or len(payload)>128:
        return False
    try:
        energies=bands({'mic':True,'bands':json.loads(payload)})
    except (ValueError,TypeError):
        return False
    for row in rows:
        if row['leader']:
            continue
        for packet in packets(frame(row,energies)):
            send(packet,(local(row['host']),4048))
    return True


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path,help='Existing integration_home configuration')
    parser.add_argument('group',type=Path)
    parser.add_argument('--seconds',type=int,default=30)
    parser.add_argument('--tls-ca',type=Path)
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    source=json.loads(args.source.read_text(encoding='utf8'))
    broker=local(source['broker'])
    rows=layout(json.loads(args.group.read_text(encoding='utf8')))
    if not re.fullmatch('[a-z0-9_]{1,32}',source['id']) or not 1<=args.seconds<=3600:
        parser.error('Invalid publisher ID or duration')
    if not any(not row['leader'] for row in rows):
        parser.error('Include at least one follower')
    if any(row['host']==local(source['lamp']) and not row['leader'] for row in rows):
        parser.error('Mark the source device as leader or omit it')
    if not args.apply:
        print('Validated. No network traffic without --apply.')
        return
    import paho.mqtt.client as mqtt
    topic='firelamp_pc/'+source['id']+'/bands'
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        client=mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        if args.tls_ca:
            client.tls_set(ca_certs=str(args.tls_ca))
        last=-1.0
        def connected(cli,userdata,flags,code,properties):
            if not code.is_failure:cli.subscribe(topic,qos=0)
        def message(cli,userdata,msg):
            nonlocal last
            now=time.monotonic()
            if msg.topic==topic and now-last>=0.1 and receive(msg.payload,msg.retain,rows,sock.sendto):
                last=now
        client.on_connect=connected
        client.on_message=message
        client.connect(broker,8883 if args.tls_ca else 1883,45)
        end=time.monotonic()+args.seconds
        try:
            while time.monotonic()<end:
                if client.loop(timeout=.2)!=mqtt.MQTT_ERR_SUCCESS:
                    raise ConnectionError('MQTT connection interrupted')
        finally:
            client.disconnect()


if __name__=='__main__':
    main()
