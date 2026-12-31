'use strict';
const assert = require('node:assert/strict');

// Raw HTTP response bodies are JSON.stringify(fixtures[kind][path]).
const fixtures = {
  fire: {
    '/state': {
      profile:'FireLamp Pro', studio:1, show12:7, showRGB:0x167baa,
      pwr:true, bright:50, brtscale:100, effect:42, sleep:15
    },
    '/json/state': {
      on:true, bri:128, nl:{on:true, dur:15, mode:1, tbri:0},
      seg:[{id:0, fx:2, sx:128, ix:128, col:[[255,160,0],[0,0,0],[0,0,0]]}]
    },
    '/json/info': {leds:{count:96}, live:false},
    '/bridge/info': {
      realtime:true, ready:true, effect:42, controls:[
        {id:0, type:0, label:'speed', min:1, max:10, value:4},
        {id:1, type:0, label:'scale', min:0, max:100, value:80}
      ]
    },
    '/json/eff':['empty','fire2012','bouncingballs','rainbow']
  },
  legacy: {
    '/{token}/isHardwareConnected':true,
    '/{token}/get/V0':['0'],
    '/{token}/get/V1':['1'],
    '/{token}/get/V2':['127'],
    '/{token}/get/V3':['60','143','158'],
    '/{token}/get/V4':['23.75'],
    '/{token}/get/V5':[]
  }
};
module.exports = { fixtures };

async function main() {
  require('../app/src/main/assets/device.js');
  const d = globalThis.Device;
  const base = 'http://192.168.1.1:8080';
  const id = 'secret-reference';
  const fire = {kind:'fire', base:base + '/', id, widgets:[{key:'sx'}, {key:'ix'}]};
  const legacy = {kind:'legacy', base, id, widgets:[
    {key:'V0',type:'switch'}, {key:'V1',type:'switch'}, {key:'V2',type:'slider',min:0,max:255},
    {key:'V3',type:'color'}, {key:'V4',type:'gauge'}, {key:'V5',type:'gauge'}, {key:'V2',type:'gauge'}
  ]};
  const table = JSON.parse(JSON.stringify({...fixtures.fire, ...fixtures.legacy}));
  const calls = [];
  async function request(method, url, body, secretKey) {
    assert.equal(typeof body, 'string');
    assert.equal(secretKey, id);
    assert.ok(url.startsWith(base + '/'));
    const path = url.slice(base.length);
    calls.push([method,path,body ? JSON.parse(body) : '']);
    if (method === 'GET') {
      assert.equal(body,'');
      assert.ok(path in table);
      if (table[path] instanceof Error) throw table[path];
      return JSON.stringify(table[path]);
    }
    if (method === 'PUT') return '';
    if (method === 'POST') return path === '/json/state' ? '{"success":true}' :
      (JSON.parse(body).op === 'set' ? '{"controls":[]}' : '{}');
    assert.fail(method);
  }
  async function command(p, key, value, method, path, payload) {
    calls.length = 0;
    await d.write(p, key, value, request);
    assert.deepEqual(calls, [[method,path,payload]]);
  }
  // Native controls must travel with their exact values, not a lossy 0..255 round trip.
  const pair=[{...fire,id:'a',widgets:[]},{...fire,id:'b',base:'http://192.168.1.2',widgets:[]}];
  const sample=JSON.parse(JSON.stringify(fixtures.fire));
  sample['/state'].show12=0;
  const scale=sample['/bridge/info'].controls[1],transferCalls=[];
  const endpoint=async(method,url,payload)=>{
    if(method==='GET')return JSON.stringify(sample[new URL(url).pathname]);
    transferCalls.push(JSON.parse(payload));return '{"controls":[]}';
  };
  Object.assign(scale,{min:0,max:1000,value:777});
  await d.read(pair[0],endpoint,true);
  scale.value=100;scale.max=800;
  await d.read(pair[1],endpoint,true);
  assert.equal(d.controlCopy(...pair,'ix'),null,'mismatched ranges');
  scale.max=1000;scale.label='intensity';
  await d.read(pair[1],endpoint,true);
  assert.equal(d.controlCopy(...pair,'ix'),null,'intensity is not scale');
  scale.label='Масштаб';
  await d.read(pair[1],endpoint,true);
  const plan=d.controlCopy(...pair,'ix');
  await plan.write(endpoint);
  assert.deepEqual(transferCalls,[{op:'set',id:42,idx:1,previous:100,value:777}]);
  assert.equal(plan.confirmed(),false,'requires fresh readback');
  scale.value=776;
  await d.read(pair[1],endpoint,true);
  assert.equal(plan.confirmed(),false,'same 8-bit level, different native step');
  await assert.rejects(plan.write(endpoint));
  assert.equal(transferCalls.length,1,'no retry over a modified target');
  scale.value=777;
  await d.read(pair[1],endpoint,true);
  assert.equal(plan.confirmed(),true);
  const normal = {on:true, bri:128, sleep:15, fx:2};
  assert.deepEqual(await d.read(fire, request), {...normal,color:'#167baa'});
  assert.equal(calls.length, 2);
  assert.deepEqual(await d.effects(fire, request), fixtures.fire['/json/eff']);
  table['/json/eff']=['empty','balance','rainbow'];
  assert.deepEqual(await d.effects(fire,request),['empty','Световой балансир','rainbow']);
  await command(fire,'fx',1,'POST','/json/state',{v:false,seg:[{fx:1}]});
  table['/json/eff']=fixtures.fire['/json/eff'];
  assert.deepEqual(await d.tvInfo(fire, request), {count:96,realtime:true});
  table['/bridge/info'] = new Error('HTTP 404');
  assert.deepEqual(await d.tvInfo(fire, request), {count:96,realtime:false});
  table['/bridge/info'] = new Error('HTTP 401');
  await assert.rejects(d.tvInfo(fire, request), /401/);
  table['/bridge/info'] = fixtures.fire['/bridge/info'];
  await command(fire,'on',false,'POST','/json/state',{v:false,on:false});
  // A 20-step controller echoes 1/20 as 13/255. A ceiling of 8% cannot
  // request two steps, and a ceiling below 5% cannot switch on at all.
  const first={...fire,firstLimit:25};
  table['/state'].brtscale=20;
  await d.read(first,request);
  const sent=await d.write(first,'on',true,request,8);
  assert.deepEqual(calls.at(-1)[2],{v:false,on:true,bri:13});
  assert.ok(d.sameBrightness(first,sent,13));
  assert.ok(!d.sameBrightness(first,sent,26));
  const count=calls.length;
  await assert.rejects(d.write(first,'on',true,request,4),/Предел/);
  assert.equal(calls.length,count);
  first.firstLimit=5;
  const smaller=await d.write(first,'on',true,request,25);
  assert.equal(smaller,12);
  assert.ok(d.sameBrightness(first,smaller,13));
  table['/state'].brtscale=100;
  await command(fire,'bri',0,'POST','/json/state',{v:false,bri:0});
  await command(fire,'fx',2,'POST','/json/state',{v:false,seg:[{fx:2}]});
  await command(fire,'sleep',1440,'POST','/json/state',{v:false,nl:{on:true,dur:1440}});
  await command(fire,'sleep',0,'POST','/json/state',{v:false,nl:{on:false,dur:0}});
  await command(fire,'color','#AABB00','POST','/studio',
    {op:'show',mode:7,variant:0,period:100,hold:10,reverse:false,color:'aabb00'});
  table['/state'].show12 = 0;
  assert.deepEqual(await d.read(fire, request), {...normal,color:null,sx:85,ix:204});
  await command(fire,'sx',255,'POST','/studio',{op:'set',id:42,idx:0,previous:4,value:10});
  await command(fire,'ix',128,'POST','/studio',{op:'set',id:42,idx:1,previous:80,value:50});
  table['/state'].effect = 44;
  assert.deepEqual(await d.read(fire, request), {...normal,color:null});
  await assert.rejects(d.write(fire,'sx',127,request));
  table['/state'] = {profile:'FireLamp Lite',effect:42};
  assert.deepEqual(await d.read(fire, request),normal);
  await assert.rejects(d.write(fire,'color','#cafe00',request));
  table['/json/state'].seg.push({id:1,fx:0});
  table['/json/state'].nl.on = false;
  assert.deepEqual(await d.read(fire, request),{on:true,bri:128,sleep:0});
  await assert.rejects(d.read(fire, async () => '<html>'), /JSON/);
  await assert.rejects(d.write(fire, 'on', true, async () => '{"success":false}'));
  assert.deepEqual(await d.effects(legacy, request),[]);
  await assert.rejects(d.tvInfo(legacy,request));
  calls.length = 0;
  const pins = {V0:0,V1:1,V2:127,V3:'#3c8f9e',V4:23.75,V5:null};
  assert.deepEqual(await d.read(legacy, request), pins);
  assert.equal(calls.length,7);
  assert.equal(calls[0][1],'/{token}/isHardwareConnected');
  await command(legacy,'V1',true,'PUT','/{token}/update/V1',['1']);
  await command(legacy,'V0',0,'PUT','/{token}/update/V0',['0']);
  await command(legacy,'V2',255,'PUT','/{token}/update/V2',['255']);
  await command(legacy,'V3','#3C8f9e','PUT','/{token}/update/V3',['60','143','158']);
  table['/{token}/get/V5'] = Object.assign(new Error(), {status:400});
  assert.deepEqual(await d.read(legacy, request),pins);
  table['/{token}/get/V5'] = [''];
  assert.deepEqual(await d.read(legacy, request),pins);
  table['/{token}/get/V5'] = new Error('HTTP 403');
  await assert.rejects(d.read(legacy, request),/403/);
  table['/{token}/get/V255'] = ['-2.25'];
  assert.deepEqual(await d.read({...legacy,widgets:[{type:'gauge',key:'V255'}]},request),{V255:-2.25});
  table['/{token}/get/V3'] = ['255','-1','30'];
  await assert.rejects(d.read(legacy, request));
  table['/{token}/isHardwareConnected'] = new Error('HTTP 400');
  await assert.rejects(d.read(legacy, request),/400/);
  table['/{token}/isHardwareConnected'] = false;
  calls.length = 0;
  await assert.rejects(d.read(legacy, request),{code:'OFFLINE'});
  assert.equal(calls.length,1);
  calls.length = 0;
  for (const [p,key,v] of [
    [legacy,'V4',1], [legacy,'V3','#12'], [legacy,'V1',2], [legacy,'V1',null],
    [legacy,'V2',NaN], [legacy,'V2',256], [fire,'sleep',1441], [fire,'bri',-1], [fire,'fx',0.7],
    [fire,'on','false'], [fire,'other',0], [{...fire,base:'http://bad@10.0.0.1'},'bri',123]
  ]) await assert.rejects(d.write(p,key,v,request));
  for (const key of ['V256','V00','V1/../V2','V2?token=123','A2']) {
    await assert.rejects(d.write({...legacy,widgets:[{key,type:'switch'}]},key,1,request));
  }
  assert.equal(calls.length,0);
  const old={...legacy,widgets:[{type:'player',key:'V0'},{type:'text',key:'V10'}]};
  const commands=[];
  const legacyServer=async(m,u,b)=>{commands.push([m, u.split('/').pop(), b]);return ''};
  await d.write(old,'V0','prev',legacyServer);
  await d.write(old,'V10','Лампа',legacyServer);
  assert.deepEqual(commands,[['PUT','V0','["prev"]'],['PUT','V10','["Лампа"]']]);
  await assert.rejects(d.write(old,'V0','invalid',legacyServer));
  console.log('Device HTTP fixtures OK (FireLamp Pro, Lite, Blynk Legacy, TV)');
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode=1; });
