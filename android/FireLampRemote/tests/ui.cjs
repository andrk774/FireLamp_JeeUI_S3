
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixtures}=require('./device.cjs');
const source=path.resolve(__dirname,'../app/src/main/assets');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1.5,isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3400);
  await p.route('**/*',r=>{
   const key=path.basename(r.request().url());
   if(!['index.html','style.css','device.js','mini.js','pocket.js','ir.js','wiring.js','groups.js','jsqr.js','assistance.js','routines.js','radio-spectrum.js','radio-phone.js','motion.js','chroma.js','framebook.js','signage.js','pixel-games.js','workshop.js','discovery.js','guide.js','transfer.js','welcome.js','personas.js','house-view.js','household.js','app.js','visuals.js','radio-cities.js','radio-directory.js','radio.js','radio.css'].includes(key))return r.abort();
   r.fulfill({path:path.join(source,key),headers:{'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'"}})
  });
  await p.addInitScript(f=>{
   const secrets={};
   window.requests=[];window.lastIntent=null;
   window.Native={
    hasSecret:k=>!!secrets[k],saveSecret:(k,v)=>!!(secrets[k]=v),deleteSecret:k=>delete secrets[k],
    openAmbient:(base,opts)=>window.lastIntent={base,...JSON.parse(opts)},
    openGarland:opts=>window.lastIntent=JSON.parse(opts),
    request(id,method,url,body,key){
     const pathname=url.slice(url.indexOf('/',9));window.requests.push({method,pathname,body,key});
     let val;
     if(method==='GET')val=(pathname.startsWith('/{token}')?f.legacy:f.fire)[pathname];
     if(method==='POST'){
      const input=JSON.parse(body);
      if(pathname==='/json/state'){
       if(typeof input.on==='boolean')f.fire[pathname].on=input.on;
       if(input.bri!=null)f.fire[pathname].bri=input.bri;
       val={success:true};
      }else val={};
     }
     if(method==='PUT'){f.legacy[pathname.replace('/update/','/get/')]=JSON.parse(body); val=''}
     setTimeout(()=>window.nativeResult(id,val===undefined?404:200,val===''?'':JSON.stringify(val)),5);
    }
   };
  },fixtures);
  await p.goto('https://app.local/index.html');
  const tap=action=>p.locator(`[data-action="${action}"]`).first().click();
  const size=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow');
  const shot=async tag=>{await size();await p.screenshot({path:path.resolve(__dirname,'../build/'+tag+'.png')})};
  await shot('home');
  await tap('toggle:0');assert.equal(await p.locator('.power strong').innerText(),'Выключено');
  await tap('toggle:0');await tap('select:3');await tap('fx:5');
  assert.match(await p.innerText('.tile.fx'),/Световой балансир/);
  assert.equal(await p.evaluate(()=>window.requests.length),0);
  await tap('select:3');await tap('fx:2');
  assert.equal(await p.locator('.tile.fx .balancePreview').count(),0);
  await tap('rgb:2');await tap('applyRGB:color');await tap('select:4');await tap('sleep:30');
  assert.match(await p.locator('.sleep strong').textContent(),/30/);
  await tap('edit');await tap('up:4');await tap('add');await tap('pin:gauge');await p.fill('#channel','255');await tap('saveWidget');await shot('editor');await tap('edit');
  await p.reload();assert.equal(await p.locator('.meter').count(),1);
  await tap('nav:tv');await shot('tv');await tap('camera');
  assert.equal((await p.evaluate(()=>window.lastIntent)).base,'');
  await p.locator('.tvForm details summary').first().click();
  await p.selectOption('#separate','1');await p.fill('#bottom','0');await p.fill('#leftSide','15');
  assert.equal(await p.locator('#count').textContent(),'63 LED');
  await p.selectOption('#separate','0');assert.equal(await p.locator('#count').textContent(),'96 LED');
  await tap('mode:garland');await p.fill('#gt','-5');await p.evaluate(()=>scrollTo(0,0));await shot('garland');await tap('garland');assert.equal((await p.evaluate(()=>window.lastIntent)).temp,'-5');
  // Balcony strips and vertical curtains. Firmware handles the actual wiring.
  await p.setViewportSize({width:390,height:1280});
  await p.fill('#gl','10');
  for (const [w,h] of [[150,1],[300,1],[12,18],[18,12],[20,10]]) {
    await p.fill('#gw',String(w));
    await p.fill('#gh',String(h));
    await p.setChecked('#gc',h>=5);
    await p.uncheck('#gs');
    await p.evaluate(()=>{window.lastIntent=null;document.activeElement.blur();scrollTo(0,0)});
    if (w===20) await shot('balcony');
    await tap('garland');
    const conf=await p.evaluate(()=>window.lastIntent);
    assert.deepEqual([conf.w,conf.h,conf.clock,conf.snake,conf.level],[w,h,h>=5,false,10]);
  }
  for(const width of [320,360,412,768]){
   await p.setViewportSize({width,height:760});
   for(const t of ['projects','settings','tv','radio','home']){await tap('nav:'+t);await size()}
  }
  await tap('new');await tap('make:fire');await p.fill('#ip','8.8.8.8');await tap('saveProject');
  assert.equal(await p.locator('#ip').count(),1);
  await p.fill('#ip','192.168.1.7');await p.fill('#name','<b>лампа</b>');await p.fill('#secret','local-example-secret');await tap('saveProject');
  await p.waitForSelector('.online');assert.equal(await p.locator('h1').innerText(),'<b>лампа</b>');
  await tap('ir');
  await p.getByText(/нет API обучения/).waitFor();
  await p.waitForTimeout(5250);
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.pathname.startsWith('/api/ir')).length),1);
  await p.locator('#back').click();
  await tap('toggle:0');await p.waitForFunction(()=>document.querySelector('.power strong').innerText==='Выключено');
  await tap('nav:tv');await tap('mode:tv');await p.fill('#h','31');await tap('camera');await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('96'));
  await p.fill('#h','30');await tap('camera');await p.waitForFunction(()=>window.lastIntent.base==='http://192.168.1.7');
  await tap('mode:garland');await p.fill('#gw','12');await p.fill('#gh','8');await tap('garland');
  await p.waitForFunction(()=>window.lastIntent.bases&&window.lastIntent.bases[0]==='http://192.168.1.7');
  await tap('nav:projects');await tap('new');await tap('make:legacy');await p.fill('#ip','192.168.1.23:8080');await p.fill('#secret','legacy-sample-token');
  await tap('saveProject');await tap('pin:switch');await p.fill('#channel','1');await tap('saveWidget');await p.waitForSelector('.switch.lit');
  await tap('toggle:0');await p.waitForFunction(()=>document.querySelector('.switch:not(.lit)'));
  assert.ok(await p.evaluate(()=>requests.some(r=>r.method==='PUT'&&r.pathname==='/{token}/update/V1'&&r.body==='["0"]')));
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/legacy-sample-token|local-example-secret/);
  assert.deepEqual(errors,[]);
  console.log('Chromium UI passed. Demo, project storage, FireLamp, Legacy, TV, garlands, CSP and 320–768 px layouts.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
