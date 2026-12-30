const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:320,height:780}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.host!=='app.local')return r.abort();
   r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(url.pathname))});
  });
  await p.goto('https://app.local/index.html');
  await p.evaluate(()=>projectForm('fire'));
  assert.match(await p.locator('#lampDiscovery').textContent({timeout:3000}),/Android/);
  const results=await p.evaluate(async()=>{
   const calls=[],scans=[],stops=[],out={};
   close();
   window.Native={request(id,method,url,body,key){
    calls.push({method,url,body,key});
    setTimeout(()=>nativeResult(id,200,JSON.stringify({profile:'FireLamp Pro'})),0);
   }};
   window.LampSearch={start:id=>scans.push(id),stop:id=>stops.push(id)};
   projectForm('fire');
   const scan=()=>$('.discoverySearch').click(),count=()=>document.querySelectorAll('.discoveryLamp').length;
   out.idle=scans.length;
   $('#secret').value='test-value';
   scan();
   FireDiscovery.update(scans[0],'found',['127.0.0.1','8.8.8.8','10.0.0.2','10.0.0.2','192.168.2.8','172.32.1.1','10.0.0.1/x','<img>']);
   out.count=count();out.probes=calls.length;out.empty=$('#ip').value;
   FireDiscovery.update(scans[0],'found',['192.168.2.8']);
   out.lost=count();
   $('.discoveryLamp').click();
   await new Promise(done=>setTimeout(done,60));
   out.address=$('#ip').value;out.probe=$('#probeResult').textContent;out.calls=calls.slice();
   scan();
   FireDiscovery.update(scans[0],'found',['10.0.0.8']);
   out.stale=count();
   FireDiscovery.update(scans[1],'denied',[]);
   out.denied=$('.discoveryStatus').textContent;
   scan();FireDiscovery.update(scans[2],'done',['172.16.0.2']);
   out.done=count();
   scan();out.fresh=count();close();out.stopped=stops.includes(scans[3]);
   projectForm('legacy');out.legacy=!!$('#lampDiscovery');
   return out;
  });
  assert.equal(results.idle,0);assert.equal(results.count,2);assert.equal(results.lost,1);
  assert.equal(results.probes,0);assert.equal(results.empty,'');
  assert.equal(results.address,'192.168.2.8');assert.match(results.probe,/FireLamp Pro/);
  assert.deepEqual(results.calls,[{method:'GET',url:'http://192.168.2.8/state',body:'',key:''}]);
  assert.equal(results.stale,0);assert.match(results.denied,/доступ|разреш/i);
  assert.equal(results.done,1);assert.equal(results.fresh,0);assert.equal(results.stopped,true);
  assert.equal(results.legacy,false);assert.deepEqual(errors,[]);
  console.log('Remote discovery: manual fallback, private IPs, explicit selection, anonymous probe, stop and retry OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
