// Exercise the actual flash-resident UI without a board or network.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const source=require('node:fs').readFileSync(path.join(__dirname,'../../firmware/mini8266/src/web.hpp'),'utf8');
const html=source.match(/R"HTML\(([\s\S]*?)\)HTML"/)[1];
const origin='http://lamp.test/';

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  for(const width of [320,1280]){
   const p=await browser.newPage({viewport:{width,height:800}});
   const errors=[],writes=[];
   const state={pwr:false,brtpct:5,effect_lbl:'fire2012',effects:['fire2012','warm','rainbow','ocean','aurora'],
    sleep:0,count:16,max:120,oled:false,setup:false,connected:true,ip:'192.168.1.2',ssid:'Test',
    mqtt:false,host:'',port:1883,user:'',prefix:'firelamp/main/'};
   p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',route=>{
    const r=route.request();
    if(r.url()===origin&&r.method()==='GET')return route.fulfill({body:html,contentType:'text/html;charset=utf-8'});
    if(r.url()===origin+'state'&&r.method()==='GET')return route.fulfill({json:state});
    if(r.url()===origin+'cmd'&&r.method()==='POST'){
     writes.push([r.headers()['x-firelamp'],r.postData()]);
     const cmd=new URLSearchParams(r.postData());
     if(cmd.has('on'))state.pwr=true;
     if(cmd.has('effect'))state.effect_lbl=cmd.get('effect');
     if(cmd.has('sleep'))state.sleep=Number(cmd.get('sleep'));
     if(cmd.has('off')){state.pwr=false;state.sleep=0}
     return route.fulfill({json:state});
    }
    errors.push(r.method()+' '+r.url());
    return route.abort();
   });
   const fits=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await p.goto(origin);
   await p.waitForSelector('#effects button');
   assert.equal(await p.locator('#effects button').count(),5);
   await fits();
   // Older firmware exposes five effects. Only advertise a sixth once supported.
   assert.equal(await p.locator('button[value="balance"]').count(),0);
   state.effects.push('balance');
   await p.reload();
   await p.waitForSelector('button[value="balance"]');
   assert.equal(await p.locator('#effects button').count(),6);
   const timer=p.locator('#times button[value="30"]');
   assert(await timer.isDisabled());
   await p.click('#power');
   await p.click('button[value="balance"]');
   await p.waitForSelector('button[value="balance"][aria-pressed=true]');
   assert.equal(await p.textContent('#effect'),'Световой балансир');
   assert(await p.evaluate(()=>{
    const el=document.getElementById('preview');
    preview(0); const before=el.toDataURL();
    preview(8.192); return before!==el.toDataURL();
   }));
   await fits();
   await timer.click();
   await p.waitForSelector('#remaining:text("30 мин")');
   await p.click('#power');
   await p.waitForSelector('#power[aria-pressed=false]:enabled');
   assert(await timer.isDisabled());
   assert.deepEqual(writes,[['1','on=1'],['1','effect=balance'],['1','sleep=30'],['1','off=1']]);
   await p.click('#menu');
   await p.waitForSelector('#info');
   assert.match(await p.textContent('#info'),/OLED не обнаружен/);
   assert.match(await p.textContent('#info'),/ESP8266 · 4 МБ/);
   assert.equal(await p.textContent('#ledPin'),'GPIO13 (D7)');
   assert.equal(await p.textContent('#setupButton'),'FLASH (GPIO0)');
   assert(await p.isHidden('#wifiSection')&&await p.isHidden('#mqttSection'));
   await p.fill('[name=count]','121');
   await p.click('#lengthForm button');
   assert(await p.isVisible('[name=count]:invalid'));
   for(const [chip,flashMB,ledPin,buttonPin,sda,scl,button] of [
    ['ESP8285',1,13,0,4,5,'FLASH'],['ESP8266',4,13,0,14,12,'FLASH'],
    ['ESP8266',16,13,0,4,5,'FLASH'],['ESP32-C3',4,4,9,8,10,'BOOT'],['ESP32-S2',4,11,0,33,35,'BOOT']
   ]){
    Object.assign(state,{chip,flashMB,ledPin,buttonPin,oled:true,sda,scl});
    await p.reload();
    await p.waitForSelector('#setupHelp');
    const info=await p.textContent('#info');
    assert(info.includes(chip+' · '+flashMB+' МБ · OLED подключён'));
    assert(info.includes('SDA · GPIO'+sda+'   SCL · GPIO'+scl));
    assert.equal(await p.textContent('#ledPin'),'GPIO'+ledPin+(ledPin===13?' (D7)':''));
    assert.equal(await p.textContent('#setupButton'),button+' (GPIO'+buttonPin+')');
    await fits();
   }
   state.setup=true;state.connected=false;state.ip='192.168.4.1';state.flashOK=false;
   await p.reload();
   await p.waitForSelector('#flashError');
   assert(await p.isHidden('#wifiSection')&&await p.isHidden('#mqttSection'));
   assert(await p.isDisabled('#lengthForm button')&&await p.isDisabled('[name=count]'));
   await p.evaluate(()=>document.getElementById('lengthForm').requestSubmit());
   await fits();
   state.flashOK=true;
   await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await p.waitForSelector('#lengthForm button:enabled');
   assert(await p.isHidden('#flashError')&&await p.isEnabled('[name=count]'));
   await p.click('#wifiSection summary');
   assert(await p.isHidden('#setupHelp'));
   await p.click('#mqttSection summary');
   await fits();
   await p.fill('[name=host]','bad/host');
   await p.click('#mqttForm button');
   await p.waitForSelector('#notice.error');
   assert.deepEqual(errors,[]);
   await p.close();console.log('Mini ESP8266, ESP8285, C3, S2',width,'OK');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
