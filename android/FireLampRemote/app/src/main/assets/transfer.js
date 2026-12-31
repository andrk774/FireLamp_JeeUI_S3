'use strict';

// Only copy known project settings. Keys, sessions, actions in progress and
// platform integrations are bound to the old phone. Never replay them.
const Transfer=(()=>{
 const maxBytes=2*1024*1024;
 const format='FireLampRemote';
 function check(ok,reason='Проверьте файл. В нём есть неверные настройки.'){
  if(!ok)throw new Error(reason);
 }
 function object(value){
  check(value!==null&&typeof value==='object'&&!Array.isArray(value));return value;
 }
 function list(values,max){
  check(Array.isArray(values)&&values.length<=max);return values;
 }
 function integer(v,min,max){check(Number.isInteger(v)&&v>=min&&v<=max);return v}
 function choice(v,options){check(options.includes(v));return v}
 function text(v,max,required=false){
  check(typeof v==='string'&&v.length<=max&&(!required||v.trim())&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v));return v;
 }
 function flags(source,target,fields){
  for(const key of fields)if(source[key]!==undefined)target[key]=choice(source[key],[true,false]);
 }
 function time(value){
  check(typeof value==='string'&&(!value||/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)));return value;
 }
 function address(value){
  const match=/^https?:\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::([1-9]\d{0,4}))?\/?$/.exec(text(value,48));
  const problem='В копии есть недопустимый адрес. Нужен локальный IPv4 без логина, пути и параметров.';
  check(match,problem);
  const octets=match[1].split('.').map(Number),[a,b]=octets;
  check(octets.join('.')===match[1]&&octets.every(n=>n<=255)&&(!match[2]||Number(match[2])<=65535)&&
   (a===10||a===127||a===172&&b>=16&&b<=31||a===192&&b===168),problem);
  return value;
 }
 function remap(rows,importing,prefix,withDemo=false){
  const map=new Map();
  for(const row of rows){
   const id=object(row).id,demo=withDemo&&row.kind==='demo';
   check(typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id)&&!map.has(id)&&(id==='demo')===demo);
   map.set(id,demo?'demo':importing?uid():prefix+map.size);
  }
  return map;
 }
 function widgets(items,kind){
  const used=new Set();
  return list(items,264).map(w=>{
   const key=text(object(w).key,12,true);
   check(!used.has(key));used.add(key);
   if(/^V(?:0|[1-9]\d{0,2})$/.test(key)){
    check(kind!=='fire'&&Number(key.slice(1))<=255&&Object.hasOwnProperty.call(templates,w.type));
   }else check(kind!=='legacy'&&Object.hasOwnProperty.call(library,key)&&library[key][2]===w.type);
   const out={key,type:text(w.type,12,true),title:text(w.title,48,true),min:integer(w.min??0,-99999,99999),max:integer(w.max??255,-99999,99999)};
   if(['slider','gauge'].includes(out.type))check(out.min<out.max);
   if(!key.startsWith('V'))check(out.min===0&&out.max===255);
   if(w.half!==undefined)out.half=integer(w.half,0,1);
   if(w.accent!==undefined)out.accent=integer(w.accent,0,4);
   if(w.folder)out.folder=text(w.folder,24);
   if(w.unit)out.unit=text(w.unit,8);
   flags(w,out,['priority']);return out;
  });
 }
 function step(b,ids,notes){
  const out={kind:object(b).kind},v=b.value;
  switch(b.kind){
   case 'level':case 'gate':break;
   case 'power':out.value=choice(v,[true,false]);break;
   case 'bri':out.value=integer(v,0,255);break;
   case 'sleep':out.value=integer(v,0,1440);break;
   case 'fx':flags(b,out,['mini']);out.value=integer(v,0,out.mini?4:65535);break;
   case 'delay':out.value=integer(v,1,600);break;
   case 'poll':out.value=integer(v,1,30);break;
   case 'wait':out.value=integer(v,0,100);out.delay=integer(b.delay,1,60);break;
   case 'color':check(/^#[0-9a-f]{6}$/i.test(text(v,7)));out.value=v.toLowerCase();break;
   case 'call':
    check(ids.has(v),'Сценарий ссылается на удалённый шаг или другую комнату.');
    out.value=ids.get(v);out.delay=integer(b.delay??0,0,600);break;
   default:check(false,'В копии есть неизвестная команда сценария.');
  }
  flags(b,out,['skip']);
  if(['gate','wait','poll'].includes(b.kind))out.fail=choice(b.fail,['stop','next','no']);
  if(notes&&b.note)out.note=text(b.note,100);
  return out;
 }
 function programs(rows,importing,notes){
  const ids=remap(list(rows,32),importing,'s');
  const scenes=rows.map(s=>{
   const dates=list(s.dates,1024).map(v=>{
    check(/^\d{4}-\d\d-\d\d$/.test(text(v,10))&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
    return v;
   });
   const out={id:ids.get(s.id),name:text(s.name,32,true),level:integer(s.level,0,100),
    logic:choice(s.logic,['all','any']),power:choice(s.power,['any','on','off']),dates,time:time(s.time)};
   if(s.threshold!=null)out.threshold=integer(s.threshold,0,100);
   if(s.temp!=null)out.temp=integer(s.temp,-60,90);
   flags(s,out,['quiet']);
   for(const k of ['yes','no'])out[k]=list(s[k],32).map(b=>step(b,ids,notes));
   return out;
  });
  // Compute maximal depth once per program, including references in the
  // alternative branch. No unbounded traversal of a supplied call graph.
  const depth=new Map(),visiting=new Set();
  function visit(s){
   if(depth.has(s.id))return depth.get(s.id);
   check(!visiting.has(s.id),'В сценариях обнаружен циклический вызов.');
   visiting.add(s.id);let size=1;
   for(const b of [...s.yes,...s.no]){
    if(b.kind==='call')size=Math.max(size,1+visit(scenes.find(t=>t.id===b.value)));
   }
   check(size<=8,'Слишком много вложенных сценариев.');
   visiting.delete(s.id);depth.set(s.id,size);return size;
  }
  scenes.forEach(visit);
  return {scenes,ids};
 }
 function television(cfg){
  const out={h:integer(cfg.h,1,478),v:integer(cfg.v,1,478),start:integer(cfg.start,0,3),
   level:integer(cfg.level,1,100),smooth:integer(cfg.smooth,0,90),fps:integer(cfg.fps,5,20)};
  flags(cfg,out,['reverse','lockCamera','separate']);
  const bounds=[['filters',0,127],['logo',0,4],['floor',0,25],['sampling',0,2]];
  if(out.separate)bounds.push(['bottom',0,477],['leftSide',1,478],['gap',0,70]);
  for(const [key,n,min,max] of [['corner',8,0,30],['gain',3,30,150],['depth',4,1,30]]){
   for(let i=0;i<n;i++)bounds.push([key+i,min,max]);
  }
  for(const [key,min,max] of bounds)if(cfg[key]!=null)out[key]=integer(cfg[key],min,max);
  integer(out.h+out.v+(out.bottom??out.h)+(out.leftSide??out.v),4,480);
  return out;
 }
 function preferences(source){
  const result={step:integer(source.step??5,1,25),vision:choice(source.vision??'normal',['normal','protan','deutan','tritan','mono']),
   swipe:choice(source.swipe??'off',['off','level','searchMenu','history','groups'])};
  flags(source,result,['large','contrast','left','steps','steady','lens','marks','vibrate','announce','delay','keys','lock','thumb','side']);
  return result;
 }

 function project(p,id,notes,importing,fire,links){
  const kind=choice(p.kind,['fire','legacy','demo']);
  const out={id,kind,name:text(p.name,64,true),widgets:widgets(p.widgets,kind)};
  if(kind!=='demo')out.base=address(p.base);
  if(p.layoutDraft)out.layoutDraft=widgets(p.layoutDraft,kind);
  flags(p,out,['briRaw','snap']);
  if(p.floor)out.floor=text(p.floor,30);
  if(p.tags)out.tags=list(p.tags,128).map(tag=>text(tag,120));
  if(p.offset!=null)out.offset=integer(p.offset,-100,100);
  if(p.firstLimit!=null)out.firstLimit=choice(p.firstLimit,[0,5,10,15,25]);
  if(p.quietFrom)out.quietFrom=time(p.quietFrom);
  if(p.quietTo)out.quietTo=time(p.quietTo);
  if(notes&&p.lightNote)out.lightNote=text(p.lightNote,90);
  if(p.parts){out.parts={};flags(object(p.parts),out.parts,['mic','ir','screen'])}
  if(p.programs){
   check(kind!=='legacy');
   const {scenes,ids}=programs(p.programs,importing,notes);
   out.programs=scenes;
   for(const [key,next] of ids)links.set(p.id+'/'+key,id+'/'+next);
  }
  if(p.tv)out.tv=television(object(p.tv));
  if(p.garland){
   const g=object(p.garland);
   const ids=list(g.ids??[],3).map(key=>{
    check(fire.has(key)&&key!==p.id,'Проверьте связи окон гирлянды.');return fire.get(key);
   });
   check(new Set(ids).size===ids.length);
   const gar={w:integer(g.w,1,480),h:integer(g.h,1,480),level:integer(g.level,1,100),mode:integer(g.mode,0,3),ids,temp:''};
   check(gar.w*gar.h<=480);flags(g,gar,['clock','snake']);
   if(g.temp!==''&&g.temp!=null){
    check(typeof g.temp==='string'&&/^-?\d{1,2}$/.test(g.temp));
    gar.temp=String(integer(Number(g.temp),-80,80));
   }
   out.garland=gar;
  }
  if(p.cables){
   out.cables={};
   for(const [name,value] of Object.entries(object(p.cables))){
    check(/^(s3|classic)\/[a-zA-Z0-9_-]{1,48}\/\d{1,3}$/.test(name)&&/^#[a-f0-9]{6}$/i.test(text(value,7)));
    out.cables[name]=value;
   }
  }
  if(p.comfort)out.comfort=list(p.comfort,128).map(b=>{
   const low=integer(object(b).low,0,100);
   return {name:text(b.name,48,true),low,high:integer(b.high,low,100)};
  });
  if(notes&&p.repairs){
   out.repairs={};
   for(const [key,row] of Object.entries(object(p.repairs))){
    check(/^(?:\d{1,3}|net|light|ir|format)$/.test(key));
    out.repairs[key]={checked:list(object(row).checked,20).map(v=>integer(v,0,19)),note:text(row.note,180),done:choice(row.done,[true,false])};
   }
  }
  return out;
 }

 function home(h,importing,notes){
  const rows=list(object(h).projects,256);
  const rooms=remap(rows,importing,'r',true);
  check(rooms.has('demo'),'В доме отсутствует демонстрационная комната.');
  const fire=new Map(rows.filter(p=>p.kind==='fire').map(p=>[p.id,rooms.get(p.id)]));
  const links=new Map();
  const result={
   spaceName:text(h.spaceName??'Основной',64,true),
   interval:choice(h.interval??8,[0,5,8,15,30,60]),
   projects:rows.map(p=>project(p,rooms.get(p.id),notes,importing,fire,links))
  };
  if(importing){result.spaceId=uid();result.active='demo'}
  flags(h,result,['tall','simple','welcomed']);
  if(h.comfort)result.comfort=preferences(object(h.comfort));
  if(h.hidden)result.hidden=list(h.hidden,2).map(k=>choice(k,['tv','radio']));
  if(h.roomSets){
   const groups=list(h.roomSets,256),ids=remap(groups,importing,'g');
   result.roomSets=[];
   for(const g of groups){
    // The local editor may still show a deleted room or scenario. Export only
    // live references, but never silently repair a broken incoming document.
    const members=list(g.rooms,256),shortcuts=list(g.links??[],8192);
    const linked=key=>typeof key==='string'&&links.has(key)&&members.includes(key.split('/')[0]);
    if(importing)check(members.length&&members.every(k=>fire.has(k))&&shortcuts.every(linked),'Проверьте комнаты и сценарии в группе.');
    const rooms=members.filter(k=>fire.has(k)).map(k=>fire.get(k));
    if(!rooms.length)continue;
    check(rooms.length===new Set(rooms).size);
    const copied={id:ids.get(g.id),name:text(g.name,48,true),rooms,links:shortcuts.filter(linked).map(k=>links.get(k))};
    flags(g,copied,['favorite']);result.roomSets.push(copied);
   }
  }
  return result;
 }
 function parse(raw){
  let data;
  try{
   data=JSON.parse(raw,(key,v)=>{
    // Prevent prototype keys or login fields even inside unrecognised sections.
    if(/^(?:__proto__|constructor|prototype|secret|password|token|credentials|authorization|apikey)$/i.test(key))throw Error();
    return v;
   });
  }catch{throw Error('Не удалось прочитать копию. Выберите JSON, сохранённый в FireLamp Remote.')}
  check(data?.format===format&&data.version===1,'Нужна копия настроек FireLamp Remote поддерживаемой версии.');
  check(list(data.homes,64).length>0,'В копии нет домов.');
  return data.homes.map(h=>home(h,true,data.notes===true));
 }
 const label=(id,title,primary=false)=>'<button type="button" class="'+(primary?'primary':'outline')+'" id="'+id+'">'+title+'</button>';
 const errorBox='<p id="backupError" role="alert" class="alert" hidden></p>';
 function error(message){
  const box=$('#backupError');
  if(box){box.hidden=false;box.textContent=message;box.scrollIntoView({block:'nearest'})}
 }
 function describe(homes){
  const projects=homes.flatMap(h=>h.projects);
  return 'Домов · '+homes.length+'　Устройств · '+projects.filter(p=>p.kind!=='demo').length+
   '　Виджетов · '+projects.reduce((n,p)=>n+p.widgets.length,0)+
   '　Сценариев · '+projects.reduce((n,p)=>n+(p.programs?.length||0),0);
 }
 function encode(blob){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result);
   reader.onerror=()=>reject(Error('Не удалось подготовить файл.'));
   reader.readAsDataURL(blob);
  });
 }
 async function download(button){
  button.disabled=true;$('#backupError').hidden=true;
  try{
   const notes=$('#backupNotes').checked;
   const homes=[db,...(db.archives||[])].map(h=>home(h,false,notes));
   check(homes.length<=64,'Для одной копии доступно до 64 домов.');
   const blob=new Blob([JSON.stringify({format,version:1,notes,homes})],{type:'application/json'});
   check(blob.size<=maxBytes,'Копия больше 2 МиБ. Попробуйте сохранить её без заметок.');
   const name='FireLamp-Remote-'+new Date().toISOString().slice(0,10)+'.json';
   const url=await encode(blob);
   if(!button.isConnected)return;
   if(window.Native){
    check(window.Native.studioFile?.(name,url),'Не удалось открыть окно сохранения. Обновите приложение или попробуйте снова.');
   }else{
    const a=document.createElement('a');a.download=name;a.href=url;
    button.after(a);a.click();a.remove();
   }
  }catch(e){if(button.isConnected)error(e.message)}
  finally{button.disabled=false}
 }
 function open(){
  sheet('Перенос на другой телефон',
   '<h3>На старом телефоне</h3><p class="help">'+describe([db,...(db.archives||[])])+'</p>'+
   '<p>Сохраните дома, адреса, пульты, группы, сценарии, настройки интерфейса, ТВ и гирлянд в один файл JSON.</p>'+
   '<label class="check"><input type="checkbox" id="backupNotes"> Включить заметки комнат, диагностики и шагов</label>'+
   '<small>Файл не зашифрован. Проверьте подписи и заметки на личные данные. Передайте его напрямую между своими устройствами.</small>'+
   label('backupSave','Сохранить копию')+
   '<h3>На новом телефоне</h3><p>Сначала покажем состав и адреса. Дома добавятся отдельно, текущие настройки сохранятся.</p>'+
   label('backupChoose','Выбрать копию',true)+
   '<input id="backupFile" type="file" accept="application/json,.json" hidden>'+errorBox+
   '<details><summary>Что переносить отдельно</summary><p>Пароли owner и токены Legacy введите заново. Настройте заново системные виджеты, плитку Android и часы. Фотографии плана, альбомы, работы мастерской и плейлисты в эту копию не входят.</p></details>');
  const input=$('#backupFile'),button=$('#backupSave');
  button.onclick=()=>download(button);
  $('#backupChoose').onclick=()=>input.click();
  input.onchange=async()=>{
   const file=input.files?.[0];input.value='';
   if(!file)return;
   input.disabled=true;$('#backupChoose').disabled=true;$('#backupError').hidden=true;
   try{
    check(file.size>0&&file.size<=maxBytes,'Выберите непустой JSON размером до 2 МиБ.');
    const raw=await file.text();
    if(!input.isConnected)return;
    const homes=parse(raw);
    preview(homes);
   }catch(e){
    if(!input.isConnected)return;
    error(e.message||'Не удалось открыть файл.');
    input.disabled=false;$('#backupChoose').disabled=false;
   }
  };
 }
 function preview(homes){
  const existing=new Set([db.spaceName||'Основной',...(db.archives||[]).map(h=>h.spaceName)].map(s=>s.trim().toLowerCase()));
  for(const h of homes){
   const base=h.spaceName;
   for(let n=2;existing.has(h.spaceName.trim().toLowerCase());n++){
    const suffix=' ('+n+')';h.spaceName=base.slice(0,64-suffix.length)+suffix;
   }
   existing.add(h.spaceName.trim().toLowerCase());
  }
  const addresses=homes.map(h=>'<article class="panel"><h3>'+esc(h.spaceName)+'</h3>'+
    h.projects.filter(p=>p.kind!=='demo').map(p=>'<p><strong>'+esc(p.name)+'</strong><br><small>'+
    (p.kind==='legacy'?'Legacy':'FireLamp')+' · '+esc(p.base)+'</small></p>').join('')+'</article>').join('');
  sheet('Проверьте копию','<p>'+describe(homes)+'</p>'+addresses+
   '<p>Добавим эти дома отдельно. Пульт останется на прежнем экране. Команды на лампы не отправляются.</p>'+
   '<label class="check"><input type="checkbox" id="backupAgree"> Я проверил адреса и доверяю этому файлу</label>'+
   label('backupApply','Добавить дома',true)+errorBox+label('backupBack','Отмена'));
  const button=$('#backupApply'),agree=$('#backupAgree');
  button.disabled=true;agree.onchange=()=>button.disabled=!agree.checked;
  $('#backupBack').onclick=open;
  const original=db,stored=localStorage.getItem('firelamp.v1');
  button.onclick=()=>{
   if(!agree.checked||button.disabled||!button.isConnected)return;
   button.disabled=true;
   try{
    check(db===original&&localStorage.getItem('firelamp.v1')===stored,'Данные изменились. Откройте копию ещё раз.');
    check((db.archives?.length||0)+1+homes.length<=64,'После переноса будет больше 64 домов. Освободите место перед импортом.');
    const archives=[...(db.archives||[]),...homes];
    // One synchronous write. Do not replace the live db or project objects,
    // and do not bind any existing Android widget or key to an imported ID.
    try{localStorage.setItem('firelamp.v1',JSON.stringify({...db,archives}))}
    catch{throw Error('Нет места для копии. Текущие дома сохранены. Освободите место и повторите попытку.')}
    db.archives=archives;
   }catch(e){error(e.message);button.disabled=false;return}
   sheet('Копия добавлена','<p>'+describe(homes)+'</p><p>Выберите новый дом и сверьте сеть Wi-Fi. В настройках защищённых проектов заново введите пароль или токен. Проверьте подключение до очистки старого телефона.</p>'+
    label('backupHomes','Перейти к моим домам',true));
   $('#backupHomes').onclick=()=>Spaces.act('list');
  };
 }
 return {open};
})();
