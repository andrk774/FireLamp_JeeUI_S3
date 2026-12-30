'use strict';
window.Handsets=(()=>{
 const labels='Нет|Питание|Включить|Выключить|Яркость +|Яркость −|Следующий эффект|Предыдущий эффект|Случайный эффект|Демо|Сон 30 мин|Часы|Красный|Зелёный|Синий|Белый|Тёплый белый|Оранжевый|Жёлтый|Мята|Бирюзовый|Голубой|Фиолетовый|Розовый|R +|R −|G +|G −|B +|B −|Гирлянда|Огонь|Светомузыка|Ступени вверх|Ступени вниз|Закат|Цвет датчика|Завершить шоу|Радио|Станция назад|Станция вперёд|Звук −|Звук +'.split('|');
 const protocols=['','NEC','RC5','Samsung','Sony12','Sony15','Sony20','LG','Panasonic','RC6'];
 const grids={
  17:'1 2 3 4 5 6 7 8 9 * 0 # _ ▲ _ ◀ OK ▶ _ ▼ _',
  24:'☀+ ☀− OFF ON R G B W ● ● ● Flash ● ● ● Strobe ● ● ● Fade ● ● ● Smooth',
  44:'☀+ ☀− ⏯ ⏻ R G B W ● ● ● ● ● ● ● ● ● ● ● ● ● ● ● ● R+ G+ B+ Fast R− G− B− Slow DIY1 DIY2 DIY3 Auto DIY4 DIY5 DIY6 Flash Jump3 Jump7 Fade3 Fade7'
 };
 const colors='ff6767 69e995 70aaff ffffff ff894e 34e5b9 818aff ffe4ec ffac56 41ddea b486ff ffd9e4 ffd959 51caff ce89fc d3f7ff e2f34a 75b7ff ff7dc0 bfeeff'.split(' ');
 const actions='none|pwrtoggle|pwron|pwroff|brtup|brtdown|next|prev|rnd|demo|sleep30|clock|red|green|blue|white|warm|orange|yellow|mint|cyan|sky|violet|pink|redUp|redDown|greenUp|greenDown|blueUp|blueDown|garland|flame|music|stairsUp|stairsDown|sunset|ambient|endShow|radioToggle|radioPrev|radioNext|radioDown|radioUp'.split('|');
 function portable(d){
  const copy=validate(d);
  return {...copy,format:'FireLamp.IR/2',keys:copy.keys.map(([i,p,h,...a])=>[i,protocols[p],h,...a.map(n=>actions[n])])};
 }
 function decode(input){
  const d=JSON.parse(input);
  if(d?.format==='FireLamp.IR/2'){
   d.keys=d.keys.map(([i,p,h,...a])=>[i,protocols.indexOf(p),h,...a.map(name=>{
    const n=actions.indexOf(name);
    if(n<0)throw Error('Нет действия «'+String(name).slice(0,60)+'» для кнопки '+(i%44+1));
    return n;
   })]);
  }else if(d?.format!==undefined)throw Error('Неизвестная версия копии');
  return validate(d);
 }
 function validate(d){
  const ids=new Set(),codes=new Set();
  if(!Array.isArray(d.layout)||d.layout.length!==3||!d.layout.every(n=>[17,24,44].includes(n))||
    !Array.isArray(d.keys)||d.keys.length>132)throw Error('Проверьте формат профиля');
  for(const row of d.keys){
   if(!Array.isArray(row)||row.length!==12)throw Error('Неверная запись кнопки');
   const [id,p,h,...steps]=row;
   if(!Number.isInteger(id)||id<0||id>=132||id%44>=d.layout[Math.floor(id/44)]||
     !Number.isInteger(p)||!protocols[p]||typeof h!=='string'||!/^[a-f0-9]{1,12}$/i.test(h)||
     steps.some((v,i)=>!Number.isInteger(v)||!labels[v]||(i%3&&v&&!steps[i-1])))throw Error('Проверьте код и порядок действий');
   const key=p+':'+parseInt(h,16);
   if(ids.has(id)||codes.has(key))throw Error('Код уже назначен. Сначала удалите старую привязку.');
   ids.add(id);codes.add(key);
  }
  const {enabled=511,knownOnly=false}=d;
  if(!Number.isInteger(enabled)||enabled<0||enabled>511||typeof knownOnly!=='boolean')throw Error('Проверьте фильтры ИК');
  return {layout:d.layout,keys:d.keys,enabled,knownOnly};
 }
 function mount(host,{io,exit,key:device=location.host}){
  const root=host.attachShadow({mode:'open'}),$=id=>root.getElementById(id);
  root.innerHTML=`<style>
  *{box-sizing:border-box}section{color:#f1f6ff;font:15px/1.45 system-ui;max-width:710px;margin:auto;padding:18px 14px 48px}
  header,nav,.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{justify-content:space-between}
  h2,h3{margin:8px 0}p,small{color:#adbed6}article{background:#162234;border:1px solid #2a3a52;border-radius:22px;padding:14px;margin-top:12px}
  button,select,textarea{font:inherit;color:inherit;background:#253651;border:0;padding:10px;border-radius:13px;min-height:44px;min-width:0;cursor:pointer}
  button:disabled{opacity:.55}nav>*{flex:1}.accent{background:#72ead1;color:#082122;font-weight:700}
  #grid{display:grid;gap:7px;padding:14px;border-radius:28px;background:#090f19;max-width:340px;margin:14px auto}
  #grid button{padding:2px;font-weight:700;position:relative;font-size:14px}
  #grid .picked{outline:3px solid #76f3e1;outline-offset:1px}
  .bound:after{content:'✓';position:absolute;top:-4px;right:-2px;background:#143f41;color:#9fffe9;font:12px system-ui;border-radius:8px;padding:0 3px}
  #live,#binding{font:14px monospace;color:#8ce9df;overflow-wrap:anywhere}#msg{color:#ffda98;position:sticky;bottom:6px;background:#132036;padding:9px;border-radius:10px;z-index:2}
  #steps{display:grid;gap:6px;margin:10px 0}textarea{width:100%;height:110px;font:13px monospace}summary{cursor:pointer;padding:12px 0}
  @media(min-width:610px){.split{display:grid;grid-template-columns:1fr 1fr;gap:12px}}
  input{background:#253651;color:inherit;padding:10px;border:none;min-height:44px;border-radius:12px;font:inherit}
  input[type=checkbox]{min-height:auto;accent-color:#74efcd}input,select,button,progress{max-width:100%}
  .row{margin:8px 0}details{border-bottom:1px solid #2a3a52;padding:6px;overflow-wrap:anywhere}
  #steps,article,.split>*{min-width:0}#progress,#holdMs,#timer,#legend,#fallback{color:#87ebcc}
  #grid .skipped{opacity:.5}#grid .signal{box-shadow:0 0 12px 5px #63ffb6;z-index:1}
  #grid .draft:after{content:'◇';background:#ffdb94;color:#182433}
  #scores{display:grid;grid-template-columns:repeat(5,1fr);gap:3px}
  #scores span{padding:6px;background:#1d3c4d;text-align:center;border-radius:10px}
  #timer{margin:6px 0}progress{accent-color:#79eece;width:114px}
  #timeline,#previewOut{padding-left:5px;overflow-wrap:anywhere}
  [hidden]{display:none!important}
  #grid .learning:before{content:'';position:absolute;inset:-5px;border-radius:17px;padding:4px;pointer-events:none;
    background:conic-gradient(#75f3d8 var(--sweep),#324053 0);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
  #grid .learning{outline:0}#families label{padding:5px;background:#253651;border-radius:10px}
  #mergeList label{display:block;padding:7px 0}#mergeList select{display:block}
  #irCoach{background:linear-gradient(130deg,#193533,#152538);border:1px solid #2a514a;border-radius:20px;padding:14px;margin:14px 0}
  #irCoach button,#irCoach select{width:100%;margin-top:8px}
  #irCoach label{display:block;margin-top:12px}
  #irCoachState{color:#94f5da;min-height:24px;overflow-wrap:anywhere;margin:10px 0}
  #irCoachStart{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0!important;background:transparent;color:#94f5da;padding:0;font-weight:650}
  #irCoachStart:after{content:'＋';font-size:22px}
  #irCoachStart[aria-expanded=true]:after{content:'−'}
  </style><section><header><h2>ИК-пульты</h2><button id="back">Закрыть</button></header>
  <p id="live">Подключение…</p>
  <nav><select aria-label="Пульт" id="remote"><option>Пульт 1</option><option>Пульт 2</option><option>Пульт 3</option></select>
  <select aria-label="Раскладка" id="layout"><option value="17">HX1838 · 17</option><option value="24">RGB · 24</option><option value="44">RGB · 44</option></select></nav>
  <div id="irCoach"><button aria-controls="irCoachBox" aria-expanded="false" id="irCoachStart">Настроить первую кнопку</button>
  <div id="irCoachBox" hidden>
   <small>Выберите пульт и его размер выше. Для HX1838 обычно подходит раскладка на 17 кнопок. У разных пультов коды различаются.</small>
   <label>1 · Кнопка на схеме<select id="irCoachKey"></select></label>
   <p id="irCoachState" role="status"></p>
   <button id="irCoachLearn" class="accent">2 · Принять сигнал дважды</button>
   <button id="irCoachStop" hidden>Отменить приём</button>
   <label>3 · Короткое нажатие<select id="irCoachAction"></select></label>
   <small id="irCoachNote"></small>
   <button id="irCoachSave">4 · Сохранить все изменения</button>
  </div></div>
  <div class="row"><button id="batch">Обучить по порядку</button><label><input type="checkbox" id="verify"> Проверять дважды</label></div>
  <div class="row"><span id="progress"></span><button id="undo">Отменить правку</button></div>
  <div class="split"><div id="grid"></div><article id="edit">
  <h3 id="title"></h3><p id="binding"></p>
  <div class="row"><button id="learn" class="accent">Обучить</button><button id="clear">Удалить</button><button id="skip">Пропустить</button></div>
  <div id="timer"><progress id="bar" max="15"></progress> <span id="seconds"></span> <button id="cancel">Отменить</button></div><small id="fallback"></small>
  <p>Выберите жест и задайте до трёх действий по порядку.</p>
  <select id="gesture" aria-label="Жест"><option>Короткое</option><option>Двойное</option><option>Удержание</option></select>
  <div id="steps"></div>
  <div class="row"><button id="copy">Копировать жест</button><button id="paste">Вставить</button></div>
  <p id="timeline"></p><div class="row"><button id="preview">Без лампы</button><label><input type="checkbox" checked id="virtualOn"> Свет включён</label></div><p id="previewOut"></p><button class="accent" id="save">Сохранить все пульты</button>
  </article></div><div role="status" id="msg">Выберите кнопку</div>
  <details><summary>Перенос настроек · JSON</summary><small>Экспортируйте настройки и скопируйте текст. Для замены всех трёх пультов вставьте JSON, импортируйте и сохраните.</small>
  <textarea aria-label="Профили JSON" id="json"></textarea><div class="row"><button id="export">Экспорт</button><button id="import">Импорт</button><button id="portable">Экспорт по именам</button></div>
  <small>Или выберите один пульт из JSON для замены текущего</small>
  <div class="row"><select id="preset" aria-label="Источник"><option>Из 1</option><option>Из 2</option><option>Из 3</option></select><button id="transfer">Заменить текущий</button></div></details>
  <details><summary>Слияние и история пультов</summary>
  <p>Вставьте JSON в «Перенос настроек» и выберите номер источника. Сравнение не меняет назначения. На каждом конфликте выберите, какую кнопку оставить. Для изменения размера сначала смените раскладку.</p>
  <button id="compare">Сравнить с выбранным пультом</button><div id="mergeList"></div>
  <button id="combine" hidden>Принять решения</button>
  <p>До пяти последних сохранений для этого проекта на устройстве. Восстановление создаёт черновик.</p>
  <div class="row"><select id="snapshots" aria-label="История настроек"></select><button id="recall">Вернуть копию</button><button id="forget">Очистить историю</button></div></details>
  <details><summary>Фильтры приёмника</summary>
  <p>Оставьте включёнными нужные протоколы. Обучение принимает и отключённые семейства. Фильтр начинает действовать после сохранения на Pro с панелью 11.</p>
  <div class="row" id="families"></div>
  <label><input type="checkbox" id="known"> Только адреса из обученных профилей Pro</label><p id="filterInfo"></p>
  <button id="unfilter">Разрешить все</button></details>
  <details><summary>Редактор раскладки и подписи</summary>
  <p>Для уменьшения пульта перенесите назначения с лишних кнопок на свободные места. Занятые места поменяются местами вместе с кодом.</p>
  <div class="row"><select id="moveTarget" aria-label="Номер кнопки"></select><button id="move">Перенести</button></div>
  <p>Поменять все действия местами, сохранив коды обеих кнопок</p>
  <div class="row"><select id="to" aria-label="Вторая кнопка"></select><button id="swap">Обменять</button></div>
  <p>Заменить короткие действия для уже обученных кнопок HX1838</p>
  <div class="row"><select id="tasks" aria-label="Сценарий"><option>Чтение</option><option>Сон</option><option>Игры</option></select><button id="apply">Применить</button></div>
  <h3>Короткие нажатия</h3><div id="legend" class="row"></div>
  </details>
  <details><summary>Приём сигнала и проверка кнопок</summary>
  <p>Во время проверки лампа выполняет сохранённые команды. Для замера выберите одну кнопку и нажимайте её по сигналу. Если за две секунды сигнала нет, отметьте пропуск.</p>
  <div class="row"><button id="quiz">Все вразброс</button>
  <select id="distance" aria-label="Расстояние до приёмника"><option>1 м</option><option>2 м</option><option>3 м</option></select>
  <select id="angle" aria-label="Угол к приёмнику"></select><button id="bench">10 проб</button></div>
  <p id="quizStatus" aria-live="polite"></p><div class="row"><button id="miss">Нет сигнала</button><button id="quit">Завершить</button></div>
  <div id="scores"></div>
  <p id="gap"></p><label>Удержание <progress id="hold" max="480" value="0"></progress> <span id="holdMs"></span></label>
  <p id="stats"></p>
  <div class="row"><button id="noiseA">До рассеивателя</button><button id="noiseB">После</button><button id="noiseEnd">Закончить замер</button></div>
  <small>Для сравнения нажмите одну и ту же кнопку 10 раз на одинаковом расстоянии в каждом замере. Доля показывает успешно разобранные кадры среди принятых.</small>
  <p id="before"></p><p id="after"></p><h3>Без назначений за сеанс</h3><output id="unknown"></output>
  <p><button id="trace">Получить импульсы в мкс</button></p><textarea id="raw" aria-label="Импульсы JSON" readonly></textarea>
  <p>NEC · разворот всех 32 бит между MSB и LSB</p>
  <div class="row"><input id="hex" maxlength="8" placeholder="BA45FF00" aria-label="Код HEX"><button id="reverse">Развернуть</button></div>
  </details>
  <details><summary>Мой пульт и батарейка</summary>
  <p>Заметки хранятся только на этом устройстве.</p>
  <div class="row"><input id="name" maxlength="25" placeholder="Название пульта" aria-label="Название пульта">
  <select id="room" aria-label="Комната"><option value="">Без значка</option><option>🛋️</option><option>🛏️</option><option>🍽️</option><option>💻</option></select>
  <input id="cell" placeholder="Тип батарейки" maxlength="20" aria-label="Батарейка"><label>Дата замены <input id="changed" type="date"></label><button id="note">Запомнить</button></div>
  <h3>Фото</h3><p>Выберите кнопку на сетке и коснитесь её на снимке. Разметка доступна до закрытия редактора. Фото остаётся у вас.</p>
  <input type="file" accept="image/png,image/jpeg" id="file" aria-label="Фото пульта">
  <div class="row"><button id="markExport">Показать разметку</button><button id="markImport">Применить точки</button></div>
  <textarea id="mapData" aria-label="Координаты кнопок" placeholder="Разметка в процентах без фотографии и кодов"></textarea>
  <div style="position:relative;margin:20px auto;max-width:380px"><img alt="Мой пульт" id="image" hidden style="width:100%;vertical-align:top"><div id="markers"></div></div>
  </details>

  <details><summary>Подключение HX1838</summary>При выключенном питании соедините − с GND, + с 3,3 В (для совместимого модуля), S со свободным GPIO, например GPIO 7 на S3. Проверьте обозначения на своей плате. Включите ИК-пульт в модулях лампы, задайте этот GPIO, отключите «Только RC5». Для обучения нажмите кнопку один раз.</details></section>`;
  let config=validate({layout:[17,24,44],keys:[]}),r=0,k=0,version=0,pending=null,closed=false,ready=!io,busy=false;
  const say=t=>{
   $('msg').textContent=t;
   if(!$('irCoachBox').hidden)$('irCoachState').textContent=t;
  }, id=()=>r*44+k, currentRow=()=>config.keys.find(x=>x[0]===id());
  const savedKey='firelamp-ir-'+(io?device:'demo');
  let saved='',legacy=[],skip=new Set(),backup=null,copy=null,lastPress=null,lastSeen=0;
  let previous=new Map(),active=null,quiz=[],missed=[],profile={},meta,shots=new Map();
  try{profile=JSON.parse(localStorage.getItem(savedKey)||'{}')||{}}catch{}
  const here=i=>Math.floor(i/44)===r;
  const forRemote=()=>config.keys.filter(row=>here(row[0]));
  const offset=()=>3+3*$('gesture').selectedIndex;
  const code=(p,h)=>p+'/'+parseInt(h,16);
  const keyName=i=>grids[config.layout[Math.floor(i/44)]].split(' ').filter(x=>x!=='_')[i%44];
  const targetName=i=>'№ '+(i%44+1)+' · '+keyName(i);
  function localInfo(){
   for(let i=0;i<3;++i)$('remote').options[i].text=[profile[i]?.room,profile[i]?.name||'Пульт '+(i+1)].filter(Boolean).join(' ');
   meta=profile[r]||{};
   for(const a of ['name','cell','changed','room'])$(a).value=meta[a]||'';
  }
  function edit(fn){
   if(!ready||pending||busy)return;
   try{
    const old=JSON.stringify(config);
    const next=validate(fn(JSON.parse(old)));
    backup=old;config=next;draw();say('Проверьте изменения и сохраните');
   }catch(e){say(e.message)}
  }
  function snapshot(){
   saved=JSON.stringify(config);previous=new Map(config.keys.map(x=>[x[0],x.join()]));
  }
  const archiveKey=savedKey+'-versions';
  function versions(){
   try{
    const history=JSON.parse(localStorage.getItem(archiveKey));
    return Array.isArray(history)?history.slice(0,5):[];
   }catch{return []}
  }
  function refreshHistory(){
   const list=versions();
   $('snapshots').replaceChildren(...list.map((s,i)=>new Option((i+1)+' · '+new Date(s?.at).toLocaleString('ru-RU'),i)));
   $('recall').disabled=$('forget').disabled=!list.length;
  }
  function remember(){
   const history=versions(),body=JSON.stringify(portable(config));
   if(history[0]?.body!==body)history.unshift({at:Date.now(),body});
   localStorage.setItem(archiveKey,JSON.stringify(history.slice(0,5)));refreshHistory();
  }
  $('forget').onclick=()=>{localStorage.removeItem(archiveKey);refreshHistory()};
  $('recall').onclick=()=>edit(()=>{
   const d=decode(versions()[$('snapshots').selectedIndex].body);k=0;skip.clear();return d;
  });
  refreshHistory();
  let comparison=null;
  $('compare').onclick=()=>{
   $('mergeList').replaceChildren();$('combine').hidden=true;
   try{
    const foreign=decode($('json').value),src=$('preset').selectedIndex;
    const rows=foreign.keys.filter(x=>Math.floor(x[0]/44)===src);
    if(!rows.length)throw Error('В исходном пульте нет кнопок');
    const choices=[];
    for(const [pos,...tail] of rows){
     const dest=r*44+pos%44,row=[dest,...tail];
     const existing=config.keys.find(x=>x[0]===dest);
     if(existing?.join()===row.join())continue;
     const dup=config.keys.find(x=>x[0]!==dest&&code(x[1],x[2])===code(row[1],row[2]));
     const el=document.createElement('label'),select=document.createElement('select');
     const title=x=>x?protocols[x[1]]+' '+x[2]+' · '+x.slice(3).filter(Boolean).map(a=>labels[a]).join(', '):'нет';
     el.textContent='№ '+(pos%44+1)+' · '+title(existing)+' → '+title(row);
     if(dup)el.textContent+=' · код занят на пульте '+(Math.floor(dup[0]/44)+1)+', № '+(dup[0]%44+1);
     select.add(new Option('Выберите действие',''));select.add(new Option('Оставить своё','keep'));
     if(pos%44<config.layout[r])select.add(new Option('Взять из копии','take'));
     else el.textContent+=' · вне раскладки';
     el.append(select);$('mergeList').append(el);choices.push({row,select});
    }
    if(!choices.length)throw Error('Все назначения совпадают');
    comparison={choices,remote:r,before:JSON.stringify(config)};$('combine').hidden=false;
   }catch(e){say(e.message)}
  };
  $('combine').onclick=()=>edit(d=>{
   if(!comparison||r!==comparison.remote||JSON.stringify(d)!==comparison.before)throw Error('Пульт изменился. Сравните заново.');
   for(const {row,select} of comparison.choices){
    if(!select.value)throw Error('Выберите решение для каждой кнопки');
    if(select.value==='take')d.keys=d.keys.filter(x=>x[0]!==row[0]).concat([row]);
   }
   validate(d);
   $('mergeList').replaceChildren();$('combine').hidden=true;comparison=null;
   return d;
  });
  for(let n=1;n<protocols.length;n++){
   const label=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.id='allow'+n;box.onchange=()=>edit(d=>{d.enabled^=1<<(n-1);return d});
   label.append(box,protocols[n]);$('families').append(label);
  }
  $('known').onchange=()=>edit(d=>{d.knownOnly=$('known').checked;return d});
  $('unfilter').onclick=()=>edit(d=>({...d,knownOnly:false,enabled:511}));
  function indicator(){
   const key=root.querySelector('#grid .picked');
   if(!pending){
    key?.classList.remove('learning');$('timer').hidden=true;return;
   }
   const left=Math.max(0,pending.end-Date.now());
   if(key){
    key.classList.toggle('learning',left>0);
    key.style.setProperty('--sweep',Math.min(100,left/150)+'%');
   }
   const seconds=Math.max(0,Math.ceil((pending.end-Date.now())/1000));
   $('timer').hidden=false;$('seconds').textContent=seconds+' с';
   $('bar').value=seconds;
  }
  function showCurrent(){
   root.querySelectorAll('#grid button').forEach((b,i)=>b.classList.toggle('signal',r*44+i===active));
  }
  function extras(){
   const row=currentRow(),blocked=!ready||!!pending||busy,others=forRemote().filter(x=>x!==row);
   indicator();showCurrent();scores();$('back').textContent='Закрыть';
   $('skip').textContent=skip.has(id())?'Вернуть кнопку':'Пропустить';
   for(const a of ['undo','skip','batch','verify','tasks','apply','paste','swap','copy','quiz','transfer','move','bench','moveTarget','to','preset'])$(a).disabled=blocked;
   for(let i=1;i<protocols.length;i++){
    const b=$('allow'+i);b.checked=!!(config.enabled&(1<<(i-1)));b.disabled=blocked;
   }
   $('known').checked=config.knownOnly;
   for(const name of ['known','unfilter','compare','combine'])$(name).disabled=blocked;
   $('recall').disabled=blocked||!$('snapshots').options.length;
   $('skip').disabled=blocked||!!row;
   $('undo').disabled=blocked||!backup;
   $('apply').disabled=blocked||config.layout[r]!==17||!forRemote().length;
   $('swap').disabled=blocked||!row||!others.length;
   $('copy').disabled=blocked||!row;
   $('paste').disabled=blocked||!row||!copy;
   $('move').disabled=blocked||!row;
   $('quiz').disabled=blocked||!io||!forRemote().length;
   $('bench').disabled=blocked||!io||!row;
   $('cancel').hidden=!pending;
   $('to').replaceChildren(...others.map(x=>new Option(targetName(x[0]),x[0])));
   $('moveTarget').replaceChildren(...Array.from({length:config.layout[r]},(_,i)=>new Option(targetName(r*44+i),r*44+i)));
   $('moveTarget').value=id();
   $('legend').replaceChildren();
   for(const x of forRemote().sort((a,b)=>a[0]-b[0])){
    const b=document.createElement('button');b.textContent=targetName(x[0])+' — '+labels[x[3]];
    b.onclick=()=>pick(x[0]%44);$('legend').append(b);
   }
   const count=Array.from({length:config.layout[r]},(_,i)=>r*44+i).filter(i=>!skip.has(i)&&!config.keys.some(x=>x[0]===i)).length;
   const dirty=saved&&JSON.stringify(config)!==saved;
   $('progress').textContent='Свободно '+count+' из '+config.layout[r]+(dirty?' · черновик ◇':'');
   const legacyCode=row?.[1]===1?parseInt(row[2],16):row?.[1]===2?0x52430000+parseInt(row[2],16):0;
   const old=legacy.find(x=>x[0]===legacyCode);
   $('fallback').textContent=old?'После удаления вернётся действие «'+old[1]+'»':'';
   const seq=row?.slice(offset(),offset()+3).filter(Boolean)||[];
   $('timeline').textContent=seq.map((a,i)=>200*i+' мс · '+labels[a]).join(' → ');
   if(seq.some((a,i)=>a>=12&&a<=36&&seq.indexOf(2)>i))$('timeline').textContent+=' · Сначала поставьте «Включить», затем цвет';
   $('preview').disabled=!seq.length;
   $('previewOut').textContent='';
   photoDraw();
  }
  function pick(i){
   if(pending||busy)return;
   k=i;draw();$('edit').scrollIntoView({block:'nearest'});
  }
  function nextFree(){
   for(let j=1;j<=config.layout[r];j++){
    let i=(j+k)%config.layout[r],pos=r*44+i;
    if(!skip.has(pos)&&!config.keys.some(x=>x[0]===pos)){k=i;return true}
   }
   return false;
  }
  $('skip').onclick=()=>{if(skip.has(id()))skip.delete(id());else{skip.add(id());nextFree()}draw()};
  $('undo').onclick=()=>{config=JSON.parse(backup);backup=null;k=0;skip.clear();draw();say('Отменено последнее групповое изменение')};
  $('copy').onclick=()=>{copy=currentRow().slice(offset(),offset()+3);draw();say('Выберите кнопку и жест для вставки')};
  $('paste').onclick=()=>edit(d=>{d.keys.find(x=>x[0]===id()).splice(offset(),3,...copy);return d});
  $('swap').onclick=()=>edit(d=>{
   const a=d.keys.find(x=>x[0]===id()),b=d.keys.find(x=>x[0]===+$('to').value);
   b.splice(3,9,...a.splice(3,9,...b.slice(3)));return d;
  });
  $('move').onclick=()=>edit(d=>{
   const dest=+$('moveTarget').value,a=d.keys.find(x=>x[0]===id()),b=d.keys.find(x=>x[0]===dest);
   if(b)b[0]=id();a[0]=dest;k=dest%44;skip.delete(dest);return d;
  });
  $('apply').onclick=()=>edit(d=>{
   const sets=[[16,15,18,19,21,23,11,10,35,3,2,37,4,7,1,6,5],
     [35,10,11,16,17,12,13,14,23,3,2,37,4,7,1,6,5],
     [30,31,32,33,34,35,12,13,14,9,8,37,4,7,1,6,5]];
   for(const x of d.keys)if(here(x[0]))x.splice(3,3,sets[$('tasks').selectedIndex][x[0]%44],0,0);
   return d;
  });
  $('transfer').onclick=()=>edit(d=>{
   const input=decode($('json').value),s=$('preset').selectedIndex;
   d.layout[r]=input.layout[s];
   d.keys=d.keys.filter(x=>!here(x[0])).concat(input.keys.filter(x=>Math.floor(x[0]/44)===s).map(x=>[x[0]%44+44*r,...x.slice(1)]));
   k=0;return d;
  });
  $('note').onclick=()=>{
   const next={...profile,[r]:{room:$('room').value,name:$('name').value.trim(),changed:$('changed').value,cell:$('cell').value}};
   try{localStorage.setItem(savedKey,JSON.stringify(next));profile=next;localInfo();say('Заметка сохранена на этом устройстве')}
   catch{say('Локальная память недоступна')}
  };
  $('preview').onclick=()=>{
   const seq=currentRow().slice(offset(),offset()+3).filter(Boolean);
   let power=$('virtualOn').checked,shade='#ffdcb2',br=70;
   const trace=seq.map(a=>{
    if(a===1)power=!power;else if(a===2||a===3)power=a===2;
    if(a===4||a===5)br+=a===4?5:-5;
    if(power&&a>=12&&a<=23)shade='#'+['ff2727','31ee63','3478ff','ffffff','ffe1b4','ff8b18','ffdf00','5affb5','15e0df','54bcff','ac5aff','ff70af'][a-12];
    return labels[a]+' · '+(power?br+'%':'выкл.');
   });
   const out=$('previewOut');
   out.textContent='Модель · '+trace.join(' → ');out.style.borderLeft='22px solid '+(power?shade:'#060d16');
  };
  const diary=new Map();
  function event(p,h,ms){
   const found=config.keys.find(x=>code(x[1],x[2])===code(p,h));
   active=found?.[0]??null;showCurrent();
   if(!found){
    const key=protocols[p]+' '+h;
    if(!diary.has(key)&&diary.size>=32)diary.delete(diary.keys().next().value);
    diary.set(key,(diary.get(key)||0)+1);
    $('unknown').textContent=Array.from(diary,([key,n])=>key+' × '+n).join(' · ');
   }
   if(lastPress&&lastPress.key===code(p,h)){
    const gap=(ms-lastPress.ms)>>>0;
    $('gap').textContent='Интервал '+gap+' мс · '+(gap<360?'в окне двойного нажатия':'позднее окна 360 мс');
   }
   lastPress={key:code(p,h),ms};
   if(quiz.length){
    const expected=quiz.shift();if(active!==expected)missed.push(expected);
    ask();
   }
  }
  const angles=[-60,-30,0,30,60],results=new Map();
  let measurement=null;
  for(const a of angles)$('angle').add(new Option(a+'°',a));
  $('angle').value=0;
  const sector=a=>[id(),$('distance').value,a].join('_');
  $('distance').onchange=scores;
  function scores(){
   $('scores').replaceChildren(...angles.map(a=>{
    const el=document.createElement('span');
    const v=results.get(sector(a));
    el.textContent=a+'° '+(v==null?'—':v+'/10');
    return el;
   }));
  }
  function ask(){
   if(!quiz.length&&measurement){
    results.set(measurement,tested-missed.length);scores();measurement=null;
   }
   $('quizStatus').textContent=quiz.length?'Нажмите '+targetName(quiz[0])+' · осталось '+quiz.length:
     'Совпадений '+(tested-missed.length)+' из '+tested+(missed.length?' · проверьте '+[...new Set(missed)].map(targetName).join(', '):'');
  }
  let tested=0;
  function startTest(list){
   quiz=list;missed=[];tested=list.length;ask();
  }
  $('quiz').onclick=()=>{
   measurement=null;
   const list=forRemote().map(x=>x[0]);
   for(let i=list.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[list[i],list[j]]=[list[j],list[i]]}
   startTest(list);
  };
  $('bench').onclick=()=>{measurement=sector($('angle').value);startTest(Array(10).fill(id()))};
  $('miss').onclick=()=>{if(quiz.length){missed.push(quiz.shift());ask()}};
  $('quit').onclick=()=>{quiz=[];$('quizStatus').textContent='Проверка завершена'};
  $('trace').onclick=async()=>{
   try{
    const result=await io('/api/ir?live=1&trace=1');
    if(!result.us?.length)throw Error('Сначала нажмите кнопку');
    $('raw').value=JSON.stringify({protocol:protocols[result.protocol],hex:result.hex,us:result.us});
    $('raw').select();
   }catch(e){say(e.message)}
  };
  $('trace').disabled=!io;
  $('reverse').onclick=()=>{
   const v=$('hex').value.trim();
   if(!/^[a-f0-9]{8}$/i.test(v)){say('Введите восемь знаков HEX');return}
   $('hex').value=parseInt(parseInt(v,16).toString(2).padStart(32,'0').split('').reverse().join(''),2).toString(16).padStart(8,'0').toUpperCase();
  };
  function photoDraw(){
   $('markers').replaceChildren();const shot=shots.get(r);
   $('image').hidden=!shot;
   if(!shot)return;
   $('image').src=shot.url;
   for(const [i,[x,y]] of shot.points){
    if(i>=config.layout[r])continue;
    const b=document.createElement('button');b.textContent=i+1;
    b.style.cssText='position:absolute;left:'+x+'%;top:'+y+'%;transform:translate(-50%,-50%);min-height:28px;width:28px;padding:0;background:'+(i===k?'#00675d':'#182432');
    b.onclick=()=>pick(i);$('markers').append(b);
   }
  }
  const photoLoads=new Map();
  $('file').onchange=()=>{
   const f=$('file').files[0];if(!f)return;
   if(!/^image\/(jpeg|png)$/.test(f.type)||f.size>6*1024*1024){say('Нужен JPEG или PNG до 6 МБ');return}
   const target=r,reader=new FileReader();photoLoads.set(target,reader);
   reader.onerror=()=>say('Не удалось открыть фото');
   reader.onload=()=>{
    if(closed||photoLoads.get(target)!==reader)return;
    shots.set(target,{url:reader.result,points:new Map()});if(r===target)photoDraw();
    photoLoads.delete(target);
   };
   reader.readAsDataURL(f);
  };
  $('markExport').onclick=()=>{
   const shot=shots.get(r);if(!shot)return say('Выберите фото');
   $('mapData').value=JSON.stringify([...shot.points]);$('mapData').select();say('Скопируйте выделенную разметку');
  };
  $('markImport').onclick=()=>{
   const shot=shots.get(r);if(!shot)return say('Сначала выберите фото того же пульта');
   try{
    const points=JSON.parse($('mapData').value);
    if(!Array.isArray(points)||points.length>config.layout[r])throw Error();
    for(const [i,pt] of points){
     if(!Number.isInteger(i)||i<0||i>=config.layout[r]||!Array.isArray(pt)||pt.length!==2||
      !pt.every(x=>Number.isFinite(x)&&x>=0&&x<=100))throw Error();
    }
    const next=new Map(points);if(next.size!==points.length)throw Error();
    shot.points=next;photoDraw();say('Точки перенесены');
   }catch{say('Проверьте номера кнопок и координаты')}
  };
  $('image').onclick=e=>{
   const rect=e.target.getBoundingClientRect();
   if(rect.width&&rect.height)shots.get(r).points.set(k,[(e.clientX-rect.left)*100/rect.width,(e.clientY-rect.top)*100/rect.height]);
   photoDraw();
  };
  // Reuse the editor, its draft and its two-press protocol. No implicit save.
  let coachKey='';
  function coach(){
   if($('irCoachBox').hidden)return;
   const key=$('irCoachKey'),row=currentRow(),signature=r+'-'+config.layout[r];
   if(coachKey!==signature){
    coachKey=signature;key.replaceChildren();
    for(let j=0;j<config.layout[r];j++)key.add(new Option(targetName(r*44+j),j));
   }
   key.value=k;
   const blocked=busy||!ready||!!pending;
   key.disabled=blocked;
   $('irCoachLearn').disabled=blocked;
   $('irCoachStop').hidden=!pending;
   const action=$('irCoachAction');
   action.disabled=blocked||!row;action.value=row?.[3]||0;
   $('irCoachSave').disabled=blocked||!row||saved===JSON.stringify(config);
   $('irCoachNote').textContent=!io?'Демо. Коды условные, запись только на этом устройстве.':
    'Запишутся изменения для всех пультов. Проверьте команды до сохранения.';
   $('irCoachState').textContent=!ready?'Дождитесь связи с ИК-приёмником.':pending?
    (pending.first?'Отпустите и повторите нажатие.':'Нажмите выбранную кнопку один раз.') :
    row?'Сигнал '+protocols[row[1]]+' · 0x'+row[2]+(saved===JSON.stringify(config)?' · Сохранено.':'. Проверьте действие.'):'Нажмите «Принять сигнал», затем направьте пульт на приёмник. У вас будет 15 секунд.';
  }
  labels.forEach((label,i)=>$('irCoachAction').add(new Option(label,i)));
  $('irCoachStart').onclick=()=>{
   const box=$('irCoachBox');box.hidden=!box.hidden;
   $('irCoachStart').setAttribute('aria-expanded',String(!box.hidden));coach();
  };
  $('irCoachKey').onchange=()=>{if(ready&&!busy&&!pending){k=+$('irCoachKey').value;draw()}};
  $('irCoachLearn').onclick=()=>{
   if(!ready||busy||pending)return;
   quiz=[];measurement=null;backup=JSON.stringify(config);begin(false,null,true);
  };
  $('irCoachStop').onclick=()=>$('cancel').click();
  $('irCoachAction').onchange=()=>{
   const row=currentRow();if(!row||pending||busy)return;
   backup=JSON.stringify(config);row[3]=+$('irCoachAction').value;
   if(!row[3])row.fill(0,3,6);
   $('gesture').selectedIndex=0;draw();say('Действие выбрано. Сохраните изменения.');
  };
  $('irCoachSave').onclick=()=>$('save').click();
  function draw(){
   coach();
   const size=config.layout[r],grid=$('grid');
   $('layout').value=size;grid.replaceChildren();grid.style.gridTemplateColumns='repeat('+(size===17?3:4)+',1fr)';
   let index=0;
   for(const label of grids[size].split(' ')){
    if(label==='_'){grid.append(document.createElement('span'));continue}
    const i=index++,b=document.createElement('button');
    b.textContent=label;b.setAttribute('aria-label',label+' · '+(i+1));
    if(size!==17&&i>=4&&i<24&&(size===44||i%4!==3||i===7)){
     b.style.background='#'+colors[i-4];b.style.color='#121a27';
    }else if(size===17&&i>=12)b.style.background=i===14?'#bb3946':'#2858ab';
    if(i===k){b.className='picked';$('title').textContent='Кнопка '+(k+1)+' · '+label}
    if(config.keys.some(x=>x[0]===r*44+i))b.classList.add('bound');
    const pos=r*44+i;
    if(previous.get(pos)!==config.keys.find(x=>x[0]===pos)?.join())b.classList.add('draft');
    if(skip.has(pos))b.classList.add('skipped');
    b.onclick=()=>pick(i);
    grid.append(b);
   }
   const row=currentRow();
   $('binding').textContent=row?protocols[row[1]]+' · 0x'+row[2]:'Нет привязки';
   $('steps').replaceChildren();
   const offset=3+3*$('gesture').selectedIndex;
   for(let j=0;j<3;j++){
    const s=document.createElement('select');s.setAttribute('aria-label','Действие '+(j+1));
    labels.forEach((l,i)=>s.add(new Option((j+1)+' · '+l,i)));
    s.value=row?.[offset+j]||0;s.disabled=!row||!!pending||busy||!!(j&&!row[offset+j-1]);
    s.onchange=()=>{backup=JSON.stringify(config);row[offset+j]=+s.value;if(!+s.value)row.fill(0,offset+j,offset+3);draw();say('Сохраните изменения')};
    $('steps').append(s);
   }
   for(const el of ['learn','layout','remote','save','clear','import'])$(el).disabled=!ready||!!pending||busy;
   $('clear').disabled||=!row;
   extras();
  }
  function bind(data){
   const size=config.layout[r];
   const defaults=size===17?[12,13,14,17,18,19,20,21,22,9,15,10,4,7,1,6,5]:
    size===24?[4,5,3,2,12,13,14,15,17,19,22,8,18,20,23,9,16,21,14,35,18,21,22,30]:
    [4,5,9,1,12,13,14,15,17,19,22,23,17,20,22,23,18,21,23,15,18,21,23,15,24,26,28,6,25,27,29,7,30,31,32,9,33,34,35,8,30,31,32,37];
   const row=currentRow()||[id(),0,'',defaults[k],0,0,0,0,0,0,0,0];
   skip.delete(id());
   config=validate({...config,keys:[...config.keys.filter(x=>x!==row),[id(),data.protocol,data.hex,...row.slice(3)]]});
   say('Код получен. Проверьте действие и сохраните.');
  }
  $('back').onclick=()=>{
   if(saved&&saved!==JSON.stringify(config)&&$('back').textContent==='Закрыть'){
    say('Есть несохранённые изменения. Нажмите ещё раз для выхода без сохранения');
    $('back').textContent='Выйти без сохранения';return;
   }
   exit();
  };
  $('remote').onchange=()=>{r=$('remote').selectedIndex;k=0;localInfo();draw()};
  $('layout').onchange=()=>{
   const n=+$('layout').value;
   if(forRemote().some(x=>x[0]%44>=n)){say('Сначала перенесите кнопки с номерами больше '+n+' в редакторе раскладки');draw();return}
   backup=JSON.stringify(config);skip.clear();
   config.layout[r]=n;k=0;draw();
  };
  $('gesture').onchange=draw;
  $('clear').onclick=()=>{backup=JSON.stringify(config);config.keys=config.keys.filter(x=>x[0]!==id());draw();say('Привязка удалена. Сохраните изменения')};
  $('portable').onclick=()=>{$('json').value=JSON.stringify(portable(config));$('json').select();say('Копия с названиями команд для версии 1.6 и выше')};
  $('export').onclick=()=>{$('json').value=JSON.stringify(config);$('json').select();say('Скопируйте выделенный JSON')};
  $('import').onclick=()=>{try{const next=decode($('json').value);backup=JSON.stringify(config);config=next;skip.clear();k=0;draw();say('Проверьте импорт и сохраните')}catch(e){say(e.message)}};
  $('save').onclick=async()=>{
   busy=true;draw();
   try{
    validate(config);
    if(io)version=(await io('/api/ir',{...config,version})).version;
    else localStorage.setItem('ir-demo',JSON.stringify(config));
    backup=null;snapshot();say(io?'Привязки записаны в лампу':'Демо сохранено на телефоне');
    try{remember()}catch{say('Настройки сохранены, история недоступна')}
   }catch(e){say(e.message+' · Проверьте связь и версию настроек')}
   finally{const message=$('msg').textContent;busy=false;draw();say(message)}
  };
  let sample,measure,interval,again;
  function noise(side){
   if(!sample||!sample.online)return say('Дождитесь подключения ИК-приёмника');
   measure={side,start:sample};$(side).textContent='Идёт измерение…';
  }
  $('noiseA').onclick=()=>noise('before');
  $('noiseB').onclick=()=>noise('after');
  $('noiseEnd').onclick=()=>{
   if(!measure||!sample)return;
   const {side,start}=measure,elapsed=sample.ms-start.ms;
   if(!Number.isFinite(elapsed)||elapsed<1000)return say('Для замера нужна хотя бы секунда связи с лампой');
   const good=sample.seq-start.seq,bad=sample.rejected-start.rejected;
   $(side).textContent=(side==='before'?'До':'После')+' · '+good+' из '+(good+bad)+' · '+
    (good+bad?Math.round(good*100/(good+bad))+'%':'нет кадров')+' · импульсов короче 150 мкс в секунду '+
    ((sample.shortPulses-start.shortPulses)*1000/elapsed).toFixed(1);
   measure=null;
  };
  for(const el of ['noiseA','noiseB','noiseEnd'])$(el).disabled=!io;
  function release(owner){
   if(io&&owner)return io('/api/ir',{learn:false,session:owner.session}).catch(()=>{});
  }
  async function begin(batch,first=null,verify=false){
   if(closed||pending||busy)return;
   busy=true;draw();
   try{
    const res=io?await io('/api/ir',{learn:true}):{};
    if(closed){release(res);return}
    pending={...res,batch,first,double:verify||$('verify').checked,end:Date.now()+15000};
    say(first?'Отпустите и повторно нажмите ту же кнопку':'Нажмите '+targetName(id())+' в течение 15 секунд');
    if(!io)complete(pending,{protocol:1,hex:(0xFF00+id()).toString(16).toUpperCase()});
   }catch(e){say(e.message+' · Проверьте модуль ИК, GPIO и обучение в других окнах')}
   finally{busy=false;draw()}
  }
  function complete(wait,frame){
   if(!wait||wait!==pending||closed)return;
   pending=null;
   if(wait.double&&!wait.first){busy=false;begin(wait.batch,frame);return}
   if(wait.first&&code(frame.protocol,frame.hex)!==code(wait.first.protocol,wait.first.hex)){
    draw();say('Второе нажатие отличается. Привязка не изменена');return;
   }
   const dupe=config.keys.find(x=>x[0]!==id()&&code(x[1],x[2])===code(frame.protocol,frame.hex));
   if(dupe){
    r=Math.floor(dupe[0]/44);k=dupe[0]%44;$('remote').selectedIndex=r;localInfo();draw();
    say('Этот код уже назначен · пульт '+(r+1)+' · '+targetName(id())+' · '+labels[dupe[3]]);return;
   }
   try{bind(frame)}catch(e){draw();say(e.message);return}
   if(wait.batch){
    if(nextFree()){busy=false;begin(true);return}
    say('Обучение завершено. Проверьте действия и сохраните.');
   }
   draw();
  }
  $('learn').onclick=()=>{quiz=[];measurement=null;backup=JSON.stringify(config);begin(false)};
  $('batch').onclick=()=>{
   if((currentRow()||skip.has(id()))&&!nextFree())return say('Все доступные кнопки обучены');
   quiz=[];measurement=null;backup=JSON.stringify(config);begin(true);
  };
  $('cancel').onclick=async()=>{
   const w=pending;pending=null;busy=true;draw();await release(w);
   busy=false;draw();say('Обучение остановлено');
  };
  async function poll(){
   if(closed)return;
   const wait=pending;
   try{
    const d=await io(ready?'/api/ir?live=1':'/api/ir');
    if(closed)return;
    if(!ready){
     config=validate(d);legacy=d.legacy||[];lastSeen=d.presses||0;
     version=d.version;ready=true;snapshot();draw();
    }
    $('live').textContent=!d.online?'Включите модуль ИК и выберите GPIO':d.protocol?protocols[d.protocol]+' · 0x'+d.hex+
     (d.address!=null?' · '+(d.extended?'расш. ':'')+'адрес '+d.address+' · команда '+d.command:''):'Приёмник включён · нажмите кнопку';
    if(sample&&sample.ms>d.ms&&measure){$(measure.side).textContent='Сеанс прерван';measure=null}
    sample=d;
    $('filterInfo').textContent='Отклонено фильтром '+(d.filtered||0)+(d.format===1?' · прежний формат, обновится при сохранении':'');
    if(d.storageError)$('filterInfo').textContent='Ошибка чтения NVS. Все семейства отключены до восстановления копии.';

    if(d.stuck)$('live').textContent='На входе S непрерывный низкий уровень. Проверьте подключение.';
    $('stats').textContent='Потеряно фронтов '+(d.dropped||0)+' · не распознано кадров '+(d.rejected||0);
    $('hold').value=d.heldMs||0;$('holdMs').textContent=(d.heldMs||0)+' / 480 мс';
    if(d.presses<lastSeen)lastSeen=0;
    for(const [num,p,h,time] of d.events||[])if(num>lastSeen){event(p,h,time);lastSeen=num}
    if(wait&&wait===pending){
     if(wait.session!=null&&wait.session!==d.session){
      pending=null;draw();say('Сеанс сменился. Повторите обучение');
     }else if(!d.armed&&d.learnedSeq!==wait.seq&&(wait.session==null||d.learnedSession===wait.session)){
      complete(wait,{protocol:d.learnedType,hex:d.learnedHex});
     }
    }
   }catch(e){
    if(closed)return;
    if(e.status===404||e.status===405){
     pending=null;ready=false;clearInterval(interval);draw();
     $('live').textContent='В этой прошивке нет API обучения ИК. Закройте окно, чтобы управлять светом. После обновления Pro откройте его заново.';
     return;
    }
    $('live').textContent='Нужна FireLamp Pro с /api/ir · '+e.message;
   }
   if(pending&&Date.now()>pending.end){release(pending);pending=null;say('Время вышло');draw()}
   if(!closed)again=setTimeout(poll,pending?300:!ready?5000:$('angle').closest('details').open?250:1050);
  }
  if(io){poll();interval=setInterval(indicator,250)}
  else{
   $('live').textContent='Демо · условные коды без приёмника';
   try{config=validate(JSON.parse(localStorage.getItem('ir-demo')))}catch{}
   snapshot();
  }
  localInfo();draw();
  return ()=>{
   closed=true;clearTimeout(again);clearInterval(interval);release(pending);
   for(const reader of photoLoads.values())reader.abort();shots.clear();photoLoads.clear();
   host.remove();
  };
 }
 return {mount,validate,portable,decode};
})();
if(document.getElementById('ir-page'))Handsets.mount(document.getElementById('ir-page'),{
 exit:()=>location.assign('/pro.html'),
 io:async(url,body)=>{
  const res=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  if(!res.ok)throw Object.assign(Error('HTTP '+res.status),{status:res.status});
  return res.json();
 }
});
