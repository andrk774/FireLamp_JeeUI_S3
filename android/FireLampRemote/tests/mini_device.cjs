'use strict';
// Match the Mini /state schema and exercise the same native request boundary as Android.
const assert = require('node:assert/strict');
require('../app/src/main/assets/device.js');
const d = globalThis.Device;
const ap = 'http://192.168.4.1';
const project = (base=ap) => ({kind:'fire',base,id:'owner-reference',widgets:[{key:'sx'},{key:'ix'}]});
const effects = ['fire2012','warm','rainbow','ocean','aurora'];
const snapshot = {
  fw:'Mini 1.0',profile:'FireLamp Mini',pwr:true,bright:128,brtscale:255,brtpct:50,
  effect:3,effect_lbl:'ocean',effects,sleep:20,count:64,max:120,ledPin:13,limited:true,drive:19,
  ip:'192.168.4.1',ssid:'',setup:true,connected:false,oled:true,addr:60,sda:14,scl:12,
  mqtt:false,host:'',port:1883,user:'',prefix:'firelamp/main/'
};
const calls = [];
function reply(...responses) {
  return async (...args)=>{
    calls.push(args);
    assert.ok(responses.length,'Unexpected HTTP request');
    return JSON.stringify(responses.shift());
  };
}
function expectCalls(...expected) {
  assert.deepEqual(calls.splice(0),expected);
}
const fresh = ['GET',ap+'/state','',''];
const post = (path,form) => ['POST',ap+path,form,''];

async function controls() {
  const p=project();
  const state=await d.read(p,reply(snapshot),true);
  assert.deepEqual(state,{on:true,bri:128,fx:3,sleep:20});
  assert.ok(d.isMini(p));
  const info=d.profile(p);
  assert.equal(info.width,64);
  assert.equal(info.height,1);
  assert.equal(info.current_limited,true);
  assert.deepEqual([info.oled,info.addr,info.sda,info.scl],[true,60,14,12]);
  assert.deepEqual(await d.effects(p,reply()),['Огонь','Тёплый','Радуга','Океан','Сияние']);
  assert.deepEqual(await d.tvInfo(p,reply()),{count:64,realtime:false});
  assert.equal(d.controlCopy(p,p,'sx'),null);
  expectCalls(['GET',ap+'/state','',p.id]);

  async function command(key,value,form,changes,limit,preview) {
    const level=await d.write(p,key,value,reply({...snapshot,...changes}),limit,preview);
    expectCalls(post('/cmd',form));
    return level;
  }
  await command('on',false,'off=1',{pwr:false,sleep:0});
  p.firstLimit=10;
  assert.equal(await command('on',true,'on=1&bright=12',{bright:12},5),12);
  delete p.firstLimit;
  assert.equal(await command('on',true,'on=1&bright=9',{bright:9},10,9),9);
  await command('bri',255,'bright=255',{bright:255});
  assert.equal(d.profile(p).bright,255);
  await command('bri',1,'bright=1',{bright:1});
  await command('bri',0,'off=1',{pwr:false,sleep:0});
  await command('on',1,'on=1',{});
  for (const [index,name] of effects.entries())
    await command('fx',index,'effect='+name,{effect:index,effect_lbl:name});
  for (const sleep of [180,1,0]) await command('sleep',sleep,'sleep='+sleep,{sleep});
  for (const [key,value] of [['color','#cc8800'],['sx',3],['ix',7],['on','false'],['bri',256],
    ['bri',-1],['fx',-1],['fx',5],['fx',1.5],['sleep',181],['sleep',-1],['sleep','20']])
    await assert.rejects(d.write(p,key,value,reply()));
  expectCalls();
  await assert.rejects(d.write(p,'on',false,reply({success:true})));
  expectCalls(post('/cmd','off=1'));

  for (const bad of [{pwr:1},{bright:0},{brtscale:100},{effect:5},{effect_lbl:'warm'},
    {effects:['a','a','a','ocean']},{sleep:181},{count:121},{oled:'false'}]) {
    const other=project();
    await assert.rejects(d.read(other,reply({...snapshot,...bad})));
    assert.equal(d.isMini(other),false);
    expectCalls(['GET',ap+'/state','',other.id]);
  }
}

async function boards() {
  const p=project();
  const wifi={ssid:'Lamp',pass:'test-123'};
  const old=d.miniSnapshot(snapshot).info;
  assert.deepEqual([old.chip,old.flashMB,old.ledPin,old.buttonPin],['ESP8266',4,13,0]);
  for(const [chip,flashMB,ledPin,buttonPin,sda,scl] of [
    ['ESP8285',1,13,0,4,5], ['ESP8266',4,13,0,4,5], ['ESP8266',16,13,0,4,5],
    ['ESP32-C3',4,4,9,8,10], ['ESP32-S2',4,11,0,33,35]
  ]){
    const p=project();
    const state={...snapshot,fw:'Mini 1.1',chip,flashMB,ledPin,buttonPin,sda,scl,flashOK:true};
    await d.read(p,reply(state));
    const info=d.profile(p);
    assert.deepEqual([info.chip,info.flashMB,info.ledPin,info.buttonPin,info.sda,info.scl],
      [chip,flashMB,ledPin,buttonPin,sda,scl]);
    assert.ok(d.miniSetup(p));
    await d.configureMini(p,reply(state,{ok:true,restart:true}),wifi);
    await d.write(p,'bri',25,reply({...state,bright:25}));
    assert.equal(d.profile(p).chip,chip);
    expectCalls(['GET',ap+'/state','',p.id],fresh,post('/config','ssid=Lamp&pass=test-123'),post('/cmd','bright=25'));
    // Mini 1.1 devices can report either five or six effects.
    const next={...state,effects:[...effects,'balance']};
    await d.read(p,reply(next));
    assert.equal((await d.effects(p,reply()))[5],'Световой балансир');
    await d.write(p,'fx',5,reply({...next,effect:5,effect_lbl:'balance'}));
    expectCalls(fresh,post('/cmd','effect=balance'));
    const bad={...state,flashOK:false};
    await assert.rejects(d.configureMini(p,reply(bad),wifi));
    await d.read(p,reply(bad));
    assert.ok(!d.miniSetup(p));
    await assert.rejects(d.configureMini(p,reply(),{count:3}));
    expectCalls(fresh,fresh);
    for(const invalid of [{chip:'ESP32-S3'},{flashMB:8},{ledPin:99},{buttonPin:88},{flashOK:'true'}])
      assert.throws(()=>d.miniSnapshot({...state,...invalid}));
  }
  // The same setup IP can now belong to a different board after switching networks.
  await d.read(p,reply(snapshot));
  await assert.rejects(d.configureMini(p,reply({...snapshot,fw:'Mini 1.1',chip:'ESP8266',flashMB:16}),wifi));
  expectCalls(['GET',ap+'/state','',p.id],fresh);
}

async function settings() {
  const p=project(), wifi={ssid:'Дом & +',pass:'a=b +&%#'};
  const broker={host:'mqtt.lan',port:1883,user:'room 1',prefix:'firelamp/balcony/',password:'demo&=+'};
  await assert.rejects(d.configureMini(p,reply(),wifi));
  expectCalls();
  await d.read(p,reply({...snapshot,pass:wifi.pass,password:broker.password}));
  expectCalls(['GET',ap+'/state','',p.id]);
  const restart={ok:true,restart:true};
  for (const [fields,encoded] of [
    [wifi,'ssid=%D0%94%D0%BE%D0%BC+%26+%2B&pass=a%3Db+%2B%26%25%23'],
    [broker,'host=mqtt.lan&port=1883&user=room+1&prefix=firelamp%2Fbalcony%2F&password=demo%26%3D%2B'],
    [{...broker,password:''},'host=mqtt.lan&port=1883&user=room+1&prefix=firelamp%2Fbalcony%2F'],
    [{...broker,host:''},'host=']
  ]) {
    assert.deepEqual(await d.configureMini(p,reply(snapshot,restart),fields),{restart:true});
    expectCalls(fresh,post('/config',encoded));
    for (const obj of [p,d.profile(p)]) {
      assert.ok(!('pass' in obj) && !('password' in obj));
      assert.ok(!JSON.stringify(obj).includes(wifi.pass) && !JSON.stringify(obj).includes(broker.password));
    }
  }
  for (const invalid of [{...wifi,ssid:'я'.repeat(17)},{...wifi,pass:'short'},{...wifi,pass:'ё'.repeat(32)},
    {...broker,user:''},{...broker,port:0},{...broker,prefix:'lamp/#/'},{count:0},{count:121}])
    await assert.rejects(d.configureMini(p,reply(),invalid));
  expectCalls();

  // Never send credentials to an arbitrary LAN address or a stale setup page.
  for (const base of ['http://192.168.4.11','https://192.168.4.1',ap+':8080']) {
    const other=project(base);
    await d.read(other,reply(snapshot));
    await assert.rejects(d.configureMini(other,reply(),wifi));
    expectCalls(['GET',base+'/state','',other.id]);
  }
  for (const changed of [{setup:false},{ip:'192.168.1.5'},{profile:'FireLamp Lite'}]) {
    const other=project();
    await d.read(other,reply(snapshot));
    await assert.rejects(d.configureMini(other,reply({...snapshot,...changed}),broker));
    expectCalls(['GET',ap+'/state','',other.id],fresh);
  }
  // Changing the selected address while the AP check is in flight must cancel the POST.
  const moved=project();
  await d.read(moved,reply(snapshot));
  const saving=d.configureMini(moved,reply(snapshot,restart),wifi);
  moved.base='http://192.168.1.5';
  await assert.rejects(saving);
  expectCalls(['GET',ap+'/state','',moved.id],fresh);
  const lan={...snapshot,ip:'192.168.1.5',setup:false,connected:true,oled:false};
  delete lan.addr; delete lan.sda; delete lan.scl;
  p.base='http://'+lan.ip;
  assert.ok(!d.isMini(p));
  await d.read(p,reply(lan));
  assert.equal(d.profile(p).oled,false);
  await assert.rejects(d.configureMini(p,reply(),wifi));
  await d.configureMini(p,reply({...lan,count:120}),{count:120});
  assert.equal(d.profile(p).count,120);
  await assert.rejects(d.configureMini(p,reply(lan),{count:1}));
  expectCalls(['GET',p.base+'/state','',p.id],['POST',p.base+'/config','count=120',''],
    ['POST',p.base+'/config','count=1','']);
}

async function changeProfile() {
  const p=project();
  const wled={on:true,bri:200,nl:{on:false,dur:0},seg:[{fx:9}]};
  for(const profile of ['FireLamp ESP32','FireLamp Lite','FireLamp Pro']) {
    await d.read(p,reply(snapshot));
    assert.ok(d.isMini(p));
    const state=await d.read(p,reply({profile,studio:profile==='FireLamp Pro'?1:0,show12:7,brtscale:20},wled));
    assert.equal(state.fx,9);
    assert.equal(d.profile(p).profile,profile);
    assert.equal(d.isMini(p),false);
    await assert.rejects(d.configureMini(p,reply(),{count:5}));
    await d.write(p,'on',false,reply({success:true}));
    expectCalls(['GET',ap+'/state','',p.id],fresh,['GET',ap+'/json/state','',p.id],
      ['POST',ap+'/json/state','{"v":false,"on":false}',p.id]);
  }
}

(async()=>{
  await controls();
  await boards();
  await settings();
  await changeProfile();
  const moved=project();
  await assert.rejects(d.read(moved,async()=>{
    moved.base='http://192.168.1.27';
    return JSON.stringify(snapshot);
  }),/Адрес проекта изменился/);
  assert.equal(d.isMini(moved),false);
  console.log('FireLamp Mini state, form commands, OLED, AP-only settings and ESP32 profile changes OK');
})().catch(error=>{console.error(error);process.exitCode=1});
