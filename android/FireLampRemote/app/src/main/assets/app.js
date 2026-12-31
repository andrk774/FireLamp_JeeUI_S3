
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
 try{localStorage.setItem('firelamp.v1',JSON.stringify(db));return true}catch(ignore){if(window.Native)toast('Не удалось сохранить настройки на телефоне');return false}
}
const demoEffects=['Закат','Сияние','Пламя','Океан','Космос',Device.balanceName];
const initial={on:true,bri:184,fx:0,sleep:0,color:null,sx:108,ix:128};
let page='home',editing=false,current=db.projects.find(p=>p.id===db.active);
let issue='',data={},effects=[],latestError='',busy=false,connected=false,revision=0,toastId,timerId,touching=false;
let demoState=Object.assign({},initial,current.demo||{}),expires=0;

// Only fixed action labels and response categories. Keep no addresses, secrets, URLs,
// message text, scene colours or arbitrary device responses in the history.
const historyRows=[];
function record(project,key,result='Ожидание ответа'){
 const title=library[key]?.[0]||(/^V\d{1,3}$/.test(key)?'Канал '+key:'Обновление состояния');
 const item={project:project.id,title,result,at:new Date().toLocaleTimeString('ru-RU')};
 historyRows.unshift(item);
 historyRows.length=Math.min(30,historyRows.length);
 return item;
}
// Never store a URL, IR code, text payload or untrusted error string in the log.
async function panelRequest(p,path,body){
 if(Device.isMini(p)&&path!=='/state')throw Error('Этот модуль недоступен на Mini');
 const entry=body&&body.op!=='live'?record(p,null):null;
 if(entry){
  entry.title=path==='/api/ir'?(body.learn===true?'Обучение ИК':body.learn===false?'Отмена обучения ИК':'Сохранение ИК-пультов'):
    path==='/radio'?'Радио на лампе':body.op==='ticker'?'Бегущая строка':body.op==='reel'?'Альбом на лампе':'Пиксельный экран';
 }
 try{
  const raw=await request(body?'POST':'GET',p.base+path,body?JSON.stringify(body):'',p.id);
  let result;
  try{result=JSON.parse(raw||'{}')}catch(e){
   throw Error(path.startsWith('/radio')?'Проверьте поддержку радио в прошивке Pro':'Непонятный ответ лампы');
  }
  if(entry)entry.result='Получен ответ лампы';
  return result;
 }catch(e){
  const status=e.status;
  const tip=status===409&&path==='/api/ir'?'Завершите другое обучение или заново откройте пульты':
   status===422&&path==='/api/ir'?'Проверьте привязки и порядок шагов':
   status===409&&path==='/studio'?'Остановите активный показ и проверьте питание':
   status===404&&path==='/radio'?'Проверьте сборку Pro с поддержкой радио':
   status===507?'Проверьте свободное место в памяти':status===423?'Проверьте блокировку лампы':'';
  if(entry)entry.result=(status?'HTTP '+status:status===0?'Нет ответа':'Ответ не распознан')+(tip?' · '+tip:'');
  if(tip)throw Object.assign(new Error('HTTP '+status+' · '+tip),{status});
  throw e;
 }
}
function showHistory(){
 const rows=historyRows.filter(e=>e.project===current.id);
 sheet('Журнал сеанса','<p class="help">Пульт · '+esc(current.name)+'. Последние 30 операций приложения до закрытия сеанса. В журнале нет адресов и содержимого сообщений.</p>'+
  (rows.length?'<ol class="history">'+rows.map(item=>'<li><small>'+esc(item.at)+'</small><strong>'+esc(item.title)+'</strong><span>'+esc(item.result)+'</span></li>').join('')+'</ol>':'<p>Записей для этого проекта пока нет. Отправьте команду с пульта.</p>')+
  btn('history','Обновить','outline')+btn('clearLog','Очистить записи проекта','link','',!rows.length));
}
function tileId(){return window.Native?.tileProject?.()||''}
function tileSettings(){
 const id=tileId(),lamps=db.projects.filter(p=>p.kind==='fire');
 const info='В шторке Android откройте редактор быстрых настроек и добавьте FireLamp. Плитка управляет питанием одной лампы по локальной сети. Для действия разблокируйте телефон.';
 sheet('Плитка Android','<p>'+info+'</p>'+(!window.Native?.configureTile?
 '<p>Привязка доступна в Android-приложении 1.6.</p>':
 (lamps.length?lamps.map(p=>pick('tile:'+p.id,'bulb',p.name,p.base,id===p.id)).join(''):pick('make:fire','plus','Подключить лампу','Выберите реальное устройство FireLamp'))+
 (id?btn('tile:off','Отключить плитку','outline'):'')));
}
function setTile(p){
 if(!window.Native?.configureTile?.(p?.id||'',p?.base||'')){
  toast('Не удалось изменить привязку плитки');
  return false;
 }
 return true;
}
const cableColors={'#ef4b59':'Красный','#303339':'Чёрный','#edf4fa':'Белый','#fae150':'Жёлтый','#f69e45':'Оранжевый','#61dd99':'Зелёный','#4185ff':'Синий','#bc83ed':'Фиолетовый','#a06a54':'Коричневый','#a8acb0':'Серый'};
function wireKey(i){return [$('#wireBoard').value,$('#wirePart').value,i].join('/')}
function wireColor(i){
 const c=current.cables?.[wireKey(i)];
 return Object.prototype.hasOwnProperty.call(cableColors,c)?c:'';
}
function recolorWire(){
 const selected=overlay.querySelector('.wire[aria-pressed=true]');
 const i=Number(selected.dataset.action.split(':')[1]),c=$('#cable').value;
 if(!current.cables)current.cables={};
 if(c)current.cables[wireKey(i)]=c;else delete current.cables[wireKey(i)];
 selected.querySelector('i').style.color=c||wireAtlas[$('#wireBoard').value][$('#wirePart').value].wires[i][2];
 save();
}
function showWiring(){
 if(Device.isMini(current))return Mini.guide();
 sheet('Схемы подключения',`<div class="two"><label>Плата<select id="wireBoard"><option value="s3">ESP32-S3 N16R8</option><option value="classic">ESP32 WROOM</option></select></label>
 <label>Модуль<select id="wirePart">${Object.entries(wireAtlas.s3).map(([key,card])=>'<option value="'+key+'" '+(key==='hx1838'?'selected':'')+'>'+esc(card.title)+'</option>').join('')}</select></label></div>
 <p class="help">Выключите питание и USB. Сверяйте надписи, порядок ножек может отличаться. Не подавайте 5 В на GPIO. Нажмите контакт или провод.</p>
 <div id="connections"></div>${pick('mini:guide','bulb','Схемы Mini','D1, NodeMCU, C3 и S2')}`);
 drawWiring();
}
function drawWiring(){
 const board=$('#wireBoard').value,part=$('#wirePart').value,card=wireAtlas[board][part];
 const warning=board==='classic'&&card.title.includes('Pro')?' На обычной ESP32 показано только подключение, функция требует Pro.':'';
 $('#connections').innerHTML=`<h3>${esc(card.title)}</h3>
 <div class="routeTable">${card.wires.map(([a,b,c],i)=>btn('wire:'+i,
 '<span>'+esc(a)+'</span><i style="color:'+(wireColor(i)||c)+'"></i><span>'+esc(b)+'</span>','wire',a+' — '+b)).join('')}</div>
 <p class="wirePair" aria-live="polite" id="wirePair"></p>
 <label>Цвет провода в этом проекте<select id="cable"><option value="">Как на схеме</option>
 ${Object.entries(cableColors).map(([c,name])=>'<option value="'+c+'">'+name+'</option>').join('')}</select></label>
 <p>${esc(card.note+warning)}</p><p class="help">Показаны примеры GPIO. Учитывайте занятые контакты, питание и поддержку модулей. Для Lite недоступны микрофон, радио на плате и расширенный ИК-редактор.</p>`;
 selectWire(part==='hx1838'?2:0);
}
function selectWire(index){
 const buttons=overlay.querySelectorAll('.wire');
 buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(index===i)));
 $('#cable').value=wireColor(index);
 $('#wirePair').textContent=Array.from(buttons[index].querySelectorAll('span'),s=>s.textContent).join(' ↔ ');
}
const destinations=[
 ['wifi','tools:router','Адрес в роутере','подключение keenetic tp link asus'],
 ['graph','tools:path','Маршрут по экранам','ошибка журнал разделов согласие'],
 ['info','tools:version','Руководство для моей версии','прошивка инструкция меню'],
 ['projects','tools:legacy','Замена виджетов Legacy','каналы перенос миграция'],
 ['magic','tools:photo','Ориентация на снимке','фото матрица верх'],
 ['sun','tools:check','Проверка регуляторов','проверить яркость скорость масштаб восстановить'],
 ['projects','nav:projects','Мои проекты','комната устройство лампа выбрать переключить'],
 ['bulb','welcome:guide','Питание и проверка','ток лента проводка модули оборудование монтаж ws2812b'],
 ['projects','welcome:transfer','Копия и перенос','телефон восстановление резервная копия экспорт импорт'],
 ['plus','new','Добавить устройство','новая лампа подключить проект создать'],
 ['config','project','Адрес и пароль проекта','ip wi-fi сеть токен сервер переименовать'],
 ['clock','interval','Обновление данных','частота опрос интервал вручную'],
 ['config','comfort:settings','Удобство управления','контраст текст вибрация поворот кнопки шрифт шаг задержка'],
 ['projects','layout','Вид меню','панель вкладки высота разделы навигация скрыть'],
 ['projects','route','Порядок комнат','маршрут порядок список комнаты проекты'],
 ['bulb','mini:guide','FireLamp Mini · D1 и NodeMCU','oled esp8266 esp8285 esp32-c3 esp32-s2 lolin c3 s2 d1 mini lite pro nodemcu ssd1306 лента подключение'],
 ['projects','profiles','Сравнение сборок','lite esp32 pro функции контроллеры платы'],
 ['info','helpIndex','Справка без интернета','сборки инструкция pro lite модули'],
 ['wifi','diagnose','Нет связи с лампой','проверка роутер диагностика подключение ip сеть wi-fi'],
 ['info','pinNames','Обозначения контактов','out s gnd vcc din dout sda scl плюс минус земля'],
 ['info','upgradeHelp','Обновление APK','подпись приложение установка конфликт ключей'],
 ['projects','transferHelp','Смена телефона','перенести настройки файлы пароли'],
 ['trash','cleanupHelp','Перед очисткой данных','удаление потеря альбомы резервная копия'],
 ['graph','history','Журнал сеанса','история ошибка ответ нет связи команда'],
 ['config','tileSettings','Плитка Android','шторка быстрые настройки включить свет'],
 ['info','wiring','Схемы подключения','провод контакт вывод gpio hx1838 плата модуль схема'],
 ['edit','editHome','Редактор пульта','добавить виджет убрать изменить расположение'],
 ['clock','routines','Сценарии','автоматизация проба паузы запись условие расписание'],
 ['magic','workshop','Мастерская света','сцена проект узор студия'],
 ['home','roomWidgets','Виджеты Android','рабочий стол ярлык'],
 ['plus','wizard:start','Мастер новой комнаты','комплект черновик шаги подключить'],
 ['projects','groups','Общее управление','группа этаж комнаты яркость лампы метки'],
 ['info','support','Помощник мастера','ремонт диагностика сборка заметки webview gif проверка печать'],
 ['magic','ir','ИК-пульты','обучить пульт hx1838 кнопки жесты макросы'],
 ['magic','pocket','Пиксельный экран','рюкзак рисунки рисовать фото игры альбом вывеска'],
 ['play','nav:radio','Радио','звук станция частота слушать музыка'],
 ['bulb','mode:garland','Гирлянда','окно часы балкон подсветка'],
 ['sun','mode:tv','Телевизор','камера телевизор задняя подсветка тв экран без камеры mediaprojection'],
 ['info','privacy','Данные и камера','приватность разрешения хранение секреты'],
 ['wifi','manual','Подключение FireLamp','настройка сеть инструкция справка'],
 ['projects','aboutLegacy','Blynk Legacy','канал старый сервер'],
];
const synonyms={sleep:'погасить позже таймер выключения заснуть уснуть',bri:'ярче темнее тусклее потемнее светлее',on:'включить выключить свет',fx:'сменить узор режим',color:'цвета оттенок rgb'};
const normalizeMenu=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[ -]+/g,' ');
function searchMenu(){
 sheet('Поиск по меню','<input type="search" id="menuQuery" placeholder="Например, погасить" aria-label="Поиск по меню"><div id="matches"></div>');
 findMenu('');$('#menuQuery').focus();
}
const miniKey=key=>['on','bri','fx','sleep'].includes(key);
const unsupportedMini=action=>['ir','pocket','workshop','mode:tv','mode:garland','nav:tv','camera','screenAsk','screenLaunch','garland'].includes(action);
function findMenu(query){
 const words=normalizeMenu(query).trim().split(' ');
 const items=current.widgets.map((w,i)=>[symbol(w),'jump:'+i,w.title,desc(w)+' '+(synonyms[w.key]||'')+
  (w.key==='fx'&&effects.includes(Device.balanceName)?' световой балансир качели':'')]);
 const links=destinations.filter(([,a])=>!['ir','pocket','workshop','routines'].includes(a)||current.kind!=='legacy');
 if(current.kind==='demo')links.push(['plus','copyDemo','Перенести демопульт','из демо копировать раскладку']);
 const html=items.concat(links).filter(([,a,t,terms])=>{
  if(Device.isMini(current)&&(unsupportedMini(a)||a.startsWith('jump:')&&
    !miniKey(current.widgets[Number(a.slice(5))]?.key)))return false;
  const keys=normalizeMenu(t+' '+terms);
  return words.every(word=>keys.includes(word));
 }).map(([sym,a,t])=>pick(a,sym,t,a.startsWith('jump:')?'Пульт · '+current.name:'')).join('');
 $('#matches').innerHTML=html||'<p>Ничего не найдено. Попробуйте «ярче», «пульт» или «схема».</p>';
}
function jumpToWidget(w,i){
 nav('home');
 const target=$('[data-widget="'+i+'"]');
 if(!target)return toast('Виджет недоступен в текущем режиме лампы');
 if(target.closest('details'))target.closest('details').open=true;
 target.scrollIntoView({block:'center'});
 target.classList.add('found');
 if(!busy&&connected&&['sleep','fx'].includes(w.key)&&(w.key!=='fx'||effects.length))choose(w);
}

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
 const msg={423:'Проверьте режим защиты и снимите блокировку управления лампой',507:'Недостаточно места для сохранения настроек',401:'Проверьте пароль или токен',403:'Доступ запрещён',409:'Команда недоступна в текущем режиме',404:'Проверьте адрес и тип устройства',400:'Сервер отклонил запрос'};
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
 const duration=window.Native?.toastDuration?.()||3500;
 toastId=setTimeout(()=>notice.hidden=true,Math.max(3500,duration));
}
let returnFocus;
function close(){
 window.FireDiscovery?.stop();
 Launcher.stopVoice();Comfort.cancel();Routines.cancel();
 if(overlay.hidden)return;
 overlay.hidden=true;overlay.innerHTML='';document.body.classList.remove('locked');
 app.inert=false;Comfort.syncKeys();
 if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
 returnFocus=null;
}
function sheet(title,html){
 window.FireDiscovery?.stop();
 Launcher.stopVoice();
 if(overlay.hidden)returnFocus=document.activeElement;
 Comfort.cancel();overlay.hidden=false;overlay.classList.toggle('expanded',!!db.tall);document.body.classList.add('locked');app.inert=true;
 overlay.innerHTML=`<section role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="row sheetHead"><h2>${esc(title)}</h2>${btn('close',icon('x'),'square','Закрыть')}</div>${html}</section>`;
 overlay.querySelector('button').focus({preventScroll:true});
}
function invalid(id,msg){
 const el=$('#'+id),error=document.createElement('small');
 overlay.querySelector('#correction')?.remove();
 overlay.querySelectorAll('[aria-invalid]').forEach(field=>{
  field.removeAttribute('aria-invalid');field.removeAttribute('aria-describedby');
 });
 error.id='correction';error.setAttribute('role','alert');error.textContent=msg;
 (el.closest('label')||el).after(error);
 el.setAttribute('aria-invalid','true');el.setAttribute('aria-describedby','correction');
 el.focus();el.select?.();
}
function btn(action,content,cls='',label='',disabled=false){
 return `<button type="button" class="${cls}" data-action="${esc(action)}" ${label?'aria-label="'+esc(label)+'"':''} ${disabled?'disabled':''}>${content}</button>`;
}
function primary(action,title,sym='plus'){return btn(action,icon(sym)+esc(title),'primary')}
function pick(action,sym,title,hint='',checked=false,balance=false){
 return btn(action,`${icon(sym)}<span>${esc(title)}${hint?'<small>'+esc(hint)+'</small>':''}${balance?Visuals.balancePreview():''}</span>${icon(checked?'check':'right')}`,'pick'+(checked?' selected':''));
}
function loadProject(p){
 SetupTools.log('Пульт');
 revision++;current=p;db.active=p.id;editing=false;page='home';connected=false;busy=false;latestError='';data={};effects=[];
 if(p.kind==='demo'){
  effects=demoEffects;data=demoState;connected=true;
 }
 save();close();render();refresh();
}
function nav(name){
 SetupTools.log(({home:'Пульт',radio:'Радио',tv:'Подсветка',projects:'Проекты',settings:'Настройки'})[name]);
 editing=false;page=name;close();render();window.scrollTo(0,0);
 if(name==='home'&&!connected)refresh();
}
function blocked(){return Household.active()||touching||!overlay.hidden||editing||document.hidden||page!=='home'}
// A first switch-on can send both power and brightness in one request.
// Keep the first-use setting for retry until the lamp confirms both fields.
function confirmed(p,key,value,state,firstLevel){
 if(key==='bri'&&value===0&&Device.isMini(p))return state.on===false;
 if(key==='bri'&&p.kind==='fire')return Device.sameBrightness(p,value,state.bri);
 if(state[key]!==value)return false;
 if(firstLevel!==undefined){
  if(!Device.sameBrightness(p,firstLevel,state.bri))return false;
  if(p.firstLimit){delete p.firstLimit;save()}
 }
 return true;
}
function reportWidget(p,state){
 if(window.Native?.widgetStatus)Native.widgetStatus(p.id,p.name,state.on,state.bri,state.sleep);
 else window.Native?.reportRoom?.(p.id,p.name,state.on,state.bri);
}
async function sync(key,value,manual=false){
 const p=current,rev=revision;
 if(busy||p.kind==='demo')return;
 const entry=(key||manual)?record(p,key):null;
 if(key==='on')entry.title=value?'Включить свет':'Выключить свет';
 if(key==='bri')entry.title+=' · '+Math.round(value*100/255)+'%';
 if(key==='sleep')entry.title+=value?' · '+value+' мин':' · отменить';
 let accepted=false,firstLevel;
 busy=true;
 if(!connected||manual||key)render();
 try{
  if(key){
   firstLevel=await Device.write(p,key,value,request);
   Routines.captureCommand(p,key,value);
   accepted=true;
   entry.result='Команда принята. Проверяем состояние';
   await new Promise(resolve=>setTimeout(resolve,240));
  }
  if(rev!==revision){if(entry)entry.result='Проверка прервана при смене проекта';return}
  const wasMini=Device.isMini(p);
  const state=await Device.read(p,request);
  if(rev!==revision){if(entry)entry.result='Проект изменён во время запроса';return}
  if(p.kind==='fire'&&wasMini!==Device.isMini(p))effects=[];
  data=state;connected=true;latestError='';issue='';Routines.addReading(p,state.bri);
  const matched=key&&confirmed(p,key,value,state,firstLevel);
  if(p.kind==='fire'){
   reportWidget(p,state);
   if(matched&&p.launcher?.recent)Launcher.recent(p,key,value);
  }
  if(entry){
   entry.result=!key?'Получено состояние':!(key in state)||state[key]==null?'Команда принята без проверки значения':
     matched?'Изменение подтверждено':'Ответ получен, значение отличается';
  }
  if(p.kind==='fire'&&(!effects.length||manual||Device.isMini(p))){
   try{const items=await Device.effects(p,request);if(rev===revision)effects=items}
   catch(ignore){if(rev===revision){effects=[];if(manual)toast('Список эффектов недоступен')}}
  }
  if(manual&&rev===revision)toast('Состояние обновлено');
  if(key&&rev===revision)Comfort.announce(entry.title+' · '+entry.result,entry.result==='Изменение подтверждено'?1:2);
 }catch(e){
  if(entry){
   const failure=e.status===0?'Нет ответа':Number.isInteger(e.status)?'HTTP '+e.status:'Ответ не распознан';
   entry.result=(accepted?'Команда принята, проверка не удалась · ':'')+failure;
  }else if(rev===revision&&!latestError)record(p,null,'Связь прервалась');
  if(rev!==revision)return;
  if(p.kind==='fire')window.Native?.widgetOffline?.(p.id);
  issue=String(e.status??'format');
  latestError=(Number.isInteger(e.status)&&e.status>0&&!e.message?.startsWith('Ошибка HTTP')?'HTTP '+e.status+' · ':'')+(e.message||'Нет ответа от устройства');connected=false;
 }finally{
  if(rev===revision){
   if(entry&&!connected)Comfort.announce(entry.result,3);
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
 if(Device.isMini(current)&&key==='sleep'&&value&&!data.on)return toast('Для таймера сначала включите свет');
 if(key==='bri'&&current.firstLimit&&current.kind==='fire')value=Math.min(value,Math.floor(current.firstLimit*255/100));
 close();
 if(key==='on'&&!value&&Comfort.delay(()=>sync(key,value)))return;
 if(current.kind!=='demo'){sync(key,value);return}
 record(current,key,'Пробное действие на телефоне');Routines.captureCommand(current,key,value);
 if(key==='bri')Routines.addReading(current,value);
 toast('Демо · изменился только экран телефона');Comfort.announce('Демо · изменился только экран телефона',1);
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
const pretty=p=>Device.isMini(p)?'FireLamp Mini':p.kind==='demo'?'Демонстрация':p.kind==='legacy'?'Blynk Legacy':'FireLamp';
const tvIcon='<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg>';
let radioView=null,radioOutput='phone';
function mountRadio(){
 const project=current;
 const phone=window.Native&&typeof Native.radio==='function'?raw=>Native.radio(raw):null;
 const lamp=project.kind==='fire'&&!Device.isMini(project)?async command=>{
  const path=command?'/radio':'/radio/status';
  return panelRequest(project,path,command);
 }:null;
 radioView=FireRadio.mount($('#radio-panel'),{app:true,lamp,phone,studio:lamp?cmd=>panelRequest(project,'/studio',cmd):null,name:project.name,
  output:Device.isMini(project)?'phone':radioOutput,change:target=>{radioOutput=target}});
}
function render(){
 if(radioView){radioView.destroy();radioView=null}
 const links=[['home','Пульт',icon('home')],['tv','Подсветка',tvIcon],['radio','Радио',FireRadio.icon],['projects','Проекты',icon('projects')],['settings','Настройки',icon('config')]];
 const visible=links.filter(([key])=>!(key==='tv'&&Device.isMini(current))&&
  (!['tv','radio'].includes(key)||!db.hidden?.includes(key)));
 const body=page==='home'?dashboard():page==='tv'?lights():page==='radio'?'<div id="radio-panel"></div>':page==='projects'?projects():settings();
 const active=page==='home'?(editing?btn('edit',icon('play')+'Готово','edit ready'):btn('edit',icon('edit')+'Изменить','edit')):'';
 app.classList.toggle('simpleView',db.simple===true&&!editing&&page==='home');
 app.innerHTML=`${Comfort.side()}<div class="shell"><header class="row"><div class="logo">${mark}FireLamp <span>Remote</span></div><div class="menuTools">${btn('searchMenu','<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/></svg>','square','Поиск по меню')}${active}</div></header><main>${body}</main></div>
 <nav class="${visible.length<links.length?'short':''}">${visible.map(([dest,label,img])=>btn('nav:'+dest,img+`<span>${label}</span>`,page===dest?'active':'')).join('')}</nav>`;
 Comfort.apply();
 if($('#garland'))garlandChange();
 if(page==='radio')mountRadio();
}
function dashboard(){
 const p=current;
 const caption=p.kind==='demo'?'Демо':busy?'Обновление':connected?'На связи':'Нет связи';
 const statusIcon=p.kind==='demo'?'play':busy?'refresh':connected?'check':'x';
 const head=`<div class="row title">${btn('nav:projects',`<h1>${esc(p.name)}</h1>`+icon('down'),'projectTitle')}
 ${!editing?btn('comfort:clean',icon('home'),'square cleanToggle','Показать или скрыть служебные кнопки'):''}${btn('refresh',icon(statusIcon)+caption,'status '+(p.kind==='demo'?'demo':connected?'online':''),caption+' · обновить состояние',busy)}</div>`;
 const error=latestError&&!editing?`<div class="alert">${esc(latestError)} ${btn('refresh','Повторить','link','',busy)}${btn('cfg:'+p.id,'Настроить','link')}${btn('history','Журнал','link')}${btn('assist:case',current.repairs?.[issue]?'Что помогло':'Заметка','link')}${p.kind==='fire'?btn('diagnose','Проверить сеть','link'):''}</div>`:'';
 if(editing)return head+btn('comfort:compare','Сравнить и сохранить черновик','outline')+`<p class="help">Меняйте порядок стрелками. Нажмите на название виджета, чтобы настроить его.</p>`+p.widgets.map((w,i)=>Device.isMini(p)&&!miniKey(w.key)?'':`<div class="move">
 ${btn('widget:'+i,`${icon(symbol(w))}<span>${esc(w.title)}<small>${esc(desc(w))}</small></span>`,'pick')}
 ${btn('up:'+i,icon('up'),'square','Выше',!i)}${btn('down:'+i,icon('down'),'square','Ниже',i===p.widgets.length-1)}</div>`).join('')+primary('add','Добавить виджет');
 const folders=new Map();
 const content=p.widgets.map((w,i)=>{
  const size=w.half==null?'':w.half?' data-width="half"':' data-width="full"';
  const attrs=' data-widget="'+i+'" data-accent="'+Number(w.accent||0)+'"'+size;
  const html=card(w,i).replace(/^<(div|button) /,'<$1'+attrs+' ');
  if(!w.folder||!html)return html;
  if(!folders.has(w.folder))folders.set(w.folder,[]);
  folders.get(w.folder).push(html);return '';
 }).join('')+Array.from(folders,([name,tiles])=>'<details class="widgetFolder" '+(SetupTools.isOpen(p,name)?'open':'')+'><summary>'+esc(name)+'</summary><div class="grid">'+tiles.join('')+'</div></details>').join('');
 const roomInfo=p.kind==='fire'&&Groups.context(p);
 const pending=p.layoutDraft?'<div class="panel">Есть черновик раскладки '+btn('comfort:resume','Продолжить','link')+btn('comfort:discard','Удалить черновик','link')+'</div>':'';
 const mini=Device.isMini(p);
 const scenarios=Routines.recording()?btn('routine:finish','Завершить запись','outline'):btn('routines','Сценарии','outline');
 const tools=p.kind==='legacy'?'':(mini?'':'<div class="toolsGrid">'+btn('ir','ИК-пульты','outline')+
  btn('pocket','Пиксельный экран','outline')+'</div>')+
  '<div class="toolsGrid">'+(mini?btn('mini:guide','Подключение','outline'):btn('workshop','Мастерская света','outline'))+
  scenarios+'</div>';
 return Welcome.banner(p)+Personas.bar()+head+error+pending+Spaces.favorites()+(mini?Mini.banner():SetupTools.kit(p))+
  (roomInfo?'<p class="help">'+roomInfo+'</p>':'')+tools+`<div class="grid">${content}</div>`+
  (content?'':primary('add','Добавить виджет'))+
 (p.kind==='demo'?(Welcome.visible(p)?'':btn('new',icon('plus')+'Подключить устройство','outline add'))+btn('copyDemo','Перенести демопульт','outline add'): '');
}
function symbol(w){return library[w.key]?library[w.key][1]:templates[w.type][1]}
function desc(w){return library[w.key]?library[w.key][0]:'Канал '+w.key+' · '+templates[w.type][0]}
function colorWords(hex){
 const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16));
 const hi=Math.max(r,g,b),delta=hi-Math.min(r,g,b);
 if(!delta)return (hi===255?'Белый':hi===0?'Чёрный':'Серый')+', без насыщенности';
 const h=((hi===r?(g-b)/delta:hi===g?(b-r)/delta+2:(r-g)/delta+4)+6)%6;
 const name=['Красный','Оранжевый','Жёлтый','Салатовый','Зелёный','Мятный','Бирюзовый','Голубой','Синий','Фиолетовый','Пурпурный','Розовый'][Math.round(h*2)%12];
 return name+', насыщенность '+Math.round(delta*100/hi)+'%';
}
function card(w,i){
 const {type,key}=w,v=data[key],isFire=!!library[key],unknown=v==null;
 const spoken=String(w.title).trim().toLowerCase();
 const sameName=isFire&&spoken!==library[key][0].toLowerCase()&&current.widgets.some(other=>
  other!==w&&library[other.key]&&String(other.title).trim().toLowerCase()===spoken);
 const voice=w.title+' · '+current.name+(!isFire?' · канал '+key:sameName?' · '+library[key][0]:'');
 const title=`<span class="label">${icon(symbol(w))}<span>${esc(w.title)}</span></span>`;
 const pin=isFire?'':`<span class="pin">${esc(key)}</span>`;
 const lock=!connected||busy;
 const off=lock?' disabled':'';
 if(Device.isMini(current)&&!miniKey(key))return '';
 if(isFire&&current.kind==='fire'&&connected&&!(key in data))return '';
 if(type==='switch'){
  const action=btn('toggle:'+i,`<span class="switch ${v?'lit':''}"></span>`,'toggle',(v?'Выключить ':'Включить ')+voice,lock);
  if(key==='on')return `<div class="tile power">${lamp(Object.assign({},initial,data,{on:connected&&data.on}),effects[data.fx]===Device.balanceName)}<div>${title}<strong>${!connected||unknown?'—':v?'Включено':'Выключено'}</strong>${action}</div></div>`;
  return `<div class="tile row">${title}${pin}${action}</div>`;
 }
 if(type==='slider'){
  const x=unknown?w.min:Math.max(w.min,Math.min(w.max,v)),pct=(x-w.min)*100/(w.max-w.min);
  const label=unknown?'—':isFire&&!(key==='bri'&&current.briRaw)?Math.round(pct)+'%':esc(v);
  const level=key==='bri'?btn('level','<strong>'+label+'</strong>','level','Точная яркость · '+label,lock||unknown):'<strong>'+label+'</strong>';
  return `<div class="tile slider"><div class="row">${title}${pin}${level}</div>
  <input aria-label="${esc(voice)}" data-index="${i}" type="range" min="${w.min}" max="${w.max}" value="${x}" style="--p:${pct}%"${off}>${key==='bri'?SetupTools.limits():''}</div>`;
 }
 if(type==='color'){
  const colors=['#ff674f','#ffb958','#ffe7b6','#72eb99','#54dbe1','#658cff','#be81ff'];
  const unavailable=lock||key==='color'&&!data.on;
  const chosen=unknown?'':String(v).toLowerCase();
  return `<div class="tile colors"><div class="row">${title}${pin}<small>${!lock&&unavailable?'Включите свет':chosen?esc(chosen.toUpperCase()):key==='color'?'Из эффекта':'—'}</small></div>
  <div class="swatches">${colors.map((c,n)=>btn('color:'+i+':'+c,`<i style="background:${c}"></i>`,chosen===c?'chosen':'',colorWords(c)+' · '+voice,unavailable)).join('')}${btn('rgb:'+i,'<i class="rainbow"></i>','','Свой цвет · '+voice,unavailable)}</div></div>`;
 }

 if(type==='player')return `<div class="tile"><div class="row">${title}${pin}</div><div class="controls">${[['prev','Назад'],['play','Вкл.'],['stop','Выкл.'],['next','Далее']].map(([cmd,name])=>btn('player:'+key+':'+cmd,name,'',name+' · '+voice,lock)).join('')}</div></div>`;
 if(type==='text')return btn('text:'+key,`${title}${pin}${icon('right')}`,'tile row','',lock);
 if(type==='gauge'){
  const pct=unknown?0:Math.max(0,Math.min(100,(v-w.min)*100/(w.max-w.min)));
  return `<div class="tile"><div class="row">${title}${pin}</div><h2>${unknown?'—':esc(v)+' '+esc(w.unit||'')}</h2><div class="meter"><i style="width:${pct}%"></i></div></div>`;
 }
 const text=key==='fx'?(data.color?'Свой цвет':effects[v]||(unknown?'—':'№ '+v)):(unknown?'—':v?v+' мин':'Выкл.');
 const preview=key==='fx'&&text===Device.balanceName?Visuals.balancePreview():'';
 return btn('select:'+i,`<div class="row">${title}${icon('right')}</div><strong>${esc(text)}</strong>${preview}`,'tile half '+key,'',lock||(key==='fx'&&!effects.length)||(key==='sleep'&&Device.isMini(current)&&!data.on));
}

function projects(){
 return `<h1>Проекты</h1><p class="help">Каждое устройство имеет свой пульт и набор виджетов.</p>`+
 (db.setup?pick('wizard:start','edit','Продолжить · '+db.setup.name,'Черновик комнаты'):'')+
 (window.Native?.hasLocalVoice?.()?pick('launcher:find','play','Назвать комнату','Локальный голосовой поиск'):'')+
 pick('space:list','home','Дом · '+(db.spaceName||'Основной'),'Сменить или создать отдельное пространство')+
 pick('space:sets','projects','Мои группы','Состав, сценарии и быстрый доступ')+
 pick('groups','projects','Общее управление','По этажам, меткам или списку')+
 (db.projects.length>1?btn('route',icon('projects')+'Порядок комнат','link'):'')+
 db.projects.map(p=>`<div class="move">${pick('open:'+p.id,p.kind==='demo'?'play':'wifi',p.name,pretty(p)+(p.base?' · '+p.base.replace(/^https?:\/\//,''):''),p.id===current.id)}
 ${btn('cfg:'+p.id,icon('edit'),'square','Изменить проект')}</div>`).join('')+primary('new','Новый проект');
}
function menuLayout(){
 const items=[['tv','Подсветка'],['radio','Радио']];
 sheet('Вид меню','<h3>Нижняя навигация</h3>'+
  items.map(([key,name])=>'<label class="check"><input type="checkbox" data-tab="'+key+'" '+(!db.hidden?.includes(key)?'checked':'')+'> '+name+'</label>').join('')+
  '<p class="help">Скрытые вкладки остаются доступны через поиск.</p>'+
  '<h3>Окна настроек</h3><label class="check"><input id="tall" type="checkbox" '+(db.tall?'checked':'')+'> Разворачивать по высоте</label>'+
  primary('saveLayout','Сохранить','check'));
}
function projectRoute(){
 sheet('Порядок комнат','<p class="help">Расположите пульты в порядке обхода. Порядок сохраняется сразу.</p>'+
  db.projects.map((p,i)=>'<div class="move"><strong>'+esc(p.name)+'</strong>'+
   btn('earlier:'+i,icon('up'),'square','Поднять '+p.name,!i)+
   btn('later:'+i,icon('down'),'square','Опустить '+p.name,i===db.projects.length-1)+'</div>').join('')+
  primary('nav:projects','К проектам','check'));
}
function settings(){
 return `<h1>Настройки</h1>${Welcome.settings()}${Device.isMini(current)?Mini.banner():''}<div class="panel">${pick('cfg:'+current.id,'config',current.name,'Настройки проекта')}${pick('interval','refresh','Обновление данных',db.interval?`Каждые ${db.interval} с`:'Вручную')}${pick('reset','home','Вернуть исходные виджеты','Только для текущего проекта')}</div>
 <h3>Семья</h3><div class="panel">${pick('persona:open','projects','Профили телефона','Имя, цвет и свой пульт')}${pick('household','home','Семейный дом','Войти по личной ссылке')}</div>
 <h3>Быстрый доступ</h3><div class="panel">${pick('comfort:settings','sun','Удобство управления','Размер, контраст, шаг и управление одной рукой')}${pick('layout','home','Вид меню','Вкладки и высота окна')}${pick('roomWidgets','projects','Виджеты Android','Пульты и ярлыки на рабочем столе')}${pick('tileSettings','power','Плитка Android','Свет из шторки телефона')}${pick('wiring','bulb','Схемы подключения','Плата, контакты и провода')}${pick('history','graph','Журнал сеанса','Команды и ответы пульта')}</div>
 <h3>Помощь</h3><div class="panel">${pick('tools:path','graph','Маршрут по экранам','Запись только по вашему выбору')}${pick('tools:version','info','Руководство для моей версии')}${pick('tools:check','sun','Проверка регуляторов','Проба с восстановлением')}${pick('support','config','Помощник мастера','Сборка, обслуживание, печать')}${pick('helpIndex','info','Справка без интернета','Платы, разъёмы, обновление APK')}${pick('diagnose','wifi','Нет связи с лампой','Пошаговая проверка сети')}</div>
 <h3>Подключение</h3><div class="panel">${pick('manual','wifi','Лампа по Wi-Fi','FireLamp Pro, ESP32, Lite и Mini')}${pick('familyEdit','projects','Семейные сцены','Правка по временной ссылке')}${pick('aboutLegacy','projects','Сервер Blynk Legacy','Виртуальные каналы и HTTP API')}${pick('privacy','info','Данные и камера','Хранение и разрешения')}</div><p class="help">FireLamp Remote · 1.12<br>Локальное управление и интернет-радио.</p>`;
}

let modeTab='tv';
function lights(){
 return `<div class="segments">${btn('mode:tv',tvIcon+'ТВ',modeTab==='tv'?'selected':'')}${btn('mode:garland',icon('magic')+'Гирлянда',modeTab==='garland'?'selected':'')}</div>`+(modeTab==='tv'?television():garland());
}
const garlandNames=['Северное сияние','Огоньки','Снег','Радуга'];
function garland(){
 const g=current.garland||{w:16,h:16,mode:0,level:20,clock:true,temp:'',snake:false,ids:[]};
 const other=db.projects.filter(p=>p.kind==='fire'&&p!==current&&!Device.isMini(p));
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
const ledCount=cfg=>cfg.h+cfg.v+(cfg.bottom??cfg.h)+(cfg.leftSide??cfg.v);
function tvPanel(cfg){
 const value=(id,x)=>Number.isInteger(cfg[id])?cfg[id]:x;
 const flags=['Искать чёрные полосы','Быстрая реакция на смену сцены','Смешивать цвета в углах','Подавлять белые субтитры','Спорт · меньше зелени','Тёплый свет через 30 с паузы','Убирать неподвижные блики'];
 const corners=['Верхний левый','Верхний правый','Нижний правый','Нижний левый'];
 const list=(id,labels,x,min,max)=>labels.map((label,i)=>numberField(id+i,label,value(id+i,x),min,max)).join('');
 return `<details><summary>Монтаж и калибровка</summary>
 <label>Длины сторон<select id="separate">${options(['Симметричные','Отдельные'],Number(!!cfg.separate))}</select></label>
 <div id="sideConfig" ${cfg.separate?'':'hidden'}>
 <div class="two">${numberField('bottom','Снизу',value('bottom',cfg.h),0,477)}${numberField('leftSide','Слева',value('leftSide',cfg.v),1,478)}</div>
 <p class="help">Для трёх сторон укажите снизу 0. Разрыв под подставку задаётся по центру.</p>
 ${rangeField('gap','Разрыв',value('gap',0),0,70,'%')}</div>
 <p>Глубина полосы анализа, %</p><div class="two">${list('depth',['Верх','Справа','Низ','Слева'],8,1,30)}</div>
 <p>Сдвиг каждого угла внутрь рамки в процентах по X и Y</p>
 ${corners.map((label,i)=>'<p>'+label+'</p><div class="two">'+numberField('corner'+(i*2),'X',value('corner'+(i*2),0),0,30)+numberField('corner'+(i*2+1),'Y',value('corner'+(i*2+1),0),0,30)+'</div>').join('')}
 <p>Поправка на цвет стены, %</p><div class="two">${list('gain',['Красный','Зелёный','Синий'],100,30,150)}</div>
 <label>После 2,5 с<select id="lockCamera">${options(['Автоматический баланс и свет','Зафиксировать, если доступно'],Number(!!cfg.lockCamera))}</select></label>
 </details><details><summary>Обработка изображения</summary>
 <label>Цвет зоны<select id="sampling">${options(['Среднее','Медиана','Преобладающий цвет'],value('sampling',0))}</select></label>
 <label>Исключить логотип<select id="logo">${options(['Без маски',...corners],value('logo',0))}</select></label>
 ${rangeField('floor','Минимум RGB',value('floor',0),0,25,'')}
 ${flags.map((title,i)=>'<label>'+title+'<select id="tvFilter'+i+'">'+options(['Выкл','Вкл'],(cfg.filters>>i)&1)+'</select></label>').join('')}
 <p class="help">На Android 10 и новее при нагреве частота снижается автоматически. После охлаждения возвращается постепенно.</p></details>`;
}
function television(){
 const cfg=tvConfig(),legacy=current.kind==='legacy';
 return `<h1>Подсветка ТВ</h1>
 <div class="tv"><div class="screen"><i></i></div></div>
 ${pick('nav:projects','wifi',current.name,pretty(current))}
 ${legacy?'<p class="help">Для передачи цветов выберите проект FireLamp Pro или обычной ESP32 с DDP. Для проверки камеры можно открыть демопроект.</p>'+primary('nav:projects','Сменить проект','projects'):
 `<p class="help">${current.kind==='demo'?'Демо показывает цвета с камеры без передачи на ленту.':'Включите приём DDP на лампе и подключите телефон к той же сети Wi-Fi.'} Направьте телефон на телевизор и совместите рамку с экраном.</p>
 <div class="panel tvForm">
 <div class="row"><h3>Лента по периметру</h3><b id="count">${ledCount(cfg)} LED</b></div>
 <div class="two">${numberField('h','Верх',cfg.h,1,478)}${numberField('v','Справа',cfg.v,1,478)}</div>
 <small>По умолчанию противоположные стороны одинаковы. Всего от 4 до 480 LED.</small>
 ${tvPanel(cfg)}
 <label>Начало ленты<select id="start">${options(['Сверху слева','Сверху справа','Снизу справа','Снизу слева'],cfg.start)}</select></label>
 <label>Направление<select id="reverse">${options(['По часовой стрелке','Против часовой стрелки'],Number(cfg.reverse))}</select></label>
 ${rangeField('level','Яркость',cfg.level,1,100,'%')}${rangeField('smooth','Сглаживание',cfg.smooth,0,90,'%')}${rangeField('fps','Частота',cfg.fps,5,20,' кадр/с')}</div>
 ${primary('camera','Открыть камеру','play')}
 ${pScreen()}
 ${btn('tvHelp',icon('info')+'Как настроить ленту','outline add')}`}`;
}
function pScreen(){
 if(current.kind!=='fire'||!window.Native?.screenLight)return '';
 return btn('screenAsk','Подсветка от экрана телефона','outline')+
  btn('screenStop','Остановить передачу экрана','link')+
  '<small>Для доступного содержимого Android. Камера и микрофон не используются.</small>';
}
function screenAsk(){
 if(window.Native?.screenInUse?.())return toast('Сначала остановите текущую передачу экрана.');
 const cfg=tvChange();
 if(!cfg)return toast('Сверьте количество диодов и длину сторон');
 sheet('Цвета с экрана телефона','<p>Передача на «'+esc(current.name)+'» · '+ledCount(cfg)+' LED · яркость '+cfg.level+'%.</p>'+
  '<p>Поделитесь окном или экраном через системный диалог Android. Выбирайте одно приложение, если это доступно. Закройте личные данные. Защищённые окна могут отображаться чёрными.</p>'+
  '<p>Кадры обрабатываются в памяти телефона. На лампу передаются только цвета по краям. Звук не захватывается. Завершите через системную кнопку, уведомление или эту вкладку. Автостоп через два часа.</p>'+
  primary('screenLaunch','Проверить лампу и запросить доступ','right'));
}
function tvChange(){
 const separate=$('#separate').value==='1';
 $('#sideConfig').hidden=!separate;
 const fields=['h','v','start','level','smooth','fps','logo','sampling','floor'];
 for(const [key,count] of [['corner',8],['gain',3],['depth',4]])for(let i=0;i<count;i++)fields.push(key+i);
 if(separate)fields.push('bottom','leftSide','gap');
 const cfg={separate,filters:0,lockCamera:$('#lockCamera').value==='1'};
 for(let i=0;i<7;i++)cfg.filters|=Number($('#tvFilter'+i).value)<<i;
 for(const id of fields){
  const el=$('#'+id);cfg[id]=Number(el.value);
  if(!Number.isInteger(cfg[id])||!el.value||!el.validity.valid)return null;
 }
 cfg.reverse=$('#reverse').value==='1';
 if(ledCount(cfg)>480||ledCount(cfg)<4)return null;
 current.tv=cfg;save();return cfg;
}
async function camera(screen=false){
 const cfg=tvChange(),p=current;
 if(!cfg)return toast('Проверьте длину сторон. Допустимо от 4 до 480 LED.');
 if(!window.Native)return sheet('Режим камеры','<p>Для динамической подсветки установите APK. Эта страница показывает настройки без доступа к камере.</p>');
 if(screen&&(!window.Native?.screenLight||p.kind!=='fire'))return;
 const el=$(screen?'[data-action="screenAsk"]':'[data-action="camera"]');
 if(!el||el.disabled)return;
 el.disabled=true;
 try{
  if(p.kind!=='demo'){
   const t=await Device.tvInfo(p,request);
   if(p!==current||page!=='tv'||!el.isConnected||document.hidden||!overlay.hidden)return;
   if(!t.realtime)throw Error('Для этой прошивки приём DDP недоступен. Проверьте профиль и настройки.');
   if(t.count!==ledCount(cfg))throw Error('В контроллере '+t.count+' LED. Укажите столько же в настройках ленты.');
   if(JSON.stringify(cfg)!==JSON.stringify(tvChange()))throw Error('Настройки изменились. Повторите запуск.');
  }
  if(screen)Native.screenLight(p.base,JSON.stringify(cfg));
  else Native.openAmbient(p.base||'',JSON.stringify(cfg));
 }catch(e){toast(e.message||'Не удалось открыть камеру')}
 finally{el.disabled=false}
}
function ask(title,text,action){
 sheet(title,`<p>${esc(text)}</p>${btn(action,'Подтвердить','primary danger')}${btn('close','Отмена','outline')}`);
}
const input=(id,label,value,max=28)=>`<label>${label}<input id="${id}" type="text" maxlength="${max}" value="${esc(value)}" autocomplete="off"></label>`;
let target=null;
function projectForm(kind,p,source=null){
 target=p||{kind,id:uid(),widgets:widgets(kind)};
 let guide='';
 if(source){
  const items=source.widgets.filter(w=>kind==='fire'?Object.prototype.hasOwnProperty.call(library,w.key):/^V[0-9]+$/.test(w.key));
  target.widgets=items.map(w=>({...w}));
  guide='<p class="help">Переносим расположение и подписи виджетов из проекта «'+esc(source.name)+'». Нужны адрес и собственные данные подключения.</p>'+
   '<p>'+items.map(w=>esc(w.title)).join(' · ')+'</p>';
 }
 const has=!!(p&&window.Native&&Native.hasSecret(p.id));
 const legacy=kind==='legacy';
 const title=legacy?'Blynk Legacy':'FireLamp';
 const form=kind==='demo'?'':`${legacy?'':'<div id="lampDiscovery" class="discovery"></div><details class="miniSetup"><summary>Mini · D1, NodeMCU, C3 и S2</summary><p>Подключите телефон к Wi-Fi лампы. Пароль на OLED или в мониторе USB (115200). В домашней сети введите IP вручную. Пароль owner не требуется.</p>'+btn('mini:ap','Проверить 192.168.4.1','outline')+'</details>'}<small id="shortcutPreview" aria-live="polite"></small>${input('ip',legacy?'Адрес сервера с портом':'IP-адрес лампы',p?p.base:'',48)}
 <small>${legacy?'Например, http://192.168.1.10:8080':'Например, 192.168.1.50'}</small>
 <div class="addressTools">${window.Native?.pastedAddress?btn('pasteIp','Вставить адрес','link'):''}${btn('octets','По частям','link')}</div>
 ${SetupTools.router()}
 ${legacy?'':SetupTools.connect(p)}
 <div id="octets"  hidden><div class="addressParts">${[1,2,3,4].map(n=>`<input id="part${n}" type="text" inputmode="numeric" maxlength="3" aria-label="Часть адреса ${n}">`).join('')}</div>
 <small>Каждая часть от 0 до 255. Порт и протокол останутся прежними.</small>${btn('applyIp','Собрать адрес','outline')}</div>
 <div id="sameAddress" aria-live="polite"></div>
 ${legacy?'':btn('probe','Проверить лампу','outline')+'<div role="status" id="probeResult"></div>'}
 <label>${legacy?'Токен устройства':'Пароль owner, если задан'}<input id="secret" type="password" autocomplete="new-password" maxlength="${legacy?128:80}" placeholder="${has?'Сохранён на телефоне':''}"></label>
 ${has&&!legacy?'<label><input id="drop" type="checkbox"> Удалить сохранённый пароль</label>':''}
 <p class="help">${legacy?'Нужен локальный сервер Legacy и токен уже созданного устройства. ':''}HTTP не шифрует данные. Используйте только доверенную Wi-Fi сеть.</p>
 <details><summary>Сеть без интернета и разрешения</summary>
 <p>Для точки доступа лампы выберите в Android «Оставаться в этой сети», даже если нет интернета. При отказе от камеры по-прежнему доступны питание и яркость. Камера нужна только для подсветки ТВ. Доступ к микрофону нужен только по запросу для анализа звука. Чтение уведомлений для пиксельного экрана подключается отдельно и добровольно.</p></details>`;
 sheet(p?'Изменить проект':title,guide+input('name','Название',p?p.name:title)+form+
 (kind==='fire'?Groups.fields(p):'')+
 primary('saveProject',p?'Сохранить':'Создать проект','check')+(p&&kind!=='demo'?btn('copyPanel:'+p.id,'Скопировать пульт','outline')+btn('remove:'+p.id,'Удалить проект','outline red'):''));
 if(kind!=='demo'){Assistance.previewShortcut();SetupTools.bindForm()}
 if(kind==='fire'&&p&&Device.isMini(p)){
  $('#secret').disabled=true;
  $('#secret').closest('label').hidden=true;
 }
 if(kind==='fire')window.FireDiscovery?.mount($('#lampDiscovery'),()=>probe());
}
function addressParts(){
 return /^(https?:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(:\d{1,5})?\/?$/.exec($('#ip').value.trim().toLowerCase());
}
function openOctets(){
 const parts=addressParts(),fields=overlay.querySelectorAll('.addressParts input');
 if($('#ip').value.trim()&&!parts)return invalid('ip','Для нового адреса очистите поле');
 $('#octets').hidden=false;
 fields.forEach((el,i)=>el.value=parts?parts[2].split('.')[i]:'');
 fields[0].focus();fields[0].select();
}
function applyOctets(){
 const parts=addressParts(),values=[];
 for(const el of overlay.querySelectorAll('.addressParts input')){
  if(!/^\d{1,3}$/.test(el.value)||Number(el.value)>255)return invalid(el.id,'Укажите число от 0 до 255');
  values.push(Number(el.value));
 }
 $('#ip').value=(parts?.[1]||'')+values.join('.')+(parts?.[3]||'');
 $('#ip').dispatchEvent(new Event('input',{bubbles:true}));$('#ip').focus();
}
function checkDuplicate(){
 if($('#probeResult'))$('#probeResult').textContent='';
 $('#confirmMove')?.closest('label')?.remove();
 const host=$('#sameAddress'),parts=addressParts();
 host.innerHTML='';
 if(!parts||target.kind!=='fire')return;
 const port=parts[3]?Number(parts[3].slice(1)):parts[1]==='https://'?443:80;
 const duplicate=db.projects.filter(p=>{
  if(p===target||p.kind!=='fire')return false;
  const u=new URL(p.base);
  return u.hostname===parts[2]&&Number(u.port||(u.protocol==='https:'?443:80))===port;
 });
 if(!duplicate.length)return;
 host.innerHTML='<p>Адрес уже используется. Открыть сохранённый пульт?</p>'+
  duplicate.map(p=>pick('open:'+p.id,'home',p.name,'Открыть проект')).join('')+
  '<label class="check"><input type="checkbox" id="allowDuplicate"> Сохранить ещё один пульт на этом адресе</label>';
}
function localAddress(){
  const parts=addressParts();
  if(!parts)return invalid('ip','Введите локальный IPv4 и при необходимости порт');
  const a=parts[2].split('.').map(Number),port=parts[3]?Number(parts[3].slice(1)):0;
  if(a.join('.')!==parts[2]||a.some(n=>n>255)||!(a[0]===10||a[0]===127||a[0]===192&&a[1]===168||a[0]===172&&a[1]>=16&&a[1]<=31)||parts[3]&&(!port||port>65535))return invalid('ip','Нужен адрес домашней сети и порт от 1 до 65535');
  return (parts[1]||'http://')+parts[2]+(port?':'+port:'');
}
async function probe(){
 if(!$('#octets').hidden)return applyOctets();
 const base=localAddress();
 if(!base)return;
 const button=$('[data-action="probe"]'),result=$('#probeResult');
 const network=SetupTools.wifi();
 if(network==='offline'){
  SetupTools.progress('offline',network);result.textContent='Подключитесь к Wi-Fi лампы. Интернет не требуется.';return;
 }
 button.disabled=true;result.textContent='Читаем профиль без пароля…';SetupTools.progress('waiting',network);
 let msg,profile,step='done';
 try{
  // Never send credentials to an unconfirmed address.
  const read=async address=>{
   let info=JSON.parse(await request('GET',address+'/state','',''));
   if(!/^FireLamp (Pro|ESP32|S3|Lite|Mini)$/.test(info?.profile))throw Error();
   if(info.profile==='FireLamp Mini')info=Device.miniSnapshot(info).info;
   if(address===base)profile=info;
   if(info.profile==='FireLamp Mini')return 'FireLamp Mini · '+Mini.summary(info);
   const fields=[info.profile];
   if(typeof info.chip==='string')fields.push(info.chip.slice(0,32));
   if(Number.isInteger(info.width)&&Number.isInteger(info.height))fields.push(info.width+' × '+info.height);
   return fields.join(' · ');
  };
  const old=target.base;
  const [after,before]=await Promise.all([read(base),old&&old!==base?read(old).catch(()=>null):null]);
  msg=old&&old!==base?'Прежний адрес · '+(before||'нет ответа')+'. Новый адрес · '+after+
   '. '+(before&&before!==after?'Параметры различаются. ':'')+'Сверьте плату перед сохранением. Профиль не идентифицирует устройство.':
   'На связи · '+after+(profile?.profile==='FireLamp Mini'?'. Пароль owner не нужен.':'. Пароль не проверялся.');
 }catch(e){
  step=e.status===401?'login':e.status===403?'denied':e.status===0?'timeout':e.status==null?'format':'error';
  if(e.status===401){
   msg='Лампа ответила и требует входа. Пароль пока не проверялся. Сверьте IP, укажите пароль owner и сохраните проект для проверки входа.';
   if(result.isConnected&&result.textContent)$('#secret')?.scrollIntoView({block:'center'});
  }else if(e.status===0)msg='Нет ответа. Подключитесь к той же сети Wi-Fi и проверьте адрес.';
  else msg=e.status!=null?'Без пароля не удалось прочитать модель. '+e.message:'Профиль FireLamp не распознан';
 }
 button.disabled=false;
 if(result.isConnected&&result.textContent&&localAddress()===base){
  result.textContent=msg;
  SetupTools.progress(step,network);
  const mini=profile?.profile==='FireLamp Mini';
  const secret=$('#secret');
  secret.disabled=mini;
  secret.closest('label').hidden=mini;
  if(mini){
   secret.value='';
   $('#clockCheck').textContent='';
   const tip=$('#connectSteps small');
   if(tip)tip.textContent='Пароль сети с OLED или из USB-монитора вводится в настройках Wi-Fi телефона.';
  }
  else if(profile)SetupTools.clock(profile);
 }
}
function saveProject(){
 const name=$('#name').value.trim(),p=target;
 if(!name)return invalid('name','Введите название проекта');
 let base='';
 if(p.kind!=='demo'){
  if(!window.Native)return toast('Создание подключений доступно в Android-приложении');
  if(!$('#octets').hidden)return applyOctets();
  base=localAddress();
  if(!base)return;
  if($('#allowDuplicate')&&!$('#allowDuplicate').checked){
   $('#sameAddress button').focus();return toast('Откройте существующий пульт или подтвердите создание второго');
  }
  if(p.base&&p.base!==base&&p.kind==='fire'&&!$('#confirmMove')?.checked){
   if(!$('#confirmMove'))$('#probeResult').insertAdjacentHTML('afterend','<label class="check"><input type="checkbox" id="confirmMove"> Сверил устройство. Сохранить новый адрес и оставить виджеты</label>');
   $('#confirmMove').focus();return toast('Проверьте лампу и подтвердите смену адреса');
  }
  if(p.base&&p.base!==base&&tileId()===p.id)return toast('Перед сменой адреса отключите плитку Android в настройках');
  const secret=$('#secret').disabled?'':$('#secret').value,drop=$('#drop')&&$('#drop').checked,has=Native.hasSecret(p.id);
  if(drop&&secret)return invalid('secret','Снимите отметку удаления пароля');
  if(p.base&&p.base!==base&&has&&!secret&&!drop)return invalid('secret','Для нового адреса повторно укажите секрет или удалите пароль');
  if(p.kind==='legacy'&&!secret.trim()&&!has)return invalid('secret','Укажите токен устройства Legacy');
  if(p.kind==='legacy'&&secret&&!/^[a-zA-Z0-9_-]{1,128}$/.test(secret))return invalid('secret','Проверьте формат токена');
  if(drop&&!Native.deleteSecret(p.id)||secret&&!Native.saveSecret(p.id,secret))return toast('Не удалось обновить секрет в Android Keystore');
 }
 if(p.kind==='fire'){
  Groups.saveFields(p);
  if($('#tryLimit')?.value)p.firstLimit=Number($('#tryLimit').value);else delete p.firstLimit;
  if(p.fromWizard)p.parts={mic:!!db.setup?.mic,ir:!!db.setup?.ir,screen:!!db.setup?.screen};
 }
 if(p.fromWizard){delete p.fromWizard;delete db.setup}
 if(p.kind==='fire')db.welcomed=true;
 p.base=base;p.name=name;
 if(!db.projects.includes(p))db.projects.push(p);
 loadProject(p);
 if(p.kind==='legacy'&&!p.widgets.length)addWidget();
}
function addWidget(){
 const keys=Object.keys(library).filter(k=>(!Device.isMini(current)||miniKey(k))&&!current.widgets.find(w=>w.key===k)&&
 (current.kind==='demo'||k in data||['fx','bri','sleep','on','sx','ix'].includes(k)));
 const fire=current.kind==='legacy'?'':keys.map(k=>pick('addFire:'+k,library[k][1],library[k][0],k==='sx'||k==='ix'?'Для совместимых эффектов':'')).join('');
 const pins=current.kind==='fire'?'':`<h3>Виртуальные каналы</h3>`+Object.keys(templates).map(k=>pick('pin:'+k,templates[k][1],templates[k][0])).join('');
 const kit=current.kind!=='fire'&&!current.widgets.length?pick('kit','bulb','Шаблон Shaitan','GyverLamp 96 · каналы V0–V4, V6 и V10'):'';
 sheet('Добавить виджет',kit+fire+pins||'<p>Все доступные виджеты добавлены.</p>');
}
function nextChannel(){
 const used=new Set(current.widgets.map(w=>w.key));
 for(let i=0;i<=255;i++)if(!used.has('V'+i))return i;
 toast('Все виртуальные каналы заняты');
 return null;
}
let draft,index;
const widgetAccents=['Стандарт','Мята','Янтарь','Сирень','Роза'];
function widgetForm(w,i,copy=false){
 draft=w;index=i;
 const pin=/^V/.test(w.key),numeric=['slider','gauge'].includes(w.type);
 const more=pin?numberField('channel','Номер канала V0–V255',+w.key.slice(1),0,255)+(numeric?`<div class="two">${numberField('min','Минимум',w.min,-99999,99999)}${numberField('max','Максимум',w.max,-99999,99999)}</div>`:'')+
 (w.type==='gauge'?input('unit','Единица измерения',w.unit||'',8):'')+`<p class="help">${w.type==='color'?'Канал получает три значения RGB.':w.type==='switch'?'Канал получает 1 или 0.':w.type==='gauge'?'Только чтение числового значения.':w.type==='player'?'Команды play, stop, prev и next.':w.type==='text'?'Передача строки до 60 символов.':'Отправляется целое число.'}</p>`:'';
 const destinations=Object.keys(library).filter(k=>library[k][2]===w.type&&!current.widgets.some(x=>x.key===k));
 const copyAt=copy&&!pin?'<label>Новый регулятор<select id="newControl"><option value="">Выберите назначение</option>'+
  destinations.map(key=>'<option value="'+key+'">'+library[key][0]+'</option>').join('')+'</select></label>':'';
 const sizing=w.type==='slider'||w.type==='gauge'||w.type==='timer'||w.type==='fx'||w.type==='text';
 const style='<label class="check"><input type="checkbox" id="prioritize" '+(w.priority?'checked':'')+'> Читать в начале пульта</label><label>Акцент<select id="accent">'+options(widgetAccents,w.accent||0)+'</select></label>'+
  (sizing?'<label>Ширина<select id="size">'+options(['На всю строку','Половина'],w.half??(['timer','fx'].includes(w.type)?1:0))+'</select></label>':'');
 sheet(copy?'Копия виджета':'Настройка виджета',input('title','Название',w.title,18)+input('folder','Папка на пульте · необязательно',w.folder||'',24)+copyAt+more+style+'<div id="guideGrid"></div>'+primary('saveWidget','Сохранить','check')+
  (i>=0&&(pin||destinations.length)?btn('duplicateWidget',pin?'Скопировать на другой канал':'Скопировать на другой регулятор','outline'):'')+
  (i>=0?btn('delWidget','Убрать виджет','outline red'):''));
 if(pin&&copy){
  $('#channel').value='';$('#channel').placeholder='Свободен V'+w.key.slice(1);
 }
 SetupTools.trackWidget(i,w);

}
function commitWidget(copy=false){
 const w=Object.assign({},draft,{title:$('#title').value.trim(),folder:$('#folder').value.trim(),accent:+$('#accent').value,priority:$('#prioritize').checked});
 if($('#size'))w.half=+$('#size').value;
 if($('#newControl')){
  const key=$('#newControl').value;
  if(!key)return invalid('newControl','Нужно другое назначение');
  w.key=key;
 }
 if(!w.title)return invalid('title','Укажите название');
 if($('#channel')){
  const bad=Array.from(overlay.querySelectorAll('input[type=number]')).find(el=>!el.value||!el.validity.valid);
  if(bad)return invalid(bad.id,'Укажите целое число от '+bad.min+' до '+bad.max);
  w.key='V'+Number($('#channel').value);
  if($('#min')){w.min=+$('#min').value;w.max=+$('#max').value;if(w.max<=w.min)return invalid('max','Максимум должен превышать минимум')}
  if($('#unit'))w.unit=$('#unit').value;
 }
 if(copy){
  if(/^V/.test(w.key)){
   const n=nextChannel();if(n===null)return;
   w.key='V'+n;
  }
  return widgetForm(w,-1,true);
 }
 if(current.widgets.some((x,i)=>w.key===x.key&&i!==index))return invalid('channel','Этот канал уже используется');
 if(index<0)current.widgets.push(w);else current.widgets[index]=w;
 if(current.kind==='demo'&&data[w.key]==null&&w.key!=='color')data[w.key]=w.type==='color'?'#54dbe1':w.min||0;
 changed();
}
function changed(){
 save();close();render();
 if(!editing)refresh();
}

function levelDialog(){
 const raw=!!current.briRaw;
 sheet('Точная яркость',numberField('level',raw?'Яркость от 0 до 255':'Яркость в процентах',raw?data.bri:Math.round(data.bri*100/255),0,raw?255:100)+
  primary('setLevel','Установить','check')+
  '<h3>Отображение на пульте</h3>'+
  pick('unit','sun',raw?'Показать проценты':'Показать шкалу 0–255','Меняет только подпись значения')+
  '<label class="check"><input id="snap" type="checkbox" '+(current.snap?'checked':'')+'> Шаг ползунка 10%</label>'+
  '<p class="help">Шаг действует только на ползунок яркости. Точный ввод всегда доступен.</p>');
}
function choose(w){
 if(w.key==='sleep'&&Device.isMini(current)&&!data.on)return toast('Для таймера сначала включите свет');
 if(w.key==='sleep')return sheet(w.title,`<div class="choices">${[0,15,30,45,60,120].map(n=>btn('sleep:'+n,n?n+' мин':'Выкл.',data.sleep===n?'selected':'')).join('')}</div>`+
 numberField('minutes','Своё время в минутах',data.sleep||20,1,Device.isMini(current)?180:1440)+primary('sleep:custom','Запустить','clock'));
 // Feature the gradient without changing the board's effect indices.
 const balance=effects.indexOf(Device.balanceName);
 const choices=effects.map((fx,i)=>pick('fx:'+i,'magic',fx||'№ '+i,
  i===balance?'Качели · бирюза, фуксия и синий':'',i===data.fx&&!data.color,
  i===balance));
 if(balance>0)choices.unshift(choices.splice(balance,1)[0]);
 sheet(w.title,'<input id="search" type="search" placeholder="Найти эффект" aria-label="Найти эффект">'+choices.join(''));
}
function rgb(w){
 const c=data[w.key]||'#ffb958';
 sheet('Цвет RGB','<div id="sample"></div>'+['Красный','Зелёный','Синий'].map((name,i)=>rangeField('rgb'+i,name,parseInt(c.slice(1+i*2,3+i*2),16),0,255,'')).join('')+primary('applyRGB:'+w.key,'Применить','check'));
 updateColor();
}
function updateColor(){
 const color='#'+[0,1,2].map(i=>Number($('#rgb'+i).value).toString(16).padStart(2,'0')).join('');
 $('#sample').setAttribute('role','img');$('#sample').setAttribute('aria-label',colorWords(color));
 $('#sample').style.background=color;$('#sample').textContent=color.toUpperCase();return color;
}
function storageHelp(){
 let albums=0,frames=0;
 try{
  for(const key of Object.keys(localStorage)){
   if(!/^pocket\.1\.[^.]+\.album\d+x\d+$/.test(key))continue;
   const album=JSON.parse(localStorage.getItem(key));
   if(Array.isArray(album)&&album.length){albums++;frames+=album.length}
  }
 }catch(ignore){albums=null}
 const count=albums===null?'Не удалось прочесть список альбомов.':'Непустых альбомов · '+albums+'. Кадров · '+frames+'.';
 sheet('Перед очисткой данных','<p>Созданных проектов · '+db.projects.filter(p=>p.kind!=='demo').length+'. '+count+'</p>'+
 '<p>При очистке данных приложения или его удалении пропадут местные проекты и пульты, пароли, токены, рисунки, план, сценарии, заметки, настройки подсветки, пометки проводов и список станций телефона.</p>'+
 '<p>Сохраните отдельно адреса, данные доступа и нужные материалы. Для системной плитки потребуется заново выбрать проект. Устройства в вашей сети сохранят свои настройки.</p>');
}
const capabilities=[
 ['Питание, яркость и таймер сна',0],['Базовое обучение NEC',0,'nec'],['Передача цветов DDP',1],
 ['Расширенный редактор ИК',2],['Свой цвет Studio',2],['Автономные сцены Studio',2],['Радио на плате через I²S',3]
];
function compareBuilds(){
 sheet('Сравнение сборок','<p>Отметьте нужные функции, чтобы подобрать сборку.</p>'+
  capabilities.map(([name,min,feature])=>'<label class="check"><input type="checkbox" data-tier="'+min+'"'+(feature==='nec'?' data-nec':'')+'> '+name+'</label>').join('')+
  '<div id="buildOptions" role="status"></div><p class="help">Для радио на плате нужен аудиовыход I²S. Для ИК нужен приёмник. Функции требуют подходящих настроек сборки.</p>'+
  pick('wiring','bulb','Схемы подключения'));
 matchBuilds();
}
function matchBuilds(){
 const tier=Math.max(0,...Array.from(overlay.querySelectorAll('[data-tier]:checked'),el=>Number(el.dataset.tier)));
 const names=['ESP32 · Lite','ESP32 · полная','ESP32-S3 N16R8 · Pro','ESP32-S3 N16R8 · Pro Radio'];
 $('#buildOptions').innerHTML='<table><thead><tr><th>Плата и сборка</th><th>Подходит</th></tr></thead><tbody>'+
  '<tr><td>Mini · ESP8266, ESP8285, C3 и S2</td><td>'+(!tier&&!$('input[data-nec]:checked')?'<b>Да</b>':'Нет')+'</td></tr>'+
  names.map((name,i)=>'<tr><td>'+name+'</td><td>'+(i>=tier?'<b>Да</b>':'Нет')+'</td></tr>').join('')+'</tbody></table>';
}
function helpIndex(){
 sheet('Справка без интернета',pick('manual','wifi','Подключение FireLamp','Настройка Wi-Fi')+
  pick('profiles','projects','Сравнение сборок','Pro, ESP32, Lite и Mini')+pick('mini:guide','bulb','Mini · D1, NodeMCU, C3 и S2','OLED, лента и Wi-Fi')+pick('wiring','bulb','Схемы подключения','Платы и модули')+
  pick('pinNames','info','Обозначения контактов','S, OUT, GND, VCC, DIN и другие')+
  pick('diagnose','wifi','Нет связи с лампой','Проверка по шагам')+pick('tvHelp','sun','Лента для ТВ','Подготовка и калибровка')+
  pick('transferHelp','projects','Смена телефона','Что сохранить и указать заново')+
  pick('upgradeHelp','config','Обновление APK','Подпись приложения')+pick('cleanupHelp','trash','Перед очисткой данных','Что останется на телефоне'));
}
const checks={
 start:['Телефон подключён к сети лампы?','Проверьте сеть Wi-Fi телефона. Подойдёт точка доступа самой лампы или общая домашняя сеть без изоляции клиентов.','restart','wifi'],
 wifi:['Удалось остаться в сети?','В настройках Wi-Fi выберите сеть лампы. Если Android сообщает об отсутствии интернета, выберите «Оставаться в этой сети».','restart','access'],
 restart:['Роутер или лампу перезапускали?','После перезапуска адрес устройства мог измениться.','address','browse'],
 address:['Адрес совпадает с проектом?','Найдите лампу в списке подключённых устройств роутера. Сравните IPv4 с адресом на экране проекта.','browse','edit'],
 browse:['Панель лампы открывается в браузере?','Откройте на телефоне локальный адрес проекта. Убедитесь, что это нужная лампа, прежде чем вводить пароль.','password','access'],
 password:['После проверки пароля появилось «На связи»?','Для HTTP 401 проверьте пароль owner. Для HTTP 423 проверьте режим защиты лампы. Обновите состояние с пульта.','done','details'],
 edit:['Адрес изменился','Отключите плитку Android, если она привязана к проекту. Исправьте адрес в настройках проекта и заново укажите пароль при необходимости.'],
 access:['Проверьте доступ по сети','Убедитесь, что лампа включена и подключена. Проверьте адрес и изоляцию клиентов гостевой сети. Уточните у администратора, разрешена ли прямая связь устройств.'],
 details:['Сверьте ответ устройства','Посмотрите журнал сеанса. Для HTTP 404 проверьте тип проекта и поддержку API установленной прошивкой.'],
 done:['Связь восстановлена','Убедитесь, что показания пульта соответствуют лампе.']
};
function diagnose(step='start'){
 const [title,text,yes,no]=checks[step];
 const actions=yes?'<div class="two">'+btn('diagnose:'+yes,'Да','outline')+btn('diagnose:'+no,'Нет','outline')+'</div>':'';
 const project=current.kind==='fire'?'<p class="help">'+esc(current.name)+' · '+esc(current.base)+'</p>'+
  pick('recheck','refresh','Проверить с пульта','Запросить состояние лампы')+pick('project','config','Изменить проект')+
  (tileId()===current.id?pick('tileSettings','power','Плитка Android'):''):pick('nav:projects','projects','Выбрать проект');
 sheet('Проверка сети','<h3>'+title+'</h3><p>'+text+'</p>'+actions+project+
  (step==='details'?pick('history','graph','Журнал сеанса'):'')+(step==='start'?'':btn('diagnose','Начать сначала','link')));
}
const manuals={
 pinNames:['Обозначения контактов','На приёмнике HX1838 метки S и OUT обозначают выход сигнала. Его соединяют с выбранным входом GPIO. GND, G и − обычно обозначают общую землю.','VCC и + обозначают питание. Напряжение уточните по документации модуля. Уровень сигнала на ESP32 не должен превышать 3,3 В.','На ленте DI или DIN обозначает вход данных. DO или DOUT ведёт к следующему участку. Для I²C метка SDA означает данные, SCL означает тактовую линию.'],
 transferHelp:['Смена телефона','Соединения. На новом телефоне укажите адреса и отдельно введите пароли owner и токены Legacy. Ключ Android Keystore остаётся на старом устройстве.','Локальные файлы. Сохраните нужные изображения, проекты мастерской и плейлисты. Для переноса проектов, виджетов и сценариев используйте копию. Фотографии и план помещения сохраните отдельно.','Проверка. Сначала проверьте состояние ламп с нового телефона. Затем привяжите системные виджеты и заново выдайте нужные разрешения. Не очищайте старое устройство до сверки.'],
 upgradeHelp:['Обновление APK','Android проверяет подпись приложения. Если ключ отличается, установка поверх предыдущей версии может завершиться ошибкой. Проверьте источник, версию и подпись APK. Найдите обновление от того же издателя.','Удаление приложения приводит к потере локальных данных. Перед удалением сохраните важные настройки и материалы.'],
 manual:['Подключение FireLamp','Подключите телефон к сети лампы. В разделе «Проекты» выберите FireLamp, укажите локальный IP-адрес контроллера и пароль owner, если он задан.','Питание, яркость, эффект и таймер доступны через HTTP. Цвет требует Pro. Регуляторы скорости и масштаба видны только у совместимых эффектов.'],
 aboutLegacy:['Blynk Legacy','Укажите IP-адрес локального сервера Legacy с портом HTTP API и токен существующего устройства. Создайте свой набор виджетов и укажите каналы из прошивки.','Этот пульт читает и записывает виртуальные каналы V0–V255. Проекты официального приложения не импортируются. Современный Blynk IoT использует другой сервис.'],
 privacy:['Локальные данные','Доступ к экрану запрашивается на каждый запуск. В режиме экрана на ленту передаются только цвета краёв, без звука. Разрешение на уведомления запрашивается для временной панели. NFC включается для записи только по вашему запросу.','Проекты хранятся на устройстве. Пароль и токен зашифрованы с помощью Android Keystore. HTTP и DDP не шифруют трафик. Работайте в доверенной сети. Списки станций хранятся отдельно на телефоне и лампе. Поиск обращается к Radio Browser, логотипы загружаются с сайтов станций. Выбранное устройство подключается к серверу станции. Вводите только публичные ссылки без секретов.','Для подсветки используется задняя камера. Изображения обрабатываются на телефоне. На контроллер уходят только цвета светодиодов.'],
 tvHelp:['Подготовка ленты','Нужна FireLamp Pro или полная ESP32. Включите приём DDP в модуле потоков лампы, разрешите телефон как источник и поставьте пропуск строк 0. Включите свет. Подключите телефон к той же сети.','Укажите число LED на каждой стороне. Прокладка идёт по периметру экрана. Угол старта соответствует первому диоду. Выберите направление, начните с малой яркости.','Закрепите телефон горизонтально перед экраном, настройте рамку и запустите передачу. Защита по току и питание ленты настраиваются отдельно.']
};
let closePocket=null;
function pocketPanel(ir=false){
 if(closePocket||current.kind==='legacy')return;
 const p=current,host=document.createElement('div');
 host.style.cssText='position:fixed;inset:0;z-index:9999;overflow:auto;background:#0c131f';
 document.body.appendChild(host);
 const exit=()=>{closePocket?.();closePocket=null;app.inert=false};
 const io=p.kind==='demo'?null:(path,body)=>panelRequest(p,path,body);
 closePocket=(ir?Handsets:Pocket).mount(host,{app:true,io,exit,key:p.id,jump:i=>{
  exit();modeTab=i===6?'garland':'tv';nav(i===10?'radio':i===4?'home':'tv');
 }});
 app.inert=true;
}
function act(action){
 const [op,arg,extra]=action.split(':'),i=Number(arg),w=current.widgets[i],p=db.projects.find(x=>x.id===arg);
 if(op==='mini')return Mini.act(arg);
 if(Device.isMini(current)){
  if(unsupportedMini(action))return toast('Этот режим недоступен на Mini');
  if(['wiring','welcome:guide'].includes(action))return Mini.guide();
 }
 if(op==='persona')return Personas.act(arg,extra);
 if(op==='household')return Household.open();
 if(op==='welcome')return Welcome.act(arg);
 if(op==='space')return Spaces.act(arg,extra);
 if(op==='launcher')return Launcher.act(arg,extra);
 if(op==='tools')return SetupTools.act(arg,extra);
 SetupTools.visit(op,arg);
 if(op==='wizard')return Wizard.act(arg);
 if(op==='comfort')return Comfort.act(arg,extra);
 if(op==='routines')return Routines.home();
 if(op==='routine')return Routines.act(arg,extra);
 if(op==='group')return Groups.act(arg,extra);
 if(op==='assist')return Assistance.act(arg,extra);
 if(manuals[op]){
  const [title,...texts]=manuals[op];
  const next=op==='transferHelp'?pick('welcome:transfer','projects','Копия и перенос'):
   op==='upgradeHelp'?pick('cleanupHelp','trash','Перед очисткой данных'):
   op==='manual'?'<h3>Пульт показывает «На связи»?</h3><div class="two">'+btn('diagnose:done','Да','outline')+btn('diagnose','Нет','outline')+'</div>':
   op==='pinNames'?pick('wiring','bulb','Схемы подключения'):'';
  return sheet(title,texts.map(t=>'<p>'+t+'</p>').join('')+next);
 }
 switch(op){
  case 'profiles':compareBuilds();break;
  case 'layout':menuLayout();break;
  case 'saveLayout':
   db.hidden=Array.from(overlay.querySelectorAll('[data-tab]:not(:checked)'),item=>item.dataset.tab);
   db.tall=$('#tall').checked;save();close();render();break;
  case 'route':projectRoute();break;
  case 'earlier':case 'later':{
   const index=i+(op==='earlier'?-1:1);
   db.projects.splice(index,0,db.projects.splice(i,1)[0]);
   save();render();projectRoute();overlay.querySelectorAll('.move')[index].scrollIntoView({block:'center'});break;
  }
  case 'helpIndex':helpIndex();break;
  case 'cleanupHelp':storageHelp();break;
  case 'diagnose':diagnose(arg);break;
  case 'recheck':nav('home');if(!busy)refresh(true);break;
  case 'workshop':if(current.kind!=='legacy'){close();openWorkshop(current,panelRequest)}break;
  case 'roomWidgets':Assistance.rooms();break;
  case 'support':Assistance.home();break;
  case 'groups':Groups.open();break;
  case 'familyEdit':familyEdit();break;
  case 'searchMenu':searchMenu();break;
  case 'jump':jumpToWidget(w,i);break;
  case 'editHome':close();Comfort.start();editing=true;page='home';render();scrollTo(0,0);break;
  case 'project':projectForm(current.kind,current);break;
  case 'history':showHistory();break;
  case 'clearLog':
   for(let n=historyRows.length-1;n>=0;n--)if(historyRows[n].project===current.id)historyRows.splice(n,1);
   showHistory();break;
  case 'tileSettings':tileSettings();break;
  case 'tile':if((arg==='off'||p?.kind==='fire')&&setTile(p)){tileSettings();toast(p?'Лампа выбрана':'Плитка отключена')}break;
  case 'wiring':showWiring();break;
  case 'wire':selectWire(i);break;
  case 'copyDemo':{
   const demo=db.projects.find(p=>p.kind==='demo');
   const fire=demo.widgets.filter(w=>library[w.key]).length;
   const legacy=demo.widgets.length-fire;
   sheet('Перенести демопульт','<p>Выберите устройство. Перенесутся только совместимые виджеты в прежнем порядке. Демо останется без изменений.</p>'+
    (fire?pick('clone:fire','bulb','FireLamp','Виджетов · '+fire+' · доступность зависит от прошивки'):'')+
    (legacy?pick('clone:legacy','projects','Blynk Legacy','Виртуальных каналов · '+legacy):'')+
    (!fire&&!legacy?'<p>Сначала добавьте виджеты в демонстрацию.</p>':''));
   break;
  }
  case 'clone':projectForm(arg,null,db.projects.find(t=>t.kind==='demo'));break;
  case 'copyPanel':projectForm(p.kind,null,p);break;
  case 'probe':probe();break;
  case 'octets':openOctets();break;
  case 'applyIp':applyOctets();break;
  case 'pasteIp':{
   const address=window.Native?.pastedAddress?.();
   if(!address)return invalid('ip','Скопируйте ссылку с локальным IPv4 без имени и пароля');
   $('#ip').value=address;$('#ip').dispatchEvent(new Event('input',{bubbles:true}));break;
  }
  case 'ir':close();pocketPanel(true);break;
  case 'pocket':close();pocketPanel();break;
  case 'nav':if(page==='tv'&&arg==='tv')modeTab='tv';nav(arg);break;
  case 'open':loadProject(p);break;
  case 'close':if(!SetupTools.dirty())close();break;
  case 'cfg':projectForm(p.kind,p);break;
  case 'new':sheet('Новый проект',pick('wizard:start','magic',db.setup?'Продолжить черновик':'Настроить пошагово','Составить пульт без подключения')+pick('make:fire','bulb','FireLamp','Прямое управление по Wi-Fi')+pick('make:legacy','projects','Blynk Legacy','Через локальный сервер')+pick('welcome:transfer','projects','Перенести с другого телефона','Открыть копию настроек'));break;
  case 'make':projectForm(arg);break;
  case 'remove':Assistance.removing(p);break;
  case 'delete':
   if(p.kind==='demo')break;
   if(!Assistance.replaceWidgets(p))return;
   if(tileId()===p.id&&!setTile(null))return;
   if(window.Native&&Native.hasSecret(p.id)&&!Native.deleteSecret(p.id))return toast('Не удалось удалить секрет');
   window.Native?.forgetRoom?.(p.id);
   if(db.brightnessSnapshot)db.brightnessSnapshot=db.brightnessSnapshot.filter(item=>item.id!==p.id);
   db.projects=db.projects.filter(x=>x!==p);db.projects.forEach(other=>{if(other.garland)other.garland.ids=other.garland.ids.filter(id=>id!==p.id)});loadProject(current===p?db.projects[0]:current);break;
  case 'saveProject':saveProject();break;
  case 'edit':
   close();
   if(!editing)Comfort.start();else if(current.layoutDraft){delete current.layoutDraft;save()}
   editing=!editing;render();if(!editing)refresh();break;
  case 'interval':sheet('Обновление данных',[0,5,8,15,30,60].map(n=>pick('poll:'+n,'clock',n?n+' с':'Вручную','',db.interval===n)).join(''));break;
  case 'poll':db.interval=i;save();schedule();close();render();break;
  case 'refresh':if(current.kind==='demo')toast('Демо работает без подключения к лампе');else refresh(true);break;
  case 'toggle':send(w.key,w.key==='on'?!data[w.key]:data[w.key]?0:1);break;
  case 'color':send(w.key,extra);break;
  case 'level':levelDialog();break;
  case 'setLevel':{
   const value=$('#level');
   if(!value.value||!value.validity.valid)return invalid('level','Укажите целое число от 0 до '+value.max);
   send('bri',current.briRaw?Number(value.value):Math.round(Number(value.value)*255/100));break;
  }
  case 'unit':
   current.briRaw=!current.briRaw;save();render();
   // The dashboard replaces the opener. Focus its new instance on dismissal.
   returnFocus=app.querySelector('[data-action="level"]');close();break;
  case 'rgb':rgb(w);break;
  case 'applyRGB':send(arg,updateColor());break;
  case 'select':choose(w);break;
  case 'sleep':
   if(arg==='custom'&&(!$('#minutes').value||!$('#minutes').validity.valid))return invalid('minutes','Введите от 1 до '+$('#minutes').max+' минут');
   send('sleep',arg==='custom'?Number($('#minutes').value):i);break;
  case 'fx':send('fx',i);break;
  case 'widget':widgetForm(w,i);break;
  case 'add':addWidget();break;
  case 'kit':ask('Шаблон Shaitan','Привязки соответствуют архиву GyverLamp 96 Shaitan. Перед настройкой V1–V3 выберите эффект на V4. Будильники и избранное используют другие диапазоны.','addKit');break;
  case 'addKit':
   current.widgets=[['Питание и эффекты','player',0],['Номер эффекта','slider',4,98],['Яркость','slider',1,255],['Скорость','slider',2,255],['Масштаб','slider',3,100],['Громкость','slider',6,30],['Бегущая строка','text',10]].map(([title,type,v,max])=>({title,type,key:'V'+v,min:v===6?0:1,max:max||1}));changed();break;
  case 'player':send(arg,extra);break;
  case 'text':sheet('Отправить текст',input('message','Текст для '+arg,'',60)+primary('sendText:'+arg,'Отправить','check'));break;
  case 'sendText':if(!$('#message').value.trim())return invalid('message','Напишите сообщение');send(arg,$('#message').value.trim());break;
  case 'addFire':current.widgets.push(widget(arg));changed();break;
  case 'pin':{
   const n=nextChannel();if(n===null)return;
   widgetForm({type:arg,title:templates[arg][0],key:'V'+n,min:0,max:255},-1);break;
  }
  case 'duplicateWidget':commitWidget(true);break;
  case 'saveWidget':commitWidget();break;
  case 'delWidget':current.widgets.splice(index,1);changed();break;
  case 'up':case 'down':{
   const list=current.widgets;
   list.splice(i+(op==='up'?-1:1),0,list.splice(i,1)[0]);changed();break;
  }
  case 'reset':ask('Сбросить виджеты?',current.kind==='legacy'?'Все привязки каналов будут удалены из пульта.':'Будет восстановлен начальный набор виджетов.','resetYes');break;
  case 'resetYes':current.widgets=widgets(current.kind);changed();break;
  case 'camera':camera();break;
  case 'screenAsk':screenAsk();break;
  case 'screenLaunch':close();camera(true);break;
  case 'screenStop':window.Native?.stopScreenLight?.();toast('Запрошена остановка передачи');break;
  case 'mode':modeTab=arg;nav('tv');break;
  case 'garland':showGarland();break;
 }
}
document.addEventListener('click',e=>{
 if(e.target===overlay){if(!SetupTools.dirty())close();return}
 const el=e.target.closest('button[data-action]');
 if(el&&!el.disabled)act(el.dataset.action);
});
document.addEventListener('input',e=>{
 const el=e.target;
 if(el.closest('#radio-panel, #groupPanel, #assistPanel, #routinePanel'))return;
 if(el.hasAttribute('aria-invalid')){
  el.removeAttribute('aria-invalid');el.removeAttribute('aria-describedby');
  overlay.querySelector('#correction')?.remove();
 }
 if(el.id==='name'&&$('#shortcutPreview'))Assistance.previewShortcut();
 if(el.id==='ip'){
  $('#secret').disabled=false;$('#secret').closest('label').hidden=false;
  if($('#probeResult'))$('#probeResult').textContent='';
  $('#octets').hidden=true;checkDuplicate();SetupTools.progress('clear');
 }
 if(el.id==='menuQuery')findMenu(el.value);
 if(el.id==='search')overlay.querySelectorAll('.pick').forEach(item=>item.hidden=!item.textContent.toLowerCase().includes(el.value.trim().toLowerCase()));
 if(el.type==='range'){
  const isBrightness=el.dataset.index!=null&&current.widgets[el.dataset.index]?.key==='bri';
  Comfort.filter(el);
  if(isBrightness&&current.snap){
   const direction=Math.sign(Number(el.value)-data.bri);
   const fineMove=!touching&&Math.abs(Number(el.value)-data.bri)===1;
   const step=fineMove?Math.round(data.bri*10/255)+direction:Math.round(Number(el.value)*10/255);
   el.value=String(Math.round(step*255/10));
  }
  const pct=100*(el.value-el.min)/(el.max-el.min);
  el.style.setProperty('--p',pct+'%');
  if(el.dataset.index!=null){
   Comfort.meter(el);
   const w=current.widgets[el.dataset.index];
   const label=library[w.key]&&!(isBrightness&&current.briRaw)?Math.round(pct)+'%':el.value;
   el.parentNode.querySelector('strong').textContent=label;
   if(isBrightness)el.parentNode.querySelector('button').setAttribute('aria-label','Точная яркость · '+label);
  }else el.parentNode.querySelector('output').textContent=el.value+el.dataset.unit;
  if(el.id.startsWith('rgb'))updateColor();
 }
 if(page==='tv'&&$('#garland')&&overlay.hidden)garlandChange();
 if(page==='tv'&&$('#count')&&overlay.hidden){
  const cfg=tvChange();$('#count').textContent=cfg?ledCount(cfg)+' LED':'Проверьте длину';
 }
});
document.addEventListener('change',e=>{
 const el=e.target;
 if(el.dataset.tier!=null)matchBuilds();
 if(el.id==='snap'){current.snap=el.checked;save()}
 if(el.id==='cable')recolorWire();
 if(el.id==='wireBoard'||el.id==='wirePart')drawWiring();
 if(el.dataset.index!=null){
  const key=current.widgets[el.dataset.index].key;
  if(+el.value!==data[key])send(key,+el.value);
 }
});
document.addEventListener('pointerdown',e=>{touching=e.target.type==='range'});
['pointerup','pointercancel'].forEach(name=>document.addEventListener(name,()=>touching=false));
window.onAppBack=()=>{
 if(Household.back())return true;
 if(closePocket){closePocket();closePocket=null;app.inert=false;return true}
 if(!overlay.hidden){if(!SetupTools.dirty())close();return true}
 if(radioView&&radioView.back())return true;
 if(editing||page!=='home'){nav('home');return true}
 return false;
};
document.addEventListener('keydown',e=>{if(e.key==='Escape')window.onAppBack()});
window.openRequestedRoom=()=>{
 const id=window.Native?.takeRoom?.();
 if(!id)return false;
 Household.stop();
 if(closePocket){closePocket();closePocket=null;app.inert=false}
 if(id.startsWith('review:')||id.startsWith('text:')||id.startsWith('find:')||id==='invalid'){
  if(!app.hasChildNodes()){
   if(current.kind==='demo'){data=demoState;connected=true;effects=demoEffects}
   render();
  }
  Launcher.receive(id);return true;
 }
 const found=db.projects.find(p=>p.id===id);
 if(!found&&id!=='settings'){
  if(!app.hasChildNodes())render();
  Spaces.unavailable(id);return true;
 }
 loadProject(found||current);
 if(id==='settings')Assistance.rooms();
 else if(!found)toast('Этот проект уже удалён');
 return true;
};
if(!openRequestedRoom()){loadProject(current);if(db.setup?.open)Wizard.show()}

// Share only one scene. Closing the sheet discards the short-lived capability.
function familyEdit(){
 sheet('Семейные сцены','<p class="help">На семейной панели выберите «Править с телефона». Ссылка действует 5 минут. Работает только в доверенной локальной сети по HTTP без шифрования.</p>'+
 '<div id="familyForm"><label>Временная ссылка<input type="password" id="familyLink" maxlength="128" autocomplete="off" spellcheck="false"></label><button class="primary" id="loadFamily">Получить сцену</button></div>'+
 '<p role="status" id="familyStatus" class="help"></p>');
 const form=$('#familyForm'),status=$('#familyStatus');
 let address,key,pending=false;
 function render(s){
  if(typeof s.name!=='string'||!Number.isSafeInteger(s.revision)||!Number.isInteger(s.level)||!Number.isInteger(s.effect))throw Error();
  form.innerHTML='<label>Название<input id="familyName" maxlength="40"></label>'+
   '<label>Номер эффекта<input type="number" id="familyFx" min="0" max="65535"></label>'+
   '<label>Яркость, %<input type="number" id="familyLevel" min="1" max="50"></label>'+
   '<button class="primary" id="saveFamily">Сохранить сцену</button> <button id="refreshFamily">Загрузить заново</button>';
  const name=$('#familyName'),fx=$('#familyFx'),level=$('#familyLevel');
  name.value=s.name;fx.value=s.effect;level.value=s.level;
  $('#saveFamily').onclick=()=>{
   if(!name.value.trim()||!fx.value||!level.value||!fx.checkValidity()||!level.checkValidity()){
    status.textContent='Проверьте название, номер эффекта и яркость от 1 до 50%';return;
   }
   send({op:'edit',revision:s.revision,name:name.value.trim(),effect:+fx.value,level:+level.value});
  };
  $('#refreshFamily').onclick=()=>send({op:'read'});
 }
 async function send(payload){
  if(pending)return;
  pending=true;form.inert=true;status.textContent='Обмен с семейной панелью…';
  try{
   const row=JSON.parse(await request('POST',address,JSON.stringify({...payload,key}),''));
   if(!form.isConnected)return;
   render(row);
   status.textContent=(payload.op==='edit'?'Сохранено до перезапуска сервера. ':'')+'Версия '+row.revision;
  }catch(error){
   status.textContent=error.status===409?'Сцена изменилась на другом устройстве. Ваши правки остаются в форме. Скопируйте их перед повторной загрузкой.':
    error.status===403?'Ссылка отозвана или истекла. Откройте новую.':
    error.status===400?'Проверьте поля и активные приглашения, голосования и события.':'Нет ответа. Проверьте сеть и загрузите сцену заново.';
  }finally{pending=false;form.inert=false}
 }
 $('#loadFamily').onclick=()=>{
  const link=$('#familyLink').value.trim();
  const match=/^(http:\/\/(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+:[1-9]\d{0,4}\/edit)#([a-zA-Z0-9_-]{32})$/.exec(link);
  if(!match){status.textContent='Нужна ссылка редактора из локальной сети';return}
  address=match[1];key=match[2];$('#familyLink').value='';send({op:'read'});
 };
}
