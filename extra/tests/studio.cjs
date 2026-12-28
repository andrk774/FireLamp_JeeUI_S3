const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  const p=await browser.newPage({viewport:{width:320,height:750}});
  await p.route('**/*',r=>r.fulfill({path:path.join(__dirname,'../pixel_studio.html'),contentType:'text/html'}));
  await p.goto('https://studio.test/');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
  const upload=async(name,buffer)=>{
   await p.setInputFiles('#upload',{name,mimeType:name.endsWith('.gif')?'image/gif':'application/octet-stream',buffer});
   await p.waitForFunction(()=>!document.querySelector('#upload').disabled);
  };
  await p.fill('#fps','10');
  const gif=Buffer.from('R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH5BAAKAAAALAAAAAACAAIAAAgGAAEIBBAQACH5BAEUAAEALAAAAAACAAIAgQAA/wAAAAAAAAAAAAgGAAEIBBAQADs=','base64');
  await upload('test.gif',gif);
  assert.equal(await p.textContent('#status'),'');
  for(const mode of ['565','332']){
   await p.selectOption('#mode',mode);
   const bytes=await p.evaluate(()=>Array.from(encode()));
   assert.deepEqual(bytes.slice(0,3),[16,16,3]);
   assert.deepEqual(bytes.slice(3,5),mode==='565'?[248,0]:[224,224]);
   assert.deepEqual(bytes.slice(-2),mode==='565'?[0,31]:[3,3]);
   await upload('test.'+mode,Buffer.from(bytes));
   assert.deepEqual(await p.evaluate(()=>Array.from(encode())),bytes);
  }
  await upload('broken.332',Buffer.from([1,1,5,0]));
  assert((await p.textContent('#status')).length);
  await p.check('#limit');await upload('test.gif',gif);
  assert(await p.evaluate(()=>frames.every((f,i)=>f.data.every((v,k)=>Math.abs(v-frames[(i+1)%frames.length].data[k])<=32))));
  await p.click('canvas');await p.click('#copy');
  assert.equal(await p.evaluate(()=>encode()[2]),4);
  await p.click('#remove');assert.equal(await p.evaluate(()=>encode()[2]),3);
  console.log('Studio GIF, RGB565/332, limit, invalid clip, draw and edit OK');
 }finally{await browser.close()}
})();
