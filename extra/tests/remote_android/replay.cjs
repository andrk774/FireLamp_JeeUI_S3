'use strict';
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 try{
  const page=await b.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7000);
  await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!=='https://app.local'){errors.push('external request');return r.abort()}
   return r.fulfill({path:path.join(process.cwd(),'assets',path.basename(u.pathname))});
  });
  await page.addInitScript(()=>{
   window.pending='';window.requests=[];
   window.Native={takeRoom(){const room=pending;pending='';return room},request(...args){requests.push(args[1])}};
  });
  await page.goto('https://app.local/index.html');
  await page.evaluate(()=>{
   db.interval=0;
   for(const [index,letter,name] of [[1,'a','Кухня'],[2,'b','Детская'],[3,'c','Детская']]){
    db.projects.push({kind:'fire',id:letter.repeat(24),base:'http://192.0.2.'+(index+150),widgets:widgets('fire'),name});
   }
   save();
  });
  const records=[];
  for(const api of [28,35]){
   const routes=JSON.parse(fs.readFileSync('routes-'+api+'.json','utf-8'));
   assert.equal(routes.length,6);
   for(let i=0;i<routes.length;i++){
    const item=routes[i];
    const response=await page.evaluate(route=>{
     window.pending=route;
     const handled=openRequestedRoom();
     return {handled,title:overlay.querySelector('h2')?.textContent,choices:overlay.querySelectorAll('[data-action^="open:"]').length,
       open:!!overlay.querySelector('[data-action="launcher:read"]'),active:current.id,requests:requests.slice(),pending};
    },item.route);
    const test=i%3;
    assert.equal(item.action,'android.intent.action.'+(i<3?'SEARCH':'VIEW'));
    assert.deepEqual(response,{handled:true,title:['Открыть «Кухня»?','Уточните комнату','Комната не найдена'][test],choices:test===1?2:0,open:test===0,active:'demo',requests:[],pending:''});
    records.push({api,action:item.action,title:response.title,matches:[1,2,0][test],requests:response.requests.length});
    await page.locator('#overlay [data-action="close"]').click();
   }
  }
  assert.deepEqual(errors,[]);
  assert.equal(records.length,12);
  console.log('APK assets in Chromium: '+records.length+' verified Intent routes, 0 automatic requests, no JS errors.');
 }finally{await b.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
