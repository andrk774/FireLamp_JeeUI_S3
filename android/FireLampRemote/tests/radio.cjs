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
 page.setDefaultTimeout(2500);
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
  if(!['index.html','style.css','device.js','pocket.js','ir.js','app.js','visuals.js','radio-cities.js','radio-directory.js','radio.js','radio.css','radio.html'].includes(key))return route.abort();
  return route.fulfill({path:path.join(android?assets:web,key),headers:{'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src "+(android?"'none'":"'self'")}});
 });
 if(android)await page.addInitScript(f=>{
  window.commands=[];
  const m={state:'stopped',title:'',index:0,volume:25,bass:0,mid:0,treble:0,eq:true,sleepLeftSec:0};
  const lamp={stations:[{name:'Окно',url:'https://lamp.invalid/audio',favorite:false}],index:0,
   volume:26,light:false,alarm:false,bass:0,mid:0,treble:0,time:'07:00',alarmIndex:0,bclk:4,lrck:5,dout:6,
   state:'stopped',clockReady:true,eq:true};
  window.Native={hasSecret(){return false},request(id,method,url,raw,key){
   const path=new URL(url).pathname;
   let data=path==='/radio/status'?lamp:f.fire[path],status=200;
   if(path==='/radio'){
    const c=JSON.parse(raw);
    if(!key||!url.startsWith('http://192.168.1.7/'))throw Error('Wrong lamp request');
    data={ok:true};
    if(c.op==='play')lamp.state='playing';
    if(c.op==='settings'){status=409;data={error:'Тестовая ошибка настройки GPIO'}}
   }
   setTimeout(()=>window.nativeResult(id,status,JSON.stringify(data)),4);
  },radio(raw){
   const c=JSON.parse(raw);commands.push(c);
   if(c.op==='play'&&window.denyNext){window.denyNext=false;return JSON.stringify({ok:false,error:'Отказ запуска станции'})}
   if(c.op==='play')Object.assign(m,c,{state:'playing',title:'<b>Эфир</b>'});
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
