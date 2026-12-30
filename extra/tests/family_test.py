"""Only loopback HTTP requests. Lamp commands are captured in memory."""
import contextlib
import http.client
import io
import os
import tempfile
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from family_panel import Family,FOLDER,RIGHTS,SceneConflict,server,save_owner_url


class Visits(unittest.TestCase):
    def setUp(self):
        self.now=1000
        self.out=[]
        self.f=Family(json.loads((FOLDER/'example.json').read_text()),lambda *a:self.out.append(a),lambda:self.now)
        self.owner=self.f.owner
        self.do(self.owner,'enable',rights=list(RIGHTS['resident']))
        self.key=self.visit()
    def do(self,key,op,**args):
        return self.f.operate(key,dict(op=op,**args))
    def visit(self,role='resident',rooms=None):
        return self.do(self.owner,'invite',role=role,name='Anne',rooms=rooms or [0],lang='en',
                       minutes=15,rights=list(RIGHTS[role]))['issued']
    def test_shared_revision(self):
        mobile=self.f.mobile
        with self.assertRaises(PermissionError):
            self.do(self.key,'editor',scene=0)
        self.assertNotIn('edits',self.do(self.key,'state'))
        key=self.do(self.owner,'editor',scene=0)['editKey']
        self.assertNotIn('editKey',self.do(self.owner,'state'))
        edit=dict(key=key,revision=1,name='Ночь',level=6,effect=1)
        result=mobile(dict(edit,op='edit',scene=2))
        self.assertEqual((result['scene'],result['revision']),(0,2))
        with self.assertRaises(SceneConflict):
            self.do(self.owner,'edit',scene=0,revision=1)
        self.do(self.owner,'edit',scene=0,revision=2,name='Обновлено',effect=3,level=15)
        with self.assertRaises(SceneConflict):
            mobile(dict(edit,op='edit'))
        self.assertEqual(mobile(dict(key=key,op='read'))['name'],'Обновлено')
        self.assertEqual(self.out,[])

    def test_edit_permissions(self):
        key=self.do(self.owner,'editor',scene=0)['editKey']
        edit=dict(key=key,revision=1,name='Сон',level=3,effect=2,op='edit')
        for extra in ({'level':55},{'level':False},{'effect':1.2},{'name':' '},{'op':'off'}):
            with self.assertRaises(ValueError):
                self.f.mobile({**edit,**extra})
        self.do(self.owner,'ballot',room=0,seconds=45,auto=False)
        with self.assertRaises(ValueError):
            self.f.mobile(edit)
        self.do(self.owner,'endEditor')
        with self.assertRaises(PermissionError):
            self.f.mobile(edit)
        edit['key']=self.do(self.owner,'editor',scene=0)['editKey']
        self.now+=300
        with self.assertRaises(PermissionError):
            self.f.mobile(edit)
        self.assertEqual(self.out,[])

    def test_scope(self):
        info=self.do(self.key,'state')
        self.assertEqual(len(info['rooms']),1)
        self.assertNotIn('192.168.',json.dumps(info))
        self.assertNotIn('guests',info)
        for op in ('pause','enable','invite','decide','collect','revoke'):
            with self.assertRaises(PermissionError):
                self.do(self.key,op)
        with self.assertRaises(PermissionError):
            self.do(self.key,'night',room=1)
        self.do(self.key,'scene',room=0,scene=2)
        self.assertIn('brtpct=12',self.out[0][1])
        for bad in (-1,False,'0',4):
            with self.assertRaises(ValueError):
                self.do(self.key,'scene',room=0,scene=bad)
        self.assertEqual(len(self.out),1)
    def test_role(self):
        guest=self.visit('nanny')
        with self.assertRaises(PermissionError):
            self.do(guest,'scene',room=0,scene=1)
        self.do(guest,'night',room=0)
        self.do(self.owner,'enable',rights=['help'])
        self.do(self.owner,'enable',rights=list(RIGHTS['resident']))
        with self.assertRaises(PermissionError):
            self.do(guest,'night',room=0)
        self.assertEqual(len(self.out),1)
    def test_expiry(self):
        self.do(self.key,'extend',room=0)
        i=self.do(self.owner,'state')['inbox'][0]['id']
        self.do(self.owner,'decide',id=i,approve=True,minutes=30)
        self.now+=1200
        self.do(self.key,'state')
        self.now+=1800
        with self.assertRaises(PermissionError):
            self.do(self.key,'night',room=0)
    def test_revocation(self):
        uid=self.do(self.key,'state')['me']['id']
        self.do(self.owner,'pause')
        with self.assertRaises(PermissionError):
            self.do(self.key,'state')
        self.do(self.owner,'pause')
        self.do(self.owner,'revoke',id=uid)
        with self.assertRaises(PermissionError):
            self.do(self.key,'state')
    def test_private(self):
        self.do(self.key,'alias',room=0,name='My room')
        self.do(self.key,'favorite',scene=0)
        info=self.do(self.owner,'collect',scene=1)
        self.assertNotIn('My room',json.dumps(info))
        self.assertEqual(info['me']['stars'],[])
        other=self.do(self.key,'state')
        self.assertEqual(other['favorites'],[1])
        self.assertEqual(other['rooms'][0]['name'],'My room')
    def test_ballot(self):
        self.do(self.owner,'ballot',room=0,seconds=10,auto=True)
        for choice in (0,2):
            self.do(self.key,'vote',room=0,scene=choice)
        self.assertEqual(self.out,[])
        self.now+=10
        self.f.finish();self.f.finish()
        self.assertEqual(len(self.out),1)
        self.assertIn('effect=5',self.out[0][1])
        with self.assertRaises(ValueError):
            self.do(self.key,'vote',room=0,scene=1)
    def test_busy(self):
        self.do(self.owner,'ballot',room=0,seconds=10,auto=True)
        self.do(self.key,'vote',room=0,scene=1)
        self.do(self.key,'busy',room=0,text='Nap',minutes=10)
        self.now+=11
        self.f.finish()
        with self.assertRaises(ValueError):
            self.do(self.owner,'night',room=0)
        self.assertFalse(self.out)
    def test_handover(self):
        other=self.visit()
        uid=self.do(other,'state')['me']['id']
        self.do(self.key,'handover',room=0,id=uid)
        with self.assertRaises(PermissionError):
            self.do(other,'night',room=0)
        self.do(other,'accept',room=0)
        self.do(other,'night',room=0)
        with self.assertRaises(PermissionError):
            self.do(self.key,'night',room=0)
    def test_suggest(self):
        self.do(self.key,'suggest',room=0,scene=1)
        i=self.do(self.owner,'state')['inbox'][0]['id']
        self.assertFalse(self.out)
        self.do(self.owner,'decide',id=i,approve=True)
        with self.assertRaises(ValueError):
            self.do(self.owner,'decide',id=i,approve=True)
        self.assertEqual(len(self.out),1)
    def test_preview_and_restricted_calendar_profile(self):
        data=dict(role='reader',name='Preview',rooms=[0],minutes=15,rights=['help'])
        sample=self.do(self.owner,'preview',**data)
        self.assertEqual(sample['me']['rights'],['help'])
        key=self.do(self.owner,'invite',**data)['issued']
        for action in RIGHTS['resident']-{'help'}:
            with self.subTest(action=action),self.assertRaises(PermissionError):
                self.do(key,action,room=0,scene=0)
        self.assertFalse(self.out)
        uid=self.do(self.key,'event',room=0,scene=1,at=1030)['me']['id']
        self.do(self.key,'profile',name='Ира',avatar=6)
        guest=self.do(key,'state')
        self.assertEqual(guest['events'][0]['by'],'Ира')
        self.assertTrue(all(not p['rights'] and not p['canReceive'] for p in guest['names'][0]))
        self.assertFalse(self.do(self.owner,'pause')['events'])
        self.assertTrue(self.do(self.owner,'pause')['events'])
        self.do(self.owner,'revoke',id=uid)
        self.assertFalse(self.do(key,'state')['events'])

    def test_effective_access_depends_on_room_controller(self):
        key=self.visit(rooms=[0,1])
        self.do(self.key,'handover',room=0,id=self.do(key,'state')['me']['id'])
        self.do(key,'accept',room=0)
        state=self.do(self.owner,'state')
        self.assertFalse(set(state['names'][0][1]['rights'])&{'night','off','scene','handover'})
        self.assertIn('scene',state['names'][0][2]['rights'])
        uid=self.do(key,'state')['me']['id']
        state=self.do(self.owner,'access',id=uid,rooms=[0],role='resident',rights=['handover'])
        self.assertEqual(state['names'][0][2]['rights'],[])

    def test_calendar(self):
        state=self.do(self.key,'event',room=0,scene=1,at=1020)
        self.assertEqual(state['events'][0]['by'],'Anne')
        self.assertFalse(self.do(self.visit('reader',[1]),'state')['events'])
        self.assertFalse(self.out)

    def test_profile_and_activity_are_private(self):
        before=self.do(self.owner,'state')
        guest=before['guests'][0]
        uid=guest['id']
        self.assertEqual((guest['avatar'],guest['lastSeen']),(uid%8,0))
        self.assertEqual(before['me']['avatar'],0)
        self.do(self.owner,'profile',name='Лена',avatar=7)
        self.now+=3
        updated=self.do(self.key,'profile',name='  Юра  ',avatar=3)
        self.assertEqual((updated['me']['name'],updated['me']['avatar']),('Юра',3))
        self.assertEqual([(p['name'],p['avatar']) for p in updated['names'][0]],[('Лена',7),('Юра',3)])
        self.assertNotIn('lastSeen',json.dumps(updated))
        self.assertNotIn('guests',updated)
        self.now+=8
        self.do(self.key,'state',background=True)
        for avatar in (False,1.0,'1',8,-1):
            with self.assertRaises(ValueError):
                self.do(self.key,'profile',name='Other',avatar=avatar)
        with self.assertRaises(ValueError):
            self.do(self.key,'profile',name=' ',avatar=4)
        self.do(self.visit(),'state')
        now=self.do(self.owner,'state')
        self.assertEqual((now['now'],now['guests'][0]['lastSeen']),(1011,1003))
        self.assertEqual(now['guests'][0]['name'],'Юра')
        self.assertEqual(before['me']['name'],'Хозяин')
        self.assertEqual(guest['lastSeen'],0)
        self.do(self.key,'state')
        self.assertEqual(self.do(self.owner,'state')['guests'][0]['lastSeen'],1011)

    def test_access_is_owner_only_and_atomic(self):
        uid=self.do(self.key,'state')['me']['id']
        valid=dict(id=uid,role='reader',rights=['help'],rooms=[1])
        with self.assertRaises(PermissionError):
            self.do(self.key,'access',**valid)
        for bad in ({'id':0},{'id':True},{'rooms':[]},{'rooms':[False]},{'rooms':[1,1]},
                    {'rooms':[2]},{'role':'owner'},{'rights':['night']},{'rights':{'help':1}}):
            with self.assertRaises(ValueError):
                self.do(self.owner,'access',**{**valid,**bad})
        self.assertEqual(self.do(self.key,'state')['me']['role'],'resident')
        self.do(self.owner,'enable',rights=['vote'])
        with self.assertRaises(ValueError):
            self.do(self.owner,'access',**valid)
        self.now+=901
        with self.assertRaises(ValueError):
            self.do(self.owner,'access',**{**valid,'rights':['vote']})

    def test_room_removal_forgets_private_state_and_pending_actions(self):
        key=self.visit(rooms=[0,1])
        info=self.do(key,'profile',name='Eva',avatar=6)['me']
        self.do(key,'home',rooms=[0])
        self.do(key,'alias',room=0,name='PRIVATE')
        self.do(key,'event',room=0,scene=1,at=self.now+20)
        self.do(key,'busy',room=0,text='PRIVATE',minutes=5)
        self.do(key,'help',room=0)
        self.do(key,'suggest',room=0,scene=1)
        self.do(key,'help',room=1)
        self.do(self.owner,'ballot',room=0,seconds=10,auto=True)
        self.do(key,'vote',room=0,scene=1)
        self.do(key,'handover',room=0,id=0)
        request=next(x for x in self.do(self.owner,'state')['inbox'] if x['kind']=='suggest')
        result=self.do(self.owner,'access',id=info['id'],role='reader',rooms=[1],rights=['help'])
        self.assertNotIn('issued',result)
        self.assertNotIn('PRIVATE',json.dumps(result))
        room=result['rooms'][0]
        self.assertEqual((room['controller'],room['offer'],room['note'],sum(room['poll']['tally'])),(0,-1,'',0))
        self.assertFalse(result['events'])
        with self.assertRaises(ValueError):
            self.do(self.owner,'decide',id=request['id'],approve=True)
        current=self.do(key,'state')
        self.assertEqual([i['room'] for i in current['inbox']],[1])
        self.assertEqual(current['me'],{**info,'home':[1],'rooms':[1],'role':'reader','rights':['help']})
        with self.assertRaises(PermissionError):
            self.do(key,'help',room=0)
        with self.assertRaises(PermissionError):
            self.do(key,'night',room=1)
        self.now+=11
        self.f.finish()
        self.assertFalse(self.out)

    def test_global_reduction_and_revoke_do_not_replay(self):
        uid=self.do(self.key,'state')['me']['id']
        self.do(self.owner,'handover',room=0,id=uid)
        self.do(self.owner,'ballot',room=0,seconds=10,auto=True)
        self.do(self.key,'vote',room=0,scene=2)
        self.do(self.key,'suggest',room=0,scene=2)
        self.now+=10
        self.do(self.owner,'enable',rights=['help'])
        self.do(self.owner,'enable',rights=list(RIGHTS['resident']))
        with self.assertRaises(ValueError):
            self.do(self.key,'accept',room=0)
        self.assertFalse(self.do(self.owner,'state')['inbox'])
        self.assertFalse(self.out)
        self.do(self.key,'help',room=0)
        view=self.do(self.owner,'revoke',id=uid)
        self.assertFalse(view['inbox'])
        self.assertFalse(view['guests'])
        with self.assertRaises(PermissionError):
            self.do(self.key,'state')

    def test_pause_and_expired_controller(self):
        self.do(self.key,'handover',room=0,id=0)
        self.do(self.owner,'ballot',room=0,seconds=10,auto=True)
        self.do(self.key,'vote',room=0,scene=0)
        self.now+=10
        paused=self.do(self.owner,'pause')
        self.assertFalse(self.out)
        self.assertEqual([i['id'] for i in paused['names'][0]],[0])
        self.assertEqual(paused['rooms'][0]['controller'],0)
        self.assertFalse(paused['guests'][0]['connected'])
        self.do(self.owner,'pause')
        with self.assertRaises(ValueError):
            self.do(self.owner,'accept',room=0)
        self.do(self.key,'handover',room=0,id=0)
        self.now+=901
        view=self.do(self.owner,'state')
        self.assertEqual(view['rooms'][0]['offer'],-1)
        self.assertFalse(view['guests'][0]['connected'])
        self.assertFalse(self.out)

    def test_offer_and_note_cannot_outlive_their_grant(self):
        target=self.visit()
        uid=self.do(target,'state')['me']['id']
        self.do(self.key,'handover',room=0,id=uid)
        self.do(self.owner,'access',id=uid,role='resident',rooms=[0],rights=['handover'])
        card=self.do(self.owner,'state')['rooms'][0]
        self.assertEqual((card['controller'],card['offer']),(0,-1))
        with self.assertRaises(ValueError):
            self.do(target,'accept',room=0)
        self.do(self.key,'busy',room=0,text='First',minutes=3)
        with self.assertRaises(ValueError):
            self.do(self.key,'busy',room=0,text='Second',minutes=0)
        self.assertEqual(self.do(self.owner,'state')['rooms'][0]['note'],'First')
        self.do(self.owner,'revoke',id=uid)
        self.assertEqual(self.do(self.owner,'state')['rooms'][0]['note'],'First')
        self.do(self.owner,'enable',rights=['vote'])
        self.assertEqual(self.do(self.owner,'state')['rooms'][0]['note'],'')

    def test_expired_while_waiting_for_dispatch(self):
        self.do(self.owner,'ballot',room=0,seconds=10,auto=True)
        self.do(self.owner,'vote',room=0,scene=0)
        self.now+=10
        def slow(*args):
            self.out.append(args)
            self.now+=900
        self.f.dispatch=slow
        with self.assertRaises(PermissionError):
            self.do(self.key,'night',room=0)
        self.assertEqual(len(self.out),1)

    def test_revocation_on_deadline_clears_contributions(self):
        uid=self.do(self.key,'state')['me']['id']
        self.do(self.owner,'ballot',room=0,seconds=10,auto=True)
        self.do(self.key,'vote',room=0,scene=0)
        self.do(self.key,'suggest',room=0,scene=0)
        self.do(self.key,'busy',room=0,text='Nap',minutes=3)
        other=self.visit('reader')
        self.now+=10
        self.do(self.owner,'revoke',id=uid)
        view=self.do(other,'state')
        self.assertFalse(view['inbox'])
        self.assertEqual(view['rooms'][0]['note'],'')
        self.assertEqual(view['rooms'][0]['poll']['state'],'empty')
        self.assertNotIn(uid,[p['id'] for p in view['names'][0]])
        self.assertFalse(self.out)

    def test_concurrent_snapshots(self):
        start=threading.Barrier(6)
        def update(i):
            start.wait(timeout=5)
            return self.do(self.key,'profile',name='user'+str(i),avatar=i)
        with ThreadPoolExecutor(max_workers=6) as threads:
            results=list(threads.map(update,range(6)))
        for i,view in enumerate(results):
            self.assertEqual((view['me']['name'],view['names'][0][1]['avatar']),('user'+str(i),i))
        results[0]['me']['rooms'].append(1)
        results[0]['names'][0].clear()
        self.assertEqual(self.do(self.key,'state')['me']['rooms'],[0])

    def test_owner_file_never_overwritten_or_logged(self):
        with tempfile.TemporaryDirectory() as folder:
            private=Path(folder)/'owner.txt'
            logs=io.StringIO()
            with contextlib.redirect_stderr(logs),contextlib.redirect_stdout(logs):
                save_owner_url(private,'http://localhost/#'+self.owner)
                with self.assertRaises(FileExistsError):
                    save_owner_url(private,'replacement')
            self.assertEqual(private.read_text().strip(),'http://localhost/#'+self.owner)
            if os.name=='posix':
                self.assertEqual(private.stat().st_mode & 0o077,0)
            self.assertNotIn(self.owner,logs.getvalue())

    def test_native_http_isolated_from_browser_and_editor(self):
        with server('127.0.0.1',0,self.f) as app:
            thread=threading.Thread(target=app.serve_forever,args=(.01,),daemon=True)
            thread.start()
            def send(path,body,**headers):
                conn=http.client.HTTPConnection(app.authority,timeout=3)
                try:
                    conn.request('POST',path,body if isinstance(body,bytes) else json.dumps(body),
                                 {'Content-Type':'application/json',**headers})
                    reply=conn.getresponse()
                    self.assertEqual(reply.getheader('Cache-Control'),'no-store')
                    return reply.status,json.loads(reply.read())
                finally:
                    conn.close()
            origin='http://'+app.authority
            auth='Bearer '+self.key
            body={'op':'state','key':self.key}
            logs=io.StringIO()
            try:
                with contextlib.redirect_stderr(logs),contextlib.redirect_stdout(logs):
                    for path,expected in [('/qr.js',200),('/qr.js?file=panel',404),
                                          ('/data/qr.js',404),('/../data/qr.js',404),('/remote',404)]:
                        conn=http.client.HTTPConnection(app.authority,timeout=3)
                        try:
                            conn.request('GET',path)
                            response=conn.getresponse()
                            self.assertEqual(response.status,expected)
                            if expected==200:
                                self.assertEqual(response.headers.get_content_type(),'text/javascript')
                                self.assertEqual(response.read(),(FOLDER.parent.parent/'data/qr.js').read_bytes())
                        finally:
                            conn.close()
                    code,guest=send('/remote',body,**{'Content-Type':'application/json; charset=utf-8'})
                    self.assertEqual(code,200)
                    self.assertNotIn('guests',guest)
                    self.assertNotIn(self.key,json.dumps(guest))
                    code,owner=send('/remote',dict(body,key=self.owner))
                    self.assertEqual(code,200)
                    self.assertNotIn(self.owner,json.dumps(owner))
                    self.assertIn('guests',owner)
                    uid=guest['me']['id']
                    code,custom=send('/remote',dict(body,op='profile',name='Анна',avatar=2))
                    self.assertEqual((code,custom['me']['avatar']),(200,2))
                    change=dict(body,op='access',id=uid,rooms=[1],rights=['help'],role='reader')
                    self.assertEqual(send('/remote',change)[0],403)
                    self.assertEqual(send('/remote',dict(change,key=self.owner))[0],200)
                    self.assertEqual(send('/state',{'op':'state'},Origin=origin,Authorization=auth)[1]['me']['rooms'],[1])
                    self.assertEqual(send('/remote',dict(body,op='night',room=1))[0],403)
                    self.assertEqual(send('/remote',dict(body,op='help',room=1))[0],200)
                    self.assertEqual(send('/remote',dict(body,op='pause'))[0],403)
                    self.assertEqual(send('/remote',body,Origin=origin)[0],403)
                    self.assertEqual(send('/remote',body,Authorization=auth)[0],403)
                    self.assertEqual(send('/remote?key='+self.owner,body)[0],403)
                    self.assertEqual(send('/remote',{'op':'state'})[0],403)
                    self.assertEqual(send('/remote',body,**{'Content-Type':'text/plain'})[0],400)
                    for broken in (b'[]',b'{"op":"state","op":"profile"}',b'{"n":NaN}',b'{}'*5000,b'\xff'):
                        self.assertEqual(send('/remote',broken)[0],400)
                    self.assertEqual(send('/state',body,Origin=origin)[0],403)
                    self.assertEqual(send('/state',body,Authorization=auth)[0],403)
                    self.assertEqual(send('/state',{'op':'state'},Origin=origin,Authorization=auth)[0],200)
                    self.assertEqual(send('/edit',body)[0],403)
                    editor=self.do(self.owner,'editor',scene=1)['editKey']
                    self.assertEqual(send('/remote',dict(body,key=editor))[0],403)
                    self.assertEqual(send('/edit',{'key':editor,'op':'read'})[0],200)
                    self.do(self.owner,'revoke',id=guest['me']['id'])
                    self.assertEqual(send('/remote',body)[0],403)
                self.assertNotIn(self.key,logs.getvalue())
                self.assertNotIn(self.owner,logs.getvalue())
            finally:
                app.shutdown()
                thread.join(2)

if __name__=='__main__':unittest.main()
