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
  return {layout:d.layout,keys:d.keys};
 }
 function mount(host,{io,exit}){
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
  </style><section><header><h2>ИК-пульты</h2><button id="back">Закрыть</button></header>
  <p id="live">Подключение…</p>
  <nav><select aria-label="Пульт" id="remote"><option>Пульт 1</option><option>Пульт 2</option><option>Пульт 3</option></select>
  <select aria-label="Раскладка" id="layout"><option value="17">HX1838 · 17</option><option value="24">RGB · 24</option><option value="44">RGB · 44</option></select></nav>
  <div class="split"><div id="grid"></div><article id="edit">
  <h3 id="title"></h3><p id="binding"></p>
  <div class="row"><button id="learn" class="accent">Обучить</button><button id="clear">Удалить</button></div>
  <p>Выберите жест и задайте до трёх действий по порядку.</p>
  <select id="gesture" aria-label="Жест"><option>Короткое</option><option>Двойное</option><option>Удержание</option></select>
  <div id="steps"></div><button class="accent" id="save">Сохранить все пульты</button>
  </article></div><div role="status" id="msg">Выберите кнопку</div>
  <details><summary>Перенос настроек · JSON</summary><small>Экспортируйте настройки и скопируйте текст. Для замены всех трёх пультов вставьте JSON, импортируйте и сохраните.</small>
  <textarea aria-label="Профили JSON" id="json"></textarea><div class="row"><button id="export">Экспорт</button><button id="import">Импорт</button></div></details>
  <details><summary>Подключение HX1838</summary>При выключенном питании соедините − с GND, + с 3,3 В (для совместимого модуля), S со свободным GPIO, например GPIO 7 на S3. Проверьте обозначения на своей плате. Включите ИК-пульт в модулях лампы, задайте этот GPIO, отключите «Только RC5». Для обучения нажмите кнопку один раз.</details></section>`;
  let config={layout:[17,24,44],keys:[]},r=0,k=0,version=0,pending=null,closed=false,ready=!io,busy=false;
  const say=t=>$('msg').textContent=t, id=()=>r*44+k, currentRow=()=>config.keys.find(x=>x[0]===id());
  function draw(){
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
    b.onclick=()=>{if(!pending){k=i;draw();$('edit').scrollIntoView({block:'nearest'})}};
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
    s.onchange=()=>{row[offset+j]=+s.value;if(!+s.value)row.fill(0,offset+j,offset+3);draw();say('Сохраните изменения')};
    $('steps').append(s);
   }
   for(const el of ['learn','layout','remote','save','clear','import'])$(el).disabled=!ready||!!pending||busy;
  }
  function bind(data){
   const size=config.layout[r];
   const defaults=size===17?[12,13,14,17,18,19,20,21,22,9,15,10,4,7,1,6,5]:
    size===24?[4,5,3,2,12,13,14,15,17,19,22,8,18,20,23,9,16,21,14,35,18,21,22,30]:
    [4,5,9,1,12,13,14,15,17,19,22,23,17,20,22,23,18,21,23,15,18,21,23,15,24,26,28,6,25,27,29,7,30,31,32,9,33,34,35,8,30,31,32,37];
   const row=currentRow()||[id(),0,'',defaults[k],0,0,0,0,0,0,0,0];
   config=validate({...config,keys:[...config.keys.filter(x=>x!==row),[id(),data.protocol,data.hex,...row.slice(3)]]});
   say('Код получен. Проверьте действие и сохраните.');
  }
  $('back').onclick=exit;
  $('remote').onchange=()=>{r=$('remote').selectedIndex;k=0;draw()};
  $('layout').onchange=()=>{
   const n=+$('layout').value;
   if(config.keys.some(x=>Math.floor(x[0]/44)===r)){say('Удалите привязки этого пульта перед сменой раскладки');draw();return}
   config.layout[r]=n;k=0;draw();
  };
  $('gesture').onchange=draw;
  $('clear').onclick=()=>{config.keys=config.keys.filter(x=>x[0]!==id());draw();say('Привязка удалена. Сохраните изменения')};
  $('export').onclick=()=>{$('json').value=JSON.stringify(config);$('json').select();say('Скопируйте выделенный JSON')};
  $('import').onclick=()=>{try{config=validate(JSON.parse($('json').value));k=0;draw();say('Проверьте импорт и сохраните')}catch(e){say(e.message)}};
  $('save').onclick=async()=>{
   busy=true;draw();
   try{
    validate(config);
    if(io)version=(await io('/api/ir',{...config,version})).version;
    else localStorage.setItem('ir-demo',JSON.stringify(config));
    say(io?'Привязки записаны в лампу':'Демо сохранено на телефоне');
   }catch(e){say(e.message+' · Проверьте связь и версию настроек')}
   finally{busy=false;draw()}
  };
  $('learn').onclick=async()=>{
   busy=true;draw();
   try{
    if(!io)bind({protocol:1,hex:(0xFF00+id()).toString(16).toUpperCase()});
    else{const res=await io('/api/ir',{learn:true});pending={seq:res.seq,end:Date.now()+15000};say('Нажмите кнопку пульта в течение 15 секунд')}
   }catch(e){say(e.message+' · Проверьте модуль ИК и GPIO')}
   finally{busy=false;draw()}
  };
  async function poll(){
   if(closed)return;
   const wait=pending;
   try{
    const d=await io(ready?'/api/ir?live=1':'/api/ir');
    if(closed)return;
    if(!ready){config=validate(d);version=d.version;ready=true;draw()}
    $('live').textContent=!d.online?'Включите модуль ИК и выберите GPIO':d.protocol?protocols[d.protocol]+' · 0x'+d.hex:'Приёмник включён · нажмите кнопку';
    if(wait&&wait===pending&&!d.armed&&d.learnedSeq!==wait.seq){pending=null;bind({protocol:d.learnedType,hex:d.learnedHex});draw()}
   }catch(e){$('live').textContent='Нужна FireLamp Pro с /api/ir · '+e.message;if(wait){pending=null;say(e.message);draw()}}
   if(pending&&Date.now()>pending.end){pending=null;say('Время вышло');draw()}
   if(!closed)setTimeout(poll,pending?350:ready?1100:5000);
  }
  if(io)poll();
  else{
   $('live').textContent='Демо · условные коды без приёмника';
   try{config=validate(JSON.parse(localStorage.getItem('ir-demo')))}catch{}
  }
  draw();
  return ()=>{closed=true;if(pending&&io)io('/api/ir',{learn:false}).catch(()=>{});host.remove()};
 }
 return {mount,validate};
})();
if(document.getElementById('ir-page'))Handsets.mount(document.getElementById('ir-page'),{
 exit:()=>location.assign('/pro.html'),
 io:async(url,body)=>{
  const res=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  if(!res.ok)throw Error('HTTP '+res.status);
  return res.json();
 }
});
