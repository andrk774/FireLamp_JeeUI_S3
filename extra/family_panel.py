"""In-memory household panel for a trusted LAN. Defaults to loopback simulation."""
import argparse
import collections
import datetime as dt
import http.server
import json
import secrets
import threading
import time
from pathlib import Path

import fleet

FOLDER=Path(__file__).resolve().parent/'family'
RIGHTS={
    'reader':{'help','vote','suggest'},
    'nanny':{'help','night','off','busy'},
    'visitor':{'help','night','vote','suggest','busy'},
    'resident':{'help','night','off','busy','suggest','vote','scene','event','handover'},
}
ACTIONS={'off','night','scene'}
DURATIONS=(15,30,60,120,240,480,1440)


def require(ok):
    if not ok:
        raise ValueError('invalid choice')


def integer(value, low, high):
    require(type(value) is int and low<=value<=high)
    return value


def word(value, limit=40):
    require(isinstance(value,str) and 0<len(value.strip())<=limit and value.isprintable())
    return value.strip()


def identifier():
    return secrets.token_urlsafe(24)


def member(uid,name,role,rooms,lang,until,rights):
    return dict(id=uid,name=name,role=role,rooms=rooms,lang=lang,until=until,rights=sorted(rights),
                aliases={},home=list(rooms),stars=[],connected=False)


class SceneConflict(ValueError):
    """A more recent revision already exists."""


class Family:
    def __init__(self,config,dispatch=None,clock=time.time):
        self.clock=clock
        self.dispatch=dispatch
        self.lock=threading.RLock()
        self.rooms={}
        hosts=set()
        integer(len(config['rooms']),1,16)
        for i,room in enumerate(config['rooms']):
            host=fleet.local(room['host'])
            require(host not in hosts and host.split('.')[-1] not in ('0','255'))
            hosts.add(host)
            self.rooms[i]=dict(name=word(room['name']),host=host,limit=integer(room['limit'],1,50),
                               note='',busyUntil=0,controller=0,offer=0,history=[],poll=None)
        integer(len(config['scenes']),2,20)
        self.scenes=[dict(name=word(s['name']),effect=integer(s['effect'],0,65535),level=integer(s['level'],1,50))
                     for s in config['scenes']]
        self.revisions = [1] * len(self.scenes)
        self.editor = None
        self.owner=identifier()
        self.people={0:member(0,'Хозяин','owner',list(self.rooms),'ru',0,set.union(*RIGHTS.values()))}
        self.keys={self.owner:0}
        self.paused=False
        self.serial=0
        self.inbox=[]
        self.events=[]
        self.favorites=[]
        self.enabled=set(RIGHTS['reader'])

    def next_id(self):
        self.serial+=1
        return self.serial

    def active(self,uid):
        return uid in self.people and (uid==0 or self.people[uid]['until']>self.clock())

    def resolve(self,key):
        if not isinstance(key,str) or key not in self.keys:
            raise PermissionError()
        uid=self.keys[key]
        if not self.active(uid) or uid and self.paused:
            raise PermissionError()
        return self.people[uid]

    def invite(self,data):
        name=word(data['name'])
        role=data['role']
        lang=data.get('lang','ru')
        require(role in RIGHTS and lang in ('ru','en') and data['minutes'] in DURATIONS)
        require(type(data['rooms']) is list and 1<=len(data['rooms'])<=len(self.rooms))
        rooms=sorted(set(integer(r,0,len(self.rooms)-1) for r in data['rooms']))
        rights=set(data['rights'])
        require(rights<=RIGHTS[role] and rights<=self.enabled)
        return member(-1,name,role,rooms,lang,int(self.clock())+60*data['minutes'],rights)

    def act(self,r,action,scene=None):
        room=self.rooms[r]
        require(action in ACTIONS)
        if action=='off':
            cmd='off'
        elif action=='night':
            cmd='brtpct='+str(min(4,room['limit']))+'&on'
        else:
            chosen=self.scenes[integer(scene,0,len(self.scenes)-1)]
            cmd='effect=%d&brtpct=%d&on'%(chosen['effect'],min(chosen['level'],room['limit']))
        if self.dispatch:
            self.dispatch(room['host'],'/cmd?'+cmd)
        return cmd

    def finish(self):
        for rid,room in self.rooms.items():
            poll=room['poll']
            if not poll or poll['end']>self.clock() or poll['state']!='open':
                continue
            # Resolve once before doing I/O. A missing HTTP reply must never replay a cue.
            votes=collections.Counter(scene for uid,scene in poll['votes'].items() if self.active(uid))
            poll['state']='empty'
            if not votes:
                continue
            top=max(votes.values())
            winner=secrets.choice([s for s,v in votes.items() if v==top])
            poll.update(winner=winner,state='result')
            if poll['auto']:
                if self.paused or room['busyUntil']>self.clock() or self.clock()-poll['end']>30:
                    poll['state']='held'
                else:
                    poll['state']='unknown'
                    try:
                        self.act(rid,'scene',winner)
                        poll['state']='sent' if self.dispatch else 'simulation'
                    except (RuntimeError,OSError,ValueError):
                        pass

    def view(self,user):
        uid=user['id']
        shared=[]
        names={}
        for rid in user['rooms']:
            r=self.rooms[rid]
            poll=r['poll']
            card=dict(id=rid,name=user['aliases'].get(rid,r['name']),limit=r['limit'],
                      note=r['note'] if r['busyUntil']>self.clock() else '',until=r['busyUntil'],
                      controller=r['controller'] if self.active(r['controller']) else 0,
                      offer=r["offer"] if r.get("pending") and self.active(r["offer"]) else -1,history=r['history'])
            if poll:
                totals=collections.Counter(s for i,s in poll['votes'].items() if self.active(i))
                card['poll']={**{k:v for k,v in poll.items() if k!='votes'},
                              'mine':poll['votes'].get(uid),'tally':[totals[i] for i in range(len(self.scenes))]}
            shared.append(card)
            names[rid]=[{'id':i,'name':p['name'],'role':p['role'],'rights':p['rights'] if uid==0 else []}
                        for i,p in self.people.items() if self.active(i) and rid in p['rooms']]
        items=[i for i in self.inbox if i['uid']==uid or uid==0 or
               (i['kind']=='suggest' and i['room'] in user['rooms'])]
        view=dict(me=user,now=int(self.clock()),rooms=shared,names=names,events=[e for e in self.events if e['room'] in user['rooms']],
                  inbox=items,scenes=[s['name'] for s in self.scenes],favorites=self.favorites,
                  simulation=not bool(self.dispatch))
        if uid==0:
            view.update(edits=[self.edit_view(i) for i in range(len(self.scenes))],
                        editing=self.editor['scene'] if self.editor and self.editor['until']>self.clock() else None,
                        paused=self.paused,roles={k:sorted(v) for k,v in RIGHTS.items()},
                        enabled=sorted(self.enabled),durations=DURATIONS,
                        guests=[{k:p[k] for k in ('id','name','role','until','connected','rights','rooms')}
                                for i,p in self.people.items() if i])
        return view

    def edit_view(self, index):
        return dict(scene=index, revision=self.revisions[index], **self.scenes[index])

    def edit(self, index, data):
        if integer(data['revision'], 1, 2**53-1) != self.revisions[index]:
            raise SceneConflict()
        # Do not change the meaning of an in-progress vote or a pending request.
        require(not any(r['poll'] and r['poll']['state']=='open' for r in self.rooms.values()))
        require(not any(i.get('scene')==index and i['status']=='waiting' for i in self.inbox))
        require(not any(e['scene']==index and e['at']>=self.clock() for e in self.events))
        replacement = dict(name=word(data['name']), effect=integer(data['effect'], 0, 65535),
                           level=integer(data['level'], 1, 50))
        self.scenes[index] = replacement
        self.revisions[index] += 1

    def mobile(self, data):
        with self.lock:
            token = data.get('key')
            if (not self.editor or self.paused or self.editor['until'] <= self.clock() or
                    not isinstance(token, str) or not token.isascii() or
                    not secrets.compare_digest(token, self.editor['key'])):
                raise PermissionError()
            index = self.editor['scene']
            require(data['op'] in ('read', 'edit'))
            if data['op'] == 'edit':
                self.edit(index, data)
            return self.edit_view(index)

    def operate(self,key,data):
        with self.lock:
            user=self.resolve(key)
            uid=user['id']
            user['connected']=True
            self.finish()
            op=data['op']
            extra={}
            if op=='state':
                return self.view(user)
            if op in ('edit','editor','endEditor'):
                if uid != 0:
                    raise PermissionError()
                if op=='endEditor':
                    self.editor=None
                else:
                    index=integer(data['scene'],0,len(self.scenes)-1)
                    if op=='edit':
                        self.edit(index,data)
                    else:
                        require(not self.paused)
                        self.editor=dict(scene=index,key=identifier(),until=self.clock()+300)
                        extra['editKey']=self.editor['key']
            elif op in ('enable','preview','invite','revoke','pause','decide','collect'):
                if uid!=0:
                    raise PermissionError()
                if op=='enable':
                    rights=set(data['rights'])
                    require(rights<=set.union(*RIGHTS.values()))
                    self.enabled=rights
                    # Cap existing rights as well. A re-enable never broadens an existing grant.
                    for i,p in self.people.items():
                        if i:
                            p['rights']=sorted(set(p['rights'])&rights)
                elif op in ('preview','invite'):
                    require(not self.paused)
                    guest=self.invite(data)
                    if op=='preview':
                        return self.view(guest)
                    require(len(self.people)<65)
                    i=self.next_id()
                    guest['id']=i
                    token=identifier()
                    self.keys[token]=i
                    self.people[i]=guest
                    extra['issued']=token
                elif op=='revoke':
                    i=integer(data['id'],1,self.serial)
                    require(i in self.people)
                    del self.people[i]
                    self.keys={k:n for k,n in self.keys.items() if n!=i}
                    for room in self.rooms.values():
                        if i in (room['controller'],room['offer']):
                            room.update(controller=0,offer=0,pending=False)
                elif op=='pause':
                    self.paused=not self.paused
                elif op=='collect':
                    self.toggle(self.favorites,data['scene'])
                else:
                    self.decide(data)
            elif op=='favorite':
                self.toggle(user['stars'],data['scene'])
            elif op=='home':
                require(type(data['rooms']) is list and 1<=len(data['rooms'])<=len(user['rooms']))
                rooms=[integer(n,0,len(self.rooms)-1) for n in data['rooms']]
                require(set(rooms)<=set(user['rooms']))
                user['home']=list(dict.fromkeys(rooms))
            else:
                if uid and op not in user['rights'] and op not in ('alias','extend','accept'):
                    raise PermissionError()
                rid=integer(data['room'],0,len(self.rooms)-1)
                if rid not in user['rooms']:
                    raise PermissionError()
                self.room_op(user,rid,op,data)
            return {**self.view(user),**extra}

    def toggle(self,items,index):
        integer(index,0,len(self.scenes)-1)
        if index in items:
            items.remove(index)
        else:
            items.append(index)

    def room_op(self,user,rid,op,data):
        room=self.rooms[rid]
        uid=user['id']
        def scene():
            return integer(data['scene'],0,len(self.scenes)-1)
        if not self.active(room['controller']):
            room.update(controller=0,offer=0,pending=False)
        if op in ACTIONS:
            if uid and room['controller'] not in (uid,0):
                raise PermissionError()
            if room['busyUntil']>self.clock() and data.get('noticed')!=room['busyUntil']:
                raise ValueError('check room note')
            self.act(rid,op,scene() if op=='scene' else None)
        elif op=='alias':
            user['aliases'][rid]=word(data['name'])
        elif op in ('help','extend','suggest'):
            if op=='extend':
                require(uid and user['until']-self.clock()<=900)
            item=dict(id=self.next_id(),room=rid,kind=op,by=user['name'],uid=uid,status='waiting',at=int(self.clock()))
            if op=='suggest':
                item['scene']=scene()
            if any(i['uid']==uid and i['room']==rid and i['kind']==op and i['status']=='waiting' for i in self.inbox):
                raise ValueError('pending')
            require(len(self.inbox)<128 or any(i['status']!='waiting' for i in self.inbox))
            if len(self.inbox)>=128:
                self.inbox.remove(next(i for i in self.inbox if i['status']!='waiting'))
            self.inbox.append(item)
        elif op=='busy':
            room['note']=word(data['text'],96)
            room['busyUntil']=int(self.clock())+60*integer(data['minutes'],1,120)
        elif op=='event':
            at=integer(data['at'],int(self.clock()),int(self.clock())+366*86400)
            self.events=[e for e in self.events if e['at']>=self.clock()-86400]
            require(len(self.events)<128)
            self.events.append(dict(at=at,room=rid,uid=uid,by=user['name'],role=user['role'],scene=scene()))
            self.events.sort(key=lambda e:e['at'])
        elif op=='ballot':
            require(uid==0 and type(data['auto']) is bool)
            poll=room['poll']
            require(not poll or poll['state']!='open')
            room['poll']=dict(end=int(self.clock())+integer(data['seconds'],10,7200),votes={},state='open',auto=data['auto'])
        elif op=='vote':
            poll=room['poll']
            require(poll and poll['state']=='open' and self.clock()<poll['end'])
            poll['votes'][uid]=scene()
        elif op=='handover':
            new=integer(data['id'],0,self.serial)
            require(room['controller'] in (uid,0) and new!=uid and self.active(new))
            target=self.people[new]
            require(rid in target['rooms'] and 'handover' in target['rights'])
            room['offer']=new
            room['controller']=uid
            room['pending']=True
        elif op=='accept':
            require(room.get('pending') and room['offer']==uid and 'handover' in user['rights'])
            require(self.active(room['controller']))
            room.update(controller=uid,offer=0,pending=False)
        else:
            raise ValueError('unknown action')
        if op in ACTIONS:
            room['history']=[{'at':int(self.clock()),'by':user['name'],'kind':op,'scene':data.get('scene') if op=='scene' else None},*room['history'][:3]]

    def decide(self,data):
        id_=integer(data['id'],1,self.serial)
        entry=next((x for x in self.inbox if x['id']==id_),None)
        require(entry and entry['status']=='waiting' and type(data['approve']) is bool)
        if not data['approve']:
            entry['status']='declined'
            return
        uid=entry['uid']
        require(self.active(uid) and not self.paused)
        if entry['kind']=='extend':
            require(data['minutes'] in DURATIONS)
            self.people[uid]['until']+=60*data['minutes']
        elif entry['kind']=='suggest':
            room=self.rooms[entry['room']]
            require(room['busyUntil']<=self.clock() or data.get('noticed')==room['busyUntil'])
            entry['status']='unknown'
            self.act(entry['room'],'scene',entry['scene'])
        entry['status']='accepted'


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*unused):
        pass

    def respond(self,code,body,mime='application/json; charset=utf-8'):
        payload=body if isinstance(body,bytes) else json.dumps(body,ensure_ascii=False).encode()
        self.send_response(code)
        for k,v in [('Cache-Control','no-store'),('Referrer-Policy','no-referrer'),('X-Content-Type-Options','nosniff'),
                    ('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'"),
                    ('Content-Type',mime),('Content-Length',str(len(payload)))]:
            self.send_header(k,v)
        self.end_headers()
        self.wfile.write(payload)

    def valid(self):
        return self.headers.get('Host')==self.server.authority

    def do_GET(self):
        if not self.valid() or self.path not in ('/','/panel.js','/panel.css'):
            return self.respond(404,{})
        filename,mime={'/':('index.html','text/html'),'/panel.js':('panel.js','text/javascript'),'/panel.css':('panel.css','text/css')}[self.path]
        self.respond(200,(FOLDER/filename).read_bytes(),mime+'; charset=utf-8')

    def do_POST(self):
        try:
            mobile = self.path=='/edit' and self.headers.get('Origin') is None
            browser = self.path=='/state' and self.headers.get('Origin')=='http://'+self.server.authority
            if not self.valid() or not (mobile or browser):
                raise PermissionError()
            if self.headers.get_content_type()!='application/json':
                raise ValueError('JSON only')
            size=integer(int(self.headers.get('Content-Length','0')),2,8192)
            payload=json.loads(self.rfile.read(size))
            if not isinstance(payload,dict):
                raise ValueError('object only')
            if mobile:
                return self.respond(200,self.server.family.mobile(payload))
            key=self.headers.get('Authorization','')
            if not key.startswith('Bearer '):
                raise PermissionError()
            result=self.server.family.operate(key[7:],payload)
        except SceneConflict:
            return self.respond(409,{'error':'revision'})
        except PermissionError:
            return self.respond(403,{})
        except (TypeError,KeyError,ValueError,RecursionError,OverflowError):
            return self.respond(400,{})
        except (RuntimeError,OSError):
            return self.respond(502,{})
        self.respond(200,result)


def server(host,port,state):
    if host!='127.0.0.1':
        host=fleet.local(host)
    srv=http.server.ThreadingHTTPServer((host,port),Handler)
    srv.authority=host+':'+str(srv.server_port)
    srv.family=state
    return srv


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--file',type=Path,default=FOLDER/'example.json')
    cli.add_argument('--listen',default='127.0.0.1')
    cli.add_argument('--port',type=int,default=8768)
    cli.add_argument('--apply',action='store_true')
    args=cli.parse_args()
    if args.apply and args.file.resolve()==(FOLDER/'example.json').resolve():
        cli.error('copy and configure your own room file before enabling output')
    family=Family(json.loads(args.file.read_text(encoding='utf-8')),fleet.request if args.apply else None)
    with server(args.listen,args.port,family) as app:
        print('Owner URL · keep private', 'http://'+app.authority+'/#'+family.owner,flush=True)
        app.timeout=.5
        try:
            while True:
                app.handle_request()
                with family.lock:
                    family.finish()
        except KeyboardInterrupt:
            pass
