'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const {fixtures}=require('./device.cjs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:320,height:740},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(10000);
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.host!=='app.local')return r.abort();
   return r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(u.pathname))});
  });
  await p.addInitScript(f=>{
   window.Native={
    takeRoom(){const v=sessionStorage.take||'';delete sessionStorage.take;return v},
    request(id,method,url){
     if(method!=='GET')sessionStorage.wrote='yes';
     const reply=f.fire[new URL(url).pathname];
     setTimeout(()=>window.nativeResult(id,200,JSON.stringify(reply)),0);
    }
   };
  },fixtures);
  await p.goto('https://app.local/index.html');
  const action=a=>p.locator('[data-action="'+a+'"]:visible').first();
  const tap=a=>action(a).click();
  const go=a=>tap('persona:'+a);
  const online=()=>p.waitForFunction(()=>!busy&&connected);
  const clean=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  const stored=()=>p.evaluate(()=>JSON.parse(localStorage['firelamp.v1']));
  const active=()=>p.evaluate(()=>current.id);
  const lamp='a'.repeat(24),other='b'.repeat(24);
  assert.ok(await p.locator('#firstConnect').isVisible());
  assert.ok(await action('household').isVisible());
  assert.ok(await action('persona:open').isVisible());assert.ok(await clean());
  await tap('household');
  await p.click('#demoHome',{timeout:2000});
  await p.locator('[data-person="2"]').click();
  assert.equal(await p.locator('#invite').count(),0);
  await p.click('[data-room="0"] [data-op="night"]');
  await p.getByText('Проверено в демо',{exact:true}).waitFor();
  await p.click('[data-tab="people"]');
  await p.evaluate(()=>window.onAppBack());
  await p.waitForSelector('[data-room]');
  await p.evaluate(()=>window.onAppBack());
  await p.waitForSelector('#houseLink');
  assert.equal(await p.locator('#homeLayer').count(),0);
  assert.equal(await p.evaluate(()=>sessionStorage.wrote),undefined);
  await tap('close');
  await p.evaluate(([lamp,other])=>{
   db.projects.push(...[lamp,other].map((id,i)=>({id,kind:'fire',name:['Зал','Кухня'][i],base:'http://192.168.1.'+(33+i),widgets:[widget('on'),widget('bri')]})));
   db.archives=[{...defaults(),spaceId:'c'.repeat(24),spaceName:'Дача'}];
   save();
  },[lamp,other]);
  await tap('nav:projects');await tap('open:'+lamp);await online();
  await go('open');await go('add');
  assert.equal(await p.locator('[name=personaColor]').count(),8);
  await p.fill('#personaName','Аня');await p.locator('[name=personaColor][value="6"]').check();
  await p.selectOption('#personaRoom',other);await p.check('#personaSimple');await p.check('#personaPin');
  await go('save');await online();
  assert.equal(await active(),other);
  assert.ok(await p.locator('#app.simpleView').count());
  assert.ok(await clean());
  const created=await stored(),self=created.personas.items[0].id,anna=created.personas.active;
  assert.equal(created.personas.items[1].avatar,6);
  assert.equal(created.archives[0].spaceName,'Дача');
  await p.reload();await online();
  assert.match(await action('persona:open').innerText(),/Аня/);
  await go('open');await go('edit:'+self);await p.fill('#personaName','Иван');await go('save:'+self);
  assert.equal((await stored()).personas.active,anna);assert.equal(await active(),other);
  await tap('close');
  assert.match(await action('persona:switch:'+self).getAttribute('aria-label'),/Иван/);
  await go('switch:'+self);await online();
  assert.equal(await active(),lamp);assert.ok(!(await stored()).simple);
  await tap('welcome:mode');assert.ok((await stored()).simple);
  await go('switch:'+anna);await online();
  // A widget has priority over the pinned room on launch but does not replace it.
  await p.evaluate(id=>sessionStorage.take=id,lamp);await p.reload();await online();
  assert.equal(await active(),lamp);
  await go('switch:'+self);await online();assert.ok((await stored()).simple);
  await go('switch:'+anna);await online();assert.equal(await active(),other);
  await go('open');await go('add');await p.fill('#personaName','  АНЯ ');
  await go('save');assert.equal(await p.getAttribute('#personaName','aria-invalid'),'true');
  await tap('close');
  await p.evaluate(()=>Routines.act('record'));await go('switch:'+self);
  assert.equal((await stored()).personas.active,anna);
  assert.ok(await p.evaluate(()=>Routines.hasCapture()));
  await p.evaluate(()=>Routines.act('finish'));await tap('close');
  await p.evaluate(()=>{
   const saved=Storage.prototype.setItem;
   window.restore=()=>Storage.prototype.setItem=saved;
   Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')};
  });
  await go('switch:'+self);
  assert.equal(await active(),other);assert.equal(await p.evaluate(()=>db.personas.active),anna);
  await p.evaluate(()=>restore());
  await go('switch:'+self);await online();
  await p.evaluate(id=>{db.projects=db.projects.filter(p=>p.id!==id);save()},other);
  await go('switch:'+anna);assert.equal(await active(),'demo');
  assert.match(await p.innerText('#notice'),/демо/i);
  await go('open');await go('edit:'+anna);await p.fill('#personaName','<i>Ева</i>');await go('save:'+anna);
  assert.equal(await action('persona:open').locator('i').count(),0);
  assert.match(await action('persona:open').innerText(),/<i>Ева<\/i>/);
  await go('open');await go('edit:'+anna);await go('remove:'+anna);await go('erase:'+anna);await online();
  assert.equal((await stored()).personas.active,self);assert.equal(await active(),lamp);
  assert.equal((await stored()).projects.length,2);assert.equal((await stored()).archives.length,1);
  await p.evaluate(()=>Spaces.act('list'));await tap('space:confirm:'+'c'.repeat(24));await tap('space:enter');
  await tap('nav:home');assert.ok(!(await stored()).personas);
  await p.evaluate(()=>Spaces.act('list'));await tap('space:confirm:main');await tap('space:enter');
  assert.equal((await stored()).personas.items[0].name,'Иван');
  assert.equal(await active(),'demo');
  assert.equal(await p.evaluate(()=>sessionStorage.wrote),undefined);assert.deepEqual(errors,[]);
  console.log('Personal profiles OK. Colors, projects, widget priority, pin, mode, expired project, storage rollback, home isolation and read-only switching.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
