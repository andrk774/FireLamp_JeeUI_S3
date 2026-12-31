'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {fixtures}=require('./device.cjs');
const folder=process.env.MINI_ASSETS || path.join(__dirname,'../app/src/main/assets');
const shot=process.env.MINI_SHOTS;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  for(const width of [390,320]){
   const page=await browser.newPage({viewport:{width,height:width===390?938:740},isMobile:true,hasTouch:true,deviceScaleFactor:1.5});
   page.setDefaultTimeout(5200);
   const issues=[];
   page.on('pageerror',err=>issues.push(err.message));
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://app.local'){issues.push('external request');return route.abort()}
    return route.fulfill({path:path.join(folder,path.basename(url.pathname))});
   });
   await page.addInitScript(({old,oled})=>{
    const state=window.miniState={profile:'FireLamp Mini',fw:'Mini 1.0',pwr:false,bright:13,brtscale:255,
     effect:0,effect_lbl:'fire2012',effects:['fire2012','warm','rainbow','ocean','aurora'],count:16,max:120,
     sleep:0,drive:0,limited:false,oled,addr:60,sda:14,scl:12,ledPin:13,ip:'192.168.4.1',ssid:'',
     setup:true,connected:false,mqtt:false,host:'',user:'',prefix:'firelamp/main/',port:1883};
    window.esp=old;window.miniErrors=[];window.commands=[];
    window.Native={
     hasSecret:()=>false,saveSecret:()=>{miniErrors.push('credential saved');return false},
     request(id,method,url,body,key){
      const u=new URL(url),fields=Object.fromEntries(new URLSearchParams(body));
      const done=(code,s)=>setTimeout(()=>nativeResult(id,code,JSON.stringify(s)),5);
      if(u.host==='192.168.1.22'){
       if(method==='POST'&&u.pathname==='/json/state'){
        const sent=JSON.parse(body);commands.push(sent);
        old['/json/state'].seg[0].fx=sent.seg[0].fx;
        old['/state'].show12=0;
        return done(200,{success:true});
       }
       return done(200,old[u.pathname]);
      }
      if(u.search||u.hash||u.host!=='192.168.4.1')miniErrors.push('unexpected address');
      if(u.pathname==='/state'&&method==='GET')return done(200,state);
      if(key||method!=='POST'||!['/cmd','/config'].includes(u.pathname)){
       miniErrors.push('unexpected '+method+' '+u.pathname);return done(404,{});
      }
      commands.push(fields);
      if(u.pathname==='/config'){
       if('count' in fields){state.count=Number(fields.count);return done(200,state)}
       return done(200,{ok:true,restart:true});
      }
      if(fields.on)state.pwr=true;
      if(fields.off){state.pwr=false;state.sleep=0}
      if(fields.bright)state.bright=Number(fields.bright);
      if(fields.effect){state.effect_lbl=fields.effect;state.effect=state.effects.indexOf(fields.effect)}
      if(fields.sleep)state.sleep=Number(fields.sleep);
      state.drive=state.pwr?Math.round(state.bright*100/255):0;
      return done(200,state);
     }
    };
   },{old:fixtures.fire,oled:width===390});
   const tap=async a=>page.locator((await page.isVisible('#overlay')?'#overlay ':'#app ')+'[data-action="'+a+'"]').first().click();
   const ready=()=>page.waitForFunction(()=>connected&&!busy);
   const fits=async()=>assert(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('section')].every(el=>el.scrollWidth<=el.clientWidth)));
   const capture=async name=>{
    await fits();
    if(shot&&width===390){
     await page.evaluate(()=>{notice.hidden=true;window.scrollTo(0,0)});
     await page.screenshot({path:path.join(shot,name+'.png'),animations:'disabled'});
    }
   };
   await page.goto('https://app.local/index.html');
   await tap('welcome:connect');
   await page.fill('#name',width===390?'Лампа у окна':'D1 mini');
   await page.locator('.miniSetup summary').click();
   await tap('mini:ap');
   await page.waitForSelector('#probeResult:text("FireLamp Mini")');
   assert(await page.isHidden('#secret'));
   await tap('saveProject');await ready();
   await page.waitForSelector('.miniPanel');
   assert.match(await page.innerText('.miniPanel'),width===390?/OLED$|OLED ·/:/Без OLED/);
   assert.equal(await page.locator('#app .colors,#app [data-action="ir"],#app [data-action="nav:tv"],#app [data-action="workshop"]').count(),0);
   assert(await page.isDisabled('.tile.sleep'));
   await tap('toggle:0');await ready();
   assert(await page.evaluate(()=>miniState.pwr));
   await tap('level');await page.fill('#level','35');await tap('setLevel');await ready();
   assert.equal(await page.evaluate(()=>miniState.bright),89);
   await page.locator('.tile.fx').click();
   assert.equal(await page.locator('[data-action^="fx:"]').count(),5);
   await tap('fx:3');await ready();
   assert.match(await page.innerText('.tile.fx'),/Океан/);
   await page.locator('.tile.sleep').click();
   await page.fill('#minutes','181');await tap('sleep:custom');assert(await page.isVisible('#correction'));
   await page.fill('#minutes','30');await tap('sleep:custom');await ready();
   assert.equal(await page.evaluate(()=>miniState.sleep),30);
   assert.match(await page.innerText('.miniPanel'),/ESP8266/);
   await tap('mini:settings');
   assert.match(await page.innerText('#overlay'),width===390?/SDA 14 · SCL 12/:/Без OLED/);
   assert.match(await page.innerText('#overlay'),/Лента GPIO13/);
   await page.fill('#miniCount','121');await tap('mini:length');
   await page.waitForSelector('#miniStatus:text("120")');
   await page.fill('#miniCount','44');await tap('mini:length');await ready();
   await page.waitForSelector('.miniPanel:has-text("44 LED")');
   await tap('mini:settings');
   if(width===390){
    await tap('mini:wifi');await page.fill('#miniSsid','Сеть & тест');
    await page.fill('#miniPassword','write+only&42');await tap('mini:join');
    await page.waitForSelector('#overlay:has-text("перезапускается")');
    assert.deepEqual(await page.evaluate(()=>commands.at(-1)),{ssid:'Сеть & тест',pass:'write+only&42'});
   }else{
    await tap('mini:mqtt');await page.fill('#miniHost','192.168.1.5');await page.fill('#miniUser','local');
    await page.fill('#miniPassword','write+only&42');await tap('mini:broker');
    await page.waitForSelector('#overlay:has-text("перезапускается")');
    assert.equal(await page.evaluate(()=>commands.at(-1).password),'write+only&42');
   }
   assert(!(await page.evaluate(()=>JSON.stringify(localStorage)+JSON.stringify(historyRows))).includes('write+only'));
   await page.evaluate(()=>{miniState.setup=false;miniState.connected=true;miniState.ip='192.168.1.50'});
   await tap('recheck');await ready();
   await tap('mini:settings');assert.equal(await page.locator('[data-action="mini:wifi"],[data-action="mini:mqtt"]').count(),0);
   await tap('close');
   // The same project may connect to the setup AP of any Mini model.
   const board=async options=>{
    await page.evaluate(async values=>{
     Object.assign(miniState,{fw:'Mini 1.1',flashOK:true,setup:true,connected:false,ip:'192.168.4.1'},values);
     await sync(null,null,true);
    },options);
    await ready();
   };
   for(const [chip,flashMB,ledPin,buttonPin,sda,scl] of [
    ['ESP8285',1,13,0,4,5], ['ESP8266',16,13,0,4,5], ['ESP32-S2',4,11,0,33,35], ['ESP32-C3',4,4,9,8,10]
   ]){
    await board({chip,flashMB,ledPin,buttonPin,sda,scl,count:16});
    assert.ok((await page.innerText('.miniPanel')).includes(chip));
    if(chip==='ESP32-C3')await capture('remote-mini');
    await tap('mini:settings');
    const settings=await page.innerText('#overlay');
    assert.ok(settings.includes(chip+' · '+flashMB+' МБ'));
    assert.ok(settings.includes('Лента GPIO'+ledPin));
    assert.ok(settings.includes(width===390?'SDA '+sda+' · SCL '+scl:'Без OLED'));
    if(chip==='ESP32-C3')await capture('remote-mini-settings');
    await tap('mini:guide');
    const guide=page.locator('#overlay .miniData').first();
    assert.ok((await guide.innerText()).includes('GPIO'+buttonPin));
    assert.deepEqual(await guide.locator('.miniPins b').allTextContents(),[ledPin,sda,scl].map(n=>'GPIO'+n));
    await fits();
    if(chip==='ESP32-C3')await capture('remote-mini-wiring');
    await tap('close');
   }
   assert.equal(await page.locator('.balancePreview').count(),0);
   await board({effects:['fire2012','warm','rainbow','ocean','aurora','balance']});
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'});
   await page.locator('.tile.fx').click();
   assert.equal(await page.locator('[data-action^="fx:"]').count(),6);
   await capture('remote-balance-picker');
   await page.fill('#search','качели');
   assert.equal(await page.locator('[data-action^="fx:"]:visible').count(),1);
   assert.match(await page.innerText('#overlay'),/Световой балансир/);
   assert.equal(await page.locator('#overlay .balancePreview').evaluate(el=>getComputedStyle(el).animationName),
     width===320?'none':'balanceTravel');
   await fits();
   await tap('fx:5');await ready();
   assert.deepEqual(await page.evaluate(()=>commands.at(-1)),{effect:'balance'});
   assert.match(await page.innerText('.tile.fx'),/Световой балансир/);
   assert(await page.isVisible('.tile.fx .balancePreview'));
   await capture('remote-balance');
   await board({setup:false,connected:true});
   await tap('mini:settings');
   assert.match(await page.innerText('#overlay'),/BOOT \(GPIO9\)/);
   await tap('close');
   await board({flashOK:false});
   await tap('mini:settings');
   assert.match(await page.innerText('#overlay'),/Настройки недоступны/);
   assert.equal(await page.locator('#miniCount,[data-action="mini:wifi"],[data-action="mini:mqtt"]').count(),0);
   await tap('close');
   await page.evaluate(()=>{const p={kind:'fire',id:uid(),name:'Pro',base:'http://192.168.1.22',widgets:widgets('fire')};db.projects.push(p);loadProject(p)});
   await ready();
   assert(await page.isVisible('#app .colors'));
   assert(await page.isVisible('#app [data-action="nav:tv"]'));
   assert.equal(await page.locator('.miniPanel').count(),0);
   // ESP32 variants advertise a different ordinal over their WLED API.
   await page.locator('.tile.fx').click();
   assert.equal(await page.locator('#overlay .balancePreview').count(),0);
   await tap('close');
   await page.evaluate(async lite=>{
    if(lite)Object.assign(esp['/state'],{profile:'FireLamp Lite',studio:0});
    esp['/json/eff'].push('balance');
    await sync(null,null,true);
   },width===320);
   await ready();await page.locator('.tile.fx').click();
   assert.match(await page.innerText('[data-action="fx:4"]'),/Световой балансир/);
   await tap('fx:4');await ready();
   assert.deepEqual(await page.evaluate(()=>commands.at(-1)),{v:false,seg:[{fx:4}]});
   assert(await page.isVisible('.tile.fx .balancePreview'));
   await fits();
   assert.deepEqual(await page.evaluate(()=>miniErrors),[]);
   assert.deepEqual(issues,[]);
   await page.close();
   console.log('Mini Remote OK',width);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
