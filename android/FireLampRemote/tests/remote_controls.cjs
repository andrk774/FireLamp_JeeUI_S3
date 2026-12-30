'use strict';
const {chromium}=require('playwright'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {fixtures}=require('./device.cjs');
(async()=>{
 const device=JSON.parse(JSON.stringify(fixtures.fire)),state=device['/json/state'],knobs=device['/bridge/info'].controls;
 device['/state'].show12=0;
 let mode='',writes=[];
 const server=http.createServer((req,res)=>{
  let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{
   let reply=device[req.url];
   if(req.method==='POST'){
    const cmd=JSON.parse(raw);writes.push(cmd);
    if(req.url==='/json/state'){
     if(mode==='lostRestore'&&cmd.bri===128)res.statusCode=423;
     else if(mode!=='ignored')state.bri=cmd.bri;
     reply={success:true};
    }else if(req.url==='/studio'){
     const control=knobs[cmd.idx];
     if(mode==='partial'||control.value!==cmd.previous)res.statusCode=409;
     else control.value=cmd.value;
     reply={controls:knobs};
    }else res.statusCode=404;
   }
   setTimeout(()=>res.end(JSON.stringify(reply)),mode==='cancel'&&req.method==='POST'?180:0);
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:340,height:730}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
  await p.route('**/*',r=>new URL(r.request().url()).host==='app.local'?
   r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(r.request().url()))}):r.abort());
  await p.exposeFunction('loopback',async(method,url,body)=>{
   assert.equal(new URL(url).origin,base);
   const response=await fetch(url,{method,body:body||undefined});
   return [response.status,await response.text()];
  });
  await p.addInitScript(()=>{
   window.Native={request:(id,m,url,body)=>loopback(m,url,body).then(([status,text])=>nativeResult(id,status,text))};
  });
  await p.goto('https://app.local/index.html');
  const id=await p.evaluate(base=>{
   db.interval=0;
   const test={id:uid(),kind:'fire',base,name:'Модель',widgets:['bri','sx','ix'].map(widget)};
   db.projects.push(test);loadProject(test);return test.id;
  },base);
  await p.waitForFunction(()=>connected&&!busy);
  const tap=a=>p.locator('[data-action="'+a+'"]:visible').first().click();
  const setup=async()=>{
   await p.evaluate(()=>SetupTools.act('check'));
   assert.equal(await p.locator('#testDevice').count(),1);
   assert.equal(await p.locator('[data-testkey]').count(),3);
   assert.ok(await p.isDisabled('[data-action="tools:deviceTrial"]'));
  };
  await setup();await tap('tools:trial');assert.deepEqual(writes,[]);await tap('close');
  for(mode of ['ok','cancel','partial','ignored','lostRestore']){
   writes=[];await setup();await p.selectOption('#testDevice',id);
   assert.ok(await p.isDisabled('[data-action="tools:deviceTrial"]'));
   await p.check('#testConsent');await tap('tools:deviceTrial');
   if(mode==='cancel'){
    await p.waitForFunction(()=>document.querySelector('#deviceTestLog')?.textContent.includes('Яркость'));
    await tap('tools:cancelTrial');
   }
   await p.waitForSelector('#deviceTestResult');
   const msg=await p.innerText('#deviceTestResult');
   if(mode==='lostRestore'){assert.match(msg,/не подтверждён/i);assert.equal(state.bri,125)}
   else{
    assert.equal(state.bri,128);assert.deepEqual(knobs.map(x=>x.value),[4,80]);
    assert.match(msg,/восстановлены/i);
    if(mode==='ok')assert.equal(writes.length,6);
    else assert.match(msg,mode==='cancel'?/отмен/i:/останов/i);
   }
   if(mode==='partial')assert.deepEqual(writes.map(v=>v.bri??v.idx),[125,0,128]);
   if(mode==='cancel')assert.deepEqual(writes.map(v=>v.bri),[125,128]);
   assert.ok(writes.every(row=>!('on' in row)));
   await tap('close');
  }
  assert.deepEqual(errors,[]);
  console.log('Local HTTP control probe OK. Consent, readback, cancel, partial failure, ignored write and recovery failure.');
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
