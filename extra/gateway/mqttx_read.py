"""Print sample events offline or launch a read-only MQTTX CLI subscription."""
import argparse
import ipaddress
import json
from pathlib import Path
import subprocess

PROFILE = Path(__file__).with_name('mqttx.json')


def commands(host, data):
    ip = ipaddress.IPv4Address(host)
    if not (ip.is_private and not ip.is_multicast and not ip.is_unspecified):
        raise ValueError('Expected local broker')
    result = []
    for item in data:
        if item['topic'] not in ('flgw/desk/state', 'flgw/desk/errors') or item['qos'] != 1:
            raise ValueError('Unexpected subscription')
        result.append(['mqttx', 'sub', '-h', str(ip), '-t', item['topic'], '-q', '1', '-V', '3.1.1'])
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--broker', default='127.0.0.1')
    p.add_argument('--listen', choices=('state', 'errors'))
    args = p.parse_args()
    data = json.loads(PROFILE.read_text(encoding='utf8'))
    for row, cmd in zip(data, commands(args.broker, data)):
        if not args.listen:
            print(' '.join(cmd), json.dumps(row['sample']))
        elif row['topic'].endswith('/'+args.listen):
            subprocess.run(cmd, check=True)


if __name__ == '__main__':
    main()
