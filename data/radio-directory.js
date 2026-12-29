/* Radio Browser client. Only directory metadata is requested here. The player
   gets one validated stream URL after an explicit station selection. */
(function(){
'use strict';
const ttl=20*60*1000, batch=32, maxJSON=400*1024;
const uuid=/^(?!00000000-0000-0000-0000-000000000000$)[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const mirrors=['de1.api.radio-browser.info','fi1.api.radio-browser.info'];
const languages=typeof Intl.DisplayNames==='function'?new Intl.DisplayNames(['ru'],{type:'region'}):null;
const country=code=>{
 try{return languages&&code?languages.of(code):code}catch(e){return code}
};
const clean=(v,max=90)=>String(v||'').replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,max);
function label(text){
 const encoder=new TextEncoder();
 let name='',bytes=0;
 for(const c of clean(text).replace(/\s+/g,' ')){
  bytes+=encoder.encode(c).length;
  if(bytes>48)break;
  name+=c;
 }
 return name.trim();
}
// URL parsing normalizes numeric IP aliases before the local-network check.
function address(value,logo=false){
 if(typeof value!=='string'||value.length>(logo?1024:320)||!/^https?:\/\//i.test(value)||/[^\x21-\x7e]|[\\<>"#]/.test(value))return '';
 try{
  const u=new URL(value),h=u.hostname.toLowerCase().replace(/\.$/,'');
  if(u.username||u.password||u.port==='0'||!h.includes('.')||h.includes(':')||h.split('.').some(part=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))||
     /\.(?:localhost|local|lan|internal|home|arpa|onion|corp)$/.test(h)||
     logo&&(u.protocol!=='https:'||u.port))return '';
  if(/^\d+\.\d+\.\d+\.\d+$/.test(h)){
   const [a,b,c]=h.split('.').map(Number);
   if(!a||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<32||
      a===100&&b>=64&&b<128||a===192&&(b===168||b===0||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||
      a===203&&b===0&&c===113)return '';
  }
  return u.href;
 }catch(e){return ''}
}
function row(x,validate){
 if(!x||!uuid.test(x.stationuuid)||Number(x.lastcheckok)!==1||Number(x.hls)!==0)return null;
 const codec=String(x.codec||'').toUpperCase();
 if(!/^(MP3|AAC|AAC\+|AACPLUS|HE-AAC|HE-AACV2)$/.test(codec))return null;
 const name=label(x.name);
 for(const raw of [x.url_resolved,x.url]){
  const url=address(raw);
  if(!name||!url||/\.(m3u8?|pls|xspf|ogg|opus|flac|m4a|mp4|webm|mpd|html?)$/i.test(new URL(url).pathname))continue;
  try{
   const station=validate({name,url,favorite:false,uuid:x.stationuuid.toLowerCase()});
   const code=/^[A-Z]{2}$/.test(x.countrycode)?x.countrycode:'';
   return {station,codec,lat:typeof x.geo_lat==='number'&&Math.abs(x.geo_lat)<=90?x.geo_lat:null,
    lon:typeof x.geo_long==='number'&&Math.abs(x.geo_long)<=180?x.geo_long:null,bitrate:Number(x.bitrate)>0?Math.min(9999,Math.round(+x.bitrate)):0,
    code,region:clean(x.state,35),logo:address(x.favicon,true),title:clean(x.name,150),
    last:clean(x.lastchecktime_iso8601,30),rank:Number(x.clickcount)||0};
  }catch(e){/* The lamp has a stricter DNS and URL length limit. */}
 }
 return null;
}

let serial=0;
const jobs=new Map();
window.radioCatalogResult=(id,status,text)=>{
 const job=jobs.get(id);
 if(!job)return;
 jobs.delete(id);clearTimeout(job.timer);
 if(status===200&&typeof text==='string'&&text.length<=maxJSON)job.resolve(text);
 else job.reject(Error('Нет ответа Radio Browser'));
};
function bridge(kind,url,ms){
 return new Promise((resolve,reject)=>{
  const id='rb'+(++serial);
  const timer=setTimeout(()=>window.radioCatalogResult(id,0,''),ms);
  jobs.set(id,{timer,resolve,reject});
  try{window.Native[kind](id,url)}catch(e){window.radioCatalogResult(id,0,'')}
 });
}
async function readJson(url){
 if(window.Native)return JSON.parse(await bridge('catalog',url,12000));
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),7500);
 try{
  const r=await fetch(url,{credentials:'omit',mode:'cors',redirect:'error',cache:'no-store',
   referrerPolicy:'no-referrer',signal:ac.signal,headers:{Accept:'application/json'}});
  if(!r.ok||Number(r.headers.get('Content-Length'))>maxJSON)throw Error('Ответ каталога недоступен');
  let text='';
  if(r.body&&r.body.getReader){
   const reader=r.body.getReader(),decoder=new TextDecoder();
   let total=0;
   for(;;){
    const part=await reader.read();
    if(part.done)break;
    total+=part.value.byteLength;
    if(total>maxJSON){ac.abort();throw Error('Ответ каталога слишком большой')}
    text+=decoder.decode(part.value,{stream:true});
   }
   text+=decoder.decode();
  }else text=await r.text();
  if(text.length>maxJSON)throw Error('Ответ каталога слишком большой');
  return JSON.parse(text);
 }finally{clearTimeout(timer)}
}
function storage(k,value){
 try{
  if(value===undefined)return JSON.parse(localStorage.getItem('firelamp.rb.'+k)||'null');
  localStorage.setItem('firelamp.rb.'+k,JSON.stringify(value));
 }catch(e){/* A full or unavailable cache must not prevent live use. */}
}
let hostPool,discovery;
async function servers(){
 if(hostPool)return hostPool;
 if(!discovery)discovery=(async()=>{
  const old=storage('servers');
  let list=old&&old.time>Date.now()-86400000&&old.names;
  if(!Array.isArray(list)){
   try{
    const found=await readJson('https://all.api.radio-browser.info/json/servers');
    list=[...new Set(found.map(x=>x.name))].filter(x=>/^[a-z]{2}\d+\.api\.radio-browser\.info$/.test(x));
    if(list.length)storage('servers',{time:Date.now(),names:list});
   }catch(e){list=[]}
  }
  list=list.filter(x=>typeof x==='string'&&/^[a-z]{2}\d+\.api\.radio-browser\.info$/.test(x));
  const all=[...new Set([...list,...mirrors])];
  const first=Math.floor(Math.random()*all.length);
  hostPool=all.slice(first).concat(all.slice(0,first));
  return hostPool;
 })();
 return discovery;
}
const pending=new Map();
function request(path){
 if(pending.has(path))return pending.get(path);
 const work=(async()=>{
  const pool=await servers();
  for(const host of pool.slice(0,2)){
   try{
    const data=await readJson('https://'+host+'/json/'+path);
    if(!Array.isArray(data))throw Error('Некорректный ответ');
    return data;
   }catch(e){
    if(host===pool[0])pool.push(pool.shift());
   }
  }
  throw Error('Нет связи с Radio Browser. Проверьте интернет или добавьте станцию по ссылке.');
 })().finally(()=>pending.delete(path));
 pending.set(path,work);
 return work;
}
function clicked(id){
 if(!uuid.test(id))return;
 // Documented count endpoint. Never called on search, timers or status checks.
 servers().then(pool=>readJson('https://'+pool[0]+'/json/url/'+id)).catch(()=>{});
}
const fallback=['RU','BY','KZ','AM','AZ','GE','UA','MD','UZ','KG','DE','FR','GB','ES','IT','PL','TR','US','CA','JP','CN','IN','BR'];
async function countries(){
 const cache=storage('countries');
 if(cache&&cache.time>Date.now()-86400000&&Array.isArray(cache.codes))return cache.codes;
 try{
  const list=await request('countries?hidebroken=true');
  const codes=[...new Set(list.map(c=>c.iso_3166_1).filter(c=>/^[A-Z]{2}$/.test(c)))];
  if(codes.length){storage('countries',{time:Date.now(),codes});return codes}
 }catch(e){}
 return cache&&Array.isArray(cache.codes)?cache.codes:fallback;
}
function queries(filters,offset){
 const {name,code,city,tag}=filters;
 const q={order:'clickcount',reverse:'true',hidebroken:'true',limit:batch,offset};
 if(code)q.countrycode=code;
 if(tag)q.tag=tag;
 if(name)q.name=name;
 if(!city)return [q];
 const place=window.RadioCities&&RadioCities.match(city,code);
 if(!place)return [{...q,state:city}];
 const base={...q,countrycode:place.code};
 const english=place.aliases.find(a=>/^[a-z -]+$/i.test(a));
 return [{...base,geo_lat:place.lat,geo_long:place.lon,geo_distance:30000},
         {...base,state:place.name},...(english?[{...base,state:english}]:[])];
}
async function search(filters,offset,validate){
 const jobs=queries(filters,offset).flatMap(q=>{
  if(filters.format==='MP3')q.codec='MP3';
  return filters.languages?.length?filters.languages.map(language=>({...q,language,languageExact:'true'})):[q];
 });
 const replies=await Promise.all(jobs.map(params=>request('stations/search?'+new URLSearchParams(params))
   .then(data=>({data})).catch(error=>({error}))));
 const ok=replies.filter(x=>x.data);
 if(!ok.length)throw replies[0].error;
 const found=[],seen=new Set();
 for(const x of ok.flatMap(r=>r.data)){
  const item=row(x,validate);
  if(item&&filters.format&&(item.codec==='MP3'?'MP3':'AAC')!==filters.format)continue;
  if(!item||seen.has(item.station.uuid)||seen.has(item.station.url))continue;
  seen.add(item.station.uuid);seen.add(item.station.url);found.push(item);
 }
 found.sort((a,b)=>b.rank-a.rank);
 return {items:found,more:ok.some(r=>r.data.length>=batch),partial:ok.length!==jobs.length};
}
async function verify(ids){
 const data=await request('stations/byuuid?uuids='+encodeURIComponent(ids.join(',')));
 const result=new Map();
 for(const x of data)if(x&&typeof x.stationuuid==='string'&&uuid.test(x.stationuuid)&&ids.includes(x.stationuuid.toLowerCase()))result.set(x.stationuuid.toLowerCase(),x);
 return result;
}
const logos=new Map();
const queue=[];
let inflight=0;
function drain(){
 while(inflight<3&&queue.length){
  const {img,src}=queue.shift();
  if(!img.isConnected)continue;
  inflight++;
  const load=logos.get(src)||bridge('catalogLogo',src,12000);
  logos.set(src,load);
  if(logos.size>36)logos.delete(logos.keys().next().value);
  load.then(data=>{
   if(img.isConnected&&/^data:image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon);base64,/i.test(data))img.src=data;
  }).catch(()=>logos.delete(src)).finally(()=>{inflight--;drain()});
 }
}
function logo(img,raw){
 const src=address(raw,true);
 if(!src)return;
 img.alt='';img.referrerPolicy='no-referrer';img.decoding='async';
 img.onload=()=>{img.hidden=false};
 img.onerror=()=>{img.hidden=true};
 if(window.Native){
  queue.push({img,src});drain();
 }else{
  img.loading='eager';img.crossOrigin='anonymous';img.src=src;
 }
}
window.RadioDirectory={uuid,address,row,verify,search,clicked,logo,country,countries,fallback,ttl,batch};
})();
