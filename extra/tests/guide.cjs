'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),root=path.join(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
assert.equal(read('data/ui-version.txt').trim(),'12');
assert.match(read('src/main.cpp'),/embui\.begin\(\);\s+health::checkUi\(\);/);
assert.match(read('src/http_api.cpp'),/health::uiStatus\(o\)/);
assert.match(read('src/panel_transfer.hpp'),/"guide.js.gz"/);
assert.match(read('src/repair_page.hpp'),/guide.js.gz/);
assert.equal(read('data/guide.js'),read('android/FireLampRemote/app/src/main/assets/guide.js'));
assert.equal(read('data/ir.js'),read('android/FireLampRemote/app/src/main/assets/ir.js'));
const {chromium}=require('playwright');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH});
 try{
  for(const width of [320,412,980]){
   const p=await b.newPage({viewport:{width,height:720}}),errors=[];
   p.setDefaultTimeout(3500);
   p.on('pageerror',e=>errors.push(e.message));
   let writes=0,gearRequests=0;
   let state={profile:'FireLamp Lite',uiMatch:true,uiInstalled:12,uiExpected:12,width:8,height:8,pwr:false,brtpct:20};
   await p.route('**/*',r=>{
    if(r.request().method()!=='GET')writes++;
    const name=path.basename(new URL(r.request().url()).pathname);
    if(name==='state')return r.fulfill({json:state});
    if(name==='gear')gearRequests++;
    if(/\.(js|html|css|svg)$/.test(name))return r.fulfill({path:path.join(root,'data',name)});
    return r.fulfill({json:{}});
   });
   await p.goto('http://lamp.local/center.html#guide');
   await p.fill('#fg-count','100');await p.fill('#fg-supply','5');
   assert.match(await p.innerText('#fg-result'),/6[,.]00 А/);
   assert.match(await p.innerText('#fg-result'),/3500 мА/);
   await p.fill('#fg-count','-1');assert.doesNotMatch(await p.innerText('#fg-result'),/мА/);
   await p.fill('#fg-count','64');await p.fill('#fg-supply','0.5');
   assert.match(await p.innerText('#fg-result'),/Недостаточно/);
   await p.click('[data-fg="2"]');await p.click('#fg-check');await p.waitForSelector('#fg-status [data-result]');
   assert.match(await p.innerText('#fg-status'),/FireLamp Lite/);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   state={profile:'FireLamp Mini',fw:'Mini 1.1',count:16,pwr:true,brtpct:35};
   await p.click('#fg-check');
   await p.locator('#fg-status').getByText('FireLamp Mini',{exact:true}).waitFor();
   assert.match(await p.innerText('#fg-status'),/Включено · 35%/);
   assert.equal(gearRequests,0);
   await p.goto('http://lamp.local/pro.html');
   await p.click('#simpleMode');await p.reload();
   assert.equal(await p.getAttribute('#simpleMode','aria-pressed'),'true');
   assert.equal(await p.isVisible('#links'),false);
   await p.click('#simpleMode');assert.equal(await p.isVisible('#links'),true);
   assert.deepEqual(errors,[]);assert.equal(writes,0);
   await p.close();
  }
  console.log('Guide, limits and read-only diagnosis / simple mode OK');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
