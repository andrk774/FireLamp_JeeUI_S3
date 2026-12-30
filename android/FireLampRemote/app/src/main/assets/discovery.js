'use strict';
// Results are short-lived address suggestions. Only a user selection triggers
// the existing anonymous /state probe. No profile is saved by discovery.
window.FireDiscovery=(()=>{
 let panel=null,sequence=Date.now()%1000000000;
 const initial='Подключите телефон и лампу к одной сети Wi-Fi. Адрес можно ввести вручную.';
 function privateIP(ip){
  if(typeof ip!=='string'||!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip))return false;
  const parts=ip.split('.').map(Number),[a,b,,end]=parts;
  return parts.join('.')===ip&&parts.every(n=>n<=255)&&end>0&&end<255&&
   (a===10||a===192&&b===168||a===172&&b>=16&&b<=31);
 }
 function reset(p,message=initial){
  const stopId=p.running?p.id:0;
  p.running=false;p.id=0;
  clearTimeout(p.timer);
  p.results.replaceChildren();
  p.button.textContent='Найти лампу в сети';
  p.status.textContent=message;
  if(stopId)try{window.LampSearch.stop(stopId)}catch(ignore){}
 }
 function stop(){
  if(panel)reset(panel);
  panel=null;
 }
 function search(p){
  if(panel!==p||!p.root.isConnected)return;
  if(p.running){reset(p,'Поиск остановлен. Можно ввести IP вручную.');return}
  reset(p,'Ищем FireLamp в локальной сети до 10 секунд…');
  const id=p.id=++sequence;
  p.running=true;
  p.button.textContent='Остановить поиск';
  p.timer=setTimeout(()=>{
   if(panel===p&&p.id===id)reset(p,'Нет ответа от Android. Повторите поиск или введите IP вручную.');
  },13000);
  try{window.LampSearch.start(id)}catch(ignore){reset(p,'Поиск недоступен. Введите IP вручную.')}
 }
 function select(p,button,ip){
  if(panel!==p||!button.isConnected||!p.results.contains(button))return;
  if(document.querySelector('[data-action="probe"]')?.disabled){
   p.status.textContent='Дождитесь окончания предыдущей проверки.';
   return;
  }
  const input=document.getElementById('ip');
  if(!input)return;
  reset(p,'Сверьте профиль и адрес перед сохранением. Пароль при проверке не отправляется.');
  input.value=ip;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.focus({preventScroll:true});
  p.probe();
 }
 function update(id,state,addresses){
  const p=panel;
  if(!p||!p.running||p.id!==id||!p.root.isConnected)return;
  if(state!=='found'&&state!=='done'){
   reset(p,state==='denied'?'Нет доступа к локальной сети. Проверьте разрешения Android или введите IP вручную.':
    state==='paused'?'Поиск приостановлен. Запустите его снова.':'Поиск недоступен. Проверьте Wi-Fi или введите IP вручную.');
   return;
  }
  const ips=[...new Set(Array.isArray(addresses)?addresses.filter(privateIP).slice(0,32):[])];
  for(const button of [...p.results.children])if(!ips.includes(button.dataset.ip))button.remove();
  for(const ip of ips){
   if([...p.results.children].some(el=>el.dataset.ip===ip))continue;
   const button=document.createElement('button'),title=document.createElement('strong'),hint=document.createElement('small');
   button.type='button';
   button.className='outline discoveryLamp';
   button.dataset.ip=ip;
   title.textContent=ip;
   hint.textContent='Выбрать и проверить';
   button.append(title,hint);
   button.onclick=()=>select(p,button,ip);
   p.results.append(button);
  }
  p.status.textContent=ips.length?'Найдено адресов FireLamp — '+ips.length+'. Выберите адрес для проверки без пароля.':
   'Поиск в локальной сети…';
  if(state==='done'){
   clearTimeout(p.timer);
   p.running=false;
   p.button.textContent='Повторить поиск';
   if(!ips.length)p.status.textContent='Лампы не найдены. Введите IP вручную или проверьте, что телефон и лампа в одной сети.';
   else p.timer=setTimeout(()=>{
    if(panel===p&&p.id===id)reset(p,'Результаты устарели. Повторите поиск.');
   },45000);
  }
 }
 function mount(root,probe){
  stop();
  if(!root)return;
  root.replaceChildren();
  const status=document.createElement('small');
  status.className='discoveryStatus';
  status.setAttribute('role','status');
  root.append(status);
  if(!window.LampSearch?.start||!window.LampSearch?.stop){
   status.textContent='Поиск ламп доступен в приложении Android. Здесь адрес можно ввести вручную.';
   return;
  }
  const button=document.createElement('button'),results=document.createElement('div');
  button.type='button';button.className='outline discoverySearch';
  results.className='discoveryResults';
  const p=panel={root,status,button,results,probe};
  button.onclick=()=>search(p);
  root.prepend(button);root.append(results);
  reset(p);
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&panel)reset(panel)});
 window.addEventListener('pagehide',()=>{if(panel)reset(panel)});
 return {mount,stop,update};
})();
