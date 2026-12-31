'use strict';
// Foreground-only, per-project programs. No timers run after closing this screen.
const Routines=(()=>{
 const maxSteps=32;
 let draft,branch='yes',capture,playing,at=0,stopTimer;
 const history=new Map();
 const tree=()=>current.programs||[];
 const get=id=>tree().find(s=>s.id===id);
 const graph=d=>[...tree().filter(s=>s.id!==d.id),d];
 const clone=obj=>JSON.parse(JSON.stringify(obj));
 const mini=()=>Device.isMini(current);
 const miniEffects=()=>Device.miniEffects(current);
 const names={power:'Питание',bri:'Яркость',level:'Общая яркость',sleep:'Таймер сна',color:'Цвет Studio',fx:'Эффект №',delay:'Пауза',gate:'Спросить согласие',wait:'Ждать яркость',poll:'Проверять питание до включения',call:'Вызвать сценарий'};
 const reaction={stop:'Остановить',next:'Продолжить',no:'Выполнить запасную ветвь'};
 const room=()=>esc(current.name);
 const now=()=>new Date().toTimeString().slice(0,5);
 const date=()=>{const t=new Date();return [t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-')};
 const percent=n=>Math.round(n*100/255);
 const raw=n=>Math.round(n*255/100);
 const phone='<small>▣ На телефоне</small>';
 const pickOne=(id,label,choices,v)=>'<label>'+label+'<select id="'+id+'">'+Object.entries(choices).map(([key,title])=>'<option value="'+key+'" '+(key===String(v)?'selected':'')+'>'+esc(title)+'</option>').join('')+'</select></label>';
 const go=(k,t,major=false)=>btn('routine:'+k,t,major?'primary':'outline');
 const check=(k,t,v)=>'<label class="check"><input id="'+k+'" type="checkbox" '+(v?'checked':'')+'> '+t+'</label>';
 function screen(title,html){
  sheet(title,'<div id="routinePanel">'+html+'</div>');
 }
 function addReading(p,value){
  if(!Number.isFinite(value))return;
  const values=history.get(p.id)||[];
  values.push(percent(value));if(values.length>240)values.shift();
  history.set(p.id,values);
 }
 function captureCommand(p,key,value){
  if(!capture||p.id!==capture.id||capture.steps.length>=maxSteps)return;
  if(!['on','bri','color','sleep','fx'].includes(key))return;
  if(key==='bri'&&value===0&&Device.isMini(p)){key='on';value=false}
  capture.steps.push({kind:key==='on'?'power':key,value,...(key==='fx'&&Device.isMini(p)?{mini:true}:{})});
 }
 const recording=()=>current.id===capture?.id;
 function blank(name='Мой сценарий'){
  return {id:uid(),name,level:25,yes:[],no:[],logic:'all',power:'any',dates:[],time:'',quiet:false};
 }
 function home(){
  if(current.kind==='legacy')return;
  screen('Сценарии', '<p>Пульт · '+room()+'. Команды исполняются на открытом экране телефона. Демонстрация и проба работают без отправки.</p>'+
   go('new','Новый сценарий',true)+go('template','Вечер по шаблону')+
   (capture?go('finish','В черновик · '+capture.steps.length+' действий'):go('record','Записать действия пульта'))+
   '<small>В запись входят питание, яркость, '+(mini()?'':'цвет, ')+'эффект и таймер. До 32 действий в одном проекте.</small>'+
   tree().map(s=>pick('routine:edit:'+s.id,'play',s.name,'Шагов · '+(s.yes.length+s.no.length))).join(''));
 }
 function describe(s,b){
  const value=b.value;
  switch(b.kind){
   case 'power':return value?'Включить свет':'Выключить свет';
   case 'bri':return 'Яркость '+percent(value)+'%';
   case 'level':return 'Общая яркость '+s.level+'%';
   case 'fx':return b.mini?'Эффект Mini · '+(miniEffects()[value]||('№ '+value+' недоступен')):names.fx+' '+value;
   case 'sleep':return value?'Выключить через '+value+' мин':'Убрать таймер';
   case 'delay':return 'Ждать '+value+' с';
   case 'call':return 'После предыдущего шага подождать '+(b.delay||0)+' с и вызвать «'+(get(value)?.name||'Удалённый сценарий')+'»';
   case 'poll':return 'Проверить включение до '+value+' раз с шагом 1 с. Затем · '+reaction[b.fail];
   case 'wait':return 'Ждать яркость от '+value+'% до '+b.delay+' с. При тайм-ауте · '+reaction[b.fail];
   case 'gate':return 'Спросить разрешение. При отказе · '+reaction[b.fail];
   default:return names[b.kind]+' '+value;
  }
 }
 function tests(s){
  const words=[];
  if(s.power!=='any')words.push(s.power==='on'?'свет включён':'свет выключен');
  if(s.threshold!=null)words.push('яркость ниже '+s.threshold+'%');
  if(s.temp!=null)words.push('температура ниже '+s.temp+' °C');
  return words.length?'Если '+words.join(s.logic==='all'?' и ':' или '):'При запуске';
 }
 function refs(s){return [...s.yes,...s.no].filter(b=>b.kind==='call').map(b=>b.value)}
 function pathLoop(d){
  const all=graph(d),checked=new Set();
  function walk(s,path){
   if(!s)return 'Удалён вложенный сценарий';
   if(path.includes(s))return path.concat(s).map(x=>x.name).join(' → ');
   if(path.length>=8)return 'Превышена глубина 8 сценариев';
   if(checked.has(s.id))return '';
   for(const id of refs(s)){
    const problem=walk(all.find(x=>x.id===id),path.concat(s));
    if(problem)return problem;
   }
   checked.add(s.id);return '';
  }
  return walk(d,[]);
 }
 function incoming(d){
  const links=[];
  let visits=0;
  function walk(s,path){
   if(++visits>1024||links.length>=64)return;
   for(const id of refs(s)){
    const sub=get(id);
    if(!sub||path.includes(sub))continue;
    if(id===d.id)links.push(path.concat(sub).map(x=>x.name).join(' → '));
    else walk(sub,path.concat(sub));
    if(links.length>=64)return;
   }
  }
  for(const s of tree())if(s.id!==d.id)walk(s,[s]);
  if(visits>1024||links.length>=64)links.push('Показаны первые пути вызовов');
  return [...new Set(links)];
 }
 function duration(blocks,trail=[],cache=new Map()){
  let min=0,max=0;
  for(const b of blocks){
   if(b.skip)continue;
   if(b.kind==='delay'){min+=b.value;max+=b.value}
   if(b.kind==='wait'||b.kind==='poll')max+=b.kind==='wait'?b.delay:Math.max(0,b.value-1);
   if(b.kind==='call'&&!trail.includes(b.value)&&trail.length<8){
    const sub=get(b.value);if(!sub)continue;
    if(!cache.has(sub.id))cache.set(sub.id,[duration(sub.yes,[...trail,b.value],cache),duration(sub.no,[...trail,b.value],cache)]);
    const branches=cache.get(sub.id);
    min+=(b.delay||0)+Math.min(...branches.map(v=>v.min));max+=(b.delay||0)+Math.max(...branches.map(v=>v.max));
   }
  }
  return {min,max};
 }
 function blockRows(s,key){
  const time=duration(s[key]);
  return '<h3>'+(key==='yes'?'Тогда':'Иначе')+' · паузы '+time.min+'–'+time.max+' с</h3>'+
   s[key].map((b,i)=>'<article class="programBlock'+(b.skip?' paused':'')+'">'+phone+
    '<p>'+esc((i+1)+'. '+describe(s,b))+'</p>'+(b.note?'<small>'+esc(b.note)+'</small>':'')+
    '<div class="groupButtons">'+btn('routine:change:'+key+i,'Изменить','link')+btn('routine:pause:'+key+i,b.skip?'Вернуть':'Пропустить','link')+
    (i?btn('routine:up:'+key+i,'Выше','link'):'')+btn('routine:remove:'+key+i,'Убрать','link')+'</div></article>').join('')+
    go('add:'+key,'Добавить шаг')+(tree().some(s=>s.id!==draft.id)?go('paste:'+key,'Вставить цепочку'):'');
 }
 function editor(){
  const s=draft,links=incoming(s),problem=pathLoop(s);
  screen(s.name,'<p>'+room()+' · '+esc(tests(s))+'</p>'+
   (s.quiet?'<p>Пропуск в часы покоя</p>':'')+(s.dates.length?'<p>Исключения · '+esc(s.dates.join(', '))+'</p>':'')+
   (s.time?'<p>Время · '+s.time+' · только на открытом экране ожидания</p>':'')+
   (links.length?'<details><summary>Используется в сценариях · '+links.length+'</summary>'+links.map(line=>'<p>'+esc(line)+'</p>').join('')+'</details>':'')+
   (problem?'<p class="alert">'+esc(problem)+'</p>':'')+go('conditions','Условия и общая яркость')+
   '<p class="help">▣ Телефон должен оставаться открытым. Оценка учитывает паузы и опросы без времени сети и ответов человека.</p>'+
   blockRows(s,'yes')+blockRows(s,'no')+
   go('save','Сохранить на телефоне',true)+go('trial','Проба без лампы')+
   (current.kind==='fire'?go('real','Запустить на лампе'):'')+
   (current.kind==='fire'&&get(s.id)&&window.Native?.writeSceneTag?go('tag','На пустую NFC-метку'):'')+
   (s.time&&get(s.id)?go('schedule','Режим ожидания'):'')+
   (get(s.id)?go('delete','Удалить из библиотеки'):'')+go('home','К списку без сохранения'));
 }
 function changes(){
  const values=history.get(current.id)||[],bound=$('#threshold').value;
  const n=values.filter((v,i)=>i>0&&values[i-1]>=Number(bound)&&v<Number(bound)).length;
  $('#crossings').textContent=bound===''?'Порог отключён':'Переходов ниже порога · '+n+' за '+values.length+' чтений этого сеанса';
 }
 function conditions(){
  const s=draft;
  screen('Условия',input('programName','Название',s.name)+numberField('shared','Общая яркость, %',s.level,mini()?1:0,100)+
   pickOne('logic','Совпадают',{all:'Все условия',any:'Хотя бы одно'},s.logic)+
   pickOne('powerCond','Питание',{any:'Не учитывать',on:'Включено',off:'Выключено'},s.power)+
   numberField('threshold','Яркость ниже, % · необязательно',s.threshold??'',0,100)+'<small id="crossings"></small>'+
   numberField('tempCond','Температура ниже, °C · только для пробы',s.temp??'',-60,90)+
   check('quiet','Пропускать в часы покоя комнаты',s.quiet)+
   '<label>Время для ежедневного ожидания<input id="hour" type="time" value="'+s.time+'"></label>'+
   '<label>Пропустить дату<input type="date" id="except"></label><div id="excluded"></div>'+
   go('apply','Применить',true));
  const dates=s.dates.slice();
  const addDate=v=>$('#excluded').insertAdjacentHTML('beforeend','<label class="check"><input type="checkbox" checked data-exclude="'+esc(v)+'"> '+esc(v)+'</label>');
  $('#except').onchange=e=>{
   if(/^\d{4}-\d\d-\d\d$/.test(e.target.value)&&!dates.includes(e.target.value)){dates.push(e.target.value);addDate(e.target.value)}
  };
  $('#threshold').oninput=changes;changes();dates.forEach(addDate);
 }
 function validate(){
  const el=Array.from(overlay.querySelectorAll('input[type=number]')).find(el=>
   (!el.value&&!['threshold','tempCond'].includes(el.id))||!el.validity.valid);
  if(el){invalid(el.id,'Введите целое число от '+el.min+' до '+el.max);return false}
  return true;
 }
 function step(b={},index=-1){
  at=index;
  const actions={...names};
  if(mini()){delete actions.color;actions.fx='Эффект Mini'}
  screen('Шаг сценария',pickOne('kind','Действие',actions,actions[b.kind]?b.kind:'level')+'<div id="blockArgs"></div>'+
   input('comment','Заметка',b.note||'',100)+go('commit','Применить',true)+go('editor','Отмена'));
  function form(){
   const kind=$('#kind').value,v=kind===b.kind?b.value:null;
   const f={
    power:()=>pickOne('val','Свет',{yes:'Включить',no:'Выключить'},v===false?'no':'yes'),
    bri:()=>numberField('val','Яркость, %',v==null?25:percent(v),mini()?1:0,100),
    sleep:()=>numberField('val','Таймер, мин',v??30,0,mini()?180:1440)+
     (mini()?'<small>Сначала включите Mini. Ноль отменяет таймер.</small>':''),
    fx:()=>mini()?pickOne('val','Эффект',miniEffects(),b.mini?v:0):numberField('val','Номер эффекта',b.mini?0:v??0,0,65535),
    delay:()=>numberField('val','Пауза, с',v??1,1,600),
    color:()=>'<label>Цвет Studio<input id="val" type="color" value="'+(v||'#ec8943')+'"></label>',
    level:()=>'<p>Значение из условий · '+draft.level+'%</p>',
    wait:()=>numberField('val','Яркость от, %',v??35,0,100)+numberField('delay','Тайм-аут, с',b.delay||5,1,60),
    poll:()=>numberField('val','Проверок с интервалом в секунду',v??5,1,30),
    call:()=>pickOne('val','Вложенный сценарий',Object.fromEntries(tree().map(s=>[s.id,s.name])),v)+numberField('delay','Задержка после предыдущего шага, с',b.delay||0,0,600)
   };
   $('#blockArgs').innerHTML=(f[kind]?.()||'')+(['gate','wait','poll'].includes(kind)?
    pickOne('reaction','При отказе или истечении времени',branch==='yes'?reaction:{stop:'Остановить',next:'Продолжить'},b.fail||'stop'):'');
  }
  $('#kind').onchange=form;form();
 }
 function commit(){
  if(!validate())return;
  const kind=$('#kind').value,v=$('#val')?.value;
  if(kind==='call'&&!v)return toast('Сначала сохраните другой сценарий');
  const value=kind==='power'?v==='yes':kind==='bri'?raw(+v):['call','color'].includes(kind)?v:Number(v||0);
  const item={kind,value,delay:Number($('#delay')?.value||0),fail:$('#reaction')?.value,note:$('#comment').value.trim(),skip:!!draft[branch][at]?.skip};
  if(kind==='fx'&&mini())item.mini=true;
  if(at>=0)draft[branch][at]=item;else draft[branch].push(item);
  editor();
 }
 function conditionsMatch(s,state){
  const checks=[];
  if(s.power!=='any')checks.push(state.on===(s.power==='on'));
  if(s.threshold!=null)checks.push(percent(state.bri)<s.threshold);
  if(s.temp!=null){
   if(state.temp==null)throw Error('Температурное условие доступно в репетиции. Очистите его для работы с лампой.');
   checks.push(state.temp<s.temp);
  }
  return !checks.length||(s.logic==='all'?checks.every(Boolean):checks.some(Boolean));
 }
 function excluded(s,p){
  const a=p.quietFrom,b=p.quietTo,t=now();
  if(s.dates.includes(date()))return 'Исключённая дата';
  if(s.quiet&&a&&b&&a!==b&&(a<b?t>=a&&t<b:t>=a||t<b))return 'Часы покоя';
  return '';
 }
 function setup(real){
  if(pathLoop(draft))return toast('Сначала исправьте связи сценария');
  const args=real?'<p>Следующий шаг отправит команды на лампу «'+room()+'». Держите экран открытым. Закрытие прервёт выполнение следующих действий.</p>':
   check('tryPower','Свет включён',true)+numberField('tryLevel','Пробная яркость, %',25,0,100)+
   numberField('tryTemp','Пробная температура, °C',20,-60,90)+
   pickOne('tryBranch','Ветвь',{auto:'По условиям',yes:'Тогда',no:'Иначе'},'auto')+
   numberField('tryFrom','С какого шага начать',1,1,maxSteps)+
   check('tryAgree','Подтверждать запросы',true);
  screen(real?'Запуск на лампе':'Репетиция',args+go(real?'execute':'simulate',real?'Подтвердить запуск':'Проверить без отправки',true)+go('editor','К редактору'));
 }
 function cancel(){
  if(stopTimer){
   clearInterval(stopTimer);stopTimer=null;
   if($('#tick'))$('#tick').textContent='Ожидание остановлено. Для возобновления заново включите режим.';
  }
  if(playing){
   playing.stop=true;playing.answer?.(false);
  }
 }
 async function execute(real){
  if(playing||!validate())return;
  if(real&&(current.kind!=='fire'||busy))return toast('Дождитесь готовности реальной лампы');
  const program=clone(draft),p=current;
  const from=real?0:Number($('#tryFrom').value)-1;
  const manual=real?'auto':$('#tryBranch').value;
  const agree=!real&&$('#tryAgree').checked;
  const sample=real?null:{on:$('#tryPower').checked,bri:raw(+$('#tryLevel').value),temp:+$('#tryTemp').value};
  const task=playing={stop:false};
  screen(real?'Выполнение':'Проба без отправки','<div id="trace" role="status"></div><div id="question"></div>'+go('stop','Остановить'));
  const trace=$('#trace');
  const append=(msg,kind='')=>{
   const line=document.createElement('p');line.textContent=msg;line.className=kind;trace.appendChild(line);return line;
  };
  let state=sample,remaining=128,elapsed=0,done='',pending=[],startedOnMini;
  const guard=()=>{
   if(task.stop||!trace.isConnected||document.hidden||p!==current)throw Error('Выполнение прервано');
  };
  async function pause(seconds){
   elapsed+=seconds;
   if(real)for(let n=0;n<Math.round(seconds*5);n++){
    guard();await new Promise(r=>setTimeout(r,200));
   }
   guard();
  }
  async function read(){
   guard();if(real)state=await Device.read(p,request);guard();
   if(startedOnMini===undefined)startedOnMini=mini();
   if(startedOnMini!==mini())throw Error('Изменился тип лампы. Проверьте подключение.');
  }
  async function approve(text){
   if(!real)return agree;
   $('#question').innerHTML='<p>'+esc(text)+'</p>'+go('accept','Разрешить')+go('reject','Отказаться');
   const yes=await new Promise(resolve=>task.answer=resolve);
   guard();$('#question').innerHTML='';task.answer=null;return yes;
  }
  async function run(s,depth=0,force='auto',start=0){
   guard();
   if(depth>8||!s)throw Error('Некорректная ссылка на сценарий');
   const skip=excluded(s,p);if(skip)throw Error(skip);
   const key=force==='auto'?(conditionsMatch(s,state)?'yes':'no'):force;
   append(s.name+' · '+(key==='yes'?'Тогда':'Иначе'),'stepHead');
   const steps=s[key].slice(start);
   // A restored project may now point at a different board. Check this
   // branch before sending its first command, even for a scheduled start.
   for(const b of steps){
    if(b.skip)continue;
    if(b.kind==='fx'&&!!b.mini!==mini())throw Error('Изменился тип лампы. Выберите эффект заново.');
    if(!mini())continue;
    if(b.kind==='fx'&&!miniEffects()[b.value])throw Error('Эффект недоступен на этой Mini. Обновите прошивку или выберите другой эффект.');
    if(b.kind==='color')throw Error('Mini не поддерживает цвет Studio. Выберите эффект.');
    if((b.kind==='bri'&&!b.value)||(b.kind==='level'&&!s.level))throw Error('Чтобы погасить Mini, выберите действие «Питание».');
    if(b.kind==='sleep'&&b.value>180)throw Error('Таймер Mini поддерживает до 180 минут.');
   }
   for(let i=0;i<steps.length;i++){
    const b=steps[i],text=describe(s,b);
    pending=steps.slice(i).map(step=>describe(s,step));
    guard();if(--remaining<0)throw Error('Достигнут предел 128 шагов');
    if(b.skip){append('Пропущено · '+text);continue}
    const line=append((i+1+start)+'. '+text);
    let ok=true;
    if(b.kind==='delay')await pause(b.value);
    else if(b.kind==='call'){
     await pause(b.delay);
     // Another controller can change the lamp while the parent is waiting.
     await read();
     await run(get(b.value),depth+1);
    }
    else if(b.kind==='gate')ok=await approve('Перейти к следующему шагу?');
    else if(b.kind==='wait'||b.kind==='poll'){
     const count=b.kind==='poll'?b.value:b.delay+1;
     for(let n=0;n<count;n++){
      if(n)await pause(1);
      await read();ok=b.kind==='poll'?state.on:percent(state.bri)>=b.value;
      if(ok)break;
     }
    }else{
     let key=b.kind==='power'?'on':b.kind==='level'?'bri':b.kind;
     let value=b.kind==='level'?raw(s.level):b.value;
     if(mini()&&key==='sleep'&&value&&!state.on)throw Error('Для таймера включите Mini.');
     if(real&&key==='color'&&!('color' in state)){
      if(!await approve('Studio недоступен. Заменить цвет установкой общей яркости '+s.level+'% без смены эффекта?'))throw Error('Замена отклонена');
      key='bri';value=raw(s.level);append('Выбрана замена · яркость '+s.level+'%');
     }
     if(real){
      guard();
      const entry=record(p,key);
      try{
       const firstLevel=await Device.write(p,key,value,request);
       await pause(.4);await read();
       if(!confirmed(p,key,value,state,firstLevel))throw Error('Лампа не подтвердила значение');
       entry.result='Сценарий · подтверждено';
       data=state;connected=true;latestError='';
       reportWidget(p,state);
      }catch(e){entry.result='Сценарий · нет подтверждения';throw e}
     }else state[key]=value;
    }
    if(!ok){
     const why=b.kind==='gate'?'Отказ':'Истекло время ожидания';
     line.className='stepFail';append(why+' · '+reaction[b.fail]);
     if(b.fail==='no'&&key==='yes'){await run(s,depth+1,'no');return}
     if(b.fail!=='next')throw Error(why);
    }else{line.className='stepDone';done=text}
   }
  }
  try{

   await read();await run(program,0,manual,from);guard();
   append('Готово · '+(state.on?'Свет включён':'Выключено')+' · яркость '+percent(state.bri)+'% · паузы '+Number(elapsed.toFixed(1))+' с','stepDone');
  }catch(e){
   append('Остановка · '+e.message,'stepFail');
   if(done)append('Завершено · '+done,'stepDone');
   if(pending.length)append('Не завершены · '+pending.join(' → '));
  }finally{
   playing=null;
   if(trace.isConnected){
    $('#question').remove();
    overlay.querySelector('[data-action="routine:stop"]').outerHTML=go('editor','К редактору');
    if(real&&page==='home')render();
   }
  }
 }
 function schedule(){
  const saved=get(draft.id);
  if(!saved?.time||JSON.stringify(saved)!==JSON.stringify(draft))return toast('Сохраните сценарий перед ожиданием');
  draft=clone(saved);
  screen('Ежедневное ожидание','<p>Время телефона · '+draft.time+'. Работает только пока это окно открыто. Сворачивание остановит ожидание. Исключения · '+esc(draft.dates.join(', ')||'нет')+'</p>'+
   go('week','Пробная неделя без отправки')+(current.kind==='fire'?go('arm','Разрешить запуск на лампе'):'')+go('editor','Отмена'));
 }
 function arm(trial){
  const p=current,program=draft;
  if(trial){
   if(!program.trialUntil||program.trialUntil<Date.now())program.trialUntil=Date.now()+7*86400000;
   get(draft.id).trialUntil=program.trialUntil;save();
  }
  screen('Ожидание','<p>Комната · '+room()+' · '+program.time+'</p>'+
   '<p>'+(trial?'Проба до '+new Date(program.trialUntil).toLocaleString('ru-RU')+'. Уведомления только в приложении.':'Разрешён запуск на лампе.')+'</p>'+
   '<p id="tick" role="status">Не закрывайте окно. После срабатывания режим завершится.</p>'+go('cancel','Прекратить ожидание'));
  const el=$('#tick');
  function tick(){
   if(!el.isConnected||document.hidden||current!==p)return cancel();
   if(trial&&Date.now()>=program.trialUntil){cancel();el.textContent='Пробная неделя завершена';return}
   if(now()!==program.time)return;
   const skip=excluded(program,p);
   if(skip){el.textContent='Сегодня пропуск · '+skip;return}
   const memo=trial?'lastTrial':'lastLive',s=get(program.id);
   if(s[memo]===date()){if(!el.textContent.startsWith('Пробный запуск'))el.textContent='Сегодня уже сработало';return}
   s[memo]=date();save();
   if(trial){
    const line='Пробный запуск · '+program.name+' · '+tests(program)+'. Тогда · '+
     program.yes.filter(b=>!b.skip).map(b=>describe(program,b)).join(', ')+
     (program.no.length?'. Иначе · '+program.no.filter(b=>!b.skip).map(b=>describe(program,b)).join(', '):'');
    el.textContent=line;toast('Пробный запуск · '+program.name);record(p,null,'Сработало условие пробного времени').title='Проба сценария';
   }else{cancel();execute(true)}
  }
  stopTimer=setInterval(tick,3000);tick();
 }
 function act(op,arg){
  if(op==='stop'){cancel();return}
  if(playing){if(op==='accept'||op==='reject')playing.answer?.(op==='accept');return}
  if(op==='home')return home();
  if(op==='new'){draft=blank();return editor()}
  if(op==='edit'){draft=clone(get(arg));return editor()}
  if(op==='template'){
   const rooms=Object.fromEntries(db.projects.filter(p=>p.kind!=='legacy').map(p=>[p.id,p.name]));
   return screen('Вечер по шаблону',pickOne('templateRoom','Комната',rooms,current.id)+
    '<label>Время<input id="templateTime" type="time" value="21:00"></label>'+
    numberField('templateLevel','Яркость, %',20,1,100)+go('create','Подготовить сценарий',true));
  }
  if(op==='create'){
   if(!validate()||!$('#templateTime').value)return;
   const p=db.projects.find(p=>p.id===$('#templateRoom').value);
   draft=blank('Вечер');draft.level=+$('#templateLevel').value;draft.time=$('#templateTime').value;
   draft.yes=[{kind:'level'},{kind:'power',value:true}];draft.quiet=true;
   if(p!==current)loadProject(p);
   return editor();
  }
  if(op==='record'){capture={id:current.id,steps:[]};nav('home');return}
  if(op==='finish'){
   const p=db.projects.find(p=>p.id===capture?.id);
   if(!p){capture=null;return home()}
   draft=blank('С пульта');draft.yes=capture.steps;capture=null;
   if(p!==current)loadProject(p);
   return editor();
  }
  if(!draft)return home();
  if(op==='editor')return editor();
  if(op==='conditions')return conditions();
  if(op==='apply'){
   if(!validate())return;
   if(!$('#programName').value.trim())return invalid('programName','Укажите название');
   Object.assign(draft,{name:$('#programName').value.trim(),level:+$('#shared').value,logic:$('#logic').value,power:$('#powerCond').value,
    threshold:$('#threshold').value===''?null:+$('#threshold').value,temp:$('#tempCond').value===''?null:+$('#tempCond').value,
    dates:Array.from(overlay.querySelectorAll('[data-exclude]:checked'),el=>el.dataset.exclude),time:$('#hour').value,quiet:$('#quiet').checked});
   return editor();
  }
  if(op==='add'){
   if(draft[arg].length>=maxSteps)return toast('До 32 шагов на ветвь');
   branch=arg;return step();
  }
  if(['change','pause','remove','up'].includes(op)){
   branch=arg.startsWith('yes')?'yes':'no';
   const list=draft[branch],i=Number(arg.slice(branch.length));
   if(op==='change')return step(list[i],i);
   if(op==='pause')list[i].skip=!list[i].skip;
   if(op==='remove')list.splice(i,1);
   if(op==='up'&&i>0)list.splice(i-1,0,list.splice(i,1)[0]);
   return editor();
  }
  if(op==='commit')return commit();
  if(op==='paste'){
   branch=arg;return screen('Вставить цепочку','<p>Копируются шаги основной ветви в исходном порядке. Переменная яркости будет общей для нового сценария.</p>'+
    tree().filter(s=>s.id!==draft.id).map(s=>pick('routine:insert:'+s.id,'plus',s.name)).join(''));
  }
  if(op==='insert'){
   const items=get(arg).yes;
   if(draft[branch].length+items.length>maxSteps)return toast('Слишком много шагов');
   draft[branch].push(...clone(items));return editor();
  }
  if(op==='save'){
   if(pathLoop(draft))return toast('Устраните цикл или удалённую связь');
   if(tree().length>=32&&!get(draft.id))return toast('В проекте уже 32 сценария');
   current.programs=clone(graph(draft));save();return home();
  }
  if(op==='tag'){
   if(current.kind!=='fire'||!get(draft.id))return;
   if(JSON.stringify(get(draft.id))!==JSON.stringify(draft))return toast('Сначала сохраните изменения сценария');
   window.Native?.writeSceneTag?.(current.id,draft.id);return;
  }
  if(op==='delete'){
   if(tree().some(s=>refs(s).includes(draft.id)))return toast('Сначала удалите вызовы из связанных сценариев');
   return screen('Удалить сценарий?',go('erase','Удалить')+go('editor','Отмена'));
  }
  if(op==='erase'){current.programs=tree().filter(s=>s.id!==draft.id);save();return home()}
  if(op==='trial'||op==='real')return setup(op==='real');
  if(op==='simulate'||op==='execute')return execute(op==='execute');
  if(op==='schedule')return schedule();
  if(op==='week'||op==='arm')return arm(op==='week');
  if(op==='cancel'){cancel();return editor()}
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()});
 function clearWorkspace(){
  cancel();history.clear();draft=null;branch='yes';at=0;
 }
 return {home,act,captureCommand,recording,hasCapture:()=>!!capture,clearWorkspace,addReading,cancel};
})();
