'use strict';
// Local, opt-in batches. Device.write sends a single explicit value per endpoint.
// Each preview is invalidated when the user leaves or selects different rooms.
const Groups=(()=>{
 let route=[],rows=[],draft=[],last=[],selected=[],limit=100,threshold=1,working=false;
 let scope=0,op='on',pickedFloor='',pickedTag='',previewAt=0;
 const all=()=>db.projects.filter(p=>p.kind==='fire');
 const project=id=>all().find(p=>p.id===id);
 const active=()=>selected.map(project).filter(Boolean);
 const pct=n=>Math.round(100*n/255);
 const clamp=(v,hi=100)=>Math.min(hi,Math.max(0,v));
 const stamp=()=>new Date().toTimeString().slice(0,5);
 const enabled=p=>!(p.skipUntil>Date.now());
 const tagList=p=>p.tags||[];
 const unit=(p,level)=>Math.min(Math.floor(limit*255/100),Math.round(clamp(level+(p.offset||0))*255/100));
 const cmd=(key,title,primary=false)=>btn('group:'+key,title,primary?'primary':'outline');
 const select=(id,title,items,value='')=>'<label>'+title+'<select id="'+id+'">'+items.map(([key,name])=>'<option value="'+esc(key)+'" '+(key===value?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>';
 const roles={on:'Включить',off:'Выключить',absolute:'Яркость',relative:'Относительная яркость',pair:'Встречная яркость',color:'Свой цвет Studio',sleep:'Таймер сна',copy:'Скопировать параметр',restore:'Вернуть предыдущие значения'};
 function panel(title,body){
  ++scope;
  sheet(title,'<div id="groupPanel">'+body+'</div>');
 }
 function live(epoch){return epoch===scope&&!!$('#groupPanel')}
 function fields(p={}){
  p=p||{};
  return '<details><summary>Группы и часы покоя</summary>'+
   input('floor','Этаж или зона',p.floor||'',30)+input('tags','Метки через запятую',tagList(p).join(', '),120)+
   numberField('offset','Поправка общей яркости, п. п.',p.offset||0,-100,100)+
   '<div class="two"><label>Покой с<input type="time" id="quietFrom" value="'+esc(p.quietFrom||'')+'"></label>'+
   '<label>Покой до<input type="time" id="quietTo" value="'+esc(p.quietTo||'')+'"></label></div>'+
   '<small>По местному времени телефона. Перед отправкой приложение покажет предупреждение.</small>'+
   input('lightNote','Заметка о текущем режиме',p.lightNote||'',90)+'</details>';
 }
 function saveFields(p){
  p.floor=$('#floor').value.trim();
  p.tags=Array.from(new Set($('#tags').value.toLowerCase().split(',').map(s=>s.trim()).filter(Boolean)));
  p.offset=clamp(Math.round(Number($('#offset').value))+100,200)-100;
  p.quietFrom=$('#quietFrom').value;p.quietTo=$('#quietTo').value;p.lightNote=$('#lightNote').value.trim();
 }
 function quiet(p){
  const a=p.quietFrom,b=p.quietTo,t=stamp();
  return a&&b&&a!==b&&(a<b?t>=a&&t<b:t>=a||t<b);
 }
 function context(p){
  const labels=[p.floor,tagList(p).join(', '),p.offset?'Поправка '+(p.offset>0?'+':'')+p.offset+' п. п.':'',
   p.quietFrom&&p.quietTo?(quiet(p)?'Сейчас часы покоя · ':'Покой · ')+p.quietFrom+'–'+p.quietTo:'',
   !enabled(p)?'Пропуск до '+new Date(p.skipUntil).toLocaleTimeString('ru-RU'):'',p.lightNote];
  return labels.filter(Boolean).map(esc).join(' · ');
 }
 function open(){
  if(working)return toast('Дождитесь окончания предыдущей операции');
  selected=[];limit=100;threshold=1;pickedFloor='';pickedTag='';
  list();
 }
 function list(){
  const lamps=all();
  if(!lamps.length)return panel('Общее управление','<p>Добавьте проект FireLamp. Для групп нужны реальные лампы в одной локальной сети.</p>'+pick('make:fire','plus','Подключить лампу'));
  const filters=(key,title,options,chosen)=>select(key,title,[['','Все'],...Array.from(new Set(options.filter(Boolean)),v=>[v,v])],chosen);
  panel('Общее управление','<p class="help">Укажите этаж, метки и поправку яркости в настройках проекта. Выбор ниже временный. Адреса проверяются до отправки.</p>'+
   '<div class="two">'+filters('filterFloor','Этаж',lamps.map(p=>p.floor),pickedFloor)+filters('filterTag','Метка',lamps.flatMap(tagList),pickedTag)+'</div>'+
   '<div class="two">'+cmd('include','Добавить видимые')+cmd('clear','Снять всё')+'</div><div id="members"></div>'+
   '<p id="selection" role="status"></p>'+cmd('scan','Проверить выбранные',true)+
   cmd('rename','Пронумеровать выбранные')+cmd('walk','Ручной обход')+cmd('plan','План дома')+
   (db.brightnessSnapshot?.length?cmd('undo','Вернуть сохранённую яркость'):''));
  const filter=()=>{pickedFloor=$('#filterFloor').value;pickedTag=$('#filterTag').value;members()};
  $('#filterFloor').onchange=filter;$('#filterTag').onchange=filter;
  members();
 }
 function visible(){return all().filter(p=>(!pickedFloor||p.floor===pickedFloor)&&(!pickedTag||tagList(p).includes(pickedTag)))}
 function members(){
  const items=visible();
  $('#members').innerHTML=items.map(p=>'<article class="member"><label class="check"><input type="checkbox" data-room="'+p.id+'" '+(selected.includes(p.id)?'checked':'')+'><strong>'+esc(p.name)+'</strong></label>'+
   '<small>'+context(p)+'</small><div class="groupButtons">'+
   btn('group:skip:'+p.id,enabled(p)?'Пропустить 30 мин':'Вернуть','link')+
   btn('group:comfort:'+p.id,'Комфорт','link')+btn('cfg:'+p.id,'Настроить','link')+'</div></article>').join('')||'<p>По фильтру комнат нет.</p>';
  $('#members').onchange=e=>{
   const id=e.target.dataset.room;
   if(!id)return;
   selected=e.target.checked?[...selected,id]:selected.filter(v=>v!==id);summary();
  };
  summary();
 }
 function summary(){
  const p=active(),unique=new Set(p.map(x=>new URL(x.base).origin));
  $('#selection').textContent='Выбрано · '+p.length+' из '+all().length+(unique.size<p.length?' · совпадений адреса '+(p.length-unique.size):'')+
   (p.length?' · '+p.map(x=>x.name).join(', '):'');
 }
 function reason(error){
  if(error.status===0)return 'Нет ответа в срок';
  if(error.status>0)return 'Отказ HTTP '+error.status;
  return 'Ответ не распознан';
 }
 function skip(p){return !enabled(p)?'Пропуск до '+new Date(p.skipUntil).toLocaleTimeString('ru-RU'):''}
 async function batch(items,epoch,fn){
  working=true;
  let index=0;
  async function worker(){
   while(index<items.length&&live(epoch)&&!document.hidden){
    const i=index++;
    await fn(items[i],i);
   }
  }
  try{await Promise.all([worker(),worker(),worker()]);}
  finally{working=false}
 }
 async function scan(restore=false,operation='absolute'){
  if(!active().length)return toast('Выберите одну или несколько ламп');
  if(busy||working)return toast('Дождитесь ответа пульта');
  panel('Проверка ламп','<p>Читаем состояние. Команды не отправляются.</p><p id="scanned"></p>');
  const epoch=scope,seen=new Set();let count=0;
  rows=active().map(p=>{
   let note=skip(p);
   const origin=new URL(p.base).origin;
   if(!note&&seen.has(origin))note='Повтор адреса';
   if(!note)seen.add(origin);
   return {p,note,base:p.base,origin};
  });
  await batch(rows,epoch,async row=>{
   try{
    if(!row.note)row.state=await Device.read(row.p,request,!restore&&seen.size===2);
   }catch(error){row.note=reason(error)}
   if(live(epoch))$('#scanned').textContent=++count+' из '+rows.length;
  });
  if(!live(epoch))return;
  if(document.hidden)return list();
  op=restore?'restore':operation;configure();
 }
 function description(r){
  const s=r.state;
  return !s?r.note||'Проверка прервана':(s.on?'Свет включён':'Выключено')+' · '+pct(s.bri)+'%'+(Device.isMini(r.p)?' · Mini':'color' in s?' · Studio':'');
 }
 function summaryRows(items){
  return items.map(r=>'<article class="member"><strong>'+esc(r.p.name)+'</strong><small>'+esc(r.report||description(r))+'</small><small>'+context(r.p)+'</small></article>').join('');
 }
 const ready=()=>rows.filter(r=>r.state&&enabled(r.p));
 function configure(){
  const count=ready().length,lit=ready().filter(r=>r.state.on).length;
  const unique=new Set(rows.map(r=>r.origin)).size;
  const options=Object.entries(roles).filter(([k])=>op==='restore'?k==='restore':
   k!=='restore'&&(!['copy','pair'].includes(k)||count===2)&&(k!=='color'||ready().some(r=>'color' in r.state)));
  if(!options.some(([k])=>k===op))op='absolute';
  panel('Управление группой','<p><b>Включено · '+lit+' из '+unique+'</b> · ответили '+count+'</p>'+
   summaryRows(rows)+(count?(count===2?cmd('compare','Сравнить комнаты'):'')+
   select('groupOp','Действие',options,op)+'<div id="operation"></div>'+
   '<div class="two">'+numberField('ceiling','Предел, %',limit,1,100)+numberField('minimum','Мин. ответов',Math.min(threshold,unique),1,unique)+'</div>'+
   '<small>Ограничение действует до выхода из общего управления. Перед включением проверьте текущую яркость.</small>'+
   cmd('review','Проверить команду',true):'<p>Доступных ламп нет.</p>')+cmd('back','Изменить выбор'));
  if(count){
   $('#groupOp').onchange=()=>{op=$('#groupOp').value;form()};form();
  }
 }
 function form(){
  const pairs=ready();
  const anyMini=pairs.some(r=>Device.isMini(r.p)),onlyMini=pairs.every(r=>Device.isMini(r.p));
  const properties=[['bri','Яркость'],['sleep','Таймер сна']];
  if(op==='copy'&&pairs.length===2){
   for(const key of ['sx','ix']){
    if(Device.controlCopy(pairs[0].p,pairs[1].p,key))properties.push([key,library[key][0]]);
   }
  }
  const fields={
   absolute:numberField('amount','Яркость, %',30,0,100)+'<small>Применяются поправки комнат.</small>',
   relative:numberField('amount','Доля текущей яркости, %',50,0,200)+'<small>100% сохраняет исходную яркость. 50% уменьшает её вдвое.</small>',
   sleep:numberField('amount','Минут до выключения, 0 отменяет таймер',30,0,onlyMini?180:1440)+
    (anyMini?'<small>Mini поддерживает до 180 минут при включённом свете.</small>':''),
   color:'<label>Цвет Studio<input type="color" id="groupColor" value="#e79040"></label><small>Для включённых ламп Pro со Studio. Собственный цвет заменит текущий показ.</small>',
   copy:select('source','Источник',pairs.map(r=>[r.p.id,r.p.name]))+select('property','Копировать только',properties)+'<small>Регуляторы эффекта доступны только для совместимых Pro с одним и тем же эффектом.</small>',
   restore:'<p>Восстановятся уровни последней группы на совпадающих адресах. Остальные параметры не меняются.</p>',
   pair:pairs.map(({p},i)=>rangeField('pair'+i,esc(p.name),50,0,100,'%')).join('')+'<small>Сумма 100% до применения общего предела.</small>'
  };
  $('#operation').innerHTML=fields[op]||'';
  if(op==='pair')pairs.forEach((r,i)=>{
   $('#pair'+i).oninput=()=>{
    const value=+$('#pair'+i).value;
    pairs.forEach((_,j)=>{
     const n=i===j?value:100-value,el=$('#pair'+j);
     el.value=n;el.style.setProperty('--p',n+'%');el.parentNode.querySelector('output').textContent=n+'%';
    });
   };
  });
 }
 function compare(){
  const [a,b]=ready();if(!a||!b)return list();
  // The same numerical index can denote unrelated effects on Mini and ESP32.
  const fx=(s,p)=>s.fx==null?'—':Device.isMini(p)?'Mini №'+s.fx:s.fx;
  const pairs=[['Питание',s=>s.on?'Вкл.':'Выкл.'],['Яркость',s=>s.bri+'/255'],['Таймер',s=>s.sleep+' мин'],['Эффект',fx],['Цвет',s=>s.color||'—']];
  panel('Сравнение комнат','<label class="check"><input type="checkbox" id="different"> Только различия</label>'+
   '<table><thead><tr><th>Параметр</th><th>'+esc(a.p.name)+'</th><th>'+esc(b.p.name)+'</th></tr></thead><tbody>'+
   pairs.map(([name,get])=>{
    const left=get(a.state,a.p),right=get(b.state,b.p);
    return '<tr class="'+(left===right?'same':'different')+'"><td>'+name+'</td><td>'+esc(left)+'</td><td>'+esc(right)+'</td></tr>';
   }).join('')+'</tbody></table>'+cmd('config','К настройкам'));
  $('#different').onchange=e=>overlay.querySelectorAll('.same').forEach(el=>el.hidden=e.target.checked);
 }
 function planned(row){
  const {p,state:s}=row;
  if(!s||!enabled(p))return {...row,note:row.note||skip(p)||'Нет данных'};
  const cap=Device.ceiling(p,limit);
  const aboveCap=s.bri>cap&&!Device.sameBrightness(p,cap,s.bri);
  let key='bri',value,amount=Number($('#amount')?.value);
  switch(op){
   case 'relative':value=Math.round(s.bri*amount/100);break;
   case 'absolute':value=unit(p,amount);break;
   case 'pair':value=Math.round(Number($('#pair'+ready().indexOf(row)).value)*255/100);break;
   case 'sleep':key='sleep';value=amount;break;
   case 'on':case 'off':
    key='on';value=op==='on';
    if(value&&Device.firstLevel(p,limit,s.bri)===0)return {...row,note:'Яркость или предел ниже первого шага лампы'};
    break;
   case 'color':
    if(!('color' in s)||!s.on||aboveCap)return {...row,note:'Нужны Studio, питание и допустимая яркость'};
    key='color';value=$('#groupColor').value;break;
   case 'copy':{
    const from=ready().find(r=>r.p.id===$('#source').value);
    if(!from||row===from)return {...row,note:'Источник'};
    key=$('#property').value;
    if(key==='bri'||key==='sleep'){value=from.state[key];break}
    const control=Device.controlCopy(from.p,p,key);
    if(!control)return {...row,note:'Нет совместимого регулятора'};
    return {...row,key,control,value:control.value};
   }
   case 'restore':{
    const prev=db.brightnessSnapshot?.find(item=>item.id===p.id&&item.base===p.base);
    if(!prev)return {...row,note:'Адрес изменился'};
    value=prev.bri;break;
   }
  }
  if(key==='bri')value=Math.min(cap,value);
  if(Device.isMini(p)){
   if(key==='bri'&&value===0)return {...row,note:'Для выключения Mini выберите «Выключить»'};
   if(key==='sleep'&&value>180)return {...row,note:'Таймер Mini поддерживает до 180 минут'};
   if(key==='sleep'&&value&&!s.on)return {...row,note:'Для таймера включите Mini'};
  }
  return {...row,key,value};
 }
 function label(r){
  if(!r.key)return 'Пропуск · '+r.note;
  if(r.control)return library[r.key][0]+' · '+r.control.previous+' → '+r.value;
  if(r.key==='bri')return 'Яркость · '+pct(r.state.bri)+'% → '+pct(r.value)+'%';
  if(r.key==='on'){
   const level=Device.firstLevel(r.p,limit,r.state.bri);
   return !r.value?'Выключить свет':level===undefined?'Включить свет':'Включить свет · '+pct(level)+'%';
  }
  if(r.key==='sleep')return 'Таймер · '+r.value+' мин';
  return 'Studio · '+r.value;
 }
 function review(){
  const invalidField=Array.from(overlay.querySelectorAll('input[type=number]')).find(el=>!el.value||!el.validity.valid);
  if(invalidField)return invalid(invalidField.id,'Укажите целое число в заданном диапазоне');
  limit=+$('#ceiling').value;threshold=+$('#minimum').value;
  draft=rows.map(planned);
  preview();
 }
 function preview(){
  previewAt=Date.now();
  const sendable=draft.filter(r=>r.key);
  const weak=ready().length<threshold;
  panel('Перед отправкой',summaryRows(draft.map(r=>({...r,report:label(r)})))+
   (draft.some(r=>r.key&&quiet(r.p))?'<p class="alert">Сейчас часы покоя. Проверьте список комнат.</p>':'')+
   (weak?'<p class="alert">Ответили '+ready().length+' из требуемых '+threshold+'.</p><label class="check"><input id="proceed" type="checkbox"> Продолжить без остальных</label>':'')+
   (sendable.length?cmd('send','Подтвердить · '+sendable.length,true):'<p>Некому отправить команду.</p>')+cmd('config','Вернуться'));
 }
 async function deliver(){
  if(working||($('#proceed')&&!$('#proceed').checked))return toast('Подтвердите неполную готовность');
  if(Date.now()-previewAt>60000)return toast('Прошло больше минуты. Проверьте лампы заново.');
  // Group power-on also sends a brightness, limited by the first-use and session ceilings.
  const levels=draft.filter(r=>r.key==='bri'||(r.key==='on'&&r.value));
  if(levels.length&&op!=='restore'&&!draft.some(r=>r.retry)){
   const previous=db.brightnessSnapshot;
   db.brightnessSnapshot=levels.map(r=>({id:r.p.id,base:r.base,bri:r.state.bri}));
   if(!save()){db.brightnessSnapshot=previous;return toast('Снимок не сохранён. Команды не отправлены.')}
  }
  panel('Результат','<p id="completed" role="status">Отправка на выбранные лампы…</p>');
  const epoch=scope;let n=0;
  last=draft.map(r=>({...r,report:r.key?'Не отправлено':label(r)}));
  await batch(last,epoch,async r=>{
   if(!r.key)return;
   const p=r.p;
   if(!enabled(p)||project(p.id)!==p||p.base!==r.base){r.report='Пропуск · настройки изменились';return}
   const entry=record(p,r.key);
   let accepted=false,firstLevel;
   try{
    if(r.control)await r.control.write(request);
    else firstLevel=await Device.write(p,r.key,r.value,request,limit,r.state.bri);
    accepted=true;
    await new Promise(resolve=>setTimeout(resolve,260));
    const s=await Device.read(p,request,!!r.control);
    r.ok=r.control?r.control.confirmed():confirmed(p,r.key,r.value,s,firstLevel);
    r.report=r.ok?'Подтверждено':'Значение отличается';
    reportWidget(p,s);
    if(current===p&&p.base===r.base){data=s;connected=true;latestError=''}
   }catch(e){r.report=(accepted?'Нет подтверждения · ':'')+reason(e)}
   entry.result=r.report;
   if(live(epoch))$('#completed').textContent='Проверено · '+(++n);
  });
  if(!live(epoch))return;
  const failures=last.filter(r=>r.key&&!r.ok);
  panel('Результат',summaryRows(last)+
   (failures.length?'<h3>Повторить только выбранные</h3>'+failures.map(r=>'<label class="check"><input type="checkbox" data-retry="'+r.p.id+'"> '+esc(r.p.name)+'</label>').join('')+cmd('retry','Проверить повтор'):'')+
   (db.brightnessSnapshot?.length?cmd('undo','Вернуть сохранённую яркость'):'')+cmd('back','К списку'));
  if(page==='home')render();
 }
 function retry(){
  const ids=Array.from(overlay.querySelectorAll('[data-retry]:checked'),el=>el.dataset.retry);
  const chosen=last.filter(r=>r.key&&!r.ok&&ids.includes(r.p.id));
  if(!chosen.length)return toast('Выберите неподтверждённые лампы');
  draft=chosen.map(r=>({...r,retry:true}));preview();
 }
 function rename(){
  if(!active().length)return toast('Выберите лампы в порядке нумерации');
  panel('Нумерация проектов',input('prefix','Общее имя','Лампа',21)+'<div id="names"></div>'+cmd('applyNames','Применить имена',true));
  $('#prefix').oninput=()=>$('#names').innerHTML=active().map((p,i)=>'<p>'+esc(p.name)+' → '+esc($('#prefix').value.trim())+' '+(i+1)+'</p>').join('');
  $('#prefix').oninput();
 }
 function walk(){
  if(!route.length)route=all().map(p=>p.id);
  const queue=route.map(project).filter(p=>p&&!p.walked);
  panel('Проверка комнат','<b>Осталось · '+queue.length+'</b>'+
   queue.map(p=>pick('group:done:'+p.id,'check',(route.indexOf(p.id)+1)+'. '+p.name,'Отметить проверенной')).join('')+
   '<h3>Проверены</h3>'+all().filter(p=>p.walked).map(p=>pick('group:done:'+p.id,'refresh',p.name,'Вернуть в очередь')).join('')+
   cmd('reset','Начать обход заново')+cmd('back','К списку'));
 }
 // Photos are scaled and re-encoded locally. Keep the bitmap outside the project
 // database so routine writes never duplicate an image. Points are fractions.
 const planKey=()=>'firelamp.layout.jpeg'+(db.spaceId&&db.spaceId!=='main'?'.'+db.spaceId:'');
 function plan(){
  let image='';
  try{image=localStorage.getItem(planKey())||''}catch{}
  if(!db.points)db.points=[];
  panel('План дома','<p class="help">Фотография хранится на телефоне. Выберите лампу и коснитесь плана, чтобы поставить метку. Выбор на плане сам по себе не отправляет команд.</p>'+
   '<label>План PNG или JPEG до 2 МБ<input type="file" id="floorImage" accept="image/png,image/jpeg"></label>'+
   (image?'<div class="two">'+select('planMode','Режим',[['select','Выбор'],['box','Рамка'],['place','Разметка']])+
    select('scalePlan','Масштаб',[['100','100%'],['150','150%'],['200','200%']])+'</div>'+
    '<div id="markTools" hidden>'+select('assignment','Метка',[['planned','Будущая лампа'],...all().map(p=>[p.id,p.name])])+'<div id="assignList"></div></div>'+
    '<div class="planScroll"><div id="floorMap"><img alt="План помещения"><div id="markers"></div><div id="rectangle" hidden></div></div></div>'+
    '<p id="selection"></p>'+cmd('back','К выбранным лампам',true)+cmd('erasePlan','Удалить план и точки'):''));
  $('#floorImage').onchange=async e=>{
   const file=e.target.files?.[0];
   if(!file)return;
   if(file.size>2097152||!['image/jpeg','image/png'].includes(file.type))return toast('Выберите PNG или JPEG до 2 МБ');
   let bmp;
   try{
    bmp=await createImageBitmap(file);
    if(!e.target.isConnected)return;
    const c=document.createElement('canvas'),factor=Math.min(1,1024/Math.max(bmp.width,bmp.height));
    c.width=Math.max(1,Math.round(bmp.width*factor));c.height=Math.max(1,Math.round(bmp.height*factor));
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    const src=c.toDataURL('image/jpeg',.75);
    if(!src.startsWith('data:image/jpeg'))throw Error();
    localStorage.setItem(planKey(),src);plan();
   }catch{toast('Не удалось открыть план. Проверьте файл и свободную память.')}
   finally{bmp?.close()}
  };
  if(!image)return;
  const map=$('#floorMap'),rect=$('#rectangle'),mode=$('#planMode');
  map.querySelector('img').src=image;
  const place=()=>mode.value==='place';
  const target=()=>$('#assignment').value;
  function draw(){
   $('#markers').innerHTML=db.points.map((pt,i)=>{
    const p=project(pt.id);
    return '<button type="button" data-location="'+i+'" class="marker'+(selected.includes(pt.id)?' chosen':'')+'" style="left:'+pt.x*100+'%;top:'+pt.y*100+'%" aria-label="'+esc(p?.name||'Будущая лампа')+'">'+(p?all().indexOf(p)+1:'?')+'</button>';
   }).join('');
   $('#assignList').innerHTML=db.points.map((pt,i)=>'<div class="row"><span>'+(i+1)+'. '+esc(project(pt.id)?.name||'Будущая лампа')+'</span>'+
    btn('group:dropPoint:'+i,'Убрать','link')+'</div>').join('');
   $('#markTools').hidden=!place();
   map.classList.toggle('boxMode',mode.value==='box');
   summary();
  }
  function assign(i){
   const id=target();
   if(id!=='planned'&&db.points.some((pt,n)=>n!==i&&pt.id===id))return toast('Лампа уже на плане. Уберите прежнюю точку.');
   db.points[i].id=id;save();draw();
  }
  $('#assignList').onclick=e=>{
   const b=e.target.closest('[data-action]');
   if(b){e.stopPropagation();db.points.splice(Number(b.dataset.action.split(':')[2]),1);save();draw()}
  };
  mode.onchange=draw;
  $('#scalePlan').onchange=e=>map.style.width=e.target.value+'%';
  const point=e=>{
   const r=map.getBoundingClientRect();
   return {x:clamp((e.clientX-r.left)/r.width,1),y:clamp((e.clientY-r.top)/r.height,1)};
  };
  map.onclick=e=>{
   if(mode.value==='box')return;
   const at=e.target.closest('[data-location]')?.dataset.location;
   if(place()){
    if(at!=null)return assign(+at);
    const id=target();
    if(id!=='planned'&&db.points.some(pt=>pt.id===id))return toast('Лампа уже на плане');
    if(db.points.length>=120)return toast('Достигнут предел 120 точек');
    db.points.push({...point(e),id});save();draw();return;
   }
   if(at==null)return;
   const id=db.points[at].id;
   if(!project(id))return toast('В режиме разметки назначьте проект этой точке');
   selected=selected.includes(id)?selected.filter(x=>x!==id):selected.concat(id);
   draw();
  };
  let from;
  function box(e){
   const to=point(e);
   return [Math.min(from.x,to.x),Math.min(from.y,to.y),Math.max(from.x,to.x),Math.max(from.y,to.y)];
  }
  map.onpointerdown=e=>{
   if(mode.value!=='box'||!e.isPrimary)return;
   map.setPointerCapture(e.pointerId);from=point(e);map.onpointermove(e);
  };
  map.onpointermove=e=>{
   if(!from||!e.isPrimary)return;
   const [x,y,X,Y]=box(e);
   rect.hidden=false;
   Object.assign(rect.style,{left:x*100+'%',top:y*100+'%',width:(X-x)*100+'%',height:(Y-y)*100+'%'});
  };
  map.onpointercancel=()=>{from=null;rect.hidden=true};
  map.onpointerup=e=>{
   if(!from||!e.isPrimary)return;
   const [x,y,X,Y]=box(e);
   selected=db.points.filter(pt=>project(pt.id)&&pt.x>=x&&pt.x<=X&&pt.y>=y&&pt.y<=Y).map(pt=>pt.id);
   map.onpointercancel();draw();
  };
  draw();
 }
 function comfort(p){
  const bands=p.comfort||[];
  const lo=Math.max(0,...bands.map(b=>b.low)),hi=Math.min(100,...bands.map(b=>b.high));
  panel('Комфортная яркость','<p>'+esc(p.name)+' · пожелания хранятся только на этом телефоне.</p>'+
   bands.map((b,i)=>'<div class="row"><span>'+esc(b.name)+' · '+b.low+'–'+b.high+'%</span>'+btn('group:removeBand:'+i,'Убрать','link')+'</div>').join('')+
   (bands.length?(hi<lo?'<p>Общего диапазона нет.</p>':'<p>Общий диапазон · '+lo+'–'+hi+'%</p><div class="meter"><i style="margin-left:'+lo+'%;width:'+Math.max(.5,hi-lo)+'%"></i></div>'):'')+
   input('resident','Имя или инициалы','',18)+'<div class="two">'+numberField('low','От, %',15,0,100)+numberField('high','До, %',60,0,100)+'</div>'+
   cmd('addBand:'+p.id,'Записать пожелание',true)+cmd('back','К списку'));
  overlay.querySelectorAll('[data-action^="group:removeBand:"]').forEach(b=>b.onclick=e=>{
   e.stopPropagation();bands.splice(+b.dataset.action.split(':')[2],1);save();comfort(p);
  });
 }
 function act(key,id){
  const p=project(id);
  if(working)return;
  switch(key){
   case 'include':selected=Array.from(new Set([...selected,...visible().map(p=>p.id)]));members();break;
   case 'clear':selected=[];members();break;
   case 'skip':if(p){p.skipUntil=enabled(p)?Date.now()+1800000:0;save();members()}break;
   case 'scan':scan();break;
   case 'undo':selected=(db.brightnessSnapshot||[]).map(s=>s.id);scan(true);break;
   case 'compare':compare();break;
   case 'config':configure();break;
   case 'review':review();break;
   case 'send':deliver();break;
   case 'retry':retry();break;
   case 'back':list();break;
   case 'rename':rename();break;
   case 'applyNames':
    if(!$('#prefix').value.trim())return invalid('prefix','Введите общее имя');
    active().forEach((p,i)=>p.name=$('#prefix').value.trim()+' '+(i+1));save();render();list();break;
   case 'walk':route=all().map(p=>p.id);walk();break;
   case 'done':if(p){p.walked=!p.walked;save();walk()}break;
   case 'reset':all().forEach(p=>delete p.walked);save();walk();break;
   case 'plan':plan();break;
   case 'erasePlan':panel('Удалить план?',cmd('wipe','Удалить изображение и разметку')+cmd('plan','Отмена'));break;
   case 'wipe':localStorage.removeItem(planKey());db.points=[];save();list();break;
   case 'comfort':comfort(p);break;
   case 'addBand':{
    const name=$('#resident').value.trim();
    if(!name)return invalid('resident','Укажите инициалы');
    const low=+$('#low').value,high=+$('#high').value;
    if(!$('#low').value||!$('#high').value||!$('#low').validity.valid||!$('#high').validity.valid||low>high)return invalid('low','Проверьте границы от 0 до 100');
    p.comfort=[...(p.comfort||[]).filter(b=>b.name!==name),{name,low,high}];save();comfort(p);break;
   }
  }
 }
 function leaving(ids){
  if(working||busy)return toast('Дождитесь ответа пульта');
  selected=all().filter(p=>ids.includes(p.id)).map(p=>p.id);
  limit=100;threshold=1;pickedFloor='';pickedTag='';scan(false,'off');
 }
 function preset(ids){
  if(working)return toast('Дождитесь окончания операции');
  selected=all().filter(p=>ids.includes(p.id)).map(p=>p.id);
  limit=100;threshold=1;pickedFloor='';pickedTag='';list();
 }
 return {open,act,fields,saveFields,context,leaving,preset};
})();
