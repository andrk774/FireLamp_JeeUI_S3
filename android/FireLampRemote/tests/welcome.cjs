'use strict';
const {chromium}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH});
 try{
  for(const [width,height] of [[320,640],[360,800],[390,844],[412,915]]){
   const p=await b.newPage({viewport:{width,height},isMobile:true,hasTouch:true}),errors=[];
   p.setDefaultTimeout(3500);p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',r=>r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(r.request().url()))}));
   await p.addInitScript(()=>{window.sent=[];window.Native={hasSecret:()=>false,request(id,method,url,body,key){
    window.sent.push([method,key,body]);setTimeout(()=>nativeResult(id,401,''),5);
   }}});
   await p.goto('https://app.local/index.html');
   const tap=key=>p.locator('[data-action="'+key+'"]').first().click();
   const visible=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow');
   const connect=p.locator('#firstConnect');
   assert.equal(await connect.count(),1);
   await visible();
   assert.ok(await connect.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}));
   await connect.click();await p.fill('#ip','192.168.1.8');await p.fill('#secret','dummy');await tap('probe');
   await p.waitForFunction(()=>document.querySelector('#probeResult')?.innerText.includes('требует входа'));
   assert.deepEqual(await p.evaluate(()=>window.sent),[['GET','','']]);
   assert.doesNotMatch(await p.innerText('#probeResult'),/Проверьте пароль/);
   await tap('close');await tap('welcome:demo');await tap('welcome:mode');
   await p.reload();assert.equal(await connect.count(),0);assert.equal(await p.isVisible('.toolsGrid'),false);
   await tap('welcome:mode');assert.equal(await p.isVisible('.toolsGrid'),true);
   await tap('nav:settings');await tap('welcome:guide');await p.fill('#fg-count','100');await p.fill('#fg-supply','5');
   assert.match(await p.innerText('#fg-result'),/3500 мА/);
   await tap('close');await tap('welcome:transfer');assert.ok(await p.isVisible('[role=dialog]'));
   await visible();await tap('close');await tap('nav:home');await tap('ir');
   await p.click('#irCoachStart');await p.click('#irCoachLearn');
   assert.match(await p.innerText('#irCoachState'),/Провер|Принят|принят|сигнал/i);
   await visible();assert.deepEqual(errors,[]);await p.close();
  }
  console.log('First viewport, protected probe, view modes, guide, transfer and IR lesson passed');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
