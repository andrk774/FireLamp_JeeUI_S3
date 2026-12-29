// Isolated numerical fixtures. No speaker, microphone, network or station access.
const assert=require('node:assert/strict');
global.window=global;
require('../app/src/main/assets/radio-directory.js');
require('../app/src/main/assets/radio-phone.js');
require('../app/src/main/assets/radio-spectrum.js');
const tone=(hz,gain=.3,offset=0)=>Float32Array.from({length:1024},(_,i)=>gain*Math.sin(2*Math.PI*(i+offset)*hz/16000));
const mute=tone(0),lo=tone(220),hi=tone(440);
const frame=(a,b)=>RadioSpectrum.analyze(a,b,0,[{},{}]);
const low=frame(lo),high=frame(hi);
assert(Math.abs(low.pitch-220)<2&&Math.abs(high.pitch-440)<2);
assert.equal(low.oct.indexOf(Math.max(...low.oct))+1,high.oct.indexOf(Math.max(...high.oct)));
assert(high.center>low.center);
assert(frame(lo,mute).pan<-.98&&frame(mute,lo).pan>.98);
assert(frame(lo,lo).corr>.99&&frame(lo,tone(220,-.3)).corr<-.99);
assert(Math.abs(low.wave[0])<.03&&low.wave[1]>low.wave[0]);
const overtone=frame(lo.map((v,i)=>v+hi[i]*.6));
assert.deepEqual(overtone.harmonics,[1,2]);
assert(overtone.width>low.width);
const notch=RadioSpectrum.meter();
let filtered;
for(let i=0;i<8;i++)filtered=notch(tone(50,.3,1024*i),null,i*64,50);
assert(filtered.level<.003,filtered.level);
const detect=RadioSpectrum.meter();
let f;
for(let i=0;i<8;i++){
 f=detect(lo,null,i*500,0,4);
 assert.equal(f.total,i+1);assert.equal(f.accent,(i+1)%4===0?1:0);
 f=detect(lo,null,i*500+64,0,4);
 assert(!f.hit);
 for(let t=128;t<=448;t+=64)f=detect(mute,null,i*500+t,0,4);
}
assert(f.regular>.9&&f.quiet>300&&f.held&&f.rate===2);
assert(f.decay.length>1&&f.median<f.held[2]);
const ambient=RadioSpectrum.meter();
for(let t=0;t<5000;t+=100)f=ambient(lo,null,t);
assert(Math.abs(f.background-220)<4);
f=ambient(hi,null,5000);assert(Math.abs(f.background-220)<4);
const bytes=Buffer.alloc(4096);bytes.writeInt16LE(-32768,0);bytes.writeInt16LE(16384,2);
const pcm=RadioSpectrum.decode('2:9:'+bytes.toString('base64'));
assert.equal(pcm.a[0],-1);assert.equal(pcm.b[0],.5);
assert.throws(()=>RadioSpectrum.decode('2:9:AAAA'));
const rows=[{name:'A',url:'https://air.invalid/fm',favorite:true,order:3},
 {name:'B',url:'https://radio.invalid/audio',order:0},{order:1}];
assert.equal(RadioPhone.navigate(rows,0,true),2);
assert.equal(RadioPhone.navigate(rows,2,false),0);
const today=new Date(2026,0,5,7,30);
rows[0].show={days:1,time:'07:30'};
assert.equal(RadioPhone.scheduled(rows,new Date(2026,0,4,7,30)),-1);
assert.equal(RadioPhone.scheduled(rows,today),0);
assert.equal(RadioPhone.scheduled(rows,today),-1);
assert.equal(RadioPhone.scheduled(rows,new Date(2026,0,12,7,30)),0);
const headers=RadioPhone.passport([{id:'a',title:'One - Two'},{id:'a',title:'ONE — TWO'},
 {id:'b',title:'One - Two'},{id:'a',title:'https://signed.invalid/42'}],'a');
assert.deepEqual(headers,[{title:'One - Two',n:2}]);
const secret=['http://127.0.0.1/private','http://guest:secret@demo.invalid/','https://example.invalid/u?token=f',
 'http://192.168.1.2/local','https://example.invalid/%74oken/abc','https://example.invalid/key/123456789012345678901234'];
const list=RadioPhone.exportList([rows[0],...secret.map(url=>({name:'hidden',url,favorite:true})),{...rows[1],favorite:true}]);
assert.equal(list,'#EXTM3U\n#EXTINF:-1,A\nhttps://air.invalid/fm\n#EXTINF:-1,B\nhttps://radio.invalid/audio');
assert.deepEqual(RadioPhone.playlist(list,[],x=>x).additions.map(e=>e.name),['A','B']);
const stats=RadioPhone.statistics(),station={...rows[0],meter:'m',backup:'https://other.invalid/live'};
const quality={ma:{failed:2},mb:{starts:2,ms:2000,pauses:3}};
stats.sync([station],{qualityOn:true,quality});
assert(stats.flagged(station.url)&&!stats.flagged(station.backup));
assert(stats.html().includes('1000 мс')&&stats.html().includes('1.50 на запуск'));
quality.ma.failed=0;stats.sync([station],{qualityOn:true,quality});assert(!stats.flagged(station.url));
stats.sync([station],{qualityOn:false});assert.equal(stats.html(),'');
console.log('Radio instruments, tracking, retries UI, schedule and playlist privacy OK');

const samePrefix=RadioPhone.playlist('#EXTM3U\n#EXTINF:-1,Эфир на Урале 🌙 1\nhttps://one.invalid/fm\n#EXTINF:-1,Эфир на Урале 🌙 2\nhttps://two.invalid/fm',[],x=>x).additions;
const ids=samePrefix.map(RadioPhone.identify);
assert.equal(new Set(ids).size,2);
assert.deepEqual(samePrefix.map(RadioPhone.identify),ids);
