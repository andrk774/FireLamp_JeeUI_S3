'use strict';
const el=id=>document.getElementById(id);
const wall=new URLSearchParams(location.search).get('view')==='1';
const writes=document.querySelectorAll('[data-write]');
if(wall){writes.forEach(n=>n.hidden=true);el('wall').hidden=true}
let state=null, list=[], initial=true, online=false, busy=false;
let nextInfo=0, saving=false;
let cacheKey='firelamp:bridge:1:';
function storage(id){
  try{return JSON.parse(localStorage.getItem(cacheKey+id))}catch{return null}
}
function dmx(){
  let inputs=['w','h','channel','universe'].map(el);
  if(inputs.some(n=>!n.value||!n.checkValidity()))return el('range').textContent='Проверьте диапазон и целые значения.';
  let [w,h,c,u]=inputs.map(n=>Number(n.value));
  const pixels=w*h, first=Math.floor((513-c)/3);
  const remaining=Math.max(0,pixels-first);
  const last=u+Math.ceil(remaining/170);
  const end=remaining?((remaining-1)%170+1)*3:c-1+pixels*3;
  el('range').textContent=last>63999?'Выход за диапазон sACN':
    pixels+' RGB · '+pixels*3+' каналов · '+(1+last-u)+' всел. От '+u+'.'+c+' до '+last+'.'+end+
    (last>32767?' · За диапазоном Art-Net':'');
}
for(const n of document.querySelectorAll('input'))n.addEventListener('input',dmx);
dmx();
function table(id,rows){
  let dl=el(id);dl.replaceChildren();
  for(const [key,val] of Object.entries(rows)){
    let term=document.createElement('dt'),desc=document.createElement('dd');
    term.textContent=key;desc.textContent=val??'—';dl.append(term,desc);
  }
}
function slots(){
  let selected=el('slot').value||'1';
  el('slot').replaceChildren();
  for(let i=1;i<=8;i++){
    const saved=storage(i);
    let label=saved?list.find(e=>e.id===saved.effect)?.name||'Эффект '+saved.effect:'Пусто';
    el('slot').add(new Option(i+' · '+label,i));
  }
  el('slot').value=selected;
}
async function read(path){
  const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(5500)});
  if(!response.ok)throw Error('HTTP '+response.status);
  return response.json();
}
async function refresh(){
  if(busy||document.hidden)return;
  busy=true;
  try{
    state=await read('/state');
    if(initial||Date.now()>=nextInfo){
      let info=await read('/bridge/info');
      el('compat').textContent='WLED '+info.compat+' · '+info.writes.join(', ');
      el('group').hidden=!info.sync;
      if(info.sync){
        let data=info.sync;
        el('conflict').hidden=!data.conflict;
        const stats={'Потери пакетов':data.missing,'Устаревшие':data.stale,'Группы E1.31':info.multicastGroups};
        for(let peer of data.peers||[]){
          let label=(peer.name||'Лампа')+' · '+Number(peer.id).toString(16);
          stats[label]=(peer.leader?'Ведущая':'Участник')+' · '+Math.floor(peer.ageMs/1000)+' с';
        }
        table('sync',stats);
      }
      el('presets').hidden=wall||!info.writes.includes('psave')||!info.writes.includes('ps');
      nextInfo=Date.now()+12000;
    }
    if(initial){
      if(!wall){
        // Browser revalidates the private cache using the firmware ETag.
        let response=await fetch('/catalog',{cache:'no-cache',signal:AbortSignal.timeout(5500)});
        if(!response.ok)throw Error('HTTP '+response.status);
        list=await response.json();
        el('effects').replaceChildren(...list.map(e=>new Option((e.favorite?'★ ':'')+e.name,e.id)));
        el('effects').value=state.effect;
        slots();
      }
      if(state.width)el('w').value=state.width;
      if(state.height)el('h').value=state.height;
      dmx();initial=false;
    }
    table('unit',{'Версия':state.fw,'Эффект':state.effect_lbl,'Питание':state.pwr?'Вкл':'Выкл',
      'Яркость на выходе':state.engine_bri+'/255','Ограничение тока':state.current_limited==null?'—':state.current_limited?'Да':'Нет',
      'Таймер':state.sleep+' мин','FPS лампы':state.fps});
    let v=state.video||{};
    table('stream',{'Приём':v.blocked?'Блокировка':state.stream?'В эфире':v.receiving?'Неполный кадр':'Нет сигнала',
      'Протокол':v.protocol||'—','Источник':v.protocol?v.ip:'—','Кадры/с':v.fps,'Потери':v.lost,
      'Просрочено':v.stale,'Неполные':v.partial});
    el('block').hidden=wall||!state.video;
    el('block').textContent=v.blocked?'Возобновить приём':'Отключить до перезапуска';
    el('curl').textContent='curl "'+location.origin+'/cmd?effect='+Number(state.effect)+'&bright='+Number(state.bright)+'&on='+Number(state.pwr)+'"';
    el('status').textContent=state.profile+' · '+new Date().toLocaleTimeString();
    online=true;
  }catch(e){online=false;el('status').textContent='Нет свежих данных · '+e.message}
  finally{busy=false}
}
function say(msg){el('result').textContent=msg}
async function write(fields){
  if(!online||wall)return;
  try{
    await read('/cmd?'+new URLSearchParams(fields));say('Команда передана');
    setTimeout(refresh,500);
  }catch(e){say(e.message)}
}
el('apply').onclick=()=>{if(el('effects').value)write({effect:el('effects').value})};
el('block').onclick=()=>{if(state?.video)write({blockStream:state.video.blocked?0:1})};
el('save').onclick=()=>{
  if(!state||!online||wall)return;
  if(!list.some(e=>e.id===state.effect))return say('Выберите доступный эффект.');
  let i=el('slot').value;
  if(storage(i)&&!confirm('Заменить сцену в ячейке '+i+'?'))return;
  try{
    localStorage.setItem(cacheKey+i,JSON.stringify({effect:state.effect,brtpct:state.brtpct,on:Number(state.pwr)}));
    slots();say('Сцена сохранена в браузере.');
  }catch{say('Хранилище браузера недоступно.')}
};
el('recall').onclick=()=>{
  let s=storage(el('slot').value);
  if(!s||!list.some(e=>e.id===s.effect)||!Number.isInteger(s.brtpct)||s.brtpct<0||s.brtpct>100||![0,1].includes(s.on))
    return say('Нет подходящей сцены.');
  write({effect:s.effect,brtpct:s.brtpct,on:s.on});
};
for(let i=1;i<=8;i++)el('preset').add(new Option('Пресет '+i,i));
async function onboard(save){
  if(wall||!online||saving||el('presets').hidden)return;
  const n=Number(el('preset').value);
  if(save&&!confirm('Заменить пресет '+n+' в памяти лампы текущими настройками?'))return;
  saving=true;
  el('store').disabled=el('load').disabled=true;
  try{
    const {rev}=await read('/json/state');
    if(!Number.isInteger(rev))throw Error('Прошивка не поддерживает проверку ревизии.');
    const response=await fetch('/json/state',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({rev,[save?'psave':'ps']:n}),signal:AbortSignal.timeout(5500)});
    if(response.status===409)throw Error('Проверьте настройки лампы и повторите через 3 секунды.');
    if(response.status===404)throw Error('Ячейка пуста.');
    if(!response.ok)throw Error('HTTP '+response.status);
    el('saved').textContent=save?'Пресет сохранён.':'Команда вызова передана.';
    setTimeout(refresh,500);
  }catch(e){el('saved').textContent=e.message}
  finally{el('store').disabled=el('load').disabled=false;saving=false}
}
el('store').onclick=()=>onboard(true);
el('load').onclick=()=>onboard(false);
refresh();setInterval(refresh,4000);
