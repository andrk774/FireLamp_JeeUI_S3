'use strict';
// Phone-only settings stay local. Only standard station fields cross the lamp API.
window.RadioPhone=(()=>{
 function enrich(row,item,validate){
  const folder=String(row.folder||'').trim().slice(0,30);
  if(folder)item.folder=folder;
  if(/^[a-f0-9]{24}$/.test(row.meter))item.meter=row.meter;
  if(Number.isInteger(row.retry)&&row.retry>0&&row.retry<=4){
   item.retry=row.retry;
   item.interval=[3,10,30,60].includes(row.interval)?row.interval:10;
  }
  if(row.show&&Number.isInteger(row.show.days)&&row.show.days>0&&row.show.days<128&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.show.time)){
   item.show={days:row.show.days,time:row.show.time};
   if(/^\d{4}-\d{2}-\d{2}$/.test(row.show.last))item.show.last=row.show.last;
  }
  if(Number.isInteger(row.order)&&row.order>=0&&row.order<=12)item.order=row.order;
  if(Number.isInteger(row.trim)&&row.trim>=-12&&row.trim<=6&&row.trim)item.trim=row.trim;
  if(row.backup){
   const backup=validate({url:row.backup,name:item.name}).url;
   if(backup===item.url)throw Error('Резервный адрес совпадает с основным.');
   if(item.url.startsWith('https:')&&/^http:/i.test(backup))throw Error('Для защищённого потока нужен HTTPS и в резерве.');
   item.backup=backup;
   if(row.lighter===true)item.lighter=true;
  }
  return item;
 }
 const groups=rows=>[...new Set(rows.map(r=>r.folder).filter(Boolean))];
 function fields(row,rows,esc){
  const names=groups(rows).map(f=>'<option value="'+esc(f)+'"></option>').join('');
  const steps=Array.from({length:19},(_,i)=>'<option value="'+(i-12)+'" '+((row.trim||0)===i-12?'selected':'')+'>'+(i>12?'+':'')+(i-12)+' дБ</option>');
  const pick=(name,label,list)=>'<label>'+label+'<select name="'+name+'">'+list.map(([k,v])=>'<option value="'+k+'" '+(row[name]===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label>';
  return '<details><summary>Передача по расписанию</summary><small>Автозапуск только при открытом разделе «Радио → Телефон». Сменит текущий эфир с выбранной громкостью и расходом трафика. Снимите все отметки для отмены.</small>'+
   '<label>Местное время<input type="time" name="showtime" value="'+(row.show?.time||'08:00')+'"></label>'+
   '<div style="display:flex;flex-wrap:wrap;gap:10px">'+['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((d,i)=>'<label class="rd-check"><input name="day'+i+'" type="checkbox" '+(row.show?.days&(1<<i)?'checked':'')+'>'+d+'</label>').join('')+'</div></details>'+
   pick('order','Порядок кнопок назад и вперёд на этом телефоне',[[-1,'Как в списке'],[0,'Пропускать'],...Array.from({length:12},(_,i)=>[i+1,i+1])])+
   pick('retry','Повторять при потере связи',[[0,'Без повторов'],[1,'Один раз'],[2,'Дважды'],[3,'Три раза'],[4,'Четыре раза']])+
   pick('interval','Пауза перед повтором',[10,3,30,60].map(v=>[v,v+' с']))+
   '<label>Папка на телефоне<input name="folder" maxlength="30" list="rd-groups" placeholder="Например, Вечер" value="'+esc(row.folder||'')+'"></label>'+
   '<datalist id="rd-groups">'+names+'</datalist>'+
   '<label>Поправка громкости на телефоне<select name="trim">'+steps.join('')+'</select></label>'+
   '<label>Резервный поток на телефоне<input type="url" name="backup" maxlength="320" autocapitalize="none" spellcheck="false" placeholder="Вторая прямая ссылка" value="'+esc(row.backup||'')+'"></label>'+
   '<label class="rd-check"><input type="checkbox" name="lighter" '+(row.lighter?'checked':'')+'>Резерв с меньшим битрейтом. Включать и после трёх пауз буфера</label>'+
   '<small>Необязательно. При обрыве телефон один раз попробует резервный поток. Для проверки установите небольшую громкость.</small>';
 }
 function extras(find){
  const days=Array.from({length:7},(_,i)=>find('[name=day'+i+']').checked?1<<i:0).reduce((n,d)=>n+d);
  const time=find('[name=showtime]').value;
  if(days&&!time)throw Error('Выберите время передачи.');
  return {show:{days,time},order:+find('[name=order]').value,retry:+find('[name=retry]').value,interval:+find('[name=interval]').value,lighter:find('[name=lighter]').checked,folder:find('[name=folder]').value,trim:+find('[name=trim]').value,backup:find('[name=backup]').value.trim()};
 }
 function scheduled(rows,date){
  const pad=n=>String(n).padStart(2,'0');
  const today=date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate());
  const time=pad(date.getHours())+':'+pad(date.getMinutes()),mask=1<<((date.getDay()+6)%7);
  let chosen=-1;
  rows.forEach(({show},i)=>{
   if(!show||!(show.days&mask)||show.time!==time||show.last===today)return;
   // Resolve simultaneous entries once, in station order. Avoid playback loops.
   show.last=today;
   if(chosen<0)chosen=i;
  });
  return chosen;
 }
 function navigate(rows,index,next){
  const ids=rows.map((r,i)=>i).filter(i=>rows[i].order!==0)
    .sort((a,b)=>(rows[a].order??a+1)-(rows[b].order??b+1));
  if(!ids.length)throw Error('Все станции исключены из обхода. Измените порядок в редакторе.');
  const pos=ids.indexOf(index);
  if(pos<0)return ids[next?0:ids.length-1];
  return ids[(pos+(next?1:-1)+ids.length)%ids.length];
 }
 function identify(row){
  if(!row.meter)row.meter=Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');
  return row.meter;
 }
 function panel(opt,button){
  return '<div data-folders class="rd-form" hidden><select aria-label="Папка станций" data-folder></select>'+
   (opt.lamp?'<div class="rd-actions">'+button('copyFolder','Скопировать на лампу')+button('handoff','Передать эфир')+'</div><div data-plan hidden></div>':'')+
   '</div>';
 }
 function paint(find,rows,playing,locked,editor,esc){
  const box=find('[data-folders]'),select=find('[data-folder]');
  if(!box)return;
  const folders=groups(rows);
  const markup='<option value="">Все папки</option>'+folders.map(f=>'<option value="'+esc(f)+'">'+esc(f)+'</option>').join('');
  if(select.dataset.list!==markup){
   const chosen=select.value;
   select.innerHTML=markup;select.dataset.list=markup;
   select.value=folders.includes(chosen)?chosen:'';
  }
  select.hidden=!folders.length;
  select.disabled=locked;
  const transfer=find('[data-rd=handoff]'),copy=find('[data-rd=copyFolder]');
  if(transfer){
   transfer.hidden=!playing;
   copy.hidden=!rows.length;
  }
  box.hidden=!!editor||(!folders.length&&(!transfer||(!rows.length&&!playing)));
  box.querySelectorAll('button').forEach(b=>b.disabled=locked);
 }
 async function preview(handoff,items,api,check,validate){
  if(!items.length)throw Error('Сначала выберите станцию.');
  const rows=items.map(validate);
  const state=await api();
  if(!state?.state)throw Error('Нужна лампа Pro с интернет-радио.');
  const before=check(state.stations);
  const additions=rows.filter(r=>!before.some(t=>t.url===r.url||r.uuid&&t.uuid===r.uuid));
  const next=before.concat(additions.slice(0,12-before.length));
  if(handoff){
   const row=rows[0];
   if(row.uuid)return {tune:{op:'tune',station:row},before,next:before,name:row.name};
   const index=next.findIndex(r=>r.url===row.url);
   if(index<0)throw Error('На лампе нет места для этой ручной ссылки. Освободите одно место.');
   return {tune:{op:'play',index},before,next,name:row.name};
  }
  if(next.length===before.length)throw Error(additions.length?'На лампе заняты все 12 мест.':'Эти станции уже есть на лампе.');
  return {before,next,skip:rows.length-(next.length-before.length)};
 }
 function confirm(plan,name,button,esc){
  const added=plan.next.slice(plan.before.length);
  return '<p>Лампа «'+esc(name)+'»</p>'+
    (added.length?'<p>Будут добавлены '+added.length+' из 12 мест. '+added.map(x=>esc(x.name)).join(' · ')+'.</p>':'')+
    (plan.skip?'<p>Пропущено из-за повторов или лимита мест — '+plan.skip+'.</p>':'')+
    (plan.tune?'<p>Начать «'+esc(plan.name)+'» на лампе с её громкостью? Телефон остановится после подтверждения эфира.</p>':'')+
    '<div class="rd-actions">'+button('commitTransfer','Подтвердить','rd-primary')+button('dismissTransfer','Отмена')+'</div>';
 }
 async function commit(plan,api,check,valid){
  const ensure=()=>{if(!valid())throw Error('Передача отменена.')};
  const call=async action=>{
   ensure();
   const result=await api(action);
   ensure();
   if(action&&result?.ok!==true)throw Error(result?.error||'Лампа не подтвердила команду.');
   return result;
  };
  const same=(state,rows)=>JSON.stringify(check(state.stations))===JSON.stringify(rows);
  if(!same(await call(),plan.before))throw Error('Список лампы изменился. Повторите перенос.');
  if(plan.next.length>plan.before.length){
   await call({op:'save',stations:plan.next});
   if(!same(await call(),plan.next))throw Error('Проверьте список на лампе.');
  }
  if(!plan.tune)return;
  const url=plan.tune.station?.url||plan.next[plan.tune.index].url;
  await call(plan.tune);
  const deadline=Date.now()+20000;
  do{
   const r=await call();
   if(r.state==='playing'&&(r.preview||r.stations?.[r.index])?.url===url)return;
   if(r.state==='error')throw Error(r.error||'Лампа не запустила эфир.');
   await new Promise(resolve=>setTimeout(resolve,800));
  }while(Date.now()<deadline);
  throw Error('Нет подтверждения эфира. Проверьте лампу, она может подключиться позже.');
 }
 const historyKey='firelamp.radio.listens.v1';
 // Local history is explicitly opt-in. Never save full stream URLs here.
 function journal(){
  let data={days:0,events:[]},last='';
  try{
   const saved=JSON.parse(localStorage.getItem(historyKey));
   if([1,7,30].includes(saved?.days)&&Array.isArray(saved.events)){
    data=saved;prune();
   }
  }catch(ignore){}
  function prune(){
   data.events=data.events.filter(e=>e&&typeof e.name==='string'&&e.time>Date.now()-data.days*86400000).slice(-200);
   if(data.days)localStorage.setItem(historyKey,JSON.stringify(data));
   else localStorage.removeItem(historyKey);
  }
  function listen(row,s){
   if(!data.days||!row||s.state!=='playing'){last='';return}
   const signature=JSON.stringify([row.name,row.uuid,row.meter,s.title]);
   if(last===signature)return;
   last=signature;
   const title=String(s.title||'').slice(0,120);
   data.events.push({name:row.name,uuid:row.uuid,id:row.uuid||row.meter,time:Date.now(),title:cleanTitle(title)});
   prune();
  }
  function view(find,esc){
   const out=find('[data-history]');
   if(!out)return;
   out.value=data.days;
   const entries=data.events.filter(e=>e.time>Date.now()-data.days*86400000);
   const selector=find('[data-passport]'),names=new Map();
   for(const e of entries)names.set(e.id||e.name,e.name);
   const options=Array.from(names,([key,name])=>'<option value="'+esc(key)+'">'+esc(name)+'</option>').join('');
   selector.parentElement.hidden=!options;
   if(selector.dataset.list!==options){
    const value=selector.value;
    selector.innerHTML=options;selector.dataset.list=options;
    if(names.has(value))selector.value=value;
   }
   const counts=passport(entries,selector.value);
   find('[data-recent]').innerHTML=entries.slice(-10).reverse().map(e=>
    '<p>'+esc(new Date(e.time).toLocaleString('ru-RU'))+' · '+esc(e.name)+(e.title?' — '+esc(e.title):'')+'</p>').join('');
   find('[data-titles]').innerHTML=!options?'':counts.length?'<b>Разных названий · '+counts.length+'</b>'+
    counts.map(r=>'<p>'+esc(r.title)+' × '+r.n+'</p>').join(''):'У станции ещё нет названий.';
  }
  function heard(item){
   return data.events.some(e=>e.uuid===item.station.uuid&&e.time>Date.now()-data.days*86400000);
  }
  return {listen,view,heard,set(n){data.days=n;last='';prune()},clear(){data.events=[];prune()}};
 }
 function cleanTitle(text){
  const value=String(text||'').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ')
   .replace(/<[^>]*>|\b(?:www\.|https?:\/\/)\S+|\b(?:StreamUrl|ad_id|duration|artist_id)\s*=.*$/gi,' ')
   .replace(/\s+/g,' ').trim().slice(0,120);
  return /(?:token|passw|auth|sig|key)\s*=/i.test(value)?'':value;
 }
 function passport(entries,id){
  const titles=new Map();
  for(const e of entries){
   if((e.id||e.name)!==id)continue;
   const title=cleanTitle(e.title);
   if(!title)continue;
   const key=title.replace(/\s*[-–—]\s*/g,'-').toLowerCase();
   if(!titles.has(key))titles.set(key,{title,n:0});
   titles.get(key).n++;
  }
  return [...titles.values()].sort((a,b)=>b.n-a.n);
 }
 function controls(detail,button,opt){
  return detail('clock','Поток и история',
   '<div data-phase></div><small data-wire></small><label class="rd-check"><input type="checkbox" data-diagnostics>Запоминать качество сохранённых потоков</label>'+
   '<small>Локальные счётчики запуска, ошибок и пауз по каждому адресу. Выключение удалит замеры. Без записи названий и ссылок в статистику.</small>'+
   '<small data-compare></small>'+button('finishSong','Сон после композиции')+
   '<small>Остановка при смене названия или по таймеру. Если таймер не выбран, включится на 30 минут.</small>'+
   '<label>История при открытой панели<select data-history><option value="0">Выкл.</option><option value="1">Сутки</option><option value="7">Неделя</option><option value="30">30 дней</option></select></label>'+
   '<small>На этом телефоне, до 200 записей. Последние десять записей и паспорт выбранной станции. Выключение очищает историю.</small><div data-recent></div>'+
   '<label>Паспорт станции<select data-passport></select></label><div data-titles style="max-height:220px;overflow:auto"></div>'+
   button('clearRecent','Очистить историю'))+
   (opt.studio?detail('lamp','Названия на лампе','<small>Заменит текущий показ Pro бегущей строкой с названием из эфира. Только при открытой панели. При обрыве связи последняя строка может остаться на лампе.</small>'+button('ticker','Показывать на лампе')+'<small data-cast></small>'):'')+
   (window.RadioSpectrum?RadioSpectrum.controls(detail,button):'')+
   detail('heart','Перенос станций M3U',
   '<small>Вставьте список прямых ссылок. Поддерживаются строки #EXTINF. Проверьте адреса и добавьте станции. Новые записи попадут в избранное телефона.</small>'+
   '<textarea aria-label="Список M3U" rows="6" maxlength="65536" data-m3u></textarea>'+
   '<div class="rd-actions">'+button('readList','Проверить')+button('writeList','Экспорт избранного')+'</div>'+
   '<small>При экспорте пропускаются локальные адреса, параметры и похожие на ключи фрагменты. Проверьте содержимое перед передачей.</small>'+
   (window.Native?.radioDocument?'<div class="rd-actions">'+button('openFile','Открыть файл')+button('saveFile','Сохранить .m3u')+'</div>':'')+
   '<div data-report></div>');
 }
 function stream(find,s,locked){
  const finish=find('[data-rd=finishSong]');
  if(!finish)return;
  finish.disabled=locked||s.state!=='playing';
  finish.textContent=s.stopAfterTitle?'Отменить остановку по названию':'Сон после композиции';
  find('[data-diagnostics]').checked=!!s.qualityOn;
  find('[data-diagnostics]').disabled=locked||!window.Native?.radio;
  const phase=s.recovering?0:s.buffering||s.state==='connecting'?1:s.state==='playing'?2:3;
  const glyph=['0111010001000011010011100','1101111011110111101111011','0100001100011100110001000','0000001110011100111000000'][phase];
  find('[data-phase]').innerHTML='<span style="display:inline-grid;grid-template-columns:repeat(5,4px);vertical-align:middle" aria-hidden="true">'+
   [...glyph].map(i=>'<i style="height:4px;background:'+(i==='1'?'#5edbc7':'transparent')+'"></i>').join('')+'</span> '+['Восстановление','Буферизация','Прямой эфир','Нет эфира'][phase];
  const wire=[];
  if(s.connectMs>=0)wire.push('Подключение '+s.connectMs+' мс');
  if(s.bufferMs>=0)wire.push('Буферизация '+s.bufferMs+' мс');
  if(s.pauses)wire.push('Пауз буфера '+s.pauses);
  if(s.audioBytes)wire.push((s.audioBytes/1e6).toFixed(2)+' МБ аудио');
  if(s.mbPerHour)wire.push('≈ '+s.mbPerHour+' МБ/ч');
  find('[data-wire]').textContent=wire.join(' · ')||'После подключения появятся замеры. Оценка расхода звука без сетевых заголовков доступна через 15 секунд.';
 }
 function playlist(text,rows,validate){
  const additions=[],errors=[];
  let name='';
  if(text.length>65536)throw Error('Максимум 65 536 символов.');
  text.split(/\r?\n/).forEach((line,i)=>{
   line=line.trim();
   if(/^#EXTINF:/i.test(line)){name=line.substring(line.indexOf(',')+1).trim();return}
   if(!line||line.startsWith('#'))return;
   try{
    if(rows.length+additions.length>=12)throw Error('Нет места.');
    const row=validate({name:name||new URL(line).hostname,url:line,favorite:true});
    if([...rows,...additions].some(r=>r.url===row.url))throw Error('Повтор.');
    additions.push(row);
   }catch(e){errors.push('Строка '+(i+1)+' · '+(e instanceof TypeError?'Проверьте адрес.':e.message))}
   name='';
  });
  return {additions,errors};
 }
 function exportList(rows){
  const usable=rows.filter(r=>r.favorite&&RadioDirectory.address(r.url)&&
   !/[?%=&;]|(?:token|passw|signature|secret|auth|api[_-]?key)|[\w-]{24,}/i.test(r.url)&&
   !/[\r\n?]|(?:token|passw|signature|secret|auth|api[_-]?key)\s*=/i.test(r.name));
  if(!usable.length)throw Error('Нет избранных станций с открытой ссылкой.');
  return '#EXTM3U\n'+usable.map(r=>'#EXTINF:-1,'+r.name+'\n'+r.url).join('\n');
 }
 function ticker(send,find){
  let enabled=false,last='',pending=Promise.resolve();
  function stop(){
   enabled=false;
   if(last)pending=pending.then(()=>send({op:'endLoop'})).catch(()=>note('Проверьте остановку показа на лампе.'));
   last='';render();
  }
  function note(msg){const el=find('[data-cast]');if(el)el.textContent=msg}
  function render(){
   const btn=find('[data-rd=ticker]');
   if(btn)btn.textContent=enabled?'Остановить показ':'Показывать на лампе';
  }
  function update(s){
   if(!enabled)return;
   if(s.state==='stopped'||s.state==='error')return stop();
   const text=cleanTitle(s.title);
   if(!text||s.state!=='playing'){note('Ожидание названия из эфира…');return}
   if(text===last)return;
   last=text;
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
   const w=16,h=16,font='bold 13px sans-serif';
   ctx.font=font;
   const n=Math.min(1900,Math.ceil(ctx.measureText(text).width)+w);
   canvas.width=n;canvas.height=h;ctx.font=font;ctx.textBaseline='middle';ctx.fillStyle='#fff';ctx.fillText(text,0,8,n-w);
   const rgba=ctx.getImageData(0,0,n,h).data,bits=new Uint8Array(Math.ceil(n*h/8));
   for(let i=0;i<n*h;i++)if(rgba[i*4+3]>85)bits[i>>3]|=128>>(i%8);
   const pixels=Array.from(bits,b=>b.toString(16).padStart(2,'0')).join('');
   pending=pending.then(async()=>{
    if(!enabled||last!==text)return;
    await send({op:'ticker',w,h,n,ms:85,pixels,ink:'163d33'});
    if(enabled)note('На лампе · '+text);
   }).catch(()=>{enabled=false;last='';render();note('Проверьте подключение Pro и режим показа.')});
  }
  return {update,stop,toggle(s){
   if(enabled)return stop();
   if(s.state!=='playing')throw Error('Сначала запустите радио на телефоне.');
   enabled=true;render();update(s);
  }};
 }
 function stationMap(find,found,esc){
  const target=find('[data-rd-map]'),city=find('[data-cat=city]')?.value;
  if(!target)return;
  const place=city&&window.RadioCities?.match(city,find('[data-cat=country]').value);
  target.replaceChildren();target.hidden=true;
  if(!place)return;
  const marks=new Map();
  found.forEach(({lat,lon},i)=>{
   if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
   const x=(lon-place.lon)*111.32*Math.cos(place.lat*Math.PI/180),y=(lat-place.lat)*111.32;
   if(Math.hypot(x,y)>30.1)return;
   const key=Math.round(x/4)+'/'+Math.round(y/4);
   if(!marks.has(key))marks.set(key,{x,y,ids:[]});
   marks.get(key).ids.push(i);
  });
  if(!marks.size)return;
  target.hidden=false;
  target.innerHTML='<summary>Карта · '+esc(place.name)+' · 30 км</summary>'+
   '<small>Север вверху. Кольца через 10 км. На общей точке нажимайте повторно для перебора станций.</small>'+
   '<div style="position:relative;aspect-ratio:1;max-width:350px;margin:auto;border-radius:50%;background:repeating-radial-gradient(circle,#172a34 0 13.6%,#457174 13.7% 13.9%)"></div><p role="status"></p>';
  const board=target.querySelector('div'),card=target.querySelector('p');
  for(const {x,y,ids} of marks.values()){
   const b=document.createElement('button');
   b.type='button';b.textContent=''+ids.length;
   b.setAttribute('aria-label',ids.map(i=>found[i].station.name).join(' · '));
   b.style.cssText='position:absolute;transform:translate(-50%,-50%);width:30px;min-height:30px;padding:0;border-radius:50%;background:#88e6cc;color:#163034;left:'+(50+x*1.4)+'%;top:'+(50-y*1.4)+'%';
   let turn=0;
   b.onclick=()=>{
    const i=ids[turn++%ids.length],r=found[i];
    card.innerHTML='<b>'+esc(r.station.name)+'</b> · '+r.codec+' · '+Math.hypot(x,y).toFixed(1)+' км <button type="button" data-rd="listen:'+i+'">Эфир</button>';
   };
   board.append(b);
  }
 }
 function discovery(){
  const key='firelamp.radio.hidden.v1';
  let hidden=[];
  try{
   const data=JSON.parse(localStorage.getItem(key));
   if(Array.isArray(data))hidden=data.filter(r=>RadioDirectory.uuid.test(r?.id)&&typeof r.name==='string').slice(-100);
  }catch(ignore){}
  const blocked=item=>hidden.some(r=>r.id===item.station.uuid);
  const html=button=>'<div data-discovery class="rd-city"><label>Станция в результатах<select data-hide></select></label><div class="rd-actions">'+
   button('hideStation','Скрыть')+button('discover','Станция дня')+'</div>'+
   '<div data-hidden-list><label>Скрытые на телефоне<select data-restore></select></label>'+button('restoreStation','Вернуть')+'</div>'+
   '<small>Станция дня выбирается из загруженных результатов с текущими фильтрами. Прослушанное пропускается при включённой истории.</small><details data-rd-map hidden></details></div>';
  function populate(find,found,esc){
   const available=find('[data-hide]');
   if(!available)return;
   stationMap(find,found,esc);
   available.innerHTML=found.map((item,i)=>'<option value="'+i+'">'+esc(item.station.name)+'</option>').join('');
   find('[data-rd=hideStation]').disabled=!found.length;
   find('[data-hidden-list]').hidden=!hidden.length;
   find('[data-restore]').innerHTML=hidden.map((r,i)=>'<option value="'+i+'">'+esc(r.name)+'</option>').join('');
  }
  function change(find,found,kind){
   const item=found[find('[data-hide]').selectedIndex];
   if(kind==='hideStation'&&item&&!blocked(item)){
    if(hidden.length>=100)throw Error('Скрыто 100 станций. Сначала верните одну в каталог.');
    hidden.push({id:item.station.uuid,name:item.station.name});
   }
   if(kind==='restoreStation'&&hidden.length)hidden.splice(find('[data-restore]').selectedIndex,1);
   localStorage.setItem(key,JSON.stringify(hidden));
  }
  function pick(found,history){
   const fresh=found.filter(r=>!history.heard(r));
   if(!fresh.length)throw Error('Выберите другой жанр или загрузите больше станций.');
   return fresh[Math.floor(Date.now()/86400000)%fresh.length];
  }
  return {html,blocked,populate,change,pick};
 }
 function statistics(){
  // Keep only the current view's measurements in memory, keyed by exact address.
  const results=new Map();
  let previous='',primary='',saved=null;
  function sync(rows,s){
   if(!s.qualityOn){if(saved){results.clear();previous=primary=''}saved=null;return}
   saved=new Map();
   for(const row of rows)for(const backup of [false,true]){
    const url=backup?row.backup:row.url;
    const data=s.quality?.[row.meter+(backup?'b':'a')];
    if(!url||!data)continue;
    const starts=data.starts||0,pauses=data.pauses||0;
    saved.set(url,{name:row.name+(backup?' · резерв':' · основной'),starts,pauses,
     ms:starts?Math.round(data.ms/starts):null,failed:data.failed||0});
   }
  }
  function observe(row,s){
   if(!row||!row.url)return;
   const url=s.usingBackup&&row.backup||row.url;
   const stamp=url+'|'+s.state;
   if(stamp===previous){
    if(results.has(url))results.get(url).pauses=s.pauses||0;
    return;
   }
   previous=stamp;
   if(!results.has(url)&&results.size>=30)results.delete(results.keys().next().value);
   const item=results.get(url)||{name:row.name+(s.usingBackup?' · резерв':''),starts:0,failed:0};
   item.pauses=s.pauses||0;
   if(s.state==='error')item.failed++;
   if(s.state==='playing'){
    item.starts++;
    item.failed=0;
    item.ms=s.connectMs>=0&&s.bufferMs>=0?s.connectMs+s.bufferMs:null;
   }
   if(s.state==='connecting'||s.state==='playing'){
    if(s.usingBackup&&primary===row.url&&results.has(primary)){
     results.get(primary).failed++;primary='';
    }else if(!s.usingBackup)primary=url;
   }
   results.set(url,item);
  }
  const flagged=url=>(saved||results).get(url)?.failed>=2;
  function html(){
   return [...(saved||results).values()].filter(r=>r.failed||r.starts).map(r=>
    r.name+' · запусков '+r.starts+(r.ms!=null?' · '+r.ms+' мс':'')+' · пауз '+r.pauses+(r.starts?' ('+(r.pauses/r.starts).toFixed(2)+' на запуск)':'')+' · ошибок подряд '+r.failed).join(' / ');
  }
  return {observe,html,flagged,sync};
 }
 return {scheduled,ticker,enrich,fields,extras,navigate,identify,cleanTitle,passport,panel,paint,preview,confirm,commit,journal,controls,stream,playlist,exportList,discovery,statistics};
})();
