'use strict';
const {chromium}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH});
 try{
  for(const width of [320,390,1280]){
   const p=await b.newPage({viewport:{width,height:800}}),errors=[];
   p.setDefaultTimeout(3500);
   p.on('pageerror',e=>errors.push(e.message));
   p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push('Unexpected external request')});
   await p.setContent(fs.readFileSync(path.resolve(process.env.START_PAGE||'doc/START.html'),'utf8'));
   const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   for(const task of ['update','install']){
    await p.click('#'+task);
    for(const board of ['esp32S3_16MiB','esp32','esp32_lite']){
     await p.selectOption('#board',board);assert.ok((await p.innerText('#profile')).includes(board));
     for(const os of ['windows','linux']){
      await p.selectOption('#os',os);
      const commands=await p.innerText('#commands');
      assert.equal(commands.includes('littlefs-python'),task==='update');
      assert.match(commands,/usb\/start\.py/);await fit();
     }
    }
   }
   await p.click('#phone');assert.ok(await p.isHidden('#computer'));
   assert.match(await p.innerText('#mobile'),/Подключить лампу/);
   assert.deepEqual(errors,[]);await fit();await p.close();
  }
  console.log('Start guide works offline for 3 boards, update/new/phone, Windows and Linux');
 }finally{await b.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
