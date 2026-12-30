const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('path');
const src=path.resolve(__dirname,'../../data/ir.js');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:360,height:800}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(8000);
 await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<div id="a"></div><div id="b"></div>'}));
 await page.goto('https://lamp.local/test');
 await page.addScriptTag({path:src});
 await page.evaluate(()=>{
  const config={layout:[17,24,44],keys:[],version:3,seq:0,learnedSeq:0,session:0,online:true,armed:false};
  window.accept=h=>{
   if(!config.armed)throw Error('not armed');
   Object.assign(config,{learnedSeq:++config.seq,learnedHex:h,learnedType:1,learnedSession:config.session,armed:false});
  };
  window.calls=[];window.c=config;
  const io=async(url,body)=>{
   if(body){
    calls.push(body);
    if(body.learn===true){
     if(config.armed)throw Error('HTTP 409');
     config.armed=true;
     return {seq:config.learnedSeq,session:++config.session};
    }
    if(body.learn===false){
     if(body.session!==config.session)throw Error('foreign cancel');
     config.armed=false;return {};
    }
    throw Error('unexpected write');
   }
   return {...structuredClone(config),us:[9000,4500],protocol:1,hex:'BA45FF00'};
  };
  for(const id of ['a','b'])Handsets.mount(document.getElementById(id),{io,key:id,exit:()=>{}});
 });
 const L=(id,which='a')=>page.locator('#'+which).locator('#'+id);
 const wait=async(n)=>page.waitForFunction(i=>c.armed&&c.session===i,n);
 // The guided path enforces two matching signals even when the expert option is off.
 await L('irCoachStart').click();
 assert.equal(await L('verify').isChecked(),false);
 await L('irCoachLearn').click();await wait(1);
 const ring=L('grid').locator('.learning');
 await ring.waitFor();
 assert.ok(await ring.evaluate(b=>parseFloat(b.style.getPropertyValue('--sweep'))>0));
 await L('learn','b').click();await L('msg','b').filter({hasText:'409'}).waitFor();
 await page.evaluate(()=>accept('BA45FF00'));await wait(2);
 await page.evaluate(()=>accept('B946FF00'));await L('msg').filter({hasText:'отличается'}).waitFor();
 assert.equal(await L('grid').locator('.bound').count(),0);
 assert.ok(await L('irCoachSave').isDisabled());
 await L('irCoachStart').click();
 await L('verify').check();await L('learn').click();await wait(3);
 await page.evaluate(()=>accept('BA45FF00'));await wait(4);
 await page.evaluate(()=>accept('BA45FF00'));await L('grid').locator('.bound').waitFor();
 const count=await page.evaluate(()=>calls.length);
 await L('steps').locator('select').first().selectOption('2');
 await L('steps').locator('select').nth(1).selectOption('12');
 await L('virtualOn').uncheck();await L('preview').click();
 assert.match(await L('previewOut').textContent(),/Включить.+Красный/);
 assert.equal(await page.evaluate(()=>calls.length),count);
 await L('batch').click();await wait(5);await L('cancel').click();
 await page.waitForFunction(()=>!c.armed);
 assert.equal(await ring.count(),0);
 assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{learn:false,session:5});
 await page.locator('#a summary').filter({hasText:'Приём сигнала'}).click();
 await L('trace').click();
 assert.deepEqual(JSON.parse(await L('raw').inputValue()).us,[9000,4500]);
 await L('hex').fill('BA45FF00');await L('reverse').click();assert.equal(await L('hex').inputValue(),'00FFA25D');
 await page.evaluate(()=>{
  const el=document.createElement('div');el.id='demo';document.body.append(el);
  Handsets.mount(el,{exit:()=>{}});
 });
 await L('verify','demo').check();await L('batch','demo').click();
 assert.equal(await L('grid','demo').locator('.bound').count(),17);
 await L('undo','demo').click();assert.equal(await L('grid','demo').locator('.bound').count(),0);
 assert.deepEqual(errors,[]);
 console.log('Learning ownership, mismatch, verification, dry run, raw trace, cancel, 17-key batch OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
