"""No real network requests. Validate room scopes, session lifecycle and once-only votes."""
import sys
import json
from pathlib import Path
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from family_panel import Family,FOLDER,RIGHTS,SceneConflict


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
    def test_calendar(self):
        state=self.do(self.key,'event',room=0,scene=1,at=1020)
        self.assertEqual(state['events'][0]['by'],'Anne')
        self.assertFalse(self.do(self.visit('reader',[1]),'state')['events'])
        self.assertFalse(self.out)

if __name__=='__main__':unittest.main()
