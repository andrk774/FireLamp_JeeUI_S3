
'use strict';
const {icon,mark,lamp}=Visuals;
const $=s=>document.querySelector(s);
const app=$('#app'),overlay=$('#overlay'),notice=$('#notice');
const esc=s=>String(s).replace(/[&"'<>\u0000]/g,c=>({'&':'&amp;','"':'&quot;',"'":'&#39;','<':'&lt;','>':'&gt;'}[c]||''));
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');
const library={
 on:['Питание','power','switch'],bri:['Яркость','sun','slider'],color:['Цвет','color','color'],
 fx:['Эффект','magic','fx'],sleep:['Таймер сна','clock','timer'],sx:['Скорость','config','slider'],ix:['Масштаб','config','slider']
};
const templates={switch:['Выключатель','power'],slider:['Ползунок','config'],color:['Цвет RGB','color'],gauge:['Значение','graph'],player:['Плеер','play'],text:['Текст','edit']};
function widget(key){
 const [title,,type]=library[key];return {title,type,key,min:0,max:255};
}
function widgets(kind){
 if(kind==='legacy')return [];
 return ['on','bri','color','fx','sleep'].map(widget);
}
const defaults=()=>({projects:[{id:'demo',kind:'demo',name:'Гостиная',widgets:widgets('demo')}],active:'demo',interval:8});
let db;try{db=JSON.parse(localStorage.getItem('firelamp.v1'))}catch(ignore){}
if(!db||!Array.isArray(db.projects)||!db.projects.some(p=>p.id===db.active))db=defaults();
function save(){
 try{localStorage.setItem('firelamp.v1',JSON.stringify(db))}catch(ignore){if(window.Native)toast('Не удалось сохранить настройки на телефоне')}
}
const demoEffects=['Закат','Сияние','Пламя','Океан','Космос'];
const initial={on:true,bri:184,fx:0,sleep:0,color:null,sx:108,ix:128};
let page='home',editing=false,current=db.projects.find(p=>p.id===db.active);
let data={},effects=[],latestError='',busy=false,connected=false,revision=0,toastId,timerId,touching=false;
let demoState=Object.assign({},initial,current.demo||{}),expires=0;

const calls=new Map();
window.nativeResult=(id,status,text)=>{
 const job=calls.get(String(id)); if(!job)return;
 calls.delete(String(id));clearTimeout(job.timeout);
 if(status>=200&&status<300){job.resolve(String(text));return}
 if(job.radio && [400,409,503].includes(status)){
  let detail;
  try{detail=JSON.parse(text).error}catch(ignore){}
  if(typeof detail==='string'&&detail)return job.reject(Object.assign(new Error(detail.slice(0,280)),{status}));
 }
 const msg={401:'Проверьте пароль или токен',403:'Доступ запрещён',409:'Команда недоступна в текущем режиме',404:'Проверьте адрес и тип устройства',400:'Сервер отклонил запрос'};
 job.reject(Object.assign(new Error(msg[status]||(status?'Ошибка HTTP '+status:'Нет связи. Проверьте адрес и Wi-Fi.')),{status}));
};
function request(method,url,body,key){
 if(!window.Native)return Promise.reject(new Error('Связь с устройством доступна в APK'));
 return new Promise((resolve,reject)=>{
  const id=uid();
  calls.set(id,{resolve,reject,radio:url.endsWith('/radio'),timeout:setTimeout(()=>window.nativeResult(id,0,''),15000)});
  try{Native.request(id,method,url,body||'',key)}catch(e){window.nativeResult(id,0,'')}
 });
}
function toast(msg){
 notice.textContent=msg;notice.hidden=false;clearTimeout(toastId);
 toastId=setTimeout(()=>notice.hidden=true,3500);
}
function close(){overlay.hidden=true;overlay.innerHTML='';document.body.classList.remove('locked')}
function sheet(title,html){
  overlay.hidden=false;document.body.classList.add('locked');
 overlay.innerHTML=`<section role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="row sheetHead"><h2>${esc(title)}</h2>${btn('close',icon('x'),'square','Закрыть')}</div>${html}</section>`;
}
function btn(action,content,cls='',label='',disabled=false){
 return `<button type="button" class="${cls}" data-action="${esc(action)}" ${label?'aria-label="'+esc(label)+'"':''} ${disabled?'disabled':''}>${content}</button>`;
}
function primary(action,title,sym='plus'){return btn(action,icon(sym)+esc(title),'primary')}
function pick(action,sym,title,hint='',checked=false){
 return btn(action,`${icon(sym)}<span>${esc(title)}${hint?'<small>'+esc(hint)+'</small>':''}</span>${icon(checked?'check':'right')}`,'pick'+(checked?' selected':''));
}
function loadProject(p){
 revision++;current=p;db.active=p.id;editing=false;page='home';connected=false;busy=false;latestError='';data={};effects=[];
 if(p.kind==='demo'){
  effects=demoEffects;data=demoState;connected=true;
 }
 save();close();render();refresh();
}
function nav(name){
 editing=false;page=name;close();render();window.scrollTo(0,0);
 if(name==='home'&&!connected)refresh();
}
function blocked(){return touching||!overlay.hidden||editing||document.hidden||page!=='home'}
async function sync(key,value,manual=false){
 const p=current,rev=revision;
 if(busy||p.kind==='demo')return;
 busy=true;
 if(!connected||manual||key)render();
 try{
  if(key){
   await Device.write(p,key,value,request);
   await new Promise(resolve=>setTimeout(resolve,240));
  }
  if(rev!==revision)return;
  const state=await Device.read(p,request);
  if(rev!==revision)return;
  data=state;connected=true;latestError='';
  if(p.kind==='fire'&&(!effects.length||manual)){
   try{const items=await Device.effects(p,request);if(rev===revision)effects=items}
   catch(ignore){if(rev===revision){effects=[];toast('Список эффектов недоступен')}}
  }
  if(manual&&rev===revision)toast('Состояние обновлено');
 }catch(e){
  if(rev!==revision)return;
  latestError=e.message||'Нет ответа от устройства';connected=false;
 }finally{
  if(rev===revision){
   busy=false;
   if(!touching&&page==='home'&&!editing)render();
   schedule();
  }
 }
}
function schedule(){
 clearTimeout(timerId);
 if(current.kind!=='demo'&&db.interval)timerId=setTimeout(()=>{if(blocked()||busy)schedule();else sync()},db.interval*1000);
}
function refresh(manual=false){
 if(current.kind==='demo'){clearTimeout(timerId);return}
 sync(null,null,manual);
}
function send(key,value){
 if(busy||!connected||editing)return;
 close();
 if(current.kind!=='demo'){sync(key,value);return}
 if(key==='fx')demoState.color=null;
 if(key==='sleep')expires=value?Date.now()+60000*value:0;
 demoState[key]=value;data=demoState;render();
}
setInterval(()=>{
 if(!expires)return;
 const n=Math.max(0,Math.ceil((expires-Date.now())/60000));
 if(n===demoState.sleep)return;
 demoState.sleep=n;
 if(!n){demoState.on=false;expires=0}
 if(current.kind==='demo'&&!blocked())render();
},1000);
document.addEventListener('visibilitychange',()=>{if(!blocked()){render();refresh()}});
const pretty=p=>p.kind==='demo'?'Демонстрация':p.kind==='legacy'?'Blynk Legacy':'FireLamp';
const tvIcon='<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg>';
let radioView=null,radioOutput='phone';
function mountRadio(){
 const project=current;
 const phone=window.Native&&typeof Native.radio==='function'?raw=>Native.radio(raw):null;
 const lamp=project.kind==='fire'?async command=>{
  const path=command?'/radio':'/radio/status';
  const raw=await request(command?'POST':'GET',project.base+path,command?JSON.stringify(command):'',project.id);
  try{return JSON.parse(raw)}catch(ignore){throw Error('Лампа не поддерживает радио. Проверьте прошивку Pro.')}
 }:null;
 radioView=FireRadio.mount($('#radio-panel'),{app:true,lamp,phone,name:project.name,
  output:radioOutput,change:target=>{radioOutput=target}});
}
function render(){
 if(radioView){radioView.destroy();radioView=null}
 const links=[['home','Пульт',icon('home')],['tv','Подсветка',tvIcon],['radio','Радио',FireRadio.icon],['projects','Проекты',icon('projects')],['settings','Настройки',icon('config')]];
 const body=page==='home'?dashboard():page==='tv'?lights():page==='radio'?'<div id="radio-panel"></div>':page==='projects'?projects():settings();
 const active=page==='home'?(editing?btn('edit',icon('play')+'Готово','edit ready'):btn('edit',icon('edit')+'Изменить','edit')):'';
 app.innerHTML=`<div class="shell"><header class="row"><div class="logo">${mark}FireLamp <span>Remote</span></div>${active}</header><main>${body}</main></div>
 <nav>${links.map(([dest,label,img])=>btn('nav:'+dest,img+`<span>${label}</span>`,page===dest?'active':'')).join('')}</nav>`;
 if($('#garland'))garlandChange();
 if(page==='radio')mountRadio();
}
function dashboard(){
 const p=current;
 const caption=p.kind==='demo'?'Демо':busy?'Обновление':connected?'На связи':'Нет связи';
 const head=`<div class="row title">${btn('nav:projects',`<h1>${esc(p.name)}</h1>`+icon('down'),'projectTitle')}
 ${btn('refresh',`<i></i>${caption}`+(p.kind==='demo'?'':icon('refresh')),'status '+(p.kind==='demo'?'demo':connected?'online':''),'Обновить состояние',busy)}</div>`;
 const error=latestError&&!editing?`<div class="alert">${esc(latestError)} ${btn('refresh','Повторить','link','',busy)}${btn('cfg:'+p.id,'Настроить','link')}</div>`:'';
 if(editing)return head+`<p class="help">Меняйте порядок стрелками. Нажмите на название виджета, чтобы настроить его.</p>`+p.widgets.map((w,i)=>`<div class="move">
 ${btn('widget:'+i,`${icon(symbol(w))}<span>${esc(w.title)}<small>${esc(desc(w))}</small></span>`,'pick')}
 ${btn('up:'+i,icon('up'),'square','Выше',!i)}${btn('down:'+i,icon('down'),'square','Ниже',i===p.widgets.length-1)}</div>`).join('')+primary('add','Добавить виджет');
 const content=p.widgets.map((w,i)=>card(w,i)).join('');
 return head+error+(p.kind==='legacy'?'':btn('ir','ИК-пульты','outline add')+btn('pocket',icon('magic')+'Пиксельный экран','outline add'))+`<div class="grid">${content}</div>`+(content?'':primary('add','Добавить виджет'))+
 (p.kind==='demo'?btn('new',icon('plus')+'Подключить устройство','outline add'): '');
}
function symbol(w){return library[w.key]?library[w.key][1]:templates[w.type][1]}
function desc(w){return library[w.key]?library[w.key][0]:'Канал '+w.key+' · '+templates[w.type][0]}
function card(w,i){
 const {type,key}=w,v=data[key],isFire=!!library[key],unknown=v==null;
 const title=`<span class="label">${icon(symbol(w))}<span>${esc(w.title)}</span></span>`;
 const pin=isFire?'':`<span class="pin">${esc(key)}</span>`;
 const lock=!connected||busy;
 const off=lock?' disabled':'';
 if(isFire&&current.kind==='fire'&&connected&&!(key in data))return '';
 if(type==='switch'){
  const action=btn('toggle:'+i,`<span class="switch ${v?'lit':''}"></span>`,'toggle',v?'Выключить':'Включить',lock);
  if(key==='on')return `<div class="tile power">${lamp(Object.assign({},initial,data,{on:connected&&data.on}))}<div>${title}<strong>${!connected||unknown?'—':v?'Включено':'Выключено'}</strong>${action}</div></div>`;
  return `<div class="tile row">${title}${pin}${action}</div>`;
 }
 if(type==='slider'){
  const x=unknown?w.min:Math.max(w.min,Math.min(w.max,v)),pct=(x-w.min)*100/(w.max-w.min);
  return `<div class="tile slider"><div class="row">${title}${pin}<strong>${unknown?'—':isFire?Math.round(pct)+'%':esc(v)}</strong></div>
  <input aria-label="${esc(w.title)}" data-index="${i}" type="range" min="${w.min}" max="${w.max}" value="${x}" style="--p:${pct}%"${off}></div>`;
 }
 if(type==='color'){
  const colors=['#ff674f','#ffb958','#ffe7b6','#72eb99','#54dbe1','#658cff','#be81ff'];
  const unavailable=lock||key==='color'&&!data.on;
  const chosen=unknown?'':String(v).toLowerCase();
  return `<div class="tile colors"><div class="row">${title}${pin}<small>${!lock&&unavailable?'Включите свет':chosen?esc(chosen.toUpperCase()):key==='color'?'Из эффекта':'—'}</small></div>
  <div class="swatches">${colors.map((c,n)=>btn('color:'+i+':'+c,`<i style="background:${c}"></i>`,chosen===c?'chosen':'','Цвет '+c,unavailable)).join('')}${btn('rgb:'+i,'<i class="rainbow"></i>','','Свой цвет',unavailable)}</div></div>`;
 }

 if(type==='player')return `<div class="tile"><div class="row">${title}${pin}</div><div class="controls">${[['prev','Назад'],['play','Вкл.'],['stop','Выкл.'],['next','Далее']].map(([cmd,name])=>btn('player:'+key+':'+cmd,name,'','',lock)).join('')}</div></div>`;
 if(type==='text')return btn('text:'+key,`${title}${pin}${icon('right')}`,'tile row','',lock);
 if(type==='gauge'){
  const pct=unknown?0:Math.max(0,Math.min(100,(v-w.min)*100/(w.max-w.min)));
  return `<div class="tile"><div class="row">${title}${pin}</div><h2>${unknown?'—':esc(v)+' '+esc(w.unit||'')}</h2><div class="meter"><i style="width:${pct}%"></i></div></div>`;
 }
 const text=key==='fx'?(data.color?'Свой цвет':effects[v]||(unknown?'—':'№ '+v)):(unknown?'—':v?v+' мин':'Выкл.');
 return btn('select:'+i,`<div class="row">${title}${icon('right')}</div><strong>${esc(text)}</strong>`,'tile half '+key,'',lock||(key==='fx'&&!effects.length));
}

function projects(){
 return `<h1>Проекты</h1><p class="help">Каждое устройство имеет свой пульт и набор виджетов.</p>`+
 db.projects.map(p=>`<div class="move">${pick('open:'+p.id,p.kind==='demo'?'play':'wifi',p.name,pretty(p)+(p.base?' · '+p.base.replace(/^https?:\/\//,''):''),p.id===current.id)}
 ${btn('cfg:'+p.id,icon('edit'),'square','Изменить проект')}</div>`).join('')+primary('new','Новый проект');
}
function settings(){
 return `<h1>Настройки</h1><div class="panel">${pick('cfg:'+current.id,'config',current.name,'Настройки проекта')}${pick('interval','refresh','Обновление данных',db.interval?`Каждые ${db.interval} с`:'Вручную')}${pick('reset','home','Вернуть исходные виджеты','Только для текущего проекта')}</div>
 <h3>Подключение</h3><div class="panel">${pick('manual','wifi','Лампа по Wi-Fi','FireLamp Pro, ESP32 и Lite')}${pick('aboutLegacy','projects','Сервер Blynk Legacy','Виртуальные каналы и HTTP API')}${pick('privacy','info','Данные и камера','Хранение и разрешения')}</div><p class="help">FireLamp Remote · 1.4<br>Локальное управление и интернет-радио.</p>`;
}

let modeTab='tv';
function lights(){
 return `<div class="segments">${btn('mode:tv',tvIcon+'ТВ',modeTab==='tv'?'selected':'')}${btn('mode:garland',icon('magic')+'Гирлянда',modeTab==='garland'?'selected':'')}</div>`+(modeTab==='tv'?television():garland());
}
const garlandNames=['Северное сияние','Огоньки','Снег','Радуга'];
function garland(){
 const g=current.garland||{w:16,h:16,mode:0,level:20,clock:true,temp:'',snake:false,ids:[]};
 const other=db.projects.filter(p=>p.kind==='fire'&&p!==current);
 const panels=current.kind==='fire'&&other.length?`<h3>Другие окна справа</h3><small>Добавьте до трёх панелей того же размера. Порядок соответствует списку проектов.</small>`+other.map(p=>`<label class="check"><input type="checkbox" data-panel="${esc(p.id)}" ${g.ids.includes(p.id)?'checked':''}> ${esc(p.name)}</label>`).join(''):'';
 return `<h1>Гирлянда на окнах</h1><div class="dots"><span id="digit"></span></div>${pick('nav:projects','wifi',current.name,pretty(current))}
 ${current.kind==='legacy'?'<p>Выберите проект FireLamp с DDP или демонстрацию.</p>':`<p class="help">${current.kind==='demo'?'В демо работает предпросмотр без передачи на ленту.':'Первое окно — выбранный проект. Подключите до четырёх матриц по DDP.'} Размер указывается для одной панели.</p>
 <div id="garland" class="panel tvForm">
 <div class="two">${numberField('gw','Ширина',g.w,1,480)}${numberField('gh','Высота',g.h,1,480)}</div>
 <small>До 480 LED на окно. Для часов нужно минимум 5 рядов.</small>
 <label>Эффект<select id="gm">${options(garlandNames,g.mode)}</select></label>
 ${rangeField('gl','Яркость',g.level,1,100,'%')}
 <label class="check"><input type="checkbox" id="gc" ${g.clock?'checked':''}> Часы телефона</label>
 <label>Температура вручную, °C<input type="number" id="gt" min="-80" max="80" value="${esc(g.temp)}" placeholder="Не показывать"></label>
 <label class="check"><input type="checkbox" id="gs" ${g.snake?'checked':''}> Сборка змейкой</label>
 <small>Включите, если контроллер сам не меняет направление нечётных строк.</small>
 ${panels}</div>
 ${primary('garland','Открыть предпросмотр','play')}
 <p class="help">Оставьте приложение открытым на время показа. Передача остановится при сворачивании.</p>`}`;
}
function garlandChange(){
 const el=$('#garland');if(!el)return;
 const g={w:+$('#gw').value,h:+$('#gh').value,level:+$('#gl').value,mode:+$('#gm').value,clock:$('#gc').checked,temp:$('#gt').value===''?'':String(+$('#gt').value),snake:$('#gs').checked,ids:Array.from(el.querySelectorAll('[data-panel]:checked')).map(c=>c.dataset.panel)};
 $('#gt').disabled=!g.clock;
 const rgb=['#80ffd1','#ffba64','#a8dcff','#ffbdec'][g.mode];
 const display=$('#digit');
 display.style.color=rgb;display.parentNode.style.setProperty('--glow',rgb);
 display.textContent=g.clock?new Date().toTimeString().slice(0,5):'✦  ✧  ✦';
 if(!g.w||!g.h||g.w*g.h>480||g.ids.length>3||!Array.from(el.querySelectorAll('input[type=number]')).every(n=>n.validity.valid))return null;
 current.garland=g;save();return g;
}
async function showGarland(){
 const g=garlandChange();
 if(!g)return toast('Проверьте размер панелей, температуру и число окон');
 if(g.clock&&g.h<5)return toast('Для часов нужно минимум 5 рядов');
 if(!window.Native)return toast('Предпросмотр и передача доступны в APK');
 const first=current,panels=first.kind==='demo'?[]:[first,...g.ids.map(id=>db.projects.find(p=>p.id===id))];
 const hosts=panels.map(p=>new URL(p.base).hostname);
 if(new Set(hosts).size!==hosts.length)return toast('Для каждого окна нужен отдельный IP-адрес');
 const el=$('[data-action="garland"]');el.disabled=true;
 try{
  const info=await Promise.all(panels.map(p=>Device.tvInfo(p,request)));
  if(!el.isConnected||first!==current||document.hidden||!overlay.hidden)return;
  const bad=info.findIndex(t=>!t.realtime||t.count!==g.w*g.h);
  if(bad>=0)return toast(panels[bad].name+' — '+(info[bad].realtime?'в контроллере '+info[bad].count+' LED':'нет поддержки DDP'));
  if(JSON.stringify(garlandChange())!==JSON.stringify(g))return toast('Настройки изменились. Повторите запуск.');
  Native.openGarland(JSON.stringify({...g,temp:g.clock?g.temp:'',bases:panels.map(p=>p.base)}));
 }catch(e){toast(e.message||'Нет связи с окном')}
 finally{el.disabled=false}
}

function tvConfig(){
 return current.tv||{h:30,v:18,start:0,reverse:false,level:25,smooth:60,fps:12};
}
function numberField(id,title,value,min,max){
 return `<label>${title}<input type="number" inputmode="${min<0?'text':'numeric'}" id="${id}" value="${value}" min="${min}" max="${max}"></label>`;
}
function rangeField(id,title,value,min,max,unit){
 return `<label>${title} <output>${value}${unit}</output><input type="range" data-unit="${unit}" id="${id}" value="${value}" min="${min}" max="${max}" style="--p:${100*(value-min)/(max-min)}%"></label>`;
}
function options(values,selected){
 return values.map((text,n)=>`<option value="${n}" ${n===selected?'selected':''}>${esc(text)}</option>`).join('');
}
function television(){
 const cfg=tvConfig(),legacy=current.kind==='legacy';
 return `<h1>Подсветка ТВ</h1>
 <div class="tv"><div class="screen"><i></i></div></div>
 ${pick('nav:projects','wifi',current.name,pretty(current))}
 ${legacy?'<p class="help">Для передачи цветов выберите проект FireLamp Pro или обычной ESP32 с DDP. Для проверки камеры можно открыть демопроект.</p>'+primary('nav:projects','Сменить проект','projects'):
 `<p class="help">${current.kind==='demo'?'Демо показывает цвета с камеры без передачи на ленту.':'Включите приём DDP на лампе и подключите телефон к той же сети Wi-Fi.'} Направьте телефон на телевизор и совместите рамку с экраном.</p>
 <div class="panel tvForm">
 <div class="row"><h3>Лента по периметру</h3><b id="count">${2*(cfg.h+cfg.v)} LED</b></div>
 <div class="two">${numberField('h','Сверху и снизу',cfg.h,1,239)}${numberField('v','Слева и справа',cfg.v,1,239)}</div>
 <small>Укажите число светодиодов на каждой стороне. Всего до 480 LED.</small>
 <label>Начало ленты<select id="start">${options(['Сверху слева','Сверху справа','Снизу справа','Снизу слева'],cfg.start)}</select></label>
 <label>Направление<select id="reverse">${options(['По часовой стрелке','Против часовой стрелки'],Number(cfg.reverse))}</select></label>
 ${rangeField('level','Яркость',cfg.level,1,100,'%')}${rangeField('smooth','Сглаживание',cfg.smooth,0,90,'%')}${rangeField('fps','Частота',cfg.fps,5,20,' кадр/с')}</div>
 ${primary('camera','Открыть камеру','play')}${btn('tvHelp',icon('info')+'Как настроить ленту','outline add')}`}`;
}
function tvChange(){
 const cfg={};for(const id of ['h','v','start','level','smooth','fps']){
  const el=$('#'+id);cfg[id]=Number(el.value);
  if(!Number.isInteger(cfg[id])||!el.value||!el.validity.valid)return null;
 }
 cfg.reverse=$('#reverse').value==='1';
 if(2*(cfg.h+cfg.v)>480)return null;
 current.tv=cfg;save();return cfg;
}
async function camera(){
 const cfg=tvChange(),p=current;
 if(!cfg)return toast('Проверьте длину сторон. Допустимо от 4 до 480 LED.');
 if(!window.Native)return sheet('Режим камеры','<p>Для динамической подсветки установите APK. Эта страница показывает настройки без доступа к камере.</p>');
 const el=$('[data-action="camera"]');el.disabled=true;
 try{
  if(p.kind!=='demo'){
   const t=await Device.tvInfo(p,request);
   if(p!==current||page!=='tv'||!el.isConnected||document.hidden||!overlay.hidden)return;
   if(!t.realtime)throw Error('Для этой прошивки приём DDP недоступен. Проверьте профиль и настройки.');
   if(t.count!==2*(cfg.h+cfg.v))throw Error('В контроллере '+t.count+' LED. Укажите столько же в настройках ленты.');
   if(JSON.stringify(cfg)!==JSON.stringify(tvChange()))throw Error('Настройки изменились. Повторите запуск.');
  }
  Native.openAmbient(p.base||'',JSON.stringify(cfg));
 }catch(e){toast(e.message||'Не удалось открыть камеру')}
 finally{el.disabled=false}
}
function ask(title,text,action){
 sheet(title,`<p>${esc(text)}</p>${btn(action,'Подтвердить','primary danger')}${btn('close','Отмена','outline')}`);
}
const input=(id,label,value,max=28)=>`<label>${label}<input id="${id}" type="text" maxlength="${max}" value="${esc(value)}" autocomplete="off"></label>`;
let target=null;
function projectForm(kind,p){
 target=p||{kind,id:uid(),widgets:widgets(kind)};
 const has=!!(p&&window.Native&&Native.hasSecret(p.id));
 const legacy=kind==='legacy';
 const title=legacy?'Blynk Legacy':'FireLamp';
 const form=kind==='demo'?'':`${input('ip',legacy?'Адрес сервера с портом':'IP-адрес лампы',p?p.base:'',48)}
 <small>${legacy?'Например, http://192.168.1.10:8080':'Например, 192.168.1.50'}</small>
 <label>${legacy?'Токен устройства':'Пароль owner, если задан'}<input id="secret" type="password" autocomplete="new-password" maxlength="${legacy?128:80}" placeholder="${has?'Сохранён на телефоне':''}"></label>
 ${has&&!legacy?'<label><input id="drop" type="checkbox"> Удалить сохранённый пароль</label>':''}
 <p class="help">${legacy?'Нужен локальный сервер Legacy и токен уже созданного устройства. ':''}HTTP не шифрует данные. Используйте только доверенную Wi-Fi сеть.</p>`;
 sheet(p?'Изменить проект':title,input('name','Название',p?p.name:title)+form+
 primary('saveProject',p?'Сохранить':'Создать проект','check')+(p&&kind!=='demo'?btn('remove:'+p.id,'Удалить проект','outline red'):''));
}
function saveProject(){
 const name=$('#name').value.trim(),p=target;
 if(!name)return toast('Введите название проекта');
 let base='';
 if(p.kind!=='demo'){
  if(!window.Native)return toast('Создание подключений доступно в Android-приложении');
  const raw=$('#ip').value.trim().toLowerCase();
  const parts=/^(https?:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(:\d{1,5})?\/?$/.exec(raw);
  if(!parts)return toast('Введите локальный IPv4 и при необходимости порт');
  const a=parts[2].split('.').map(Number),port=parts[3]?Number(parts[3].slice(1)):0;
  if(a.join('.')!==parts[2]||a.some(n=>n>255)||!(a[0]===10||a[0]===127||a[0]===192&&a[1]===168||a[0]===172&&a[1]>=16&&a[1]<=31)||parts[3]&&(!port||port>65535))return toast('Нужен адрес домашней сети и порт от 1 до 65535');
  base=(parts[1]||'http://')+parts[2]+(port?':'+port:'');
  const secret=$('#secret').value,drop=$('#drop')&&$('#drop').checked,has=Native.hasSecret(p.id);
  if(drop&&secret)return toast('Снимите отметку удаления пароля');
  if(p.base&&p.base!==base&&has&&!secret&&!drop)return toast('Для нового адреса повторно укажите секрет или удалите пароль');
  if(p.kind==='legacy'&&!secret.trim()&&!has)return toast('Укажите токен устройства Legacy');
  if(p.kind==='legacy'&&secret&&!/^[a-zA-Z0-9_-]{1,128}$/.test(secret))return toast('Проверьте формат токена');
  if(drop&&!Native.deleteSecret(p.id)||secret&&!Native.saveSecret(p.id,secret))return toast('Не удалось обновить секрет в Android Keystore');
 }
 p.base=base;p.name=name;
 if(!db.projects.includes(p))db.projects.push(p);
 loadProject(p);
 if(p.kind==='legacy'&&!p.widgets.length)addWidget();
}
function addWidget(){
 const keys=Object.keys(library).filter(k=>!current.widgets.find(w=>w.key===k)&&
 (current.kind==='demo'||k in data||['fx','bri','sleep','on','sx','ix'].includes(k)));
 const fire=current.kind==='legacy'?'':keys.map(k=>pick('addFire:'+k,library[k][1],library[k][0],k==='sx'||k==='ix'?'Для совместимых эффектов':'')).join('');
 const pins=current.kind==='fire'?'':`<h3>Виртуальные каналы</h3>`+Object.keys(templates).map(k=>pick('pin:'+k,templates[k][1],templates[k][0])).join('');
 const kit=current.kind!=='fire'&&!current.widgets.length?pick('kit','bulb','Шаблон Shaitan','GyverLamp 96 · каналы V0–V4, V6 и V10'):'';
 sheet('Добавить виджет',kit+fire+pins||'<p>Все доступные виджеты добавлены.</p>');
}
let draft,index;
function widgetForm(w,i){
 draft=w;index=i;
 const pin=/^V/.test(w.key),numeric=['slider','gauge'].includes(w.type);
 const more=pin?numberField('channel','Номер канала V0–V255',+w.key.slice(1),0,255)+(numeric?`<div class="two">${numberField('min','Минимум',w.min,-99999,99999)}${numberField('max','Максимум',w.max,-99999,99999)}</div>`:'')+
 (w.type==='gauge'?input('unit','Единица измерения',w.unit||'',8):'')+`<p class="help">${w.type==='color'?'Канал получает три значения RGB.':w.type==='switch'?'Канал получает 1 или 0.':w.type==='gauge'?'Только чтение числового значения.':w.type==='player'?'Команды play, stop, prev и next.':w.type==='text'?'Передача строки до 60 символов.':'Отправляется целое число.'}</p>`:'';
 sheet('Настройка виджета',input('title','Название',w.title,18)+more+primary('saveWidget','Сохранить','check')+(i>=0?btn('delWidget','Убрать виджет','outline red'):''));
}
function commitWidget(){
 const w=Object.assign({},draft,{title:$('#title').value.trim()});
 if(!w.title)return toast('Укажите название');
 if($('#channel')){
  if(Array.from(overlay.querySelectorAll('input[type=number]')).some(el=>!el.value||!el.validity.valid))return toast('Проверьте диапазон чисел');
  w.key='V'+Number($('#channel').value);
  if($('#min')){w.min=+$('#min').value;w.max=+$('#max').value;if(w.max<=w.min)return toast('Максимум должен превышать минимум')}
  if($('#unit'))w.unit=$('#unit').value;
 }
 if(current.widgets.some((x,i)=>w.key===x.key&&i!==index))return toast('Этот канал уже используется');
 if(index<0)current.widgets.push(w);else current.widgets[index]=w;
 if(current.kind==='demo'&&data[w.key]==null&&w.key!=='color')data[w.key]=w.type==='color'?'#54dbe1':w.min||0;
 changed();
}
function changed(){
 save();close();render();
 if(!editing)refresh();
}

function choose(w){
 if(w.key==='sleep')return sheet(w.title,`<div class="choices">${[0,15,30,45,60,120].map(n=>btn('sleep:'+n,n?n+' мин':'Выкл.',data.sleep===n?'selected':'')).join('')}</div>`+
 numberField('minutes','Своё время в минутах',data.sleep||20,1,1440)+primary('sleep:custom','Запустить','clock'));
 sheet(w.title,'<input id="search" type="search" placeholder="Найти эффект" aria-label="Найти эффект">'+effects.map((fx,i)=>pick('fx:'+i,'magic',fx||'№ '+i,'',i===data.fx&&!data.color)).join(''));
}
function rgb(w){
 const c=data[w.key]||'#ffb958';
 sheet('Цвет RGB','<div id="sample"></div>'+['Красный','Зелёный','Синий'].map((name,i)=>rangeField('rgb'+i,name,parseInt(c.slice(1+i*2,3+i*2),16),0,255,'')).join('')+primary('applyRGB:'+w.key,'Применить','check'));
 updateColor();
}
function updateColor(){
 const color='#'+[0,1,2].map(i=>Number($('#rgb'+i).value).toString(16).padStart(2,'0')).join('');
 $('#sample').style.background=color;$('#sample').textContent=color.toUpperCase();return color;
}
const manuals={
 manual:['Подключение FireLamp','Подключите телефон к сети лампы. В разделе «Проекты» выберите FireLamp, укажите локальный IP-адрес контроллера и пароль owner, если он задан.','Питание, яркость, эффект и таймер доступны через HTTP. Цвет требует Pro. Регуляторы скорости и масштаба видны только у совместимых эффектов.'],
 aboutLegacy:['Blynk Legacy','Укажите IP-адрес локального сервера Legacy с портом HTTP API и токен существующего устройства. Создайте свой набор виджетов и укажите каналы из прошивки.','Этот пульт читает и записывает виртуальные каналы V0–V255. Проекты официального приложения не импортируются. Современный Blynk IoT использует другой сервис.'],
 privacy:['Локальные данные','Проекты хранятся на устройстве. Пароль и токен зашифрованы с помощью Android Keystore. HTTP и DDP не шифруют трафик. Работайте в доверенной сети. Списки станций хранятся отдельно на телефоне и лампе. Поиск обращается к Radio Browser, логотипы загружаются с сайтов станций. Выбранное устройство подключается к серверу станции. Вводите только публичные ссылки без секретов.','Для подсветки используется задняя камера. Изображения обрабатываются на телефоне. На контроллер уходят только цвета светодиодов.'],
 tvHelp:['Подготовка ленты','Нужна FireLamp Pro или полная ESP32. Включите приём DDP в модуле потоков лампы, разрешите телефон как источник и поставьте пропуск строк 0. Включите свет. Подключите телефон к той же сети.','Укажите число LED на каждой стороне. Прокладка идёт по периметру экрана. Угол старта соответствует первому диоду. Выберите направление, начните с малой яркости.','Закрепите телефон горизонтально перед экраном, настройте рамку и запустите передачу. Защита по току и питание ленты настраиваются отдельно.']
};
let closePocket=null;
function pocketPanel(ir=false){
 if(closePocket||current.kind==='legacy')return;
 const p=current,host=document.createElement('div');
 host.style.cssText='position:fixed;inset:0;z-index:9999;overflow:auto;background:#0c131f';
 document.body.appendChild(host);
 const exit=()=>{closePocket?.();closePocket=null;app.inert=false};
 const io=p.kind==='demo'?null:async(path,body)=>{
  const raw=await request(body?'POST':'GET',p.base+path,body?JSON.stringify(body):'',p.id);
  return JSON.parse(raw||'{}');
 };
 closePocket=(ir?Handsets:Pocket).mount(host,{app:true,io,exit,key:p.id,jump:i=>{
  exit();modeTab=i===6?'garland':'tv';nav(i===10?'radio':i===4?'home':'tv');
 }});
 app.inert=true;
}
function act(action){
 const [op,arg,extra]=action.split(':'),i=Number(arg),w=current.widgets[i],p=db.projects.find(x=>x.id===arg);
 if(manuals[op]){const [title,...texts]=manuals[op];return sheet(title,texts.map(t=>'<p>'+t+'</p>').join(''))}
 switch(op){
  case 'ir':pocketPanel(true);break;
  case 'pocket':pocketPanel();break;
  case 'nav':nav(arg);break;
  case 'open':loadProject(p);break;
  case 'close':close();break;
  case 'cfg':projectForm(p.kind,p);break;
  case 'new':sheet('Новый проект',pick('make:fire','bulb','FireLamp','Прямое управление по Wi-Fi')+pick('make:legacy','projects','Blynk Legacy','Через локальный сервер'));break;
  case 'make':projectForm(arg);break;
  case 'remove':ask('Удалить проект?',p.name+' и настройки его пульта будут удалены с телефона.','delete:'+p.id);break;
  case 'delete':
   if(p.kind==='demo')break;
   if(window.Native&&Native.hasSecret(p.id)&&!Native.deleteSecret(p.id))return toast('Не удалось удалить секрет');
   db.projects=db.projects.filter(x=>x!==p);db.projects.forEach(other=>{if(other.garland)other.garland.ids=other.garland.ids.filter(id=>id!==p.id)});loadProject(current===p?db.projects[0]:current);break;
  case 'saveProject':saveProject();break;
  case 'edit':editing=!editing;render();if(!editing)refresh();break;
  case 'interval':sheet('Обновление данных',[0,5,8,15,30,60].map(n=>pick('poll:'+n,'clock',n?n+' с':'Вручную','',db.interval===n)).join(''));break;
  case 'poll':db.interval=i;save();schedule();close();render();break;
  case 'refresh':if(current.kind==='demo')toast('Демо работает без подключения к лампе');else refresh(true);break;
  case 'toggle':send(w.key,w.key==='on'?!data[w.key]:data[w.key]?0:1);break;
  case 'color':send(w.key,extra);break;
  case 'rgb':rgb(w);break;
  case 'applyRGB':send(arg,updateColor());break;
  case 'select':choose(w);break;
  case 'sleep':
   if(arg==='custom'&&(!$('#minutes').value||!$('#minutes').validity.valid))return toast('Введите от 1 до 1440 минут');
   send('sleep',arg==='custom'?Number($('#minutes').value):i);break;
  case 'fx':send('fx',i);break;
  case 'widget':widgetForm(w,i);break;
  case 'add':addWidget();break;
  case 'kit':ask('Шаблон Shaitan','Привязки соответствуют архиву GyverLamp 96 Shaitan. Перед настройкой V1–V3 выберите эффект на V4. Будильники и избранное используют другие диапазоны.','addKit');break;
  case 'addKit':
   current.widgets=[['Питание и эффекты','player',0],['Номер эффекта','slider',4,98],['Яркость','slider',1,255],['Скорость','slider',2,255],['Масштаб','slider',3,100],['Громкость','slider',6,30],['Бегущая строка','text',10]].map(([title,type,v,max])=>({title,type,key:'V'+v,min:v===6?0:1,max:max||1}));changed();break;
  case 'player':send(arg,extra);break;
  case 'text':sheet('Отправить текст',input('message','Текст для '+arg,'',60)+primary('sendText:'+arg,'Отправить','check'));break;
  case 'sendText':if(!$('#message').value.trim())return toast('Напишите сообщение');send(arg,$('#message').value.trim());break;
  case 'addFire':current.widgets.push(widget(arg));changed();break;
  case 'pin':{
   let n=0;while(current.widgets.find(x=>x.key==='V'+n))n++;
   widgetForm({type:arg,title:templates[arg][0],key:'V'+n,min:0,max:255},-1);break;
  }
  case 'saveWidget':commitWidget();break;
  case 'delWidget':current.widgets.splice(index,1);changed();break;
  case 'up':case 'down':{
   const list=current.widgets;
   list.splice(i+(op==='up'?-1:1),0,list.splice(i,1)[0]);changed();break;
  }
  case 'reset':ask('Сбросить виджеты?',current.kind==='legacy'?'Все привязки каналов будут удалены из пульта.':'Будет восстановлен начальный набор виджетов.','resetYes');break;
  case 'resetYes':current.widgets=widgets(current.kind);changed();break;
  case 'camera':camera();break;
  case 'mode':modeTab=arg;nav('tv');break;
  case 'garland':showGarland();break;
 }
}
document.addEventListener('click',e=>{
 if(e.target===overlay){close();return}
 const el=e.target.closest('button[data-action]');
 if(el&&!el.disabled)act(el.dataset.action);
});
document.addEventListener('input',e=>{
 const el=e.target;
 if(el.closest('#radio-panel'))return;
 if(el.id==='search')overlay.querySelectorAll('.pick').forEach(item=>item.hidden=!item.textContent.toLowerCase().includes(el.value.trim().toLowerCase()));
 if(el.type==='range'){
  const pct=100*(el.value-el.min)/(el.max-el.min);
  el.style.setProperty('--p',pct+'%');
  if(el.dataset.index!=null){
   const w=current.widgets[el.dataset.index];
   el.parentNode.querySelector('strong').textContent=library[w.key]?Math.round(pct)+'%':el.value;
  }else el.parentNode.querySelector('output').textContent=el.value+el.dataset.unit;
  if(el.id.startsWith('rgb'))updateColor();
 }
 if(page==='tv'&&$('#garland')&&overlay.hidden)garlandChange();
 if(page==='tv'&&$('#count')&&overlay.hidden){
  const cfg=tvChange();$('#count').textContent=cfg?2*(cfg.h+cfg.v)+' LED':'Проверьте длину';
 }
});
document.addEventListener('change',e=>{
 const el=e.target;
 if(el.dataset.index!=null)send(current.widgets[el.dataset.index].key,+el.value);
});
document.addEventListener('pointerdown',e=>{touching=e.target.type==='range'});
['pointerup','pointercancel'].forEach(name=>document.addEventListener(name,()=>touching=false));
window.onAppBack=()=>{
 if(closePocket){closePocket();closePocket=null;app.inert=false;return true}
 if(radioView&&radioView.back())return true;
 if(!overlay.hidden){close();return true}
 if(editing||page!=='home'){nav('home');return true}
 return false;
};
document.addEventListener('keydown',e=>{if(e.key==='Escape')window.onAppBack()});
loadProject(current);
