const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const assets=path.resolve(__dirname,'../app/src/main/assets');
const web=process.env.FIRELAMP_WEB;
// Deliberately invalid station hostnames. Only simulated Native calls and intercepted responses.
const empty=()=>({stations:[],state:'stopped',index:-1,volume:25,eq:true,bass:0,mid:0,treble:0,
  light:false,clockReady:true,time:'07:00',alarm:false,alarmIndex:0,bclk:-1,lrck:-1,dout:-1});
async function check(browser,android){
 const s=empty(),errors=[],external=[];
 const page=await browser.newPage({viewport:{width:android?390:1152,height:840}});
 page.setDefaultTimeout(7000);
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),key=url.pathname.substring(1);
  if(url.origin!=='https://app.local'){external.push(req.url());return route.abort()}
  if(!android&&key==='radio/status')return route.fulfill({json:s});
  if(!android&&key==='radio'){
   const c=req.postDataJSON();
   if(c.op==='save')Object.assign(s,{stations:c.stations,index:c.stations.length?0:-1});
   else if(c.op==='play')Object.assign(s,{state:'playing',index:c.index,title:'<b>Эфир</b>'});
   else if(c.op==='stop')s.state='stopped';
   else if(c.op==='settings')Object.assign(s,c);
   return route.fulfill({json:{ok:true}});
  }
  if(!['index.html','style.css','device.js','mini.js','pocket.js','ir.js','wiring.js','radio-spectrum.js','jsqr.js','assistance.js','groups.js','routines.js','radio-phone.js','motion.js','chroma.js','framebook.js','signage.js','pixel-games.js','workshop.js','discovery.js','guide.js','transfer.js','welcome.js','personas.js','house-view.js','household.js','app.js','visuals.js','radio-cities.js','radio-directory.js','radio.js','radio.css','radio.html'].includes(key))return route.abort();
  return route.fulfill({path:path.join(android?assets:web,key),headers:{'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src "+(android?"'none'":"'self'")}});
 });
 if(android)await page.addInitScript(f=>{
  window.commands=[];
  const m={state:'stopped',title:'',index:0,volume:25,bass:0,mid:0,treble:0,eq:true,sleepLeftSec:0};
  const lamp={stations:[{name:'Окно',url:'https://lamp.invalid/audio',favorite:false}],index:0,
   volume:26,light:false,alarm:false,bass:0,mid:0,treble:0,time:'07:00',alarmIndex:0,bclk:4,lrck:5,dout:6,
   state:'stopped',clockReady:true,eq:true};
  window.testLamp=lamp;window.testPlayer=m;
  window.studioOps=[];window.micOps=[];
  window.Native={hasSecret(){return false},request(id,method,url,raw,key){
   const path=new URL(url).pathname;
   let data=path==='/radio/status'?lamp:f.fire[path],status=200;
   if(path==='/studio'){window.studioOps.push(JSON.parse(raw));data={ok:true}}
   if(path==='/radio'){
    const c=JSON.parse(raw);
    if(!key||!url.startsWith('http://192.168.1.7/'))throw Error('Wrong lamp request');
    data={ok:true};
    if(c.op==='play'){
     lamp.index=c.index;
     lamp.state=window.lampOffline?'error':'playing';
     lamp.error=window.lampOffline?'Нет сигнала на лампе':'';
    }
    if(c.op==='save')lamp.stations=c.stations;
    if(c.op==='settings'){status=409;data={error:'Тестовая ошибка настройки GPIO'}}
   }
   setTimeout(()=>window.nativeResult(id,status,JSON.stringify(data)),4);
  },radioDocument(save,text){
   if(save){window.savedFile=text;window.radioFileResult('saved','')}
   else window.radioFileResult('read','#EXTM3U\n#EXTINF:-1,Тест\nhttps://import.invalid/live');
  },radioSound(cmd){
   micOps.push(cmd);
   return cmd==='read'?'1:'+micOps.length+':'+btoa('\0'.repeat(2048)):'wait';
  },radio(raw){
   const c=JSON.parse(raw);commands.push(c);
   if(c.op==='play'&&window.denyNext){window.denyNext=false;return JSON.stringify({ok:false,error:'Отказ запуска станции'})}
   if(c.op==='play')Object.assign(m,c,{state:'playing',title:'<b>Эфир</b>'});
   if(c.op==='diagnostics')Object.assign(m,{qualityOn:c.enabled,quality:{}});
   if(c.op==='finishSong')m.stopAfterTitle=true;
   if(c.op==='stop')m.state='stopped';
   if(c.op==='settings')Object.assign(m,c);
   return JSON.stringify(m);
  }};
 },require('./device.cjs').fixtures);
 await page.goto('https://app.local/'+(android?'index':'radio')+'.html');
 const tap=key=>page.locator('[data-rd="'+key+'"]').first().click();
 const open=async()=>{if(android)await page.click('[data-action="nav:radio"]');await page.waitForSelector('[data-rd="add"]:enabled')};
 const size=async width=>{
  await page.setViewportSize({width,height:840});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal overflow at '+width);
 };
 const shot=async suffix=>{if(process.env.RADIO_SHOTS)await page.screenshot({path:process.env.RADIO_SHOTS+(android?'phone-':'web-')+suffix+'.png',fullPage:true})};
 await open();await shot('empty');
 await tap('add');
 const submit=()=>page.click('.rd-form [type=submit]');
 await page.fill('[name=station]','<b>Радио</b>');
 for(const bad of ['file:///test','https://station.invalid/%0a','https://station.invalid/%zz','https://user:pw@station.invalid/test','https://station.invalid/#meta','https://station.invalid/playlist.m3u8']){
  await page.fill('[name=address]',bad);await submit();
  assert(await page.locator('[data-issue]').textContent());
 }
 await page.fill('[name=address]','http://station.invalid/stream.mp3');assert(await page.isVisible('[data-http]'));
 await page.check('[name=favorite]');await submit();await page.waitForSelector('.rd-item');
 assert.equal(await page.locator('.rd-tune b').textContent(),'<b>Радио</b>');
 await tap('favorite:0');await tap('filter');await page.waitForSelector('.rd-empty');
 await tap('filter');await tap('add');await page.fill('[name=station]','Северный ветер');
 await page.fill('[name=address]','https://second.invalid/stream.aac');await submit();
 await page.waitForSelector('[data-rd="tune:1"]');
 await tap('edit:0');await page.fill('[name=station]','Летний день');await submit();
 await page.waitForSelector('.rd-tune b:text("Летний день")');
 await tap('tune:1');await page.waitForSelector('.rd-live[data-state=playing]');
 assert.equal(await page.locator('.rd-meta').textContent(),'<b>Эфир</b>');
 await shot('playing');
 for(const width of [320,360,412,768,1000])await size(width);
 await page.locator('summary').first().click();
 await page.locator('[data-knob=bass]').press('ArrowRight');
 if(android){
  await tap('prev');await tap('next');
  const commands=await page.evaluate(()=>window.commands);
  assert.deepEqual(commands.filter(c=>c.op==='play').map(c=>c.index),[1,0,1]);
  assert.equal(commands.find(c=>c.op==='settings').bass,1);
  await page.evaluate(()=>window.denyNext=true);
  await tap('prev');await page.waitForSelector('[data-status]:has-text("Отказ запуска станции")');
  assert.equal(await page.locator('.rd-tune[aria-current=true] b').textContent(),'Северный ветер');
  await page.waitForSelector('.rd-live[data-state=playing]');
  await tap('play');
  await page.reload();await open();
  assert.equal(await page.locator('.rd-item').count(),2);
  assert.equal(await page.evaluate(()=>window.commands.some(c=>c.op==='play')),false);
 }else{
  await page.waitForFunction(()=>document.querySelector('[data-knob=bass]').value==='1');assert.equal(s.bass,1);
  await tap('play');await page.waitForSelector('.rd-live[data-state=stopped]');
  await page.locator('summary:text("Свет под музыку")').click();await page.check('[data-field=light]');
  await page.waitForSelector('[data-rd="refresh"]:enabled');assert.equal(s.light,true);
  await page.locator('summary:text("Радиобудильник")').click();await page.check('[data-field=alarm]');await tap('alarm');
  await page.waitForSelector('[data-rd="refresh"]:enabled');assert.equal(s.alarm,true);
  await page.locator('summary:text("Аудиовыход")').click();
  for(const [k,v] of Object.entries({bclk:'4',lrck:'5',dout:'6'}))await page.selectOption('[data-field='+k+']',v);
  await tap('pins');await page.waitForSelector('[data-rd="refresh"]:enabled');assert.equal(s.dout,6);
 }
 await tap('edit:0');await tap('delete');await tap('remove');
 await page.waitForFunction(()=>document.querySelectorAll('.rd-item').length===1);
 if(android){
  await page.click('[data-action="nav:projects"]');await page.click('[data-action="new"]');await page.click('[data-action="make:fire"]');
  await page.fill('#ip','192.168.1.7');await page.fill('#name','Гостиная');await page.click('[data-action="saveProject"]');
  await page.waitForSelector('.online');await open();await tap('lamp');
  await page.waitForSelector('.rd-tune b:text("Окно")');await tap('play');await page.waitForSelector('.rd-live[data-state=playing]');
  await page.locator('[data-knob=volume]').press('ArrowLeft');
  await page.waitForSelector('[data-status]:has-text("Тестовая ошибка настройки GPIO")');
  assert.equal(await page.locator('[data-knob=volume]').inputValue(),'26');
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/lamp.invalid/);
  await tap('phone');await page.waitForSelector('.rd-tune b:text("Северный ветер")');
  await tap('edit:0');
  await page.fill('[name=folder]','День');await page.selectOption('[name=trim]','-6');
  await page.fill('[name=backup]','https://second.invalid/stream.aac');await submit();
  await page.waitForSelector('[data-issue]:has-text("совпадает")');
  await page.selectOption('[name=retry]','2');await page.selectOption('[name=interval]','30');
  await page.fill('[name=backup]','https://standby.invalid/live');await submit();
  await tap('add');await page.fill('[name=station]','Утро');await page.fill('[name=address]','https://day.invalid/morning');
  await page.fill('[name=folder]','Утро');await submit();
  await page.selectOption('[data-folder]','День');
  assert.equal(await page.locator('.rd-item').count(),1);
  await tap('copyFolder');await page.waitForSelector('[data-plan]:has-text("Северный ветер")');
  assert.equal(await page.evaluate(()=>testLamp.stations.length),1);
  await tap('commitTransfer');
  await page.waitForSelector('[data-status]:has-text("Станции добавлены")');
  assert.deepEqual(await page.evaluate(()=>testLamp.stations[1]),{name:'Северный ветер',url:'https://second.invalid/stream.aac',favorite:false});
  await tap('tune:0');await page.waitForSelector('.rd-live[data-state=playing]');
  const play=await page.evaluate(()=>commands.filter(c=>c.op==='play').at(-1));
  assert.equal(play.retry,2);assert.equal(play.interval,30);assert.equal(play.trim,-6);assert.equal(play.backup,'https://standby.invalid/live');
  await page.locator('summary:text("Поток и история")').click();
  await page.check('[data-diagnostics]');await page.waitForFunction(()=>testPlayer.qualityOn);
  await page.selectOption('[data-history]','7');await page.waitForSelector('[data-recent]:has-text("Северный ветер")');
  await tap('finishSong');await page.waitForSelector('[data-rd=finishSong]:has-text("Отменить")');
  await page.waitForSelector('[data-titles]:has-text("Эфир × 1")');
  await page.selectOption('[data-history]','0');
  assert.equal(await page.evaluate(()=>localStorage.getItem('firelamp.radio.listens.v1')),null);
  await page.locator('summary:text("Перенос станций")').click();
  const prefix='Ночной эфир 🎧 · ';
  const playlist=[prefix+'01',prefix+'02',prefix.repeat(5)].map((s,i)=>'#EXTINF:-1,'+s+'\nhttps://station'+i+'.invalid/fm').join('\n');
  await page.fill('[data-m3u]','#EXTM3U\n'+playlist);
  await tap('readList');await page.waitForSelector('[data-report]:has-text("Строка 7")');
  const report=await page.locator('[data-report]').innerText();
  assert.ok(report.includes(prefix+'01')&&report.includes(prefix+'02')&&report.includes('48'));
  assert.match(await page.locator('[data-rd=commitList]').innerText(),/2/);
  await page.fill('[data-m3u]','#EXTM3U\n#EXTINF:-1,Ночь\nhttps://night.invalid/live\nfile:///bad\nhttps://day.invalid/morning');
  await tap('readList');await page.waitForSelector('[data-report]:has-text("Строка 4")');
  await tap('commitList');await page.waitForSelector('.rd-item:has-text("Ночь")');
  await tap('writeList');assert.equal(await page.inputValue('[data-m3u]'),'#EXTM3U\n#EXTINF:-1,Ночь\nhttps://night.invalid/live');
  await tap('saveFile');await page.waitForSelector('[data-report]:has-text("сохранён")');
  assert.equal(await page.evaluate(()=>savedFile),await page.inputValue('[data-m3u]'));
  await tap('openFile');assert((await page.inputValue('[data-m3u]')).includes('import.invalid'));
  assert.equal(await page.locator('.rd-item').count(),3,'opening a file must not add stations without confirmation');
  await page.locator('summary:text("Названия на лампе")').click();await tap('ticker');
  await page.waitForFunction(()=>studioOps.at(-1)?.op==='ticker');
  assert.equal(await page.evaluate(()=>JSON.stringify(studioOps).includes('Эфир')),false);
  await tap('ticker');await page.waitForFunction(()=>studioOps.at(-1)?.op==='endLoop');
  await page.locator('summary:text("Свет и звук")').click();
  assert.deepEqual(await page.evaluate(()=>micOps),[]);
  await tap('synthetic');await page.waitForSelector('[data-sound=readout]:has-text("Демо")');
  await page.evaluate(()=>{
   const q=RadioSpectrum,g=document.querySelector('[data-sound=canvas]').getContext('2d'),
    one=Float32Array.from({length:1024},(_,i)=>Math.sin(i*.25)),m=q.meter();
   m(one,null,0);
   const frame=m(one,null,100);
   for(let i=0;i<q.modes.length;i++)q.draw(g,i,frame,440,['red','green','blue'],[-40,-35,-10]);
  });
  await page.check('[data-sound=stream]');await page.waitForFunction(()=>studioOps.some(x=>x.op==='live'&&x.personal&&x.rgb.length===1536));
  await tap('silence');await page.waitForFunction(()=>studioOps.at(-1)?.op==='release');
  assert.deepEqual(await page.evaluate(()=>micOps),[]);
  await tap('mic');await page.waitForFunction(()=>micOps.includes('read'));
  await page.locator('summary:text("Свет и звук")').click();await page.waitForFunction(()=>micOps.at(-1)==='stop');
  await page.evaluate(()=>window.lampOffline=true);
  await tap('handoff');await tap('commitTransfer');await page.waitForSelector('[data-status]:has-text("Нет сигнала")');
  assert.equal(await page.evaluate(()=>testPlayer.state),'playing');
  await page.evaluate(()=>window.lampOffline=false);
  await tap('handoff');await tap('commitTransfer');await page.waitForSelector('[data-rd=lamp][aria-pressed=true]');
  assert.equal(await page.evaluate(()=>testPlayer.state),'stopped');
  assert.equal(await page.evaluate(()=>testLamp.index),1);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await page.close();
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  await check(browser,true);
  if(web){
   for(const f of ['radio.css','radio.js'])assert.deepEqual(fs.readFileSync(path.join(web,f)),fs.readFileSync(path.join(assets,f)));
   await check(browser,false);
  }
  console.log('Radio UI OK. Simulated devices only.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
