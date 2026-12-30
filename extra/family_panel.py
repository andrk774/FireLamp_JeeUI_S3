"""In-memory household panel for a trusted LAN. Defaults to loopback simulation."""
import argparse
import collections
import copy
import http.server
import json
import os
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
ALL_RIGHTS=frozenset().union(*RIGHTS.values())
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
                aliases={},home=list(rooms),stars=[],connected=False,avatar=uid%8)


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
        self.people={0:member(0,'Хозяин','owner',list(self.rooms),'ru',0,ALL_RIGHTS)}
        self.keys={self.owner:0}
        self.last_seen={}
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

    @staticmethod
    def rights(values):
        require(type(values) is list and all(isinstance(v,str) for v in values))
        rights=set(values)
        require(len(rights)==len(values) and rights<=ALL_RIGHTS)
        return rights

    def grant(self,data):
        role=data['role']
        require(isinstance(role,str) and role in RIGHTS)
        require(type(data['rooms']) is list and 1<=len(data['rooms'])<=len(self.rooms))
        rooms=sorted(set(integer(r,0,len(self.rooms)-1) for r in data['rooms']))
        require(len(rooms)==len(data['rooms']))
        rights=self.rights(data['rights'])
        require(rights<=RIGHTS[role] and rights<=self.enabled)
        return role,rooms,sorted(rights)

    def invite(self,data):
        name=word(data['name'])
        role,rooms,rights=self.grant(data)
        lang=data.get('lang','ru')
        require(lang in ('ru','en') and type(data['minutes']) is int and data['minutes'] in DURATIONS)
        guest=member(-1,name,role,rooms,lang,int(self.clock())+60*data['minutes'],rights)
        guest['avatar']=(self.serial+1)%8
        return guest

    def allowed(self,uid,rid,action):
        if not self.active(uid):
            return False
        user=self.people[uid]
        if rid not in user['rooms']:
            return False
        if action=='extend':
            return uid!=0
        if action=='handover' and ACTIONS.isdisjoint(user['rights']):
            return False
        return action in user['rights']

    def prune(self):
        # Re-evaluate work queued before a grant changed. Re-enabling a right
        # must never restore a vote, an offer or an outstanding scene request.
        for uid,user in self.people.items():
            if uid and (self.paused or not self.active(uid)):
                user['connected']=False
        self.inbox=[i for i in self.inbox if self.allowed(i['uid'],i['room'],i['kind'])]
        self.events=[e for e in self.events if self.allowed(e['uid'],e['room'],'event')]
        for rid,r in self.rooms.items():
            if (self.paused or not self.allowed(r['controller'],rid,'handover') or
                    (r.get('pending') and not self.allowed(r['offer'],rid,'handover'))):
                r.update(controller=0,offer=0,pending=False)
            if r['busyUntil']<=self.clock() or not self.allowed(r.get('busyBy',0),rid,'busy'):
                r.update(busyUntil=0,busyBy=0,note='')
            poll=r['poll']
            if poll and poll['state']=='open':
                poll['votes']={i:s for i,s in poll['votes'].items() if self.allowed(i,rid,'vote')}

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
        with self.lock:
            self.prune()
            self._finish()

    def _finish(self):
        for rid,room in self.rooms.items():
            poll=room['poll']
            if not poll or poll['end']>self.clock() or poll['state']!='open':
                continue
            # Resolve once before doing I/O. A missing HTTP reply must never replay a cue.
            votes=collections.Counter(scene for uid,scene in poll['votes'].items() if self.allowed(uid,rid,'vote'))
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
        # JSON encoding happens outside the lock. Never hand out live lists.
        with self.lock:
            return copy.deepcopy(self._view(user))

    def room_rights(self,uid,rid):
        """Granted commands that the room's current controller allows."""
        room=self.rooms[rid]
        rights=set(self.people[uid]['rights'])
        if uid and room['controller'] not in (0,uid):
            rights-=ACTIONS
        if (self.paused or not self.allowed(uid,rid,'handover') or
                uid and room['controller']!=uid and (room['controller'] or room.get('pending'))):
            rights.discard('handover')
        return sorted(rights)

    def _view(self,user):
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
            can_pass=uid>=0 and 'handover' in self.room_rights(uid,rid)
            names[rid]=[{'id':i,'name':p['name'],'avatar':p['avatar'],'role':p['role'],
                         'canReceive':can_pass and i!=uid and self.allowed(i,rid,'handover'),
                         'rights':self.room_rights(i,rid) if uid==0 else []}
                        for i,p in self.people.items() if self.active(i) and (not i or not self.paused) and rid in p['rooms']]
        items=[i for i in self.inbox if i['room'] in user['rooms'] and
               (i['uid']==uid or uid==0 or i['kind']=='suggest')]
        # Resolve the organiser in this room, never via another room or a saved name.
        events=[dict(e,by=p['name'],role=p['role']) for e in self.events
                for p in names.get(e['room'],()) if p['id']==e['uid']]
        view=dict(me=user,now=int(self.clock()),rooms=shared,names=names,events=events,
                  inbox=items,scenes=[s['name'] for s in self.scenes],favorites=self.favorites,
                  simulation=not bool(self.dispatch))
        if uid==0:
            view.update(edits=[self.edit_view(i) for i in range(len(self.scenes))],
                        editing=self.editor['scene'] if self.editor and self.editor['until']>self.clock() else None,
                        paused=self.paused,roles={k:sorted(v) for k,v in RIGHTS.items()},
                        enabled=sorted(self.enabled),durations=DURATIONS,
                        guests=[dict(lastSeen=self.last_seen.get(i,0),
                                     **{k:p[k] for k in ('id','name','avatar','role','until','connected','rights','rooms')})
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
                self.prune()
                self.edit(index, data)
            return self.edit_view(index)

    def operate(self,key,data):
        with self.lock:
            user=self.resolve(key)
            uid=user['id']
            op=data['op']
            # If a poll expires at the very moment of a restriction, apply the
            # restriction first. On resume, finish any elapsed poll while paused.
            restrict=not uid and (op in ('enable','access','revoke') or (op=='pause' and not self.paused))
            if not restrict:
                self.finish()
                # A pending poll may have waited for a slow lamp response.
                self.resolve(key)
            extra={}
            if op=='state':
                require(type(data.get('background',False)) is bool)
            elif op=='profile':
                require(set(data)=={'op','name','avatar'})
                user.update(name=word(data['name']),avatar=integer(data['avatar'],0,7))
            elif op in ('edit','editor','endEditor'):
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
            elif op in ('enable','preview','invite','access','revoke','pause','decide','collect'):
                if uid!=0:
                    raise PermissionError()
                if op=='enable':
                    rights=self.rights(data['rights'])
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
                elif op=='access':
                    require(not self.paused and set(data)=={'op','id','rooms','rights','role'})
                    i=integer(data['id'],1,self.serial)
                    require(self.active(i))
                    role,rooms,rights=self.grant(data)
                    guest=self.people[i]
                    guest.update(role=role,rooms=rooms,rights=rights,
                                 home=[r for r in guest['home'] if r in rooms] or rooms.copy(),
                                 aliases={r:v for r,v in guest['aliases'].items() if r in rooms})
                elif op=='revoke':
                    i=integer(data['id'],1,self.serial)
                    require(i in self.people)
                    del self.people[i]
                    self.last_seen.pop(i,None)
                    self.keys={k:n for k,n in self.keys.items() if n!=i}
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
            if restrict:
                self.finish()
            user['connected']=True
            if op!='state' or not data.get('background'):
                self.last_seen[uid]=int(self.clock())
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
            room.update(note=word(data['text'],96),busyBy=uid,
                        busyUntil=int(self.clock())+60*integer(data['minutes'],1,120))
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
            require(not self.paused and new!=uid and self.allowed(uid,rid,'handover') and self.allowed(new,rid,'handover'))
            require(not uid or (room['controller']==uid or not room['controller'] and not room.get('pending')))
            room['offer']=new
            room['controller']=uid
            room['pending']=True
        elif op=='accept':
            require(room.get('pending') and room['offer']==uid and self.allowed(uid,rid,'handover'))
            require(self.allowed(room['controller'],rid,'handover'))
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
        require(not self.paused and self.allowed(uid,entry['room'],entry['kind']))
        if entry['kind']=='extend':
            require(type(data['minutes']) is int and data['minutes'] in DURATIONS)
            self.people[uid]['until']+=60*data['minutes']
        elif entry['kind']=='suggest':
            room=self.rooms[entry['room']]
            require(room['busyUntil']<=self.clock() or data.get('noticed')==room['busyUntil'])
            entry['status']='unknown'
            self.act(entry['room'],'scene',entry['scene'])
        entry['status']='accepted'


def unique_object(pairs):
    obj=dict(pairs)
    require(len(pairs)==len(obj))
    return obj


def invalid_constant(value):
    raise ValueError('non-finite JSON')


class Handler(http.server.BaseHTTPRequestHandler):
    timeout=10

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
        return self.headers.get_all('Host')==[self.server.authority]

    def do_GET(self):
        if not self.valid() or self.path not in ('/','/panel.js','/panel.css','/qr.js'):
            return self.respond(404,{})
        if self.path=='/qr.js':
            qr=FOLDER.parent.parent/'data'/'qr.js'
            if not qr.is_file():
                return self.respond(404,{})
            return self.respond(200,qr.read_bytes(),'text/javascript; charset=utf-8')
        filename,mime={'/':('index.html','text/html'),'/panel.js':('panel.js','text/javascript'),'/panel.css':('panel.css','text/css')}[self.path]
        self.respond(200,(FOLDER/filename).read_bytes(),mime+'; charset=utf-8')

    def do_POST(self):
        try:
            origins=self.headers.get_all('Origin',[])
            auth=self.headers.get_all('Authorization',[])
            native=self.path in ('/edit','/remote') and not origins and not auth
            browser=(self.path=='/state' and origins==['http://'+self.server.authority]
                     and len(auth)==1 and auth[0].startswith('Bearer '))
            if not self.valid() or not (native or browser):
                raise PermissionError()
            require(len(self.headers.get_all('Content-Type',[]))==1 and
                    self.headers.get_content_type()=='application/json' and
                    self.headers.get_content_charset('utf-8')=='utf-8')
            lengths=self.headers.get_all('Content-Length',[])
            require('Transfer-Encoding' not in self.headers and len(lengths)==1 and
                    lengths[0].isascii() and lengths[0].isdecimal())
            size=integer(int(lengths[0]),2,8192)
            raw=self.rfile.read(size)
            require(len(raw)==size)
            payload=json.loads(raw.decode('utf-8'),object_pairs_hook=unique_object,parse_constant=invalid_constant)
            require(isinstance(payload,dict))
            if self.path=='/edit':
                result=self.server.family.mobile(payload)
            else:
                token=payload.pop('key',None) if native else auth[0][7:]
                result=self.server.family.operate(token,payload)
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


def save_owner_url(path,url):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w',encoding='utf-8') as private:
        print(url,file=private)


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--file',type=Path,default=FOLDER/'example.json')
    cli.add_argument('--listen',default='127.0.0.1')
    cli.add_argument('--port',type=int,default=8768)
    cli.add_argument('--apply',action='store_true')
    cli.add_argument('--owner-file',type=Path,help='Write the owner URL to a new private file instead of stdout')
    args=cli.parse_args()
    if args.apply and args.file.resolve()==(FOLDER/'example.json').resolve():
        cli.error('copy and configure your own room file before enabling output')
    family=Family(json.loads(args.file.read_text(encoding='utf-8')),fleet.request if args.apply else None)
    with server(args.listen,args.port,family) as app:
        url='http://'+app.authority+'/#'+family.owner
        if args.owner_file:
            try:
                save_owner_url(args.owner_file,url)
            except OSError:
                cli.error('choose a new, writable private file for --owner-file')
            print('Owner URL saved in the requested private file',flush=True)
        else:
            print('Owner URL · keep private',url,flush=True)
        app.timeout=.5
        try:
            while True:
                app.handle_request()
                family.finish()
        except KeyboardInterrupt:
            pass
