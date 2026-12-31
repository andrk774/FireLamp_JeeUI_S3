const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('path');
const {fixtures}=require('./device.cjs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:320,height:760},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(7000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.host!=='app.local')return r.abort();
   r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(url.pathname))});
  });
  await p.addInitScript(f=>{
   window.tile=['',''];
   window.Native={
    hasSecret:()=>false,saveSecret:()=>true,
    pastedAddress:()=>'http://192.168.1.52:80',
    toastDuration:()=>10000,
    tileProject:()=>window.tile[0],
    configureTile:(id,base)=>{window.tile=[id,base];return true},
    request(id,method,url,body,key){
     window.recent=[method,url,body,key];
     const pathname=new URL(url).pathname;
     const value=method==='POST'?{success:true}:f.fire[pathname];
     if(method==='POST'){
      if(window.fail)window.offline=true;
      else f.fire[pathname].on=JSON.parse(body).on;
     }
     const status=window.denied?423:window.offline&&method==='GET'?0:200;
     setTimeout(()=>window.nativeResult(id,status,status?JSON.stringify(value):'secret-token'),0);
    }
   };
  },fixtures);
  await p.goto('https://app.local/index.html');
  const tap=async a=>p.locator((await p.isVisible("#overlay")?"#overlay ":"#app ")+"[data-action='"+a+"']").first().click();
  const noOverflow=()=>p.evaluate(()=>[document.documentElement,...document.querySelectorAll('section')].every(e=>e.scrollWidth<=e.clientWidth));
  const active=()=>p.evaluate(()=>document.activeElement.id||document.activeElement.dataset.action);
  await tap('toggle:0');assert.match(await p.innerText('#notice'),/только экран телефона/);await tap('toggle:0');
  await tap('level');await p.fill('#level','37');await tap('setLevel');
  assert.equal(await p.inputValue('.slider input'),'94');
  await p.locator('[data-action="level"]').focus();await p.keyboard.press('Enter');
  await p.check('#snap');await tap('unit');
  assert.equal(await active(),'level');
  await p.keyboard.press('Tab');
  assert.ok(await p.locator('.slider input').evaluate(el=>document.activeElement===el));
  assert.equal(await p.innerText('.level'),'94');
  await p.fill('.slider input','160');assert.equal(await p.inputValue('.slider input'),'153');
  await tap('level');await p.fill('#level','121');await tap('setLevel');
  assert.equal(await p.inputValue('.slider input'),'121');
  await tap('level');await tap('unit');assert.equal(await p.inputValue('.slider input'),'121');
  assert.match(await p.locator('.swatches button').first().getAttribute('aria-label'),/Красный, насыщенность [0-9]+%/);
  await p.locator('[data-action="searchMenu"]').focus();await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');assert.equal(await active(),'searchMenu');
  await tap('searchMenu');
  for(const [word,title] of Object.entries({погасить:'Таймер сна',ярче:'Яркость',лампа:'Мои проекты',камера:'Телевизор',провод:'Схемы подключения',пульт:'ИК-пульты',шторка:'Плитка Android',радио:'Радио',история:'Журнал сеанса',окно:'Гирлянда',out:'Обозначения контактов',подпись:'Обновление APK'})){
   await p.fill('#menuQuery',word);
   assert.ok((await p.innerText('#matches')).includes(title),word);
  }
  await p.fill('#menuQuery','ярче');await tap('jump:1');
  assert.ok(await p.evaluate(()=>{const b=document.querySelector('.slider.found').getBoundingClientRect();return b.top>40&&b.bottom<innerHeight-60}));
  await tap('searchMenu');
  await p.fill('#menuQuery','погасить');await tap('jump:4');await p.locator('#minutes').waitFor();await tap('close');
  await tap('nav:settings');await tap('layout');
  await p.uncheck('[data-tab=tv]');await p.check('#tall');await tap('saveLayout');
  assert.equal(await p.locator('nav [data-action="nav:tv"]').count(),0);
  await tap('layout');assert.equal(await p.locator('#overlay.expanded').count(),1);
  await p.check('[data-tab=tv]');await p.uncheck('#tall');await tap('saveLayout');
  await tap('helpIndex');await tap('profiles');await p.check('[data-tier="1"]');
  assert.equal(await p.locator('#buildOptions b').count(),3);
  await p.check('[data-tier="3"]');assert.equal(await p.locator('#buildOptions b').count(),1);assert.ok(await noOverflow());
  await tap('close');await tap('helpIndex');await tap('manual');await tap('diagnose');await tap('diagnose:wifi');
  assert.match(await p.innerText('#overlay'),/Оставаться в этой сети/);
  await tap('diagnose:restart');await tap('diagnose:address');await tap('diagnose:edit');
  assert.match(await p.innerText('#overlay'),/Исправьте адрес/);await tap('close');
  await tap('helpIndex');await tap('pinNames');assert.match(await p.innerText('#overlay'),/S и OUT/);
  await tap('wiring');await p.selectOption('#cable','#61dd99');
  assert.match(await p.getAttribute('.wire[aria-pressed=true] i','style'),/97, 221, 153/);
  await tap('close');await tap('wiring');assert.equal(await p.inputValue('#cable'),'#61dd99');
  await p.selectOption('#cable','');
  for(const [board,n] of [['s3','7'],['classic','27']]){
   await p.selectOption('#wireBoard',board);await p.selectOption('#wirePart','hx1838');
   assert.match(await p.innerText('#wirePair'),new RegExp('GPIO '+n+' ↔ S'));
   await tap('wire:0');assert.match(await p.innerText('#wirePair'),/3V3 ↔/);
   assert.equal(await p.locator('.wire[aria-pressed=true]').count(),1);
   const modules=await p.locator('#wirePart option').evaluateAll(opts=>opts.map(o=>o.value));
   assert.ok(modules.length>=23);
   for(const module of modules){
    await p.selectOption('#wirePart',module);
    assert.ok(await noOverflow(),module);
    assert.ok(await p.locator('.wire').count()>0);
   }
  }
  await tap('close');await tap('nav:home');
  await tap('edit');await tap('up:1');await tap('widget:0');await p.fill('#title','Теплее');await tap('saveWidget');
  await tap('add');await tap('pin:switch');await tap('saveWidget');await tap('edit');
  await tap('edit');await tap('widget:5');await tap('duplicateWidget');
  assert.equal(await p.inputValue('#channel'),'');await p.fill('#channel','0');await tap('saveWidget');
  assert.equal(await active(),'channel');await p.fill('#channel','1');await tap('saveWidget');await tap('edit');
  await tap('copyDemo');
  assert.equal(await p.locator('[data-action^="clone:"]').count(),2);
  await tap('clone:fire');
  const permissions=p.locator('details').filter({hasText:'Сеть без интернета и разрешения'});
  await permissions.locator('summary').click();assert.match(await permissions.innerText(),/При отказе от камеры/);
  await tap('pasteIp');assert.equal(await p.inputValue('#ip'),'http://192.168.1.52:80');
  await tap('octets');await p.fill('#part3','256');await tap('applyIp');
  assert.equal(await active(),'part3');assert.equal(await p.getAttribute('#part3','aria-invalid'),'true');
  assert.ok(await noOverflow(),'address parts');
  await p.fill('#part3','4');await tap('applyIp');
  assert.equal(await p.inputValue('#ip'),'http://192.168.4.52:80');
  await p.fill('#ip','192.168.1.52');await p.fill('#secret','my-sample');await tap('probe');
  await p.waitForFunction(()=>document.querySelector('#probeResult').innerText.includes('FireLamp Pro'));
  assert.deepEqual(await p.evaluate(()=>recent),['GET','http://192.168.1.52/state','','']);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['firelamp.v1']).projects.length),1);
  await tap('saveProject');
  await p.waitForSelector('.online:not([disabled])');
  const project=await p.evaluate(()=>JSON.parse(localStorage['firelamp.v1']).projects[1]);
  assert.equal(project.widgets[0].title,'Теплее');
  assert.equal(project.widgets[1].key,'on');
  assert.equal(project.widgets.length,5);
  await tap('nav:projects');await tap('route');await tap('earlier:1');await tap('nav:projects');
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['firelamp.v1']).projects[0].id),project.id);
  await tap('cfg:'+project.id);await tap('copyPanel:'+project.id);
  assert.equal(await p.inputValue('#secret'),'');assert.equal(await p.inputValue('#ip'),'');
  assert.match(await p.innerText('#overlay'),/Теплее/);
  await tap('pasteIp');await tap('saveProject');
  assert.equal(await p.locator('#sameAddress button').count(),1);
  await p.locator('#sameAddress button').click();
  await p.waitForSelector('.online:not([disabled])');
  await p.evaluate(()=>localStorage.setItem('pocket.1.demo.album16x16','["sample"]'));
  await tap('nav:settings');await tap('helpIndex');await tap('upgradeHelp');await tap('cleanupHelp');
  assert.match(await p.innerText('#overlay'),/Созданных проектов · 1. Непустых альбомов · 1/);
  await tap('close');await tap('tileSettings');await tap('tile:'+project.id);
  assert.deepEqual(await p.evaluate(()=>tile),[project.id,'http://192.168.1.52']);
  await tap('close');await tap('cfg:'+project.id);await tap('remove:'+project.id);
  assert.match(await p.innerText('#overlay'),/без привязки/);
  await tap('tileSettings');
  await tap('tile:off');assert.deepEqual(await p.evaluate(()=>tile),['','']);await tap('close');
  await tap('nav:home');await tap('toggle:1');await p.waitForSelector('.online:not([disabled])');
  await p.evaluate(()=>window.fail=true);await tap('toggle:1');await p.waitForSelector('.alert');await tap('history');
  await p.evaluate(async()=>{
   const old=Native.request;
   try{
    Native.request=id=>nativeResult(id,409,'sample');
    await panelRequest(current,'/api/ir',{learn:true}).catch(()=>{});
    Native.request=id=>nativeResult(id,200,'{"result":"secret"}');
    await panelRequest(current,'/studio',{op:'ticker',pixels:'secret'});
    await panelRequest(current,'/radio',{url:'http://192.168.0.5/secret'});
    await panelRequest(current,'/studio',{op:'live',rgb:'secret'});
   }finally{Native.request=old}
  });
  await tap('history');
  const log=await p.innerText('.history');
  assert.match(log,/Обучение ИК/);assert.match(log,/HTTP 409/);
  assert.match(log,/Радио на лампе/);assert.match(log,/Бегущая строка/);
  assert.doesNotMatch(log,/Пиксельный экран/);
  assert.match(log,/Изменение подтверждено/);assert.match(log,/Команда принята, проверка не удалась/);
  assert.doesNotMatch(log,/secret|sample|192\.168/);
  await tap('clearLog');assert.equal(await p.locator('.history').count(),0);
  await tap('close');await tap('diagnose');await tap('diagnose:restart');
  await tap('diagnose:browse');await tap('diagnose:password');await tap('diagnose:details');await tap('history');await tap('close');
  await p.evaluate(()=>{window.denied=true;window.offline=false});await tap('refresh');
  await p.waitForFunction(()=>document.querySelector('.alert')?.innerText.includes('HTTP 423'));
  assert.match(await p.innerText('.alert'),/режим защиты/);
  await p.evaluate(()=>window.denied=false);await tap('diagnose');await tap('recheck');await p.waitForSelector('.online:not([disabled])');
  assert.deepEqual(errors,[]);
  console.log('Mobile UI OK. Search, offline guide, diagnostics, 46 diagrams, wire colors, address entry, focus, demo transfer, duplicate detection, tile selection, outage after write.');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
