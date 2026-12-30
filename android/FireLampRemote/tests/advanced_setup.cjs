'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const {fixtures}=require('./device.cjs');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await b.newPage({viewport:{width:320,height:740},timezoneId:'Europe/Berlin'});
  p.setDefaultTimeout(8000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.host!=='app.local')return r.abort();
   return r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(url.pathname))});
  });
  await p.addInitScript(f=>{
   delete window.BarcodeDetector;
   window.fixture=f.fire;window.sent=[];window.code=200;window.network='wifi';
   window.Native={
    wifiState:()=>network,hasSecret:()=>false,
    request(id,method,url,body,key){
     sent.push({method,key,url});
     const text=code===999?'broken':JSON.stringify(fixture[new URL(url).pathname]);
     setTimeout(()=>nativeResult(id,code===999?200:code,text),0);
    }
   };
  },fixtures);
  await p.goto('https://app.local/index.html');
  await p.click('#firstConnect');
  assert.equal(await p.locator('#labelQR').count(),1);
  const scan=async(labels,bad=false)=>{
   await p.evaluate(async({labels,bad})=>{
    const c=document.createElement('canvas'),g=c.getContext('2d');
    c.width=320*labels.length;c.height=300;g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
    labels.forEach((text,i)=>{
     const code=qrcode(0,'M');code.addData(text);code.make();
     const n=code.getModuleCount(),size=Math.floor(240/n);
     g.fillStyle='black';
     for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(code.isDark(y,x))g.fillRect(320*i+40+x*size,30+y*size,size,size);
     if(bad){g.fillStyle='white';g.fillRect(36,30,130,195)}
    });
    const image=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.88));
    const files=new DataTransfer();
    files.items.add(new File([image],'label.jpg',{type:image.type}));
    const el=$('#labelQR');el.files=files.files;await el.onchange();
   },{labels,bad});
  };
  const ip='192.168.1.50';
  await scan([ip]);assert.equal(await p.inputValue('#ip'),ip);
  await p.fill('#ip','192.168.1.7');
  for(const [codes,bad] of [[[ip,ip],false],[[ip,'192.168.1.9'],false],[[ip],true],[['8.8.8.8'],false]]){
   await scan(codes,bad);assert.equal(await p.inputValue('#ip'),'192.168.1.7');
  }
  assert.deepEqual(await p.evaluate(()=>sent),[]);
  const probe=async(status,net='wifi')=>{
   await p.evaluate(async([s,n])=>{code=s;network=n;await probe()},[status,net]);
   return p.locator('#connectSteps .failed').allInnerTexts();
  };
  assert.match(String(await probe(0,'offline')),/Wi-Fi/);
  assert.deepEqual(await p.evaluate(()=>sent),[]);
  for(const [code,text] of [[0,/ответ/i],[401,/вход/i],[403,/доступ/i],[999,/профил/i]]){
   const errors=await probe(code);assert.equal(errors.length,1);assert.match(errors[0],text);
  }
  assert.deepEqual(await probe(200),[]);
  assert.equal(await p.locator('#connectSteps span').count(),4);
  assert.ok(await p.evaluate(()=>sent.every(r=>r.method==='GET'&&!r.key)));
  const clock=async(date,offset,sync=true)=>{
   await p.clock.setFixedTime(new Date(date));
   return p.evaluate(([utcOffsetMin,clockSynced])=>{
    SetupTools.clock({clock_s:Math.floor(Date.now()/1000),utcOffsetMin,clockSynced});
    return $('#clockCheck').innerText;
   },[offset,sync]);
  };
  assert.match(await clock('2026-01-01T23:55:00Z',0),/60 мин/);
  assert.match(await clock('2026-03-29T00:59:00Z',60),/совпада/);
  assert.match(await clock('2026-03-29T01:01:00Z',120),/совпада/);
  assert.match(await clock('2026-03-29T01:01:00Z',60),/60 мин/);
  assert.match(await clock('2026-03-29T01:01:00Z',120,false),/синхрон/);
  await p.evaluate(()=>{
   close();db.interval=0;const device={kind:'fire',id:uid(),name:'Тест',base:'http://192.168.1.9',widgets:[]};
   db.projects.push(device);loadProject(device);
  });
  await p.waitForFunction(()=>connected&&!busy);
  const guide=(profile,version,expected=version)=>p.evaluate(async([profile,uiInstalled,uiExpected])=>{
   Object.assign(fixture['/state'],{profile,uiInstalled,uiExpected});
   await Device.read(current,request);SetupTools.act('version');return overlay.innerText;
  },[profile,version,expected]);
  for(const profile of ['FireLamp Pro','FireLamp S3','FireLamp ESP32','FireLamp Lite']){
   const old=await guide(profile,11),latest=await guide(profile,12);
   assert.match(old,/панель 11/i);assert.doesNotMatch(old,/Первый запуск/);assert.match(old,/Эффекты/);
   assert.match(latest,/панель 12/i);assert.match(latest,/Первый запуск/);assert.ok(latest.includes(profile));
   if(profile.includes('Lite')||profile.includes('ESP32'))assert.doesNotMatch(latest,/Открыть пиксельный экран/);
  }
  for(const args of [['FireLamp Pro',12,11],['FireLamp S3',13],['other',11]]){
   const text=await guide(...args);assert.match(text,/Общая справка/);assert.doesNotMatch(text,/Первый запуск/);
  }
  await p.evaluate(()=>Native.appVersion=()=>'unknown');
  assert.match(await guide('FireLamp Pro',12),/Общая справка/);
  assert.deepEqual(errors,[]);
  console.log('QR, network stages, clock across midnight and DST, offline guides OK');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
