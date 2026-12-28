const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  try{
    for(const width of [320,390,1280]){
      const page=await b.newPage({viewport:{width,height:900}}),errors=[],sent=[];
      page.setDefaultTimeout(7000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',r=>{
        const name=new URL(r.request().url()).pathname;
        if(['/gear.html','/gear.js','/gear-layout.js'].includes(name))return r.fulfill({path:path.join(__dirname,'../../data',name)});
        if(r.request().method()==='POST'){
          sent.push(r.request().postDataJSON());return r.fulfill({json:{ok:true}});
        }
        return r.fulfill({json:{w:4,h:4,dmaFree:70000,dmaBlock:16000,dma:0,requested:180,out:100,limitedMs:12000,
          drawFps:35,showUs:3400,wh:1.2,active:9,valid:9,ages:[0,-1,-1,2,-1],temp:21,rh:55,co2:730,lux:200,dew:18.1,
          encoderMode:0,encoderStep:1,weather:'Дождь',weatherAge:22,bindings:[{code:0xba45ff00,action:'Тёплый белый'}],events:[[215,3]],
          mic:true,samples:512,bpm:85,confidence:60,missed:3,clipped:0,bands:Array(16).fill(116),maxima:Array(16).fill(170),
          rise:400,night:50,ambient:1,thermal:30,offset:-5,humidity:78,r:90,g:95,b:100,gamma:12,lower:80,attack:85,decay:15,
          bassEnd:5,trebleStart:10,speech:0,reverse:0,fast:3}});
      });
      await page.goto('http://lamp.test/gear.html');
      await page.waitForSelector('#upload:enabled',{state:'attached'});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'width '+width);
      assert.equal(sent.length,0);
      await page.click('#apply');await page.waitForSelector('#apply:enabled');
      assert.equal(sent[0].save,false);assert.equal(sent[0].thermal,30);
      await page.fill('#thermal','12');await page.click('#save');
      assert.equal(sent.length,1);
      await page.fill('#thermal','36');await page.click('#save');await page.waitForSelector('#save:enabled');
      assert.equal(sent[1].thermal,36);assert.equal(sent[1].save,true);
      await page.click('#upload');await page.waitForSelector('#upload:enabled');
      assert.equal(sent[2].map.length,64);
      await page.fill('#bad','22');assert(await page.isDisabled('#upload'));
      await page.click('#patterns button:nth-child(2)');await page.waitForSelector('#apply:enabled');
      assert.equal(sent[3].test,1);
      await page.click('#patterns button:last-child');await page.waitForSelector('#apply:enabled');
      assert.equal(sent[4].test,7);
      await page.locator('#grid summary').click();
      await page.fill('#feeds','8 300 90 100 80\n8 350 90 80 100');
      await page.click('#setFeeds');await page.waitForSelector('#setFeeds:enabled');
      assert.equal(sent[5].lines.length,2);
      await page.locator('#light details').first().locator('summary').click();
      await page.fill('#gamma','16');await page.click('#storeCurve');
      await page.fill('#gamma','19');await page.click('#loadCurve');assert.equal(await page.inputValue('#gamma'),'16');
      await page.locator('#hub summary').click();
      await page.fill('#measuredHz','600');
      assert((await page.innerText('#instrument')).includes('600 Гц'));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'details width '+width);
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await b.close()}
  console.log('Gear UI: mobile, desktop, invalid edits, test gating and settings passed');
})().catch(e=>{console.error(e);process.exit(1)});
