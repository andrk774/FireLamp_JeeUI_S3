'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:340,height:780},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(12000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.host!=='app.local')return r.abort();
   return r.fulfill({path:path.join(__dirname,'../app/src/main/assets',path.basename(url.pathname))});
  });
  await p.addInitScript(()=>{
   window.sent=[];
   window.Native={
    hasSecret:key=>key==='3'.repeat(24),request:()=>sent.push('request'),saveSecret:()=>sent.push('secret'),
    deleteSecret:()=>sent.push('delete'),studioFile:(name,url)=>{window.output={name,url};return !window.refuseSave}
   };
   if(localStorage['firelamp.v1'])return;
   const demo={id:'demo',kind:'demo',name:'Демо',widgets:[]};
   const parent='1'.repeat(24),child='2'.repeat(24),id='3'.repeat(24),other='4'.repeat(24);
   const scene={level:25,logic:'all',power:'any',dates:['2030-05-12'],time:'08:00',quiet:true,no:[]};
   const lamp={kind:'fire',id,base:'http://192.168.1.15',name:'Кухня & зал',
    widgets:[{type:'slider',key:'bri',title:'Свет',min:0,max:255,folder:'Утро',half:1}],
    password:'neverExportPassword',token:'neverExportToken',lightNote:'личная заметка',firstLimit:5,
    programs:[
     {...scene,id:parent,name:'Подъём',lastLive:'2001-01-01',yes:[{kind:'call',value:child,delay:5}]},
     {...scene,id:child,name:'Свет',yes:[{kind:'bri',value:23,note:'моя подпись'},{kind:'fx',value:4,mini:true},{kind:'fx',value:5,mini:true}]}
    ],tv:{h:32,v:15,start:1,reverse:false,level:25,smooth:60,fps:12},
    garland:{w:16,h:16,ids:[other],level:25,clock:true,mode:0,snake:false,temp:''}};
   localStorage['firelamp.v1']=JSON.stringify({active:'demo',interval:15,spaceName:'Дом',simple:true,hidden:['tv'],comfort:{step:3,large:true},
    projects:[demo,lamp,{id:other,kind:'fire',name:'Балкон',base:'http://192.168.1.16',widgets:[]}],
    roomSets:[{id:'5'.repeat(24),name:'Этаж',favorite:true,rooms:[id],links:[id+'/'+parent]}],
    archives:[{spaceId:'6'.repeat(24),spaceName:'Дача',active:'demo',projects:[demo,{kind:'legacy',id:'7'.repeat(24),name:'Архив',base:'http://10.0.0.1:8080',widgets:[{type:'player',key:'V0',min:1,max:1,title:'Музыка'}]}]}]});
  });
  await p.goto('https://app.local/index.html');
  const open=()=>p.evaluate(()=>Transfer.open());
  const snapshot=()=>p.evaluate(()=>localStorage['firelamp.v1']);
  const dump=async()=>{
   await p.evaluate(()=>window.output=null);
   await p.click('#backupSave');
   await p.waitForFunction(()=>!!window.output);
   const {name,url}=await p.evaluate(()=>window.output);
   assert.match(name,/^FireLamp.*\.json$/);
   assert.match(url,/^data:application\/json;base64,/);
   return Buffer.from(url.split(',')[1],'base64').toString();
  };
  const choose=text=>p.setInputFiles('#backupFile',{name:'demo.json',mimeType:'application/json',buffer:Buffer.from(text)});
  const original=await snapshot();
  await p.click('[data-action="nav:settings"]');
  await p.click('[data-action="welcome:transfer"]');
  await p.evaluate(()=>window.refuseSave=true);
  await p.click('#backupSave');await p.waitForSelector('#backupError:not(:empty)');
  assert.equal(await snapshot(),original);
  await p.evaluate(()=>window.refuseSave=false);await open();
  const standard=await dump();
  assert.doesNotMatch(standard,/neverExport|личная заметка|моя подпись|2001-01-01/);
  await p.check('#backupNotes');
  const file=await dump();
  assert.match(file,/моя подпись/);
  assert.doesNotMatch(file,/neverExport/);
  const invalid=[
   '{',JSON.stringify({version:999}),file.replace('http://192.168.1.15','https://example.invalid'),
   file.replace('http://192.168.1.15','http://10.0.0.1/secret?k=1'),
   file.replace('"key":"bri"','"key":"__proto__"'),file.replace('"kind":"bri"','"kind":"exec"'),
   file.replace('"value":23','"value":999'),file.replace('"level":25','"level":"<img>"'),
   file.replace('"2030-05-12"','"2030-02-30"'),file.replace('{','{"__proto__":{},'),
   file.replace('"name":"Балкон"','"token":"private","name":"Балкон"'),
   file.replace('"name":"Балкон"','"password":"private","name":"Балкон"'),
   ' '.repeat(2*1024*1024+1)
  ];
  const cycle=JSON.parse(file),scene=cycle.homes[0].projects[1].programs[0];
  scene.yes[0].value=scene.id;invalid.push(JSON.stringify(cycle));
  const badEffect=JSON.parse(file);
  badEffect.homes[0].projects[1].programs[1].yes[1].value=6;invalid.push(JSON.stringify(badEffect));
  for(const text of invalid){
   assert.notEqual(text,file);
   await open();await choose(text);await p.waitForSelector('#backupError:not(:empty)');
   assert.equal(await p.locator('#backupApply').count(),0);
   assert.equal(await snapshot(),original);
  }
  // A different phone may already have credentials bound to an ID in a file.
  // Even if the supplied ID matches exactly, never reuse it for the new project.
  const oldKey='3'.repeat(24);
  const forged=file.replaceAll('r1',oldKey).replace('Кухня & зал','<img src=x onerror=alert(1)>');
  await open();await choose(forged);
  await p.waitForSelector('#backupApply');
  assert.ok(await p.isDisabled('#backupApply'));
  assert.ok((await p.innerText('#overlay')).includes('192.168.1.15'));
  assert.equal(await p.locator('#overlay img').count(),0);
  assert.ok((await p.innerText('#overlay')).includes('<img src=x onerror=alert(1)>'));
  assert.equal(await snapshot(),original);
  await p.click('#backupBack');
  assert.equal(await snapshot(),original);
  await choose(file);await p.check('#backupAgree');
  await p.evaluate(()=>localStorage['firelamp.v1']+=' ');
  await p.click('#backupApply');await p.waitForSelector('#backupError:not(:empty)');
  assert.equal(await snapshot(),original+' ');
  await p.evaluate(s=>localStorage['firelamp.v1']=s,original);
  await p.click('#backupBack');await choose(forged);await p.check('#backupAgree');
  await p.evaluate(()=>{
   const set=Storage.prototype.setItem;
   window.restoreWrites=()=>Storage.prototype.setItem=set;
   Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')};
  });
  await p.click('#backupApply');await p.waitForSelector('#backupError:not(:empty)');
  assert.equal(await snapshot(),original);
  assert.equal(await p.evaluate(()=>db.archives.length),1);
  await p.evaluate(()=>restoreWrites());
  await p.click('#backupApply');await p.waitForSelector('#backupHomes');
  const loaded=JSON.parse(await snapshot()),before=JSON.parse(original);
  assert.deepEqual(loaded.projects,before.projects);
  assert.equal(loaded.active,'demo');assert.equal(loaded.archives.length,3);
  assert.deepEqual(loaded.archives[0],before.archives[0]);
  const [home,dacha]=loaded.archives.slice(1),room=home.projects[1],set=home.roomSets[0];
  assert.notEqual(home.spaceName,'Дом');assert.notEqual(dacha.spaceName,'Дача');
  assert.equal(home.active,'demo');assert.equal(home.interval,15);assert.ok(home.comfort.large);assert.ok(home.simple);
  assert.equal(room.name,'<img src=x onerror=alert(1)>');assert.equal(room.lightNote,'личная заметка');
  assert.equal(await p.evaluate(id=>Native.hasSecret(id),room.id),false);
  assert.equal(room.tv.h,32);assert.equal(room.garland.ids[0],home.projects[2].id);
  assert.equal(room.widgets[0].folder,'Утро');assert.equal(room.firstLimit,5);
  assert.notEqual(room.id,before.projects[1].id);assert.match(room.id,/^[a-f0-9]{24}$/);
  assert.equal(room.programs[0].yes[0].value,room.programs[1].id);
  assert.deepEqual(room.programs[1].yes[1],{kind:'fx',mini:true,value:4});
  assert.equal(set.rooms[0],room.id);assert.equal(set.links[0],room.id+'/'+room.programs[0].id);
  assert.deepEqual(room.programs[1].yes[2],{kind:'fx',mini:true,value:5});
  assert.equal(dacha.projects[1].widgets[0].key,'V0');
  assert.doesNotMatch(JSON.stringify(loaded.archives.slice(1)),/neverExport/);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.click('#backupHomes');await p.click('[data-action="space:confirm:'+home.spaceId+'"]');
  await p.click('[data-action="space:enter"]');
  assert.equal(await p.evaluate(()=>db.active),'demo');
  assert.equal(await p.evaluate(()=>db.spaceId),home.spaceId);
  assert.equal(await p.locator('#app img[src="x"]').count(),0);
  assert.deepEqual(await p.evaluate(()=>window.sent),[]);
  assert.deepEqual(errors,[]);
  console.log('Phone migration OK. Two homes, room links, credentials excluded, validated previews, cancel and storage rollback.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
