'use strict';
// Each home owns its local profiles. Credentials and permissions belong to
// the existing connections and the family server, never to this selector.
const Personas=(()=>{
 const palette=[
  ['Мята','#68ebbd'],['Небо','#72baff'],['Сирень','#bea5ff'],['Роза','#ffabce'],
  ['Коралл','#ff9a7f'],['Янтарь','#ffce78'],['Лайм','#afdf78'],['Бирюза','#6bdeeb']
 ];
 const style=document.createElement('style');
 style.textContent=`
 .personaBar{display:flex;align-items:center;gap:10px;min-width:0;margin:3px 0 13px}
 .remote-clean .personaBar{display:none}
 .personaBar .personaTrack{display:flex;gap:7px;overflow-x:auto;min-width:0;scrollbar-width:none;flex:1;padding:4px 0}
 .personaBar .personaTrack::-webkit-scrollbar{display:none}
 .personaBar button{min-height:44px;gap:7px;flex-shrink:0;max-width:100%;border-radius:22px;font-size:13px;font-weight:600;padding:4px 12px 4px 6px}
 .personaBar .personaChip{background:var(--card);border:1px solid var(--line)}
 .personaBar .personaCurrent{border-color:var(--pa-accent);background:linear-gradient(105deg,#22343b,#1b262d)}
 .personaBar .personaCurrent .icon{color:var(--pa-accent);width:15px;height:15px;margin:0}
 .personaBar .personaChip span:last-of-type{max-width:100px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;min-width:0}
 .personaBar .personaTrack .personaQuick{width:44px;padding:0}
 .personaBar .personaTrack .personaQuick span:last-of-type{display:none}
 .personaBar .personaGroup .personaCurrent{max-width:calc(100% - 51px)}
 @media(min-width:375px){
  .personaBar .personaPair .personaQuick{width:auto;min-width:44px;flex-shrink:1;padding:4px 8px}
  .personaBar .personaPair .personaQuick span:last-of-type{display:block}
  .personaBar .personaPair .personaCurrent{max-width:56%}
 }
 .personaBar .personaHouse{color:var(--mint);background:#162d2e;padding:5px 13px;border:1px solid #315751}
 .personaBar .personaHouse .icon{width:18px;height:18px;margin:0}
 .personaBar .personaAvatar,.personaSheet .personaAvatar{
  display:grid;place-items:center;flex:none;width:30px;height:30px;line-height:1;border-radius:50%;font-size:15px;font-weight:750;color:#10202b;
  background:linear-gradient(145deg,#fff6,transparent 55%,#1024354d),var(--pa-accent);box-shadow:inset 0 0 0 1px #ffffff24
 }
 .personaSheet .personaEntry{display:flex;align-items:center;gap:4px;padding:5px 0;border-bottom:1px solid var(--line)}
 .personaSheet .personaChoose{flex:1;min-width:0;padding:7px 2px;gap:11px;text-align:left;justify-content:flex-start}
 .personaSheet .personaEntry strong,.personaSheet .personaEntry small{display:block}
 .personaSheet .personaEntry small{margin-top:4px;line-height:1.4}
 .personaSheet button.personaChoose .personaAvatar{width:40px;height:40px;font-size:18px}
 .personaSheet .personaEdit{padding:0;width:44px;color:var(--muted)}
 .personaSheet .personaEdit .icon{margin:0}
 .personaSheet .personaSample{display:flex;align-items:center;gap:13px;padding:16px 0 6px}
 .personaSheet .personaSample .personaAvatar{width:52px;height:52px;font-size:23px}
 .personaSheet fieldset{border:0;margin:12px 0 0;padding:0;min-width:0}
 .personaSheet legend{padding:0;color:var(--muted);font-size:13px}
 .personaSheet .personaColors{margin-top:6px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}
 .personaSheet .personaColors input[type=radio]{
  appearance:none;-webkit-appearance:none;position:relative;justify-self:center;cursor:pointer;margin:0;padding:0;
  width:44px;height:44px;min-height:44px;background:var(--pa-accent);border:5px solid #19222d;border-radius:50%
 }
 .personaSheet .personaColors input[type=radio]:checked{box-shadow:inset 0 0 0 2px #ffffff80,0 0 0 1px var(--pa-accent)}
 .personaSheet .personaColors input:checked:after{content:'';position:absolute;left:13px;top:7px;width:6px;height:13px;transform:rotate(45deg);border:solid #10202b;border-width:0 3px 3px 0}
 .personaSheet .personaRemove{margin:12px auto 0;color:#ffacac}
 @media(min-width:430px){.personaSheet .personaColors{grid-template-columns:repeat(8,minmax(0,1fr))}}
 `;
 document.head.append(style);
 const room=id=>db.projects.find(p=>p.id===id);
 const selected=state=>state.items.find(p=>p.id===state.active);
 const normalized=name=>name.trim().normalize('NFC').toLocaleLowerCase('ru');
 const validName=name=>typeof name==='string'&&name.trim()&&name.length<=24&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name);
 const initialOf=name=>Array.from(name.trim())[0]?.toLocaleUpperCase('ru')||'Я';
 const avatar=p=>'<span class="personaAvatar" aria-hidden="true" style="--pa-accent:'+palette[p.avatar][1]+'">'+esc(initialOf(p.name))+'</span>';

 // Read live settings when leaving a profile. This also accounts for edits
 // made through the project list, first-run wizard and Android widgets.
 function read(){
  const source=db.personas;
  const items=Array.isArray(source?.items)?source.items.filter(p=>
   p&&typeof p.id==='string'&&/^(?:me|[0-9a-f]{24})$/.test(p.id)&&validName(p.name)&&
   Number.isInteger(p.avatar)&&p.avatar>=0&&p.avatar<palette.length&&typeof p.room==='string'
  ).map(p=>({id:p.id,name:p.name,avatar:p.avatar,room:p.room,simple:!!p.simple,pin:!!p.pin})):[];
  if(!items.length)items.push({id:'me',name:'Мой профиль',avatar:0,pin:false});
  const active=items.find(p=>p.id===source?.active)||items[0];
  active.simple=!!db.simple;
  if(!active.pin)active.room=db.active;
  return {active:active.id,items};
 }
 function bar(){
  if(editing)return '';
  const state=read(),me=selected(state);
  const label=p=>avatar(p)+'<span>'+esc(p.name)+'</span>';
  const others=state.items.filter(p=>p!==me);
  const layout=others.length?' personaGroup'+(others.length===1?' personaPair':''):'';
  return '<div class="personaBar"><div class="personaTrack'+layout+'" role="group" aria-label="Профили на этом телефоне">'+
   '<button type="button" data-action="persona:open" class="personaChip personaCurrent" aria-haspopup="dialog" style="--pa-accent:'+palette[me.avatar][1]+'" aria-label="'+esc(me.name)+' · профили на телефоне">'+label(me)+icon('down')+'</button>'+
   others.map(p=>btn('persona:switch:'+p.id,label(p),'personaChip personaQuick','Переключить профиль · '+p.name)).join('')+'</div>'+
   btn('household','<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10 12 3 21 10V20H15V14H9V20H3Z"/></svg>Дом','personaHouse','Дом · семейный доступ')+'</div>';
 }
 function panel(title,content){
  sheet(title,'<div class="personaSheet" id="personaPanel">'+content+'</div>');
 }
 function ready(){
  if(editing||touching){toast('Сначала завершите редактирование пульта');return false}
  if(Routines.hasCapture()){toast('Сначала завершите запись сценария');return false}
  if(!overlay.hidden&&!$('#personaPanel')){toast('Сначала завершите текущее действие');return false}
  if(busy||calls.size){toast('Дождитесь ответа лампы и повторите');return false}
  return true;
 }
 function open(){
  if(!ready())return;
  const state=read();
  panel('Профили телефона',
   '<p class="help">У каждого свой цвет, выбранный пульт и режим. Все используют общие подключения этого дома. Профиль не ограничивает доступ к лампам.</p>'+
   state.items.map(p=>{
    const active=p.id===state.active,target=room(p.room),label=target?(target.kind==='demo'?'Демо · ':'')+target.name:'Комната удалена';
    return '<div class="personaEntry">'+btn('persona:'+(active?'edit:':'switch:')+p.id,
     avatar(p)+'<span><strong>'+esc(p.name)+(active?' · сейчас':'')+'</strong><small>'+esc(label)+' · '+(p.simple?'Простой режим':'Все функции')+'</small></span>',
     'personaChoose',(active?'Изменить профиль · ':'Переключить профиль · ')+p.name)+
     btn('persona:edit:'+p.id,icon('edit'),'personaEdit','Настроить профиль · '+p.name)+'</div>';
   }).join('')+
   primary('persona:add','Добавить профиль','plus')+
   btn('household','Дом · участники и доступ','outline'));
 }
 function editor(p,state){
  const item=p||{name:'',avatar:state.items.length%palette.length,room:db.active,simple:!!db.simple,pin:false};
  const target=room(item.room);
  const selectedRoom=target||room('demo');
  panel(p?'Настройка профиля':'Новый профиль',
   '<div class="personaSample">'+avatar(item)+'<strong id="personaPreview">'+esc(item.name||'Ваше имя')+'</strong></div>'+
   input('personaName','Имя на этом телефоне',item.name,24)+
   '<fieldset><legend>Цвет профиля</legend><div class="personaColors">'+
   palette.map(([name,color],i)=>'<input type="radio" aria-label="'+name+'" name="personaColor" value="'+i+'" style="--pa-accent:'+color+'" '+(item.avatar===i?'checked':'')+'>').join('')+
   '</div></fieldset>'+
   (!target?'<p class="help">Прежняя комната удалена. Выберите новый пульт.</p>':'')+
   '<label>Пульт при переключении<select id="personaRoom">'+db.projects.map(r=>'<option value="'+esc(r.id)+'" '+(r===selectedRoom?'selected':'')+'>'+esc((r.kind==='demo'?'Демо · ':'')+r.name)+'</option>').join('')+'</select></label>'+
   '<label class="check"><input type="checkbox" id="personaPin" '+(item.pin?'checked':'')+'> Всегда открывать этот пульт</label>'+
   '<small>Иначе запомним последнюю открытую комнату. Виджет Android по-прежнему откроет указанную на нём лампу.</small>'+
   '<label class="check"><input type="checkbox" id="personaSimple" '+(item.simple?'checked':'')+'> Простой режим</label>'+
   primary('persona:save'+(p?':'+p.id:''),p?'Сохранить':'Создать и переключиться','check')+
   btn('persona:open','К профилям','outline')+
   (p&&state.items.length>1?btn('persona:remove:'+p.id,'Удалить профиль','link personaRemove'):''));
  const sample=$('.personaSample .personaAvatar');
  $('#personaName').oninput=e=>{
   const value=e.target.value.trim();
   sample.textContent=initialOf(value);$('#personaPreview').textContent=value||'Ваше имя';
  };
  $('.personaColors').onchange=e=>sample.style.setProperty('--pa-accent',palette[e.target.value][1]);
 }

 // Persist one snapshot before changing the visible room. On quota failure
 // keep the previous in-memory profile and leave the editor open for retry.
 function commit(state,activate){
  const previous=db,me=selected(state),target=room(me.room),next=target||room('demo');
  if(activate&&!next){toast('Сначала выберите доступную комнату');return}
  if(activate&&!target){me.room=next.id;me.pin=false}
  db={...db,personas:state};
  if(activate){db.active=next.id;db.simple=me.simple}
  if(!save()){
   db=previous;
   if(!window.Native)toast('Не удалось сохранить профиль на телефоне');
   return;
  }
  if(!activate){render();return open()}
  clearTimeout(timerId);
  loadProject(next);
  window.scrollTo(0,0);
  if(!target)toast('Комната удалена. Открыто демо');
 }

 function act(op,id){
  if(op==='open')return open();
  if(!ready())return;
  const state=read(),p=state.items.find(item=>item.id===id);
  if(id&&!p)return open();
  if(op==='add')return editor(null,state);
  if(op==='edit'&&p)return editor(p,state);
  if(op==='save'&&$('#personaName')){
   const name=$('#personaName').value.trim().normalize('NFC');
   if(!validName(name))return invalid('personaName','Укажите имя до 24 символов');
   if(state.items.some(q=>q!==p&&normalized(q.name)===normalized(name)))
    return invalid('personaName','Такое имя уже занято в этом доме');
   const avatar=Number($('[name=personaColor]:checked')?.value),target=room($('#personaRoom').value);
   if(!Number.isInteger(avatar)||!palette[avatar])return toast('Выберите цвет профиля');
   if(!target)return invalid('personaRoom','Выберите доступный пульт');
   const item=p||{id:uid()};
   Object.assign(item,{name,avatar,room:target.id,pin:$('#personaPin').checked,simple:$('#personaSimple').checked});
   if(!p){state.items.push(item);state.active=item.id}
   return commit(state,state.active===item.id);
  }
  if(!p)return;
  if(op==='switch'){state.active=p.id;return commit(state,true)}
  if(state.items.length<2)return;
  if(op==='remove'){
   return panel('Удалить профиль?',
    '<p>Удалятся личные настройки профиля «'+esc(p.name)+'» на этом телефоне. Лампы, сценарии и доступ к дому сохранятся.</p>'+
    btn('persona:erase:'+p.id,'Удалить профиль','outline red')+btn('persona:open','Отмена','outline'));
  }
  if(op==='erase'&&$('#personaPanel [data-action="persona:erase:'+p.id+'"]')){
   const wasActive=state.active===p.id;
   state.items=state.items.filter(q=>q!==p);
   if(wasActive)state.active=state.items[0].id;
   return commit(state,wasActive);
  }
 }
 return {bar,open,act,beforeSwitch:ready};
})();
