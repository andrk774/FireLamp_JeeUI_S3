'use strict';
// All contents stay on the phone. Native home widgets only store room IDs and cached readings.
const Assistance=(()=>{
 const panel=(title,html)=>sheet(title,'<div class="breadcrumbs">'+btn('nav:settings','Настройки','link')+(title==='Помощник мастера'?'':btn('support','Помощник мастера','link'))+'</div><div id="assistPanel">'+html+'</div>');
 const action=(key,title)=>btn('assist:'+key,title,'outline');
 const roomsList=()=>db.projects.filter(p=>p.kind!=='demo');
 function slots(){
  try{return JSON.parse(window.Native?.roomWidgets?.()||'[]').filter(w=>!Spaces.archived(w.project))}catch{return []}
 }
 function choice(slot,exclude){
  const items=roomsList().filter(p=>p!==exclude);
  return '<label>Виджет № '+slot.slot+'<select data-slot="'+slot.slot+'"><option value="">Без привязки</option>'+
   items.map(p=>'<option value="'+p.id+'" '+(p.id===slot.project?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></label>';
 }
 function rooms(){
  const widgets=slots(),list=roomsList();
  panel('Виджеты Android','<p>В меню виджетов телефона добавьте «FireLamp · Пульт комнаты». Затем выберите здесь проект по номеру виджета.</p>'+
   (widgets.length?widgets.map(w=>choice(w)).join('')+primary('assist:assign','Сохранить привязки','check'):'')+
   '<p class="help">Статус FireLamp записывается при чтении с пульта. Время рядом с показанием соответствует последнему чтению. По нажатию откроется пульт. После получаса показание отмечается устаревшим при следующем обновлении Android.</p>'+
   pick('launcher:options','config','Ступени яркости и ярлыки','Сводка, таймер, избранный цвет и уход')+
   (window.Native?.sessionPanel?pick('launcher:panel','sun','Панель на время работы','Ступени яркости и свет в шторке'):'')+
   pick('launcher:text','edit','Черновик вывески','Ввод с клавиатуры или диктовка')+
   '<h3>Ярлыки на рабочем столе</h3>'+
   (!window.Native?.pinRoom?'<p>Для ярлыков установите приложение на Android.</p>':list.length?
   list.map(p=>pick('assist:pin:'+p.id,'plus',p.name,'Запросить закрепление')).join(''):
   pick('new','plus','Подключить устройство')));
 }
 function previewShortcut(){
  const chars=Array.from($('#name').value.trim());
  $('#shortcutPreview').textContent=chars.length>10?'В ярлыке имя сократится до «'+chars.slice(0,9).join('')+'…»':chars.length?'Ярлык · '+chars.join(''):'';
 }
 function removing(p){
  const affected=slots().filter(w=>w.project===p.id);
  const tile=tileId()===p.id;
  panel('Удалить проект?','<p>Пульт «'+esc(p.name)+'» будет удалён с телефона. Его ярлык Android станет недоступным.</p>'+
   (tile?'<p>Плитка FireLamp в шторке останется без привязки. Можно выбрать другую лампу перед удалением.</p>'+pick('tileSettings','power','Выбрать другую лампу'):'')+
   (affected.length?'<h3>Затронутые виджеты · '+affected.length+'</h3><p>Выберите замену для каждого виджета или оставьте его без привязки.</p>'+affected.map(w=>choice(w,p)).join(''):'')+
   btn('delete:'+p.id,'Удалить проект','primary danger')+btn('close','Отмена','outline'));
 }
 function replaceWidgets(exclude){
  for(const el of overlay.querySelectorAll('[data-slot]')){
   const p=roomsList().find(p=>p!==exclude&&p.id===el.value);
   if(!window.Native?.linkWidget?.(+el.dataset.slot,p?.id||'',p?.name||'')){
    toast('Не удалось привязать виджет № '+el.dataset.slot+'. Повторно откройте настройки.');
    return false;
   }
  }
  return true;
 }
 function home(){
  panel('Помощник мастера',pick('assist:practice','play','Знакомство с пультом','Три проверки на своей панели')+
   pick('assist:web','info','Версия WebView','Проверить анимацию GIF до входа в редактор')+
   pick('assist:swap','projects','Замена платы','Сверка подключений ESP32 и ESP32-S3')+
   pick('tools:photo','magic','Отметить верх на фотографии')+pick('tools:legacy','projects','Замена виджетов Legacy')+pick('assist:orientation','magic','Направление строк','Проверить ориентацию матрицы')+
   pick('assist:cases','graph','Решённые проблемы','Личные заметки и проверки')+
   pick('assist:print','home','Печать пульта','Назначения и диапазоны виджетов')+
   pick('assist:form','config','Карточка для мастерской','Состав сборки и симптомы')+
   pick('assist:dictionary','info','Словарь лампы','Технические термины простыми словами'));
 }
 const glossary=[
  ['GPIO','Программируемый контакт платы. Номер GPIO и порядковый номер ножки могут отличаться.'],
  ['DIN и DOUT','Вход и выход данных светодиодной ленты. Первый диод принимает данные на DIN.'],
  ['IP и порт','Адрес устройства в локальной сети и номер нужной службы.'],
  ['DDP','Способ передавать готовые цвета пикселей от телефона по сети.'],
  ['I²S','Цифровая передача звука на усилитель.'],
  ['NEC','Один из способов передавать нажатия кнопок ИК-пульта.'],
  ['WebView','Встроенный браузер Android, в котором работает панель.'],
  ['Виртуальный канал','Именованный номер команды или значения в Legacy. Не связан напрямую с ножкой платы.']
 ];
 function dictionary(){
  panel('Словарь лампы','<input id="term" aria-label="Поиск термина" type="search" placeholder="Например, GPIO">'+glossary.map(([a,b])=>'<details class="definition"><summary>'+b+'</summary><p>'+a+'</p></details>').join(''));
  $('#term').oninput=e=>overlay.querySelectorAll('.definition').forEach(el=>el.hidden=!el.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
 }
 function practice(){
  const items=current.widgets.slice(0,3);
  const links=items.map(w=>['Найдите «'+w.title+'» и проверьте текущее значение.','jump:'+current.widgets.indexOf(w)]);
  links.push(['Проверьте название комнаты в списке проектов.','nav:projects'],['Уточните частоту обновления пульта.','interval'],['Откройте журнал и проверьте последние ответы.','history']);
  panel('Знакомство с пультом','<p>Пульт · '+esc(current.name)+'. Перейдите к каждому пункту. Отправлять команды для проверки не требуется.</p>'+
   links.slice(0,3).map(([name,route],i)=>pick(route,'right',(i+1)+'. '+name)).join(''));
 }
 async function web(){
  panel('Версия WebView','<p>Движок · '+esc(window.Native?.webVersion?.()||navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]||'не определён')+'</p>'+
   '<p id="gifCheck" role="status">Проверка декодера…</p>'+
   '<p>Холст · '+(document.createElement('canvas').getContext('2d')?'доступен':'недоступен')+'</p>'+
   (current.kind==='legacy'?'':pick('pocket','magic','Пиксельный экран')));
  const report=$('#gifCheck');
  let gif=false;
  try{gif=!!(await window.ImageDecoder?.isTypeSupported?.('image/gif'))}catch{}
  report.textContent=gif?'Декодер анимации GIF доступен.':'Декодер анимации GIF недоступен. Редактор сможет загрузить только первый кадр. Обновите Android System WebView.';
 }
 const cases={0:'Сеть',401:'Пароль',404:'Адрес или сборка',423:'Блокировка',format:'Ответ устройства',light:'Светодиоды',ir:'ИК-пульт'};
 const tasks={
  light:['Отключить питание и USB перед осмотром','Сверить землю и направление DIN','После сборки включить малую яркость'],
  ir:['Сверить питание и метки S / OUT','Проверить батарейку и GPIO','Проверить обучение одной кнопки'],
  net:['Проверить сеть Wi-Fi','Сверить адрес устройства и тип проекта','Проверить ответ при обновлении пульта']
 };
 function casesList(){
  const ids=new Set([...Object.keys(cases),...Object.keys(current.repairs||{})]);
  panel('Решённые проблемы',Array.from(ids,key=>{
   const data=current.repairs?.[key];
   return pick('assist:case:'+key,data?.done?'check':'info',cases[key]||'HTTP '+key,data?.done?'Закрыто':data?'Проверено · '+data.checked.length+'/3':'Открыть проверки');
  }).join(''));
 }
 function showCase(id){
  const data=current.repairs?.[id]||{checked:[],note:'',done:false};
  panel(cases[id]||'HTTP '+id,'<p class="help">Пульт · '+esc(current.name)+'. Отметки сохраняются на телефоне.</p>'+
   (tasks[id]||tasks.net).map((label,i)=>'<label class="check"><input type="checkbox" data-task="'+i+'" '+(data.checked.includes(i)?'checked':'')+'> '+label+'</label>').join('')+
   input('solution','Что помогло',data.note,180)+'<small>Без паролей и личных данных.</small>'+
   '<label class="check"><input id="doneTask" type="checkbox" '+(data.done?'checked':'')+'> Проблема решена</label>'+
   action('cases','К списку проверок'));
  $('#assistPanel').oninput=()=>{
   if(!current.repairs)current.repairs={};
   current.repairs[id]={checked:Array.from(overlay.querySelectorAll('[data-task]:checked'),el=>+el.dataset.task),note:$('#solution').value,done:$('#doneTask').checked};save();
  };
 }
 const labels={s3:'ESP32-S3 N16R8',classic:'ESP32 WROOM'};
 const boards=()=>Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
 function parts(key){
  return Object.entries(wireAtlas.s3).map(([k,c])=>'<label class="check"><input type="checkbox" data-module="'+k+'" '+(key?.includes(k)?'checked':'')+'> '+esc(c.title)+'</label>').join('');
 }
 function picked(){return Array.from(overlay.querySelectorAll('[data-module]:checked'),el=>el.dataset.module)}
 function swap(){
  panel('Замена платы','<label>Новая плата<select id="board">'+boards()+'</select></label>'+
   '<p>Выберите модули, подключённые к прежней плате. До осмотра отключите питание и USB.</p>'+parts(current.swap?.modules)+
   primary('assist:compare','Сверить выводы','right'));
  $('#board').value=current.swap?.to||'s3';
 }
 function compare(){
  const to=$('#board').value,from=to==='s3'?'classic':'s3',modules=picked();
  if(!modules.length)return toast('Выберите хотя бы один модуль');
  const prior=current.swap?.to===to?current.swap.checked:[];
  const swap=current.swap={to,modules,checked:prior.filter(key=>modules.includes(key))};save();
  const rows=modules.map(key=>{
   const old=wireAtlas[from][key],next=wireAtlas[to][key];
   const routes=card=>card.wires.map(([a,b])=>esc(a)+' → '+esc(b)).join('<br>');
   return '<article class="comparePanel"><h3>'+esc(next.title)+'</h3>'+
    (routes(old)===routes(next)?'<small>Назначения совпадают</small>':'<b>Изменены выводы</b>')+
    '<div class="two"><p>'+routes(old)+'</p><p>'+routes(next)+'</p></div>'+
    '<small>'+esc(next.note)+'</small><label class="check"><input type="checkbox" data-verified="'+key+'" '+(swap.checked.includes(key)?'checked':'')+'> Подключение проверено</label></article>';
  });
  panel('Сверка выводов','<p>'+labels[from]+' → '+labels[to]+'</p><p>Примеры GPIO. Проверьте конфликты, питание и поддержку модуля в новой прошивке.</p><b id="leftCount"></b>'+rows.join('')+action('swap','Изменить список'));
  $('#assistPanel').oninput=()=>{
   swap.checked=Array.from(overlay.querySelectorAll('[data-verified]:checked'),el=>el.dataset.verified);
   $('#leftCount').textContent='Осталось проверить · '+(modules.length-swap.checked.length);save();
  };
  $('#assistPanel').oninput();
 }
 function orientation(){
  const examples=[['1234\n5678','Порядок строк совпадает.'],['1234\n8765','В настройках матрицы измените режим «змейка». Разворот чётных рядов должен выполняться только один раз.'],['4321\n8765','Проверьте горизонтальное отражение и угол первого пикселя.'],['5678\n1234','Проверьте вертикальное отражение или старт с нижнего ряда.'],['8765\n4321','Проверьте поворот на 180° и угол начала ленты.']];
  panel('Направление строк','<p>Если эталон идёт слева направо от 1 до 4 и от 5 до 8, как расположены первые две строки на матрице?</p>'+
   examples.map(([s],n)=>btn('assist:row:'+n,'<code>'+s+'</code>','outline')).join('')+'<p id="rowTip" role="status"></p>');
  $('#assistPanel').onclick=e=>{
   const slot=e.target.closest('button')?.dataset.action?.split(':')[2];
   if(examples[slot])$('#rowTip').textContent=examples[slot][1];
  };
 }
 const symptoms=['Нет света','Мерцание','Зеркальные строки','Нет связи','Не работает ИК','Нет звука'];
 function form(){
  panel('Карточка для мастерской','<label>Плата<select id="board">'+boards()+'</select></label><h3>Симптомы</h3>'+
   symptoms.map((s,i)=>'<label class="check"><input type="checkbox" data-symptom="'+i+'"> '+s+'</label>').join('')+
   '<h3>Подключённые модули</h3>'+parts(current.swap?.modules)+primary('assist:service','Предпросмотр','right'));
 }
 function printSheet(service){
  const lines=service?[labels[$('#board').value],...Array.from(overlay.querySelectorAll('[data-symptom]:checked'),el=>symptoms[+el.dataset.symptom]),
   ...picked().map(k=>wireAtlas[$('#board').value][k].title)]:current.widgets.map((w,i)=>(i+1)+'. '+desc(w)+(['slider','gauge'].includes(w.type)?' · '+w.min+' … '+w.max:''));
  panel('Предпросмотр печати','<div id="paper"><h2>FireLamp · '+(service?'Сборка':'Пульт')+'</h2>'+lines.map(line=>'<p>'+esc(line)+'</p>').join('')+'</div>'+
   '<p class="help">В лист не включены адреса, названия комнат и пользовательские подписи.</p>'+primary('assist:sendPrint','Печать или PDF','right'));
 }
 function act(op,key){
  switch(op){
   case 'assign':if(replaceWidgets()){rooms();toast('Виджеты обновлены')}break;
   case 'pin':{
    const p=roomsList().find(p=>p.id===key);
    if(p&&!window.Native?.pinRoom?.(p.id,p.name))toast('Оболочка Android не поддерживает закрепление');
    break;
   }
   case 'practice':practice();break;
   case 'dictionary':dictionary();break;
   case 'web':web();break;
   case 'case':showCase(key||issue||'net');break;
   case 'cases':casesList();break;
   case 'swap':swap();break;
   case 'compare':compare();break;
   case 'orientation':orientation();break;
   case 'form':form();break;
   case 'service':case 'print':printSheet(op==='service');break;
   case 'sendPrint':
    if(window.Native?.printPanel)Native.printPanel($('#paper').innerText);
    else window.print();
    break;
  }
 }
 return {previewShortcut,home,rooms,removing,replaceWidgets,act};
})();

// Display and input preferences are local to this phone. Keep the DOM reading
// order independent of CSS grid order when the user prioritises a control.
const Comfort=(()=>{
 const modes={normal:'Без фильтра',protan:'Протанопия',deutan:'Дейтеранопия',tritan:'Тританопия',mono:'Оттенки серого'};
 const filters={
  protan:'.152 1.053 -.205 0 0 .115 .786 .099 0 0 -.004 -.048 1.052 0 0 0 0 0 1 0',
  deutan:'.367 .861 -.228 0 0 .28 .673 .047 0 0 -.012 .043 .969 0 0 0 0 0 1 0',
  tritan:'1.256 -.077 -.179 0 0 -.078 .931 .147 0 0 .005 .691 .304 0 0 0 0 0 1 0'
 };
 const optionsList=[
  ['large','Увеличить текст пульта вдвое'],
  ['contrast','Ночной контраст'],
  ['left','Кнопки под левую руку'],
  ['steps','Кнопки точного шага'],
  ['steady','Сглаживать дрожание пальца'],
  ['lens','Лупа над ползунком'],
  ['marks','Числа и деления яркости'],
  ['vibrate','Тактильные сигналы'],
  ['announce','Озвучивать ответ на команду'],
  ['delay','Дать 3 секунды на отмену выключения'],
  ['keys','Клавиши громкости меняют яркость на пульте'],
  ['lock','Закреплять поворот в редакторе'],
  ['thumb','Частые команды у нижнего края'],
  ['side','Показывать комнаты слева на планшете']
 ];
 const gestures={off:'Выключено',level:'Точная яркость',searchMenu:'Поиск',history:'Журнал сеанса',groups:'Общее управление'};
 let clean=false,prior,delayed,slider,accepted,quarter,left=0,startY=0,swipe=false,ignoreUntil=0,orientation=null;
 const prefs=()=>db.comfort||{};
 function select(key,label,space){
  return '<label>'+label+'<select id="pref-'+key+'">'+Object.entries(space).map(([k,v])=>'<option value="'+k+'" '+(prefs()[key]===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label>';
 }
 function preferences(){
  sheet('Удобство управления',pick('launcher:access','play','Один переключатель','Команды для автосканирования Android')+optionsList.map(([k,v])=>'<label class="check"><input id="pref-'+k+'" type="checkbox" '+(prefs()[k]?'checked':'')+'> '+v+'</label>').join('')+
   numberField('pref-step','Точный шаг яркости, %',prefs().step||5,1,25)+
   select('swipe','Смахнуть заголовок комнаты в сторону',gestures)+
   select('vision','Проверка цветового зрения',modes)+
   '<p class="help">Фильтры имитируют восприятие цветов только на пульте. Клавиши громкости и поворот доступны в APK. Вибрация учитывает системные настройки.</p>'+
   primary('comfort:save','Применить','check')+btn('comfort:reset','Вернуть обычный вид','outline'));
 }
 function keyMode(){
  return !!prefs().keys&&page==='home'&&current.kind!=='legacy'&&!editing&&!app.inert&&overlay.hidden&&!document.hidden&&current.widgets.some(w=>w.key==='bri');
 }
 function syncKeys(){window.Native?.brightnessKeys?.(keyMode())}
 function apply(){
  const pref=prefs();
  const screen=page==='home'&&!editing;
  if(!screen)clean=false;
  for(const k of ['large','contrast','left','thumb'])app.classList.toggle('remote-'+k,screen&&!!pref[k]);
  app.classList.toggle('remote-clean',clean);
  app.classList.toggle('remote-side',screen&&!!pref.side&&!clean);
  const state=editing&&page==='home'&&!!pref.lock;
  if(state!==orientation){orientation=state;window.Native?.lockEditor?.(state)}
  const grid=app.querySelector('.grid');
  if(grid&&screen){
   if(pref.vision==='mono')grid.style.filter='grayscale(1)';
   else if(filters[pref.vision]){
    grid.insertAdjacentHTML('beforebegin','<svg width="0" height="0" aria-hidden="true"><defs><filter id="viewFilter"><feColorMatrix type="matrix" values="'+filters[pref.vision]+'"/></filter></defs></svg>');
    grid.style.filter='url(#viewFilter)';
   }
   const items=Array.from(grid.children),first=items.filter(el=>current.widgets[el.dataset.widget]?.priority);
   if(first.length){
    items.forEach((el,i)=>el.style.order=String(i));
    grid.prepend(...first);
   }
   grid.querySelectorAll('input[data-index]').forEach(el=>{
    const i=Number(el.dataset.index),w=current.widgets[i];
    if(pref.marks&&w.key==='bri')el.insertAdjacentHTML('afterend','<div class="quarterScale"><span>0</span><span>25</span><span>50</span><span>75</span><span>100%</span></div>');
    if(pref.steps){
     const row=document.createElement('div');row.className='two';
     const step=w.key==='bri'?pref.step+'%':'1',name=el.getAttribute('aria-label')||w.title;
     row.innerHTML=btn('comfort:less:'+i,'− '+step,'outline',name+' уменьшить на '+step,el.disabled)+btn('comfort:more:'+i,'+ '+step,'outline',name+' увеличить на '+step,el.disabled);
     el.after(row);
    }
   });
  }
  syncKeys();
 }
 function side(){
  if(!prefs().side||page!=='home'||editing||clean)return '';
  return '<aside class="roomRail"><h3>Комнаты</h3>'+db.projects.map(p=>pick('open:'+p.id,'bulb',p.name,pretty(p),current===p)).join('')+'</aside>';
 }
 function feedback(kind){
  if(prefs().vibrate)window.Native?.pulse?.(kind);
 }
 function announce(message,tone){
  feedback(tone);
  if(prefs().announce||prefs().vibrate)toast(message);
 }
 function adjust(i,sign){
  const w=current.widgets[i];
  if(!w||!connected||busy||editing||data[w.key]==null)return;
  const step=w.key==='bri'?Math.max(1,Math.round((prefs().step||5)*255/100)):1;
  const next=Math.max(w.min,Math.min(w.max,data[w.key]+sign*step));
  if(next!==data[w.key])send(w.key,next);
 }
 window.lampKey=direction=>{if(keyMode())adjust(current.widgets.findIndex(w=>w.key==='bri'),direction>0?1:-1)};
 function meter(el){
  if(el!==slider)return;
  const pref=prefs(),fraction=(el.value-el.min)/(el.max-el.min),w=current.widgets[el.dataset.index];
  if(pref.marks&&w.key==='bri'&&Math.floor(fraction*4)!==quarter){
   quarter=Math.floor(fraction*4);feedback(0);
  }
  if(!pref.lens)return;
  let box=$('#levelLens');
  if(!box){box=document.createElement('div');box.id='levelLens';document.body.appendChild(box)}
  box.textContent=library[w.key]&&!(w.key==='bri'&&current.briRaw)?Math.round(fraction*100)+'%':el.value;
  const b=el.getBoundingClientRect(),space=box.offsetWidth/2+6;
  box.style.left=Math.max(space,Math.min(innerWidth-space,b.left+fraction*b.width))+'px';
  box.style.top=Math.max(6,b.top-box.offsetHeight-5)+'px';
 }
 function filter(el){
  if(slider!==el||!prefs().steady)return;
  if(Math.abs(accepted-el.value)<(el.max-el.min)*.025)el.value=accepted;
  else accepted=Number(el.value);
 }
 function finish(){slider=null;$('#levelLens')?.remove()}
 document.addEventListener('pointerdown',e=>{
  const el=e.target;
  if(slider&&el!==slider){swipe=false;return}
  if(el.type==='range'&&el.dataset.index!=null){
   slider=el;accepted=Number(el.value);quarter=Math.floor((accepted-el.min)/(el.max-el.min)*4);meter(el);
  }
  swipe=!slider&&e.isPrimary!==false&&!!el.closest('.projectTitle')&&prefs().swipe&&prefs().swipe!=='off';
  left=e.clientX;startY=e.clientY;
 });
 document.addEventListener('pointercancel',()=>{swipe=false;finish()});
 document.addEventListener('pointerup',e=>{
  if(slider){swipe=false;finish();return}
  if(!swipe||!overlay.hidden||editing||Math.abs(e.clientX-left)<72||Math.abs(e.clientY-startY)>25)return;
  swipe=false;ignoreUntil=performance.now()+450;
  const key=prefs().swipe;
  if(key==='level'&&(!connected||!current.widgets.some(w=>w.key==='bri')))return toast('Яркость недоступна');
  if(gestures[key])act(key);
 });
 document.addEventListener('click',e=>{
  if(performance.now()<ignoreUntil&&e.target.closest('.projectTitle')){e.preventDefault();e.stopImmediatePropagation()}
 },true);
 document.addEventListener('visibilitychange',()=>{syncKeys();finish();if(document.hidden)cancel()});
 new MutationObserver(syncKeys).observe(app,{attributes:true,attributeFilter:['inert']});
 function cancel(){
  if(delayed){clearTimeout(delayed);delayed=null;$('#delayBox')?.remove()}
 }
 function delay(fn){
  cancel();
  if(!prefs().delay||current.kind!=='fire')return false;
  const p=current,stamp=revision;
  const el=document.createElement('div');el.id='delayBox';el.setAttribute('role','status');
  el.innerHTML='Выключение через 3 секунды'+btn('comfort:cancel','Отменить','link');
  document.body.appendChild(el);
  delayed=setTimeout(()=>{
   cancel();
   if(current===p&&revision===stamp&&!blocked()&&!busy&&connected)fn();
  },3000);
  return true;
 }
 function start(){prior=structured(current.widgets)}
 function structured(items){return items.map(w=>({...w}))}
 function compare(){
  const old=prior||current.widgets;
  const items=(values,mark)=>values.map(w=>'<li>'+(mark&&!current.widgets.some(n=>n.key===w.key)?'<del>'+esc(w.title)+'</del>':esc(w.title))+'<small>'+esc(desc(w))+'</small></li>').join('');
  sheet('Сравнение пультов','<div class="two"><div><b>Было</b><ol>'+items(old,true)+'</ol></div><div><b>Стало</b><ol>'+items(current.widgets,false)+'</ol></div></div>'+
   primary('edit','Применить изменения','check')+btn('comfort:draft','Сохранить как черновик','outline')+btn('close','Изменить ещё','link'));
 }
 function actPref(op,n){
  switch(op){
   case 'settings':preferences();break;
   case 'save':{
    const step=$('#pref-step');
    if(!step.value||!step.validity.valid)return invalid('pref-step','Укажите от 1 до 25%');
    const p={step:Number(step.value),vision:$('#pref-vision').value,swipe:$('#pref-swipe').value};
    optionsList.forEach(([key])=>p[key]=$('#pref-'+key).checked);db.comfort=p;
    save();close();render();break;
   }
   case 'reset':delete db.comfort;save();close();render();break;
   case 'clean':clean=!clean;render();break;
   case 'less':case 'more':adjust(+n,op==='less'?-1:1);break;
   case 'cancel':cancel();toast('Выключение отменено');break;
   case 'compare':compare();break;
   case 'draft':
    if(!prior)return;
    current.layoutDraft=structured(current.widgets);current.widgets=prior;
    editing=false;save();close();render();refresh();break;
   case 'resume':
    if(!current.layoutDraft)return;
    start();current.widgets=structured(current.layoutDraft);editing=true;render();break;
   case 'discard':delete current.layoutDraft;save();render();break;
  }
 }
 return {apply,side,act:actPref,start,syncKeys,announce,meter,filter,cancel,delay};
})();

// A draft represents a prospective installation. Store only the checklist,
// never the address, password or token of a partially completed form.
const Wizard=(()=>{
 const choices=[['timer','Выключение по таймеру',['sleep']],['studio','Выбор цвета Studio на Pro',['color']],['controls','Скорость и масштаб совместимых эффектов',['sx','ix']],['ir','ИК-приёмник HX1838',[]],['screen','Матрица для рисунков',[]],['mic','Микрофон лампы',[]]];
 function start(){
  if(!db.setup)db.setup={name:'Моя комната',page:0,timer:true,studio:false,controls:false};
  show();
 }
 function show(){
  const s=db.setup;
  if(!s)return;
  s.open=true;save();
  const build=()=>['on','bri','fx',...choices.flatMap(([k,,keys])=>s[k]?keys:[])].map(widget);
  if(s.page===3){
   projectForm('fire',null,{name:s.name,widgets:build()});
   $('#name').value=s.name;target.fromWizard=true;Assistance.previewShortcut();
   overlay.querySelector('section').insertAdjacentHTML('beforeend',btn('wizard:back','Изменить комплект','link'));
   return;
  }
  const card=s.page===0?input('roomName','Как назвать комнату?',s.name):
   s.page===1?'<h3>Какие функции нужны?</h3>'+choices.map(([k,label])=>
    '<label class="check"><input type="checkbox" data-option="'+k+'" '+(s[k]?'checked':'')+'> '+label+'</label>').join(''):
   '<h3>'+esc(s.name)+'</h3>'+build().map(w=>'<div class="move">'+icon(symbol(w))+'<strong>'+esc(w.title)+'</strong></div>').join('')+
   choices.filter(([k,,keys])=>s[k]&&!keys.length).map(([,label])=>'<small>'+label+'</small>').join('')+'<p>Черновик находится на этом телефоне. Эта панель не запрашивает адрес и не посылает команд.</p>';
  sheet('Новая комната · '+(s.page+1)+'/4','<div id="wizard">'+card+'</div>'+
   primary('wizard:next',s.page===2?'Перейти к подключению':'Далее','right')+
   (s.page?btn('wizard:back','Назад','outline'):'')+
   btn('wizard:later','Отложить','link')+btn('wizard:discard','Удалить черновик','link'));
  $('#wizard').oninput=e=>{
   if(e.target.id==='roomName')s.name=e.target.value;
   else if(e.target.dataset.option)s[e.target.dataset.option]=e.target.checked;
   save();
  };
 }
 function act(op){
  if(op==='start')return start();
  const s=db.setup;
  if(!s)return;
  if(op==='next'){
   if(!s.name.trim())return invalid('roomName','Введите название комнаты');
   s.name=s.name.trim();s.page++;return show();
  }
  if(op==='back'){s.page=Math.max(0,s.page-1);return show()}
  if(op==='discard')delete db.setup;
  else s.open=false;
  save();nav('projects');
 }
 return {act,show};
})();

// Setup and troubleshooting. Navigation recording is opt-in and memory only.
const SetupTools=(()=>{
 const routers={
  'Keenetic':['Мои сети и Wi-Fi','Список устройств','IP-адрес'],
  'TP-Link':['Схема сети','Клиенты','IP-адрес'],
  'ASUS':['Карта сети','Клиенты','Просмотр списка'],
  'MikroTik':['IP','DHCP Server','Leases']
 };
 // Local schematics rather than screenshots of a router containing names or addresses.
 function routerGuide(brand){
  const [first,second,third]=routers[brand];
  const text=(x,y,value,ink='var(--text)')=>`<text x="${x}" y="${y}" fill="${ink}">${value}</text>`;
  const active=(x,y,w,value)=>`<rect x="${x}" y="${y}" width="${w}" height="24" rx="6" fill="var(--mint)"/>${text(x+7,y+17,value,'#10232a')}`;
  const guide=(path,content)=>`<svg role="img" aria-label="Схема меню ${brand}" viewBox="0 0 300 124" width="100%" style="display:block;margin-top:12px;border-radius:14px;background:var(--bg);font-size:14px;font-weight:600">
   <path d="${path}" fill="none" stroke="var(--muted)" stroke-width="1.5"/>${content}</svg>`;
  switch(brand){
   case 'Keenetic':
    return guide('M161 0V124 M16 83H82 M16 102H119 M172 71H284',
     text(12,25,first)+active(9,37,143,second)+text(173,52,'FireLamp')+text(173,96,third,'var(--mint)'));
   case 'TP-Link':
    return guide('M0 34H300 M51 68H92 M184 68H212 M256 80V93',
     text(13,23,first)+ '<circle cx="36" cy="68" r="15" stroke="var(--muted)" fill="none"/>'+
     active(92,56,92,second)+text(215,73,'FireLamp')+text(215,111,third,'var(--mint)'));
   case 'ASUS':
    return guide('M14 34H286 M97 34V124 M48 56V72 M34 88H62 M124 98H226',
     text(12,23,first)+text(16,54,second)+'<circle cx="48" cy="88" r="16" stroke="var(--mint)" fill="none"/>'+
     active(115,50,171,third)+text(123,90,'FireLamp'));
   case 'MikroTik':
    return guide('M0 36H300 M0 76H300 M160 76V124 M0 100H300 M40 11L46 18L40 25',
     text(13,23,first)+text(58,23,second)+text(12,61,'DHCP')+text(81,61,'Networks')+
     active(175,44,81,third)+text(12,94,'Host Name')+text(172,94,'Address')+
     text(12,117,'FireLamp')+text(172,117,'IP-адрес','var(--mint)'));
  }
 }
 function router(){
  return '<button type="button" class="link" id="toggleRouter" aria-expanded="false">Как найти IP в роутере</button><div id="routerHelp" hidden><label>Марка<select id="routerBrand">'+Object.keys(routers).map(k=>'<option>'+k+'</option>').join('')+'</select></label><div id="routerSteps"></div><small>Откройте панель своего роутера в доверенной сети. Сверьте устройство по имени и MAC. На разных версиях меню может отличаться.</small></div>';
 }
 function connect(p){
  return '<label>Первая команда включения с пульта<select id="tryLimit">'+[0,5,10,15,25].map(n=>'<option value="'+n+'" '+(p?.firstLimit===n?'selected':'')+'>'+(n?'Установить '+n+'%':'Оставить яркость лампы')+'</option>').join('')+'</select></label><small>Для вечерней пробы можно установить низкую яркость. До первого включения с пульта ползунок учитывает этот предел. Другие приложения и автоматика его не применяют.</small>'+
   '<label>Считать QR наклейки<input type="file" id="labelQR" accept="image/png,image/jpeg"></label>'+
   '<small>Фото останется на телефоне. Сверьте адрес и нажмите «Проверить лампу».</small>'+
   '<div id="connectSteps" role="status"></div><div id="clockCheck"></div>';
 }
 function bindForm(){
  const brand=$('#routerBrand'),nodes=$('#routerSteps');
  $('#toggleRouter').onclick=()=>{const box=$('#routerHelp');box.hidden=!box.hidden;$('#toggleRouter').setAttribute('aria-expanded',String(!box.hidden))};
  brand.onchange=()=>nodes.innerHTML=routerGuide(brand.value)+routers[brand.value]
   .map((t,i)=>'<div class="move"><strong>'+ (i+1)+' · '+t+'</strong></div>').join('');
  brand.onchange();
  const qr=$('#labelQR');
  let revision=0;
  if(qr)qr.onchange=async()=>{
   const image=qr.files[0],ip=$('#ip'),old=ip.value,turn=++revision;
   if(!image)return;
   let bitmap;
   try{
    if(image.size>8000000||!['image/png','image/jpeg'].includes(image.type))throw Error();
    bitmap=await createImageBitmap(image);
    const raw=(await readLabel(bitmap)).trim();
    if(!qr.isConnected||turn!==revision||ip.value!==old)return;
    if(!/^(https?:\/\/)?[0-9.]+(:\d+)?\/?$/.test(raw))throw Error();
    ip.value=raw;
    if(!localAddress()){ip.value=old;throw Error()}
    ip.dispatchEvent(new Event('input',{bubbles:true}));
    toast('Адрес считан. Сверьте его перед подключением');
   }catch{
    if(qr.isConnected&&turn===revision)toast('Нужен один читаемый QR с локальным IP. Попробуйте другое фото или введите адрес.');
   }finally{
    bitmap?.close();
    if(turn===revision)qr.value='';
   }
  };
 }
 async function readLabel(image){
  let native=[];
  if(typeof BarcodeDetector==='function'){
   try{native=await new BarcodeDetector({formats:['qr_code']}).detect(image)}catch{}
   if(native.length>1)throw Error();
   if(native.length===1)return native[0].rawValue;
  }
  // Keep memory bounded on mobile. jsQR finds only one symbol per pass.
  // Mask that region and scan again so two labels never select a random IP.
  const canvas=document.createElement('canvas'),k=Math.min(1,1440/Math.max(image.width,image.height));
  const w=canvas.width=Math.round(image.width*k),h=canvas.height=Math.round(image.height*k);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
  const decode=()=>jsQR(ctx.getImageData(0,0,w,h).data,w,h);
  const result=decode();
  if(!result)throw Error();
  ctx.beginPath();
  for(const corner of ['topLeftCorner','topRightCorner','bottomRightCorner','bottomLeftCorner']){
   const {x,y}=result.location[corner];ctx.lineTo(x,y);
  }
  ctx.closePath();ctx.fill();
  if(decode())throw Error();
  return result.data;
 }
 function wifi(){
  try{return window.Native?.wifiState?.()||'unknown'}catch{return 'unknown'}
 }
 function progress(step,network){
  const box=$('#connectSteps');if(!box)return;
  $('#clockCheck').replaceChildren();
  if(step==='clear'){box.replaceChildren();return}
  const failures={offline:0,timeout:1,error:1,login:2,denied:2,format:3};
  const index=failures[step]??(step==='waiting'?1:4);
  const lines=[
   step==='offline'?'Нет подключения к Wi-Fi':network==='wifi'?'Wi-Fi подключён':'Wi-Fi · проверьте сеть телефона',
   step==='timeout'?'Нет ответа за время ожидания':step==='error'?'Ошибка ответа лампы':step==='waiting'||index===0?'Ожидание ответа':'Ответ получен',
   step==='login'?'Вход · требуется пароль (401)':step==='denied'?'Вход · доступ запрещён (403)':index<2?'Проверка доступа':'Профиль доступен без входа',
   step==='format'?'Профиль не распознан':step==='done'?'Профиль прочитан':'Чтение профиля'
  ];
  box.innerHTML=lines.map((text,i)=>'<span class="'+(i===failures[step]?'failed':i<index?'passed':'')+'">'+(i+1)+' · '+text+'</span>').join('')+
   '<small>Пароль проверяется только после сохранения проекта.</small>';
 }
 function clock(info){
  const box=$('#clockCheck');if(!box)return;
  if(info.clockSynced===false||!Number.isInteger(info.clock_s)||info.clock_s<1600000000){
   box.textContent='Сначала синхронизируйте часы лампы. Проверьте время до настройки будильника.';return;
  }
  const epoch=info.clock_s*1000,now=new Date(),delta=Math.round((epoch-now.getTime())/60000);
  const offset=info.utcOffsetMin;
  if(info.clockSynced===true&&Number.isInteger(offset)&&Math.abs(offset)<=14*60){
   // Compare UTC offsets at the same instant, including the DST transition.
   // Comparing only wall-clock hours would lose an entire date at midnight.
   const gap=offset+new Date(epoch).getTimezoneOffset();
   const lamp=new Date(epoch+offset*60000).toLocaleTimeString('ru-RU',{timeZone:'UTC'});
   const note=gap||Math.abs(delta)>2?'До настройки будильника проверьте '+[
    gap?'часовой пояс · разница '+Math.abs(gap)+' мин':'',Math.abs(delta)>2?'часы · отклонение '+Math.abs(delta)+' мин':''
   ].filter(Boolean).join(' и '):'Время и часовой пояс совпадают';
   box.innerHTML='<small>Телефон · '+esc(now.toLocaleTimeString('ru-RU'))+' · лампа · '+esc(lamp)+'</small>'+
    '<strong id="timeGap" role="status">'+note+'</strong>';
   return;
  }
  box.innerHTML='<small>Телефон · '+esc(now.toLocaleTimeString('ru-RU'))+' · разница системных часов '+delta+' мин. Старая прошивка не сообщает часовой пояс. Укажите время на дисплее лампы.</small><label>Местное время лампы<input id="lampTime" type="time"></label><strong id="timeGap" role="status"></strong>';
  const el=$('#lampTime');
  el.oninput=()=>{
   if(!el.value)return;
   const now=new Date(),d=(el.valueAsNumber/60000-now.getHours()*60-now.getMinutes()+2160)%1440-720;
   $('#timeGap').textContent=Math.abs(d)>2?'Разница '+d+' мин. Сверьте часовой пояс до назначения будильника.':'Местное время совпадает';
  };
 }
 function kit(p){
  if(!p.parts)return '';
  return '<div class="kit">'+(p.parts.ir?btn('ir','Мой HX1838','link'):'')+(p.parts.screen?btn('pocket','Моя матрица','link'):'')+(p.parts.mic?btn('tools:mic',Device.profile(p).mic?'Микрофон активен':'Проверить микрофон','link'):'')+'</div>';
 }
 function limits(){
  const info=Device.profile(current),tips=[];
  if(current.firstLimit)tips.push('Вечерняя проба · до '+current.firstLimit+'%');
  if(info.current_limited===true)tips.push(Device.isMini(current)&&Number.isInteger(info.drive)?'Ограничение тока · на выходе '+info.drive+'%':'Действует ограничение тока');
  if(Number.isInteger(info.engine_bri)&&info.engine_bri>=0&&info.engine_bri<=255){
   tips.push('Выход драйвера '+info.engine_bri+' / 255');
   if(Number.isInteger(data.bri))tips.push('Задано '+data.bri+' / 255');
  }
  return tips.length?'<small class="brightnessTip">'+tips.join(' · ')+'</small>':'';
 }
 function migrate(){
  const mapping={V0:'on',V1:'bri',V2:'sx',V3:'ix',V4:'fx'};
  const entries=current.widgets.filter(w=>/^V\d+$/.test(w.key));
  const rows=entries.length?entries:Object.keys(mapping).concat(['V6','V10']).map(key=>({key,title:''}));
  sheet('Замена виджетов Legacy','<p>Подсказки по шаблону Shaitan. Проверьте назначение каждого канала. Токен, адрес и команды не переносятся.</p>'+
   rows.map(w=>'<label>'+esc(w.key+' · '+w.title)+'<select data-replace><option value="">Пропустить</option>'+Object.entries(library).map(([key,[label]])=>'<option value="'+key+'" '+(mapping[w.key]===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
    (mapping[w.key]?'':'<small>'+({V6:'Громкость настраивается в радио.',V10:'Для текста откройте пиксельный экран.'}[w.key]||'Назначьте совместимый регулятор вручную.')+'</small>')).join('')+primary('tools:copy','Новый пульт FireLamp','right'));
 }
 function photo(){
  sheet('Ориентация на снимке','<label>Фото сборки<input type="file" accept="image/jpeg,image/png" id="orientImage"></label><label>Что видно на фото<select id="face"><option>Лицевая сторона</option><option>Обратная сторона</option></select></label><p>Коснитесь верхней стороны матрицы на снимке. Стрелка идёт от центра. Снимок остаётся в памяти до закрытия окна.</p><canvas id="boardPic" hidden></canvas><output id="alignment"></output>');
  const file=$('#orientImage'),canvas=$('#boardPic'),side=$('#face'),ctx=canvas.getContext('2d');
  const base=document.createElement('canvas');
  let angle=0;
  function draw(){
   const w=base.width,h=base.height;if(!w)return;
   ctx.drawImage(base,0,0);
   const len=.39*Math.min(w,h);
   ctx.save();ctx.translate(w/2,h/2);ctx.rotate(angle);ctx.lineWidth=Math.max(2,len*.06);
   ctx.strokeStyle='#72ffe7';ctx.shadowColor='black';ctx.shadowBlur=4;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-len);
   ctx.lineTo(-len*.2,-len*.7);ctx.moveTo(0,-len);ctx.lineTo(len*.2,-len*.7);ctx.stroke();ctx.restore();
   $('#alignment').textContent=side.value+' · верх '+((Math.round(angle*180/Math.PI)+360)%360)+'° по часовой стрелке';
  }
  canvas.onclick=e=>{const r=canvas.getBoundingClientRect();angle=Math.atan2(e.clientX-r.left-r.width/2,r.top+r.height/2-e.clientY);draw()};
  side.onchange=()=>{if(!canvas.hidden)draw()};
  file.onchange=async()=>{
   const f=file.files[0];if(!f)return;
   try{
    if(f.size>12000000)throw Error();
    const img=await createImageBitmap(f);
    try{
     if(!canvas.isConnected||f!==file.files[0])return;
     const scale=Math.min(1,1280/Math.max(img.width,img.height));
     canvas.width=base.width=Math.max(1,Math.round(img.width*scale));canvas.height=base.height=Math.max(1,Math.round(img.height*scale));
     base.getContext('2d').drawImage(img,0,0,base.width,base.height);canvas.hidden=false;angle=0;draw();
    }finally{img.close()}
   }catch{toast('Выберите JPEG или PNG до 12 МБ')}
  };
 }
 const opened=new WeakMap();
 function isOpen(p,name){return opened.get(p)?.has(name)}
 document.addEventListener('toggle',e=>{
  const el=e.target;if(!el.matches?.('.widgetFolder')||!el.isConnected)return;
  if(!opened.has(current))opened.set(current,new Set());
  opened.get(current)[el.open?'add':'delete'](el.querySelector('summary').textContent);
 },true);
 let tracked=[];
 function trackWidget(index,w){
  tracked=Array.from(overlay.querySelectorAll('input,select')).map(el=>({el,old:el.type==='checkbox'?el.checked:el.value,title:el.closest('label')?.firstChild?.textContent.trim()||'Порядок чтения'}));
  const size=$('#size');
  if(size){
   size.onchange=()=>{
    const visible=current.widgets.filter((x,i)=>i!==index&&x.folder===w.folder).slice(0,8);
    const tiles=visible.map(x=>!!(x.half??['timer','fx'].includes(x.type)));
    tiles.splice(Math.max(0,Math.min(index,tiles.length)),0,!!+size.value);
    $('#guideGrid').innerHTML=tiles.map((half,i)=>'<i class="'+(half?'half ':'')+(i===Math.max(0,Math.min(index,visible.length))?'active':'')+'"></i>').join('');
   };
   size.onchange();
  }
 }
 function dirty(){
  if(cancelTrial())return true;
  if(!tracked.length||!tracked[0].el.isConnected)return false;
  if($('#leaveWidget'))return true;
  const changes=tracked.filter(({el,old})=>(el.type==='checkbox'?el.checked:el.value)!==old);
  if(!changes.length)return false;
  const section=overlay.querySelector('section');
  section.insertAdjacentHTML('beforeend','<div id="leaveWidget" class="panel"><h3>Сохранить изменённые поля?</h3>'+changes.map(({title},i)=>'<label class="check"><input type="checkbox" checked data-changed="'+i+'"> '+esc(title)+'</label>').join('')+primary('tools:keep','Сохранить выбранное','check')+btn('tools:cancel','Вернуться','outline')+btn('tools:drop','Выйти без сохранения','link')+'</div>');
  $('#leaveWidget').changes=changes;
  $('#leaveWidget').scrollIntoView({block:'center'});return true;
 }
 let recording=false,trail=[];
 function log(title){
  if(!recording||!title||trail[trail.length-1]===title)return;
  trail.push(title);if(trail.length>60)trail.shift();
 }
 function visit(op,arg){
  const fixed={support:'Помощник мастера',layout:'Вид меню',wizard:'Новая комната',diagnose:'Проверка сети',wiring:'Схемы',history:'Журнал',widget:'Настройка виджета',cfg:'Проект',searchMenu:'Поиск',workshop:'Мастерская',groups:'Группы',helpIndex:'Справка',routines:'Сценарии',ir:'ИК-пульты',pocket:'Матрица',level:'Яркость',project:'Проект',new:'Новый проект',make:'Подключение',assist:'Справочные материалы',comfort:'Удобство управления'};
  if(Object.prototype.hasOwnProperty.call(fixed,op))log(fixed[op]);
 }
 function path(){
  sheet('Маршрут по экранам','<p>Только названия разделов, до 60 переходов в памяти. Адреса, имена проектов, значения полей и поисковые запросы не записываются. Закрытие приложения удалит записи.</p>'+
   btn('tools:record',recording?'Остановить запись':'Начать запись','outline')+btn('tools:erase','Стереть маршрут','link')+
   '<ol>'+trail.map(label=>'<li>'+esc(label)+'</li>').join('')+'</ol>');
 }
 function check(){
  const supported=current.widgets.filter((w,i,items)=>['bri','sx','ix'].includes(w.key)&&data[w.key]!=null&&items.findIndex(other=>other.key===w.key)===i);
  if(!connected||!supported.length)return sheet('Проверка регуляторов','<p>Нужно подтверждённое состояние лампы и доступные регуляторы.</p>'+btn('recheck','Проверить подключение','outline'));
  sheet('Проверка регуляторов','<p>Репетиция на копии состояния без отправки команд и без изменения лампы.</p>'+
   supported.map(w=>'<label class="check"><input type="checkbox" checked data-testkey="'+w.key+'"> '+esc(w.title)+'</label>').join('')+
   '<div id="trial" role="status"></div>'+primary('tools:trial','Репетиция без лампы','play')+
   (current.kind==='fire'?'<div id="deviceTest"><h3>Проверка с записью</h3>'+
    '<p>На включённой лампе каждый регулятор изменится на один шаг. После проверки или отмены пульт вернёт значения и сверит ответ. При разрыве связи восстановление может не завершиться.</p>'+
    '<label>Лампа для проверки<select id="testDevice"><option value="">Выберите устройство</option>'+
    '<option value="'+esc(current.id)+'">'+esc(current.name+' · '+current.base)+'</option></select></label>'+
    '<label class="check"><input type="checkbox" id="testConsent"> Разрешаю временно изменить выбранные настройки этой лампы</label>'+
    btn('tools:deviceTrial','Проверить на лампе','outline','',true)+'</div>':''));
  if($('#deviceTest'))$('#deviceTest').onchange=()=>{
   $('[data-action="tools:deviceTrial"]').disabled=!confirmedDevice();
  };
 }
 function trial(){
  const keys=Array.from(overlay.querySelectorAll('[data-testkey]:checked'),e=>e.dataset.testkey);
  if(!keys.length)return toast('Отметьте регуляторы');
  const initial=Object.fromEntries(keys.map(k=>[k,data[k]])),copy={...initial};
  $('#deviceTest')?.remove();
  const next=$('[data-action="tools:trial"]');
  let i=0;
  next.dataset.action='local';
  const step=()=>{
   const k=keys[i++];
   if(k)copy[k]=copy[k]>127?80:170;
   else Object.assign(copy,initial);
   $('#trial').innerHTML=keys.map(key=>'<p>'+library[key][0]+' · '+initial[key]+' → '+copy[key]+'</p>').join('')+(k?'':'<strong>Начальные значения восстановлены в копии.</strong>');
   next.textContent=i===keys.length?'Восстановить':'Следующий шаг';
   if(!k)next.hidden=true;
  };
  next.onclick=step;step();
 }
 let testing=null;
 function confirmedDevice(){
  return current.kind==='fire'&&$('#testDevice')?.value===current.id&&$('#testConsent')?.checked;
 }
 function cancelTrial(){
  if(!testing)return false;
  testing.cancel=true;
  const cancel=$('[data-action="tools:cancelTrial"]');
  if(cancel){cancel.disabled=true;cancel.textContent='Возвращаем настройки…'}
  return true;
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelTrial()});
 async function deviceTrial(){
  if(testing||!confirmedDevice())return;
  if(busy||calls.size||Routines.hasCapture())return toast('Дождитесь ответа лампы и завершите запись сценария');
  const keys=Array.from(overlay.querySelectorAll('[data-testkey]:checked'),el=>el.dataset.testkey);
  if(!keys.length)return toast('Отметьте регуляторы');
  const p=current,base=p.base,job=testing={cancel:false},pending=[];
  sheet('Проверка регуляторов','<p>'+esc(p.name)+'</p><div id="deviceTestLog" role="status"></div>'+
   btn('tools:cancelTrial','Отменить и восстановить','outline'));
  const log=$('#deviceTestLog');
  const note=text=>{
   const line=document.createElement('p');line.textContent=text;log.append(line);
  };
  busy=true;clearTimeout(timerId);
  let state,error='',lost=false;
  const observe=async()=>{
   if(!db.projects.includes(p)||p.base!==base)throw Error('Проект изменился');
   state=await Device.read(p,request);
   if(current===p){data=state;connected=true}
   lost=false;
  };
  const guard=()=>{
   if(job.cancel||!log.isConnected||document.hidden||current!==p)throw Error('Проверка отменена');
   if(!state.on)throw Error('Сначала включите лампу');
  };
  const matches=(change,value)=>change.compatible()&&(
   change.key==='bri'?Device.sameBrightness(p,value,state.bri):state[change.key]===value);
  const write=async(change,amount)=>{
   await Device.write(p,change.key,amount,request);
   await new Promise(resolve=>setTimeout(resolve,280));
   await observe();
   if(!matches(change,amount))throw Error('Лампа не подтвердила значение');
  };
  const failed=[];
  try{
   note('Читаем начальные значения');
   await observe();guard();
   const changes=keys.map(key=>Device.trialStep(p,key,state));
   for(const change of changes){
    guard();
    if(!matches(change,change.before))throw Error('Параметры лампы изменились');
    note(library[change.key][0]+' · '+change.before+' → '+change.step);
    // Even a failed request may have reached the lamp. Re-read it in finally.
    pending.push(change);
    await write(change,change.step);
    guard();
    note('Изменение подтверждено');
   }
  }catch(e){
   error=job.cancel?'Проверка отменена':'Проверка остановлена. '+e.message;
  }finally{
   for(const change of pending.reverse()){
    try{
     lost=true;await observe();
     if(matches(change,change.before))continue;
     // Respect another controller's change. Never switch power, effects or
     // devices just to undo a diagnostic action.
     if(!state.on||!matches(change,change.step))throw Error();
     await write(change,change.before);
    }catch{
     failed.push(library[change.key][0]+' · '+change.before);
    }
   }
   const result=document.createElement('p');result.id='deviceTestResult';result.setAttribute('role','status');
   result.textContent=[error,failed.length?'Возврат не подтверждён. Проверьте вручную · '+failed.join(', '):
    pending.length?'Начальные значения восстановлены и проверены.':'Команды не отправлялись.'].filter(Boolean).join(' ');
   if(failed.length)result.className='alert';
   if(log.isConnected){log.after(result);$('[data-action="tools:cancelTrial"]')?.remove();result.scrollIntoView({block:'nearest'})}
   else toast(result.textContent);
   testing=null;
   if(current===p){
    busy=false;
    if(lost||!state)connected=false;
    if(page==='home')render();
    schedule();
   }
  }
 }
 function version(){
  const remoteVersion=window.Native?.appVersion?.()??'1.12';
  if(Device.isMini(current))return Mini.guide();
  const info=Device.profile(current),panel=info.uiInstalled;
  const platform={'FireLamp Pro':'s3','FireLamp S3':'s3','FireLamp ESP32':'esp32','FireLamp Lite':'lite'}[info.profile];
  const supported=['1.9','1.10','1.11','1.12'].includes(remoteVersion)&&[11,12].includes(panel)&&
   (info.uiExpected===undefined||info.uiExpected===panel)&&['s3','esp32','lite'].includes(platform);
  const badges=['Remote '+remoteVersion,info.profile||pretty(current),Number.isInteger(panel)?'Панель '+panel:'Версия панели неизвестна',info.fw];
  let text,action='';
  if(current.kind==='legacy')text='Пульт Legacy. Используйте «Добавить виджет» и номер виртуального канала.';
  else if(current.kind==='demo')text='Демопульт работает без подключения. Выберите лампу и обновите состояние для подбора руководства.';
  else if(!supported)text='Общая справка. Сверьте модель платы и совместимость версий прошивки и панели. Проверьте Wi-Fi и обновите состояние лампы, прежде чем менять настройки.';
  else{
   text=panel===11?'Панель 11. В браузере откройте адрес лампы, затем «Эффекты». Выберите рисунок и отрегулируйте яркость.':
    'Панель 12. В браузере откройте адрес лампы и /pro.html. В разделе «Первый запуск» выберите «Проверка», затем откройте «Эффекты».';
   text+=' '+({
    s3:'ESP32-S3. Выберите схему N16R8 и сверьте назначение контактов перед подключением модулей.',
    esp32:'Обычная ESP32. Используйте схемы ESP32 WROOM. Проверьте доступность выбранного GPIO.',
    lite:'Lite. Начните с питания и яркости. В облегчённом профиле часть модулей отсутствует.'
   })[platform];
   if(platform==='s3'&&info.studio===1)action=btn('pocket','Открыть пиксельный экран','outline');
  }
  sheet('Руководство для моей версии','<small>'+badges.filter(Boolean).map(esc).join(' · ')+'</small><p>'+text+'</p>'+
   action+btn('helpIndex','К справке','link'));
 }
 let hold;
 document.addEventListener('pointerdown',e=>{
  clearTimeout(hold);
  const disabled=e.target.closest('.tile :disabled,.tile:disabled');
  if(!disabled)return;
  hold=setTimeout(()=>{
   if(!disabled.isConnected||!disabled.disabled)return;
   const offline=!connected,color=!!disabled.closest('.colors')&&!data.on;
   sheet('Почему недоступно',offline?'<p>Нет подтверждённого ответа от устройства.</p>'+btn('cfg:'+current.id,'Настроить подключение','outline'):
    color?'<p>Сначала включите питание лампы на пульте.</p>'+btn('nav:home','К питанию','outline'):
    '<p>Дождитесь ответа от лампы и обновите данные.</p>'+btn('recheck','Обновить состояние','outline'));
  },650);
 },true);
 for(const event of ['pointerup','pointercancel','scroll'])document.addEventListener(event,()=>clearTimeout(hold),true);
 function act(op){
  switch(op){
   case 'keep':
    overlay.querySelectorAll('[data-changed]:not(:checked)').forEach(el=>{
     const {el:field,old}=$('#leaveWidget').changes[Number(el.dataset.changed)];
     if(field.type==='checkbox')field.checked=old;else field.value=old;
    });
    $('#leaveWidget').remove();commitWidget();break;
   case 'cancel':$('#leaveWidget').remove();break;
   case 'drop':close();break;
   case 'router':sheet('Адрес в роутере',router());bindForm();$('#toggleRouter').click();break;
   case 'legacy':migrate();break;
   case 'copy':{
    const keys=new Set(Array.from(overlay.querySelectorAll('[data-replace]'),e=>e.value).filter(Boolean));
    if(!keys.size)return toast('Отметьте хотя бы одно назначение');
    projectForm('fire',null,{name:'Legacy',widgets:Array.from(keys,widget)});break;
   }
   case 'mic':sheet('Микрофон лампы','<p>'+(Device.profile(current).mic?'Лампа сообщает об активном микрофоне.':'Проверьте сборку с микрофоном, питание и сигнальные выводы.')+'</p>'+btn('wiring','К схемам','outline'));break;
   case 'photo':photo();break;
   case 'path':path();break;
   case 'record':recording=!recording;path();break;
   case 'erase':recording=false;trail=[];path();break;
   case 'check':check();break;
   case 'trial':trial();break;
   case 'deviceTrial':return deviceTrial();
   case 'cancelTrial':cancelTrial();break;
   case 'version':version();break;
  }
 }
 return {visit,log,act,limits,kit,router,connect,bindForm,wifi,progress,clock,trackWidget,dirty,isOpen};
})();

// Launcher payloads are only suggestions. A received intent never sends a lamp command.
const Launcher=(()=>{
 const fire=()=>db.projects.filter(p=>p.kind==='fire');
 const get=id=>fire().find(p=>p.id===id);
 const ids=()=>db.leaveRooms||[];
 let selected;
 function options(id){
  const list=fire();
  if(!list.length)return sheet('Виджеты Android',pick('make:fire','plus','Нужен проект FireLamp'));
  const p=get(id)||get(current.id)||list[0];selected=p;
  const prefs=p.launcher||{};
  const toggle=(key,text)=>'<label class="check"><input type="checkbox" id="launch-'+key+'" '+(prefs[key]?'checked':'')+'> '+text+'</label>';
  sheet('Пульт на рабочем столе','<label>Настроить комнату<select id="launcherRoom">'+list.map(x=>'<option value="'+x.id+'" '+(p===x?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>'+
   toggle('enabled','Включить сводку, виджет и системное управление Android')+toggle('dynamic','Использовать цвета Android 12 и новее')+
   toggle('recent','Три последние команды при удержании значка')+
   '<small>Название комнаты будет видно в меню значка. Системная оболочка может ограничить число обновлений.</small>'+
   '<div class="levelTrio">'+(prefs.levels||[10,40,80]).map((n,i)=>numberField('stage'+i,'Шаг '+(i+1)+' · %',n,1,100)).join('')+'</div>'+
   '<label>Избранный оттенок Pro<input id="widgetShade" type="color" value="'+esc(prefs.shade||'#ffa966')+'"></label>'+
   '<h3>Ухожу · выключить выбранные комнаты</h3>'+list.map(x=>'<label class="check"><input data-leave="'+x.id+'" type="checkbox" '+(ids().includes(x.id)?'checked':'')+'> '+esc(x.name)+'</label>').join('')+
   '<p class="help">Оставьте дежурный свет без отметки. Проверьте список перед каждым запуском. Цвет и яркость требуют отдельного подтверждения.</p>'+
   primary('launcher:save','Сохранить','check')+
   btn('launcher:pin:away','Закрепить «Ухожу»','outline')+
   btn('launcher:pin:shade','Закрепить цвет','outline')+
   '<h3>Ссылка для заметок</h3><label>Раздел<select id="deepSlot"><option value="home">Пульт</option><option value="settings">Настройки</option><option value="ir">ИК-пульты</option><option value="workshop">Мастерская</option></select></label><input id="deepPath" readonly aria-label="Локальная ссылка"><small>Нажмите, чтобы выделить. Ссылка привязана к этой установке.</small>');
  for(const s of p.programs||[])$('#deepSlot').add(new Option('Сценарий · '+s.name,'routine-'+s.id));
  $('#deepSlot').add(new Option('Поиск по названию комнаты','find'));
  $('#launcherRoom').onchange=e=>options(e.target.value);
  $('#deepSlot').onchange=()=>$('#deepPath').value=$('#deepSlot').value==='find'?'firelamp://room/'+encodeURIComponent(p.name):'firelamp://project/'+p.id+'/'+$('#deepSlot').value;
  $('#deepSlot').onchange();$('#deepPath').onclick=e=>e.target.select();
 }
 function configure(pin){
  const p=selected;
  const levels=[0,1,2].map(i=>Number($('#stage'+i).value));
  if(levels.some((n,i)=>!Number.isInteger(n)||n<1||n>100||i&&n<=levels[i-1]))return toast('Три возрастающих целых числа от 1 до 100');
  const shade=$('#widgetShade').value,enabled=$('#launch-enabled').checked,dynamic=$('#launch-dynamic').checked,recent=$('#launch-recent').checked;
  const rooms=Array.from(overlay.querySelectorAll('[data-leave]:checked'),el=>el.dataset.leave);
  if(pin==='away'&&!rooms.length)return toast('Отметьте комнаты для выключения');
  if(window.Native?.widgetOptions&&!Native.widgetOptions(p.id,p.name,levels.join(','),shade.slice(1),enabled,dynamic))return toast('Не удалось настроить виджет');
  if(!recent&&p.launcher?.recent)window.Native?.controlShortcut?.(p.id,p.name,'clear',false);
  db.leaveRooms=rooms;p.launcher={levels,shade,enabled,dynamic,recent};
  if(!save())return;
  if(pin){
   if(!window.Native?.controlShortcut?.(p.id,p.name,pin==='shade'?'shade'+shade.slice(1):'away',true))return toast('Закрепление недоступно');
  }else toast('Сохранено. Растяните виджет по высоте для дополнительных кнопок');
 }
 function recent(p,key,v){
  const op=key==='on'?(v?'on':'off'):key==='bri'?'bri'+Math.round(v*100/255):key==='color'?'shade'+v.slice(1):['fx','sleep'].includes(key)?key:'';
  if(op)window.Native?.controlShortcut?.(p.id,p.name,op,false);
 }
 function draft(text){
  const targets=db.projects.filter(x=>x.kind!=='legacy');
  sheet('Черновик вывески','<p>Проверьте текст и выберите комнату. Для диктовки используйте микрофон системной клавиатуры. Для работы без сети выберите офлайн-ввод.</p>'+
   (window.Native?.hasLocalVoice?.()?btn('launcher:dictate','Продиктовать на устройстве','outline'):'')+
   '<textarea id="signDraft" maxlength="180" rows="5" aria-label="Текст вывески"></textarea>'+
   (text.length>180?'<small>Текст ограничен 180 символами.</small>':'')+
   '<label>Предпросмотр<select id="draftProject">'+targets.map(x=>'<option value="'+x.id+'" '+(x===current?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>'+
   '<small>Просмотр локальный. Для отправки нужен отдельный запуск потока Pro в мастерской.</small>'+primary('launcher:show','Проверить на табло','right'));
  $('#signDraft').value=text.slice(0,180);
 }
 function away(){
  const exclude=new Set(fire().filter(p=>!ids().includes(p.id)).map(p=>new URL(p.base).origin));
  const eligible=p=>ids().includes(p.id)&&!exclude.has(new URL(p.base).origin)&&!(p.skipUntil>Date.now());
  const list=fire().filter(eligible);
  sheet('Перед уходом','<h3>Будут проверены</h3><p>'+list.map(p=>esc(p.name)).join(', ')+'</p><h3>Останутся без изменений</h3><p>'+
   (fire().filter(p=>!eligible(p)).map(p=>esc(p.name)).join(', ')||'Нет исключений')+'</p><small>Общие адреса с исключёнными комнатами пропускаются. Команда потребует подтверждения.</small>'+
   (list.length?primary('launcher:leave','Проверить состояние','right'):btn('launcher:options','Выбрать комнаты','outline')));
  const el=$('[data-action="launcher:leave"]');
  if(el)el.onclick=()=>Groups.leaving(list.map(p=>p.id));
 }
 function receive(payload){
  if($('.workshop-host')||$('#workshop-host'))return toast('Закройте мастерскую перед открытием следующего действия');
  if(payload.startsWith('text:'))return draft(payload.slice(5));
  if(payload.startsWith('find:')){
   const normalize=s=>s.trim().toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/\s+/g,' ');
   const name=normalize(payload.slice(5)),matches=fire().filter(p=>normalize(p.name)===name);
   if(matches.length===1)return receive('review:'+matches[0].id+':home');
   return sheet(matches.length?'Уточните комнату':'Комната не найдена',
    matches.map((p,i)=>pick('open:'+p.id,'home',p.name,(i+1)+' · '+(p.floor||'Без этажа')+' · '+p.base)).join('')+
    btn('nav:projects','К списку проектов','outline'));
  }
  const [,id,op]=payload.split(':'),p=get(id);
  if(!p)return Spaces.unavailable(id);
  if(op==='away')return away();
  if(/^routine-[a-f0-9]{24}$/.test(op)){
   const s=p.programs?.find(item=>item.id===op.slice(8));
   if(!s)return sheet('Сценарий недоступен','<p>Запись удалена или перенесена в другой проект.</p>'+btn('nav:projects','Выбрать другой проект','outline'));
   sheet('Открыть сценарий?','<p>'+esc(p.name)+' · '+esc(s.name)+'</p><p>Метка открывает редактор и не запускает действия. Проверьте шаги перед выполнением.</p>'+
    primary('launcher:program','Открыть и проверить','right'));
   $('[data-action="launcher:program"]').onclick=()=>{loadProject(p);Routines.act('edit',s.id)};
   return;
  }
  const label=({home:'Пульт',power:'Переключить свет',settings:'Настройки',ir:'ИК-пульты',workshop:'Мастерская',extend:'Продлить сон на 10 минут',sleep:'Таймер сна',fx:'Выбор эффекта',on:'Включить',off:'Выключить'})[op]||
   (/^bri\d{1,3}$/.test(op)?'Яркость '+Number(op.slice(3))+'%':/^shade[0-9a-f]{6}$/.test(op)?'Цвет #'+op.slice(5):'');
  if(!label)return;
  sheet('Открыть «'+p.name+'»?','<p>'+esc(label)+'</p><small>Сначала откроем пульт и проверим данные. Для изменения света потребуется отдельное нажатие.</small>'+primary('launcher:read','Открыть','right'));
  $('[data-action="launcher:read"]').onclick=async()=>{
   loadProject(p);
   if(op==='settings')return nav('settings');
   if(['home','ir','workshop'].includes(op)){if(op!=='home')act(op);return}
   const rev=revision;
   sheet('Проверка состояния','<p id="launcherWaiting">Ожидаем ответ.</p>');
   const wait=$('#launcherWaiting');
   while(wait.isConnected&&rev===revision&&busy)await new Promise(resolve=>setTimeout(resolve,80));
   if(!wait.isConnected||rev!==revision)return;
   if(!connected)return sheet('Нет ответа',btn('cfg:'+p.id,'Проверить подключение','outline'));
   if(['sleep','fx'].includes(op))return choose(widget(op));
   if(op==='power'&&typeof data.on!=='boolean')
    return sheet('Не удалось проверить свет',btn('cfg:'+p.id,'Проверить подключение','outline'));
   const color=op.startsWith('shade');
   if(color&&(!data.on||!('color' in data)))return sheet('Цвет недоступен','<p>Нужна включённая FireLamp Pro со Studio.</p>');
   if(op==='extend'&&(!data.sleep||data.sleep>1430))return sheet('Продлить нельзя','<p>Нужен активный таймер до 1430 минут.</p>'+btn('launcher:timer','Выбрать время','outline'));
   const key=color?'color':op==='extend'?'sleep':op.startsWith('bri')?'bri':'on';
   const value=color?'#'+op.slice(5):key==='sleep'?data.sleep+10:key==='bri'?Math.round(Number(op.slice(3))*255/100):op==='power'?!data.on:op==='on';
   const command=op==='power'?(value?'Включить':'Выключить'):label;
   sheet(p.name,'<p>'+esc(command)+(key==='sleep'?' · новое время '+value+' мин':'')+'</p>'+primary('launcher:apply','Подтвердить','check'));
   $('[data-action="launcher:apply"]').onclick=()=>{if(rev===revision&&p===current)send(key,value)};
  };
 }
 function access(){
  if(!connected||current.kind==='legacy')return sheet('Один переключатель','<p>Откройте подключённую FireLamp или демопульт.</p>'+btn('nav:home','К пульту','outline'));
  const p=current,stamp=revision;
  const list=[
   ['on',!data.on,data.on?'Выключить':'Включить'],
   ...[10,40,80].map(v=>['bri',Math.round(255*v/100),'Яркость '+v+'%']),
   ['sleep',15,'Сон через 15 минут'],['sleep',0,'Отменить сон']
  ];
  sheet('Один переключатель','<p>Включите автосканирование в Android Switch Access. Выберите действие и подтвердите тем же переключателем.</p>'+
   list.map(([,,label],i)=>btn('local:'+i,label,'outline')).join(''));
  overlay.querySelectorAll('[data-action^="local:"]').forEach((b,i)=>b.onclick=()=>{
   const [key,value,label]=list[i];
   sheet(p.name,'<p>'+label+'</p>'+primary('local','Подтвердить','check')+btn('launcher:access','Другая команда','outline'));
   $('[data-action="local"]').onclick=async()=>{
    if(current!==p||stamp!==revision||busy||!connected)return;
    send(key,value);
    if(!overlay.hidden||document.getElementById('delayBox'))return;
    if(busy){
     sheet('Один переключатель','<p id="switchWait">Проверяем изменение…</p>');
     const el=$('#switchWait');
     while(busy&&el.isConnected&&stamp===revision)await new Promise(resolve=>setTimeout(resolve,100));
     if(!el.isConnected)return;
    }
    if(current===p&&stamp===revision)access();
   };
  });
 }
 function session(){
  const list=fire();
  sheet('Временная панель','<p>До 30 минут в шторке. На экране блокировки виден только статус в момент закрепления. Нажатия требуют подтверждения в приложении.</p>'+
   '<small>Используются первая и последняя сохранённые ступени яркости. При запрете уведомлений эта функция недоступна.</small>'+
   list.map(p=>pick('launcher:notify:'+p.id,'sun',p.name,'Закрепить панель')).join('')+
   btn('launcher:endPanel','Завершить сеанс','outline'));
 }
 let voiceToken='';
 function stopVoice(){
  if(!voiceToken)return;
  voiceToken='';window.Native?.voiceInput?.('');
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVoice()});
 function voice(find){
  if(find)sheet('Назовите комнату','<p>Распознавание на телефоне. Никаких команд лампе до выбора пульта.</p>'+btn('launcher:listen','Начать','outline'));
  const button=$(find?'[data-action="launcher:listen"]':'[data-action="launcher:dictate"]');
  const listen=()=>{
   if(!button?.isConnected)return;
   if(voiceToken){stopVoice();button.textContent='Повторить диктовку';return}
   const token=voiceToken=uid();
   window.voiceDone=(id,ok,value)=>{
    if(token!==id||voiceToken!==id||!button.isConnected)return;
    voiceToken='';button.textContent='Повторить диктовку';
    if(!ok)return toast(value);
    if(find)return receive('find:'+value);
    const input=$('#signDraft');
    input.value=[input.value.trim(),value].filter(Boolean).join(' ').slice(0,180);
    input.focus();
   };
   button.textContent='Слушаю… Остановить';
   window.Native?.voiceInput?.(token);
  };
  if(find)button.onclick=listen;else listen();
 }
 function handle(op,arg){
  if(op==='find'||op==='dictate')voice(op==='find');
  if(op==='panel')session();
  if(op==='notify'||op==='endPanel'){
   const p=get(arg),levels=p?.launcher?.levels||[10,40,80];
   const status=window.Native?.sessionPanel?.(p?.id||'',levels[0],levels[2]);
   if(!status)return toast('Проверьте доступ к уведомлениям в системе');
   close();
   if(status!==-1)toast(p?'Панель закреплена':'Сеанс завершён');
  }
  if(op==='access')access();
  if(op==='options')options(arg);
  if(op==='save'||op==='pin')configure(arg);
  if(op==='timer')choose(widget('sleep'));
  if(op==='text')draft('');
  if(op==='show'){
   const p=db.projects.find(x=>x.id===$('#draftProject').value&&x.kind!=='legacy');
   const text=$('#signDraft').value.trim().replace(/[\r\n]+/g,' ');
   if(!text||!p)return toast('Введите текст и выберите пульт');
   close();openWorkshop(p,panelRequest,text);
  }
 }
 return {act:handle,receive,recent,stopVoice};
})();

// Keep the active workspace in the original storage schema for compatibility.
const Spaces=(()=>{
 const homes=()=>db.archives||[];
 const groups=()=>db.roomSets||[];
 const lamps=()=>db.projects.filter(p=>p.kind==='fire');
 const title=()=>db.spaceName||'Основной';
 const archived=id=>homes().find(d=>d.projects.some(p=>p.kind!=='demo'&&p.id===id));
 const get=id=>groups().find(g=>g.id===id);
 const room=id=>lamps().find(p=>p.id===id);
 function unavailable(id){
  const home=archived(id);
  sheet('Проект недоступен',home?'<p>Пульт относится к другому дому. Проверьте сеть перед переключением.</p>'+
   pick('space:confirm:'+home.spaceId,'home',home.spaceName,'Перейти в пространство'):
   '<p>Ссылка неверна или проект удалён.</p>'+btn('nav:projects','Выбрать другой проект','outline'));
 }
 function list(){
  sheet('Мои дома','<p>Один дом активен. Доступны только его проекты, сценарии, группы и план. У каждого подключения свой ключ в Android.</p>'+
   '<h3>Сейчас · '+esc(title())+'</h3>'+input('spaceTitle','Имя дома',title())+btn('space:rename','Переименовать','outline')+
   homes().map(h=>pick('space:confirm:'+h.spaceId,'home',h.spaceName,'Проектов · '+(h.projects.length-1))).join('')+
   '<h3>Другой дом</h3>'+input('newSpace','Название','')+primary('space:new','Создать пространство'));
 }
 function unique(value,rename=false){
  const normalized=s=>s.trim().toLowerCase();
  return value.trim()&&(rename||normalized(title())!==normalized(value))&&!homes().some(h=>normalized(h.spaceName)===normalized(value));
 }
 function confirm(home){
  sheet('Перейти в «'+home.spaceName+'»?','<p>Убедитесь, что телефон подключён к нужной Wi-Fi сети. Одинаковые IP могут принадлежать разным лампам.</p>'+
   '<p>Откроется список проектов без запросов к устройствам. При выборе пульта начнётся обычное чтение состояния.</p>'+
   (tileId()?'<strong>Текущая привязка плитки Android будет отключена.</strong>':'')+
   primary('space:enter','Переключить дом','right')+btn('space:list','Отмена','outline'));
  $('[data-action="space:enter"]').onclick=()=>{
   if(busy||calls.size||Routines.hasCapture())return toast('Завершите запись и дождитесь окончания запросов');
   if(tileId()&&!setTile(null))return;
   const previous=db;
   const {archives,...archive}=db;
   archive.spaceName=title();archive.spaceId=db.spaceId||'main';
   const next={...home,archives:[...homes().filter(h=>h.spaceId!==home.spaceId),archive],active:'demo'};
   db=next;
   if(!save()){db=previous;return}
   Routines.clearWorkspace();historyRows.length=0;
   window.Native?.sessionPanel?.('',0,0);window.Native?.stopScreenLight?.();
   window.Native?.scopeWidgets?.(JSON.stringify(lamps().map(p=>p.id)));
   clearTimeout(timerId);expires=0;
   const demo=db.projects.find(p=>p.kind==='demo');
   demoState={...initial,...demo.demo};
   loadProject(demo);nav('projects');
  };
 }
 function favorites(){
  return groups().filter(g=>g.favorite).map(g=>pick('space:view:'+g.id,'projects',g.name,'Группа дома · '+title())).join('');
 }
 function sets(){
  sheet('Мои группы',groups().map(g=>pick('space:view:'+g.id,'projects',g.name,'Комнат · '+g.rooms.filter(room).length)).join('')+
   (lamps().length?primary('space:create','Собрать группу'):pick('make:fire','plus','Подключить FireLamp')));
 }
 function edit(g){
  sheet('Настройка группы',input('setName','Название',g?.name||'')+
   '<label class="check"><input type="checkbox" id="favoriteSet" '+(g?.favorite?'checked':'')+'> Ярлык на пульте этого дома</label>'+
   lamps().map(p=>'<div class="panel"><label class="check"><input type="checkbox" data-member="'+p.id+'" '+(g?.rooms.includes(p.id)?'checked':'')+'> '+esc(p.name)+'</label>'+
    (p.programs||[]).map(s=>'<label class="check"><input type="checkbox" data-setprogram="'+p.id+'/'+s.id+'" '+(g?.links?.includes(p.id+'/'+s.id)?'checked':'')+'> Сценарий · '+esc(s.name)+'</label>').join('')+'</div>').join('')+
   '<small>Закрепите нужные сценарии для быстрого перехода к редактору. Они не запускаются автоматически.</small>'+primary('space:save','Сохранить','check'));
  $('[data-action="space:save"]').onclick=()=>{
   const name=$('#setName').value.trim();
   if(!name)return invalid('setName','Введите имя группы');
   const rooms=Array.from(overlay.querySelectorAll('[data-member]:checked'),el=>el.dataset.member);
   if(!rooms.length)return toast('Отметьте комнаты');
   const links=Array.from(overlay.querySelectorAll('[data-setprogram]:checked'),el=>el.dataset.setprogram);
   if(links.some(v=>!rooms.includes(v.split('/')[0])))return toast('Добавьте комнату отмеченного сценария');
   const next={name,rooms,links,favorite:$('#favoriteSet').checked,id:g?.id||uid()};
   db.roomSets=[...groups().filter(prev=>prev!==g),next];save();view(next);
  };
 }
 function view(g,remove=false){
  const programs=g.links.map(key=>{
   const [id,program]=key.split('/'),p=room(id);
   const s=p?.programs?.find(item=>item.id===program);
   return s?pick('space:program:'+key,'edit',s.name,'Открыть редактор · '+p.name):'<small>Сценарий или комната удалены</small>';
  }).join('');
  sheet(remove?'Удалить «'+g.name+'»?':g.name,
   '<p>'+g.rooms.map(id=>esc(room(id)?.name||'Удалённая комната')).join(' · ')+'</p>'+
   (remove?'<p>Исчезнут состав группы'+(g.favorite?' и её ярлык на пульте':'')+'. Комнаты и сценарии сохранятся. Привязки ниже будут сняты.</p>':'')+
   (programs?'<h3>Связанные сценарии</h3>'+programs:'<p>Связанных сценариев нет.</p>')+
   (remove?btn('space:erase:'+g.id,'Удалить группу','outline red')+btn('space:view:'+g.id,'Отмена','outline'):
   primary('space:use:'+g.id,'К общему управлению','right')+btn('space:edit:'+g.id,'Изменить','outline')+btn('space:remove:'+g.id,'Удалить группу','link')));
 }
 function act(op,id){
  const g=get(id);
  switch(op){
   case 'list':list();break;
   case 'new':{
    const name=$('#newSpace').value.trim();
    if(!unique(name))return invalid('newSpace','Укажите новое название');
    confirm({...defaults(),spaceName:name,spaceId:uid()});break;
   }
   case 'rename':{
    const name=$('#spaceTitle').value.trim();
    if(!unique(name,true))return invalid('spaceTitle','Укажите уникальное имя');
    db.spaceName=name;save();render();list();break;
   }
   case 'confirm':confirm(homes().find(h=>h.spaceId===id));break;
   case 'sets':sets();break;
   case 'create':edit();break;
   case 'edit':if(g)edit(g);break;
   case 'view':case 'remove':if(g)view(g,op==='remove');break;
   case 'erase':db.roomSets=groups().filter(x=>x!==g);save();render();sets();break;
   case 'use':if(g)Groups.preset(g.rooms);break;
   case 'program':{
    const [roomId,program]=id.split('/'),p=room(roomId);
    if(p?.programs?.some(s=>s.id===program)){loadProject(p);Routines.act('edit',program)}
    break;
   }
  }
 }
 return {favorites,act,archived,unavailable};
})();
