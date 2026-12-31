'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const {fixtures}=require('./device.cjs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:340,height:810},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(10000);
  await p.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.host!=='app.local')return r.abort();
   return r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(url.pathname))});
  });
  await p.addInitScript(f=>{
   const id=n=>String(n).repeat(24);
   if(!localStorage['firelamp.v1']){
    const projects=Array.from({length:4},(_,i)=>({
     id:id(i+1),kind:'fire',name:['Кухня','Окно','Балкон','Окно 2'][i],
     floor:i>=2?'2':'1',tags:i?'окна'.split(','):['кухня'],
     base:'http://192.168.4.'+[21,22,23,'22:80'][i],offset:i===0?5:0,
     widgets:[{title:'Тепло',key:'bri',min:0,max:255,type:'slider'}]
    }));
    projects.push({id:'demo',kind:'demo',widgets:[],name:'Демо'});
    localStorage['firelamp.v1']=JSON.stringify({active:id(1),projects,interval:0});
   }
   window.links=[{slot:8,project:id(1)},{slot:11,project:id(3)}];
   window.writes=[];window.states={};window.requested=sessionStorage.booted?'':id(2);sessionStorage.booted='yes';
   for(const i of [21,22,23]){
    const data=JSON.parse(JSON.stringify(f.fire));
    data['/json/state'].bri=i===21?200:100;data['/json/state'].on=i!==22;
    if(i===22)data['/state'].profile='FireLamp Lite';
    window.states[i]=data;
   }
   window.statusEvents=[];
   window.Native={
    widgetStatus:(...args)=>statusEvents.push(args),
    reportRoom:(...args)=>statusEvents.push(args),
    brightnessKeys:value=>window.hardware=value,lockEditor:value=>window.locked=value,pulse:i=>window.pulse=i,
    roomWidgets:()=>JSON.stringify(links),linkWidget:(n,key)=>{links.find(w=>w.slot===n).project=key;return true},
    pinRoom:(id,title)=>{window.pinned=[id,title];return true},takeRoom:()=>{const id=requested;window.requested='';return id},
    forgetRoom:key=>window.forgotten=key,hasSecret:()=>false,webVersion:()=>'test-build',
    printPanel:text=>window.paperText=text,
    request(id,method,url,body){
     const u=new URL(url),ip=+u.hostname.split('.').pop(),s=states[ip],state=s['/json/state'];
     let status=ip===window.offline?0:200,out=s[u.pathname];
     if(method==='POST'){
      const values=JSON.parse(body);writes.push({ip,values});
      if(ip===window.refuse)status=423;
      if(status===200){
       for(const key of ['on','bri','nl'])if(key in values&&!(key==='bri'&&window.ignoreLevel))state[key]=values[key];
       if(values.op==='show'){s['/state'].show12=7;s['/state'].showRGB=parseInt(values.color,16)}
      }
      if(values.op==='set'){
       const info=s['/bridge/info'],c=info.controls[values.idx];
       if(!c||values.id!==info.effect||c.value!==values.previous)status=409;
       if(status===200)c.value=values.value;
       out={controls:info.controls};
      }else out={success:true};
     }
     setTimeout(()=>window.nativeResult(id,status,JSON.stringify(out||{})),0);
    }
   };
  },fixtures);
  await p.goto('https://app.local/index.html');
  const id=n=>String(n).repeat(24);
  const wait=selector=>p.waitForSelector(selector,{state:'attached'});
  const tap=async key=>{
   const ok=await p.evaluate(key=>{
    const root=document.querySelector('#overlay').hidden?'#app':'#overlay';
    const el=document.querySelector(root+' [data-action="'+key+'"]');
    if(!el||el.disabled)return false;
    el.click();return true;
   },key);
   assert.ok(ok,'missing action '+key+' '+errors.join(' '));
  };
  const g=k=>tap('group:'+k);
  const fill=(s,v)=>p.fill(s,String(v));
  const choose=(s,v)=>p.selectOption(s,v);
  const put=(s,checked=true)=>p.locator(s).evaluate((el,c)=>{if(el.checked!==c)el.click()},checked);
  const send=async()=>{await g('review');await g('send');await wait('#groupPanel [data-action="group:back"]')};
  const read=async()=>{await g('scan');await wait('#groupOp')};
  const shot=async label=>{
   if(!process.env.FIRELAMP_MOBILE_SHOTS)return;
   await p.evaluate(()=>{document.getElementById('notice').hidden=true});
   await p.screenshot({path:path.join(__dirname,'../images/v1.6/mobile-'+label+'.png')});
  };
  const on=()=>wait('.online:not([disabled])');
  const names=()=>p.evaluate(()=>JSON.parse(localStorage['firelamp.v1']).projects.map(p=>p.name));
  const recorded=()=>p.evaluate(()=>writes.slice().sort((a,b)=>a.ip-b.ip));
  await on();assert.equal(await p.innerText('h1'),'Окно');
  // A switch-on with a ceiling changes brightness too. A restore still respects the
  // active ceiling until the user explicitly raises it.
  await tap('nav:projects');await tap('groups');await choose('#filterFloor','1');await g('include');
  await read();await choose('#groupOp','on');await fill('#ceiling',5);await send();
  assert.deepEqual((await recorded()).map(x=>x.values.bri),[12,12]);
  assert.deepEqual(await p.evaluate(()=>db.brightnessSnapshot?.map(x=>x.bri)),[200,100]);
  assert.deepEqual(await p.evaluate(()=>statusEvents.slice(-2).map(x=>x[4])),[15,15]);
  await g('undo');await wait('#groupOp');
  assert.equal(await p.inputValue('#ceiling'),'5');
  await fill('#ceiling',100);await send();
  assert.deepEqual(await p.evaluate(()=>[21,22].map(i=>states[i]['/json/state'].bri)),[200,100]);
  await g('back');await choose('#filterFloor','');await g('include');await read();
  assert.match(await p.innerText('#groupPanel'),/Включено · 3 из 3/);
  assert.match(await p.innerText('#groupPanel'),/Повтор адреса/);
  assert.equal(await p.getAttribute('#minimum','max'),'3');
  await g('back');await g('clear');await choose('#filterFloor','1');await g('include');
  await read();await choose('#groupOp','copy');
  const properties=()=>p.locator('#property option').evaluateAll(opts=>opts.map(o=>o.value));
  assert.deepEqual(await properties(),['bri','sleep'],'Lite has no native effect controls');
  await g('back');
  // Both Pro lamps report controls even when there is no corresponding slider on the dashboard.
  await p.evaluate(()=>{
   writes=[];
   for(const i of [21,22])Object.assign(states[i]['/state'],{show12:0,profile:'FireLamp Pro'});
   states[22]['/bridge/info'].controls[0].value=9;
   states[22]['/bridge/info'].controls[1].value=65;
  });
  await read();await choose('#groupOp','copy');
  assert.deepEqual(await properties(),['bri','sleep','sx','ix']);
  await choose('#property','sx');await send();
  assert.match(await p.innerText('#groupPanel'),/Подтверждено/);
  assert.deepEqual(await recorded(),[{ip:22,values:{op:'set',id:42,idx:0,previous:9,value:4}}]);
  assert.deepEqual(await p.evaluate(()=>[states[22]['/json/state'].bri,states[22]['/bridge/info'].controls[1].value]),[100,65]);
  await g('back');await read();await choose('#groupOp','copy');await choose('#source',id(2));await choose('#property','ix');
  await g('review');await p.evaluate(()=>states[21]['/bridge/info'].controls[1].value=10);
  await g('send');await wait('[data-action="group:back"]');
  assert.match(await p.innerText('#groupPanel'),/HTTP 409/);
  assert.equal(await p.evaluate(()=>states[21]['/bridge/info'].controls[1].value),10);
  await g('back');await p.evaluate(()=>{states[22]['/bridge/info'].effect=states[22]['/state'].effect=99});
  await read();await choose('#groupOp','copy');
  assert.deepEqual(await properties(),['bri','sleep'],'different native effects cannot exchange parameters');
  // Duplicate titles in one room must remain distinct for Voice Access.
  await tap('close');await tap('nav:home');
  await p.evaluate(()=>{
   db.comfort={steps:true,step:5};current.widgets.push(widget('sx'),widget('ix'));save();refresh();
  });
  await p.waitForSelector('input[data-index="2"]');
  await tap('edit');await tap('widget:2');await fill('#title','Скорость');await tap('saveWidget');await tap('edit');await on();
  const voices=await p.locator('.slider input').evaluateAll(els=>els.map(el=>el.getAttribute('aria-label')));
  assert.equal(new Set(voices).size,3);
  assert.ok(voices.slice(1).every(x=>x.includes('Окно')));
  assert.match(voices[2],/Масштаб/);
  const steps=await p.locator('.slider [data-action^="comfort:"]').evaluateAll(els=>els.map(el=>el.getAttribute('aria-label')));
  assert.equal(steps.length,6);assert.equal(new Set(steps).size,6);
  assert.ok(steps.every(label=>label.includes('Окно')));
  await p.evaluate(()=>{localStorage.removeItem('firelamp.v1');sessionStorage.removeItem('booted')});
  await p.reload();await on();
  await tap('nav:settings');await tap('roomWidgets');await shot('widgets');await tap('assist:pin:'+id(3));
  assert.deepEqual(await p.evaluate(()=>pinned),[id(3),'Балкон']);await tap('close');
  await tap('support');await tap('assist:web');assert.match(await p.innerText('#assistPanel'),/test-build/);await tap('close');
  await tap('support');await tap('assist:print');await tap('assist:sendPrint');
  assert.doesNotMatch(await p.evaluate(()=>paperText),/192\.168|Окно|Тепло/);await tap('close');
  await tap('support');await tap('assist:swap');await put('[data-module=hx1838]');await tap('assist:compare');
  assert.match(await p.innerText('#assistPanel'),/GPIO 27/);await put('[data-verified=hx1838]');assert.match(await p.innerText('#leftCount'),/0/);await tap('close');
  await tap('support');await tap('assist:cases');await tap('assist:case:ir');await put('[data-task="0"]');
  await fill('#solution','Замена батарейки');await tap('close');
  await tap('nav:home');await tap('edit');await tap('widget:0');await choose('#accent','2');await choose('#size','1');await tap('duplicateWidget');
  await tap('saveWidget');assert.equal(await p.getAttribute('#newControl','aria-invalid'),'true');
  await choose('#newControl','sx');await tap('saveWidget');
  const cloned=await p.evaluate(()=>JSON.parse(localStorage['firelamp.v1']).projects[1].widgets);
  assert.deepEqual(cloned.map(w=>w.key),['bri','sx']);assert.equal(cloned[1].accent,2);assert.equal(cloned[1].half,1);
  await tap('edit');await on();
  await tap('nav:projects');await tap('groups');await choose('#filterFloor','1');await g('include');
  assert.equal(await p.locator('[data-room]:checked').count(),2);await shot('rooms');
  await g('comfort:'+id(1));await fill('#resident','А');await g('addBand:'+id(1));
  assert.match(await p.innerText('#groupPanel'),/Общий диапазон/);await g('back');
  await read();assert.match(await p.innerText('#groupPanel'),/Включено · 1 из 2/);
  await g('compare');await shot('compare');await put('#different');assert.equal(await p.locator('.same:visible').count(),0);await g('config');
  await choose('#groupOp','relative');await send();
  assert.deepEqual((await recorded()).map(r=>r.values.bri),[100,50]);
  await g('undo');await wait('#groupOp');await send();
  assert.deepEqual(await p.evaluate(()=>[states[21]['/json/state'].bri,states[22]['/json/state'].bri]),[200,100]);
  await g('back');await read();await choose('#groupOp','pair');
  await fill('#pair0',30);assert.equal(await p.inputValue('#pair1'),'70');
  await choose('#groupOp','absolute');await fill('#ceiling',32);await fill('#amount',30);
  await p.evaluate(()=>{window.refuse=22;writes=[]});await send();
  assert.equal((await recorded())[0].values.bri,81);
  assert.match(await p.innerText('#groupPanel'),/HTTP 423/);
  await p.evaluate(()=>window.refuse=null);await put('[data-retry]');await g('retry');await g('send');await wait('[data-action="group:back"]');
  assert.deepEqual((await recorded()).map(r=>r.ip),[21,22,22]);
  await g('back');await g('clear');await choose('#filterFloor','');await g('include');
  assert.match(await p.innerText('#selection'),/совпадений адреса 1/);
  await p.evaluate(()=>{window.offline=23;writes=[]});await read();
  assert.match(await p.innerText('#groupPanel'),/Повтор адреса/);assert.match(await p.innerText('#groupPanel'),/Нет ответа в срок/);
  await choose('#groupOp','off');await fill('#minimum',3);await g('review');await g('send');
  assert.equal((await recorded()).length,0);await put('#proceed');await g('send');await wait('[data-action="group:back"]');
  assert.deepEqual((await recorded()).map(r=>r.ip),[21,22]);await p.evaluate(()=>{window.offline=null;states[21]['/json/state'].on=true;writes=[]});
  await g('back');await g('skip:'+id(3));await read();await choose('#groupOp','color');await fill('#minimum',2);await send();
  assert.deepEqual((await recorded()).map(r=>r.ip),[21]);
  await g('back');await g('walk');await g('done:'+id(1));assert.match(await p.innerText('#groupPanel'),/Осталось · 3/);await g('back');
  await g('rename');await fill('#prefix','Дом');assert.match(await p.innerText('#names'),/Дом 4/);await g('applyNames');
  assert.equal((await names())[1],'Дом 2');
  await g('plan');
  const png=await p.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=160;canvas.height=96;return canvas.toDataURL().split(',')[1]});
  await p.setInputFiles('#floorImage',{name:'plan.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await wait('#floorMap');
  await choose('#planMode','place');await p.locator('#floorMap').click({position:{x:25,y:25}});
  const point=await p.evaluate(()=>db.points[0].x);await choose('#assignment',id(1));await p.locator('.marker').click();
  assert.equal(await p.evaluate(()=>db.points[0].x),point);await choose('#scalePlan','150');
  assert.equal(await p.evaluate(()=>db.points[0].id),id(1));
  await choose('#planMode','box');
  await p.evaluate(()=>{
   const el=document.querySelector('#floorMap'),b=el.getBoundingClientRect();
   const down=new PointerEvent('pointerdown',{isPrimary:true,pointerId:1,clientX:b.left,clientY:b.top});
   const up=new PointerEvent('pointerup',{isPrimary:true,pointerId:1,clientX:b.left+b.width/2,clientY:b.top+b.height});
   const old=el.setPointerCapture;el.setPointerCapture=()=>{};
   el.onpointerdown(down);el.onpointerup(up);el.setPointerCapture=old;
  });
  await g('back');assert.equal(await p.locator('[data-room]:checked').count(),1);
  await tap('close');
  await tap('cfg:'+id(1));await tap('remove:'+id(1));assert.equal(await p.locator('[data-slot]').count(),1);
  await choose('[data-slot="8"]',id(2));await tap('delete:'+id(1));await on();
  assert.equal(await p.evaluate(()=>links[0].project),id(2));assert.equal(await p.evaluate(()=>links[1].project),id(3));
  await tap('nav:projects');await tap('open:'+id(3));await on();
  await p.evaluate(()=>{window.requested=links[0].project;window.openRequestedRoom()});await on();
  assert.equal(await p.innerText('h1'),'Дом 2');
  await p.reload();await on();await tap('nav:settings');await tap('support');await tap('assist:cases');await tap('assist:case:ir');
  assert.equal(await p.inputValue('#solution'),'Замена батарейки');assert.ok(await p.isChecked('[data-task="0"]'));
  // Simulated and actual execution both use the same branch interpreter.
  await tap('close');await tap('nav:home');await on();
  const r=k=>tap('routine:'+k);
  const done=()=>wait('#trace + [data-action="routine:editor"]');
  const title=()=>p.innerText('#trace');
  await tap('routines');await r('template');
  await fill('#templateLevel',40);await r('create');await r('conditions');
  await choose('#powerCond','on');await fill('#threshold',25);await fill('#tempCond',22);
  await r('apply');await r('add:no');await choose('#kind','power');await choose('#val','no');await r('commit');
  await shot('routine');await r('trial');await fill('#tryTemp',30);await fill('#tryLevel',10);await r('simulate');await done();
  assert.match(await title(),/Иначе/);assert.match(await title(),/Выключено/);
  await r('editor');await r('conditions');await choose('#logic','any');await r('apply');await r('trial');
  await fill('#tryTemp',30);await fill('#tryLevel',55);await r('simulate');await done();
  await shot('trial');assert.match(await title(),/Тогда/);assert.match(await title(),/яркость 40%/);
  assert.deepEqual(await recorded(),[]);
  await r('editor');await r('add:yes');await choose('#kind','gate');await choose('#reaction','no');await fill('#comment','Проверка');await r('commit');
  await r('up:yes2');await r('trial');await put('#tryAgree',false);await r('simulate');await done();
  assert.match(await title(),/Отказ/);assert.match(await title(),/Выключено/);
  await r('editor');await r('pause:yes1');await r('add:yes');await choose('#kind','wait');await fill('#val',90);await fill('#delay',2);await r('commit');
  await r('trial');await fill('#tryFrom',3);await r('simulate');await done();assert.match(await title(),/Истекло время ожидания/);assert.doesNotMatch(await title(),/Общая яркость/);
  await r('editor');await r('save');
  const sourceId=await p.evaluate(()=>current.programs[0].id);
  await r('new');await r('add:yes');await choose('#kind','call');await r('commit');await r('save');
  await r('edit:'+sourceId);assert.match(await p.innerText('#routinePanel'),/Используется/);
  await r('add:yes');await choose('#kind','call');await r('commit');assert.match(await p.innerText('.alert'),/Вечер → Вечер/);
  await r('home');await r('edit:'+sourceId);await r('conditions');
  await p.evaluate(()=>{window.clockText=Date.prototype.toTimeString;Date.prototype.toTimeString=()=>'19:35:00'});
  await fill('#hour','19:35');await r('apply');await r('save');
  await r('edit:'+sourceId);await r('schedule');await r('week');
  assert.match(await p.innerText('#tick'),/Пробный запуск/);assert.deepEqual(await recorded(),[]);
  await r('cancel');await p.evaluate(()=>{Date.prototype.toTimeString=window.clockText});await r('home');await r('record');await tap('level');await fill('#level',25);await tap('setLevel');await on();await tap('routine:finish');
  assert.match(await p.innerText('#routinePanel'),/Яркость 25%/);
  await p.evaluate(()=>statusEvents=[]);
  await r('real');await r('execute');await done();
  assert.deepEqual(await p.evaluate(()=>statusEvents.map(x=>x[4])),[15]);
  assert.match(await title(),/Готово/);assert.deepEqual((await recorded()).map(c=>c.values.bri),[64,64]);
  await r('editor');await r('home');await tap('close');
  // A grouped first switch-on must respect both limits and verify both values.
  await p.evaluate(()=>{
   writes=[];current.firstLimit=25;save();window.ignoreLevel=true;
   Object.assign(states[22]['/json/state'],{on:false,bri:5});
  });
  await tap('nav:projects');await tap('groups');await put('[data-room="'+id(2)+'"]');
  await read();await choose('#groupOp','on');await fill('#ceiling',5);await send();
  assert.deepEqual((await recorded())[0].values,{v:false,on:true,bri:12});
  assert.match(await p.innerText('#groupPanel'),/Значение отличается/);
  assert.equal(await p.evaluate(()=>current.firstLimit),25);
  await p.evaluate(()=>window.ignoreLevel=false);
  await put('[data-retry]');await g('retry');await g('send');await wait('[data-action="group:back"]');
  assert.match(await p.innerText('#groupPanel'),/Подтверждено/);
  assert.equal(await p.evaluate(()=>states[22]['/json/state'].bri),12);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['firelamp.v1']).projects.find(v=>v.id===current.id).firstLimit),undefined);
  await tap('close');await tap('nav:home');await on();
  // Without a first-use limit, preserve the previewed intensity in the same
  // request, even if a second remote changed brightness in the meantime.
  await p.evaluate(()=>{
   writes=[];window.ignoreLevel=true;
   Object.assign(states[22]['/json/state'],{on:false,bri:5});
  });
  await tap('nav:projects');await tap('groups');await put('[data-room="'+id(2)+'"]');
  await read();await choose('#groupOp','on');await fill('#ceiling',5);await g('review');
  await p.evaluate(()=>states[22]['/json/state'].bri=200);
  await g('send');await wait('[data-action="group:back"]');
  assert.deepEqual((await recorded())[0].values,{v:false,on:true,bri:5});
  assert.match(await p.innerText('#groupPanel'),/Значение отличается/);
  await p.evaluate(()=>window.ignoreLevel=false);
  await put('[data-retry]');await g('retry');await g('send');await wait('[data-action="group:back"]');
  assert.deepEqual((await recorded())[1].values,{v:false,on:true,bri:5});
  assert.match(await p.innerText('#groupPanel'),/Подтверждено/);
  assert.equal(await p.evaluate(()=>states[22]['/json/state'].bri),5);
  await tap('close');await tap('nav:home');await on();
  // A second remote switches off the lamp during the delay before a child runs.
  await p.evaluate(()=>{
   writes=[];
   const base={level:25,logic:'all',power:'any',dates:[],time:'',quiet:false};
   current.programs=[
    {...base,id:'parent',name:'Старт',yes:[{kind:'call',value:'child',delay:1}],no:[]},
    {...base,id:'child',name:'Дочерний',power:'on',yes:[{kind:'bri',value:200}],no:[{kind:'bri',value:5}]}
   ];
  });
  await tap('routines');await r('edit:parent');await r('real');await r('execute');
  await p.waitForFunction(()=>document.querySelector('#trace')?.textContent.includes('Дочерний'));
  await p.evaluate(()=>states[22]['/json/state'].on=false);
  await done();
  assert.deepEqual((await recorded()).map(c=>c.values.bri),[5]);
  assert.match(await title(),/Дочерний · Иначе/);
  // Adding a date must not restore an earlier, unchecked exclusion.
  await r('editor');await r('conditions');await fill('#except','2030-01-01');
  await put('[data-exclude="2030-01-01"]',false);await fill('#except','2030-01-02');
  await r('apply');await r('save');
  assert.deepEqual(await p.evaluate(()=>current.programs.find(s=>s.id==='parent').dates),['2030-01-02']);
  await tap('close');
  await tap('nav:projects');await tap('open:demo');await tap('edit');await tap('add');await tap('pin:slider');
  await fill('#min',-15);await fill('#max',80);await choose('#accent','3');await tap('saveWidget');
  await tap('widget:0');await tap('duplicateWidget');assert.equal(await p.inputValue('#channel'),'');
  await fill('#channel',0);await tap('saveWidget');assert.equal(await p.getAttribute('#channel','aria-invalid'),'true');
  await fill('#channel',25);await tap('saveWidget');
  assert.deepEqual(await p.evaluate(()=>current.widgets.map(w=>[w.key,w.min,w.max,w.accent])),[['V0',-15,80,3],['V25',-15,80,3]]);
  await tap('edit');await tap('nav:settings');await tap('comfort:settings');
  for(const setting of ['large','contrast','steps','keys','lock','side','left','marks','vibrate','delay'])await put('#pref-'+setting);
  await tap('comfort:save');await tap('nav:home');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await tap('comfort:clean');assert.ok(await p.isHidden('nav'));await tap('comfort:clean');
  await tap('edit');assert.ok(await p.evaluate(()=>window.locked));await tap('down:0');
  await tap('comfort:compare');await tap('comfort:draft');
  assert.deepEqual(await p.evaluate(()=>current.widgets.map(w=>w.key)),['V0','V25']);
  await tap('comfort:resume');await tap('edit');assert.deepEqual(await p.evaluate(()=>current.widgets.map(w=>w.key)),['V25','V0']);
  await tap('nav:projects');await tap('open:'+id(2));await on();
  assert.ok(await p.evaluate(()=>window.hardware));const beforeKey=await p.evaluate(()=>data.bri);await p.evaluate(()=>window.lampKey(1));await on();
  assert.equal(await p.evaluate(()=>writes.at(-1).values.bri),beforeKey+13);
  await tap('nav:settings');assert.equal(await p.evaluate(()=>window.hardware),false);
  await tap('nav:projects');await tap('new');await tap('wizard:start');await fill('#roomName','Кабинет');
  await tap('wizard:next');await put('[data-option="studio"]');await tap('wizard:next');await p.reload();await wait('#wizard');
  assert.match(await p.innerText('#wizard'),/Кабинет/);assert.match(await p.innerText('#wizard'),/Цвет/);
  await tap('wizard:back');assert.ok(await p.isChecked('[data-option="studio"]'));await tap('wizard:discard');
  assert.ok(await p.evaluate(()=>!db.setup));
  // Mini and ESP32 on the same network have different effect indices,
  // timer ranges and zero-brightness behaviour.
  await p.evaluate(()=>{
   const project={id:'a'.repeat(24),kind:'fire',base:'http://192.168.4.55',name:'Mini',widgets:widgets('fire')};
   db.projects.push(project);
   const other=db.projects.find(p=>p.id==='2'.repeat(24));
   delete other.skipUntil;
   const esp=states[22]['/json/state'];
   esp.nl={on:true,dur:240};esp.seg[0].fx=2;
   const original=Native.request,miniBase=project.base;
   const mini={profile:'FireLamp Mini',fw:'Mini 1.0',pwr:false,bright:13,brtpct:5,brtscale:255,
    effect:2,effect_lbl:'rainbow',effects:['fire2012','warm','rainbow','ocean','aurora'],sleep:0,
    count:16,max:120,ledPin:13,limited:false,drive:0,ip:'192.168.4.55',ssid:'Room',setup:false,
    connected:true,oled:true,addr:60,sda:14,scl:12,mqtt:false,host:'',port:1883,user:'',prefix:'firelamp/main/'};
   window.testMini=mini;window.miniWrites=[];
   Native.request=(id,method,url,body,key)=>{
    const u=new URL(url);
    if(u.origin!==miniBase)return original(id,method,url,body,key);
    let status=200;
    if(method==='POST'&&u.pathname==='/cmd'){
     const values=Object.fromEntries(new URLSearchParams(body));miniWrites.push(values);
     if(values.on)mini.pwr=true;
     if(values.bright)mini.bright=+values.bright;
     if(values.sleep)mini.sleep=+values.sleep;
     if(values.effect!=null){
      mini.effect=mini.effects.includes(values.effect)?mini.effects.indexOf(values.effect):+values.effect;
      mini.effect_lbl=mini.effects[mini.effect];
     }
     mini.brtpct=Math.round(mini.bright*100/255);mini.drive=mini.pwr?mini.brtpct:0;
    }else if(method!=='GET'||u.pathname!=='/state')status=404;
    setTimeout(()=>nativeResult(id,status,JSON.stringify(mini)),0);
   };
   loadProject(project);
  });
  await on();
  await p.evaluate(()=>Groups.preset(['2'.repeat(24),current.id]));await read();
  await g('compare');await put('#different');assert.match(await p.innerText('#groupPanel'),/Mini №2/);await g('config');
  await choose('#groupOp','copy');await choose('#source',id(2));await choose('#property','sleep');await g('review');
  assert.match(await p.innerText('#groupPanel'),/180 минут/);assert.equal(await p.locator('[data-action="group:send"]').count(),0);
  await g('config');await g('back');await g('clear');await put('[data-room="'+'a'.repeat(24)+'"]');await read();
  assert.equal(await p.locator('#groupOp option[value="color"]').count(),0);
  await choose('#groupOp','sleep');assert.equal(await p.getAttribute('#amount','max'),'180');
  await g('review');assert.match(await p.innerText('#groupPanel'),/включите Mini/);await g('config');
  await choose('#groupOp','absolute');await fill('#amount',0);await g('review');
  assert.equal(await p.locator('[data-action="group:send"]').count(),0);
  await g('config');await choose('#groupOp','on');await fill('#ceiling',5);await send();
  assert.match(await p.innerText('#groupPanel'),/Подтверждено/);
  assert.equal(await p.evaluate(()=>miniWrites[0].bright),'12');
  await tap('close');await tap('routines');await r('new');await r('add:yes');
  assert.equal(await p.locator('#kind option[value="color"]').count(),0);
  await choose('#kind','sleep');assert.equal(await p.getAttribute('#val','max'),'180');
  await choose('#kind','fx');assert.equal(await p.locator('#val option').count(),5);
  await choose('#val','4');await r('commit');await r('real');await r('execute');await done();
  assert.match(await title(),/Готово/);assert.equal(await p.evaluate(()=>data.fx),4);
  // The next Mini adds one effect. If an older board is then restored,
  // reject the branch before any brightness or power commands reach it.
  await p.evaluate(async()=>{testMini.effects.push('balance');await Device.read(current,request)});
  await r('editor');await r('add:yes');await choose('#kind','fx');
  assert.equal(await p.locator('#val option').count(),6);
  assert.equal(await p.locator('#val option[value="5"]').innerText(),'Световой балансир');
  await choose('#val','5');await r('commit');await r('real');await r('execute');await done();
  assert.match(await title(),/Готово/);assert.equal(await p.evaluate(()=>miniWrites.at(-1).effect),'balance');
  await p.evaluate(()=>{testMini.effects.pop();testMini.effect=4;testMini.effect_lbl='aurora';miniWrites=[]});
  await r('editor');await r('real');await r('execute');await done();
  assert.match(await title(),/Эффект недоступен/);assert.deepEqual(await p.evaluate(()=>miniWrites),[]);
  await p.evaluate(()=>{
   current.programs=[{id:'esp',name:'Старая плата',yes:[{kind:'bri',value:80},{kind:'fx',value:1}],no:[],level:25,logic:'all',power:'any',dates:[],time:''}];
   miniWrites=[];
  });
  await r('editor');await r('home');await r('edit:esp');await r('real');await r('execute');await done();
  assert.match(await title(),/Выберите эффект заново/);assert.deepEqual(await p.evaluate(()=>miniWrites),[]);
  await r('editor');await r('home');await r('record');
  await p.evaluate(()=>{
   Routines.captureCommand(current,'fx',1);
   Routines.captureCommand(current,'bri',0);
   Routines.act('finish');
  });
  await r('save');
  assert.deepEqual(await p.evaluate(()=>current.programs.at(-1).yes),
   [{kind:'fx',value:1,mini:true},{kind:'power',value:false}]);
  await p.evaluate(()=>{
   writes=[];current.base='http://192.168.4.22';
   Routines.act('edit',current.programs.at(-1).id);
  });
  await r('real');await r('execute');await done();
  assert.match(await title(),/Выберите эффект заново/);assert.deepEqual(await recorded(),[]);
  assert.deepEqual(errors,[]);
  console.log('Room controls OK. Native mocks, reassignment, copies, groups, deduplication, readback, consent, retry, restoration, plan and offline help.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
