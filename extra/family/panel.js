// The browser and Remote use the same view. Only transport and session exit differ.
'use strict';
window.FireHome=(()=>{
 const icons={
  rooms:'M3 10l9-7 9 7v10H3ZM9 20v-7h6v7',
  scenes:'M10 3l2.6 6.4L19 12l-6.4 2.6L10 21l-2.6-6.4L1 12l6.4-2.6ZM19 2v6m-3-3h6',
  people:'M14 20v-2a6 6 0 0 0-12 0v2M8 4a4 4 0 1 0 .001 0M17 5a4 4 0 0 1 0 7m1 3q4 1 4 5',
  profile:'M12 3a9 9 0 1 0 .001 0M5.6 18q6.4-7 12.8 0M12 7a3 3 0 1 0 .001 0',
  inbox:'M3 17h18l-2-3v-4a7 7 0 0 0-14 0v4ZM10 20q2 2 4 0',
  refresh:'M20 9a8.5 8.5 0 1 0-.4 7M20 4v5h-5',
  lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  plus:'M4 12h16M12 4v16',off:'M12 3v9M7 6a8 8 0 1 0 10 0',
  night:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',
  check:'M4 13l5 5L20 6',exit:'M14 4H4v16h10M10 12h11l-4-4m4 4-4 4'
 };
 const dictionary={
  rooms:['Комнаты','Rooms'],scenes:['Сцены','Scenes'],people:['Люди','People'],inbox:['Запросы','Requests'],profile:['Профиль','Profile'],
  night:['Ночник','Night light'],off:['Выключить','Off'],scene:['Включить сцену','Play scene'],vote:['Голосовать','Vote'],
  suggest:['Предложить сцену','Suggest a scene'],event:['Календарь','Calendar'],help:['Попросить помощи','Get help'],
  handover:['Передать управление','Pass control'],busy:['Не беспокоить','Do not disturb'],extend:['Продлить доступ','Extend visit'],
  resident:['Жилец','Resident'],visitor:['Гость','Guest'],nanny:['Уход за ребёнком','Caregiver'],reader:['Наблюдатель','Observer'],
  owner:['Хозяин','Owner'],waiting:['Ожидает ответа','Waiting'],accepted:['Принято','Accepted'],declined:['Отклонено','Declined'],
  unknown:['Проверьте лампу','Check lamp'],expired:['Истёк срок','Expired'],cancelled:['Отменено','Cancelled']
 };
 const add=(p,tag,text='',cls='')=>{
  const el=document.createElement(tag);el.className=cls;el.textContent=text;p.append(el);return el;
 };
 function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','ico');
  path.setAttribute('d',icons[name]);svg.append(path);return svg;
 }
 function button(p,title,fn,cls='',symbol){
  const b=add(p,'button',title,cls);b.type='button';b.onclick=fn;
  if(symbol)b.prepend(icon(symbol));
  return b;
 }
 const group=(p,title)=>{const node=add(p,'details');add(node,'summary',title);return node};
 function field(p,title,value='',type='text',len=40){
  const l=add(p,'label',title),i=add(l,'input');i.type=type;i.value=value;i.maxLength=len;return i;
 }
 function pick(p,title,items,value){
  const l=add(p,'label',title),el=add(l,'select');
  for(const [key,text] of items)el.add(new Option(text,key));
  if(value!==undefined)el.value=value;
  return el;
 }
 function check(p,text,checked){
  const l=add(p,'label','','tick'),i=add(l,'input');i.type='checkbox';i.checked=checked;l.append(text);return i;
 }
 function marks(p,items,selected){
  const list=items.map(([k,v])=>[k,check(p,v,selected.includes(k))]);
  return ()=>list.filter(([,input])=>input.checked).map(([k])=>k);
 }
 function avatar(p,user){
  const a=add(p,'span',Array.from(user.name.trim())[0]?.toUpperCase()||'·','avatar tone'+(user.avatar??user.id%8));
  a.setAttribute('aria-hidden','true');a.title=user.name;return a;
 }
 const row=p=>add(p,'div','','line'),grid=p=>add(p,'div','','cards'),card=p=>add(p,'article');
 function mount(root,{key,origin,transport,exit,demo=false}){
  let state,tab='rooms',alive=true,busy=false,polling=false,selected=null,modal,notice,view,editing=false;
  let last=Date.now(),received=last,polled=last,alertTimer,job=0;
  const choices=new Map(),app=add(root,'div','','fh');
  const word=(ru,en)=>state?.me.lang==='en'?en:ru;
  const label=k=>dictionary[k]?word(...dictionary[k]):k;
  const when=s=>new Date(s*1000).toLocaleString(word('ru','en'),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const now=()=>state.now+Math.floor((Date.now()-received)/1000);
  const active=()=>state.me.id===0;
  const allowed=k=>state.me.rights.includes(k);
  const touch=()=>{last=Date.now()};
  for(const name of ['keydown','input','pointerdown','touchstart'])app.addEventListener(name,touch);
  function tell(message,error=false){
   clearTimeout(alertTimer);notice.textContent=message;notice.hidden=!message;
   notice.classList.toggle('danger',error);
   if(message)alertTimer=setTimeout(()=>notice.hidden=true,error?8500:3600);
  }
  function destroy(){
   if(!alive)return;
   alive=false;clearInterval(timer);clearTimeout(alertTimer);job++;key='';state=null;
   window.removeEventListener('pagehide',leave);if(modal?.open)modal.close();app.remove();
  }
  function leave(){destroy();exit()}
  function back(){
   if(modal?.open){modal.close();return}
   if(tab!=='rooms'){go('rooms');return}
   leave();
  }
  function go(next){
   if(busy)return;
   tab=next;editing=false;render();root.scrollIntoView({block:'start'});
  }
  function confirmAction(title,text,action,caption,id){
   modal.replaceChildren();add(modal,'h2',title);add(modal,'p',text);
   const buttons=row(modal);
   button(buttons,word('Отмена','Cancel'),()=>modal.close());
   button(buttons,caption,()=>{modal.close();action()},'warn').id=id;
   modal.showModal();
  }
  function preview(received){
   const old=state;state=received;
   try{
    modal.replaceChildren();
    button(modal,'Вернуться',()=>modal.close()).id='return';
    const sample=add(modal,'div');sample.id='sample';
    add(sample,'h2',state.me.name+' · '+label(state.me.role));
    add(sample,'h3',word('Разрешено','Allowed'));
    add(sample,'p',state.me.rights.map(label).join(' · ')||word('Только просмотр','View only'));
    const hidden=add(sample,'div','','hiddenActions');hidden.id='hiddenActions';
    add(hidden,'strong',word('Скрыто от гостя','Hidden from guest'));
    const excluded=old.me.rights.filter(r=>!allowed(r)).map(label);
    if(excluded.length)add(hidden,'p',excluded.join(' · '));
    add(hidden,'small',word('Только хозяин создаёт приглашения и голосования, меняет права и редактирует сцены.',
     'Only the owner can invite people, start polls, change permissions and edit scenes.'));
    rooms(sample,true);
    for(const el of sample.querySelectorAll('button,input,select'))el.disabled=true;
   }finally{state=old}
   modal.showModal();
  }
  function signature(s){
   // Ignore clock ticks and presence heartbeats. Never overwrite open forms.
   return JSON.stringify(s,(k,v)=>k==='now'||k==='lastSeen'?undefined:v);
  }
  async function api(op='state',params={},background=false){
   if(!alive||busy||background&&polling)return;
   if(!background)touch();
   // A slow background read must never swallow a user action.
   busy=!background;polling=background;polled=Date.now();const stamp=++job;
   if(!background)app.setAttribute('aria-busy','true');
   try{
    const next=await transport(key,{op,...params});
    if(!alive||stamp!==job)return;
    if(!next?.me||!Array.isArray(next.rooms)||!Array.isArray(next.scenes))throw Error('reply');
    if(op==='preview'){preview(next);return}
    const scope=s=>JSON.stringify([s.me.role,s.me.rooms,s.me.rights]);
    const changed=background&&scope(next)!==scope(state);
    const profileRoom=modal?.open&&modal.querySelector('[data-profile-room]')?.dataset.profileRoom;
    const stale=background&&profileRoom&&signature(next.names[profileRoom])!==signature(state.names[profileRoom]);
    if(background&&!changed&&!stale&&(editing||modal?.open||app.querySelector('details[open]')||
       !['rooms','inbox'].includes(tab)||last>polled))return;
    if((changed||stale)&&modal?.open)modal.close();
    const same=background&&signature(state)===signature(next);
    state=next;received=Date.now();
    if(same)return;
    if(op==='invite'||op==='revoke'||op==='access')tab='people';
    if(op==='help'||op==='suggest'||op==='extend')tab='inbox';
    editing=false;
    if(op==='edit')selected=params.scene;
    render();
    if(changed)tell(word('Хозяин изменил ваш доступ','The owner changed your access'));
    else if(['night','off','scene'].includes(op))tell(state.simulation?word('Проверено в демо','Demo only'):word('Команда отправлена','Command sent'));
    else if(['access','profile','enable','edit','home','alias'].includes(op))tell(word('Изменения сохранены','Changes saved'));
    else if(op==='state'&&!background)tell('');
   }catch(e){
    if(!alive||stamp!==job)return;
    if(e.status===403&&op==='state'){leave();return}
    const msg=e.status===409?word('На другом устройстве сцена изменилась. Сохраните черновик и обновите экран.','Scene changed on another device. Copy your draft and refresh.'):
     e.status===403?word('Нет разрешения. Обновите права.','No permission. Refresh access.'):
     e.status===400?word('Проверьте поля и открытые запросы. Возможно, действие уже выполнено.','Check the form and pending requests.'):
     e.status===502?word('Лампа не ответила. Проверьте её состояние.','Lamp did not respond. Check it before retrying.'):
     word('Нет связи с домашним сервером. Проверьте Wi-Fi и обновите экран.','Home server unavailable. Check Wi-Fi and refresh.');
    tell(msg,true);
   }finally{if(stamp===job){busy=false;polling=false;app.removeAttribute('aria-busy')}}
  }
  function render(){
   app.replaceChildren();app.lang=word('ru','en');
   const top=add(app,'header'),brand=add(top,'strong','FireLamp','brand');
   brand.prepend(icon('night'));add(brand,'span',word('Дом','Home'));
   const actions=row(top);
   button(actions,word('Обновить','Refresh'),()=>api(),'refresh','refresh');
   button(actions,word('Выйти','Lock'),leave,'quiet','exit').id='lock';
   const layout=add(app,'div','','layout');
   const nav=add(layout,'nav');nav.setAttribute('aria-label',word('Разделы','Sections'));
   for(const k of ['rooms','people','scenes','inbox','profile']){
    const b=button(nav,label(k),()=>go(k),'',k);b.dataset.tab=k;b.setAttribute('aria-pressed',String(tab===k));
    if(k==='inbox'){
     const n=state.inbox.filter(o=>o.status==='waiting').length;
     if(n)add(b,'span',String(n),'badge');
    }
   }
   const body=add(layout,'main');
   const identity=add(body,'div','','identity');
   const me=button(identity,'',()=>go('profile'),'me');
   avatar(me,state.me);const info=add(me,'span');add(info,'strong',state.me.name);
   add(info,'small',label(state.me.role)+(state.me.until?' · '+word('до ','until ')+when(state.me.until):''));
   add(identity,'span',state.simulation?word('Демо','Demo'):word('В сети','Live'),'flag'+(state.simulation?' demo':''));
   if(state.paused)add(body,'p','Доступ гостей приостановлен','caution');
   view=add(body,'section');view.id=active()&&tab==='people'?'admin':'screen';
   modal=add(app,'dialog');notice=add(app,'div','','notice');notice.hidden=true;notice.setAttribute('role','status');
   ({rooms,people,scenes,inbox,profile})[tab](view);
  }
  function title(p,text,sub){
   const header=add(p,'div','','heading'),block=add(header,'div');
   add(block,'h1',text);if(sub)add(block,'p',sub);return header;
  }
  function noticed(room,fn){
   if(room.note&&room.until>now()){
    confirmAction(word('Не беспокоить','Do not disturb'),room.note+' · '+when(room.until),
     ()=>fn({noticed:room.until}),word('Всё равно включить','Continue'),'confirmRoom');
   }else fn({});
  }
  function roomArt(p,r){
   const box=add(p,'div','','art light'+r.id%4);
   box.setAttribute('aria-hidden','true');
   // CSS illustration of a pendant lamp, lit shelves, plants and furniture.
   for(const part of ['pendant','shelf','pot',/спальн|детск|bedroom|nursery/i.test(r.name)?'bed':'sofa','floor'])add(box,'i','',part);
  }
  function roomProfile(r,u){
   modal.replaceChildren();
   const box=add(modal,'div');box.dataset.profileRoom=r.id;
   const head=row(box);avatar(head,u);add(head,'h2',u.name);
   add(box,'p',label(u.role)+' · '+r.name);
   if(active()){
    const rights=add(box,'div','','roomRights');
    add(rights,'strong','Права в этой комнате');
    add(rights,'p',u.rights.map(label).join(' · ')||'Только просмотр');
    if(u.id&&r.controller&&r.controller!==u.id)add(rights,'small','Светом временно управляет другой участник.');
   }
   button(modal,word('Закрыть','Close'),()=>modal.close(),'primary');
   modal.showModal();
  }
  function rooms(p,previewing=false){
   const mine=state.rooms.filter(r=>state.me.home.includes(r.id));
   if(!previewing){
    const head=title(p,word('Мой дом','My home'),word('Комнаты','Rooms')+' · '+mine.length+' / '+state.rooms.length);
    if(active())button(head,'Пригласить',()=>{go('people');if(tab==='people')inviteForm()},'primary','plus').disabled=state.paused;
    if(mine.length<state.rooms.length)button(p,word('Выбрать комнаты на главной','Choose home screen rooms'),()=>go('profile'),'soft','rooms').id='hiddenRooms';
   }
   const cards=grid(p);
   for(const r of mine){
    const room=r.id,people=state.names[room]||[],s=add(cards,'div','','room');
    s.dataset.room=room;
    const head=add(s,'div','','roomTop');
    roomArt(head,r);
    const content=add(head,'div','','roomTitle');add(content,'h2',r.name);
    add(content,'span',word('До ','Max ')+r.limit+'%','limit');
    const faces=add(content,'div','','faces');
    people.slice(0,4).forEach(user=>avatar(faces,user));if(people.length>4)add(faces,'small','+'+(people.length-4));
    const panel=add(s,'div','','roomBody');
    if(r.note)add(panel,'p',r.note+' · '+when(r.until),'caution');
    if(r.controller)add(panel,'p',word('Управляет · ','Controls · ')+(people.find(q=>q.id===r.controller)?.name||'…'));
    const send=(op,more={})=>api(op,{room,...more});
    const locked=!active()&&r.controller&&r.controller!==state.me.id;
    if(r.offer===state.me.id)button(panel,word('Принять управление','Accept control'),()=>send('accept'),'primary');
    const ctrl=row(panel);
    for(const op of ['night','off'])if(allowed(op)){
     const b=button(ctrl,label(op),()=>noticed(r,extra=>send(op,extra)),op==='night'?'primary':'',op);
     b.dataset.op=op;b.disabled=!!locked;
    }
    const q=r.poll;
    const showChoices=allowed('scene')||allowed('suggest')||allowed('event')||q?.state==='open'&&allowed('vote');
    let sel;
    if(showChoices){
     const initial=choices.get(room)??q?.mine??state.me.stars[0]??state.favorites[0]??0;
     sel=pick(panel,word('Сцена','Scene'),state.scenes.map((v,i)=>[i,(state.me.stars.includes(i)?'★ ':'')+v]),initial);
     sel.dataset.scene=room;sel.onchange=()=>choices.set(room,+sel.value);
     const line=row(panel);
     if(allowed('scene')){
      const b=button(line,label('scene'),()=>noticed(r,extra=>send('scene',{scene:+sel.value,...extra})),'soft','scenes');
      b.disabled=!!locked;b.dataset.op='scene';
     }
     if(allowed('suggest')&&!active())button(line,label('suggest'),()=>send('suggest',{scene:+sel.value})).dataset.op='suggest';
    }
    if(q){
     const poll=add(panel,'div','','vote');
     add(poll,'strong',word('Голосование','Vote')+' · '+when(q.end));
     q.tally.forEach((v,i)=>add(poll,'p',(q.mine===i?'✓ ':'')+state.scenes[i]+' · '+v));
     if(q.state==='open'&&allowed('vote'))button(poll,label('vote'),()=>send('vote',{scene:+sel.value}),'soft');
     if(Number.isInteger(q.winner))add(poll,'p','★ '+state.scenes[q.winner]);
     if(q.state==='empty')add(poll,'p',word('Нет голосов','No votes'));
    }
    const requests=row(panel);
    if(allowed('help')&&!active())button(requests,label('help'),()=>send('help'),'quiet','inbox');
    if(state.me.until&&state.me.until-now()<=900)button(requests,label('extend'),()=>send('extend'));
    const details=group(panel,word('Участники и настройки','People and settings'));
    if(active()&&q?.state!=='open'){
     const vote=group(details,'Начать голосование');
     const seconds=pick(vote,'Продолжительность',[[60,'1 мин'],[300,'5 мин'],[900,'15 мин']]);
     const play=check(vote,'Включить победившую сцену автоматически',false);
     button(vote,'Начать',()=>send('ballot',{seconds:+seconds.value,auto:play.checked}));
    }
    const alias=field(details,word('Моё название комнаты','My room name'),r.name);
    button(details,word('Переименовать у меня','Rename for me'),()=>send('alias',{name:alias.value.trim()}));
    if(allowed('busy')){
     const note=field(details,word('Не беспокоить · причина','Do not disturb · note'),'','text',96);
     button(details,word('На 15 минут','For 15 minutes'),()=>send('busy',{text:note.value.trim(),minutes:15}));
    }
    const canPass=allowed('handover')&&['night','scene','off'].some(allowed)&&!state.paused;
    for(const u of people){
     const line=row(details);
     if(active()){
      const member=button(line,'',()=>roomProfile(r,u),'roomMember');
      member.dataset.member=u.id;
      avatar(member,u);
      const name=add(member,'span');add(name,'strong',u.name);
      const controls=u.rights.some(a=>['night','off','scene'].includes(a));
      const status=controls?(u.id&&r.controller===u.id?'Управляет':'Может управлять'):'Без управления';
      add(name,'small',label(u.role)+' · '+status,controls?'hasControls':'');
     }else{
      avatar(line,u);add(line,'span',u.name+' · '+label(u.role));
     }
     if(canPass&&u.canReceive&&state.me.id!==u.id&&!locked)
      button(line,label('handover'),()=>send('handover',{id:u.id}));
    }
    if(allowed('event')){
     const input=field(details,word('Напоминание о выбранной сцене','Remind me about the selected scene'),'','datetime-local');
     button(details,word('Добавить напоминание','Add reminder'),()=>{
      const at=Math.floor(new Date(input.value).getTime()/1000);
      if(!Number.isFinite(at)||at<=now())return tell(word('Выберите время в будущем','Choose a future date'),true);
      send('event',{at,scene:+sel.value});
     });
    }
    for(const e of state.events.filter(e=>e.room===room)){
     const author=people.find(u=>u.id===e.uid);
     const event=button(panel,'',()=>roomProfile(r,author),'roomEvent');
     event.disabled=!author;
     if(author){event.dataset.organizer=author.id;avatar(event,author)}
     const info=add(event,'span');
     add(info,'strong',state.scenes[e.scene]);
     add(info,'small',when(e.at));
     add(info,'span',author?word('Организатор · ','Organiser · ')+author.name:
      word('Организатор недоступен','Organiser unavailable'),'eventAuthor');
    }
    if(r.history.length){
     const hist=group(panel,word('Последние команды','Recent commands'));
     for(const e of r.history)add(hist,'p',[e.by,label(e.kind),state.scenes[e.scene],when(e.at)].filter(Boolean).join(' · '));
    }
    if(!showChoices&&!ctrl.childElementCount&&!requests.childElementCount)
     add(panel,'p',word('Только просмотр','View only'),'meta');
   }
  }
  function profile(p){
   const me=state.me;
   title(p,label('profile'),word('Настройки вашего приглашения','Your invitation settings'));
   const deck=grid(p),main=card(deck);
   const face=avatar(main,me);face.classList.add('big');
   const name=field(main,word('Как вас называть?','Display name'),me.name);name.id='displayName';
   name.oninput=()=>face.textContent=Array.from(name.value.trim())[0]?.toUpperCase()||'·';
   let hue=me.avatar??me.id%8;
   const palette=add(main,'div','','palette');
   ['Мята','Небо','Сирень','Роза','Коралл','Янтарь','Лайм','Бирюза'].forEach((v,i)=>{
    const b=button(palette,'',()=>{
     hue=i;face.className='avatar big tone'+i;
     for(const e of palette.children)e.setAttribute('aria-pressed',String(e===b));
    },'tone'+i);
    b.setAttribute('aria-label',word(v,'Colour '+(i+1)));b.setAttribute('aria-pressed',String(i===hue));
   });
   button(main,word('Сохранить профиль','Save profile'),()=>{
    if(!name.value.trim())return name.focus();
    api('profile',{name:name.value.trim(),avatar:hue});
   },'primary','check').id='saveProfile';
   const home=card(deck);add(home,'h2',word('Мои комнаты','My rooms'));
   add(home,'p',word('Что показывать на главном экране','Show on the home screen'));
   const list=add(home,'div');list.id='myRooms';
   const chosen=marks(list,state.rooms.map(r=>[r.id,r.name]),me.home);
   button(home,word('Сохранить выбор','Save selection'),()=>{
    if(!chosen().length)return tell(word('Нужна хотя бы одна комната','Choose at least one room'),true);
    api('home',{rooms:chosen()});
   },'soft').id='saveRooms';
   add(home,'h3',word('Мои права','Permissions'));
   add(home,'p',me.rights.map(label).join(' · ')||word('Только просмотр','View only'));
   add(p,'p',demo?word('Данные остаются только в этой вкладке до перезагрузки.','Changes last until you reload this tab.'):word('Данные действуют до перезапуска сервера. После трёх минут без действий откройте приглашение заново.','Settings last until the server restarts. After three minutes of inactivity, open your link again.'),'meta');
  }
  function inbox(p){
   title(p,label('inbox'),word('Просьбы и предложения по комнатам','Your rooms and requests'));
   if(!state.inbox.length){
    const empty=card(p);empty.prepend(icon('inbox'));add(empty,'h2',word('Здесь пока тихо','All caught up'));
    add(empty,'p',word('Здесь появятся просьбы о помощи, доступе и смене сцены.','Help, access and scene requests will appear here.'));return;
   }
   for(const e of [...state.inbox].reverse()){
    const c=card(p),room=state.rooms.find(r=>r.id===e.room);
    add(c,'small',e.by+' · '+(room?.name||'')+' · '+when(e.at));
    add(c,'h2',[label(e.kind),state.scenes[e.scene]].filter(Boolean).join(' · '));
    add(c,'span',label(e.status),'flag');
    if(active()&&room&&e.status==='waiting'){
     const time=e.kind==='extend'?pick(c,'Продлить на',state.durations.map(n=>[n,n+' мин'])):null;
     const controls=row(c);
     button(controls,e.kind==='suggest'?'Одобрить и включить':'Принять',()=>{
      const run=(info={})=>api('decide',{id:e.id,approve:true,minutes:time?+time.value:0,...info});
      if(e.kind==='suggest')noticed(room,run);else run();
     },'primary');
     button(controls,'Отклонить',()=>api('decide',{id:e.id,approve:false}));
    }
   }
  }
  function share(p,token,editor=false){
   const c=card(p);c.classList.add('share');
   add(c,'h2',editor?'Редактор на 5 минут':'Приглашение готово');
   const clear=()=>{delete state.issued;delete state.editKey;render()};
   if(demo){
    add(c,'p',editor?'Учебный доступ. Передача ссылки отключена.':'Участник добавлен. Выберите его профиль в меню демо.');
   }else{
    const url=origin+(editor?'/edit#':'/#')+token;
    add(c,'p',editor?'Вставьте ссылку в «Настройки → Семейные сцены».':'Доступ по ссылке. Передайте её только приглашённому человеку. После обновления экрана она исчезнет.');
    if(/^http:\/\/127\./.test(origin))add(c,'p','Сейчас доступно только на этом компьютере. Для телефона запустите сервер с параметром --listen и локальным IP.','caution');
    const input=field(c,'Личная ссылка',url);input.readOnly=true;input.onfocus=()=>input.select();
    button(c,'Скопировать ссылку',async()=>{
     input.focus();input.select();
     try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(url);
      else if(!document.execCommand('copy'))throw Error();
      tell('Ссылка скопирована');
     }catch{tell('Скопируйте выделенный текст вручную')}
    },'primary');
    if(!editor&&typeof qrcode==='function'){
     const code=qrcode(0,'M');code.addData(url);code.make();
     const slot=add(c,'div');slot.id='qr';
     // The encoder only draws modules. No URL, guest name or HTML enters the SVG.
     const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
     const side=code.getModuleCount(),path=document.createElementNS(svg.namespaceURI,'path');
     let d='';
     for(let y=0;y<side;y++)for(let x=0;x<side;x++)if(code.isDark(y,x))d+='M'+x+' '+y+'h1v1h-1Z';
     svg.setAttribute('viewBox','-4 -4 '+(side+8)+' '+(side+8));svg.setAttribute('aria-label','QR-код приглашения');
     path.setAttribute('d',d);svg.append(path);slot.append(svg);
    }
   }
   button(c,demo?'Скрыть':'Скрыть ссылку',clear,'quiet').id='dismissLink';
  }
  function scenes(p){
   title(p,label('scenes'),word('Отметьте избранное для быстрого выбора в комнате','Save favorites for quick access'));
   if(active()&&state.editKey)share(p,state.editKey,true);
   const deck=grid(p);
   state.scenes.forEach((name,scene)=>{
    const c=card(deck),top=row(c);
    add(top,'div','','orb light'+scene%4);add(top,'h2',name);
    const mine=state.me.stars.includes(scene),all=state.favorites.includes(scene);
    const b=button(c,mine?word('В избранном','Saved'):word('В избранное','Save'),()=>api('favorite',{scene}),mine?'soft':'','star');
    b.setAttribute('aria-pressed',String(mine));
    if(active())button(c,all?'Убрать из общих':'Добавить всем',()=>api('collect',{scene}),'quiet');
    else if(all)add(c,'p',word('Семейное избранное','Family favorite'));
   });
   if(!active())return;
   const editor=card(p);add(editor,'h2','Семейные сцены');
   add(editor,'p','Правки действуют до перезапуска сервера. Сначала завершите голосование или разберите ожидающие предложения.');
   const index=pick(editor,'Сцена для правки',state.edits.map(s=>[s.scene,s.name]),selected??state.editing??0);
   const form=add(editor,'div');
   index.onchange=()=>{
    form.replaceChildren();selected=+index.value;
    const s=state.edits[selected];add(form,'small','Версия '+s.revision);
    const name=field(form,'Название',s.name);
    const two=add(form,'div','','pair'),fx=field(two,'Номер эффекта',s.effect,'number'),level=field(two,'Яркость, %',s.level,'number');
    fx.min=0;fx.max=65535;level.min=1;level.max=50;
    const controls=row(form);
    button(controls,'Сохранить сцену',()=>{
     if(!name.value.trim()||!fx.value||!level.value||!fx.checkValidity()||!level.checkValidity())return tell('Проверьте название, эффект и яркость от 1 до 50%',true);
     api('edit',{scene:s.scene,revision:s.revision,name:name.value.trim(),effect:+fx.value,level:+level.value});
    },'primary');
    button(controls,'Править с телефона',()=>api('editor',{scene:s.scene})).disabled=state.paused;
   };
   index.onchange();
   if(state.editing!=null){
    add(editor,'p','Открыт редактор сцены «'+state.scenes[state.editing]+'». Новая ссылка заменит прежнюю.');
    button(editor,'Завершить доступ к сцене',()=>api('endEditor'),'warn');
   }
  }
  function inviteForm(guest=null){
   const area=root.querySelector('#manage');if(!area)return;
   editing=true;area.replaceChildren();
   const box=card(area);box.classList.add('grant');
   add(box,'h2',guest?'Права · '+guest.name:'Новое приглашение');
   const person=guest?null:field(box,'Имя или устройство');
   if(person){person.id='personName';person.placeholder='Имя или устройство'}
   const pair=add(box,'div','','pair');
   const role=pick(pair,'Роль',Object.keys(state.roles).map(k=>[k,label(k)]),guest?.role||'reader');role.id='inviteRole';
   const lang=guest?null:pick(pair,'Язык',[['ru','Русский'],['en','English']]);
   if(lang)lang.id='inviteLang';
   const duration=guest?null:pick(box,'Срок доступа',state.durations.map(n=>[n,n<60?n+' мин':n/60+' ч']),60);
   const until=add(box,'p');
   if(duration){duration.onchange=()=>until.textContent='Доступ до '+when(now()+60*Number(duration.value));duration.onchange()}
   else until.textContent='Срок остаётся прежним · '+when(guest.until);
   add(box,'h3','Комнаты');
   const r=add(box,'div','','checks');r.id='allowedRooms';
   const rooms=marks(r,state.rooms.map(r=>[r.id,r.name]),guest?.rooms||[state.rooms[0].id]);
   add(box,'h3','Разрешённые действия');
   const actions=add(box,'div','','checks'),note=add(box,'p');
   let rights;
   function drawRights(initial){
    actions.replaceChildren();
    const available=state.roles[role.value].filter(k=>state.enabled.includes(k));
    rights=marks(actions,available.map(k=>[k,label(k)]),initial??available);
    const hidden=state.roles[role.value].filter(k=>!available.includes(k));
    note.textContent=hidden.length?'Отключены для всех в разделе «Общие разрешения» · '+hidden.map(label).join(', '):'Снимите ненужные отметки. Без разрешений останется только просмотр.';
   }
   role.onchange=()=>drawRights(guest?rights():null);
   drawRights(guest?.rights);
   const send=op=>{
    if(person&&!person.value.trim()){person.focus();return tell('Введите имя гостя',true)}
    if(!rooms().length)return tell('Отметьте хотя бы одну комнату',true);
    const data={name:guest?.name||person.value.trim(),role:role.value,rooms:rooms(),rights:rights(),lang:lang?.value||'ru',minutes:+(duration?.value||60)};
    if(op==='access')return api(op,{id:guest.id,role:data.role,rooms:data.rooms,rights:data.rights});
    return api(op,data);
   };
   const controls=row(box);
   if(guest)button(controls,'Сохранить права',()=>send('access'),'primary').id='saveAccess';
   else{
    button(controls,'Предпросмотр',()=>send('preview')).id='invitePreview';
    button(controls,demo?'Добавить участника':'Создать ссылку',()=>send('invite'),'primary').id='createLink';
   }
   button(controls,'Отмена',()=>{editing=false;area.replaceChildren()},'quiet');
   box.scrollIntoView({block:'nearest'});
  }
  function people(p){
   const head=title(p,label('people'),word('Кто управляет светом','Who controls your lights'));
   if(!active()){
    for(const r of state.rooms){
     const c=card(p);add(c,'h2',r.name);
     for(const u of state.names[r.id]){
      const line=row(c);avatar(line,u);add(line,'strong',u.name);add(line,'span',label(u.role),'meta');
     }
    }
    return;
   }
   const invite=button(head,'Пригласить',()=>inviteForm(),'primary','plus');
   invite.id='invite';invite.disabled=state.paused;
   if(state.issued)share(p,state.issued);
   add(p,'div').id='manage';
   const controls=card(p);
   const allowBox=group(controls,'Общие разрешения');
   add(allowBox,'p','Это верхняя граница прав для приглашённых. Отключение снимает право сразу. Новые разрешения выдаются каждому отдельно.');
   const items=[...new Set(Object.values(state.roles).flat())];
   const rights=marks(add(allowBox,'div','','checks'),items.map(k=>[k,label(k)]),state.enabled);
   button(allowBox,'Применить',()=>api('enable',{rights:rights()}),'soft');
   const compare=group(controls,'Сравнить роли'),opts=Object.keys(state.roles).map(k=>[k,label(k)]);
   const pair=add(compare,'div','','pair'),a=pick(pair,'Было',opts),b=pick(pair,'Станет',opts,'resident'),out=add(compare,'p');
   const diff=(x,y)=>state.roles[x].filter(k=>!state.roles[y].includes(k)).map(label).join(', ')||'—';
   a.onchange=b.onchange=()=>out.textContent='Добавятся · '+diff(b.value,a.value)+' / Уйдут · '+diff(a.value,b.value);a.onchange();
   button(controls,state.paused?'Возобновить приглашения':'Пауза всех гостей',()=>api('pause'),'quiet');
   const people=add(p,'div');people.id='people';
   if(!state.guests.length){
    const empty=card(people);add(empty,'h2','Пригласите близких');add(empty,'p','Укажите имя, срок и комнаты. До отправки ссылки можно посмотреть экран гостя.');
   }
   for(const g of state.guests){
    const person=card(people),line=row(person),expired=g.until<=now();
    avatar(line,g);const name=add(line,'div');add(name,'strong',g.name);add(name,'small',label(g.role));
    add(line,'span',expired?'Срок истёк':state.paused?'На паузе':g.lastSeen?'Заходил · '+when(g.lastSeen):g.connected?'Вход был':'Ожидает входа',expired||!g.connected?'flag idle':'flag');
    add(person,'p',g.rooms.map(i=>state.rooms.find(r=>r.id===i)?.name).filter(Boolean).join(' · ')+' / до '+when(g.until));
    add(person,'small',g.rights.map(label).join(' · ')||'Только просмотр');
    const actions=row(person);
    const edit=button(actions,'Изменить права',()=>inviteForm(g));edit.dataset.editMember=g.id;edit.disabled=expired||state.paused;
    button(actions,'Отозвать',()=>confirmAction('Отозвать доступ?',g.name+' больше не сможет открыть это приглашение.',()=>api('revoke',{id:g.id}),'Подтвердить','confirmRevoke'),'warn');
   }
  }
  // Check that the session is still valid everywhere. Redraw passive views only.
  const timer=setInterval(()=>{
   if(!demo&&(Date.now()-last>=180000||state?.me.until&&now()>=state.me.until)){leave();return}
   if(!demo&&state&&!document.hidden&&!busy&&!polling&&Date.now()-polled>9000)api('state',{background:true},true);
  },1000);
  window.addEventListener('pagehide',leave);
  const opening=card(app);add(opening,'h2','FireLamp · Дом');
  notice=add(opening,'p','Подключение…','notice');
  button(opening,'Повторить',()=>api());button(opening,'Выйти',leave);
  api();
  return {destroy,refresh:()=>api(),back};
 }
 return {mount};
})();
if(!window.FireHomeDemo&&document.getElementById('family')){
 const root=document.getElementById('family');
 const closed=()=>{root.replaceChildren();const p=document.createElement('p');p.className='locked';p.textContent='Откройте приглашение заново · Open your invitation again';root.append(p)};
 const key=location.hash.slice(1);
 history.replaceState(null,'','/');
 if(!/^[a-zA-Z0-9_-]{32}$/.test(key))closed();
 else window.FireHome.mount(root,{origin:location.origin,key,exit:closed,transport:async(key,body)=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
   const res=await fetch('/state',{method:'POST',cache:'no-store',signal:controller.signal,
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(!res.ok)throw Object.assign(new Error('request'),{status:res.status});
   return await res.json();
  }finally{clearTimeout(timeout)}
 }});
}
