"""Optional HA bridge. Validates an explicit private LAN target and a fixed topic namespace."""
import argparse
import json
import re
import time
from getpass import getpass, GetPassWarning
import sys
import warnings
from pathlib import Path
from urllib.parse import urlencode

from fleet import local, request
from integration import integer, load, idle, bands, snapshot
from bridge import diff


class Home:
    def __init__(self, config, publish, fetch=request):
        self.host=local(config['lamp'])
        self.prefix=config['id']
        if not re.fullmatch('[a-z0-9_]{1,32}',self.prefix):
            raise ValueError('Use a unique lowercase MQTT id')
        self.base='firelamp_pc/'+self.prefix+'/'
        self.scenes=config['scenes']
        if not isinstance(self.scenes,dict) or not 1<=len(self.scenes)<=20:
            raise ValueError('1 to 20 named scenes required')
        for name,scene in self.scenes.items():
            if not isinstance(name,str) or not name.strip() or len(name)>40:
                raise ValueError('Invalid scene name')
            integer(scene['effect'],65535)
            integer(scene['brtpct'],100)
        self.publish=publish
        self.fetch=fetch
        self.quiet=True
        self.scene=None
        self.last_weather=None
        self.last_command=None
        self.previous=None

    def changes(self, state=None):
        # Only the allow-listed control fields, never network, diagnostics or audio.
        selected=snapshot(load(self.host,self.fetch) if state is None else state)
        initial=self.previous is None
        update=diff(self.previous or {},selected)
        if initial or update:
            self.publish(self.base+'changes',json.dumps({'initial':initial,'fields':update}),False)
        self.previous=selected

    def announce(self):
        self.previous=None
        definitions={
            'select':dict(name='Сцена',options=list(self.scenes),command_topic=self.base+'set/scene',
                          state_topic=self.base+'scene'),
            'switch':dict(name='Тишина',command_topic=self.base+'set/quiet',state_topic=self.base+'quiet'),
            'event':dict(name='Кнопка',event_types=['single','double','hold'],state_topic=self.base+'button')
        }
        for kind,fields in definitions.items():
            uid=self.prefix+'_'+kind
            fields.update(unique_id='flpc_'+uid,availability_topic=self.base+'available',
                          device=dict(identifiers=['flpc_'+self.prefix],name='FireLamp · '+self.prefix))
            self.publish('homeassistant/'+kind+'/flpc_'+uid+'/config',json.dumps(fields),True)
        self.publish(self.base+'quiet','ON' if self.quiet else 'OFF',True)
        self.publish(self.base+'scene',self.scene or '',True)
        self.publish(self.base+'available','online',True)

    def accept(self, topic, raw, retained=False, now=None):
        if len(raw)>256 or retained:
            return
        text=raw.decode('utf8')
        now=time.monotonic() if now is None else now
        if topic=='homeassistant/status' and text=='online':
            self.announce()
        elif topic==self.base+'set/quiet' and text in ('ON','OFF'):
            self.quiet=text=='ON'
            self.publish(self.base+'quiet',text,True)
        elif topic==self.base+'input/button' and text in ('single','double','hold'):
            self.publish(self.base+'button',json.dumps({'event_type':text}),False)
        elif topic==self.base+'input/weather' and not self.quiet:
            if self.last_weather is not None and now-self.last_weather<300:
                return
            data=json.loads(text)
            temp=data['temperature']
            rh=integer(data['humidity'],100)
            if type(temp) not in (int,float) or not -80<=temp<=70:
                raise ValueError('Invalid temperature')
            idle(load(self.host,self.fetch))
            self.fetch(self.host,'/cmd?'+urlencode({'msg':f'{temp:+.1f} °C · {rh}%'}))
            self.last_weather=now
        elif topic==self.base+'set/scene' and text in self.scenes:
            if self.last_command is not None and now-self.last_command<1:
                return
            cfg=self.scenes[text]
            idle(load(self.host,self.fetch))
            if cfg['effect'] not in {item['id'] for item in json.loads(self.fetch(self.host,'/catalog'))}:
                raise ValueError('Effect missing')
            self.fetch(self.host,'/cmd?'+urlencode(dict(effect=cfg['effect'],brtpct=cfg['brtpct'],on=1)))
            self.scene=text
            self.last_command=now
            self.publish(self.base+'scene',text,True)

    def spectrum(self):
        self.publish(self.base+'bands',json.dumps(bands(load(self.host,self.fetch))),False)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('config',type=Path)
    p.add_argument('--apply',action='store_true')
    p.add_argument('--bands',action='store_true')
    p.add_argument('--changes',action='store_true')
    p.add_argument('--tls-ca',type=Path)
    p.add_argument('--user')
    args=p.parse_args()
    cfg=json.loads(args.config.read_text(encoding='utf8'))
    broker=local(cfg['broker'])
    bridge=Home(cfg,lambda *_:None)
    if not args.apply:
        bridge.announce()
        print('Configuration valid, MQTT disabled until --apply')
        return
    import paho.mqtt.client as mqtt
    client=mqtt.Client(mqtt.CallbackAPIVersion.VERSION2,client_id='flpc_'+bridge.prefix)
    if args.user and not args.tls_ca:
        p.error('Only use passwords with --tls-ca')
    if args.tls_ca:
        client.tls_set(ca_certs=str(args.tls_ca))
    if args.user:
        if not sys.stdin.isatty():
            p.error('Password input needs a local terminal')
        with warnings.catch_warnings():
            warnings.simplefilter('error',GetPassWarning)
            client.username_pw_set(args.user,getpass('MQTT password: '))
    client.max_queued_messages_set(24)
    client.will_set(bridge.base+'available','offline',qos=1,retain=True)
    bridge.publish=lambda topic,data,retain:client.publish(topic,data,qos=1 if retain else 0,retain=retain)
    def connected(cli,userdata,flags,code,properties):
        if code.is_failure:
            return
        for sub in ['input/button','input/weather','set/quiet','set/scene']:
            cli.subscribe(bridge.base+sub)
        cli.subscribe('homeassistant/status')
        bridge.announce()
    def message(cli,userdata,msg):
        try:
            bridge.accept(msg.topic,msg.payload,msg.retain)
        except (ValueError,OSError,RuntimeError,TypeError,KeyError):
            print('Skipped message. Check input type and lamp availability.')
    client.on_connect=connected
    client.on_message=message
    client.reconnect_delay_set(1,60)
    client.connect(broker,8883 if args.tls_ca else 1883,45)
    client.loop_start()
    try:
        while True:
            time.sleep(.5 if args.bands else 1)
            if (args.bands or args.changes) and client.is_connected():
                try:
                    data=load(bridge.host,bridge.fetch)
                    if args.changes:
                        bridge.changes(data)
                    if args.bands:
                        bridge.publish(bridge.base+'bands',json.dumps(bands(data)),False)
                except (ValueError,OSError,RuntimeError,TypeError,KeyError):
                    time.sleep(3)
    except KeyboardInterrupt:
        pass
    finally:
        if client.is_connected():
            client.publish(bridge.base+'available','offline',qos=1,retain=True).wait_for_publish(3)
        client.disconnect()
        client.loop_stop()


if __name__=='__main__':
    main()
