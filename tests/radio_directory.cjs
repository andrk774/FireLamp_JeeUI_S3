'use strict';
// node tests/radio_directory.cjs. VM exposes only our in-memory transports.
// No browser, network, third-party packages or actual station URLs required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../data/radio-directory.js'), 'utf8');
const discovery = 'all.api.radio-browser.info';
const mirrors = ['de1.api.radio-browser.info', 'fi1.api.radio-browser.info'];
const uuid = n => 'c8e9bc11-f06f-413e-8d51-' + String(n).padStart(12,'0');
const entry = (n, overrides={}) => ({
  stationuuid:uuid(n), name:'Канал '+n, codec:'MP3', countrycode:'RU', state:'Урал',
  lastcheckok:1, hls:0, url:'https://stream.invalid/'+n, bitrate:128, clickcount:n,
  ...overrides
});
const identity = value => value;

function reply(data, status=200, announced=null) {
  const text = typeof data==='string' ? data : JSON.stringify(data);
  const bytes = new TextEncoder().encode(text);
  let pos=0;
  return {
    ok:status>=200 && status<300, status,
    headers:{get:key=>key==='Content-Length'?announced:null},
    body:{getReader:()=>({async read(){
      if(pos===bytes.length)return {done:true};
      // Split UTF-8 characters across reads to exercise streaming decoding.
      const size=pos<90?1:4096;
      const value=bytes.subarray(pos,pos+size);
      pos+=value.length;
      return {done:false,value};
    }})}
  };
}

function fixture(respond, {cached, city, native=false}={}) {
  const calls=[],cache=new Map();
  if(cached)cache.set('firelamp.rb.servers',JSON.stringify({time:Date.now(), names:cached}));
  const ctx={
    URL, URLSearchParams, AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout, Intl,
    Math:Object.assign(Object.create(Math),{random:()=>0}),
    localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)},
    async fetch(raw, options){
      const url=new URL(raw);
      calls.push({url,options});
      if(native)throw Error('unexpected HTTP outside bridge');
      return respond(url,options);
    }
  };
  ctx.window=ctx;
  if(city)ctx.RadioCities={match:city};
  if(native)ctx.Native={catalog(id,raw){
    const url=new URL(raw);
    calls.push({url,id});
    const [status,body]=respond(url);
    queueMicrotask(()=>ctx.radioCatalogResult(id,status,JSON.stringify(body)));
  }};
  vm.runInNewContext(code,ctx,{filename:'data/radio-directory.js'});
  return {api:ctx.RadioDirectory,calls,cache};
}

function rows(){
  const {api}=fixture(()=>{throw Error('No transport expected')});
  const row=overrides=>api.row(entry(1,overrides),identity);
  for(const codec of ['mp3','AAC','aac+','AACPLUS','HE-AAC','HE-AACV2']){
    const result=row({codec});
    assert.equal(result.codec,codec.toUpperCase());
    assert.equal(result.station.favorite,false);
  }
  for(const codec of ['WMA','OPUS','OGG','FLAC','MP4','HLS','',null])assert.equal(row({codec}),null);
  for(const overrides of [{lastcheckok:0},{lastcheckok:'0'},{lastcheckok:null},{hls:1},
    {stationuuid:'bad-id'}, {stationuuid:undefined}, {stationuuid:'00000000-0000-0000-0000-000000000000'}, {name:' \n\t\u202e'}])assert.equal(row(overrides),null);
  for(const url of [
    'ftp://stream.invalid/live', 'file:///tmp/a','http://localhost','http://server',
    'https://user:password@station.invalid/feed','https://stream.invalid:0/path',
    'http://192.88.99.8/audio','https://x..invalid/stream','https://-bad.invalid','https://bad-.invalid',
    'https://'+'x'.repeat(64)+'.invalid/live', 'http://server.home/feed','http://panel.lan','http://x.local.','http://device.internal',
    'http://10.0.0.1','http://172.31.0.9','http://192.168.1.55','http://127.0.0.1',
    'http://2130706433','http://0x7f000001','http://[::1]/','http://[::ffff:192.168.0.3]',
    'http://169.254.1.1','http://100.64.0.1','http://198.18.0.1','http://224.0.0.1',
    'https://stream.invalid/a#fragment','https://stream.invalid/\r\nInjected',
    'https://stream.invalid/'+ 'x'.repeat(321),'https://stream.invalid/list.m3u?x=1',
    'http://stream.invalid/a.xspf','http://stream.invalid/feed.m3u8','http://stream.invalid/feed.pls',
    'http://stream.invalid/a.ogg','http://stream.invalid/a.opus','http://stream.invalid/a.mp4'
  ])assert.equal(row({url}),null,url);
  const direct='https://cdn.invalid/stream.mp3';
  assert.equal(row({url_resolved:direct}).station.url,direct);
  assert.equal(row({url_resolved:'http://127.0.0.1/a'}).station.url,entry(1).url);
  const stricter=api.row(entry(1,{url_resolved:direct}),v=>{
    if(v.url===direct)throw Error('Player rejected this host');
    return v;
  });
  assert.equal(stricter.station.url,entry(1).url);
  assert.equal(api.row(entry(1),()=>{throw Error('Unsupported')}),null);
  assert.equal(row({favicon:'http://logo.invalid/x.png'}).logo,'');
  assert.equal(row({favicon:'https://logo.invalid:8080/x.png'}).logo,'');
  assert.equal(row({favicon:'https://logo.invalid/x.png'}).logo,'https://logo.invalid/x.png');
  for(const [name,expected] of [
    ['А'.repeat(40),'А'.repeat(24)],['x'.repeat(70),'x'.repeat(48)],
    ['А'.repeat(23)+'📻','А'.repeat(23)],['📻'.repeat(14),'📻'.repeat(12)],
    ['  Маяк\u0000 \t\n\u202e  24  ','Маяк 24']
  ]){
    const result=row({name,stationuuid:uuid(1).toUpperCase()});
    assert.equal(result.station.name,expected);
    assert.equal(result.station.uuid,uuid(1));
    assert(Buffer.byteLength(result.station.name,'utf8')<=48);
  }
}

async function searching(){
  const list=[entry(1),entry(2,{clickcount:100}),entry(2),entry(3,{url:entry(1).url})];
  while(list.length<32)list.push(entry(list.length,{lastcheckok:0}));
  const f=fixture(u=>u.hostname===discovery?reply([]):reply(list));
  const filters={name:'Свет & Музыка #2',tag:'pop+rock',code:'RU',city:'Миасс'};
  const [result,other]=await Promise.all([f.api.search(filters,32,identity),f.api.search(filters,32,identity)]);
  assert.equal(result.more,true);assert.equal(result.partial,false);
  assert.equal(other.items.length,2);
  assert.deepEqual(Array.from(result.items,r=>r.station.name),['Канал 2','Канал 1']);
  assert.equal(f.calls.length,2,'Concurrent identical requests must be shared');
  const {url}=f.calls[1];
  assert.equal(url.pathname,'/json/stations/search');
  assert.deepEqual(Object.fromEntries(url.searchParams),{
    order:'clickcount',reverse:'true',hidebroken:'true',limit:'32',offset:'32',
    name:filters.name,tag:filters.tag,countrycode:'RU',state:'Миасс'
  });
  for(const {url,options} of f.calls){
    assert.equal(url.protocol,'https:');
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert(!url.pathname.includes('/json/url/'));
  }
  const geo=fixture(url=>{
    if(url.hostname===discovery)return reply([]);
    if(url.searchParams.has('geo_lat'))return reply([entry(4),entry(2)]);
    if(url.searchParams.get('state')==='Miass')return reply([],503);
    return reply([entry(2),entry(3)]);
  },{city:(name,code)=>name==='Миасс'&&code==='RU'?
      {name,code,lat:55.05,lon:60.11,aliases:['Миасс','Miass']}:null});
  const nearby=await geo.api.search(filters,0,identity);
  assert.equal(nearby.partial,true);
  assert.equal(nearby.more,false);
  assert.deepEqual(Array.from(nearby.items,r=>r.station.uuid),[uuid(4),uuid(3),uuid(2)]);
  const q=geo.calls.find(c=>c.url.searchParams.has('geo_lat')).url.searchParams;
  assert.equal(q.get('geo_distance'),'30000');
  assert.equal(q.get('geo_lat'),'55.05');assert.equal(q.get('geo_long'),'60.11');
}

async function discoveryAndFallback(){
  const poison=['fi1.api.radio-browser.info.bad.invalid','fi1.api.radio-browser.info:8000',
    'fi1.api.radio-browser.info@bad.invalid','127.0.0.1','xx4.api.radio-browser.info/a',
    'https://zz1.api.radio-browser.info','api.radio-browser.info','test.invalid'];
  for(const cached of [false,true]){
    const f=fixture(url=>url.hostname===discovery?
      reply([...poison,'nl7.api.radio-browser.info'].map(name=>({name}))):reply([entry(1)]),
      cached?{cached:poison}:{});
    const out=await f.api.search({},0,identity);
    assert.equal(out.items.length,1);
    assert.deepEqual(f.calls.map(c=>c.url.hostname),cached?[mirrors[0]]:[discovery,'nl7.api.radio-browser.info']);
    if(!cached)assert.deepEqual(JSON.parse(f.cache.get('firelamp.rb.servers')).names,['nl7.api.radio-browser.info']);
  }
  for(const bad of [()=>reply({},503),()=>reply('not JSON'),()=>reply({wrong:true}),
                    ()=>reply([],200,'409601'),()=>reply(' '.repeat(409601)+'[]')]){
    const f=fixture(url=>url.hostname===discovery?reply([],502):
      url.hostname===mirrors[0]?bad():reply([entry(7)]));
    const out=await f.api.search({},0,identity);
    assert.equal(out.items[0].station.uuid,uuid(7));
    assert.deepEqual(f.calls.map(c=>c.url.hostname),[discovery,...mirrors]);
    await f.api.search({},32,identity);
    assert.equal(f.calls[3].url.hostname,mirrors[1]);
  }
  const broken=fixture(()=>reply([],503));
  await assert.rejects(()=>broken.api.search({},0,identity),/Radio Browser/);
  assert.equal(broken.calls.length,3);
  assert((await broken.api.countries()).includes('RU'));
}

async function verification(){
  for(const native of [false,true]){
    const records=[entry(1,{stationuuid:uuid(1).toUpperCase()}),entry(2,{lastcheckok:0}),
      entry(99),entry(100,{stationuuid:'invalid'}),entry(101,{stationuuid:'00000000-0000-0000-0000-000000000000'}),null];
    const f=fixture(url=>{
      const body=url.hostname===discovery?[]:records;
      return native?[200,body]:reply(body);
    },{native});
    const checked=await f.api.verify([uuid(1),uuid(2),uuid(3)]);
    assert.equal(checked.size,2);
    assert.equal(checked.get(uuid(1)).lastcheckok,1);
    assert.equal(checked.get(uuid(2)).lastcheckok,0);
    assert.equal(checked.has(uuid(3)),false);
    assert.equal(checked.has(uuid(99)),false,'byuuid must ignore unsolicited stations');
    assert.equal(checked.has('invalid'),false);
    const url=f.calls[1].url;
    assert.equal(url.pathname,'/json/stations/byuuid');
    assert.equal(url.searchParams.get('uuids'),[uuid(1),uuid(2),uuid(3)].join(','));
    assert.equal(f.calls.length,2);
  }
}

(async()=>{
  rows();
  await searching();
  await discoveryAndFallback();
  await verification();
  console.log('Radio Browser directory OK. All replies simulated in memory.');
})().catch(error=>{console.error(error);process.exitCode=1});
