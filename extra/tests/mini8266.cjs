// Exercise the actual flash-resident UI without an ESP8266 or network.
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
   const timer=p.locator('#times button[value="30"]');
   assert(await timer.isDisabled());
   await p.click('#power');
   await timer.click();
   await p.waitForSelector('#remaining:text("30 мин")');
   await p.click('#power');
   await p.waitForSelector('#power[aria-pressed=false]:enabled');
   assert(await timer.isDisabled());
   assert.deepEqual(writes,[['1','on=1'],['1','sleep=30'],['1','off=1']]);
   await p.click('#menu');
   await p.waitForSelector('#info');
   assert.match(await p.textContent('#info'),/OLED не обнаружен/);
   assert(await p.isHidden('#wifiSection')&&await p.isHidden('#mqttSection'));
   await p.fill('[name=count]','121');
   await p.click('#lengthForm button');
   assert(await p.isVisible('[name=count]:invalid'));
   state.setup=true;state.connected=false;state.ip='192.168.4.1';
   await p.reload();
   await p.click('#wifiSection summary');
   await p.click('#mqttSection summary');
   await fits();
   await p.fill('[name=host]','bad/host');
   await p.click('#mqttForm button');
   await p.waitForSelector('#notice.error');
   assert.deepEqual(errors,[]);
   await p.close();console.log('Mini ESP8266',width,'OK');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
