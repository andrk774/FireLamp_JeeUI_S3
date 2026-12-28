const {chromium}=require('playwright'), assert=require('node:assert/strict'),path=require('node:path');
const gif='R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH5BAAFAAAALAAAAAACAAIAAAgGAAEIBBAQACH5BAEPAAEALAAAAAACAAIAgQAA/wAAAAAAAAAAAAgGAAEIBBAQADs=';
(async()=>{
 const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],executablePath:process.env.CHROME_PATH||undefined});
 try{
 for(const width of [1280,320,390]){
   const p=await browser.newPage({viewport:{width,height:900}});
   p.setDefaultTimeout(4000);
   let gearRequests=0;
   const errors=[],calls=[],s={lab:true,studio:1,liveBlend:true,sharedLamp:true,pwr:true,width:16,height:16,profile:'FireLamp Pro',mic:true,bpm:88,rh:52,roomC:23,bands:Array.from({length:16},(_,i)=>i*14)};
   p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
   await p.route('**/*',r=>{
     const file=new URL(r.request().url()).pathname;
     if(/^\/stage[-a-z]*\.(js|html)$/.test(file))return r.fulfill({path:path.join(__dirname,'../../data',file)});
     if(file==='/state')return r.fulfill({json:s});
     if(file==='/api/gear')return r.fulfill({json:{clickMs:32+gearRequests,encoderMs:16+gearRequests++,encoderStep:1}});
     assert.equal(file,'/studio');calls.push(r.request().postDataJSON());return r.fulfill({json:{}});
   });
   await p.addInitScript(()=>{
     const serial={requestPort:async()=>({open:async()=>{},close:async()=>{},readable:new ReadableStream({start(c){window.pirPush=line=>c.enqueue(new TextEncoder().encode(line))}})})};
     Object.defineProperty(navigator,'serial',{value:serial});
   });
   await p.goto('http://localhost/stage.html');
   await p.waitForSelector('#transfer:enabled');
   await p.waitForTimeout(100);
   if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'stage-'+width+'.png')});
   const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow on '+width+' '+await p.evaluate(()=>document.querySelector('section:not([hidden])').id));
   await fits();
   assert.equal(await p.locator('.tile').count(),20);assert.equal(calls.length,0);
   await p.fill('#search','ice');await p.click('.tile');
   assert.equal(await p.textContent('#title'),'Иней');
   await p.click('#star');await p.fill('#search','');await p.selectOption('#category',{label:'Избранное'});
   assert.equal(await p.locator('.tile').count(),1);
   await p.selectOption('#room',{label:'Детская'});
   assert.equal(await p.locator('.tile').count(),0);
   await p.selectOption('#category',{label:'Лента 1×N'});
   assert.equal(await p.locator('.tile').count(),3);
   await p.click('#catalog details summary');await p.click('#share');
   assert.ok((await p.inputValue('#link')).startsWith('#stage='));
   await p.click('#compare');await p.selectOption('#palette',{label:'Роща'});await p.click('#recover');
   assert.equal(await p.inputValue('#palette'),'Арктика');
   await p.click('#transfer');await p.waitForTimeout(330);await p.click('#transfer');await p.waitForTimeout(100);
   assert.equal(calls[0].op,'live');assert.equal(calls[0].blendMs,150);assert.equal(calls[0].personal,false);assert.equal(calls[0].rgb.length,16*16*6);assert.equal(calls.at(-1).op,'release');
   await p.fill('#preset','Зимняя');await p.click('#save');
   await p.click('[data-page=scene]');await p.click('#generate');await p.click('#play');await fits();
   await p.click('#pause');await p.waitForTimeout(100);
   const pos=await p.textContent('#position');assert.match(pos,/1 \/ 5/);
   await p.waitForTimeout(220);assert.equal(await p.textContent('#position'),pos);
   await p.click('#pause');await p.click('#halt');
   await p.check('#intro');await p.click('#scene details summary');await p.click('#connectPir');
   await p.evaluate(()=>{pirPush('PIR 0\nPI');pirPush('R 1\n')});
   await p.waitForFunction(()=>document.querySelector('#pirState').textContent==='Движение');
   await p.click('#connectPir');await p.waitForFunction(()=>document.querySelector('#pirState').textContent==='');
   await p.click('[data-page=info]');await fits();
   await p.fill('#text','Кошка 🐈');await p.waitForSelector('#message:disabled');
   await p.fill('#text','{temp} C');await p.check('#personal');await p.click('#message');
   assert.match(await p.textContent('#toast'),/запрещено/);
   await p.uncheck('#personal');await p.click('#message');await p.click('#message');await p.waitForTimeout(120);
   assert.match(await p.textContent('#pending'),/23 C ×2/);
   await p.click('#flush');await p.click('#showClock');await p.check('#border');await p.check('#drift');await p.check('#daylight');
   await p.waitForTimeout(150);assert.match(await p.textContent('#card'),/Часы/);
   assert.equal(await p.textContent('#overlap'),'');
   await p.click('[data-page=frames]');await p.click('#blank');await p.click('#pad');await p.click('#copy');await fits();
   await p.locator('#pad').press('ArrowRight');await p.locator('#pad').press('Space');
   assert.match(await p.textContent('#coord'),/2 .*цвет/);
   await p.setInputFiles('#files',{name:'demo.gif',mimeType:'image/gif',buffer:Buffer.from(gif,'base64')});
   await p.click('#append');await p.waitForSelector('#film button:nth-child(4)');
   assert.match(await p.textContent('#estimate'),/450 мс/);
   assert.equal(await p.locator('#library button').count(),1);
   await p.selectOption('#order','ping');await p.check('#overlay');await fits();
   if(width===1280){
     let [download]=await Promise.all([p.waitForEvent('download'),p.click('[data-format="565"]')]);
     assert.equal(download.suggestedFilename(),'clip.565');
     const [model]=await Promise.all([p.waitForEvent('download'),p.click('#xmodel')]);
     assert.equal(model.suggestedFilename(),'FireLamp.xmodel');
     const xml=require('node:fs').readFileSync(await model.path(),'utf8');
     const parsed=await p.evaluate(xml=>{
       const root=new DOMParser().parseFromString(xml,'application/xml').documentElement;
       return [root.tagName,root.getAttribute('StartChannel'),root.getAttribute('CustomModel').split(/[;,]/).map(Number)]
     },xml);
     assert.deepEqual(parsed,['custommodel','#1:1',Array.from({length:256},(_,i)=>i+1)]);
     const pngs=await p.evaluate(async()=>{
       const c=document.createElement('canvas');c.width=2;c.height=2;
       const blob=await new Promise(r=>c.toBlob(r));
       return (await StageMedia.load(new File([blob],'test.png'),16,16,false,99))[0].ms
     });assert.equal(pngs,99);
     await p.reload();await p.click('[data-page=scene]');assert.equal(await p.locator('.slot').count(),5);
     // A synthetic Chromium audio track and mock I2S source. No real microphone access.
     await p.click('[data-page=catalog]');await p.fill('#search','dual audio');
     await p.click('.tile');await p.waitForSelector('#transfer:disabled');
     await p.click('aside details summary');await p.click('#mic');
     await p.waitForSelector('#transfer:enabled');
     await p.click('#mic');await p.waitForSelector('#transfer:disabled');
     await p.fill('#search','ripple');await p.click('.tile');
     await p.waitForTimeout(1900);assert(gearRequests>=2);
     await p.fill('#search','grain');await p.click('.tile');
     await p.waitForFunction(()=>+document.querySelector('#tilt').value>0);
     s.stream=true;await p.reload();await p.waitForSelector('#transfer:disabled');
   }
   assert.deepEqual(errors,[]);await p.close();
 }
 console.log('Stage browser, Pro mock, queue, GIF, PNG, RGB and responsive checks passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
