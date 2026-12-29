'use strict';
const $=id=>document.getElementById(id),hint=v=>$('hint').textContent=v;
let key=location.hash.slice(1),state,last=Date.now(),busy=false,version=0;
history.replaceState(null,'','/');
const word=(ru,en)=>state?.me.lang==='en'?en:ru;
const labels={night:'Ночник',off:'Выключить',scene:'Выбрать сцену',vote:'Голосовать',suggest:'Предложить сцену',event:'Календарь',help:'Помощь',handover:'Передача управления',busy:'Не беспокоить',extend:'Продлить',resident:'Жилец',visitor:'Гость',nanny:'Уход за ребёнком',reader:'Наблюдатель',owner:'Хозяин'};
const en={night:'Night light',off:'Off',scene:'Play scene',vote:'Vote',suggest:'Suggest a scene',event:'Calendar',help:'Get help',handover:'Pass control',busy:'Do not disturb',extend:'Extend visit',resident:'Resident',visitor:'Guest',nanny:'Caregiver',reader:'Observer',owner:'Owner'};
const label=k=>word(labels[k],en[k])||k;
const when=n=>new Date(n*1000).toLocaleString(word('ru','en'));
const add=(parent,tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;parent.append(e);return e};
const button=(p,title,action,cls='')=>{const b=add(p,'button',title,cls);b.onclick=action;return b};
const pick=(p,options)=>{const e=add(p,'select');for(const [k,v] of options)e.add(new Option(v,k));return e};
function check(p,title,value){
 const a=add(p,'label'),box=add(a,'input');box.type='checkbox';box.checked=value;a.append(title);return box;
}
const marks=(p,list,on=[])=>{const entries=list.map(([k,v])=>[k,check(p,v,on.includes(k))]);return ()=>entries.filter(([,b])=>b.checked).map(([k])=>k)};
const group=(p,title)=>{const d=add(p,'details');add(d,'summary',title);return d};
function closeSession(){
 version++;key='';state=null;
 for(const id of ['screen','sample','admin'])$(id).replaceChildren();
 $('admin').hidden=true;$('preview').close();hint('Откройте приглашение заново · Open your invitation again');
}
$('lock').onclick=closeSession;$('return').onclick=()=>$('preview').close();
for(const k of ['keydown','pointerdown','input'])document.addEventListener(k,()=>last=Date.now());
setInterval(()=>{if(key&&(Date.now()-last>180000||state?.me.until&&Date.now()/1000>=state.me.until))closeSession()},1000);
window.addEventListener('pagehide',closeSession);
async function api(op='state',params={}){
 if(!key){closeSession();return}
 if(busy)return;
 const ticket=version;busy=true;
 try{
  const res=await fetch('/state',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({op,...params})});
  if(ticket!==version)return;
  if(res.status===403){
   if(op==='state')return closeSession();
   return hint(word('Доступ приостановлен или действие запрещено','Access paused or denied'));
  }
  if(res.status===409)return hint('На другом устройстве сцена изменилась. Скопируйте свой текст и обновите данные перед новой правкой.');
  if(!res.ok)return hint(res.status===502?word('Нет ответа лампы. Проверьте её состояние','Check the lamp, no reply'):word('Проверьте данные, права и текущие запросы','Check the values, rights and open requests'));
  const received=await res.json();if(ticket!==version)return;
  if(op==='preview'){
   const old=state;state=received;draw($('sample'));
   $('sample').querySelectorAll('button,select,input').forEach(el=>el.disabled=true);
   add($('sample'),'p','Скрытые действия · '+Object.values(old.roles).flat().filter((v,i,a)=>!received.me.rights.includes(v)&&a.indexOf(v)===i).map(v=>labels[v]).join(', '));
   state=old;$('preview').showModal();return;
  }
  state=received;
  hint(state.simulation?word('Демонстрация · команды не отправляются','Simulation · no output'):word('Управление реальными лампами','Live lamps'));
  document.documentElement.lang=state.me.lang;$('lock').textContent=word('Закрыть сеанс','Lock');
  draw($('screen'));$('admin').hidden=state.me.id!==0;
  if(state.me.id===0)admin();
 }catch(e){hint(word('Нет ответа. Проверьте соединение','No response. Check your connection'))}
 finally{busy=false}
}
function noticed(r){
 if(!r.note)return {noticed:0};
 return confirm(r.note+' · '+when(r.until))?{noticed:r.until}:null;
}
function draw(p){
 p.replaceChildren();
 const {me,rooms,scenes,names}=state,owner=me.id===0,has=k=>me.rights.includes(k);
 const head=add(p,'article','','wide');
 add(head,'h2',me.name+' · '+label(me.role));
 add(head,'p',word('Настройки действуют только в этом сеансе. Обновляйте экран для новых событий.','Settings last for this session. Refresh to see new events.'));
 if(me.until)add(head,'p',word('Доступ до ','Access until ')+when(me.until));
 button(head,word('Обновить','Refresh'),()=>api());
 const personal=group(head,word('Мои комнаты и закладки','My rooms and favorites'));
 const homes=marks(personal,rooms.map(r=>[r.id,r.name]),me.home);
 button(personal,word('Сохранить выбор','Save selection'),()=>api('home',{rooms:homes()}));
 scenes.forEach((title,scene)=>{
  const l=add(personal,'div','','line');
  button(l,(me.stars.includes(scene)?'★ ':'☆ ')+title,()=>api('favorite',{scene}));
  if(owner)button(l,state.favorites.includes(scene)?'Убрать из общих':'Добавить всем',()=>api('collect',{scene}));
 });
 if(state.favorites.length)add(head,'p',word('Для всех · ','Family · ')+state.favorites.map(i=>scenes[i]).join(' · '));
 for(const r of rooms.filter(r=>me.home.includes(r.id))){
  const card=add(p,'article'),room=r.id;
  const send=(op,more={})=>api(op,{room,...more});
  const act=(op,more={})=>{const info=noticed(r);if(info)send(op,{...more,...info})};
  add(card,'h2',r.name);add(card,'small',word('Предел ','Limit ')+r.limit+'%');
  if(r.note)add(card,'p',r.note+' · '+when(r.until));
  const control=add(card,'div','','line');
  for(const op of ['night','off'])if(has(op))button(control,label(op),()=>act(op),op==='night'?'go':'');
  const select=pick(card,scenes.map((title,i)=>[i,title]));
  if(me.stars.length)select.value=me.stars[0];
  if(has('scene'))button(card,label('scene'),()=>act('scene',{scene:+select.value}));
  if(has('suggest'))button(card,label('suggest'),()=>send('suggest',{scene:+select.value}));
  if(has('help'))button(card,label('help'),()=>send('help'));
  if(me.until&&me.until-state.now<=900)button(card,label('extend'),()=>send('extend'));
  if(has('busy'))button(card,label('busy'),()=>{
   const text=prompt(word('Причина на ближайшие 15 минут','Note for 15 minutes'));
   if(text)send('busy',{text,minutes:15});
  });
  if(r.poll){
   const {poll:q}=r;
   add(card,'h3',word('Голосование','Vote')+' · '+when(q.end));
   q.tally.forEach((v,i)=>add(card,'p',(q.mine===i?'✓ ':'')+scenes[i]+' · '+v));
   if(q.state==='open'&&has('vote'))button(card,label('vote'),()=>send('vote',{scene:+select.value}));
   if(q.winner!==undefined)add(card,'p','★ '+scenes[q.winner]+' · '+q.state);
   if(q.state==='empty')add(card,'p',word('Нет голосов','No votes'));
  }
  if(owner&&r.poll?.state!=='open'){
   const vote=group(card,'Начать голосование');
   const duration=pick(vote,[[60,'1 мин'],[300,'5 мин'],[900,'15 мин']]);
   const play=check(vote,'Запустить победителя после окончания',false);
   button(vote,'Открыть',()=>send('ballot',{seconds:+duration.value,auto:play.checked}));
  }
  const settings=group(card,word('Участники и настройки','People and settings'));
  button(settings,word('Моё название','My alias'),()=>{const name=prompt(word('Название','Name'),r.name);if(name)send('alias',{name})});
  for(const person of names[room]){
   const info=group(settings,person.name+' · '+label(person.role));
   if(owner)add(info,'p',person.rights.map(label).join(' · '));
   if(has('handover')&&me.id!==person.id&&['resident','owner'].includes(person.role))
    button(info,label('handover'),()=>send('handover',{id:person.id}));
  }
  if(r.offer===me.id)button(card,word('Принять управление','Accept control'),()=>send('accept'));
  if(r.controller)add(card,'p',word('Управляет · ','Controls · ')+(names[room].find(i=>i.id===r.controller)?.name||'…'));
  if(has('event')){
   const box=group(card,label('event')),input=add(box,'input');input.type='datetime-local';
   button(box,word('Добавить напоминание','Add reminder'),()=>send('event',{at:Math.floor(new Date(input.value).getTime()/1000),scene:+select.value}));
  }
  for(const item of state.events.filter(e=>e.room===room)){
   const event=group(card,when(item.at)+' · '+scenes[item.scene]);
   event.className='c'+item.uid%4;add(event,'p',item.by+' · '+label(item.role));
  }
  for(const e of r.history)add(card,'small',e.by+' · '+label(e.kind)+' · '+when(e.at)+' ');
 }
 if(state.inbox.length){
  const list=add(p,'article','','wide');add(list,'h2',word('Пожелания и запросы','Requests'));
  for(const e of state.inbox.slice().reverse()){
   const line=add(list,'div','','line'),r=rooms.find(x=>x.id===e.room);
   add(line,'span',[r.name,e.by,label(e.kind),scenes[e.scene],e.status].filter(Boolean).join(' · '));
   if(owner&&e.status==='waiting'){
    const time=e.kind==='extend'?pick(line,state.durations.map(v=>[v,v+' мин'])):null;
    button(line,e.kind==='suggest'?'Одобрить и включить':'Принять',()=>{
     const info=e.kind==='suggest'?noticed(r):{};if(info)api('decide',{id:e.id,approve:true,minutes:time?+time.value:0,...info});
    });
    button(line,'Отклонить',()=>api('decide',{id:e.id,approve:false}));
   }
  }
 }
}
function admin(){
 const a=$('admin');a.replaceChildren();
 const top=add(a,'article','','wide');add(top,'h2','Доступ');
 button(top,state.paused?'Возобновить приглашения':'Пауза всех гостей',()=>api('pause'));
 if(state.issued){
  add(top,'p','Сохраните ссылку гостя сейчас. После обновления она исчезнет.');
  const field=add(top,'input');field.readOnly=true;field.value=location.origin+'/#'+state.issued;field.onfocus=()=>field.select();
 }
 const roles=Object.keys(state.roles).map(k=>[k,label(k)]);
 const settings=group(top,'Разрешённые возможности');
 add(settings,'p','Расширение списка не добавляет прав уже приглашённым. Снятие отметки отзывает право у всех.');
 const allow=marks(settings,[...new Set(Object.values(state.roles).flat())].map(k=>[k,label(k)]),state.enabled);
 button(settings,'Применить',()=>api('enable',{rights:allow()}));
 const compare=group(top,'Сравнить роли'),x=pick(compare,roles),y=pick(compare,roles),out=add(compare,'p');
 x.onchange=y.onchange=()=>{
  const from=state.roles[x.value],to=state.roles[y.value];
  out.textContent='Уйдут · '+from.filter(k=>!to.includes(k)).map(label).join(', ')+' / Появятся · '+to.filter(k=>!from.includes(k)).map(label).join(', ');
 };y.value='resident';x.onchange();
 const create=add(a,'article');add(create,'h2','Новое приглашение');
 const person=add(create,'input');person.placeholder='Имя или устройство';person.maxLength=40;
 const role=pick(create,roles),lang=pick(create,[['ru','Русский'],['en','English']]),duration=pick(create,state.durations.map(v=>[v,v+' мин'])),until=add(create,'p');
 duration.onchange=()=>until.textContent='Доступ до '+when(Math.floor(Date.now()/1000)+60*Number(duration.value));duration.onchange();
 const rooms=marks(create,state.rooms.map(r=>[r.id,r.name]),[state.rooms[0].id]);
 const actions=add(create,'div');let rights;
 role.onchange=()=>{
  actions.replaceChildren();
  const available=state.roles[role.value].filter(k=>state.enabled.includes(k));
  rights=marks(actions,available.map(k=>[k,label(k)]),available);
  const unavailable=state.roles[role.value].filter(k=>!available.includes(k));
  if(unavailable.length)add(actions,'small','Сначала разрешите в настройках · '+unavailable.map(label).join(', '));
 };role.onchange();
 const invite=op=>api(op,{name:person.value,role:role.value,lang:lang.value,minutes:+duration.value,rooms:rooms(),rights:rights()});
 button(create,'Предпросмотр',()=>invite('preview'));
 button(create,'Создать ссылку',()=>invite('invite'),'go');
 const editor=add(a,'article');add(editor,'h2','Семейные сцены');
 add(editor,'p','Правки сохраняются до перезапуска сервера. Во время голосования, до ответа на предложение или будущего показа правки заблокированы.');
 const selected=pick(editor,state.edits.map(s=>[s.scene,s.name]));
 selected.value=String(state.editing??0);
 const form=add(editor,'div');
 selected.onchange=()=>{
  form.replaceChildren();
  const s=state.edits[+selected.value];
  add(form,'small','Версия '+s.revision);
  const field=(name,value,max)=>{
   const label=add(form,'label',name), input=add(label,'input');
   input.value=value;
   if(max){input.type='number';input.max=max;input.min=max===50?1:0}else input.maxLength=40;
   return input;
  };
  const name=field('Название',s.name), effect=field('Номер эффекта',s.effect,65535), level=field('Яркость, %',s.level,50);
  button(form,'Сохранить сцену',()=>{
   if(!name.value.trim()||!effect.value||!level.value||!effect.checkValidity()||!level.checkValidity())return hint('Проверьте поля сцены');
   api('edit',{scene:s.scene,revision:s.revision,name:name.value,effect:+effect.value,level:+level.value});
  },'go');
  button(form,'Править с телефона',()=>api('editor',{scene:s.scene}));
 };
 selected.onchange();
 if(state.editing!==null){
  add(editor,'p','Открыт доступ к сцене «'+state.scenes[state.editing]+'». Новое приглашение отменит предыдущее.');
  if(state.editKey){
   const link=add(editor,'input');link.readOnly=true;link.value=location.origin+'/edit#'+state.editKey;link.onclick=()=>link.select();
   add(editor,'small','Вставьте в настройках FireLamp Remote в течение 5 минут. Только доверенная Wi-Fi сеть, без шифрования.');
  }
  button(editor,'Завершить доступ к сцене',()=>api('endEditor'));
 }
 const people=add(a,'article');add(people,'h2','Устройства');
 for(const g of state.guests){
  const row=add(people,'div');
  add(row,'p',g.name+' · '+(g.until<=state.now?'Истёк':g.connected?'Вход был':'Ожидает')+' · '+when(g.until));
  button(row,'Отозвать',()=>api('revoke',{id:g.id}));
 }
}
api();
