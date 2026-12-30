/* The optional arguments are extracted APK assets/ folders in release order.
   A single browser profile retains the real project bindings between launches. */
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const path=require('node:path');
const routes=JSON.parse(execFileSync('python3',['-B',path.join(__dirname,'remote_intent_test.py')]));
const current=path.resolve(__dirname,'../../android/FireLampRemote/app/src/main/assets');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  const p=await browser.newPage({viewport:{width:480,height:945}});
  const errors=[];
  p.setDefaultTimeout(5000);
  p.on('pageerror',err=>errors.push(err.message));
  let assets;
  await p.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.host!=='app.local')return r.abort();
   return r.fulfill({path:path.join(assets,path.basename(url.pathname))});
  });
  let first=true,baseline;
  const folders=[...process.argv.slice(2),current];
  for(assets of folders){
   await p.goto('http://app.local/index.html');
   if(first){
    first=false;
    await p.evaluate(()=>{
     act('nav:settings');act('interval');act('poll:30');
     act('cfg:demo');document.querySelector('#name').value='UpgradeDemo';act('saveProject');
     act('edit');act('widget:1');document.querySelector('#title').value='UpgradeLevel';act('saveWidget');act('edit');
    });
   }
   const view=await p.evaluate(()=>({name:current.name,id:current.id,interval:db.interval,
    controls:current.widgets.map(w=>[w.key,w.type,w.title])}));
   if(!baseline)baseline=view;
   assert.equal(view.name,'UpgradeDemo');assert.equal(view.interval,30);
   assert.equal(view.controls[1][2],'UpgradeLevel');
   assert.deepEqual(view,baseline);
   console.log('Demo controls and polling retained in',path.basename(path.dirname(assets)));
  }
  const result=await p.evaluate(queries=>{
   const room=(c,n)=>({id:c.repeat(24),kind:'fire',name:'First',base:'http://192.168.2.'+n,widgets:[]});
   let pending='',requests=0;
   window.Native={takeRoom(){const value=pending;pending='';return value},request(){requests++}};
   function dispatch(query){
    close();pending=query;
    const opened=openRequestedRoom();
    return [opened,overlay.innerText,overlay.querySelectorAll('[data-action^="open:"]').length];
   }
   db.projects.push(room('b',20));
   const one=dispatch(queries[0]);
   db.projects.push(room('c',21));
   const two=dispatch(queries[1]),missing=dispatch(queries[2]);
   return {one,two,missing,requests,active:current.id};
  },routes);
  assert.ok(result.one[0]&&result.two[0]&&result.missing[0]);
  assert.match(result.one[1],/Открыть «First»/);
  assert.match(result.two[1],/Уточните комнату/);
  assert.equal(result.two[2],2);
  assert.match(result.missing[1],/Комната не найдена/);
  assert.equal(result.missing[2],0);
  assert.equal(result.requests,0);assert.equal(result.active,'demo');
  assert.deepEqual(errors,[]);
  console.log('RoomWidget and Remote handled one, two and zero matches without network commands');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
