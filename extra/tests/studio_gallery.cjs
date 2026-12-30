// #238 uses the same standalone Studio on disk and on the optional sharing server.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process'),{once}=require('node:events');

module.exports=async function gallery(browser){
 const errors=[],tmp=fs.mkdtempSync(path.join(os.tmpdir(),'studio-gallery-'));
 let server;
 async function start(){
  server=spawn('python3',['-B',path.join(__dirname,'../studio_events/gallery.py'),'--db',path.join(tmp,'album.db')],{stdio:['ignore','pipe','inherit']});
  return new Promise((resolve,reject)=>{
   server.stdout.once('data',s=>resolve(new URL(String(s).trim())));
   server.once('exit',()=>reject(Error('Gallery server stopped before printing its address')));
  });
 }
 async function stop(){
  if(server?.exitCode===null&&server.signalCode===null){
   const done=once(server,'exit');server.kill();await done;
  }
 }
 async function open(url){
  const p=await browser.newPage({viewport:{width:320,height:800},hasTouch:true});
  p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));
  if(!url)await p.route('**/*',r=>{
   if(r.request().url()==='http://offline.test/')return r.fulfill({path:path.join(__dirname,'../../doc/balcony/FireLamp-Studio.html')});
   errors.push('Unexpected network access');return r.abort();
  });
  await p.goto(url?.href||'http://offline.test/');
  return p;
 }
 async function draw(p,touch=false){
  const pad=p.locator('#ink');
  await p.click('#inkClear');
  await p.click('#palette button:nth-child(2)');
  await pad.scrollIntoViewIfNeeded();
  const {x,y,width,height}=await pad.boundingBox();
  if(touch){
   const dev=await p.context().newCDPSession(p);
   for(const [type,dx] of [['touchStart',0.25],['touchMove',0.75],['touchEnd',null]])
    await dev.send('Input.dispatchTouchEvent',{type,touchPoints:dx?[{x:x+width*dx,y:y+height*.54}]:[]});
   await dev.detach();
  }else{
   await p.mouse.move(x+3,y+3);await p.mouse.down();
   await p.mouse.move(x+width-3,y+height-3);await p.mouse.up();
  }
  const raw=await p.inputValue('#args');
  assert.match(raw,touch?/^c1 .*[,/]6 .*[,/]6$/:/^c1 0,0 15,11$/);
  await p.click('#inkSave');
  return raw;
 }
 try{
  const local=await open();
  await local.selectOption('#project','238');
  assert.ok(await local.isVisible('#ink'),'Project 238 must provide a drawing surface');
  assert.ok(await local.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const first=await draw(local);
  await local.reload();await local.selectOption('#project','238');
  await local.click('#album button');
  assert.equal(await local.inputValue('#args'),first);
  await local.click('#inkSave');
  assert.equal(await local.locator('#album button').count(),1);
  assert.ok(await local.evaluate(()=>{
   const c=compile(238,'c0 0,0 1,0 15/11 14,11');
   return c.color(0,0,0)===mint&&c.color(7,19,5)===dark&&c.color(15,19,11)===mint;
  }));
  await local.close();

  const url=await start(),api=new URL('/album',url),token=new URLSearchParams(url.hash.slice(1)).get('album');
  const headers={Origin:url.origin,Authorization:'Bearer '+token};
  assert.equal((await fetch(api)).status,403);
  assert.equal((await fetch(api,{method:'POST',body:first})).status,403);
  assert.equal((await fetch(api,{method:'POST',headers:{...headers,Origin:'https://example.com'},body:first})).status,403);
  for(const bad of ['c4 0,0 16,10','c6 8,5 0,3','c3 0,0','c1 4,4 4,4','x'.repeat(400)])
   assert.equal((await fetch(api,{method:'POST',headers,body:bad})).status,400);
  const a=await open(url),b=await open(url);
  assert.equal(await a.inputValue('#project'),'238');
  assert.ok(!a.url().includes(token));
  assert.equal(await draw(a),first);
  await a.waitForSelector('#album button');
  await b.click('#albumRefresh');
  await b.waitForSelector('#album button');
  const second=await draw(b,true);
  await b.waitForSelector('#album button:nth-child(2)');
  await a.click('#inkSave');
  await a.waitForFunction(()=>document.querySelector('#albumStatus').textContent.includes('уже'));
  assert.deepEqual(await (await fetch(api,{headers})).json(),[first,second]);
  await a.reload();
  await a.waitForSelector('#album button:nth-child(2)');
  await a.close();await b.close();await stop();
  const next=await start();
  assert.notEqual(next.hash,url.hash);
  const c=await open(next);
  await c.waitForSelector('#album button:nth-child(2)');
  await c.click('#album button:first-child');
  assert.equal(await c.inputValue('#args'),second);
  assert.deepEqual(errors,[]);
  await c.close();
  console.log('Studio gallery OK: mouse, touch, offline reload, two browsers, duplicates, access checks and server restart');
 }finally{await stop();fs.rmSync(tmp,{recursive:true,force:true})}
};
