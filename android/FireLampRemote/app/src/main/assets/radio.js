(function(){
'use strict';
const path={
 search:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>',
 sliders:'<path d="M3 7h6m4 0h8M3 17h10m4 0h4"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',check:'<path d="m5 12 5 5L20 6"/>',
 link:'<path d="m10 7 2-2a5 5 0 0 1 7 7l-2 2m-3 3-2 2a5 5 0 0 1-7-7l2-2m2 5 6-6"/>',
 refresh:'<path d="M20 11a8 8 0 1 0-1.8 6M20 4v7h-7"/>',
 radio:'<rect x="3" y="7" width="18" height="14" rx="3"/><path d="m5 7 13-5M7 11h10M15 16h2"/><circle cx="8.5" cy="16" r="1.8"/>',
 phone:'<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 18h4"/>',
 lamp:'<path d="M8 16c0-4-3-3-3-8a7 7 0 1 1 14 0c0 5-3 4-3 8ZM9 19h6m-4 3h2"/>',
 down:'<path d="m6 9 6 6 6-6"/>',plus:'<path d="M12 5v14M5 12h14"/>',
 prev:'<path d="M5 5v14M19 5 8 12l11 7Z"/>',next:'<path d="M19 5v14M5 5l11 7-11 7Z"/>',
 play:'<path d="M6 4v16l13-8Z"/>',stop:'<rect x="5" y="5" width="14" height="14" rx="2"/>',
 volume:'<path d="M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q6 7 0 14"/>',
 edit:'<path d="m17 3 4 4L8 20l-5 1 1-5ZM14 6l4 4"/>',
 heart:'<path d="M12 20C7 16 2 13 2 8a5 5 0 0 1 10-1A5 5 0 0 1 22 8c0 5-5 8-10 12Z"/>',
 eq:'<path d="M5 3v9m0 5v4M12 3v3m0 5v10m7-18v9m0 5v4"/><circle cx="5" cy="14.5" r="2.5"/><circle cx="12" cy="8.5" r="2.5"/><circle cx="19" cy="14.5" r="2.5"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
 hardware:'<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/><rect x="10" y="10" width="4" height="4"/>'
};
const svg=k=>'<svg aria-hidden="true" class="rd-icon" viewBox="0 0 24 24">'+path[k]+'</svg>';
const receiver=`<svg class="rd-set" aria-hidden="true" viewBox="0 0 180 146">
<defs><linearGradient id="rdBox" x2="0.6" y2="1"><stop stop-color="#ffda9c"/><stop offset="0.65" stop-color="#feab74"/><stop offset="1" stop-color="#dc705a"/></linearGradient>
<linearGradient id="rdDial" x2="0" y2="1"><stop stop-color="#486379"/><stop offset="1" stop-color="#172834"/></linearGradient>
<radialGradient id="rdCone"><stop stop-color="#1a2a39"/><stop offset=".8" stop-color="#3b5362"/><stop offset="1" stop-color="#162735"/></radialGradient>
<pattern id="rdMesh" width="4.4" height="4.4" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="#081725"/></pattern></defs>
<ellipse cx="92" cy="132" rx="68" ry="6" fill="#08121b" opacity=".38"/>
<g transform="rotate(-6 91 87)"><path d="M50 58 119 16" stroke="#d6ecf2" stroke-width="3"/><circle cx="119" cy="16" r="4" fill="#efffff"/>
<g fill="none" stroke="#80fada" stroke-width="2.5" stroke-linecap="round"><path class="rd-air" d="M131 13q5 8-3 14"/><path class="rd-air" d="M140 8q8 16-6 26"/></g>
<rect x="42" y="44" width="22" height="13" rx="5" fill="#101a2b"/><rect x="23" y="54" width="139" height="80" rx="17" fill="#974b44"/>
<rect x="21" y="49" width="139" height="80" rx="17" fill="url(#rdBox)"/><rect x="23" y="51" width="135" height="76" rx="15" fill="none" stroke="#fff1c6" opacity=".35"/>
<circle cx="61" cy="90" r="31" fill="#ffdda1"/><circle cx="61" cy="89" r="30" fill="url(#rdCone)"/><circle cx="61" cy="89" r="27" fill="url(#rdMesh)"/>
<rect x="98" y="66" width="51" height="20" rx="6" fill="#16313a"/><path stroke="#88efcb" stroke-width="4" stroke-dasharray="1 4" d="M104 74h40"/><path stroke="#ffb579" stroke-width="2" d="M119 70v12"/>
<circle cx="110" cy="104" r="11" fill="url(#rdDial)"/><circle cx="137" cy="104" r="11" fill="url(#rdDial)"/><path stroke="#cbfff1" stroke-width="2" stroke-linecap="round" d="m107 97 2 4m33-3-3 3"/></g></svg>`;
const esc=s=>String(s).replace(/[&"'<>]/g,c=>({'&':'&amp;','"':'&quot;',"'":'&#39;','<':'&lt;','>':'&gt;'}[c]));
let phonePreview=null;
const stationKey='firelamp.radio.phone.v1';
const defaults=()=>({stations:[],index:-1,state:'stopped',title:'',error:'',volume:25,bass:0,mid:0,treble:0,eq:true,
 alarm:false,alarmIndex:0,time:'07:00',light:false,bclk:-1,lrck:-1,dout:-1,sleepMin:0});
const audio=s=>({volume:s.volume,bass:s.bass,mid:s.mid,treble:s.treble});
const live=s=>s.state==='playing'||s.state==='connecting';
const valid=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
const ports=[-1,1,2,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,21,38,39,40,41,42,47];
function station(row){
 const name=String(row.name||'').trim(),url=String(row.url||'').trim();
 if(!name||/[\x00-\x1f\x7f]/.test(name)||new TextEncoder().encode(name).length>48)throw Error('Название должно занимать от 1 до 48 байт. Это до 24 русских букв.');
 let u;try{u=new URL(url)}catch(e){}
 if(!u||url.length>320||/%(?:0a|0d|00|(?![a-f0-9]{2}))/i.test(url)||!/^https?:\/\/[^/?#]+/i.test(url)||/[^\x21-\x7e]|[#\\<>"`]/.test(url)||u.username||u.password||url.split('/')[2].includes('@')||u.port==='0')
  throw Error('Укажите прямой HTTP или HTTPS адрес без пробелов, логина, пароля и фрагмента #. До 320 латинских символов.');
 if(/\.(m3u8?|pls|xspf|html?)$/i.test(u.pathname))throw Error('Нужна ссылка на сам поток MP3 или AAC. Плейлисты и веб-страницы не подходят.');
 const result={name,url,favorite:row.favorite===true};
 if(row.uuid){
  if(!window.RadioDirectory||!RadioDirectory.uuid.test(row.uuid))throw Error('Некорректный идентификатор станции.');
  result.uuid=row.uuid.toLowerCase();
 }
 return result;
}
function lampStation(row){
 const item=station(row),u=new URL(item.url);
 if(u.hostname.endsWith(".")||u.hostname.length>63||!/^[a-z0-9.-]+$/i.test(u.hostname))throw Error('Для лампы укажите имя сервера до 63 символов или IPv4.');
 if(u.protocol==='https:'&&/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))throw Error('Для HTTPS на лампе нужно доменное имя сервера.');
 return item;
}
function catalog(rows,local=false){
 if(!Array.isArray(rows)||rows.length>12)throw Error('Проверьте список станций. Максимум 12.');
 const clean=rows.map(row=>local&&window.RadioPhone?RadioPhone.enrich(row,station(row),station):station(row));
 if(new Set(clean.map(r=>r.url)).size!==rows.length)throw Error('Такая ссылка уже есть в списке станций.');
 return clean;
}
function phoneConfig(){
 const raw=localStorage.getItem(stationKey),s=defaults();
 if(!raw)return s;
 const saved=JSON.parse(raw);
 s.stations=catalog(saved.stations,true);
 s.index=valid(saved.index,0,s.stations.length-1)?saved.index:s.stations.length?0:-1;
 for(const k of ['bass','mid','treble'])if(valid(saved[k],-12,12))s[k]=saved[k];
 if(valid(saved.volume,0,100))s.volume=saved.volume;
 if(valid(saved.sleepMin,0,180))s.sleepMin=saved.sleepMin;
 return s;
}
function storePhone(s){
 const {stations,index,sleepMin}=s;
 try{localStorage.setItem(stationKey,JSON.stringify({stations,index,sleepMin,...audio(s)}))}
 catch(ignore){throw Error('Список не сохранён. Проверьте свободное место и доступ к локальному хранилищу.')}
}
async function webCall(cmd){
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),7000);
 try{
  const options={signal:ac.signal,redirect:'error',cache:'no-store',credentials:'same-origin'};
  if(cmd)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cmd)});
  const r=await fetch(cmd?'/radio':'/radio/status',options);
  const result=await r.json().catch(()=>null);
  if(!r.ok||!result||result.ok===false)throw Error(result&&result.error||(
   r.status===401?'Войдите в панель лампы.':r.status===404?'Радио недоступно в этой прошивке.':'Не удалось получить ответ от лампы.'));
  return result;
 }catch(e){throw e.name==='AbortError'||e.name==='TypeError'?Error('Лампа недоступна. Проверьте подключение к Wi-Fi.'):e}
 finally{clearTimeout(timer)}
}
const button=(cmd,text,cls='',label='')=>`<button type="button" data-rd="${cmd}" class="${cls}" ${label?'aria-label="'+esc(label)+'"':''}>${text}</button>`;
const detail=(icon,title,content)=>`<details><summary>${svg(icon)}${title}${svg('down')}</summary><div class="rd-fields">${content}</div></details>`;
const range=(key,label,volume=false)=>`<label>${volume?svg('volume'):label+'<output></output>'}<input type="range" aria-label="${label}" data-knob="${key}" min="${volume?0:-12}" max="${volume?100:12}" step="1">${volume?'<output></output>':''}</label>`;
const options=(list,label)=>list.map((n,i)=>`<option value="${i}">${esc(label(n,i))}</option>`).join('');
const check=(field,title)=>`<label class="rd-check"><input type="checkbox" data-field="${field}">${title}</label>`;
const gpio=field=>`<label>${field.toUpperCase()}<select data-field="${field}">${ports.map(p=>'<option value="'+p+'">'+(p<0?'Выкл.':p)+'</option>').join('')}</select></label>`;
function controls(phone){
 const equalizer=detail('eq','Эквалайзер',range('bass','Низкие частоты')+range('mid','Средние частоты')+range('treble','Высокие частоты')+
 '<p data-eq></p>'+button('flat','Сбросить частоты'));
 if(phone)return equalizer+detail('clock','Таймер сна',`<label>Выключить через<select data-field="sleepMin">${[0,15,30,45,60,90,120,180].map(n=>'<option value="'+n+'">'+(n?n+' мин':'Без таймера')+'</option>').join('')}</select></label><p data-left></p>`);
 return equalizer+detail('lamp','Свет под музыку',check('light','Реагировать на звук радио')+'<p>При запуске радио лампа включит свет и будет менять его в такт музыке.</p>')+
 detail('clock','Радиобудильник',check('alarm','Включить будильник')+'<label>Время на лампе<input type="time" data-field="time" required></label><label>Станция<select data-field="alarmIndex"></select></label><p>Проверьте часовой пояс и громкость лампы.</p><p data-clock></p>'+button('alarm','Сохранить будильник','rd-primary'))+
 detail('hardware','Аудиовыход I²S','<p>Подключите усилитель по схеме платы при выключенном питании. Выберите три свободных GPIO. Для отключения задайте «Выкл.» во всех полях.</p><div class="rd-pins">'+['bclk','lrck','dout'].map(gpio).join('')+'</div><p>Пример после сверки разводки — BCLK 4, LRCK 5, DOUT 6 на DIN усилителя. На LOLIN S3 GPIO 38 может занимать встроенный светодиод.</p>'+button('pins','Сохранить GPIO','rd-primary'));
}
function mount(root,opt={}){
 const app=!!opt.app, native=typeof opt.phone==='function', lamp=opt.lamp||webCall;
 let phone=app&&(!opt.lamp||opt.output!=='lamp'),s=defaults(),closed=false,ready=false,busy=false,version=0,timer,
  favorites=false,editor=null,lastList='',lastOptions='',dirty=new Set(),dragging=false;
 const find=sel=>root.querySelector(sel),all=sel=>Array.from(root.querySelectorAll(sel));
 const cmd=k=>find('[data-rd="'+k+'"]'),field=k=>find('[data-field="'+k+'"]');
 const visible=()=>!closed&&root.isConnected&&!document.hidden;
 const current=v=>!closed&&v===version&&root.isConnected;
 const host=r=>{try{return new URL(r.url).host}catch(ignore){return ''}};
 // Radio Browser runs on the control device. The S3 only receives one validated
 // station or a compact user list, never a large third-party API response.
 const directory=window.RadioDirectory,tools=app&&window.RadioPhone;
 let transfer=null,importing=null;
 const journal=tools&&tools.journal(),discover=tools&&tools.discovery(),stats=tools&&tools.statistics();
 const cast=tools&&opt.studio?tools.ticker(opt.studio,find):null;
 let analyzer;
 const weekly=tools&&native?setInterval(()=>{
  if(!phone||!ready||!visible()||busy||editor||dragging||transfer||!document.hasFocus())return;
  const index=tools.scheduled(s.stations,new Date());
  if(index<0)return;
  try{storePhone(s)}catch(e){notice(e.message);return}
  update({op:'play',index});
 },10000):null;
 function fileResult(status,text){
  const out=find('[data-m3u]'),msg=find('[data-report]');
  if(!phone||closed||!out||!msg)return;
  importing=null;
  if(status==='read'){out.value=text;msg.textContent='Список открыт. Нажмите «Проверить» перед добавлением.'}
  else msg.textContent=status==='saved'?'Файл M3U сохранён.':status==='cancel'?'Операция отменена.':'Ошибка файла. Нужен M3U в UTF-8 до 64 КиБ.';
 }
 if(tools)window.radioFileResult=fileResult;
 const folder=()=>find('[data-folder]')?.value||'';
 function dismiss(){
  transfer=null;
  const box=find('[data-plan]');
  if(box){box.hidden=true;box.replaceChildren()}
 }
 async function send(kind){
  if(!phone||!tools||!opt.lamp||editor)return;
  const v=++version;
  busy=true;clearTimeout(timer);paint();notice('');
  try{
   if(kind==='commitTransfer'){
    const plan=transfer;
    dismiss();
    if(!plan)return;
    if(plan.tune&&(!live(s)||plan.source!==active()?.url))throw Error('Эфир изменился. Повторите передачу.');
    await tools.commit(plan,lamp,catalog,()=>current(v));
    if(!current(v))return;
    if(plan.tune){
     const now=nativeCall({op:'status'});
     if(now.state==='playing'&&now.station!==undefined&&now.station!==active().name)
      throw Error('На телефоне уже другая станция. Проверьте оба плеера.');
     if(live(now))nativeCall({op:'stop'});
     s.state='stopped';busy=false;output(false);
    }else notice('Станции добавлены на лампу.',true);
    return;
   }
   dismiss();
   const handoff=kind==='handoff',selection=active();
   const rows=handoff?[selection]:s.stations.filter(r=>(!folder()||r.folder===folder())&&(!favorites||r.favorite));
   const plan=await tools.preview(handoff,rows,lamp,catalog,lampStation);
   if(!current(v))return;
   transfer={...plan,source:selection?.url};
   const box=find('[data-plan]');
   box.innerHTML=tools.confirm(plan,opt.name,button,esc);box.hidden=false;
   box.scrollIntoView({block:'nearest'});
  }catch(err){if(current(v))notice(err.message)}
  finally{if(current(v)){busy=false;paint();schedule()}}
 }
 let browsing=false,lookup=0,checkSeq=0,checkKey='',checkedAt=0,debounce,refreshCatalog;
 let found=[],offset=0,more=false,filterSet=null,browseAt=0,metadata=new Map(),showing=0;
 const el=k=>find('[data-cat="'+k+'"]');
 const active=()=>s.preview||s.stations[s.index];
 const savedIndex=r=>s.stations.findIndex(item=>item.url===r.url||!!item.uuid&&item.uuid===r.uuid);
 const validate=entry=>phone?station(entry):lampStation(entry);
 const alphabet=(a,b)=>directory.country(a).localeCompare(directory.country(b),'ru');
 const genres=[['','Все жанры'],['pop','Поп'],['rock','Рок'],['jazz','Джаз'],['classical','Классика'],['dance','Танцевальная'],
  ['electronic','Электроника'],['chillout','Чилаут'],['ambient','Эмбиент'],['lounge','Лаунж'],['hip hop','Хип-хоп'],
  ['retro','Ретро'],['80s','80-е'],['90s','90-е'],['house','Хаус'],['trance','Транс'],['metal','Метал'],
  ['blues','Блюз'],['country','Кантри'],['news','Новости'],['talk','Разговорные'],['children','Детские'],['sport','Спорт']];
 function countries(codes){
  const select=el('country'),chosen=select.value;
  const entries=[...new Set(['RU',...codes])].filter(c=>typeof c==='string'&&/^[A-Z]{2}$/.test(c)).sort(alphabet);
  select.innerHTML='<option value="">Все страны</option>'+entries.map(c=>'<option value="'+c+'">'+esc(directory.country(c))+'</option>').join('');
  select.value=entries.includes(chosen)?chosen:'';
 }
 const languageOptions=Object.entries({russian:'Русский',english:'Английский',german:'Немецкий',french:'Французский',spanish:'Испанский',italian:'Итальянский',portuguese:'Португальский',chinese:'Китайский',japanese:'Японский',turkish:'Турецкий',arabic:'Арабский',tatar:'Татарский',kazakh:'Казахский',ukrainian:'Украинский',polish:'Польский'}).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
 function buildSearch(){
  el('panel').innerHTML='<div class="rd-row rd-spread"><h2>Radio Browser</h2><div class="rd-row rd-filters">'+
   button('reload',svg('refresh'),'rd-plain','Обновить каталог')+button('leave',svg('close'),'rd-plain','Закрыть каталог')+'</div></div>'+
   '<div class="rd-search"><input data-cat="query" maxlength="72" aria-label="Название станции" type="search" autocomplete="off" placeholder="Название радиостанции" enterkeyhint="search">'+
   button('search',svg('search'),'rd-primary','Найти')+'</div>'+
   '<div class="rd-shortcuts">'+button('top','Популярные')+button('russia','Россия')+button('filters',svg('sliders')+'Фильтры')+'</div>'+
   '<div class="rd-facets" data-cat="filters" hidden><label>Страна<select data-cat="country"></select></label>'+
   '<label>Жанр<select data-cat="genre">'+genres.map(([tag,title])=>'<option value="'+tag+'">'+title+'</option>').join('')+'</select></label>'+
   '<label>Язык эфира<select data-cat="language"><option value="">Любой</option>'+languageOptions+'</select></label>'+
   '<label>Или второй<select data-cat="second"><option value="">Без второго</option>'+languageOptions+'</select></label>'+
   '<label class="rd-city">Формат<select data-cat="format"><option value="">Все совместимые</option><option>MP3</option><option>AAC</option></select></label>'+
   '<label class="rd-city">Город или регион<input data-cat="city" maxlength="60" type="search" placeholder="Например, Миасс" autocomplete="off" enterkeyhint="search"></label>'+
   '<div class="rd-choices" data-cat="suggest" hidden></div><small>Поиск по региону и в радиусе 30 км от выбранного города. Часть станций не указала местоположение.</small>'+
   (phone&&tools?discover.html(button):'')+
   button('reset','Сбросить фильтры','rd-reset')+'</div>'+
   '<div data-cat="status" class="rd-results-status" role="status" aria-live="polite"></div>'+
   '<div data-cat="results"></div>'+button('more','Показать ещё','rd-more')+
   button('manual',svg('link')+'Ввести ссылку вручную','rd-direct')+
   '<p class="rd-foot">Radio Browser проверяет доступность станций. Каталог получает запросы и отметку о выборе станции. Логотипы загружаются с внешних сайтов.</p>'+
   '<small class="rd-credit">Координаты и названия городов — GeoNames, CC BY 4.0, с изменениями · Natural Earth.</small>';
  countries(directory.fallback);
  const target=el('panel');
  directory.countries().then(codes=>{if(!closed&&target.isConnected)countries(codes)});
  target.onkeydown=e=>{
   if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();el('suggest').hidden=true;searchNow()}
  };
 }
 let suggestions=[];
 function suggest(){
  const input=el('city'),target=el('suggest');
  suggestions=input.value.trim()&&window.RadioCities?RadioCities.suggest(input.value.trim(),el('country').value,6):[];
  target.innerHTML=suggestions.map((c,i)=>button('city:'+i,esc(c.name)+' · '+esc(c.code),'rd-city-option')).join('');
  target.hidden=!suggestions.length;
 }
 function openSearch(){
  if(!ready||busy||editor)return;
  if(!directory)return notice('Обновите файлы веб-панели радио.');
  browsing=true;
  el('library').hidden=true;el('panel').hidden=false;
  if(!el('query'))buildSearch();
  syncFound();
  if(!browseAt||Date.now()-browseAt>=directory.ttl)searchNow();
  else renderFound();
  el('query').focus({preventScroll:true});
  el('panel').scrollIntoView({block:'nearest'});
 }
 function hideSearch(){
  browsing=false;++lookup;clearTimeout(debounce);
  el('library').hidden=false;el('panel').hidden=true;
  paint();
 }
 function queuedSearch(){
  clearTimeout(debounce);++lookup;
  el('results').replaceChildren();cmd('more').hidden=true;
  el('status').textContent='Поиск…';browseAt=0;
  debounce=setTimeout(searchNow,500);
 }
 function browseStatus(text){
  el('status').textContent=text;
  el('status').classList.remove('rd-warn');
 }
 function syncFound(){
  if(!browsing)return;
  cmd('manual').disabled=busy||!ready||s.stations.length>=12;
  const playing=live(s),tuned=active(),locked=busy||!ready;
  all('[data-result]').forEach(box=>{
   const r=found[+box.dataset.result].station;
   const i=savedIndex(r),item=s.stations[i],changed=item&&item.uuid===r.uuid&&item.url!==r.url;
   const on=playing&&tuned&&tuned.url===r.url;
   const [listen,save,love]=box.querySelectorAll('button');
   if(listen.dataset.playing!==String(!!on)){
    listen.dataset.playing=String(!!on);listen.querySelector('.rd-action').innerHTML=svg(on?'stop':'play');
    listen.setAttribute('aria-label',(on?'Остановить ':'Слушать ')+r.name);
   }
   listen.disabled=locked||phone&&!native;
   const key=changed?'refresh':item?'check':'plus';
   if(save.dataset.mark!==key){
    save.dataset.mark=key;save.innerHTML=svg(key);
    save.setAttribute('aria-label',(changed?'Обновить адрес ':item?'Сохранено · ':'Сохранить ')+r.name);
   }
   save.disabled=locked||!!item&&!changed;
   love.setAttribute('aria-pressed',!!(item&&item.favorite));
   love.disabled=locked;
  });
 }
 function renderFound(){
  if(phone&&discover)discover.populate(find,found,esc);
  const container=el('results');
  const items=found.slice(0,showing);
  container.innerHTML=items.map((item,i)=>{
   const {station:r,codec,bitrate,code}=item;
   const detail=[directory.country(code),codec,bitrate?bitrate+' кбит/с':'',r.url.startsWith('http:')?'HTTP':''].filter(Boolean).join(' · ');
   return '<div class="rd-result" data-result="'+i+'">'+
    button('listen:'+i,'<span class="rd-logo"><span>'+esc(Array.from(r.name)[0].toUpperCase())+'</span><img hidden alt=""><span class="rd-action"></span></span>'+
      '<span class="rd-name"><b>'+esc(item.title)+'</b><small>'+esc(detail)+'</small></span>','rd-listen')+
    button('saveResult:'+i,'','rd-plain rd-save')+button('loveResult:'+i,svg('heart'),'rd-fav rd-plain','В избранное · '+r.name)+'</div>';
  }).join('');
  container.querySelectorAll('img').forEach((img,i)=>directory.logo(img,items[i].logo));
  cmd('more').hidden=!more&&showing>=found.length;
  syncFound();
 }
 async function searchNow(append=false){
  if(!browsing||closed)return;
  const seq=++lookup;
  clearTimeout(debounce);
  if(!append){
   filterSet={name:el('query').value.trim(),code:el('country').value,city:el('city').value.trim(),tag:el('genre').value,
    languages:[...new Set([el('language').value,el('second').value].filter(Boolean))],format:el('format').value};
   found=[];offset=0;showing=0;more=false;el('results').replaceChildren();
  }
  const f=filterSet;
  const custom=f.languages.length||f.format;
  cmd('russia').setAttribute('aria-pressed',f.code==='RU'&&!f.tag&&!f.city&&!custom);
  cmd('top').setAttribute('aria-pressed',!f.code&&!f.tag&&!f.city&&!f.name&&!custom);
  cmd('filters').setAttribute('aria-pressed',!el('filters').hidden||!!custom||!!f.tag||!!f.city||!!f.code&&f.code!=='RU');
  cmd('more').hidden=true;browseAt=0;
  browseStatus('Ищем станции…');
  try{
   let skipped=0,partial=false;
   do{
    const page=await directory.search(f,offset,validate);
    if(closed||!browsing||seq!==lookup)return;
    const prev=found.length;
    for(const item of page.items)if(!(phone&&discover&&discover.blocked(item))&&!found.some(x=>x.station.url===item.station.url||x.station.uuid===item.station.uuid))found.push(item);
    offset+=directory.batch;more=page.more;partial=partial||page.partial;
    if(found.length>prev)break;
   }while(more&&++skipped<2);
   browseAt=Date.now();
   const context=[f.code&&directory.country(f.code),f.city,f.format,...f.languages.map(lang=>el('language').querySelector('[value='+lang+']').textContent),genres.find(g=>g[0]===f.tag&&f.tag)?.[1]].filter(Boolean).join(' · ');
   browseStatus(found.length?((context?context+' · ':'')+(partial?'Часть результатов недоступна':'Проверено Radio Browser')):
    (more?'На этой странице нет подходящих потоков.':'Станций MP3 или AAC не найдено. Попробуйте другое название или измените фильтры.'));
   showing=Math.min(found.length,showing+10);
   renderFound();
  }catch(err){
   if(closed||!browsing||seq!==lookup)return;
   browseAt=0;el('status').textContent=err.message;el('status').classList.add('rd-warn');
   el('status').insertAdjacentHTML('beforeend',button('search','Повторить'));
   cmd('more').hidden=true;
  }
 }
 function choose(kind,i){
  if(!browsing||busy||!ready||!found[i])return;
  const entry=found[i].station,index=savedIndex(entry),old=s.stations[index];
  if(kind==='listen'){
   if(live(s)&&active()?.url===entry.url)return update({op:'stop'});
   const action=old&&old.url===entry.url&&old.uuid?{op:'play',index}:{op:'tune',station:entry};
   return update(action);
  }
  if(!old&&s.stations.length>=12)return notice('Все 12 мест заняты. Слушать станции можно без сохранения. Для добавления удалите одну из сохранённых.');
  const rows=s.stations.slice();
  if(kind==='saveResult'&&old){
   if(old.url===entry.url)return;
   rows[index]={...old,url:entry.url,meter:undefined,show:undefined};
  }else if(old)rows[index]={...old,favorite:!old.favorite};
  else rows.push({...entry,favorite:kind==='loveResult'});
  update({op:'save',stations:catalog(rows,phone)});
 }
 function filterAction(kind,i){
  if(kind==='leave'){hideSearch();return}
  if(kind==='more'){
   if(showing<found.length){showing+=10;renderFound()}else searchNow(true);
   return;
  }
  if(kind==='filters'){
   el('filters').hidden=!el('filters').hidden;
   cmd('filters').setAttribute('aria-pressed',!el('filters').hidden);
   return;
  }
  if(kind==='city'){
   const c=suggestions[i];if(!c)return;
   el('city').value=c.name;el('country').value=c.code;el('suggest').hidden=true;
  }
  if(['top','russia','reset'].includes(kind)){
   el('country').value=kind==='russia'?'RU':'';
   el('format').value=el('language').value=el('second').value=el('genre').value=el('city').value='';el('suggest').hidden=true;
   if(kind==='top')el('query').value='';
  }
  searchNow();
 }
 function annotate(){
  all('.rd-item [data-health]').forEach(span=>{
   const r=s.stations[+span.dataset.health];
   if(!r)return;
   const m=metadata.get(r.uuid);
   span.textContent=(phone&&stats&&stats.flagged(r.url)?'Сбои · ':'')+(r.folder?r.folder+' · ':'')+(m?m.msg:host(r));span.classList.toggle('rd-warn',!!m&&m.warn);
   const cover=span.closest('.rd-item').querySelector('img');
   if(m&&m.logo&&cover&&cover.dataset.key!==m.logo){
    cover.dataset.key=m.logo;directory.logo(cover,m.logo);
   }
  });
 }
 async function checkSaved(force=false){
  if(!directory||closed||!ready||!visible())return;
  const ids=s.stations.map(r=>r.uuid).filter(Boolean),key=JSON.stringify(s.stations.filter(r=>r.uuid).map(r=>[r.uuid,r.url]));
  if(!force&&key===checkKey&&Date.now()-checkedAt<directory.ttl)return;
  const seq=++checkSeq;checkKey=key;checkedAt=Date.now();
  if(!ids.length){metadata.clear();return}
  try{
   const reply=await directory.verify(ids);
   if(seq!==checkSeq||closed)return;
   metadata.clear();
   for(const r of s.stations){
    if(!r.uuid)continue;
    const raw=reply.get(r.uuid),item=directory.row(raw,validate);
    const changed=item&&r.url!==item.station.url;
    const msg=!raw?'В каталоге не найдена':!item?'Проверка не пройдена':changed?'Новый адрес в каталоге':item.codec+' · Проверено';
    metadata.set(r.uuid,{msg,warn:!item||changed,logo:item&&item.logo});
   }
  }catch(e){
   if(seq!==checkSeq||closed)return;
   for(const id of ids)metadata.set(id,{msg:'Каталог недоступен',warn:true});
  }
  annotate();
 }
 function resetDirectory(){
  ++lookup;++checkSeq;clearTimeout(debounce);clearInterval(refreshCatalog);
  browsing=false;found=[];checkKey='';checkedAt=browseAt=0;metadata.clear();
 }
 function refreshDirectory(){
  if(!visible()||editor||closed||!ready)return;
  checkSaved();
  if(browsing&&browseAt&&Date.now()-browseAt>=directory.ttl)searchNow();
 }

 function notice(text,ok=false,retry=false){
  const box=find('[data-status]');
  box.hidden=!text;
  box.classList.toggle('rd-ok',ok);
  box.querySelector('span').textContent=text||'';
  cmd('retry').hidden=!retry;
  if(text&&!ok&&box.getBoundingClientRect().top<0)box.scrollIntoView({block:'center'});
 }
 function layout(){
  analyzer?.stop();cast?.stop();
  transfer=importing=null;resetDirectory();
  s=defaults();ready=false;busy=false;favorites=false;editor=null;lastList='';lastOptions='';dirty.clear();
  root.classList.add('rd');
  root.innerHTML=`<div class="rd-row rd-spread rd-title"><h1>Интернет-радио</h1>${button('refresh',svg('refresh'),'rd-plain','Обновить состояние')}</div>
  ${app?'<div class="rd-tabs" aria-label="Где слушать">'+button('phone',svg('phone')+'Телефон')+button('lamp',svg('lamp')+'Лампа')+'</div>':''}
  ${app&&!phone&&opt.lamp?'<small class="rd-target">Лампа · '+esc(opt.name)+'</small>':''}
  <div class="rd-status" hidden role="status" data-status><span></span>${button('retry','Повторить')}</div>
  <div class="rd-layout">
   <section class="rd-card rd-hero" aria-label="Плеер">
    <div class="rd-cover"><div class="rd-copy"><span class="rd-live" role="status"></span>
     <strong data-title></strong><small class="rd-meta" data-meta></small></div>${receiver}</div>
    <div class="rd-row rd-transport">${button('prev',svg('prev'),'','Предыдущая станция')}${button('play',svg('play'),'rd-primary','Слушать')}${button('next',svg('next'),'','Следующая станция')}</div>
    <div class="rd-vol">${range('volume','Громкость',true)}</div>
   </section>
   <section class="rd-card rd-catalog">
    <div data-cat="panel" hidden></div>
    <div data-cat="library">
    <div class="rd-row rd-spread"><h2>Мои станции<span class="rd-count"></span></h2><div class="rd-row rd-filters">${button('filter',svg('heart'),'rd-filter rd-plain','Только избранные')}${button('add',svg('plus'),'rd-primary','Добавить ссылку вручную')}</div></div>
    <div class="rd-sources">${button('browse',svg('search')+'Каталог','rd-primary','Поиск в Radio Browser')}${button('new',svg('link')+'По ссылке','','Ввести ссылку вручную')}</div>
    ${phone&&tools?tools.panel(opt,button):''}
    <div data-editor></div><div class="rd-list"></div></div>
   </section>
   <div class="rd-card rd-options">${controls(phone)}${phone&&tools?tools.controls(detail,button,opt):''}</div>
  </div>
  <p class="rd-note"></p>`;
  if(app){
   cmd('phone').setAttribute('aria-pressed',phone);
   cmd('lamp').setAttribute('aria-pressed',!phone);
  }
  analyzer=phone&&window.RadioSpectrum?RadioSpectrum.attach(find,opt.studio):null;
  const missing=app&&!phone&&!opt.lamp;
  find('.rd-note').textContent=phone?
   (native?'Список хранится на телефоне. Для воспроизведения нужен интернет.':'В демо можно собрать список станций. Воспроизведение на телефоне доступно в APK.'):
   (missing?'Выберите проект FireLamp Pro в разделе «Проекты».':'Станции хранятся на лампе. Для звука нужны FireLamp Pro, усилитель I²S и динамик.');
  if(missing)notice('Выберите проект FireLamp Pro для управления радио на лампе.');
  find('.rd-layout').hidden=missing;
  paint();
  if(!missing){refreshCatalog=setInterval(refreshDirectory,60000);update()}
 }
 function knob(el){
  const n=Number(el.value),vol=el.dataset.knob==='volume';
  el.style.setProperty('--p',(100*(n-el.min)/(el.max-el.min))+'%');
  el.parentNode.querySelector('output').textContent=vol?n+'%':(n>0?'+':'')+n+' дБ';
 }
 function paint(){
  const row=active(),playing=live(s),count=s.stations.length;
  const locked=busy||!ready, noAudio=phone&&!native;
  const badge=find('.rd-live');
  badge.dataset.state=s.state;
  badge.textContent=!ready?(app&&!phone&&!opt.lamp?'Нужна лампа':'Нет данных'):noAudio?'Предпросмотр':({playing:'В эфире',connecting:'Подключение…',error:'Нет сигнала',stopped:'Остановлено'}[s.state]||'Нет данных');
  find('.rd-hero').classList.toggle('rd-playing',s.state==='playing');
  find('[data-title]').textContent=row?row.name:!ready?'Радио':count?'Выберите станцию':'Ваш эфир';
  const info=find('[data-meta]');
  info.textContent=playing&&s.title?s.title:row?host(row):phone?'На телефоне':opt.name||'FireLamp Pro';
  if(phone&&playing&&s.usingBackup)info.textContent='Резерв · '+info.textContent;
  info.title=info.textContent;
  cmd('play').innerHTML=svg(playing?'stop':count||row?'play':'search');
  cmd('play').setAttribute('aria-label',playing?'Остановить':count||row?'Слушать':'Найти первую станцию');
  cmd('play').disabled=locked||(noAudio&&!!count);
  cmd('refresh').disabled=busy||!!editor||(app&&!phone&&!opt.lamp);
  for(const dir of ['prev','next'])cmd(dir).disabled=locked||count<2||noAudio;
  cmd('add').disabled=locked||count>=12||!!editor;
  cmd('new').disabled=cmd('add').disabled;
  cmd('browse').disabled=locked||!!editor;
  cmd('filter').disabled=locked||!!editor;
  find('.rd-sources').hidden=!!editor;
  cmd('filter').setAttribute('aria-pressed',favorites);
  find('.rd-count').textContent=ready?count+'/12':'';
  all('[data-knob]').forEach(el=>{
   if(!dragging&&!busy)el.value=s[el.dataset.knob];
   el.disabled=locked||(el.dataset.knob!=='volume'&&!phone&&s.eq===false);
   knob(el);
  });
  find('[data-eq]').textContent=s.eq?'Три полосы, от −12 до +12 дБ.':phone&&s.state!=='playing'?'Настройки применятся при запуске, если Android поддерживает эквалайзер.':'На этом устройстве эквалайзер недоступен.';
  cmd('flat').disabled=locked||(!phone&&s.eq===false);
  if(phone){
   find('[data-left]').textContent=s.sleepLeftSec>0?'Осталось '+Math.ceil(s.sleepLeftSec/60)+' мин.':'Таймер отсчитывает время с начала воспроизведения.';
  }else{
   const choices=options(s.stations,r=>r.name)||'<option value="0">Добавьте станцию</option>';
   if(lastOptions!==choices){field('alarmIndex').innerHTML=choices;lastOptions=choices}
   find('[data-clock]').textContent=s.clockReady?'Время лампы синхронизировано.':'Для будильника и HTTPS нужна синхронизация времени на лампе.';
   cmd('alarm').disabled=locked;
   cmd('pins').disabled=locked||playing;
  }
  all('[data-field]').forEach(el=>{
   const k=el.dataset.field;
   el.disabled=locked||(!phone&&portsField(k)&&playing);
   if(!dirty.has(k)&&(!busy||document.activeElement!==el)){
    if(el.type==='checkbox')el.checked=!!s[k];
    else el.value=k==='alarmIndex'&&s[k]<0?0:s[k];
   }
  });
  if(phone&&tools){
   tools.paint(find,s.stations,s.state==='playing',locked,editor,esc);
   tools.stream(find,s,locked);stats.sync(s.stations,s);
   find('[data-compare]').textContent=stats.html();
   journal.view(find,esc);
  }
  const signature=JSON.stringify([s.stations,s.index,favorites,playing,ready,noAudio,folder()]);
  if(signature!==lastList){
   lastList=signature;
   const items=s.stations.map((r,i)=>{
    if(favorites&&!r.favorite||folder()&&folder()!==r.folder)return '';
    const active=i===s.index;
    return `<div class="rd-row rd-item">
     <button type="button" class="rd-tune" data-rd="tune:${i}" aria-current="${active}" ${noAudio?'disabled':''}>
     <span class="rd-mini">${r.uuid?'<img hidden alt="">':''}${svg(active&&playing?'stop':'play')}</span><span><b>${esc(r.name)}</b><small data-health="${i}">${esc(host(r))}</small></span></button>
     <button type="button" class="rd-fav rd-plain" aria-label="Избранное · ${esc(r.name)}" aria-pressed="${r.favorite}" data-rd="favorite:${i}">${svg('heart')}</button>
     ${button('edit:'+i,svg('edit'),'rd-plain','Изменить '+r.name)}</div>`;
   }).join('');
   find('.rd-list').innerHTML=items||(!ready?'':favorites?'<div class="rd-empty"><h3>Пока нет избранных</h3><p>Отмечайте станции сердцем.</p>'+button('filter','Все станции')+'</div>':
    '<div class="rd-empty"><h3>Найдите любимую станцию</h3><p>В каталоге можно слушать без сохранения. Для своего потока выберите «По ссылке».</p></div>');
  }
  find('.rd-list').hidden=!!editor;
  syncFound();annotate();
  all('[data-editor] button').forEach(b=>b.disabled=busy);
 }
 const portsField=k=>['bclk','lrck','dout'].includes(k);
 function openEditor(i){
  if(editor||busy||!ready)return;
  dismiss();
  const target=find('[data-editor]');
  const row=s.stations[i]||{name:'',url:'',favorite:false};
  editor={index:i};
  target.innerHTML=`<form class="rd-form" autocomplete="off" novalidate>
   <h3>${i<0?'Новая станция':'Изменить станцию'}</h3>
   <label>Название<input name="station" type="text" maxlength="48" value="${esc(row.name)}" placeholder="Моя станция" required></label>
   <label>Прямая ссылка на поток<input name="address" type="url" maxlength="320" value="${esc(row.url)}" placeholder="https://…/stream.mp3" autocapitalize="none" spellcheck="false" required></label>
   <p>Вставьте адрес MP3 или AAC, в том числе из своей сети. Без ключей и паролей. Адрес сохранится ${phone?'на телефоне':'на лампе'}.</p>
   <p class="rd-warn" data-http hidden>HTTP не шифрует трафик. По возможности используйте HTTPS.</p>
   ${phone&&tools?tools.fields(row,s.stations,esc):''}
   <label class="rd-check"><input type="checkbox" name="favorite" ${row.favorite?'checked':''}>В избранное</label>
   <p class="rd-warn" role="alert" data-issue></p>
   <div class="rd-actions"><button type="submit" class="rd-primary">Сохранить</button>${button('cancel','Отмена')}${i>=0?button('delete','Удалить','rd-danger'):''}</div>
   <div data-confirm hidden><p>Удалить станцию? Если она играет, эфир остановится.${phone?'':' Связанный будильник отключится.'}</p>
   <div class="rd-actions">${button('remove','Да, удалить','rd-danger')}${button('keep','Оставить')}</div></div></form>`;
  warn();paint();
  target.querySelector('input').focus();
  target.scrollIntoView({block:'nearest'});
 }
 function warn(){find('[data-http]').hidden=!/^http:/i.test(find('[name=address]').value.trim())}
 function closeEditor(){editor=null;find('[data-editor]').innerHTML='';paint()}
 function submit(remove){
  if(!editor||busy)return;
  try{
   const i=editor.index,rows=s.stations.slice();
   if(remove){if(i<0)return;rows.splice(i,1)}
   else rows[i<0?rows.length:i]={...(phone&&tools?tools.extras(find):{}),name:find('[name=station]').value,url:find('[name=address]').value,favorite:find('[name=favorite]').checked};
   if(!remove&&i>=0&&s.stations[i].uuid&&rows[i].url.trim()===s.stations[i].url)rows[i].uuid=s.stations[i].uuid;
   if(!remove&&phone&&i>=0&&rows[i].url.trim()===s.stations[i].url&&(rows[i].backup||'')===(s.stations[i].backup||''))rows[i].meter=s.stations[i].meter;
   if(!remove&&phone&&i>=0&&rows[i].show?.time===s.stations[i].show?.time&&rows[i].show)rows[i].show.last=s.stations[i].show?.last;
   if(!remove&&!phone)lampStation(rows[i<0?rows.length-1:i]);
   update({op:'save',stations:catalog(rows,phone)});
  }catch(e){find('[data-issue]').textContent=e.message}
 }
 function nativeCall(action){
  if(!native)return {};
  let next;
  try{next=JSON.parse(opt.phone(JSON.stringify(action)))}catch(e){throw Error('Телефон не ответил. Откройте плеер заново.')}
  if(!next||!next.state||next.ok===false)throw Error(next&&next.error||'Не удалось управлять плеером.');
  return next;
 }
 function phoneCall(action){
  const m=ready?{...s}:phoneConfig();
  const op=action&&action.op;
  if(op==='save'){
   const old=m.preview||m.stations[m.index],rows=action.stations;
   const next=old?rows.findIndex(r=>r.url===old.url):-1;
   if(next<0&&!m.preview&&live(m))Object.assign(m,nativeCall({op:'stop'}));
   if(next>=0)m.preview=phonePreview=null;
   if(next>=0&&live(m)&&(old.trim||0)!==(rows[next].trim||0))
    nativeCall({op:'settings',trim:rows[next].trim||0,...audio(m)});
   m.stations=rows;m.index=m.preview?-1:next<0&&rows.length?0:next;
   if(find('[data-folder]'))find('[data-folder]').value='';
  }else if(op==='settings'){
   const levels={...audio(m),...action,trim:(m.preview||m.stations[m.index])?.trim||0};
   const result=nativeCall(levels);
   const {op:ignored,...settings}=levels;
   Object.assign(m,settings,result,{index:m.index});
  }else if(op==='play'||op==='prev'||op==='next'||op==='tune'){
   const index=op==='tune'?m.stations.findIndex(r=>r.url===action.station.url):
    op==='play'?action.index:tools.navigate(m.stations,m.index,op==='next');
   const selected=index<0?action.station:m.stations[index];
   const meter=index>=0&&(m.qualityOn||+find('[data-history]')?.value>0)?tools.identify(selected):undefined;
   const {name,url}=selected;
   const response=nativeCall({op:'play',index:index<0?12:index,name,url,meter,retry:selected.retry,interval:selected.interval,backup:selected.backup,lighter:selected.lighter,trim:selected.trim||0,catalog:!!selected.uuid,sleepMin:m.sleepMin,...audio(m)});
   phonePreview=index<0?selected:null;
   Object.assign(m,response,{index,preview:phonePreview});
  }else{
   const response=nativeCall(action||{op:'status'});
   const saved={...audio(m),index:m.index,sleepMin:m.sleepMin};
   Object.assign(m,response,saved);
   if(!live(m)&&m.state!=='error')phonePreview=null;
   if(!phonePreview&&live(m)&&response.index===12&&response.station&&!m.stations.some(r=>r.name===response.station))phonePreview={name:response.station,url:''};
   m.preview=phonePreview;
   if(m.preview)m.index=-1;
   if(m.index<0&&!m.preview&&m.stations.length)m.index=0;
  }
  if(op&&op!=='stop'&&(op!=='tune'||m.index>=0))storePhone(m);
  return m;
 }
 function schedule(){
  clearTimeout(timer);
  if(visible()&&!editor&&!dragging&&(live(s)||!phone&&s.alarm))timer=setTimeout(()=>update(null,true),3000);
 }
 async function update(action=null,background=false){
  if(closed||busy||app&&!phone&&!opt.lamp||background&&(!visible()||editor||dragging))return;
  const v=++version;
  clearTimeout(timer);
  if(!background){busy=true;notice('');paint()}
  try{
   if(phone){
    s=phoneCall(action);
    if(journal){journal.listen(active(),s);stats.observe(active(),s);cast?.update(s)}
   }
   else{
    if(action){
     if(action.op==='save'){
      const latest=await lamp();
      if(!current(v))return;
      if(JSON.stringify(catalog(latest.stations))!==JSON.stringify(s.stations)){
       s={...defaults(),...latest,stations:catalog(latest.stations)};
       closeEditor();
       throw Error('Станции изменились на лампе. Проверьте список и повторите правку.');
      }
     }
     const result=await lamp(action);
     if(!current(v))return;
     if(!result||result.ok!==true)throw Error(result&&result.error||'Настройки не приняты.');
     if(action.op==='save'&&editor){favorites=false;closeEditor()}
    }
    const status=await lamp();
    if(!current(v))return;
    if(!status||!status.state||!Array.isArray(status.stations))throw Error('Лампа не поддерживает интернет-радио.');
    s={...defaults(),...status,stations:catalog(status.stations)};
   }
   if(!current(v))return;
   ready=true;
   checkSaved();
   if(action){
    const requested=action.op==='tune'?action.station:active();
    if(['play','tune','next','prev'].includes(action.op)&&requested&&requested.uuid&&live(s))directory.clicked(requested.uuid);
    if(action.op==='save'){
     if(editor){favorites=false;closeEditor()}
     notice('Список станций сохранён.',true);
    }
    if(action.op==='settings'){
     Object.keys(action).forEach(k=>dirty.delete(k));
     if('alarm' in action||'bclk' in action)notice('Настройки сохранены.',true);
    }
   }
   if(s.state==='error')notice(s.error||'Не удалось открыть поток. Проверьте адрес и сеть.');
   else if(background)notice('');
  }catch(e){
   if(!current(v))return;
   if(editor)find('[data-issue]').textContent=e.message;
   else notice(e.message||'Проверьте подключение.',false,!action);
  }finally{
   if(current(v)){busy=false;paint();schedule()}
  }
 }
 function output(next){
  if(phone===next||busy)return;
  if(editor){find('[data-issue]').textContent='Сначала сохраните или отмените изменения.';return}
  if(phone&&live(s)){
   if(!opt.lamp)return notice('Выберите проект FireLamp Pro в разделе «Проекты».');
   nativeCall({op:'stop'});
  }
  version++;clearTimeout(timer);phone=next;
  if(opt.change)opt.change(phone?'phone':'lamp');
  layout();
 }
 function settings(values){update({op:'settings',...values})}
 function handle(action){
  const [kind,arg]=action.split(':'),i=Number(arg);
  if(busy||editor&&['readList','writeList','commitList','openFile','saveFile'].includes(kind))return;
  if(kind==='lamp'||kind==='phone')return output(kind==='phone');
  if(kind==='retry'||kind==='refresh'){if(!editor){checkedAt=0;return update()}return}
  if(!ready)return;
  if(transfer&&kind!=='commitTransfer')dismiss();
  switch(kind){
   case 'hideStation':case 'restoreStation':
    discover.change(find,found,kind);return searchNow();
   case 'discover':{
    const day=discover.pick(found,journal);
    found=[day,...found.filter(r=>r!==day)];
    browseStatus('Станция дня · '+day.station.name);renderFound();
    el('results').scrollIntoView({block:'start'});return;
   }
   case 'finishSong':return update({op:'finishSong'});
   case 'ticker':return cast?.toggle(s);
   case 'openFile':return window.Native.radioDocument(false,'');
   case 'saveFile':{
    const text=tools.exportList(s.stations);
    if(find('[data-m3u]').value!==text){handle('writeList');find('[data-report]').textContent='Проверьте избранное выше и снова нажмите «Сохранить .m3u».';return}
    return window.Native.radioDocument(true,text);
   }
   case 'clearRecent':journal.clear();return paint();
   case 'writeList':{
    const out=find('[data-m3u]');out.value=tools.exportList(s.stations);out.select();
    importing=null;find('[data-report]').textContent='Скопируйте выделенный текст.';return;
   }
   case 'readList':{
    const {additions,errors}=tools.playlist(find('[data-m3u]').value,s.stations,station);
    importing=additions;
    find('[data-report]').innerHTML='<small>'+esc(errors.join(' · '))+'</small>'+
     (additions.length?'<p>'+additions.map(r=>esc(r.name)+' · '+esc(host(r))).join(', ')+'</p>'+button('commitList','Добавить · '+additions.length):'<p>Нет новых ссылок.</p>');
    return;
   }
   case 'commitList':{
    if(!importing?.length)return;
    const rows=catalog([...s.stations,...importing],true);
    importing=null;find('[data-report]').replaceChildren();
    return update({op:'save',stations:rows});
   }
   case 'dismissTransfer':return dismiss();
   case 'handoff':case 'copyFolder':case 'commitTransfer':return send(kind);
   case 'play':
    if(live(s))return update({op:'stop'});
    if(s.preview&&s.preview.uuid)return update({op:'tune',station:s.preview});
    if(!s.stations.length)return openSearch();
    return update({op:'play',index:Math.max(0,s.index)});
   case 'tune':return update(live(s)&&s.index===i?{op:'stop'}:{op:'play',index:i});
   case 'next':case 'prev':return update({op:kind});
   case 'filter':favorites=!favorites;return paint();
   case 'browse':return openSearch();
   case 'manual':hideSearch();return openEditor(-1);
   case 'listen':case 'saveResult':case 'loveResult':return choose(kind,i);
   case 'reload':case 'leave':case 'more':case 'search':case 'top':case 'russia':case 'filters':case 'city':case 'reset':return filterAction(kind,i);
   case 'new':case 'add':return openEditor(-1);
   case 'edit':return openEditor(i);
   case 'cancel':closeEditor();return schedule();
   case 'delete':case 'keep':
    find('[data-confirm]').hidden=kind!=='delete';
    find('.rd-actions').hidden=kind==='delete';
    return;
   case 'remove':return submit(true);
   case 'favorite':return update({op:'save',stations:s.stations.map((r,j)=>j===i?{...r,favorite:!r.favorite}:r)});
   case 'flat':return settings({bass:0,mid:0,treble:0});
   case 'alarm':{
    const alarm=field('alarm').checked,time=field('time').value,alarmIndex=Number(field('alarmIndex').value);
    if(alarm&&!s.stations[alarmIndex])return notice('Сначала добавьте станцию.');
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return notice('Укажите время будильника.');
    return settings(alarm?{alarm,time,alarmIndex}:{alarm:false});
   }
   case 'pins':{
    const bclk=+field('bclk').value,lrck=+field('lrck').value,dout=+field('dout').value;
    const group=[bclk,lrck,dout];
    if(!group.every(p=>p===-1)&&(group.some(p=>p<0)||new Set(group).size!==3))
     return notice('Нужны три разных GPIO либо три значения «Выкл.».');
    return settings({bclk,lrck,dout});
   }
  }
 }
 root.onclick=e=>{
  const el=e.target.closest('[data-rd]');
  if(el&&!el.disabled)try{handle(el.dataset.rd)}catch(err){notice(err.message)}
 };
 root.onsubmit=e=>{e.preventDefault();submit(false)};
 root.oninput=e=>{
  const el=e.target;
  if(el.matches('[data-m3u]')){importing=null;find('[data-report]').replaceChildren();return}
  if(el.dataset.cat==='query'||el.dataset.cat==='city'){
   if(el.dataset.cat==='city')suggest();
   queuedSearch();return;
  }
  if(el.matches('[name=address]'))warn();
  if(el.dataset.knob)knob(el);
  if(el.dataset.field)dirty.add(el.dataset.field);
 };
 root.onchange=e=>{
  const el=e.target;
  if(el.matches('[data-diagnostics]'))return update({op:'diagnostics',enabled:el.checked});
  if(el.matches('[data-passport]')){journal.view(find,esc);return}
  if(el.matches('[data-history]')){journal.set(+el.value);journal.listen(active(),s);paint();return}
  if(el.matches('[data-folder]')){dismiss();paint();return}
  if(['country','genre','language','second','format'].includes(el.dataset.cat)){
   if(el.dataset.cat==='country'){el.closest('[data-cat=panel]').querySelector('[data-cat=city]').value='';find('[data-cat=suggest]').hidden=true}
   searchNow();return;
  }
  if(el.dataset.knob)settings({[el.dataset.knob]:+el.value});
  if(el===field('light'))settings({light:el.checked});
  if(el===field('sleepMin'))settings({sleepMin:+el.value});
 };
 root.onpointerdown=e=>{if(e.target.dataset.knob)dragging=true};
 function endDrag(){if(dragging){dragging=false;schedule()}}
 function visibility(){if(!visible()){clearTimeout(timer);analyzer?.stop();cast?.stop()}else if(!editor){refreshDirectory();update()}}
 document.addEventListener('visibilitychange',visibility);
 document.addEventListener('pointerup',endDrag);
 document.addEventListener('pointercancel',endDrag);
 layout();
 return {
  back(){if(browsing){hideSearch();return true}if(!editor)return false;closeEditor();schedule();return true},
  destroy(){
   analyzer?.stop();cast?.stop();
   if(window.radioFileResult===fileResult)delete window.radioFileResult;
   clearInterval(weekly);closed=true;version++;clearTimeout(timer);resetDirectory();
   document.removeEventListener('visibilitychange',visibility);
   document.removeEventListener('pointerup',endDrag);
   document.removeEventListener('pointercancel',endDrag);
  }
 };
}
window.FireRadio={mount,icon:svg('radio').replace('rd-icon','icon')};
const panel=document.querySelector('[data-webradio]');
if(panel)mount(panel);
})();
