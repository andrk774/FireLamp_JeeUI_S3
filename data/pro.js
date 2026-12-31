'use strict';
const $ = id => document.getElementById(id);
const txt = (id,s) => $(id).textContent=s;
const note = (s,error=false) => {txt('link',s);$('link').classList.toggle('bad',error)};
const make = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
const button = (text,onclick) => Object.assign(make('button',text),{onclick});
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
let lamp=null, previous=null, catalog=[], busy=false, last='', preview=null, tab='home', reading=false;
const tabScroll={};
let prefs={theme:'dark',recent:[],hits:{},scenes:[]};
try {Object.assign(prefs,JSON.parse(localStorage.getItem('firelamp.panel')||'{}'))}catch{}
function persist(){
  try {localStorage.setItem('firelamp.panel',JSON.stringify(prefs))} catch {note('Браузер не сохранил настройки',true)}
}
$('theme').value=document.documentElement.dataset.theme=prefs.theme;
$('theme').onchange=()=>{document.documentElement.dataset.theme=prefs.theme=$('theme').value;persist()};
function show(tabId){
  tabScroll[tab]=window.scrollY;
  if(tabId!=='home')liveOff();
  if(tabId!=='studio')finishGame('');
  tab=tabId;
  document.querySelectorAll('main').forEach(el=>el.hidden=el.id!==tab);
  document.querySelectorAll('[data-tab]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.tab===tab));
  if(tab==='fx') renderEffects();
  window.scrollTo(0,tabScroll[tabId]||0);
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>show(b.dataset.tab));
async function get(path,options={}){
  const c=new AbortController(), timeout=setTimeout(()=>c.abort(),options.body?30000:5000);
  try {
    const r=await fetch(path,{...options,signal:c.signal,cache:'no-store'});
    if(!r.ok) throw Error('HTTP '+r.status);
    return r;
  } finally {clearTimeout(timeout)}
}
function saveFile(name,data){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.download=name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
// Decorative palette artwork, generated locally without polling the matrix.
function paint(canvas,id,name){
  const kind=({magma:0,stars:2,waves:1,bubbles:3})[name]??id%4;
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  if(name==='balance'){
    const band=ctx.createLinearGradient(0,0,w,0);
    for(const [at,color] of [[0,'#f113d7'],[.2,'#f113d7'],[.4,'#00f6d6'],[.6,'#00f6d6'],[.8,'#f113d7'],[1,'#f113d7']])
      band.addColorStop(at,color);
    ctx.fillStyle='#130f27';ctx.fillRect(0,0,w,h);
    ctx.fillStyle=band;ctx.shadowColor='#bf4df5';ctx.shadowBlur=h*.26;
    ctx.fillRect(0,h*.32,w,h*.36);ctx.shadowBlur=0;return;
  }
  const colors=[['#461653','#ff3553','#ffab44','#fff4be'],['#101b54','#415cff','#36dadf','#e0ffe7'],['#321055','#9237e8','#f354cb','#ffd4de'],['#003b48','#008c98','#55e996','#fff2b4']][kind];
  ctx.fillStyle='#1a112a';ctx.fillRect(0,0,w,h);
  const step=w>300?9:5;
  for(let x=0;x<w;x+=step)for(let y=0;y<h;y+=step){
    const u=x/w,v=y/h,a=u*6+id*1.7;
    const k=v-.49-.19*Math.sin(a+2*Math.sin(u*3))-.08*Math.sin(11*u+id);
    let f=Math.max(0,1-Math.abs(k)*1.8);
    if(kind===2){
      const star=Math.abs(Math.sin(x*43+y*92+id)*215.31)%1;
      f=.24*f+(star>.94?1:.05);
    }
    if(kind===3){
      f=0;
      for(let j=0;j<8;j++){
        const r=Math.hypot((u-(j*.37%1))*2,v-(.46+.33*Math.sin(j*17+id)));
        f=Math.max(f,1-Math.abs(r-.09-.053*(j%4))*13);
      }
    }
    const level=Math.min(.999,Math.max(0,f*.85+.14*Math.sin(22*k+4*u)+.09*Math.cos(33*k+7*u)));
    ctx.fillStyle=colors[Math.floor(level*4)];
    ctx.globalAlpha=.3+.7*level;
    ctx.beginPath();ctx.arc(x,y,step*(.22+.26*level),0,Math.PI*2);ctx.fill();
  }
  ctx.globalAlpha=.55;ctx.filter='blur('+step*1.7+'px)';ctx.drawImage(canvas,0,0);ctx.filter='none';ctx.globalAlpha=1;
}
function tile(x){
  const b=button((x.favorite?'★ ':'')+(aliases[x.name]||x.name),()=>send('effect='+x.id));
  const art=document.createElement('canvas');art.width=180;art.height=80;art.setAttribute('aria-hidden','true');
  paint(art,x.id,x.name);b.prepend(art);b.title=aliases[x.name]||x.name;
  b.setAttribute('aria-pressed',x.id===lamp?.effect);
  return b;
}
function picks(){
  const ready=catalog.filter(x=>!reason(x)&&x.id!==lamp?.effect);
  const fav=x=>prefs.pins.includes(x.name)||lamp?.catalogPins?.includes(x.id)||x.favorite;
  const picked=[...ready.filter(fav),...ready.filter(x=>!fav(x))].slice(0,3);
  $('picks').replaceChildren(...picked.map(tile));
  layout();
}
$('all').onclick=()=>show('fx');
function track(){ $('slider').style.setProperty('--value',$('slider').value+'%') }

function update(s){
  const first=!lamp;
  const change=first||s.catalogRevision!==lamp.catalogRevision||lamp.effect!==s.effect||lamp.mic!==s.mic||lamp.width!==s.width;
  lamp=s;studioState(s,change);last=new Date().toLocaleTimeString('ru-RU');
  txt('profile',s.profile);
  document.getElementById('radioLink').hidden=s.profile!=='FireLamp Pro'||!(s.uiExpected>=5);
  txt('source',!s.pwr?'Свет выключен':s.stream?'Внешний поток':s.rising?'Рассвет':s.playlist?'Плейлист':s.source==='live'?'Кадры из браузера':s.drawing?'Студия':s.syncActive?'Синхронизация':s.demo?'Демонстрация':'Локальный эффект');
  txt('power',s.pwr?'Выключить':'Включить');
  $('power').setAttribute('aria-pressed',s.pwr);
  txt('title',aliases[s.effect_lbl]||s.effect_lbl);
  if(change){paint($('glow'),s.effect,s.effect_lbl);picks()}
  txt('detail',(s.width?s.width+' × '+s.height:'Без матрицы')+' · '+s.fps+' FPS · '+s.brtpct+' %');
  txt('sleep',s.sleep?s.sleep+' мин':'');
  if(!['slider','percent'].includes(document.activeElement?.id)){
    $('slider').value=$('percent').value=s.brtpct;
  }
  track();
  for(const id of ['power','percent','slider']) $(id).disabled=false;
  $('undo').disabled=!previous;
  if(first && s.width){$('w').value=s.width;$('h').value=s.height;calc();mapXY()}
  const metrics={'Версия':s.fw,'С начала работы':Math.floor(s.uptime_s/60)+' мин','Минимум RAM':(s.heap_min/1024).toFixed(1)+' КиБ','Свободный блок':(s.heap_block/1024).toFixed(1)+' КиБ','Свободно PSRAM':(s.psram_free/1048576).toFixed(1)+' МиБ',[s.hub75?'После лимита HUB75':'До лимита FastLED']:s.engine_bri+' / 255'};
  if(s.frameSamples)metrics['P95 · № '+(s.frameEffect??s.effect)]=(s.frameP95Us/1000).toFixed(2)+' мс · '+s.frameSamples+' кадров';
  $('bootOptions').hidden=!Number.isInteger(s.startupId);
  $('sharedCatalog').hidden=$('published').hidden=!Number.isInteger(s.catalogRevision);
  txt('bootInfo',s.startupId?'Эффект № '+s.startupId+' · '+s.startupLevel+' % при включённом свете':'Обычный запуск');
  if(sharedPreview&&sharedPreview.revision!==s.catalogRevision)resetPreview('Подборка изменена. Проверьте её заново.');
  $('health').replaceChildren(...Object.entries(metrics).map(([k,v])=>{const e=make('div',k);e.append(make('strong',v));return e}));
  $('bands').replaceChildren(...(s.bands||[]).map(n=>{let i=make('i','');i.style.height=Math.max(2,n/2.55)+'%';return i}));
  txt('audio',s.mic?'Пик '+Math.round(100*s.peak/255)+' % · Перегрузки '+s.clipped+' · Пропуски '+s.missed:'Нет свежих данных I2S');
  if(change) scenes();
  if(change && tab==='fx') renderEffects();
  note('На связи · '+last);
}
async function refresh(){
  if(busy||reading||document.hidden) return;
  reading=true;
  try {const s=await (await get('/state')).json();if(!busy) update(s)}
  catch {if(!busy) note('Нет связи'+(last?' · последний ответ '+last:''),true)}
  finally {reading=false}
}
async function send(query,remember=true,auto=false){
  if(!auto) halt();
  if(busy||!lamp) return;
  const before=lamp;
  busy=true;note('Отправка…');
  try {
    const scene=auto&&current;
    if(scene&&$('softTransition').checked&&lamp.pwr&&lamp.brtpct>2&&scene.bri>2){
      const start=lamp.brtpct, low=2;
      let sent=start,switched=false;
      async function restoreIfInterrupted(){
        const s=await (await get('/state')).json();
        if(s.pwr&&s.effect===(switched?scene.id:before.effect)&&Math.abs(s.brtpct-sent)<=1)
          await get('/cmd?brtpct='+(switched?scene.bri:start));
      }
      // Use standard brightness commands on all boards, including Lite.
      for(const part of [.5,0]){
        if(current!==scene||document.hidden){await restoreIfInterrupted();return}
        sent=Math.round(low+(start-low)*part);await get('/cmd?brtpct='+sent);await pause(130);
      }
      if(current!==scene||document.hidden){await restoreIfInterrupted();return}
      await get('/cmd?effect='+scene.id+'&brtpct='+low+'&on');
      switched=true;
      for(const part of [.5,1]){
        await pause(130);
        if(current!==scene||document.hidden){await restoreIfInterrupted();return}
        sent=Math.round(low+(scene.bri-low)*part);await get('/cmd?brtpct='+sent);
      }
    }else await get('/cmd?'+query);
    await pause(300);
    const s=await (await get('/state')).json();
    if(remember&&(before.effect!==s.effect||before.bright!==s.bright)) previous=before;
    update(s);
    const unconfirmed=LampConfirmation(query,s);
    if(unconfirmed.length){note('Ответ получен, но изменение не подтверждено: '+unconfirmed.join(', '),true);return}
    if(s.effect!==before.effect){
      prefs.recent=[s.effect,...prefs.recent.filter(x=>x!==s.effect)].slice(0,10);
      prefs.hits[s.effect]=(prefs.hits[s.effect]||0)+1;persist();
    }
  } catch {note('Состояние не подтверждено · проверьте связь',true)}
  finally {busy=false}
}
document.querySelectorAll('[data-cmd]').forEach(b=>b.onclick=()=>send(b.dataset.cmd));
$('power').onclick=()=>send(lamp.pwr?'off':'on');
$('slider').oninput=()=>{$('percent').value=$('slider').value;track()};
for(const id of ['slider','percent']) $(id).onchange=()=>{
  const n=Math.max(0,Math.min(100,Math.round(Number($(id).value))));
  $('slider').value=$('percent').value=n;
  track();$(id).blur();send('brtpct='+n);
};
$('undo').onclick=()=>{if(!busy&&previous){const s=previous;previous=null;send('effect='+s.effect+'&bright='+s.bright,false)}};
let queue=[], timer=0, until=0, remaining=0, current=null;
function halt(){
  clearTimeout(timer);timer=0;queue=[];remaining=0;current=null;
  txt('pause','Пауза');txt('now','');$('pause').disabled=true;
}
function schedule(ms){
  remaining=ms;until=Date.now()+ms;timer=setTimeout(step,ms);
}
async function step(){
  if(!queue.length||document.hidden){halt();return}
  current=queue.shift();
  const playing=current;
  txt('now','Сейчас · '+playing.label);
  $('pause').disabled=true;
  if(busy){halt();return}
  await send('effect='+playing.id+'&brtpct='+playing.bri+'&on',false,true);
  if(current!==playing)return;
  if(lamp.effect!==playing.id||!lamp.pwr||$('link').classList.contains('bad')){
    halt();note('Показ остановлен · нет подтверждения',true);return;
  }
  schedule(playing.seconds*1000);
  $('pause').disabled=false;
}
function validScene(s){
  return catalog.some(x=>x.id===s.id && x.name===s.name && !reason(x));
}
$('play').onclick=()=>{
  halt();
  if(!lamp||!prefs.scenes.length||!prefs.scenes.every(validScene))return note('Есть недоступные сцены',true);
  queue=prefs.scenes.map(s=>({...s,seconds:s.seconds||30}));
  if($('mix').checked){
    for(let i=queue.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [queue[i],queue[j]]=[queue[j],queue[i]];
    }
  }
  step();
};
$('pause').onclick=()=>{
  if(timer){clearTimeout(timer);timer=0;remaining=Math.max(1,until-Date.now());txt('pause','Продолжить')}
  else if(current){schedule(remaining);txt('pause','Пауза')}
};
$('stop').onclick=halt;
document.addEventListener('visibilitychange',()=>{if(document.hidden)halt();else refresh()});
$('export').onclick=()=>saveFile('firelamp-scenes',{format:1,scenes:prefs.scenes});
$('import').onchange=async()=>{
  try{
    const file=$('import').files[0];
    if(!file||file.size>65536)throw Error();
    const pack=JSON.parse(await file.text());
    if(pack.format!==1||!Array.isArray(pack.scenes)||!pack.scenes.length||pack.scenes.length>100)throw Error();
    const checked=pack.scenes.map(({id,name,label,bri,seconds=30})=>{
      if(!Number.isInteger(id)||typeof name!=='string'||typeof label!=='string'||label.length>36||
         !Number.isInteger(bri)||bri<0||bri>100||!Number.isInteger(seconds)||seconds<2||seconds>3600||
         !catalog.some(x=>x.id===id&&x.name===name))throw Error();
      return {id,name,label,bri,seconds};
    });
    if(confirm('Заменить список сцен? Новых сцен — '+checked.length)){
      halt();prefs.scenes=checked;persist();scenes();
    }
  }catch{note('Несовместимый список сцен',true)}
  $('import').value='';
};
function move(i,j){
  if(j<0||j>=prefs.scenes.length)return;
  halt();prefs.scenes.splice(j,0,prefs.scenes.splice(i,1)[0]);persist();scenes();
}
function scenes(){
  $('transport').hidden=!prefs.scenes.length;
  $('scenes').replaceChildren(...prefs.scenes.map((s,i)=>{
    const line=make('div','');
    const play=button(s.label,()=>send('effect='+s.id+'&brtpct='+s.bri+'&on'));
    play.disabled=!validScene(s);
    const del=button('×',()=>{halt();prefs.scenes.splice(i,1);persist();scenes()});
    del.setAttribute('aria-label','Удалить сцену '+s.label);
    const time=Object.assign(make('input',''),{type:'number',min:2,max:3600,value:s.seconds||30});
    time.onchange=()=>{time.value=s.seconds=Math.min(3600,Math.max(2,Math.floor(+time.value)));persist()};
    const label=make('label','сек.');label.prepend(time);
    const up=button('↑',()=>move(i,i-1)), down=button('↓',()=>move(i,i+1));
    up.disabled=i===0;down.disabled=i===prefs.scenes.length-1;
    up.setAttribute('aria-label','Выше');down.setAttribute('aria-label','Ниже');
    line.draggable=true;
    line.ondragstart=e=>e.dataTransfer.setData('application/x-firelamp',String(i));
    line.ondragover=e=>e.preventDefault();
    line.ondrop=e=>{e.preventDefault();const v=e.dataTransfer.getData('application/x-firelamp');if(/^\d+$/.test(v)&&+v<prefs.scenes.length)move(+v,i)};
    line.append(play,make('p',s.name+' · '+s.bri+' %'),label,make('br',''),up,down,del);return line;
  }));
}
$('save').onclick=()=>{
  if(!lamp||!catalog.some(x=>x.id===lamp.effect))return note('Выберите доступный эффект',true);
  const label=prompt('Название сцены',lamp.effect_lbl)?.trim().slice(0,36);
  if(!label)return;
  halt();prefs.scenes.unshift({seconds:30,label,id:lamp.effect,name:lamp.effect_lbl,bri:lamp.brtpct});persist();scenes();
};
const aliases={balance:'Световой балансир',spectrum:'Спектр',bouncingballs:'Мячики',fireveil:'Огненная вуаль',dawn:'Рассвет',tetris:'Тетрис',snakegame:'Змейка',arkanoid:'Арканоид',traffic:'Трафик',curtain:'Штора',patchwork:'Палитра',patterns:'Узоры',whitelight:'Белый свет',magma:'Магма',fire2012:'Огонь',rainbow2d:'Радуга',stars:'Звёзды',bubbles:'Пузыри',waves:'Волны'};
function reason(x){
  if(!lamp?.width)return 'Настройте матрицу';
  if(x.name==='spectrum'&&!lamp.mic)return 'Нет сигнала I2S';
  if(x.name==='tetris'&&lamp.width<4)return 'Нужна ширина от 4';
  return '';
}
function renderEffects(){
  const q=$('search').value.trim().toLowerCase(), f=$('filter').value;
  let rows=catalog.filter(x=>[x.id,x.name,aliases[x.name]].join(' ').toLowerCase().includes(q)
    && (!$('mood').value||group(x.name)===$('mood').value)
    && ({all:true,fit:!reason(x),fav:x.favorite,local:prefs.pins.includes(x.name),shared:lamp?.catalogPins?.includes(x.id),recent:prefs.recent.includes(x.id),music:x.name==='spectrum'})[f]);
  if(f==='recent')rows.sort((a,b)=>prefs.recent.indexOf(a.id)-prefs.recent.indexOf(b.id));
  else if($('sort').value==='name')rows.sort((a,b)=>(aliases[a.name]||a.name).localeCompare(aliases[b.name]||b.name,'ru'));
  else if($('sort').value==='hits')rows.sort((a,b)=>(prefs.hits[b.id]||0)-(prefs.hits[a.id]||0));
  txt('amount',rows.length);
  $('list').replaceChildren(...rows.map(x=>{
    const b=tile(x);
    b.append(make('small',reason(x)||('#'+x.id+(aliases[x.name]?' · '+x.name:''))));
    b.disabled=!!reason(x);return b;
  }));
}
for(const id of ['search','filter','sort']) $(id).oninput=renderEffects;
async function load(){
  try {catalog=await (await get('/catalog')).json();picks();if(tab==='fx')renderEffects();scenes()}
  catch {note('Каталог недоступен · обновите список',true)}
}
$('reload').onclick=load;
$('report').onclick=()=>{
  if(!lamp)return;
  const {fw,profile,width,height,fps,uptime_s,heap_min,heap_block,psram_free,missed,clipped}=lamp;
  saveFile('firelamp-report',{fw,profile,width,height,fps,uptime_s,heap_min,heap_block,psram_free,missed,clipped});
};
function calc(){
  const w=+$('w').value,h=+$('h').value,n=w*h,k=Math.ceil(n/170);
  txt('calc', !w||!h||!$('w').checkValidity()||!$('h').checkValidity()?'Размеры от 1 до 4096':
    n+' пикс. · '+3*n+' байт · RGB '+3*n+' каналов · E1.31 1…'+k+' · Art-Net 0…'+(k-1));
}
$('w').oninput=$('h').oninput=calc;
async function upload(file,suffix){
  const body=new FormData();body.append('restore',file);
  return get('/restore'+suffix,{method:'POST',body});
}
$('file').onchange=async()=>{
  const file=$('file').files[0];preview=null;$('restore').disabled=true;
  if(!file||file.size>262144)return txt('plan','Выберите файл до 256 КиБ');
  txt('plan','Проверка…');
  try{
    const p=await (await upload(file,'-preview')).json();
    if(file!==$('file').files[0])return;
    txt('plan',[p.different_profile?'Внимание! Другой профиль платы.':'',p.network_may_change?'Сеть и IP могут измениться.':'Без смены сети.',p.includes_nvs?'Также изменится NVS.':'',p.count+' файлов · '+p.bytes+' байт',...p.paths].filter(Boolean).join('\n'));
    preview=file;$('restore').disabled=false;
  }catch{txt('plan','Проверка не пройдена. Настройки не записаны.')}
};
$('restore').onclick=async()=>{
  if(!preview||preview!==$('file').files[0]||!confirm('Применить проверенную копию и перезагрузить лампу?'))return;
  $('restore').disabled=true;
  try{await upload(preview,'');txt('plan','Копия принята. Дождитесь перезагрузки.')}
  catch{txt('plan','Ошибка восстановления. Проверьте состояние лампы и файлы .prior.')}
};
// Studio controls are capability-based, including when new files are used on older firmware.
let noticeTimer,liveTimer,liveBusy=false,editing=false,alarmLoaded=false,editVersion=0;
function notify(msg){
  clearTimeout(noticeTimer);txt('notice',msg);$('notice').hidden=false;
  noticeTimer=setTimeout(()=>$('notice').hidden=true,3600);
}
async function studioRequest(payload){
  if(!lamp?.studio)throw Error('Нужна новая версия Pro');
  const response=await get('/studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  return response.json();
}
async function action(payload,message){
  try{
    await studioRequest(payload);
    if(!['alarm','startup','collection'].includes(payload.op))halt();
    notify(message);await refresh();return true;
  }catch(e){notify(e.message==='HTTP 409'?'Изменения на другом устройстве или занят режим. Обновите данные.':'Лампа не подтвердила действие. Проверьте связь и параметры.');return false}
}
function group(name){
  if(/tetris|snake|arkanoid|game|puzzle/i.test(name))return 'games';
  if(/fire|flame|magma|lava|torch|candle|spark/i.test(name))return 'fire';
  if(/spectrum|audio|music/i.test(name))return 'audio';
  if(/balance|wave|cloud|dawn|star|rain|snow|ocean|aqua|bubble|white|aurora/i.test(name))return 'calm';
  return 'other';
}
let sharedPreview=null;
function resetPreview(note=''){
  sharedPreview=null;$('publishPins').disabled=true;txt('diffPins',note);
}
function startup(id){
  if(id&&(!lamp.brtpct||reason(catalog.find(e=>e.id===id)||{})))return notify('Выберите доступный эффект и ненулевую яркость');
  action({op:'startup',before:lamp.startupId,beforeLevel:lamp.startupLevel,id,level:id?lamp.brtpct:100},'Настройка запуска сохранена');
}
$('setBoot').onclick=()=>startup(lamp.effect);
$('clearBoot').onclick=()=>startup(0);
$('reviewPins').onclick=()=>{
  const ids=catalog.filter(e=>prefs.pins.includes(e.name)).map(e=>e.id);
  const old=lamp.catalogPins||[];
  if(ids.length>32||ids.length!==prefs.pins.length)return resetPreview('Проверьте избранное. Допустимо до 32 доступных эффектов.');
  if(JSON.stringify(old)===JSON.stringify(ids))return resetPreview('Нет изменений');
  const names=rows=>rows.map(id=>catalog.find(e=>e.id===id)?.name||'№ '+id).join(', ')||'—';
  sharedPreview={op:'collection',revision:lamp.catalogRevision,ids};
  txt('diffPins','Добавить · '+names(ids.filter(i=>!old.includes(i)))+' / Удалить · '+names(old.filter(i=>!ids.includes(i)))+' / Итог · '+names(ids));
  $('publishPins').disabled=false;
};
$('publishPins').onclick=async()=>{
  if(!sharedPreview)return;
  const changes=sharedPreview;resetPreview();
  if(await action(changes,'Подборка опубликована'))$('filter').value='shared';
  renderEffects();
};
prefs.pins??=[];prefs.rooms??=[];
$('mood').value=prefs.mood||'';
$('mood').onchange=()=>{prefs.mood=$('mood').value;persist();renderEffects()};
function pinLabel(){
  const active=prefs.pins.includes(lamp?.effect_lbl);
  txt('pin',active?'★ Убрать текущий':'☆ Добавить текущий');
  $('pin').setAttribute('aria-pressed',active);$('pin').disabled=!lamp;
}
$('pin').onclick=()=>{
  const name=lamp.effect_lbl;
  prefs.pins=prefs.pins.includes(name)?prefs.pins.filter(x=>x!==name):[name,...prefs.pins];
  resetPreview();persist();pinLabel();renderEffects();picks();
};
for(const key of ['motion','showQuick','showTimer','showScenes']){
  const input=$(key);input.checked=prefs[key]!==false;
  input.onchange=()=>{prefs[key]=input.checked;persist();layout()};
}
function layout(){
  document.body.classList.toggle('motion',$('motion').checked);
  $('timer').hidden=!$('showTimer').checked;
  $('playlist').hidden=!$('showScenes').checked;
  $('quick').hidden=!$('showQuick').checked||!$('picks').childElementCount;
}
layout();
function liveOff(){
  clearInterval(liveTimer);liveTimer=null;$('frame').hidden=true;
  $('live').setAttribute('aria-pressed','false');txt('liveNote','');
}
async function liveFrame(){
  if(liveBusy||!liveTimer||tab!=='home'||document.hidden)return;
  liveBusy=true;
  try{
    const raw=new Uint8Array(await (await get('/frame')).arrayBuffer());
    if(!liveTimer)return;
    const [w,h]=raw;
    if(!w||!h||w>32||h>32||raw.length!==2+3*w*h){
      $('frame').hidden=true;txt('liveNote',lamp.pwr?'Ожидание кадра…':'Свет выключен');return;
    }
    const canvas=$('frame');canvas.width=w;canvas.height=h;
    const frame=new ImageData(w,h);
    for(let i=0;i<w*h;i++)frame.data.set([raw[2+i*3],raw[3+i*3],raw[4+i*3],255],4*i);
    canvas.getContext('2d').putImageData(frame,0,0);canvas.hidden=false;
    txt('liveNote',w+' × '+h+' · кадр до регулировки яркости');
  }catch{liveOff();notify('Нет связи с матрицей')}
  finally{liveBusy=false}
}
$('live').onclick=()=>{
  if(liveTimer)return liveOff();
  $('live').setAttribute('aria-pressed','true');liveTimer=setInterval(liveFrame,400);liveFrame();
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)liveOff()});
async function params(){
  const id=lamp.effect,version=++editVersion;
  txt('sliders','Загружаю…');
  try{
    const {controls}=await studioRequest({op:'params',id});
    if(!Array.isArray(controls)||controls.some(c=>!LampControlValue(c,c.value)))throw new Error('Invalid parameter schema');
    if(version!==editVersion||lamp.effect!==id)return;
    $('sliders').replaceChildren();
    if(!controls.length)txt('sliders','У эффекта нет настраиваемых параметров');
    controls.forEach((c,idx)=>{
      const label=make('label',c.label),value=make('output',c.value),range=make('input','');
      Object.assign(range,{type:'range',min:c.min,max:c.max,value:c.value});
      label.append(value,range);$('sliders').append(label);
      range.oninput=()=>value.textContent=range.value;
      range.onchange=async()=>{
        range.disabled=true;
        try{
          const requested=+range.value;
          if(!LampControlValue(c,requested))throw new Error('Invalid parameter value');
          const reply=await studioRequest({op:'set',id,idx,previous:c.value,value:requested});
          if(!LampControlValue(c,reply.controls?.[idx]?.value)||reply.controls[idx].value!==requested)throw new Error('Unconfirmed value');
          c.value=reply.controls[idx].value;
        }catch(e){notify(e.message==='HTTP 409'?'Настройки изменились на другом устройстве. Откройте их заново.':'Значение не применено. Откройте настройки эффекта заново.')}
        finally{range.disabled=false;range.value=value.textContent=c.value}
      };
    });
  }catch{if(version===editVersion)txt('sliders','Лампа занята. Закройте и откройте настройки ещё раз.')}
}
$('edit').onclick=()=>{
  editing=!editing;$('sliders').hidden=!editing;$('edit').setAttribute('aria-expanded',editing);
  if(editing)params();
};
for(const [i,name] of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].entries()){
  const b=button(name,()=>b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true'));
  b.dataset.bit=1<<((i+1)%7);b.setAttribute('aria-pressed',false);$('week').append(b);
}
let alarmRevision,dirtyAlarm=false,dirtyBoard=false;
for(const id of ['wake','minutes','target'])$(id).addEventListener('input',()=>dirtyAlarm=true);
$('week').addEventListener('click',()=>dirtyAlarm=true);
window.addEventListener('beforeunload',e=>{if(dirtyAlarm||dirtyBoard){e.preventDefault();e.returnValue=''}});
function loadAlarm(a){
  alarmRevision=a.revision;
  const pad=n=>String(n).padStart(2,'0');
  $('wake').value=pad(Math.floor(a.minute/60))+':'+pad(a.minute%60);
  $('minutes').value=a.duration;$('target').value=a.target;
  for(const b of $('week').children)b.setAttribute('aria-pressed',!!(a.days & +b.dataset.bit));
  alarmLoaded=true;
}
$('storeAlarm').onclick=async()=>{
  const days=Array.from($('week').children).reduce((m,b)=>b.getAttribute('aria-pressed')==='true'?m|+b.dataset.bit:m,0);
  if(!days||!$('wake').value||!['minutes','target'].every(k=>$(k).value&&$(k).checkValidity()))return notify('Выберите дни и проверьте время и яркость');
  const [h,m]=$('wake').value.split(':').map(Number);
  if(await action({op:'alarm',revision:alarmRevision,days,minute:60*h+m,duration:+$('minutes').value,target:+$('target').value},'Расписание сохранено на лампе')){dirtyAlarm=false;alarmLoaded=false;await refresh()}
};
$('noAlarm').onclick=async()=>{
  const a={...lamp.alarm,days:0};
  if(await action({op:'alarm',...a,revision:alarmRevision},'Расписание отключено')){dirtyAlarm=false;alarmLoaded=false;await refresh()}
};
$('autoplay').onclick=()=>{
  if(!prefs.scenes.length||prefs.scenes.length>32||!prefs.scenes.every(validScene))return notify('Выберите от 1 до 32 доступных сцен');
  const steps=prefs.scenes.map(s=>({id:s.id,sec:s.seconds||30,bri:s.bri}));
  if($('mix').checked)for(let i=steps.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));[steps[i],steps[j]]=[steps[j],steps[i]];
  }
  action({op:'queue',steps},'Очередь передана на лампу');
};
$('abort').onclick=$('clearArt').onclick=()=>action({op:'stop'},'Автоматический показ остановлен');
$('stop').onclick=()=>{halt();if(lamp?.playlist)$('abort').click()};
function studioState(s,change){
  pinLabel();document.querySelectorAll('.proOnly').forEach(el=>el.hidden=!s.studio);
  if(s.studio){
    if(!alarmLoaded&&s.alarm)loadAlarm(s.alarm);
    txt('clockState',s.clockOk?(s.alarm?.days?'Расписание включено':'Расписание выключено'):'Нет точного времени. Проверьте NTP и часовой пояс.');
    if(editing&&change)params();
    txt('drawingHint','Холст до 32 × 32 масштабируется на всю матрицу. Для показа включите свет. Кнопка «К эффекту» снимает рисунок.');
  }
  $('running').hidden=!(s.drawing||s.rising||s.playlist);
  txt('runningText',s.drawing?'Рисунок на матрице':s.rising?'Идёт рассвет':'Очередь на лампе · '+s.position+' / '+s.playlist);
  if(s.width&&s.height&&!initialized)setupBoard(s.width,s.height);
}
function rooms(){
  $('rooms').replaceChildren(...prefs.rooms.map(({name,host},i)=>{
    const row=make('div',''),link=make('a',name+' · '+host);
    if(!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host))return row;
    row.className='row between';link.href='http://'+host+'/pro.html';link.target='_blank';link.rel='noopener noreferrer';
    row.append(link,button('Удалить',()=>{prefs.rooms.splice(i,1);persist();rooms()}));return row;
  }));
}
$('addRoom').onclick=()=>{
  const name=$('room').value.trim(),host=$('host').value.trim();
  if(!name||!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host))return notify('Введите комнату и адрес без http://');
  try{new URL('http://'+host)}catch{return notify('Проверьте адрес')}
  prefs.rooms.push({name,host});persist();rooms();$('room').value=$('host').value='';
};
rooms();
$('message').oninput=()=>txt('banner',$('message').value||'FireLamp');
$('message').oninput();
$('tell').onclick=async()=>{
  const text=$('message').value.trim();if(!text)return;
  try{await get('/cmd?msg='+encodeURIComponent(text));notify('Команда отправлена. Для показа нужен модуль текста.')}
  catch{notify('Не удалось передать текст')}
};
const board=$('board'),brush=board.getContext('2d',{willReadFrequently:true});
let initialized=false,historyPixels=[],game=null;
function setupBoard(w,h){
  initialized=true;
  board.width=Math.min(32,w);board.height=Math.min(32,h);
  board.style.maxWidth=Math.min(460,460*board.width/board.height)+'px';
  board.style.height='auto';
  board.style.display='block';
  board.style.maxHeight='none';
  historyPixels=[];txt('resolution',board.width+' × '+board.height);
  brush.fillStyle='#000';brush.fillRect(0,0,board.width,board.height);
}
function remember(){
  historyPixels.push(brush.getImageData(0,0,board.width,board.height));
  if(historyPixels.length>12)historyPixels.shift();
}
function editBoard(draw){
  if(game)return notify('Сначала завершите игру');
  dirtyBoard=true;initialized=true;remember();draw();
}
function pen(e){
  const r=board.getBoundingClientRect();
  const x=Math.floor((e.clientX-r.left)*board.width/r.width),y=Math.floor((e.clientY-r.top)*board.height/r.height);
  brush.fillStyle=$('ink').value;brush.fillRect(x,y,1,1);
}
let brushX=0,brushY=0;
board.onkeydown=e=>{
  if(game||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' ','Enter'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  brushX=Math.max(0,Math.min(board.width-1,brushX+(e.key==='ArrowRight')-(e.key==='ArrowLeft')));
  brushY=Math.max(0,Math.min(board.height-1,brushY+(e.key==='ArrowDown')-(e.key==='ArrowUp')));
  const mark=e.key===' '||e.key==='Enter';
  if(mark)editBoard(()=>{brush.fillStyle=$('ink').value;brush.fillRect(brushX,brushY,1,1)});
  txt('cursor','Столбец '+(brushX+1)+' · строка '+(brushY+1)+(mark?' · нанесён цвет '+$('ink').value:''));
};
board.onpointerdown=e=>editBoard(()=>{board.setPointerCapture(e.pointerId);pen(e)});
board.onpointermove=e=>{if(!game&&board.hasPointerCapture(e.pointerId))pen(e)};
$('back').onclick=()=>{if(!game&&historyPixels.length)brush.putImageData(historyPixels.pop(),0,0)};
for(const color of ['#ff6844','#ffba3f','#a7ef55','#44e0ca','#697bff','#c455ff','#ff4b99','#ffffff','#000000']){
  const b=button('',()=>$('ink').value=color);b.style.background=color;b.setAttribute('aria-label','Цвет '+color);$('swatches').append(b);
}
function solid(color){brush.fillStyle=color;brush.fillRect(0,0,board.width,board.height)}
$('erase').onclick=()=>editBoard(()=>solid('#000'));
$('fill').onclick=()=>editBoard(()=>solid($('ink').value));
$('gradient').onclick=()=>editBoard(()=>{
  const grad=brush.createLinearGradient(0,0,board.width,board.height);
  grad.addColorStop(0,$('ink').value);grad.addColorStop(1,$('end').value);solid(grad);
});
$('split').onclick=()=>editBoard(()=>{
  solid($('ink').value);brush.fillStyle=$('end').value;
  brush.fillRect(Math.floor(board.width/2),0,board.width,board.height);
});
const stamps={heart:[0,54,127,127,62,28,8],sun:[42,28,62,127,62,28,42],star:[8,8,127,62,28,54,34]};
for(const [id,mask] of Object.entries(stamps))$(id).onclick=()=>editBoard(()=>{
  solid('#000');brush.fillStyle=$('ink').value;
  const size=Math.max(1,Math.floor(Math.min(board.width,board.height)/7));
  mask.forEach((row,y)=>{for(let x=0;x<7;x++)if(row&(1<<x))
    brush.fillRect(Math.floor((board.width-size*7)/2)+size*x,Math.floor((board.height-size*7)/2)+size*y,size,size)});
});
$('png').onclick=()=>{const a=make('a','');a.href=board.toDataURL();a.download='FireLamp.png';a.click()};
function picture(){
  const data=brush.getImageData(0,0,board.width,board.height).data;
  let rgb='';
  for(let i=0;i<data.length;i++)if(i%4!==3)rgb+=data[i].toString(16).padStart(2,'0');
  return {op:'paint',w:board.width,h:board.height,rgb};
}
$('apply').onclick=async()=>{
  if(!lamp?.pwr)return notify('Сначала включите свет');
  if(lamp.stream)return notify('Сначала остановите внешний поток');
  if(await action(picture(),'Рисунок передан на лампу')){if(game)game.mirror=true}
};
function food(){
  const free=[];
  for(let i=0;i<board.width*board.height;i++)if(!game.body.includes(i))free.push(i);
  return free[Math.floor(Math.random()*free.length)];
}
function finishGame(msg){
  if(!game)return;
  clearInterval(game.timer);
  const mirror=game.mirror;game.mirror=false;
  game=null;$('arrows').hidden=$('finish').hidden=true;$('snakeGame').hidden=false;
  txt('score',msg);$('back').click();
  if(mirror)studioRequest({op:'stop'}).catch(()=>notify('Проверьте режим матрицы'));
}
function playSnake(){
  const g=game,w=board.width,h=board.height;
  const from=g.body[0],x=from%w,y=Math.floor(from/w);
  g.dir=g.next;
  const next=(x+[1,0,-1,0][g.dir]+w)%w+((y+[0,1,0,-1][g.dir]+h)%h)*w;
  if(next!==g.food)g.body.pop();
  if(g.body.includes(next))return finishGame('Игра окончена · '+g.points);
  g.body.unshift(next);
  if(next===g.food){g.points++;g.food=food();if(g.food===undefined)return finishGame('Победа!')}
  solid('#03040b');
  const dot=(v,c)=>{brush.fillStyle=c;brush.fillRect(v%w,Math.floor(v/w),1,1)};
  g.body.forEach((v,i)=>dot(v,i?'#55bea0':'#d6ff8a'));dot(g.food,'#ff7956');
  txt('score','Счёт · '+g.points+' · управление стрелками');
  if(!lamp?.pwr)g.mirror=false;
  if(g.mirror&&!g.pending){
    g.pending=true;
    studioRequest(picture()).catch(()=>{g.mirror=false;notify('Передача игры прервана')}).finally(()=>g.pending=false);
  }
}
$('snakeGame').onclick=()=>{
  if(game)return;
  if(board.width<4||board.height<4)return notify('Для игры нужно не менее 4 × 4');
  remember();game={body:[2,1,0],dir:0,next:0,points:0};game.food=food();
  $('arrows').hidden=$('finish').hidden=false;$('snakeGame').hidden=true;
  game.timer=setInterval(playSnake,300);playSnake();
};
function turn(n){if(game&&n>=0&&n!==(game.dir+2)%4)game.next=n}
for(const b of document.querySelectorAll('[data-dir]'))b.onclick=()=>turn(+b.dataset.dir);
window.addEventListener('keydown',e=>{
  const dir=['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].indexOf(e.key);
  if(game&&dir>=0&&!e.target.matches('input,select')){e.preventDefault();turn(dir)}
});
$('finish').onclick=()=>finishGame('');
document.addEventListener('visibilitychange',()=>{if(document.hidden)finishGame('Игра завершена')});
const wheel=$('wheel'),dial=wheel.getContext('2d',{willReadFrequently:true});
for(let angle=0;angle<360;angle++){
  dial.beginPath();dial.moveTo(83,83);dial.arc(83,83,82,angle*Math.PI/180,(angle+1.7)*Math.PI/180);
  dial.fillStyle='hsl('+angle+' 100% 50%)';dial.fill();
}
const haze=dial.createRadialGradient(83,83,0,83,83,82);
haze.addColorStop(0,'#fff');haze.addColorStop(1,'#fff0');dial.fillStyle=haze;
dial.beginPath();dial.arc(83,83,82,0,Math.PI*2);dial.fill();
function pick(e){
  const r=wheel.getBoundingClientRect(),x=(e.clientX-r.left)*166/r.width,y=(e.clientY-r.top)*166/r.height;
  if(Math.hypot(x-83,y-83)>81)return;
  $('ink').value='#'+Array.from(dial.getImageData(x,y,1,1).data.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('');
}
wheel.onpointerdown=e=>{wheel.setPointerCapture(e.pointerId);pick(e)};
wheel.onpointermove=e=>{if(wheel.hasPointerCapture(e.pointerId))pick(e)};
const palettes={'Заря':['#45195c','#a13572','#e25640','#fcab46','#ffec87'],'Океан':['#0d1250','#2228b5','#357ae4','#26e4c5','#adffdb'],'Лес':['#113229','#187a50','#65b870','#c4e435','#fae488']};
function palette(){
  const colors=palettes[$('palette').value];
  $('colors').replaceChildren(...colors.map(c=>{
    const b=button('',()=>$('ink').value=c);b.style.background=c;b.setAttribute('aria-label','Кисть '+c);return b;
  }));
  $('ink').value=colors[0];$('end').value=colors.at(-1);
}
for(const name of Object.keys(palettes))$('palette').append(new Option(name,name));
$('palette').onchange=palette;
palette();
if(prefs.pair){$('ink').value=prefs.pair[0];$('end').value=prefs.pair[1]}
$('rememberColors').onclick=()=>{prefs.pair=[$('ink').value,$('end').value];persist();notify('Пара сохранена для следующего запуска')};
function zonePreview(){
  $('zonePreview').style.background='linear-gradient(90deg,'+$('z0').value+' 50%,'+$('z1').value+' 50%)';
}
for(const [i,title] of ['Левая','Правая'].entries()){
  const line=make('label',title),color=make('input',''),mode=make('select',''),speed=make('input','');
  Object.assign(color,{id:'z'+i,type:'color',value:i?'#6946ff':'#ff863e'});
  Object.assign(speed,{id:'speed'+i,type:'range',min:1,max:8,value:3});
  mode.id='mode'+i;
  for(const label of ['Свечение','Дыхание','Волна'])mode.append(new Option(label));
  mode.selectedIndex=i+1;
  color.oninput=zonePreview;
  color.setAttribute('aria-label',title+' · цвет');mode.setAttribute('aria-label',title+' · режим');speed.setAttribute('aria-label',title+' · скорость');
  line.append(color,mode);$('zoneForms').append(line,speed);
}
zonePreview();
$('endZones').onclick=()=>$('clearArt').click();
$('sendZones').onclick=()=>{
  if(!lamp.pwr||lamp.width<2||lamp.stream)return notify('Включите матрицу шириной от двух пикселей и остановите поток');
  finishGame('');
  const zones=[0,1].map(i=>({rgb:$('z'+i).value.slice(1),speed:+$('speed'+i).value,mode:$('mode'+i).selectedIndex}));
  action({op:'zones',zones},'Зоны включены');
};
prefs.art??=[];
function importPicture(image){
  editBoard(()=>{
    solid('#000');brush.imageSmoothingEnabled=false;
    const k=Math.min(board.width/image.naturalWidth,board.height/image.naturalHeight);
    const w=Math.max(1,Math.round(image.naturalWidth*k)),h=Math.max(1,Math.round(image.naturalHeight*k));
    brush.drawImage(image,Math.floor((board.width-w)/2),Math.floor((board.height-h)/2),w,h);
  });
}
function sketches(){
  $('sketches').replaceChildren(...prefs.art.map(({name,src},i)=>{
    const card=make('div',''),image=new Image();
    if(!src.startsWith('data:image/png;base64,'))return card;
    image.src=src;image.alt='';
    const load=button(name,()=>importPicture(image));load.prepend(image);
    const remove=button('Удалить',()=>{
      if(!confirm('Удалить рисунок «'+name+'»?'))return;
      prefs.art.splice(i,1);persist();sketches();
    });
    card.append(load,remove);return card;
  }));
}
sketches();
$('keepPicture').onclick=()=>{
  if(prefs.art.length>=12)return notify('В галерее уже 12 работ. Освободите место.');
  const name=prompt('Название рисунка','Эскиз '+(prefs.art.length+1))?.trim().slice(0,32);
  if(name){prefs.art.unshift({name,src:board.toDataURL()});persist();sketches();dirtyBoard=false}
};
$('photoPick').onclick=()=>$('photo').click();
$('photo').onchange=async()=>{
  const file=$('photo').files[0];$('photo').value='';if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8388608)return notify('Выберите PNG, JPEG или WebP до 8 МиБ');
  const image=new Image();image.src=URL.createObjectURL(file);
  try{await image.decode();importPicture(image)}catch{notify('Не удалось прочитать изображение')}
  finally{URL.revokeObjectURL(image.src)}
};

calc();show('home');load();refresh();
setInterval(refresh,2500);

function engineering(){
  const count=Math.round(+$('length').value*+$('density').value);
  const amps=count*+$('current').value/1000, margin=+$('supply').value-amps;
  txt('powerPlan',['length','density','current','supply'].every(id=>$(id).checkValidity()&&+$(id).value>0)&&count?
    count+' шт. · белый '+amps.toFixed(2)+' А · '+(margin<0?'не хватает ':'запас ')+Math.abs(margin).toFixed(2)+' А':'Проверьте значения');
}
for(const id of ['length','density','current','supply']) $(id).oninput=engineering;
engineering();
let xy=[];
function mapXY(){
  const w=+$('w').value,h=+$('h').value,vertical=$('vertical').checked;
  $('mapFile').disabled=true;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>16384||Math.max(w,h)>4096)
    return txt('layout','Для предпросмотра выберите от 1 до 16 384 пикселей');
  xy=Array.from({length:h},(_,y)=>Array.from({length:w},(_,x)=>{
    const a=$('mirrorX').checked?w-1-x:x, b=$('mirrorY').checked?h-1-y:y;
    const line=vertical?a:b,index=vertical?b:a,span=vertical?h:w;
    return line*span+($('snake').checked&&line%2?span-1-index:index);
  }));
  const pad=String(w*h-1).length+1;
  txt('layout',xy.map(row=>row.map(n=>String(n).padStart(pad)).join('')).join('\n'));
  $('mapFile').disabled=false;
}
$('mapFile').onclick=()=>saveFile('xy',{width:xy[0].length,height:xy.length,map:xy});
for(const id of ['w','h','snake','vertical','mirrorX','mirrorY']) $(id).addEventListener('input',mapXY);
mapXY();
$('controls').onclick=async()=>{
  try{
    const id=lamp.effect_lbl;
    const manifest=await (await get('/eff/controls.json')).json();
    txt('params',id+'\n'+manifest[id].ctrls.map(c=>[c.title||c.label,
      (c.min??1)+'…'+(c.max??10), c.smin>c.smax?'обратная шкала':'',c.value==null?'':'по умолчанию '+c.value].filter(Boolean).join(' · ')).join('\n'));
  }catch{txt('params','Параметры недоступны')}
};
async function compare(){
  const left=$('leftCopy').files[0],right=$('rightCopy').files[0];
  if(!left||!right)return txt('changes','Выберите обе копии');
  try{
    const read=async file=>{
      if(file.size>262144)throw Error();
      const {files,nvs={}}=JSON.parse(await file.text());
      if(!files||typeof files!=='object'||Array.isArray(files))throw Error();
      return new Map([...Object.entries(files),...Object.entries(nvs).map(([key,v])=>['NVS '+key,JSON.stringify(v)])]);
    };
    const a=await read(left),b=await read(right);
    const changes=[...new Set([...a.keys(),...b.keys()])].filter(k=>a.get(k)!==b.get(k))
      .map(k=>(!a.has(k)?'+ ':!b.has(k)?'− ':'≈ ')+k);
    txt('changes',changes.join('\n')||'Одинаковые разделы');
  }catch{txt('changes','Нужны две копии FireLamp до 256 КиБ')}
}
$('leftCopy').onchange=$('rightCopy').onchange=compare;

// Horizontal swipe changes an effect. Vertical scrolling stays native.
let startGesture;
$('art').addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.target.closest('button'))return;
  startGesture=[e.pointerId,e.clientX,e.clientY];
});
$('art').addEventListener('pointercancel',()=>startGesture=null);
$('art').addEventListener('pointerup',e=>{
  if(!startGesture||e.pointerId!==startGesture[0])return;
  const [,x,y]=startGesture;startGesture=null;
  const dx=e.clientX-x;
  if(Math.abs(dx)>70&&Math.abs(dx)>2*Math.abs(e.clientY-y)&&!busy&&lamp)send(dx<0?'next':'prev');
});
if(location.protocol==='https:'&&'serviceWorker' in navigator)
  navigator.serviceWorker.register('/lamp-sw.js').catch(()=>{});

// Fast local switching, also available without a pointer.
document.addEventListener('keydown',e=>{
  if(!e.altKey||e.ctrlKey||e.metaKey||e.repeat||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  const button=document.querySelectorAll('nav [data-tab]')[Number(e.key)-1];
  if(button){e.preventDefault();button.click();button.focus()}
  if(e.code==='KeyP'){e.preventDefault();$('power').click()}
});
function viewMode(){
  const simple=prefs.simple===true;
  document.body.classList.toggle('simple-panel',simple);
  $('simpleMode').setAttribute('aria-pressed',String(simple));
  txt('simpleMode',simple?'Все функции':'Простой режим');
}
$('simpleMode').onclick=()=>{prefs.simple=!prefs.simple;viewMode();persist()};
viewMode();
const compactToggle=document.getElementById('compactToggle');
if(compactToggle){
  compactToggle.checked=!!prefs.compact;
  document.body.classList.toggle('compact',!!prefs.compact);
  compactToggle.onchange=()=>{prefs.compact=compactToggle.checked;document.body.classList.toggle('compact',prefs.compact);persist()};
}

const focusTab=new URLSearchParams(location.search).get('focus');
if(focusTab&&$(focusTab)?.tagName==='MAIN')show(focusTab);
