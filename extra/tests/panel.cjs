// Run with Playwright installed. Network is entirely mocked.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  for(const width of [320,390,1280]){
   const p=await browser.newPage({viewport:{width,height:900}});
   const errors=[],writes=[];
   p.on('pageerror',e=>errors.push(e.message));
   const state={fw:'4.3.0',profile:'FireLamp Pro',effect:4,effect_lbl:'magma',brtpct:40,bright:100,engine_bri:100,pwr:true,width:3,height:16,fps:45,heap_min:68000,heap_block:25000,psram_free:7000000,uptime_s:1000};
   await p.route('**/*',async route=>{
    const url=new URL(route.request().url()),name=url.pathname;
    if(['/pro.js','/pro.html','/command-confirmation.js'].includes(name))return route.fulfill({path:path.join(__dirname,'../../data',name)});
    if(name==='/catalog')return route.fulfill({json:[{id:4,name:'magma'},{id:8,name:'tetris'},{id:9,name:'spectrum'},{id:5,name:'waves'},{id:6,name:'stars'},{id:7,name:'bubbles'},{id:154,name:'balance'}]});
    if(name==='/restore-preview')return route.fulfill({json:{count:1,bytes:75,paths:['/eff/magma.json']}});
    if(name==='/restore')writes.push(name);
    if(name==='/cmd'){
     writes.push(url.search);
     if(url.searchParams.get('effect')==='154'){state.effect=154;state.effect_lbl='balance'}
     if(url.searchParams.has('off'))state.pwr=false;
     if(url.searchParams.has('on'))state.pwr=true;
    }
    await route.fulfill({json:state});
   });
   await p.goto('http://lamp.test/pro.html');
   await p.waitForSelector('#power:enabled');
   await p.waitForSelector('#picks button');
   assert.equal(await p.textContent('#title'),'Магма');
   assert.equal(await p.locator('#picks canvas').count(),3);
   assert.equal(await p.locator('#slider').evaluate(el=>el.style.getPropertyValue('--value')),'40%');
   if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'FireLamp-'+width+'.png')});
   await p.click('#all');
   await p.waitForSelector('#list button');
   await p.click('[data-tab=tools]');
   await p.selectOption('#theme','light');
   assert.equal(await p.getAttribute('html','data-theme'),'light');
   await p.selectOption('#theme','dark');
   await p.click('[data-tab=home]');
   await p.click('#power');
   await p.waitForFunction(()=>document.querySelector('#power').textContent==='Включить');
   p.once('dialog', d=>d.accept('Вечер'));
   await p.click('#save');
   await p.waitForSelector('#scenes button');
   await p.click('#play');
   await p.waitForSelector('#pause:enabled');
   await p.click('#pause');
   assert.equal(await p.textContent('#pause'),'Продолжить');
   await p.click('#stop');
   if(width===320){
     await p.check('#softTransition');
     const start=writes.length;await p.click('#play');await p.waitForSelector('#pause:enabled');await p.click('#stop');
     assert.deepEqual(writes.slice(start),['?brtpct=21','?brtpct=2','?effect=4&brtpct=2&on','?brtpct=21','?brtpct=40']);
   }
   for(const tab of ['home','stats','fx','tools']){
    await p.click('[data-tab='+tab+']');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),tab);
    if(tab==='fx'){
     assert.equal(await p.locator('#list button:disabled').count(),2);
     await p.selectOption('#filter','fit');assert.equal(await p.locator('#list button').count(),5);
     await p.fill('#search','балансир');
     const band=p.locator('#list button');
     assert.equal(await band.count(),1);
     assert.equal(await band.getAttribute('title'),'Световой балансир');
     await band.click();
     await p.waitForFunction(()=>document.getElementById('title').textContent==='Световой балансир');
     assert.equal(writes.at(-1),'?effect=154');
     await p.fill('#search','магма');assert.equal(await p.locator('#list button').count(),1);
    }
   }
   await p.fill('#w','171');await p.fill('#h','1');assert.match(await p.textContent('#calc'),/1…2/);
   await p.fill('#w','3');await p.fill('#h','2');
   assert.equal((await p.textContent('#layout')).trim().split(/\s+/).join(','),'0,1,2,5,4,3');
   await p.check('#vertical');
   assert.equal((await p.textContent('#layout')).trim().split(/\s+/).join(','),'0,3,4,1,2,5');
   for(const id of ['leftCopy','rightCopy']){
     await p.setInputFiles('#'+id,{name:'demo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({files:{'/net.json':id+'hidden'}}))});
   }
   await p.waitForFunction(()=>document.querySelector('#changes').textContent.includes('net.json'));
   assert(!((await p.textContent('#changes')).includes('hidden')));
   await p.setInputFiles('#file',{name:'preset.json',mimeType:'application/json',buffer:Buffer.from('{}')});
   await p.waitForSelector('#restore:enabled');await p.click('#restore');
   assert.deepEqual(writes,['?off','?effect=4&brtpct=40&on',...(width===320?['?brtpct=21','?brtpct=2','?effect=4&brtpct=2&on','?brtpct=21','?brtpct=40']:[]),'?effect=154']);assert.deepEqual(errors,[]);
   await p.close();console.log('Panel',width,'OK');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
