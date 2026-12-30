'use strict';
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(root,'src',f),'utf8');
const page=read('repair_page.hpp').split('R"FL(')[1].split(')FL"')[0];
const readRevision=()=>fs.readFileSync(path.join(root,'data/ui-version.txt'),'utf8');
const names=[...read('panel_transfer.hpp').matchAll(/^    "([^"]+)",/gm)].map(m=>m[1]);
assert.equal(page.match(/const names='([^']+)'/)[1],names.join(' '));
assert.ok(read('main.cpp').indexOf('owner::begin();')<read('main.cpp').indexOf('panel::routes();'));

(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await b.newPage({viewport:{width:320,height:620}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',dialog=>dialog.accept());
  p.setDefaultTimeout(5000);
  await p.addInitScript(()=>{
   let response;
   window.sent=[];
   const port={open:async()=>{},close:async()=>{},
    writable:{getWriter:()=>({write:async data=>{
     const line=new TextDecoder().decode(data);
     if(line.length>383)throw Error('line too long');
     const json=JSON.parse(line);
     window.sent.push(json);
     const code=window.retry&&json.fl==='ui-file'&&json.reuse===true&&json.i<3?'SKIP':'OK';
     response=new TextEncoder().encode('FLUI '+json.id+' '+code+'\r\n');
    },releaseLock(){}})},
    readable:{getReader:()=>({read:async()=>({value:response,done:false}),cancel:async()=>{},releaseLock(){}})}};
   Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>port}});
  });
  await p.route('http://127.0.0.1/repair',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:page}));
  await p.goto('http://127.0.0.1/repair');
  await p.click('#send');
  await p.getByText(/Выберите весь комплект/).waitFor();
  assert.equal(await p.evaluate(()=>sent.length),0);
  const real=process.env.UI_DIR;
  if(real){
   await p.setInputFiles('#files',names.map(f=>path.resolve(real,f)));
  }else{
   const files=names.map(name=>({name,mimeType:'application/octet-stream',buffer:
    name==='ui-version.txt'?Buffer.from(readRevision()):Buffer.concat([Buffer.from([31,139]),Buffer.alloc(212)])}));
   await p.setInputFiles('#files',files);
  }
  await p.click('#send');
  await p.getByText(/Выбор сохранён/).waitFor({timeout:25000});
  const records=await p.evaluate(()=>sent);
  assert.equal(records[0].fl,'ui-arm');
  assert.equal(records[1].fl,'ui-start');
  assert.equal(records.at(-1).fl,'ui-commit');
  for(const [i,name] of names.entries()){
   const file=records.find(r=>r.fl==='ui-file'&&r.i===i);
   const bytes=Buffer.concat(records.filter(r=>r.fl==='ui-data'&&r.i===i).map(r=>Buffer.from(r.data,'hex')));
   assert.equal(file.size,bytes.length);
   assert.equal(file.hash,bytes.reduce((v,d)=>Math.imul(v^d,16777619)>>>0,2166136261));
   if(real)assert.deepEqual(bytes,fs.readFileSync(path.join(real,name)));
  }
  await p.evaluate(()=>{window.sent=[];window.retry=true;document.querySelector('#message').textContent=''});
  await p.click('#send');
  await p.getByText(/Выбор сохранён/).waitFor({timeout:25000});
  const retry=await p.evaluate(()=>sent);
  assert.ok(retry.every(r=>r.fl!=='ui-data'||r.i>=3));
  assert.equal(retry.filter(r=>r.fl==='ui-file').length,names.length);
  assert.equal(retry.at(-1).fl,'ui-commit');
  assert.equal(await p.locator('#progress').evaluate(p=>p.value===p.max),true);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('Offline repair page, mock serial:',names.length,'files,',records.length,'requests');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
