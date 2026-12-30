const {chromium}=require('playwright');
const path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
 for (const width of [320,390,1280]){
  const p=await browser.newPage({viewport:{width,height:850}}),errors=[],calls=[];
  const state={profile:'FireLamp Pro',fw:'test',studio:1,pwr:true,height:16,width:16,uptime_s:20,fps:23,clock_s:1730000000,alarm:{days:62,minute:400,duration:20,target:50,skip:false,catchUp:10,awayFrom:0,awayTo:0}};
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.route('**/*',async r=>{
    const route=new URL(r.request().url()).pathname;
    if(['/center.html','/guide.js','/center.js','/qr.js'].includes(route))return r.fulfill({path:path.resolve(__dirname,'../../data'+route)});
    if(route==='/studio')calls.push(r.request().postDataJSON());
    return r.fulfill({json:route==='/state'?state:{}});
  });
  await p.goto('http://lamp.test/center.html');
  await p.waitForFunction(()=>document.querySelector('#profile').textContent.includes('test'));
  assert.equal(await p.locator('#qr svg').count(),1);
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'Lamp-Center-'+width+'.png'),fullPage:true});
  await p.click('#next');
  await p.fill('#p0','19');await p.locator('#p0').blur();
  assert.match(await p.innerText('#conflicts'),/USB/);
  assert.match(await p.locator('#pinboard .warn').allTextContents().then(v=>v.join(' ')),/USB.*DIN/);
  await p.click('#recommend');
  await p.click('#next');await p.click('#simulate');await p.click('#cancel');
  assert.equal(calls.length,0);
  await p.click('button[value=time]');
  await p.fill('#wake','00:10');
  await p.click('#previewAlarm');assert.equal((await p.innerText('#times')).split('\n').length,10);
  await p.click('#saveAlarm');
  await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('переданы'));
  assert.equal(calls.length,2);assert.equal(calls[1].minute,1430);assert.equal(calls[1].days,31);
  await p.fill('#target','70');state.alarm.target=66;
  await p.click('#saveAlarm');
  await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('другом устройстве'));
  assert.equal(calls.length,2);
  for(const id of ['setup','time','monitor','maintenance','safety']){
    await p.click('button[value='+id+']');assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id+' overflow '+width);
  }
  assert.deepEqual(await p.evaluate(()=>{
    const v=cleanBackup({files:{'/eff/test.json':{profiles:[{label:'Not public',ctrls:{speed:3,token:123}}]}}});
    return JSON.parse(v.files['/eff/test.json']).profiles[0];
  }),{label:'Preset 1',ctrls:{speed:3}});
  assert(await p.evaluate(()=>{try{cleanBackup({scope:'full',files:{}});return false}catch{return true}}));
  assert(await p.evaluate(()=>{const a=new Uint8Array(300);a[0]=233;a[1]=1;a[12]=9;a.set([50,84,205,171],32);if(checkImage(a,true)!==4194304-300)return false;try{checkImage(a,false);return false}catch{return true}}));
  state.alarm.revision=7;state.modules={canvas:{started:true,heapDelta:52}};state.frameP95Us=12475;state.frameSamples=27;state.frameEffect=37;
  state.uiMatch=false;state.uiInstalled='4.3';state.uiExpected='4.4';state.taskStacks={ui:1174};
  await p.reload();await p.waitForFunction(()=>document.querySelector('#profile').textContent.includes('test'));
  assert.match(await p.textContent('#stats'),/canvas.*52/);
  assert.match(await p.textContent('#effects'),/№ 37.*27 кадров/);
  assert.match(await p.textContent('#stats'),/ui.*1174 Б/);
  assert.match(await p.textContent('#uiMismatch'),/4.3.*4.4/);
  await p.fill('#search','каталог');
  assert.equal(await p.locator('#matches a').first().getAttribute('href'),'/pro.html?focus=fx');
  await p.fill('#search','');await p.click('button[value=time]');await p.fill('#target','70');
  await p.click('#saveAlarm');await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('переданы'));
  assert.equal(calls.length,3);assert.equal(calls[2].op,'schedule');assert.equal(calls[2].revision,7);assert.equal(calls[2].target,70);
  if(width===320){
    await p.evaluate(()=>document.querySelectorAll('button,h2,label').forEach(el=>el.prepend('Zeitumstellungsbenachrichtigungseinstellungen und zusätzliche Geräteinformationen ')));
    for(const id of ['setup','time','monitor','maintenance','safety']){
      await p.evaluate(id=>section(id),id);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Long translation overflow '+id);
    }
  }
  assert.deepEqual(errors,[]);await p.close();
 }
 console.log('Control center: three screen sizes, wizard, schedule, concurrent edits, anonymization and chip mismatch OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
