'use strict';
const $=s=>document.getElementById(s),q=s=>Array.from(document.querySelectorAll(s)),text=(id,v)=>$(id).textContent=v;
const make=(tag,txt)=>Object.assign(document.createElement(tag),{textContent:txt});
const say=msg=>text('status',msg);
const keep=(k,v)=>{try{localStorage.setItem('center.'+k,JSON.stringify(v))}catch{say('Локальное хранение недоступно')}};
function read(k,d){try{return JSON.parse(localStorage.getItem('center.'+k))??d}catch{return d}}
const integer=(id,lo,hi)=>{const n=Number($(id).value);if(!$(id).value||!Number.isInteger(n)||n<lo||n>hi)throw Error('Ожидается целое число от '+lo+' до '+hi);return n};
function action(id,fn){$(id).onclick=async()=>{try{await fn()}catch(e){say(e.message)}}}
function save(name,data){
 const a=make('a','');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
async function api(path,payload){
 const ctl=new AbortController(),abort=setTimeout(()=>ctl.abort(),4500);
 try{
  const r=await fetch(path,{cache:'no-store',signal:ctl.signal,...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})});
  if(!r.ok)throw Error(r.status===409?(payload?.op==='schedule'?'Расписание изменилось на другом устройстве. Обновите страницу.':'Остановите конкурирующий показ'):r.status===507?'Недостаточно памяти':'Ответ лампы HTTP '+r.status);
  const t=await r.text();return t?JSON.parse(t):{};
 }finally{clearTimeout(abort)}
}
const mains=q('main'),steps=q('#setup>section');
let state=null,step=0,test=0,transmitting=false,dirty=false,baseline='',lastSaved='',monitor=0,interval,records=[],points=[],bootDays=read('boot',[]);
function section(id){
 if(id!=='setup')cancelTest();
 mains.forEach(m=>m.hidden=m.id!==id);
 q('nav button').forEach(b=>b.setAttribute('aria-pressed',b.value===id));
}
for(const m of mains){
 const b=make('button',m.dataset.name);b.value=m.id;b.onclick=()=>section(m.id);document.querySelector('nav').append(b);
}
$('search').oninput=()=>{
 const v=$('search').value.toLowerCase().trim();
 q('nav button').forEach(b=>b.hidden=!($(b.value).textContent+b.textContent).toLowerCase().includes(v));
 const pages=[
  ['/pro.html?focus=fx','Эффекты, каталог, избранное и стартовая сцена'],
  ['/pro.html?focus=studio','Рисование, игры, будильник и управление зонами'],
  ['/pro.html?focus=tools','Пульт, комнаты, настройки, интерфейс и резервные копии'],
  ['/pro.html?focus=stats','Контроллер, микрофон I2S и память'],
  ['/gear.html','Оборудование, энкодер, пульт ИК, датчики и GPIO'],
  ['/stage.html','Сцена, анимации, текст, матрица и плейлисты'],
  ['/bridge.html','Интеграции, MQTT и Home Assistant'],
  ['/lab.html','Мастерская, микрофон и спектр'],
  ['/','Классическая панель EmbUI, настройки сети Wi-Fi, пароль, время и часовой пояс']
 ];
 $('matches').replaceChildren(...pages.filter(([,label])=>v&&label.toLowerCase().includes(v)).map(([href,label])=>Object.assign(make('a',label),{href})));
 const match=q('nav button').find(b=>!b.hidden);
 if(match&&v){
  section(match.value);
  if(match.value==='setup')go(Math.max(0,steps.findIndex(s=>s.textContent.toLowerCase().includes(v))));
 }else if(!match&&!$('matches').childElementCount)say('Совпадений нет');
};
function go(n){
 if(n!==2)cancelTest();
 step=Math.max(0,Math.min(3,n));steps.forEach((e,i)=>e.hidden=step!==i);
 $('prev').disabled=!step;$('next').disabled=step===3;
 text('phase','Шаг '+(step+1)+' из 4');
 $('progress').firstElementChild.style.width=(25*(step+1))+'%';refreshPlan();
}
const pins=['Лента DIN','ИК-приёмник','Энкодер A','Энкодер B','Кнопка','I²S BCLK','I²S WS','I²S DATA','SDA','SCL'];
pins.forEach((role,i)=>{
 const label=make('label',role);const el=make('input','');el.id='p'+i;el.type='number';el.placeholder='Не занят';el.min=0;el.max=48;label.append(el);$('pins').append(label);
});
function suggestion(){
 const defaults=$('board').value.startsWith('N')?[4,5,6,7,15,16,17,18,8,9]:[18,19,32,33,23,26,25,34,21,22];
 defaults.forEach((v,i)=>$('p'+i).value=v);
 refreshPlan();
}
function conflicts(s3,values){
 const problems=[],used=new Map();
 values.forEach((v,i)=>{
  if(v==='')return;
  const n=Number(v),role=pins[i];
  if(!Number.isInteger(n)||n<0||(s3?n>48||(n>=22&&n<=37):n>39||[6,7,8,9,10,11,20,24,28,29,30,31].includes(n)))problems.push(role+' · GPIO '+n+' недоступен или зарезервирован');
  if(s3&&[19,20].includes(n))problems.push('USB использует GPIO '+n);
  if((s3?[0,3,45,46]:[0,2,5,12,15]).includes(n))problems.push('GPIO '+n+' влияет на запуск');
  if((s3?n===46:n>=34)&&[0,5,6,8,9].includes(i))problems.push(role+' · нужен выход');
  if(used.has(n))problems.push('GPIO '+n+' · '+role+' и '+used.get(n));
  used.set(n,role);
 });
 return problems;
}
function refreshPlan(){
 const ids=['board','w','h','meters','density','pattern',...pins.map((_,i)=>'p'+i)];
 const plan=Object.fromEntries(ids.map(k=>[k,$(k).value]));
 const size=Number(plan.w)*Number(plan.h),estimate=Math.round(+plan.meters*+plan.density);
 text('capacity',size+' пикс. по геометрии'+(estimate?' · '+estimate+' по ленте'+(size!==estimate?' · проверьте длину':''):''));
 text('antenna',plan.board==='N16R8-U'?'Перед включением подключите внешнюю антенну к разъёму IPEX.':'Проверьте ревизию и занятые выводы на схеме платы.');
 const values=pins.map((_,i)=>plan['p'+i]),warnings=conflicts(plan.board.startsWith('N'),values);
 const s3=plan.board.startsWith('N');
 $('pinboard').replaceChildren(...Array.from({length:s3?49:40},(_,n)=>{
  const used=pins.filter((_,i)=>values[i]!==''&&+values[i]===n);
  const lock=s3?n>=22&&n<=37:[6,7,8,9,10,11,20,24,28,29,30,31].includes(n);
  const special=s3&&[19,20].includes(n)?'USB':(s3?[0,3,45,46]:[0,2,5,12,15]).includes(n)?'Загрузка':lock?'Резерв':!s3&&n>=34?'Вход':'';
  const tile=make('div','');
  tile.append(make('b','GPIO '+n),[special,...used].filter(Boolean).join(' · ')||'Свободен');
  tile.className=used.length>1||special==='USB'||special==='Загрузка'||(lock&&used.length)?'warn':used.length?'taken':'';
  return tile;
 }));
 if(!plan.p0)warnings.push('Выберите выход DIN');
 if(![plan.w,plan.h].every(x=>Number.isInteger(+x)&&+x>=1&&+x<=128))warnings.push('Допустимые размеры от 1 до 128');
 text('conflicts',warnings.join('\n')||'Пересечений не найдено. Сверьте назначения с конкретной платой.');
 const lines=['FireLamp · '+plan.board+' · '+plan.w+'×'+plan.h,$('antenna').textContent,...pins.map((k,i)=>values[i]?k+' → GPIO '+values[i]:'').filter(Boolean),...warnings];
 text('card',lines.join('\n'));text('print',lines.join('\n'));
 keep('wizard',{step,plan});
 $('send').disabled=warnings.length>0 || !state?.studio;
 return {plan,warnings,connected:!!state,fw:state?.fw,test:lastSaved,observed:$('order').textContent};
}
const saved=read('wizard',null);
if(saved?.plan)Object.entries(saved.plan).forEach(([k,v])=>{if($(k)?.matches('#setup input,#setup select'))$(k).value=v});
else suggestion();
$('setup').addEventListener('change',refreshPlan);
action('recommend',suggestion);$('board').onchange=suggestion;
action('prev',()=>go(step-1));action('next',()=>go(step+1));
action('printCard',()=>window.print());action('report',()=>save('firelamp-wiring',refreshPlan()));
if(location.hostname){
 const code=qrcode(0,'M');code.addData(location.origin+'/pro.html');code.make();
 $('qr').innerHTML=code.createSvgTag({cellSize:4,margin:12,scalable:true});
}
function cancelTest(){
 test++;if(transmitting)api('/studio',{op:'release'}).catch(e=>say(e.message));
 transmitting=false;
}
async function runTest(real){
 if(transmitting)return;
 const w=integer('w',1,128),h=integer('h',1,128);
 if(real&&(!state?.studio||!state.pwr||state.width!==w||state.height!==h||state.stream||state.playlist||state.rising||state.drawing||refreshPlan().warnings.length||Math.max(w,h)>32))
  throw Error('Нужна включённая Pro с совпадающим размером до 32×32, без показа или потока');
 if(real&&!confirm('Проверили питание и ограничение тока? Выполнить короткий тест?'))return;
 const id=++test,kind=$('pattern').value,m=$('matrix'),ctx=m.getContext('2d');
 m.width=320;m.height=Math.round(320*Math.min(1.2,Math.max(.3,h/w)));
 const len=kind==='rgb'?18:Math.min(100,w*h);transmitting=real;
 try{
  for(let t=0;t<len&&id===test;t++){
   ctx.fillStyle='#08080c';ctx.fillRect(0,0,m.width,m.height);
   let rgb='',value=Math.round(14*Math.sin(Math.PI*(t%6)/6)).toString(16).padStart(2,'0');
   for(let i=0;i<w*h;i++){
    const x=i%w,y=Math.floor(i/w),index=kind==='snake'&&y%2?(y+1)*w-x-1:i;
    const c=kind==='rgb'?[value+'0000','00'+value+'00','0000'+value][Math.floor(t/6)]:index===t?'08170c':'000000';
    if(real)rgb+=c;
    if(c!=='000000'){
     ctx.fillStyle='#'+c.match(/../g).map(x=>Math.min(255,parseInt(x,16)*16).toString(16).padStart(2,'0')).join('');
     ctx.fillRect(x*m.width/w,y*m.height/h,Math.max(1,m.width/w-1),Math.max(1,m.height/h-1));
    }
   }
   if(real)await api('/studio',{op:'live',w,h,rgb});
   await new Promise(r=>setTimeout(r,kind==='rgb'?170:90));
  }
  if(test===id){lastSaved=real?'Передача теста подтверждена устройством':'Симуляция';say(lastSaved)}
 }finally{if(test===id)cancelTest()}
}
action('simulate',()=>runTest(false));action('send',()=>runTest(true));action('cancel',cancelTest);
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelTest()});
for(let i=0;i<3;i++){
 const l=make('label','Цвет '+(i+1)),s=document.createElement('select');
 ['—','Красный','Зелёный','Синий'].forEach((v,j)=>s.add(new Option(v,'-RGB'[j])));
 s.onchange=()=>{
  const v=q('#observed select').map(s=>s.value);
  text('order',v.includes('-')||new Set(v).size!==3?'Запишите три разных цвета':'Перестановка относительно RGB · '+v.join(''));
 };
 l.append(s);$('observed').append(l);
}
function alarm(){
 const parts=$('wake').value.split(':').map(Number);
 if(parts.length!==2)throw Error('Укажите время');
 let days=q('#week input').reduce((mask,el)=>mask|(el.checked?1<<+el.value:0),0);
 const duration=integer('duration',1,90),start=parts[0]*60+parts[1]-duration;
 if(start<0)days=(days>>1)|((days&1)<<6);
 return {op:'alarm',days,duration,minute:(start+1440)%1440,target:integer('target',1,100)};
}
function policy(){
 const d=id=>+$(id).value.replaceAll('-','');
 const awayFrom=d('from'),awayTo=d('to');
 if(Boolean(awayFrom)!==Boolean(awayTo)||awayFrom>awayTo)throw Error('Проверьте период отпуска');
 return {op:'calendar',awayFrom,awayTo,skip:$('skip').checked,catchUp:integer('catchup',0,60)};
}
function nextTimes(a,p,now=new Date()){
 let skip=p.skip;const dates=[];
 for(let i=0;i<3700&&dates.length<10&&a.days;i++){
  const d=new Date(now);d.setDate(d.getDate()+i);d.setHours(0,a.minute,0,0);
  const date=d.getFullYear()*10000+100*(d.getMonth()+1)+d.getDate();
  if(d<=now||d.getHours()*60+d.getMinutes()!==a.minute||!(a.days&(1<<d.getDay()))||(p.awayFrom&&date>=p.awayFrom&&date<=p.awayTo))continue;
  if(skip){skip=false;continue}
  dates.push(d);
 }
 return dates;
}
['Вс','Пн','Вт','Ср','Чт','Пт','Сб'].forEach((name,i)=>{
 const label=make('label',name),el=document.createElement('input');el.type='checkbox';el.value=i;el.checked=!!i&&i<6;label.append(el);$('week').append(label);
});
function preview(){
 const a=alarm(),p=policy();
 text('times',nextTimes(a,p).map(t=>t.toLocaleString('ru-RU')+' → '+new Date(+t+a.duration*60000).toLocaleTimeString('ru-RU')).join('\n')||'Нет ближайших запусков');
}
function readAlarm(a){
 if(!a||dirty)return;
 const end=a.minute+a.duration,days=end>=1440?((a.days<<1)&127)|(a.days>>6):a.days;
 $('wake').value=new Date((end%1440)*60000).toISOString().slice(11,16);
 $('duration').value=a.duration;$('target').value=a.target;$('catchup').value=a.catchUp||0;$('skip').checked=!!a.skip;
 const iso=n=>n?String(n).replace(/(....)(..)(..)/,'$1-$2-$3'):'';
 $('from').value=iso(a.awayFrom);$('to').value=iso(a.awayTo);
 q('#week input').forEach(el=>el.checked=!!(days&(1<<+el.value)));
 baseline=JSON.stringify(a);
}
$('time').firstElementChild.oninput=()=>dirty=true;
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
action('previewAlarm',preview);
action('copyAlarm',()=>save('firelamp-alarm',{format:1,alarm:alarm(),calendar:policy()}));
action('saveAlarm',async()=>{
 const a=alarm(),p=policy(),s=await api('/state');
 if(!s.studio||s.alarm?.catchUp===undefined)throw Error('Обновите прошивку Pro');
 if(!baseline||baseline!==JSON.stringify(s.alarm))throw Error('Расписание изменилось на другом устройстве. Сохраните копию и обновите страницу.');
 if(!confirm(a.days?'Применить рассвет и отпуск на лампе?':'Отключить рассвет?'))return;
 if(Number.isInteger(s.alarm.revision))await api('/studio',{...p,...a,op:'schedule',revision:s.alarm.revision});
 else {
 await api('/studio',p);
 try{await api('/studio',a)}catch{throw Error('Календарь уже передан, время будильника не подтверждено. Проверьте расписание на лампе.')}
 }
 dirty=false;await sample();preview();say('Настройки переданы');
});
let timer=null;
action('pomodoro',()=>{timer={work:integer('work',1,300)*60000,rest:integer('rest',1,120)*60000,start:performance.now()};clock()});
action('finish',()=>{timer=null;clock()});
function clock(){
 const now=new Date();
 try{text('zones',now.toLocaleTimeString('ru')+' · '+now.toLocaleTimeString('ru',{timeZone:$('zone').value}))}catch{text('zones','Проверьте часовой пояс')}
 const ctx=$('ring').getContext('2d');ctx.clearRect(0,0,164,164);
 let t=0,duration=60,title='Секунды',remaining=now.getSeconds();
 if(timer){
  t=(performance.now()-timer.start)%(timer.work+timer.rest);
  const work=t<timer.work;if(!work)t-=timer.work;
  title=work?'Работа':'Отдых';duration=work?timer.work:timer.rest;remaining=Math.ceil((duration-t)/1000);
 }else t=remaining;
 ctx.lineWidth=8;ctx.lineCap='round';ctx.strokeStyle='#46485b';
 ctx.beginPath();ctx.arc(82,82,70,0,Math.PI*2);ctx.stroke();
 ctx.strokeStyle='#ff9861';ctx.beginPath();ctx.arc(82,82,70,-Math.PI/2,Math.PI*(2*t/duration-.5));ctx.stroke();
 ctx.fillStyle=getComputedStyle(document.body).color;ctx.textAlign='center';ctx.font='14px system-ui';ctx.fillText(title,82,70);
 ctx.font='bold 25px system-ui';ctx.fillText(Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0'),82,105);
}
function record(group,value){
 const now=Date.now();
 if(records.some(r=>r.group===group&&r.value===value&&now-r.at<15000))return;
 records.unshift({group,value,at:now});
 if(records.length>50)records.length=50;
 renderLog();
}
function renderLog(){
 $('log').replaceChildren(...records.filter(r=>!$('filter').value||r.group===$('filter').value)
 .map(r=>make('li',new Date(r.at).toLocaleTimeString('ru')+' · '+r.group+' · '+r.value)));
}
$('filter').onchange=renderLog;
function trimHistory(){
 const days=integer('retention',0,7);
 bootDays=days?bootDays.filter(t=>t>Date.now()-days*86400000).slice(-100):[];
 keep('retention',days);keep('boot',bootDays);
 text('history',Array.from({length:days},(_,i)=>{
  const d=new Date(Date.now()-86400000*i);
  const n=bootDays.filter(t=>new Date(t).toDateString()===d.toDateString()).length;
  return d.toLocaleDateString('ru')+'   '+('▮'.repeat(Math.min(25,n)))+' '+n;
 }).join('\n'));
}
$('retention').value=read('retention',7);
$('retention').onchange=()=>{try{trimHistory()}catch(e){say(e.message)}};
action('clean',()=>{records=[];renderLog()});
action('purge',()=>{
 if(!confirm('Удалить планы, историю и локальные настройки пульта в этом браузере?'))return;
 Object.keys(localStorage).filter(k=>/^(center\.|firelamp\.)/.test(k)).forEach(k=>localStorage.removeItem(k));
 dirty=false;location.reload();
});
function graph(){
 const ctx=$('plot').getContext('2d');ctx.clearRect(0,0,780,140);
 const top=Math.max(30,...points.map(p=>p.fps));
 points.forEach((p,i)=>{
  ctx.fillStyle=p.fps<15?'#fa825b':'#4cbca4';
  const h=Math.max(3,p.fps/top*130);
  ctx.fillRect(i*780/points.length,140-h,Math.max(1,780/points.length-1),h);
 });
 const group=new Map();
 for(const p of points){
  if(p.frameSamples&&Number.isFinite(p.frameP95Us)&&!group.has(p.frameEffect??p.id))group.set(p.frameEffect??p.id,[]);
  if(!(p.fps>0))continue;
  if(!group.has(p.id))group.set(p.id,[]);
  group.get(p.id).push(1000/p.fps);
 }
 text('effects',[...group].map(([id,arr])=>{
  const direct=points.slice().reverse().find(p=>(p.frameEffect??p.id)===id&&p.frameSamples&&Number.isFinite(p.frameP95Us));
  if(direct)return '№ '+id+' · P95 '+(direct.frameP95Us/1000).toFixed(2)+' мс · '+direct.frameSamples+' кадров';
  const sorted=arr.slice().sort((a,b)=>a-b);
  return '№ '+id+' · P95 ≈ '+sorted[Math.ceil(.95*arr.length)-1].toFixed(1)+' мс · '+arr.length+' замеров';
 }).join('\n')+'\n≈ оценка по отчётам FPS, оранжевым показаны замеры ниже 15.');
}
let loading=false;
async function sample(){
 if(loading)return;
 loading=true;
 try{
  const s=await api('/state');
  if(!Number.isFinite(s.fps)||!Number.isFinite(s.uptime_s))throw Error('Неизвестная версия API');
  if(!state)record('Связь','Подключение подтверждено');
  if(state&&s.uptime_s<state.uptime_s){record('Система','Перезапуск лампы');bootDays.push(Date.now())}
  if(state&&s.effect!==state.effect)record('Свет','Эффект № '+s.effect);
  if(s.pwr&&s.fps<15)record('FPS','Ниже 15 кадров/с');
  const kb=v=>Number.isFinite(v)?Math.round(v/1024)+' КиБ':'—';
  const metrics={'Эффект':s.effect,'Кадры/с':s.fps,'Первый кадр':s.firstFrameMs?s.firstFrameMs+' мс':'—','Свободная RAM':kb(s.heap_now),'Мин. RAM':kb(s.heap_min),'Крупный блок':kb(s.heap_block),'PSRAM':kb(s.psram_free),'Причина сброса':s.reset_reason??'—','Последний этап':s.lastStage||'—','Стек loop':kb(s.loopStack),'Стек HTTP':kb(s.httpStack),'Повторы Wi-Fi за час':s.reconnectsHour??'—','Режим STA':s.station===true?'Подключён':s.station===false?'Нет соединения':'—','Сверка RTC':s.rtcSyncAge!=null?s.rtcSyncAge+' с назад · '+s.rtcDriftSec+' с':'—','Пропуски аудио':s.missed??'—','Записи будильника':s.alarmWrites??'—','Часы':s.clock_s>1600000000?new Date(s.clock_s*1000).toLocaleString('ru'):'Нет точного времени. Расписание ожидает синхронизацию.'};
  for(const [id,free] of Object.entries(s.taskStacks||{}))metrics['Свободный стек · '+id]=free+' Б';
  if(s.uiMatch===false)metrics['Версия интерфейса']='Несовместимость · '+s.uiInstalled+' вместо '+s.uiExpected;
  $('uiMismatch').hidden=s.uiMatch!==false;
  text('uiMismatch',s.uiMatch===false?'Обновите раздел файловой системы. Версия интерфейса '+s.uiInstalled+', ожидается '+s.uiExpected+'.':'');
  if(s.lastModule)metrics['Последний модуль']=s.lastModule;
  if(s.clockOrigin)metrics['Источник времени']=s.clockOrigin+(s.clockAge_s!=null?' · '+s.clockAge_s+' с назад':'');
  if(s.frameSamples)metrics['P95 кадра № '+(s.frameEffect??s.effect)]=(s.frameP95Us/1000).toFixed(2)+' мс · '+s.frameSamples+' кадров';
  if(s.alarmError)metrics['Расписание']='Сбой записи. Запуск отложен';
  for(const [name,item] of Object.entries(s.modules||{}))metrics['Модуль · '+name]=(item.started?'Запущен':'Не запущен')+' · Δ памяти '+item.heapDelta+' Б';
  if(Number.isInteger(s.wifiPhase)){
   metrics['Этап Wi-Fi']=['Подготовка','Поиск роутера','Запрос IP','Получен IP','Отключение','Пауза'][s.wifiPhase]||'—';
   if(s.wifiReason)metrics['Причина отключения']='Код ESP-IDF '+s.wifiReason;
  }
  if(s.eventPending!=null){
   metrics['Ожидают обработки']=s.eventPending;
   metrics['Отклонено событий']=s.eventLost;
  }
  if(s.phase)metrics['Загрузка']=s.recovering?'Аварийный режим':s.phase;
  if(s.psram_bytes!==undefined)metrics['Профиль памяти']=s.psram_bytes>=8388608&&s.flash_bytes>=16777216?'N16R8 · объём совпадает':'Проверьте Flash и PSRAM';
  const stages=Object.entries(s.phaseHeap||{});
  for(let i=1;i<stages.length;i++)metrics['RAM · '+stages[i-1][0]]=kb(stages[i-1][1]-stages[i][1]);
  $('stats').replaceChildren(...Object.entries(metrics).map(([k,v])=>{const m=make('div',k);m.append(make('b',String(v)));return m}));
  if(!state&&!saved){
   if(s.width&&s.height){$('w').value=s.width;$('h').value=s.height}
   if(!s.studio){$('board').value=s.profile?.includes('Lite')?'ESP32 Lite':'ESP32';suggestion()}
  }
  state=s;readAlarm(s.alarm);refreshPlan();
  text('profile',s.profile+' · '+s.fw);points.push({time:Date.now(),id:s.effect,fps:s.fps,frameEffect:s.frameEffect,frameP95Us:s.frameP95Us,frameSamples:s.frameSamples,heap:s.heap_now,uptime:s.uptime_s});
  if(points.length>180)points.shift();
  trimHistory();graph();say('Лампа на связи · '+new Date().toLocaleTimeString('ru'));
 }catch(e){record('Связь',e.name==='AbortError'?'Истекло время ожидания':'Нет ответа от лампы');say('Нет ответа. Доступны планирование и симуляция.');state=null;$('send').disabled=true}
 finally{loading=false}
}
function endPoll(){monitor=0;clearInterval(interval);text('poll','Наблюдать 5 минут')}
action('poll',()=>{
 if(monitor)return endPoll();
 monitor=performance.now()+300000;text('poll','Завершить наблюдение');
 sample();
 interval=setInterval(()=>{if(performance.now()>=monitor){endPoll();say('Наблюдение завершено')}else if(!document.hidden)sample()},2000);
});
action('refresh',sample);
function snapshot(){save('firelamp-stats',{points,records,board:state?.profile,version:state?.fw,width:state?.width,height:state?.height})}
action('snapshot',snapshot);
let longPress;
$('refresh').title='Удерживайте для загрузки снимка';
$('refresh').onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0)return;
 clearTimeout(longPress);longPress=setTimeout(()=>{snapshot();say('Снимок сохранён')},850);
};
for(const event of ['pointercancel','pointerup','pointerleave'])$('refresh').addEventListener(event,()=>clearTimeout(longPress));
function cleanBackup(body){
 if(!body||!body.files||body.nvs||body.host||body.scope==='full'||![1,2].includes(body.format??1))throw Error('Нужна копия пресетов без сетевых настроек');
 const files={};
 for(const [key,raw] of Object.entries(body.files)){
  if(!/^\/eff\/[a-z0-9_-]{1,80}\.json$/i.test(key)||key==='/eff/controls.json')continue;
  const v=typeof raw==='string'?JSON.parse(raw):raw;
  if(!Array.isArray(v?.profiles))continue;
  const profiles=v.profiles.map((p,i)=>({
   label:'Preset '+(i+1),ctrls:Object.fromEntries(Object.entries(p.ctrls||{}).filter(([k,v])=>/^[A-Za-z][A-Za-z0-9_]{0,25}$/.test(k)&&!/(key|pass|token|ssid|phone|user|secret)/i.test(k)&&(Number.isFinite(v)||typeof v==='boolean')))
  }));
  if(profiles.length)files[key]=JSON.stringify({last_profile:0,profiles});
 }
 if(!Object.keys(files).length)throw Error('В файле нет совместимых пресетов');
 return {format:2,scope:'presets',files};
}
async function loadBackup(){
 const f=$('inFile').files[0];
 if(!f||f.size>262144)throw Error('Выберите JSON до 256 КиБ');
 return cleanBackup(JSON.parse(await f.text()));
}
action('publish',async()=>save('public-presets',await loadBackup()));
action('compare',async()=>{
 const a=await loadBackup(),b=await api('/backup');
 const current=Object.keys(b.files||{}).length?cleanBackup(b):{files:{}};
 const list=Object.entries(a.files).map(([path,body])=>path+' · '+(!current.files[path]?'добавить':current.files[path]===body?'совпадает':'изменить'));
 text('changes','Сравнение числовых параметров без имён\n'+list.join('\n'));
});
function checkImage(bytes,pro){
 const max=pro?4194304:1638400;
 if(bytes.length<288||bytes[0]!==233||!bytes[1]||bytes[1]>16||bytes[32]!==50||bytes[33]!==84||bytes[34]!==205||bytes[35]!==171)throw Error('Нужен образ приложения ESP-IDF');
 if((bytes[12]+256*bytes[13])!==(pro?9:0))throw Error('Образ для другого чипа');
 if(bytes.length>max)throw Error('Образ не помещается в стандартный слот');
 return max-bytes.length;
}
action('inspect',async()=>{
 const f=$('binary').files[0];
 if(!f||f.size>4194304)throw Error('Выберите firmware.bin до 4 МиБ');
 const bytes=new Uint8Array(await f.arrayBuffer()),pro=$('board').value.startsWith('N');
 const room=checkImage(bytes,pro);
 const version=new TextDecoder().decode(bytes.slice(48,80)).replace(/\0.*$/s,'');
 text('image','Версия на плате · '+(state?.fw||'неизвестно')+'\nВерсия файла · '+version+'\nРазмер · '+bytes.length+' байт\nОстанется в типовом слоте · '+room+' байт\nДата проверки · '+new Date().toLocaleString('ru'));
});
go(saved?.step||0);
LampGuide.mount($('hardwareGuide'),{
 read:path=>api(path),leds:Number($('w').value)*Number($('h').value),
 open:target=>{
  if(target==='wiring'){section('setup');go(1);window.scrollTo(0,0)}
  else location.href='/ir.html';
 }
});
section(location.hash==='#guide'?'guide':'setup');clock();setInterval(clock,1000);sample();
