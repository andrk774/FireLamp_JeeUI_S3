// Entirely offline. Both clients use the same station fixtures, no audio is fetched.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const assets=path.resolve(__dirname,'../app/src/main/assets'),web=process.env.FIRELAMP_WEB;
const radioAssets=['radio.js','radio.css','radio-cities.js','radio-directory.js'];
const id=i=>'faa90000-5aab-4a00-a001-'+String(i+1).padStart(12,'0');
const names=['Северное сияние','Утро в городе','Летняя волна','Тихий джаз','Дорога домой','Голос Урала'];
const data=names.map((name,i)=>({name,stationuuid:id(i),countrycode:'RU',state:'Москва',codec:i%2?'AAC':'MP3',
 lastcheckok:1,hls:0,url_resolved:'https://audio.invalid/live'+i,bitrate:i%2?96:128,clickcount:100-i}));
data[0].geo_lat=55.046;data[0].geo_long=60.108;
data[5].favicon='https://icons.invalid/mark.png';
const manual={name:'Домашняя сеть',url:'http://192.168.1.8:7890/live',favorite:false};
async function run(browser,phone){
 const page=await browser.newPage({viewport:phone?{width:412,height:980}:{width:1152,height:920},deviceScaleFactor:1.25});
 const errors=[],requests=[],commands=[],forbidden=[];
 const mark=await page.evaluate(()=>{
  const cv=document.createElement('canvas');cv.width=cv.height=64;
  const g=cv.getContext('2d');g.fillStyle='#5465ab';g.fillRect(0,0,64,64);g.fillStyle='#fff';
  for(let x=0;x<5;x++){const h=[12,26,40,28,14][x];g.fillRect(10+9*x,32-h/2,5,h)}
  return cv.toDataURL();
 });
 await page.clock.install();
 let offline=false,bad=false;
 let lamp={volume:30,state:'stopped',index:0,stations:[manual],bclk:4,lrck:5,dout:6,clockReady:true};
 const mock=async raw=>{
  const u=new URL(raw),p=u.pathname,q=u.searchParams;
  assert(/^(all|de1|fi1)\.api\.radio-browser\.info$/.test(u.hostname));
  requests.push(raw);
  if(offline)return null;
  if(p.endsWith('/servers'))return [{name:'de1.api.radio-browser.info'}];
  if(p.endsWith('/countries'))return [{iso_3166_1:'RU'},{iso_3166_1:'DE'}];
  if(p.includes('/url/'))return {ok:true};
  if(p.endsWith('/byuuid'))return data.map(r=>({...r,lastcheckok:bad?0:1}));
  assert(p.endsWith('/search'));assert.equal(q.get('hidebroken'),'true');
  if(q.get('name')==='Медленно')await new Promise(r=>setTimeout(r,480));
  let rows=data.filter(x=>!q.get('name')||x.name.toLowerCase().includes(q.get('name').toLowerCase()));
  if(q.has("language")){
   assert.equal(q.get("languageExact"),"true");
   rows=rows.filter(x=>q.get("language")==="russian"?x===data[0]:x===data[1]);
  }
  return rows.concat([{...data[0],stationuuid:id(90),url_resolved:'http://127.0.0.1/',name:'Недопустимый адрес'},
   {...data[1],stationuuid:id(91),url_resolved:'https://host.invalid/v',lastcheckok:0,name:'Не работает'}]);
 };
 page.setDefaultTimeout(5000);
 page.on('pageerror',err=>errors.push(err.message));
 await page.exposeFunction('queryApi',mock);
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),key=url.pathname.slice(1);
  if(!phone&&url.href===data[5].favicon)return route.fulfill({body:Buffer.from(mark.split(',')[1],'base64'),contentType:'image/png',headers:{'Access-Control-Allow-Origin':'*'}});
  if(!phone&&url.hostname.endsWith('.api.radio-browser.info')){
   const reply=await mock(url.href);
   return route.fulfill({status:reply?200:503,json:reply||{},headers:{'Access-Control-Allow-Origin':'*'}});
  }
  if(url.origin!=='https://app.local'){forbidden.push(url.href);return route.abort()}
  if(!phone&&key==='radio/status')return route.fulfill({json:lamp});
  if(!phone&&key==='radio'){
   const c=req.postDataJSON();commands.push(c);
   if(c.op==='tune')Object.assign(lamp,{state:'playing',preview:c.station,index:-1});
   if(c.op==='play')Object.assign(lamp,{state:'playing',preview:null,index:c.index});
   if(c.op==='stop')Object.assign(lamp,{state:'stopped',preview:null});
   if(c.op==='save'){
    lamp.stations=c.stations;
    if(lamp.preview){const n=lamp.stations.findIndex(x=>x.url===lamp.preview.url);if(n>=0)Object.assign(lamp,{preview:null,index:n})}
   }
   return route.fulfill({json:{ok:true}});
  }
  if(!['style.css','device.js','mini.js','index.html','pocket.js','ir.js','wiring.js','radio-spectrum.js','jsqr.js','assistance.js','groups.js','routines.js','radio-phone.js','motion.js','chroma.js','framebook.js','signage.js','pixel-games.js','workshop.js','discovery.js','guide.js','transfer.js','welcome.js','personas.js','house-view.js','household.js','app.js','visuals.js','radio.html',...radioAssets].includes(key))return route.abort();
  const csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://icons.invalid; connect-src "+(phone?"'none'":"'self' https://*.api.radio-browser.info");
  return route.fulfill({path:path.join(phone?assets:web,key),headers:{'Content-Security-Policy':csp}});
 });
 if(phone)await page.addInitScript(({old,mark})=>{
  localStorage.setItem('firelamp.radio.phone.v1',JSON.stringify({stations:[old],index:0}));
  const audio={state:'stopped',eq:true};
  window.calls=[];
  window.Native={
   radio(raw){const c=JSON.parse(raw);window.calls.push(c);
    if(c.op==='play')Object.assign(audio,{index:c.index,state:'playing',station:c.name});
    if(c.op==='stop')audio.state='stopped';
    return JSON.stringify(audio)},
   catalogLogo(id,url){window.radioCatalogResult(id,url==='https://icons.invalid/mark.png'?200:400,mark)},
   catalog(id,url){window.queryApi(url).then(res=>window.radioCatalogResult(id,res?200:503,JSON.stringify(res)))}
  };
 },{old:manual,mark});
 const tap=k=>page.locator('[data-rd="'+k+'"]').first().click();
 const wait=s=>page.waitForSelector(s);
 const input=page.locator('[data-cat=query]');
 const getCommands=async()=>phone?await page.evaluate(()=>window.calls):commands;
 await page.goto('https://app.local/'+(phone?'index':'radio')+'.html');
 if(phone)await page.click('[data-action="nav:radio"]').catch(err=>{console.log(errors);throw err});
 await wait('.rd-item').catch(async err=>{console.log(errors,(await page.locator("body").innerText()).slice(-500));throw err});assert.equal(requests.length,0);
 await tap('browse');await wait('[data-result="5"]');
 assert.equal(await page.locator('.rd-result').count(),6);
 await wait('[data-result="5"] img:not([hidden])');
 const before=requests.filter(r=>r.includes('/stations/search')).length;
 await page.clock.fastForward(21*60000);
 await wait('[data-result="5"] img:not([hidden])');
 assert(requests.filter(r=>r.includes('/stations/search')).length>before,'catalogue did not reload on timer');
 await tap('russia');await wait('[data-result="5"]');
 assert(requests.some(r=>new URL(r).searchParams.get('countrycode')==='RU'));
 for(const width of [320,360,412,780,1152]){
  await page.setViewportSize({width,height:880});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+width);
 }
 await page.setViewportSize(phone?{width:412,height:1010}:{width:1152,height:920});
 await tap('listen:0');await wait('.rd-live[data-state=playing]');
 let cmds=await getCommands();
 assert.equal(cmds.at(-1).op,phone?'play':'tune');
 if(phone){assert.equal(cmds.at(-1).index,12);assert(cmds.at(-1).catalog)}
 else assert.equal(cmds.at(-1).station.uuid,id(0));
 assert.equal(await page.locator('[data-title]').textContent(),names[0]);
 assert(!cmds.find(c=>c.op==='save'));
 await tap('loveResult:0');await wait('[data-rd="loveResult:0"][aria-pressed=true]');
 await wait('.rd-live[data-state=playing]');
 if(process.env.RADIO_SHOTS){
  await page.evaluate(()=>window.scrollTo(0,0));await page.waitForTimeout(220);
  await page.screenshot({path:process.env.RADIO_SHOTS+(phone?'Android':'Web')+'.png'});
 }
 await tap('filters');
 if(phone){
  await tap('discover');await wait('[data-cat=status]:has-text("Станция дня")');
  await tap('hideStation');await wait('[data-hidden-list]:visible');
  assert.equal(await page.locator('.rd-result').count(),5);
  await tap('restoreStation');await wait('[data-result="5"]');
 }
 await page.selectOption('[data-cat=language]','russian');await wait('[data-cat=status]:has-text("Русский")');
 assert.equal(await page.locator('.rd-result').count(),1);
 await page.selectOption('[data-cat=second]','english');await wait('[data-cat=status]:has-text("Английский")');
 assert.equal(await page.locator('.rd-result').count(),2);
 await page.selectOption('[data-cat=format]','AAC');await wait('[data-cat=status]:has-text("AAC")');
 assert.equal(await page.locator('.rd-result').count(),1);
 assert((await page.locator('.rd-result').innerText()).includes('Утро'));
 await tap('reset');await wait('[data-result="5"]');
 await page.selectOption('[data-cat=genre]','jazz');
 await page.fill('[data-cat=city]','Миасс');await wait('[data-rd="city:0"]');
 await tap('city:0');await wait('[data-result="0"]');
 assert(requests.some(r=>{const q=new URL(r).searchParams;return q.get('geo_distance')==='30000'&&q.get('tag')==='jazz'&&q.get('countrycode')==='RU'}));
 if(phone){
  await page.click('[data-rd-map] summary');await page.click('[data-rd-map] div button');
  await wait('[data-rd-map] p:has-text("Северное сияние")');
 }
 await tap('reset');await input.fill('Медленно');await input.press('Enter');await page.waitForTimeout(60);
 await input.fill('джаз');await input.press('Enter');await wait('.rd-result:has-text("Тихий джаз")');
 await page.waitForTimeout(530);assert.equal(await page.locator('.rd-result').count(),1);
 await tap('saveResult:0');await wait('[data-mark=check]');
 await tap('leave');await wait('.rd-item:has-text("Проверено")');
 const saved=phone?await page.evaluate(()=>JSON.parse(localStorage.getItem('firelamp.radio.phone.v1')).stations):lamp.stations;
 assert.equal(saved.length,3);assert.deepEqual(saved[0],manual);
 assert.equal(saved[1].uuid,id(0));assert(saved[1].favorite);assert.equal(saved[2].uuid,id(3));
 await tap('play');await wait('.rd-live[data-state=stopped]');
 await tap('tune:1');await wait('.rd-live[data-state=playing]');
 if(phone)assert((await getCommands()).at(-1).catalog);
 bad=true;await tap('refresh');await wait('.rd-item:has-text("Проверка не пройдена")');
 await tap('play');offline=true;
 await tap('browse');await tap('reload');await wait('[data-cat=status]:has-text("Нет связи")');
 await tap('manual');
 await page.fill('[name=station]','Свой поток');await page.fill('[name=address]','http://192.168.1.44/local');
 await page.click('.rd-form [type=submit]');await wait('.rd-item:has-text("Свой поток")');
 await tap('tune:3');await wait('.rd-live[data-state=playing]');
 if(phone)assert.equal((await getCommands()).at(-1).catalog,false);
 assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
 assert(!requests.some(u=>/192\.168|Домашняя/.test(decodeURIComponent(u))));
 await page.close();
 console.log((phone?'Android':'Lamp')+' catalogue OK: search, filters, selection, saved UUIDs, status, logo, timed refresh, offline manual LAN, viewport widths.');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  await run(browser,true);
  if(web){
   for(const asset of radioAssets)assert.deepEqual(fs.readFileSync(path.join(web,asset)),fs.readFileSync(path.join(assets,asset)));
   await run(browser,false);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
