'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:360,height:780}}),errors=[];
  p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.host!=='app.local')return r.abort();
   return r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(u.pathname))});
  });
  const open=async()=>{
   await p.goto('https://app.local/index.html');
   await p.evaluate(()=>{
    openWorkshop(current);
    window.field=id=>document.querySelector('#workshop-host').shadowRoot.getElementById(id);
    [...field('tabs').children].find(el=>el.textContent==='Кадры').click();
    field('sheet').closest('details').open=true;
   });
  };
  const count=()=>p.evaluate(()=>field('frames').children.length);
  const saved=n=>p.waitForFunction(n=>field('storedPhoto').options.length===n&&!field('storedPhoto').disabled,n);
  const value=id=>p.evaluate(k=>field(k).value,id);
  const click=id=>p.locator('#workshop-host #'+id).click();
  await open();
  assert.equal(await p.locator('#savePhoto').count(),1);
  const binary=await p.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=120;canvas.height=60;
   const g=canvas.getContext('2d');
   g.fillStyle='red';g.fillRect(0,0,120,60);g.fillStyle='blue';g.fillRect(60,0,60,60);
   return canvas.toDataURL('image/png').split(',')[1];
  });
  await p.locator('#sheet').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(binary,'base64')});
  await p.waitForFunction(()=>field('frames').children.length===2);
  await p.fill('#cropLeft','50');await click('reframe');
  await p.waitForFunction(()=>field('frames').children.length===3);
  const pixel=()=>p.evaluate(()=>Array.from(field('rounded').getContext('2d').getImageData(0,0,1,1).data));
  assert.deepEqual(await pixel(),[0,0,255,255]);
  await click('savePhoto');await saved(1);
  await open();await saved(1);await click('loadPhoto');
  await p.waitForFunction(()=>field('cropLeft').value==='50');
  assert.equal(await count(),1);
  await p.fill('#cropLeft','25');await click('cancelCrop');assert.equal(await value('cropLeft'),'50');
  assert.equal(await count(),1);
  await click('fullPhoto');await p.uncheck('#letterbox');await click('reframe');
  await p.waitForFunction(()=>field('frames').children.length===2);
  assert.deepEqual(await pixel(),[255,0,0,255]);
  await click('undoFrame');assert.equal(await count(),1);
  await click('deletePhoto');await click('keepPhoto');await saved(1);
  await click('deletePhoto');await click('confirmDeletePhoto');
  await p.waitForFunction(()=>field('storedPhoto').options.length===0);
  assert.equal(await p.isDisabled('#reframe'),true);
  const records=await p.evaluate(()=>new Promise((resolve,reject)=>{
   const r=indexedDB.open('FireLampPhotos');
   r.onsuccess=()=>{const tx=r.result.transaction(['originals','settings']);
    const a=tx.objectStore('originals').count(),b=tx.objectStore('settings').count();
    tx.oncomplete=()=>{r.result.close();resolve([a.result,b.result])};
   };
   r.onerror=reject;
  }));
  assert.deepEqual(records,[0,0]);assert.deepEqual(errors,[]);
  console.log('Original photo and crop preserved independently across restart. Cancel, undo and explicit removal OK.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
