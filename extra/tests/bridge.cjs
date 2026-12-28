const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  for(const width of [320,390,1280]){
   const page=await browser.newPage({viewport:{width,height:800}});
   const errors=[],writes=[],presets=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
    const uri=new URL(route.request().url());
    const file=uri.pathname.slice(1);
    if(['bridge.js','bridge.html'].includes(file))return route.fulfill({path:path.join(__dirname,'../../data',file)});
    if(file==='catalog')return route.fulfill({json:[{id:7,name:'Лёд',favorite:true}]});
    if(file==='bridge/info')return route.fulfill({json:{compat:'0.14.0',writes:['bri','seg.fx','psave','ps'],multicastGroups:2,
     sync:{conflict:true,missing:3,stale:5,peers:[{name:'<script>test',id:81,leader:true,ageMs:9000}]}}});
    if(file==='json/state'){
      if(route.request().method()==='POST')presets.push(route.request().postDataJSON());
      return route.fulfill({json:{rev:45}});
    }
    if(file==='cmd')writes.push(uri.search);
    return route.fulfill({json:{profile:'FireLamp Pro',pwr:true,width:16,height:16,effect:7,effect_lbl:'Лёд',brtpct:40,engine_bri:98,fps:49,video:{protocol:'DDP',ip:'192.168.0.140',fps:25,lost:2}}});
   });
   await page.goto('http://lamp.test/bridge.html');
   await page.waitForSelector('#block:visible');
   assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
   await page.fill('#w','171');await page.fill('#h','1');
   assert.match(await page.innerText('#range'),/до 2\.3/);
   await page.click('#save');
   await page.click('#recall');
   await page.waitForFunction(()=>document.getElementById('result').textContent.includes('передана'));
   assert.equal(writes[0],'?effect=7&brtpct=40&on=1');
   await page.waitForSelector('#conflict:visible');
   assert.match(await page.innerText('#sync'),/<script>test/);
   assert.equal(await page.locator('#sync script').count(),0);
   await page.selectOption('#preset','3');
   page.once('dialog',d=>d.accept());
   await page.click('#store');
   await page.waitForFunction(()=>document.getElementById('saved').textContent.includes('сохранён'));
   await page.click('#load');
   await page.waitForFunction(()=>document.getElementById('saved').textContent.includes('передана'));
   assert.deepEqual(presets,[{rev:45,psave:3},{rev:45,ps:3}]);
   await page.goto('http://lamp.test/bridge.html?view=1');
   await page.waitForSelector('#stream dd');
   assert.equal(await page.locator('button:visible').count(),0);
   assert.equal(writes.length,1);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('Bridge UI checks passed at 320, 390, 1280 px');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
