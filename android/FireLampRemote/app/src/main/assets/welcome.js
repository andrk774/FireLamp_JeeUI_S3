'use strict';
const Welcome=(()=>{
 function visible(p){return p.kind==='demo'&&!db.welcomed&&!db.projects.some(x=>x.kind!=='demo')}
 function banner(p){
  const mode='<button class="viewSwitch" aria-label="Простой режим" aria-pressed="'+!!db.simple+'" data-action="welcome:mode">'+
   icon('home')+(db.simple?'Простой режим':'Все функции')+icon('down')+'</button>';
  const bar='<div class="quickStart">'+mode+btn('welcome:guide',icon('info')+'Помощь','viewSwitch')+'</div>';
  if(!visible(p))return bar;
  return `<section class="welcome" aria-label="Первый запуск">
    <div class="firstCopy"><small>ПЕРВЫЙ ЗАПУСК</small><h2>Добавьте лампу</h2></div>
    <svg class="signalArt" aria-hidden="true" viewBox="0 0 90 80" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round">
     <circle cx="45" cy="41" r="36" fill="#6ce4c0" fill-opacity=".08" stroke-opacity=".15" stroke-width="1"/>
     <path d="M23 31q22-19 44 0" opacity=".55"/><path d="M30 39q15-13 30 0"/><path d="M37 47q8-7 16 0"/>
     <circle cx="45" cy="56" r="3" fill="#ffca8f" stroke="#ffca8f"/>
    </svg>
    <p>Подключите телефон к той же сети Wi-Fi, что и лампу. Сейчас пульт работает в деморежиме.</p>
    <button id="firstConnect" class="primary" data-action="welcome:connect">${icon('plus')}Подключить лампу</button>
    <div class="firstLinks">${btn('new','Другие варианты','link')}${btn('welcome:demo','Попробовать демо','link')}</div>
    </section>${bar}`;
 }
 function settings(){
  return '<div class="panel">'+pick('welcome:mode','home','Режим пульта',db.simple?'Простой · показать все функции':'Все функции · включить простой режим')+
   pick('welcome:connect','wifi','Подключить лампу','Поиск в Wi-Fi или ввод IP')+
   pick('welcome:transfer','projects','Копия и перенос','Перенести проекты на другой телефон')+
   pick('welcome:guide','bulb','Первое включение','Питание, схема и проверка датчиков')+'</div>';
 }
 function act(key){
  if(key==='connect')return projectForm('fire');
  if(key==='demo'){db.welcomed=true;save();render();window.scrollTo(0,0)}
  if(key==='mode'){
   db.simple=!db.simple;save();render();
   app.querySelector('[data-action="welcome:mode"]')?.focus({preventScroll:true});
  }
  if(key==='transfer')Transfer.open();
  if(key==='guide'){
   const p=current,meta=Device.profile(p);
   sheet('Первое включение','<div id="hardwareGuide"></div>');
   LampGuide.mount($('#hardwareGuide'),{
    read:path=>panelRequest(p,path),leds:meta.width*meta.height,demo:p.kind!=='fire',
    open:target=>{
     if(target==='wiring')return showWiring();
     if(p.kind==='legacy')return toast('Сначала выберите проект FireLamp');
     close();pocketPanel(true);
    }
   });
  }
 }
 return {banner,visible,settings,act};
})();
