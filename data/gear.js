'use strict';
const $=id=>document.getElementById(id);
const value=id=>Number($(id).value);
const fields={
  light:[['rise','Плавный пуск, мс',0,5000,0],['night','Ночной предел',1,255,255],['ambient','Автосвет'],['thermal','Снижать от °C, 0 выкл.',0,70,0],
    ['r','Красный, %',0,100,100],['g','Зелёный, %',0,100,100],['b','Синий, %',0,100,100],['gamma','Гамма ×10',10,30,10],['lower','Нижняя половина, %',20,100,100],
    ['noticeLimit','Уведомления ночью',1,255,255],['seam','Сгладить стык цилиндра'],['banks','Групп пуска слева направо',1,8,1]],
  climate:[['offset','Поправка SCD4x, 0,1 °C',-150,150,0],['humidity','Высокая влажность, %',20,100,75],
    ['enclosure','TMP117 в корпусе'],['frost','Час выхода, 0 выкл.',0,12,0],['weatherCache','Кэш погоды до суток'],['resume','Вернуть таймер сна после сбоя']],
  sound:[['attack','Атака, % за блок',1,100,100],['decay','Спад, % за блок',1,100,15],['bassEnd','Первая полоса середины',1,8,5],['trebleStart','Начало высоких',9,15,10],['speech','Речевой профиль'],['mute','Остановить приём I²S']],
  remote:[['feedback','Отклик ИК в углу'],['reverse','Обратное вращение'],['fast','Быстрый шаг яркости ×',1,6,1],['rc5','Только RC5 (выкл. — авто)'],['snooze','Повтор сигнала, мин, 0 выкл.',0,30,0]]
};
for(const [group,items] of Object.entries(fields)){
  for(const [id,text,min,max,initial] of items){
    const label=document.createElement('label'),input=document.createElement('input');
    label.textContent=text;
    input.id=id;input.type=min==null?'checkbox':'number';
    if(min!=null){input.min=min;input.max=max;input.value=initial;input.required=true}
    label.append(input);$(group+'Fields').append(label);
  }
}
let online=false,busy=false,configured=false,data={},layout=[],drawing=false,path=[],board=null;
function text(id,value){$(id).textContent=value}
function notice(msg){text('message',msg)}
function rows(id,items){
  $(id).replaceChildren(...items.map(([title,caption])=>{
    const row=document.createElement('div');row.className='line';
    const name=document.createElement('span');name.textContent=title;
    const hint=document.createElement('b');hint.textContent=caption;
    row.append(name,hint);return row;
  }));
}
function links(){
  document.querySelectorAll('[data-hw]').forEach(b=>b.disabled=!online||busy||Boolean(data.locked));
  $('upload').disabled=!online||busy||data.locked||data.hub||!layout.length||data.w!==value('width')||data.h!==value('height');
}
async function request(payload){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),3500);
  try{
    const opts={signal:abort.signal,cache:'no-store',redirect:'error'};
    if(payload)Object.assign(opts,{method:'POST',body:JSON.stringify(payload),headers:{'Content-Type':'application/json'}});
    const res=await fetch('/api/gear',opts);
    if(!res.ok)throw Error(res.status===409?'Проверьте тип дисплея и питание лампы':'Код ответа '+res.status);
    return await res.json();
  }finally{clearTimeout(timer)}
}
async function send(payload,message){
  if(!online||busy)return;
  busy=true;links();
  try{
    const res=await request(payload);
    if(res.ok!==true)throw Error('Нет подтверждения');
    notice(message);return true;
  }catch(e){notice('Не удалось применить. '+e.message)}
  finally{busy=false;links()}
}
function apply(save){
  const cfg={save};
  for(const [id] of Object.values(fields).flat()){
    const input=$(id);
    if(!input.reportValidity())return;
    cfg[id]=input.type==='checkbox'?Number(input.checked):value(id);
  }
  if(cfg.thermal>0&&cfg.thermal<25)return notice('Минимальный порог температуры 25 °C');
  send(cfg,save?'Настройки сохранены в памяти лампы':'Применено до перезапуска');
}
$('apply').onclick=()=>apply(false);$('save').onclick=()=>apply(true);
function download(name,object){
  const url=URL.createObjectURL(new Blob([JSON.stringify(object,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=name+'.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function canvas(id){
  const c=$(id);
  c.width=Math.round(c.clientWidth*2);c.height=Math.round(c.clientHeight*2);
  return [c.getContext('2d'),c.width,c.height];
}
function gradient(){
  const [ctx,w,h]=canvas('gradient');
  for(let x=0;x<w;x++){
    const k=(x/w)**(value('gamma')/10);
    const channels=['r','g','b'].map(id=>Math.round(value(id)*2.55*k));
    ctx.fillStyle='rgb('+channels.join(',')+')';ctx.fillRect(x,0,1,h);
  }
}
$('lightFields').oninput=gradient;
function power(){
  const cap=value('rated'),amps=value('measured'),level=value('sampleLevel');
  if(!(cap>0&&amps>0&&level>=1&&level<=255))return text('margin','Введите ток и яркость теста.');
  const full=amps*255/level,headroom=cap-full;
  text('margin','Оценка при 255 — '+full.toFixed(2)+' А · '+(headroom>=0?'запас ':'не хватает ')+Math.abs(headroom).toFixed(2)+' А');
}
$('supply').oninput=power;
function dma(){
  try{
    const [w,h]=$('profile').value.split(',').map(Number);
    const p=GearLayout.dma(w,h,value('depth'),value('mhz'));
    let caption='Строки 1/'+p.scan+' · DMA '+p.bytes+' Б · строка '+p.row+' Б · модель '+p.ideal.toFixed(1)+' Гц';
    if(online)caption+=' · свободно '+data.dmaFree+' Б · крупнейший блок '+data.dmaBlock+' Б';
    if(data.dma>0)caption+=' · при запуске требовалось '+data.dma+' Б, помещалось до '+data.depth+' бит';
    text('dma',caption);instrument();
  }catch(e){text('dma',e.message)}
}
$('hubParams').oninput=dma;
function renderMap(){
  const [ctx,cw,ch]=canvas('matrix');
  const w=value('width'),h=value('height'),n=w*h;
  board=null;
  if(!layout.length)return;
  const count=GearLayout.check(layout,n),size=Math.min(cw/w,ch/h);
  const left=(cw-w*size)/2,top=(ch-h*size)/2;
  board={left,top,size,w,h};
  ctx.font=Math.round(Math.min(28,size/3.3))+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  layout.forEach((p,i)=>{
    const x=left+(i%w)*size,y=top+Math.floor(i/w)*size;
    ctx.fillStyle=p<0?'#323e53':'hsl('+(28+150*p/n)+' 64% 62%)';
    ctx.fillRect(x,y,Math.max(1,size-1.5),Math.max(1,size-1.5));
    if(size>25&&p>=0){ctx.fillStyle='#111720';ctx.fillText(p,x+size/2,y+size/2,size-3)}
  });
  const corners=[0,w-1,n-1,n-w].map(i=>layout[i]<0?'—':layout[i]);
  text('gridInfo',count+' из '+n+' · углы от верхнего левого по часовой стрелке — '+corners.join(' / '));
}
function makeMap(){
  drawing=false;path=[];text('draw','Нарисовать путь');
  try{
    const kind=$('kind').value;
    if(kind==='ring')$('height').value=1;
    layout=GearLayout.build({w:value('width'),h:value('height'),kind,offset:value('offsetPx'),angle:value('angle'),
      bad:$('bad').value,reverse:$('rows').value,lengths:$('steps').value,circle:$('circle').checked,window:$('rect').value});
    renderMap();
  }catch(e){layout=[];renderMap();text('gridInfo',e.message)}
  links();
}
$('geometry').oninput=makeMap;$('rebuild').onclick=makeMap;
$('draw').onclick=()=>{
  if(!layout.length)return;
  if(!drawing){layout.fill(-1);path=[]}
  drawing=!drawing;text('draw',drawing?'Завершить путь':'Нарисовать путь');renderMap();
};
$('matrix').onclick=e=>{
  if(!board)return;
  const {size,w,h,left,top}=board;
  const x=Math.floor((e.offsetX*2-left)/size),y=Math.floor((e.offsetY*2-top)/size);
  if(x<0||x>=w||y<0||y>=h)return;
  let i=y*w+x;
  if(drawing){
    if(path[path.length-1]===i){path.pop();layout[i]=-1}
    else if(layout[i]<0){layout[i]=path.length;path.push(i)}
    renderMap();
  }
  notice('x '+x+' · y '+y+' · '+(layout[i]<0?'выключен':'адрес '+layout[i]));
};
$('download').onclick=()=>{if(layout.length)download('lamp-map',{w:value('width'),h:value('height'),map:layout})};
$('upload').onclick=()=>{
  const w=value('width'),h=value('height');
  if(!GearLayout.check(layout,w*h))return notice('Нужен хотя бы один видимый диод');
  send({w,h,map:GearLayout.encode(layout,w*h)},'Карта отправлена в оперативную память');
};
$('resetMap').onclick=()=>send({map:''},'Восстановлена штатная раскладка');
['Завершить','Строки A–E','Двоение','Градиент','Рамка','Битовые плоскости','Белое поле','Начало WS2812B'].forEach((name,index)=>{
  const btn=document.createElement('button');btn.dataset.hw='';btn.textContent=name;
  btn.onclick=()=>send({test:index},index?'Тест запущен, яркость ограничена':'Тест завершён');
  $('patterns').append(btn);
});
function sound(d){
  const [ctx,w,h]=canvas('spectrum');
  if(!d.mic)return text('audioInfo','Нет свежих данных микрофона');
  d.bands.forEach((n,i)=>{
    ctx.fillStyle='#63dbc5';ctx.fillRect((i+.1)*w/16,h-n*h/255,.8*w/16,n*h/255);
    ctx.fillStyle='#ffb465';ctx.fillRect((i+.1)*w/16,h-d.maxima[i]*h/255,.8*w/16,4);
  });
  text('audioInfo',d.samples+' отсчётов · '+d.samples/20.48+' мс · '+(d.bpm?d.bpm+' BPM, уверенность '+d.confidence+'%':'темп не определён')+' · перегрузок '+d.clipped+' · пропусков '+d.missed);
}
const sensorNames=['0x23 · BH1750','0x40 · INA226','0x68 · MPU6050','0x62 · SCD4x','0x29 · TCS34725'];
function show(d){
  if(!configured){
    for(const [id] of Object.values(fields).flat()){
      const input=$(id);
      if(input.type==='checkbox')input.checked=Boolean(d[id]);
      else if(d[id]!=null)input.value=d[id];
    }
    if(d.w&&d.h&&d.w*d.h<=4096){$('width').value=d.w;$('height').value=d.h}
    if(d.lines?.length)$('feeds').value=d.lines.map(o=>[o.n,o.ma,o.r,o.g,o.b].join(' ')).join('\n');
    gradient();makeMap();configured=true;
  }
  text('connection',(d.hub?'HUB75':'WS2812')+' · '+(d.w?d.w+' × '+d.h:'нет дисплея'));
  text('mapped',d.mapped?'Карта применена':'Штатная раскладка');
  let metrics='Запрошено после диммера '+d.requested+' / 255 · в драйвере '+d.out+' / 255 · ограничитель тока '+Math.round(d.limitedMs/1000)+' с за час · '+d.drawFps+' кадр/с · вывод '+d.showUs+' мкс';
  if(d.amps!=null)metrics+=' · '+d.amps.toFixed(3)+' А · '+d.watts.toFixed(1)+' Вт';
  if(d.estimateMa!=null&&d.amps!=null)metrics+=' · отличие от модели '+Math.round(1000*d.amps-d.estimateMa)+' мА';
  text('power',metrics+' · '+d.wh.toFixed(2)+' Вт·ч за текущие сутки от запуска');
  rows('devices',sensorNames.map((name,i)=>{
    let age=d.ages[i],bit=1<<i;
    let state=!(d.active&bit)?'отключён':d.valid&bit?'ответ получен':'нет показаний';
    if(d.active&bit&&age>=0)state+=' · '+age+' с назад';
    return [name,state];
  }));
  let info=['Чип '+Number(d.cpuC).toFixed(1)+' °C'];
  if(d.caseC!=null)info.push('Корпус '+d.caseC.toFixed(1)+' °C');
  else if(d.enclosure)info.push('Нет ответа TMP117');
  if(d.lux!=null)info.push(d.lux.toFixed(0)+' лк');
  if(d.temp!=null){
    info.push('Воздух '+d.temp.toFixed(1)+' °C',d.rh.toFixed(1)+' %'+(d.humid?' · высокая влажность':''));
    if(d.dew!=null)info.push('Точка росы '+d.dew.toFixed(1)+' °C');
    info.push('CO₂ '+d.co2+' ppm');
    $('room').style.color=d.co2>=1400?'#e95151':d.co2>=900?'var(--fire)':'var(--live)';
  }else $('room').style.color='';
  if(d.pressure!=null){
    const trend=d.pressureAge>1200||d.pressureDelta==null?'':d.pressureDelta>.3?'↑':d.pressureDelta<-.3?'↓':'→';
    info.push(d.pressure.toFixed(1)+' мм рт. ст. '+trend+' · '+Math.round(d.pressureAge/60)+' мин назад');
  }
  text('room',info.join(' · '));
  text('weather',d.weather?(d.weatherError?'Ошибка обновления. ':'')+d.weather+' · возраст '+Math.round(d.weatherAge/60)+' мин'+(d.outside<=0&&d.weatherAge<7200?' · возможен гололёд':''):'');
  equipment(d);sound(d);
  let ir=d.ir?d.ir.toString(16).padStart(8,'0').toUpperCase()+' · '+d.action+' · '+['нажатие','удержание','повтор'][d.phase]+' · '+d.irAge+' с назад':'ИК-команд пока нет';
  text('input',ir+' · энкодер '+['яркость','эффекты','громкость'][d.encoderMode]+' · шаг '+d.encoderStep);
  rows('keys',d.bindings.map(k=>[k.action,k.code.toString(16).padStart(8,'0').toUpperCase()]));
  text('timeline',d.events.length?'События кнопки за минуту, мс назад • код — '+d.events.map(([age,id])=>age+' • '+id).join(' / '):'');
  dma();
}
$('exportKeys').onclick=()=>download('lamp-remote',{protocol:data.rc5?'RC5':'Auto',bindings:data.bindings||[]});
async function poll(){
  if(!document.hidden&&!busy){
    try{data=await request();online=true;show(data)}
    catch(e){
      online=false;text('connection','Без связи · расчёт на устройстве');
      if(configured)text('power','Показания устарели, проверьте связь');
    }
    links();
  }
  setTimeout(poll,1250);
}
window.addEventListener('resize',()=>{renderMap();gradient();sound(data)});

const calibration=[],log=[],levels=[2,4,8,16];
let sample=null,waiting=false;
function store(key,values){
  try{localStorage.setItem('fl-gear-v1-'+key,JSON.stringify(values));notice('Сохранено в браузере')}
  catch{notice('Браузер запретил запись')}
}
function restore(key,fields){
  try{
    const obj=JSON.parse(localStorage.getItem('fl-gear-v1-'+key));
    if(!obj)throw Error();
    for(const id of fields){
      const input=$(id);
      if(input.type==='checkbox')input.checked=obj[id]===true;
      else input.value=obj[id];
      if(!input.reportValidity())throw Error();
    }
    notice('Загружено для просмотра');
  }catch{notice('Нет подходящего сохранения')}
}
const curve=['r','g','b','gamma','lower'];
$('storeCurve').onclick=()=>{
  if(curve.every(k=>$(k).reportValidity()))store('curve-'+$('diffuser').selectedIndex,Object.fromEntries(curve.map(k=>[k,value(k)])));
};
$('loadCurve').onclick=()=>{restore('curve-'+$('diffuser').selectedIndex,curve);gradient()};
$('setFeeds').onclick=()=>{
  try{
    const lines=GearLayout.feeds($('feeds').value,data.w*data.h);
    if(data.hub)throw Error('Только для WS2812B');
    send({lines},'Линии применены в ОЗУ');
  }catch(e){notice(e.message)}
};
$('resetFeeds').onclick=()=>{
  if(confirm('Убрать лимиты участков до перезапуска? Сначала проверьте общий предел тока.'))send({lines:[]},'Лимиты участков сняты');
};
$('scan').onclick=()=>{
  if(confirm('Шина настроена и все устройства допускают опрос адресов?'))send({scan:true},'Проверка адресов запущена');
};
$('trace').onclick=()=>send({trace:true},'Нажмите и отпустите кнопку за пять секунд');
$('snap').onclick=()=>data.snapshot?download('button-'+data.snapshot.at,data.snapshot):notice('Сначала удерживайте и отпустите физическую кнопку');
$('lockPanel').onclick=()=>{
  if(confirm('Заблокировать изменения до удержания физической кнопки или перезапуска?'))send({lock:true},'Детская блокировка включена');
};
function equipment(d){
  const names={35:'BH1750',41:'TCS34725',64:'INA226',72:'TMP117',81:'BM8563',98:'SCD4x',104:'RTC или MPU6050',118:'BME/BMP',119:'BME/BMP'};
  const list=(d.addresses||[]).map(a=>'0x'+a.toString(16).toUpperCase().padStart(2,'0')+' · '+(names[a]||'неизвестное устройство'));
  text('scanInfo',d.scanBusy?'Поиск на шине…':d.scanMs?(list.join(' / ')||'Нет подтверждённых адресов'):'');
  if(d.cached)text('weather','Из кэша · '+$('weather').textContent);
  if(d.frostWarning&&d.weatherAge<7200)text('weather','Утром возможны заморозки · '+$('weather').textContent);
  text('micState',d.mute?'Приём отключён программно':d.micRunning?'Тактовый сигнал I²S активен':'Канал остановлен или не настроен');
  const raw=(d.edges||[]).map(e=>(e>>1)+' мс '+(e%2?'↑':'↓')).join(' · ');
  text('traceInfo',d.buttonPin>=0?'GPIO '+d.buttonPin+' · выборка в цикле, быстрые импульсы могут быть пропущены. '+raw:'Для выбора GPIO сначала нажмите кнопку');
  text('snoozeInfo',d.snoozeSec?'Повтор через '+d.snoozeSec+' с':'');
  text('feedInfo',d.lines?.length?'Линий '+d.lines.length+(d.feedLimited?' · сработал предел':''):'Активен общий расчёт');
  text('diffs',d.diffMa?.length?'INA226 минус модель, мА, последнее первым · '+d.diffMa.join(', '):'');
  if(d.locked)notice('Блокировка включена. Удерживайте и отпустите кнопку лампы.');
  if(!d.locked&&$('message').textContent.startsWith('Блокировка включена'))notice('Доступ восстановлен');
  collect(d);
}
function instrument(){
  const [ctx,w,h]=canvas('oe'),blank=value('blank');
  for(let i=0;i<32;i++){
    ctx.fillStyle=Math.abs(i-15.5)<blank?'#ffb465':'#63dbc5';
    ctx.fillRect(i*w/32,h*.25,w/32-1,h/2);
  }
  const measured=value('measuredHz'),fps=value('videoFps');
  const parts=['Оранжевый участок — гашение OE в модели'];
  if(measured>0&&$('measuredHz').checkValidity()){
    const periods=Math.floor(measured/(2*fps));
    parts.push('Прибор '+measured+' Гц');
    if(periods>0)parts.push('Для '+fps+' кадр/с проверьте выдержку '+(1000*periods/measured).toFixed(2)+' мс, '+periods+' полных периодов');
    else parts.push('Частота мала для половины длительности кадра');
  }else parts.push('Частота сканирования не измерена');
  if(data.hub)parts.push('Буфер эффекта '+(data.db?'двойной':'одинарный'));
  text('instrument',parts.join(' · '));
}
const benchFields=['depth','mhz','blank','measuredHz','videoFps','revision','verifiedRows'];
for(const id of benchFields)$(id).addEventListener('input',instrument);
function profile(){
  return Object.fromEntries(['profile',...benchFields].map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));
}
$('profile').onchange=()=>{$('verifiedRows').checked=false;$('measuredHz').value='';$('revision').value='';dma()};
$('profileWrite').onclick=()=>{
  if(benchFields.every(k=>$(k).reportValidity()))store('bench-'+$('profile').value,profile());
};
$('profileRead').onclick=()=>{restore('bench-'+$('profile').value,benchFields);dma()};
let measuring=null;
$('sampleShow').onclick=()=>{
  if(!data.hub||data.clockHz<1||!data.drawFps)return notice('Нужна работающая панель HUB75');
  if([data.w,data.h].join(',')!==$('profile').value)return notice('Выберите профиль той же геометрии');
  measuring={clockHz:data.clockHz,profile:profile(),samples:[],lastMs:data.uptime};
  text('logInfo','Запись десяти отсчётов. Не меняйте конфигурацию.');
};
function collect(d){
  if(!measuring)return;
  const m=measuring;
  if(!d.hub||!d.drawFps||d.clockHz!==m.clockHz||d.uptime<=m.lastMs||d.uptime-m.lastMs>5000||JSON.stringify(m.profile)!==JSON.stringify(profile())){
    measuring=null;text('logInfo','Серия прервана. Проверьте состояние и начните снова.');return;
  }
  m.lastMs=d.uptime;
  m.samples.push(d.showUs);
  text('logInfo','Записано '+m.samples.length+' из 10');
  if(m.samples.length===10){
    m.meanUs=Math.round(m.samples.reduce((s,v)=>s+v,0)/m.samples.length);
    log.push(m);measuring=null;
    text('logInfo',log.map(v=>(v.clockHz/1e6).toFixed(2)+' МГц · '+v.meanUs+' мкс').join(' / '));
  }
}
$('logExport').onclick=()=>download('hub75-bench',{profile:profile(),runs:log});
$('calReset').onclick=()=>{
  if(waiting)return;
  sample=null;calibration.length=0;
  text('calRun','Начать с 2 из 255');text('calInfo','Проверьте ток холостого хода перед измерением');
};
$('calRun').onclick=async()=>{
  if(waiting||sample)return;
  if(!data.hub||!data.capMa||!data.fullMa)return notice('Проверьте лимит и ток полного белого поля HUB75');
  const level=levels[calibration.length],rated=value('rated')*1000;
  if(!level)return notice('Серия завершена. Сохраните измерения.');
  const previous=calibration.at(-1);
  const estimate=Math.max(data.fullMa,previous?.estimate||0)*level/255;
  if(!(rated>0)||estimate>.8*Math.min(rated,data.capMa))return notice('Остановлено. Проверьте запас тока питания.');
  if(data.requested<level)return notice('Ручная яркость ниже тестового уровня. Проверьте питание.');
  waiting=true;
  try{
    if(!await send({test:6,level},'Белое поле на три секунды. Измерьте ток.'))return;
    await new Promise(resolve=>setTimeout(resolve,1400));
    const d=await request();
    if(d.test!==6||d.out!==level||d.testLevel!==level||d.limited)throw Error();
    sample={level,actual:d.out,estimateMa:d.estimateMa,ina226:d.amps??null};
    $('calRead').value='';
    text('calInfo','Подтверждён уровень '+level+' из 255. Введите показания прибора.');
  }catch{notice('Нет подтверждения уровня. Точку нужно повторить.')}
  finally{waiting=false}
};
$('calRecord').onclick=()=>{
  if(!sample)return notice('Сначала выполните тест уровня');
  const ma=value('calRead');
  if(!ma||!$('calRead').reportValidity())return;
  const estimate=Math.ceil(ma*255/sample.level);
  calibration.push({...sample,ma,estimate});
  sample=null;
  const next=levels[calibration.length];
  text('calRun',next?'Тест '+next+' из 255':'Измерения завершены');
  text('calInfo','Белое поле, прогноз для уровня 255 · '+estimate+' мА. Значения не применяются автоматически.');
};
$('calExport').onclick=()=>download('panel-current',{calibration,diffMa:data.diffMa||[]});
makeMap();power();gradient();dma();poll();
