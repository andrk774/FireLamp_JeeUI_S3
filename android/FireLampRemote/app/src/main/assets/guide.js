// Shared by the on-device control centre and Remote. No commands are sent to the lamp.
'use strict';
window.LampGuide=(()=>{
 const sensors=['BH1750 · свет','INA226 · питание','MPU6050 · движение','SCD4x · воздух','TCS34725 · цвет'];
 const amps=ma=>(ma/1000).toFixed(2).replace('.',',')+' А';
 function estimate(count,supply,aux,wire){
  if(!Number.isInteger(count)||count<1||count>16384||!Number.isFinite(supply)||supply<=0||supply>200||
     !Number.isInteger(aux)||aux<0||aux>100000||!Number.isFinite(wire)||wire<0||wire>200)return null;
  const white=count*60;
  const available=Math.max(0,Math.floor(supply*800)-aux);
  const limit=Math.min(white,available,wire?Math.floor(wire*1000):Infinity);
  return {white,limit,need:Math.ceil((white+aux)/80)/10};
 }
 const sketch=`<svg viewBox="0 0 318 106" role="img" aria-label="Питание ленты от блока 5 В через предохранитель. Общая земля с ESP32. Данные идут через согласователь на DIN." style="display:block;width:100%;max-width:460px;margin:12px auto">
 <rect width="318" height="106" rx="16" fill="#101a28"/>
 <g fill="none" stroke-width="2.5"><path stroke="#ffaf81" d="M77 24H232"/><path stroke="#79baff" d="M78 40H101V89H232M78 89H101"/><path stroke="#73ebc3" d="M78 66H232"/></g>
 <g fill="#26374b" stroke="#4d627b"><rect x="10" y="12" width="68" height="36" rx="9"/><rect x="10" y="55" width="68" height="40" rx="9"/><rect x="232" y="12" width="75" height="83" rx="10"/></g>
 <g fill="#fff" font-size="11" font-family="sans-serif" text-anchor="middle"><text x="44" y="34">БП 5 В</text><text x="44" y="78">ESP32</text>
 <text fill="#ffaf81" x="155" y="16">Предохранитель</text><rect fill="#ffaf81" x="138" y="19" width="34" height="10" rx="4"/>
 <text fill="#73ebc3" x="163" y="54">74AHCT125</text><rect fill="#73ebc3" x="144" y="61" width="38" height="10" rx="4"/>
 <text fill="#79baff" x="160" y="84">Общий GND</text>
 <text x="270" y="28">+5 В</text><text x="270" y="47">WS2812B</text><text x="270" y="69">DIN →</text><text x="270" y="90">GND</text></g></svg>`;
 const style=`<style>
 .fg{--fg-mint:var(--mint,#62eabc);text-align:left;min-width:0;overflow-wrap:anywhere}
 .fg .fg-nav{display:flex;gap:5px;padding:4px;background:var(--bg);border-radius:15px;margin:12px 0}
 .fg button{font:inherit;font-weight:600;min-height:44px;padding:8px 10px;min-width:0;cursor:pointer;border-radius:12px;color:inherit;border:1px solid var(--edge,var(--line));background:var(--card)}
 .fg-nav button{font-size:13px;flex:1;border:none;padding:5px 2px;background:none}
 .fg button[aria-pressed=true],.fg button.fg-run{color:#072b26;background:#74ebc6}
 .fg .fg-run{width:100%;margin:8px 0}
 .fg .fg-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(164px,100%),1fr));gap:12px}
 .fg label{display:flex;flex-direction:column;align-items:stretch;justify-content:space-between;margin:0;color:inherit;gap:5px;line-height:1.4}
 .fg label input{box-sizing:border-box;width:100%;min-width:0;margin:0;padding:10px;min-height:44px;border-radius:12px;font-size:16px}
 .fg .fg-result{display:block;background:var(--bg);border-left:3px solid var(--fg-mint);padding:13px;border-radius:10px;line-height:1.55;margin:14px 0;white-space:pre-line}
 .fg .fg-warn{border-color:#f5a85f;color:inherit}
 .fg .fg-row{padding:12px 0;border-bottom:1px solid var(--edge,var(--line));line-height:1.45}
 .fg .fg-row strong{display:block;font-size:15px;margin-bottom:3px}
 .fg .fg-copy{font-size:14px;line-height:1.55;color:inherit}
 .fg .fg-copy small{display:block;margin:9px 0}
 .fg .fg-buttons{display:flex;gap:9px;flex-wrap:wrap;margin-top:12px}
 .fg summary{cursor:pointer;font-weight:600;padding:10px 0}
 </style>`;
 function mount(root,{read,open,leds,demo=false}){
  const $=key=>root.querySelector('#fg-'+key);
  const field=(id,name,val,min,max,step)=>`<label>${name}<input type="number" inputmode="${step===1?'numeric':'decimal'}" id="fg-${id}" min="${min}" max="${max}" step="${step}" value="${val}"></label>`;
  root.classList.add('fg');
  root.innerHTML=style+`<div class="fg-nav">${['Питание','Монтаж','Проверка'].map((v,i)=>'<button type="button" data-fg="'+i+'">'+v+'</button>').join('')}</div>
   <div class="fg-copy" id="fg-part0">
    <h3>Лента WS2812B · 5 В</h3>
    <p class="fg-copy">Укажите общее число светодиодов и ток с этикетки блока питания. Для матрицы 16 × 16 это 256 светодиодов.</p>
    <div class="fg-fields">
    ${field('count','Светодиоды, шт.',Number.isInteger(leds)&&leds>0?leds:256,1,16384,1)}
    ${field('supply','Блок питания, А','',0.01,200,0.01)}
    ${field('aux','Плата и модули, мА',500,0,100000,1)}
    ${field('wire','Предел линии, А','',0.01,200,0.01)}
    </div><small>500 мА — пример. Уточните расход модулей по паспортам. Предел линии можно не указывать, тогда расчёт не учитывает провода и разъёмы.</small>
    <output class="fg-result" id="fg-result" aria-live="polite"></output>
    <details><summary>Как рассчитан предел</summary>Для оценки берём 60 мА на пиксель при полном белом, оставляем 20% мощности источника в запасе и вычитаем ток остальных устройств. Для линии укажите наименьший допустимый ток проводов, контактов и защиты. При нескольких ветвях проверьте каждую отдельно. Расчёт не заменяет измерение и предохранитель.</details>
    <button class="fg-run" type="button" id="fg-next">Показать схему</button>
   </div>
   <div class="fg-copy" id="fg-part1" hidden>
    <h3>Монтаж без питания</h3>${sketch}
    <ol><li>Отсоедините блок и USB. Подайте питание ленты отдельными проводами от блока 5 В через предохранитель. Не пропускайте ток ленты через ESP32.</li>
    <li>Соедините GND платы, блока и ленты. Не соединяйте плюсы независимых источников. Проверьте полярность.</li>
    <li>Подключите сигнал к DIN через согласователь 3,3 → 5 В. Стрелка на ленте направлена от контроллера.</li>
    <li>После проверки проводов настройте ограничение тока в параметрах лампы. Начните с малой яркости. При нагреве отключите питание.</li></ol>
    <div class="fg-buttons"><button id="fg-wiring">Выводы платы</button><button id="fg-ir">Обучение ИК</button></div>
    <button class="fg-run" id="fg-ready">Перейти к проверке</button>
   </div>
   <div class="fg-copy" id="fg-part2" hidden>
    <h3>Проверка оборудования</h3>
    <p class="fg-copy">Проверим связь, версию панели и доступные датчики. Свет и настройки не меняются.</p>
    <button class="fg-run" id="fg-check">Проверить сейчас</button>
    <div id="fg-status" role="status"></div>
    <details><summary>Как проверить модули вручную</summary>
    <ol><li>Установите малую яркость и по очереди выберите красный, зелёный и синий. При несовпадении проверьте порядок цветов.</li>
    <li>Для ИК-приёмника откройте обучение и дважды нажмите одну кнопку. Для энкодера проверьте шаг в обе стороны.</li>
    <li>Для датчика освещённости закройте его рукой, затем повторите опрос. Если показания не меняются, обесточьте плату и проверьте питание и линии SDA и SCL.</li>
    <li>Проверьте часы после перезапуска, реакцию микрофона на голос и звук на минимальной громкости, если эти модули установлены.</li></ol></details>
   </div>`;
  const show=index=>{
   root.querySelectorAll('[data-fg]').forEach((b,i)=>{b.setAttribute('aria-pressed',String(i===index));$('part'+i).hidden=i!==index});
   if(root.getBoundingClientRect().top<0)root.scrollIntoView({block:'start'});
  };
  root.querySelectorAll('[data-fg]').forEach((b,i)=>b.onclick=()=>show(i));
  $('next').onclick=()=>show(1);$('ready').onclick=()=>show(2);
  $('wiring').onclick=()=>open('wiring');$('ir').onclick=()=>open('ir');
  function refresh(){
   const out=$('result'),fields=['count','supply','aux','wire'].map($);
   const ok=fields.every((el,i)=>el.validity.valid&&(el.value!==''||i===3));
   const e=ok&&estimate(...fields.map(el=>Number(el.value)));
   out.classList.toggle('fg-warn',!!e&&e.limit<e.white);
   if(!e){out.textContent=!$('supply').value?'Введите ток блока питания.':'Проверьте значения и единицы измерения.';return}
   const result=e.limit===0?'Недостаточно питания даже для платы с запасом.':
    'Расчётный предел ленты · '+e.limit+' мА'+(e.limit<e.white?'\nПолный белый превышает расчётный предел.':'');
   out.textContent=result+'\nПолный белый · '+amps(e.white)+' ('+e.white/200+' Вт)\nДля полного белого нужен блок от '+amps(e.need*1000)+'. Учитывайте предел линии.\nНастройки лампы не изменены.';
  }
  root.querySelectorAll('input').forEach(el=>el.oninput=refresh);refresh();
  const row=(title,value)=>{
   const box=document.createElement('div'),name=document.createElement('strong');
   box.className='fg-row';box.dataset.result='';name.textContent=title;box.append(name,document.createTextNode(value));$('status').append(box);
  };
  $('check').onclick=async()=>{
   const list=$('status'),button=$('check');
   list.replaceChildren();
   if(demo){row('Демонстрация','Подключите лампу FireLamp по Wi-Fi, затем откройте проверку из её проекта.');return}
   button.disabled=true;button.textContent='Проверяем…';
   try{
    const s=await read('/state');
    if(!root.isConnected)return;
    if(!/^FireLamp (Pro|S3|ESP32|Lite|Mini)$/.test(s?.profile))throw Error('Устройство не сообщило профиль FireLamp. Проверьте адрес.');
    row(s.profile,'На связи'+(s.width&&s.height?' · '+s.width+' × '+s.height:''));
    row('Веб-панель',s.uiMatch===false?'Нужна версия '+s.uiExpected+'. Установлена '+s.uiInstalled+'. Обновите файлы панели.':s.uiMatch===true?'Версия '+s.uiInstalled+' подходит':'Прошивка не сообщила версию. Проверьте комплект вручную.');
    row('Свет',s.current_limited?'Работает ограничение тока. Проверьте питание и яркость.':s.pwr===false?'Лампа выключена':s.pwr===true?'Включено'+(Number.isFinite(s.brtpct)?' · '+s.brtpct+'%':''):'Нет сведений о питании');
    if(s.profile!=='FireLamp Pro'){row('Модули','Опрос внешних датчиков доступен на Pro. Используйте ручную проверку.');return}
    try{
     const g=await read('/api/gear');
     if(!Number.isInteger(g?.active)||!Number.isInteger(g.valid))throw Error();
     if(Number.isFinite(g.amps))row('Измеренный ток',amps(g.amps*1000));
     sensors.forEach((name,i)=>{
      const bit=1<<i,age=g.ages?.[i];
      let info=!(g.active&bit)?'Отключён':!(g.valid&bit)?'Нет показаний. Проверьте подключение и адрес I²C.':'Есть показания'+(age>=0?' · '+age+' с назад':'');
      if(i===0&&(g.active&g.valid&bit)&&Number.isFinite(g.lux))info+=' · '+Math.round(g.lux)+' лк';
      row(name,info);
     });
    }catch{row('Датчики','Нет данных об оборудовании. Проверьте доступ и настройки модулей.')}
   }catch(e){row('Нет связи',e.message||'Проверьте Wi-Fi и адрес лампы.')}
   finally{button.disabled=false;button.textContent='Проверить снова'}
  };
  show(0);
 }
 return {mount};
})();
