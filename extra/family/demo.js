'use strict';
// Installed only by family_demo.py. No room addresses, account credentials,
// storage or network services exist in this offline household.
window.FireHomeDemo=true;
window.bootFireHomeDemo=(root=document.getElementById('family'),onExit)=>{
 const {roles,durations}=/*DEMO_RULES*/null;
 const all=[...new Set(Object.values(roles).flat())].sort();
 const now=()=>Math.floor(Date.now()/1000);
 const copy=value=>JSON.parse(JSON.stringify(value));
 const colors=['#68ebbd','#72baff','#bea5ff','#ffabce','#ff9a7f','#ffce78','#afdf78','#6bdeeb'];
 const titles={owner:'Хозяин',resident:'Жилец',visitor:'Гость',reader:'Наблюдатель',nanny:'Няня'};
 const rooms=['Гостиная','Спальня','Балкон','Детская'].map((name,id)=>({
  id,name,limit:[35,18,28,12][id],note:'',until:0,controller:0,offer:-1,history:[]
 }));
 const scenes=['Тёплый вечер','Полярное сияние','Чтение','Рассвет','Тихая ночь'].map((name,scene)=>({
  scene,name,level:[14,20,26,30,4][scene],effect:[2,5,1,8,4][scene],revision:1
 }));
 function member(id,name,role,avatar,rooms,minutes,rights=roles[role],lang='ru'){
  return {id,name,role,avatar,rooms,lang,rights:[...rights],until:id?now()+60*minutes:0,
   stars:[],aliases:{},home:[...rooms],connected:false,lastSeen:0};
 }
 const owner=member(0,'Анна','owner',0,[0,1,2,3],0,all);
 const people=new Map([
  [0,owner],
  [1,member(1,'Павел','resident',1,[0,1,2],480)],
  [2,member(2,'Лиза','visitor',2,[0],15)],
  [3,member(3,'Вера','nanny',5,[3],120)]
 ]);
 owner.stars=[0,4];
 people.get(1).stars=[2];
 people.get(1).connected=true;
 people.get(1).lastSeen=now()-120;
 rooms[0].history=[{at:now()-120,by:'Павел',kind:'scene',scene:0}];
 rooms[1].history=[{at:now()-620,by:'Анна',kind:'off',scene:null}];
 rooms[3].history=[{at:now()-300,by:'Анна',kind:'night',scene:null}];
 const favorites=[0,1];
 let inbox=[{id:4,uid:1,room:2,kind:'suggest',scene:1,status:'waiting',by:'Павел',at:now()-180}];
 let events=[{uid:0,by:'Анна',role:'owner',room:3,scene:4,at:now()+3600}];
 let enabled=[...all],paused=false,editor=null,serial=4;
 const active=id=>people.has(id)&&(id===0||people.get(id).until>now());
 const require=(valid,status=400)=>{if(!valid)throw Object.assign(new Error('Invalid demo action'),{status})};
 function number(n,lo,hi){require(Number.isInteger(n)&&n>=lo&&n<=hi);return n}
 function text(s,max=40){
  require(typeof s==='string'&&s.trim()&&Array.from(s.trim()).length<=max&&!/[\p{C}\p{Zl}\p{Zp}]/u.test(s));
  return s.trim();
 }
 function subset(values,choices,allowDuplicates=false){
  require(Array.isArray(values)&&values.every(v=>choices.includes(v)));
  const unique=[...new Set(values)];
  require(allowDuplicates||unique.length===values.length);
  return unique;
 }
 const scene=n=>number(n,0,scenes.length-1);
 function grant(p){
  require(typeof p.role==='string'&&Object.hasOwn(roles,p.role));
  const ids=subset(p.rooms,owner.rooms);
  require(ids.length>0&&p.rooms.length<=rooms.length);
  const rights=subset(p.rights,roles[p.role].filter(v=>enabled.includes(v)));
  return {role:p.role,rooms:ids.sort((a,b)=>a-b),rights:rights.sort()};
 }
 function toggle(list,index){
  const at=list.indexOf(scene(index));
  if(at<0)list.push(index);else list.splice(at,1);
 }
 function tally(poll){
  const counts=scenes.map(()=>0);
  for(const [id,choice] of poll.votes)if(active(id))counts[choice]++;
  return counts;
 }
 function allowed(id,room,action){
  const member=people.get(id);
  if(!active(id)||!member.rooms.includes(room))return false;
  if(action==='extend')return id!==0;
  if(action==='handover'&&!member.rights.some(r=>['off','night','scene'].includes(r)))return false;
  return member.rights.includes(action);
 }
 function finish(){
  for(const m of people.values())if(m.id&&(paused||!active(m.id)))m.connected=false;
  inbox=inbox.filter(i=>allowed(i.uid,i.room,i.kind));
  events=events.filter(e=>allowed(e.uid,e.room,'event'));
  for(const r of rooms){
   if(paused||!allowed(r.controller,r.id,'handover')||(r.offer>=0&&!allowed(r.offer,r.id,'handover'))){
    r.controller=0;r.offer=-1;
   }
   if(r.until<=now()||!allowed(r.busyBy,r.id,'busy')){r.until=0;r.note=''}
   if(r.poll?.state==='open'){
    for(const id of r.poll.votes.keys())if(!allowed(id,r.id,'vote'))r.poll.votes.delete(id);
   }
   const q=r.poll;
   if(!q||q.end>now()||q.state!=='open')continue;
   const counts=tally(q),best=Math.max(...counts);
   if(!best){q.state='empty';continue}
   const tied=scenes.filter(s=>counts[s.scene]===best);
   q.winner=tied[Math.floor(Math.random()*tied.length)].scene;
   q.state=!q.auto?'result':paused||r.until>now()||now()-q.end>30?'held':'simulation';
  }
 }
 function roomRights(m,r){
  return m.rights.filter(action=>{
   if(action==='handover')return !paused&&allowed(m.id,r.id,action)&&
    (!m.id||r.controller===m.id||(!r.controller&&r.offer<0));
   return !m.id||!r.controller||r.controller===m.id||!['night','off','scene'].includes(action);
  });
 }
 function view(user){
  const names={},isOwner=user.id===0;
  const shared=user.rooms.map(id=>{
   const r=rooms[id],{name,limit,until,history,controller,offer,poll}=r;
   const card={id,name:user.aliases[id]||name,limit,history,until,note:until>now()?r.note:'',
    controller:active(controller)?controller:0,offer:active(offer)?offer:-1};
   if(poll){
    const {votes,...data}=poll;
    card.poll={...data,mine:votes.get(user.id)??null,tally:tally(poll)};
   }
   const canPass=roomRights(user,r).includes('handover');
   names[id]=[...people.values()].filter(m=>active(m.id)&&(!m.id||!paused)&&m.rooms.includes(id)).map(m=>({
    id:m.id,name:m.name,role:m.role,avatar:m.avatar,canReceive:canPass&&m.id!==user.id&&allowed(m.id,id,'handover'),
    rights:isOwner?roomRights(m,r):[]
   }));
   return card;
  });
  const result={me:user,now:now(),rooms:shared,names,simulation:true,favorites,scenes:scenes.map(s=>s.name),
   events:events.filter(e=>names[e.room]?.some(p=>p.id===e.uid)).map(e=>({
    ...e,by:people.get(e.uid).name,role:people.get(e.uid).role
   })),
   inbox:inbox.filter(i=>isOwner||(user.rooms.includes(i.room)&&(i.uid===user.id||i.kind==='suggest')))};
  if(isOwner)Object.assign(result,{roles,enabled,paused,durations,edits:scenes,
   editing:editor&&editor.until>now()?editor.scene:null,
   guests:[...people.values()].filter(m=>m.id).map(({id,name,avatar,role,until,connected,lastSeen,rights,rooms})=>
    ({id,name,avatar,role,until,connected,lastSeen,rights,rooms}))});
  return result;
 }
 function decide(p){
  const item=inbox.find(i=>i.id===p.id);
  require(item?.status==='waiting'&&typeof p.approve==='boolean');
  if(!p.approve){item.status='declined';return}
  require(!paused&&allowed(item.uid,item.room,item.kind));
  if(item.kind==='extend'){
   require(durations.includes(p.minutes));people.get(item.uid).until+=60*p.minutes;
  }else if(item.kind==='suggest'){
   const room=rooms[item.room];
   require(room.until<=now()||p.noticed===room.until);
  }
  item.status='accepted';
 }
 function administer(op,p,extra){
  if(op==='enable'){
   enabled=subset(p.rights,all).sort();
   for(const m of people.values())if(m.id){
    m.rights=m.rights.filter(r=>enabled.includes(r));
   }
  }else if(op==='invite'||op==='preview'){
   require(!paused&&durations.includes(p.minutes)&&['en','ru'].includes(p.lang??'ru'));
   const {role,rooms,rights}=grant(p);
   const m=member(-1,text(p.name),role,(serial+1)%8,rooms,p.minutes,rights,p.lang);
   if(op==='preview')return view(m);
   require(people.size<65);
   m.id=++serial;
   people.set(m.id,m);extra.issued='demo-'+m.id;
   note.textContent='Профиль добавлен. Выберите его, чтобы открыть панель нового участника.';
  }else if(op==='access'){
   require(p.id>0&&active(p.id)&&!paused&&Object.keys(p).length===5);
   const m=people.get(p.id);
   Object.assign(m,grant(p));
   m.home=m.home.filter(id=>m.rooms.includes(id));
   if(!m.home.length)m.home=[...m.rooms];
   for(const id of Object.keys(m.aliases))if(!m.rooms.includes(+id))delete m.aliases[id];
  }else if(op==='revoke'){
   require(p.id>0&&people.has(p.id));
   people.delete(p.id);
  }else if(op==='pause')paused=!paused;
  else if(op==='collect')toggle(favorites,p.scene);
  else if(op==='decide')decide(p);
  else if(op==='endEditor')editor=null;
  else if(op==='editor'){
   require(!paused);
   editor={scene:scene(p.scene),until:now()+300};extra.editKey='demo-editor';
  }else if(op==='edit'){
   const s=scenes[scene(p.scene)];
   require(s.revision===p.revision,409);
   require(!rooms.some(r=>r.poll?.state==='open')&&
    !inbox.some(i=>i.scene===s.scene&&i.status==='waiting')&&
    !events.some(e=>e.scene===s.scene&&e.at>=now()));
   Object.assign(s,{name:text(p.name),effect:number(p.effect,0,65535),level:number(p.level,1,50),revision:s.revision+1});
  }else require(false);
 }
 function inRoom(user,op,p){
  const uid=user.id,room=number(p.room,0,rooms.length-1),r=rooms[room];
  require(user.rooms.includes(room),403);
  if(uid)require(user.rights.includes(op)||['alias','extend','accept'].includes(op),403);
  if(!active(r.controller)){r.controller=0;r.offer=-1}
  if(['night','off','scene'].includes(op)){
   require(!uid||r.controller===0||r.controller===uid,403);
   require(r.until<=now()||p.noticed===r.until);
   const entry={at:now(),by:user.name,kind:op,scene:op==='scene'?scene(p.scene):null};
   r.history=[entry,...r.history.slice(0,3)];
  }else if(op==='alias')user.aliases[room]=text(p.name);
  else if(['help','suggest','extend'].includes(op)){
   if(op==='extend')require(uid&&user.until-now()<=900);
   require(!inbox.some(i=>i.uid===uid&&i.room===room&&i.kind===op&&i.status==='waiting'));
   const entry={room,kind:op,by:user.name,uid,status:'waiting',at:now()};
   if(op==='suggest')entry.scene=scene(p.scene);
   if(inbox.length>=128){
    const index=inbox.findIndex(i=>i.status!=='waiting');require(index>=0);inbox.splice(index,1);
   }
   inbox.push({...entry,id:++serial});
  }else if(op==='busy'){
   Object.assign(r,{busyBy:uid,note:text(p.text,96),until:now()+60*number(p.minutes,1,120)});
  }else if(op==='event'){
   events=events.filter(e=>e.at>=now()-86400);
   require(events.length<128);
   events.push({at:number(p.at,now(),now()+366*86400),room,uid,by:user.name,role:user.role,scene:scene(p.scene)});
   events.sort((a,b)=>a.at-b.at);
  }else if(op==='ballot'){
   require(!uid&&typeof p.auto==='boolean'&&r.poll?.state!=='open');
   r.poll={end:now()+number(p.seconds,10,7200),votes:new Map(),state:'open',auto:p.auto};
  }else if(op==='vote'){
   require(r.poll?.state==='open'&&now()<r.poll.end);
   r.poll.votes.set(uid,scene(p.scene));
  }else if(op==='handover'){
   require(!paused&&p.id!==uid&&allowed(uid,room,'handover')&&allowed(p.id,room,'handover'));
   require(!uid||r.controller===uid||(!r.controller&&r.offer<0));
   r.offer=p.id;r.controller=uid;
  }else if(op==='accept'){
   require(r.offer===uid&&allowed(uid,room,'handover')&&allowed(r.controller,room,'handover'));
   r.controller=uid;r.offer=-1;
  }else require(false);
 }
 function operate(uid,p){
  require(active(uid)&&(!uid||!paused),403);
  const user=people.get(uid),op=p.op,extra={};
  const restrict=!uid&&(['enable','access','revoke'].includes(op)||(op==='pause'&&!paused));
  if(!restrict)finish();
  if(op==='profile'){
   require(Object.keys(p).length===3);
   Object.assign(user,{name:text(p.name),avatar:number(p.avatar,0,7)});
  }
  else if(op==='favorite')toggle(user.stars,p.scene);
  else if(op==='home'){
   const list=subset(p.rooms,user.rooms,true);
   require(list.length&&p.rooms.length<=user.rooms.length);user.home=list;
  }else if(['night','off','scene','busy','suggest','vote','event','handover','accept','alias','extend','help','ballot'].includes(op)){
   inRoom(user,op,p);
  }else if(op!=='state'){
   require(!uid,403);
   const preview=administer(op,p,extra);
   if(preview)return preview;
  }
  if(restrict)finish();
  user.lastSeen=now();user.connected=true;
  return {...view(user),...extra};
 }

 const bar=document.createElement('aside');
 bar.id='demoSwitcher';bar.setAttribute('aria-label','Смена роли в демоверсии');
 bar.innerHTML='<div class="demoIntro"><b>Локальное демо</b><span>Выберите профиль. Обновление страницы сбросит изменения.</span></div>'+
  '<div id="demoPeople" role="group" aria-label="Профили"></div><div class="demoNote" role="status"></div>';
 if(onExit)bar.querySelector('.demoIntro span').textContent='Выберите профиль. При выходе изменения сбросятся.';
 root.before(bar);
 const note=bar.querySelector('.demoNote'),buttons=bar.querySelector('#demoPeople');
 let mounted=null,generation=0,current=-1,signature='';
 function draw(){
  const next=JSON.stringify([current,paused,...Array.from(people.values(),m=>[m.id,m.name,m.avatar,m.role,active(m.id)])]);
  if(signature===next)return;
  signature=next;
  const focus=bar.getRootNode().activeElement;
  const focused=buttons.contains(focus)?focus.dataset.person:null;
  buttons.replaceChildren();
  for(const m of people.values()){
   const b=document.createElement('button'),icon=document.createElement('span');
   b.type='button';b.dataset.person=m.id;b.disabled=!active(m.id)||!!(m.id&&paused);
   b.style.setProperty('--badge',colors[m.avatar]);
   b.setAttribute('aria-pressed',String(current===m.id));
   icon.className='demoInitial';icon.setAttribute('aria-hidden','true');
   icon.textContent=Array.from(m.name)[0].toUpperCase();
   const name=document.createElement('span'),role=document.createElement('small');
   name.className='demoName';name.textContent=m.name;
   role.textContent=!active(m.id)?'Срок истёк':m.id&&paused?'Пауза':titles[m.role];
   name.append(role);b.append(icon,name);
   b.title=m.name+' · '+role.textContent;
   b.addEventListener('click',()=>choose(m.id));
   buttons.append(b);
   if(b.dataset.person===focused)b.focus({preventScroll:true});
  }
 }
 function leave(){
  ++generation;
  mounted?.destroy();mounted=null;
  root.replaceChildren();
  current=-1;
 }
 function choose(id){
  if(current===id||!active(id)||(id&&paused))return;
  leave();
  const ticket=generation,key='demo-'+id;
  current=id;note.textContent='';draw();
  mounted=window.FireHome.mount(root,{
   origin:'',key,demo:true,
   async transport(provided,payload){
    require(ticket===generation&&provided===key,403);
    const result=copy(operate(id,payload));
    draw();
    if(result.issued){
     buttons.lastElementChild.scrollIntoView({block:'nearest'});
     bar.scrollIntoView({block:'start'});
    }else if(payload.op!=='state')note.textContent='';
    return result;
   },
   exit(){
    if(ticket!==generation)return;
    if(onExit){onExit();return}
    leave();draw();note.textContent='Выберите профиль, чтобы войти снова.';
   }
  });
 }
 choose(0);
 let pollChanged=false;
 const timer=setInterval(()=>{
  if(!bar.isConnected){clearInterval(timer);leave();return}
  if(current>0&&!active(current)){leave();note.textContent='Срок доступа истёк. Выберите другой профиль.'}
  if(rooms.some(r=>r.poll?.state==='open'&&r.poll.end<=now()))pollChanged=true;
  finish();draw();
  // Reflect the result even if nobody sends another command. Preserve open forms.
  if(pollChanged&&!root.querySelector('dialog[open],details[open]')){
   pollChanged=false;
   if(root.querySelector('.vote'))mounted?.refresh();
  }
 },1000);
 return {
  destroy(){clearInterval(timer);leave();bar.remove()},
  back(){if(mounted)mounted.back();else onExit?.()}
 };
};
