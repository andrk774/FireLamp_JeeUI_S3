const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  for(const width of [320,390,720,980,1280]){
   const p=await browser.newPage({viewport:{width,height:930}});
   p.setDefaultTimeout(6000);
   const errors=[],writes=[];
   p.on('pageerror',e=>errors.push(e.message));
   const state={studio:1,catalogRevision:5,catalogPins:[5],startupId:0,startupLevel:100,clockOk:true,alarm:{revision:12,minute:420,duration:20,target:60,days:62},profile:'FireLamp Pro',effect:4,effect_lbl:'magma',brtpct:40,bright:100,engine_bri:100,pwr:true,width:16,height:16,fps:45,heap_min:68000,heap_block:25000,psram_free:7000000,uptime_s:1000};
   const catalog=['magma','waves','stars','bubbles','tetris','spectrum'].map((name,i)=>({id:i+4,name}));
   let frames=0;
   await p.route('**/*',async route=>{
    const name=new URL(route.request().url()).pathname;
    if(['/pro.js','/pro.html','/command-confirmation.js'].includes(name))return route.fulfill({path:path.join(__dirname,'../../data',name)});
    if(name==='/catalog')return route.fulfill({json:catalog});
    if(name==='/frame'){
      frames++;
      return route.fulfill({body:Buffer.from([2,1,255,0,0,0,255,0])});
    }
    if(name==='/studio'){
      const data=route.request().postDataJSON();writes.push(data);
      if(['params','set'].includes(data.op))return route.fulfill({json:{controls:[{label:'Скорость',min:1,max:10,value:data.value||4}]}});
      if(data.op==='alarm')state.alarm={...data,revision:13};
      if(data.op==='startup'){state.startupId=data.id;state.startupLevel=data.level}
      if(data.op==='collection'){state.catalogPins=data.ids;state.catalogRevision++}
      if(data.op==='queue')state.playlist=data.steps.length;
      if(data.op==='stop'){state.playlist=0;state.drawing=false}
      if(['paint','zones'].includes(data.op))state.drawing=true;
      return route.fulfill({json:{}});
    }
    await route.fulfill({json:state});
   });
   await p.goto('http://lamp.test/pro.html');
   await p.waitForSelector('#picks button');
   const fit=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width));
   await fit();
   if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'Plus-'+width+'.png')});
   await p.click('#live');await p.waitForSelector('#frame:visible');
   assert.equal(await p.evaluate(()=>document.getElementById('frame').width),2);
   await p.click('#edit');await p.waitForSelector('#sliders input');
   await p.locator('#sliders input').press('ArrowRight');
   await p.waitForSelector('#sliders input:enabled');
   await p.click('#all');await fit();
   const old=frames;
   await p.selectOption('#mood','games');
   assert.equal(await p.locator('#list button').count(),1);
   await p.selectOption('#mood','');await p.click('#pin');await p.selectOption('#filter','local');
   assert.equal(await p.locator('#list button').count(),1);
   await p.click('#sharedCatalog summary');await p.click('#reviewPins');
   assert.match(await p.textContent('#diffPins'),/magma.*waves/);
   await p.click('#publishPins');await p.waitForFunction(()=>document.querySelector('#filter').value==='shared');
   assert.deepEqual(writes.find(v=>v.op==='collection'),{op:'collection',revision:5,ids:[4]});
   await p.click('#bootOptions summary');await p.click('#setBoot');await fit();
   await p.waitForFunction(()=>document.querySelector('#bootInfo').textContent.includes('№ 4'));
   assert.equal(writes.find(v=>v.op==='startup').before,0);
   await p.click('[data-tab=studio]');await fit();
   await p.locator('#board').press('ArrowRight');await p.locator('#board').press('Space');
   assert.match(await p.textContent('#cursor'),/2 .*цвет/);
   await p.click('#heart');await p.click('#apply');await p.waitForSelector('#running');
   assert.equal(writes.find(v=>v.op==='paint').rgb.length,16*16*6);
   await p.click('#clearArt');await p.waitForSelector('#running',{state:'hidden'});
   await p.click('#storeAlarm');
   await p.waitForTimeout(150);
   assert.equal(writes.find(v=>v.op==='alarm').days,62);assert.equal(writes.find(v=>v.op==='alarm').revision,12);
   await p.click('#sendZones');await p.waitForSelector('#running');
   assert.equal(writes.find(v=>v.op==='zones').zones.length,2);
   await p.click('#endZones');await p.waitForSelector('#running',{state:'hidden'});
   await p.click('#snakeGame');await p.keyboard.press('ArrowDown');await p.click('#finish');
   await p.click('#gradient');await p.click('#drawing summary');
   await fit();assert.equal(frames,old);
   if(process.env.SHOTS)await p.waitForSelector('#notice',{state:'hidden'});
   if(process.env.SHOTS)await p.screenshot({fullPage:true,path:path.join(process.env.SHOTS,'Studio-'+width+'.png')});
   await p.click('[data-tab=home]');
   p.once('dialog',d=>d.accept('Закат'));await p.click('#save');await p.click('#autoplay');
   await p.waitForSelector('#running');
   assert.equal(writes.find(v=>v.op==='queue').steps[0].bri,40);
   await p.click('#abort');await p.waitForSelector('#running',{state:'hidden'});
   assert(writes.some(v=>v.op==='set'&&v.value===5&&v.previous===4));assert.deepEqual(errors,[]);
   console.log('Pro panel OK',width);await p.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
