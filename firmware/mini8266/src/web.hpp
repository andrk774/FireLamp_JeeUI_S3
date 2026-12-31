#pragma once

// Single flash-resident document, usable from the device's access point.
const char MINI_HTML[] PROGMEM = R"HTML(<!doctype html>
<html lang="ru">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0e1118">
<link rel="icon" href="data:,">
<title>FireLamp Mini</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--ink:#f8f7f4;--dim:#a6b0c3;--bg:#0e1118;--card:#191e29;--rim:#303948;--sun:#ffb465;--mint:#68ddbe}
body{margin:auto;max-width:860px;padding:18px 15px 48px;background:var(--bg);color:var(--ink);font:16px/1.4 system-ui,sans-serif}
h1,h2,p{margin:0}h1{font-size:clamp(26px,5vw,36px);letter-spacing:-1px}h2,summary{font-size:18px;font-weight:650}
small,p{color:var(--dim);font-size:14px}button,input{font:inherit;color:inherit;min-width:0;min-height:44px;padding:10px 12px;border-radius:13px;background:#242c3b;border:1px solid var(--rim)}
button,summary,input[type=range]{cursor:pointer;touch-action:manipulation}
button:hover,input:hover{border-color:var(--dim)}button:active{transform:scale(.98)}
:focus-visible{outline:2px solid var(--sun);outline-offset:3px}button:disabled{cursor:default;opacity:.48;transform:none}
.row,header,.icon,#link{display:flex;align-items:center;gap:10px}.row{justify-content:space-between}
header{margin-bottom:20px}strong{font-size:21px;letter-spacing:-.7px}em{font-style:normal;font-size:12px;letter-spacing:1px;background:#3a2d23;color:var(--sun);padding:4px 7px;border-radius:7px;font-weight:700}
svg{width:21px;height:21px;vertical-align:middle;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
#logo{width:26px;height:32px;fill:var(--sun);stroke:none}
#link{margin-left:auto;font-size:13px;color:var(--dim);gap:6px}
#link:before{content:"";display:block;width:7px;height:7px;border-radius:50%;background:currentColor}
#link.online{color:var(--mint)}
.icon{justify-content:center;width:44px;height:44px;padding:0}
main{display:grid;gap:14px;grid-template-areas:"lamp fx" "timer fx";grid-template-columns:1.25fr 1fr}
section,details{background:var(--card);border:1px solid var(--rim);border-radius:22px;padding:20px;min-width:0}
#lamp{grid-area:lamp;background:radial-gradient(ellipse at 50% 52%,var(--glow,#191e29),transparent 75%),var(--card)}
#power{flex-shrink:0;width:62px;height:62px;border-radius:50%}#power svg{width:29px;height:29px}
#power[aria-pressed=true],.save{background:var(--sun);color:#281905;border-color:transparent}
#power[aria-pressed=true]{box-shadow:0 0 28px #ffad5526}
canvas{width:100%;height:86px;display:block;margin:6px 0}
#sun{color:var(--sun);margin-right:7px}output{color:var(--sun);font-weight:700}
#brightness{width:100%;border:0;padding:0;margin:0;-webkit-appearance:none;appearance:none;background:linear-gradient(90deg,var(--sun) var(--fill,0%),#384150 0) left center/100% 8px no-repeat}
#brightness::-webkit-slider-thumb{-webkit-appearance:none;background:var(--ink);width:23px;height:23px;border:4px solid var(--sun);border-radius:50%}
#brightness::-moz-range-thumb{border:4px solid var(--sun);background:var(--ink);width:16px;height:16px;border-radius:50%}
#fx{grid-area:fx}#effects{display:grid;gap:8px;margin-top:15px}
#effects button{display:flex;align-items:center;gap:15px;text-align:left;min-height:64px}
#effects i{flex-shrink:0;width:37px;height:37px;border-radius:50%;background:var(--swatch);box-shadow:inset 0 2px 5px #ffffff25,inset 0 -5px 10px #0002}
#effects [aria-pressed=true]{border-color:var(--sun);color:var(--sun);background:#332b26}
#effects [aria-pressed=true]:after{margin-left:auto;content:"✓";font-size:20px}
#timer{grid-area:timer}#timer svg{margin-right:6px;color:var(--dim)}
#times{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;margin-top:15px}
#times button{padding:7px 1px;font-size:14px}#times button:last-child{color:var(--sun)}
#settings{max-width:620px;margin:auto}details{margin-top:12px}
summary::marker{color:var(--sun)}label{display:block;font-weight:500}
form{display:grid;gap:15px;margin-top:16px}form input{display:block;width:100%;margin-top:5px;background:#10151f}
.save{font-weight:650}.row label{flex:1}.row .port{flex:0 0 95px}
#info{overflow-wrap:anywhere;line-height:1.8;margin-top:8px}
#notice{position:sticky;top:8px;z-index:1;margin-bottom:14px;background:#15332f;color:#9ff2d9;border-radius:14px;padding:13px}
#notice.error,#flashError{background:#41262e;color:#ffbec4}
#flashError{border-radius:14px;padding:13px;margin-bottom:14px}
#retry{background:none;border:0;padding:4px;display:block;color:inherit;text-decoration:underline}
[hidden]{display:none!important}
@media(max-width:680px){
body{max-width:490px}main{grid-template-areas:"lamp" "fx" "timer";grid-template-columns:100%;gap:12px}
section,details{padding:16px}#lamp{padding-bottom:8px}
#effects{grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;margin:12px -6px 0}
#effects button{flex-direction:column;text-align:center;padding:8px 0;gap:6px;font-size:13px;background:none;border-color:transparent}
#effects button[aria-pressed=true]{background:#332b26;border-color:var(--sun)}
#effects [aria-pressed=true]:after{display:none}#effects i{width:32px;height:32px}
#remaining{font-size:13px}#times{margin-top:12px}canvas{height:74px}
}
@media(max-width:370px){body{padding:12px 9px}header{gap:6px}strong{font-size:19px}#times button{font-size:13px}#effects button{font-size:11px}h2{font-size:16px}#timer .row{flex-wrap:wrap}}
</style>
<header>
<svg id="logo" viewBox="0 0 26 32" aria-hidden="true"><path d="M12 0C13 9 5 12 5 18L2 13C-4 30 14 39 23 25C27 19 24 11 19 7Q20 12 17 14Q18 5 12 0"/><path fill="#fff4d1" d="M12 15C14 20 6 23 10 28C12 31 20 28 17 21Z"/></svg>
<strong>FireLamp</strong><em>MINI</em>
<span id="link">Поиск</span>
<button class="icon" id="menu" aria-label="Настройки" aria-expanded="false" aria-controls="settings"><svg viewBox="0 0 24 24"><path id="menuIcon" d="M3 7h4m4 0h10M3 17h10m4 0h4"/><g id="knobs"><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/></g></svg></button>
</header>
<div id="notice" role="status" hidden><span id="message"></span><button id="retry" hidden>Повторить</button></div>
<p id="flashError" role="alert" hidden>Объём памяти платы не совпадает с прошивкой. Настройки нельзя сохранить. Проверьте плату через FireLamp-USB с параметром --check.</p>
<main id="home" hidden>
<section id="lamp">
<div class="row"><div><h1 id="effect"></h1><small id="strip"></small></div>
<button id="power" class="icon" aria-label="Питание ленты"><svg viewBox="0 0 24 24"><path d="M12 2v10M6 6a9 9 0 1 0 12 0"/></svg></button></div>
<canvas width="720" height="150" id="preview" aria-hidden="true"></canvas>
<div class="row"><label for="brightness"><svg id="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/></svg>Яркость</label><output id="level" for="brightness"></output></div>
<input type="range" min="1" max="100" id="brightness">
<small id="limit" role="status" hidden></small>
</section>
<section id="fx"><h2>Эффекты</h2><div id="effects"></div></section>
<section id="timer">
<div class="row"><h2><svg viewBox="0 0 24 24"><circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m6 2 2-2m-8 8 3-4"/></svg>Таймер сна</h2><small id="remaining"></small></div>
<div id="times"><button value="15">15 мин</button><button value="30">30 мин</button><button value="60">1 час</button><button value="0">Отмена</button></div>
</section>
</main>
<div id="settings" hidden>
<h1>Настройки</h1><p id="info" style="white-space:pre-line"></p>
<details open><summary>Светодиодная лента</summary>
<form id="lengthForm" method="post" action="/config">
<label>Число светодиодов<input name="count" type="number" required inputmode="numeric" min="1" max="120"></label>
<p>WS2812B · <span id="ledPin"></span> · до 120 точек. Используйте преобразователь уровня 74AHCT125 и отдельное питание 5 В с общей землёй.</p>
<button class="save">Сохранить длину</button></form>
</details>
<p id="setupHelp" style="margin-top:18px">Чтобы изменить сеть или MQTT, удерживайте <span id="setupButton"></span> 3 секунды после запуска. Подключитесь к сети FireLamp по паролю с OLED или из USB-монитора (115200) и откройте 192.168.4.1.</p>
<details id="wifiSection"><summary>Сеть Wi-Fi</summary>
<form id="wifiForm" method="post" action="/config" autocomplete="off">
<label>Название сети 2,4 ГГц<input name="ssid" required maxlength="32" autocapitalize="none" spellcheck="false"></label>
<label>Пароль Wi-Fi<input name="pass" type="password" autocomplete="new-password" required minlength="8" maxlength="63" placeholder="От 8 символов"></label>
<p>После перезапуска подключите телефон к этой сети и откройте IP лампы с OLED, из USB-монитора или списка устройств роутера.</p>
<button class="save">Подключить и перезапустить</button></form>
</details>
<details id="mqttSection"><summary>MQTT и Home Assistant</summary>
<form id="mqttForm" method="post" action="/config" autocomplete="off">
<div class="row"><label>Брокер<input name="host" maxlength="63" placeholder="192.168.1.50" autocapitalize="none" spellcheck="false"></label>
<label class="port">Порт<input name="port" type="number" required min="1" max="65535" inputmode="numeric"></label></div>
<label>Пользователь<input name="user" maxlength="32" autocapitalize="none" spellcheck="false"></label>
<label>Пароль MQTT<input name="password" maxlength="64" type="password" autocomplete="new-password" placeholder="Оставьте пустым для сохранения"></label>
<label>Префикс топиков<input name="prefix" maxlength="48" required autocapitalize="none" spellcheck="false" placeholder="firelamp/main/"></label>
<p>Укажите адрес без http:// и завершите префикс знаком /. При смене брокера или пользователя введите пароль заново. Для отключения MQTT очистите адрес.</p>
<button class="save">Сохранить и перезапустить</button></form>
</details>
<p style="margin-top:18px">Настройки передаются по HTTP. Используйте только доверенную сеть.</p>
</div>
<script>
'use strict';
const $=id=>document.getElementById(id);
const colors={
  fire2012:['Огонь','#b72b15','#ff7021','#ffcf59'],
  warm:['Тёплый','#ffbf6a','#ffd49a','#ffedcd'],
  rainbow:['Радуга','#fa6470','#ffdf59','#6fe893','#37cdfb','#9d75ff','#ff67ba'],
  ocean:['Океан','#144aca','#199fff','#51e4ee'],
  aurora:['Сияние','#9755ec','#40b8d8','#52edb8'],
  balance:['Световой балансир','#f113d7','#00f6d6','#f113d7']
};
let state,online=false,saving=false,drag=false,restart=false,poll,revision=0;
const slider=$('brightness'),ctx=$('preview').getContext('2d');
const preset=()=>colors[state.effect_lbl]||colors.warm;
function balanceColor(x,t){
  const phase=t*2*Math.PI/16.384, u=.5-.5*Math.cos(phase);
  const mid=.5+.32*Math.sin(2*phase);
  const v=Math.min(1,Math.max(0,(.32-Math.abs(x-mid))/.22));
  const mix=(a,b,f)=>a.map((c,i)=>c+(b[i]-c)*f);
  const edge=mix([241,19,215],[34,49,255],u), blue=[73,140,255];
  const center=u<.5?mix([0,246,214],blue,u*2):mix(blue,[255,0,176],u*2-1);
  return '#'+mix(edge,center,v*v*(3-2*v)).map(c=>Math.round(c).toString(16).padStart(2,'0')).join('');
}
function preview(t){
  if(!state)return;
  const p=preset(),n=Math.min(24,state.count),lit=state.pwr;
  ctx.clearRect(0,0,720,150);
  const alpha=.3+.7*(state.limited&&!drag&&Number.isFinite(state.drive)?state.drive:slider.value)/100;
  for(let i=0;i<n;i++){
    const x=n==1?360:24+i*672/(n-1);
    const a=(i/n)*6.28;
    let k=.5+.5*Math.sin(a+t);
    if(state.effect_lbl==='fire2012')k=.5+.3*Math.sin(i*6.9+t*2)+.2*Math.cos(i*9.4-t*3);
    if(state.effect_lbl==='warm')k=.55;
    if(state.effect_lbl==='rainbow')k=(i/n+t/10)%1;
    const col=!lit?'#454c5a':state.effect_lbl==='balance'?balanceColor(n>1?i/(n-1):.5,t):
      p[1+Math.min(p.length-2,Math.floor(k*(p.length-1)))];
    if(lit){
      const g=ctx.createRadialGradient(x,75,3,x,75,67);
      g.addColorStop(0,col+'b0');g.addColorStop(1,col+'00');
      ctx.fillStyle=g;ctx.globalAlpha=alpha;ctx.fillRect(x-67,8,134,134);
    }
    ctx.beginPath();ctx.arc(x,75,9,0,Math.PI*2);
    ctx.globalAlpha=lit?alpha:1;ctx.fillStyle=col;ctx.fill();
    if(lit){ctx.beginPath();ctx.arc(x,75,4,0,Math.PI*2);ctx.fillStyle='#ffffff82';ctx.fill()}
  }
}
const draw=()=>preview(performance.now()/1000);
if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  setInterval(()=>{if(state&&state.pwr&&!document.hidden&&!$('home').hidden&&state.effect_lbl!=='warm')draw()},150);
function level(){
  $('level').textContent=slider.value+' %';
  slider.style.setProperty('--fill',(slider.value-1)/.99+'%');
  draw();
}
function showNotice(text='',error=false,retry=false){
  $('notice').hidden=!text;$('notice').classList.toggle('error',error);
  $('message').textContent=text;$('retry').hidden=!retry;
}
function controls(){
  const blocked=!online||saving;
  document.querySelectorAll('main button,main input').forEach(b=>b.disabled=blocked);
  document.querySelectorAll('form button').forEach(b=>b.disabled=blocked||state.flashOK===false);
  for(const b of $('times').children)b.disabled=blocked||(b.value==='0'?!state.sleep:!state.pwr);
  $('link').textContent=online?'На связи':restart?'Запуск':'Нет связи';
  $('link').classList.toggle('online',online);
}
function view(){
  const setup=location.hash==='#settings';
  $('settings').hidden=!setup||!state;
  $('home').hidden=setup||!state;
  $('menu').setAttribute('aria-expanded',String(setup));
  $('menu').setAttribute('aria-label',setup?'К управлению':'Настройки');
  $('menuIcon').setAttribute('d',setup?'M5 5l14 14M5 19L19 5':'M3 7h4m4 0h10M3 17h10m4 0h4');
  $('knobs').style.display=setup?'none':'';
  if(!setup){$('wifiForm').elements.pass.value='';$('mqttForm').elements.password.value=''}
  window.scrollTo(0,0);draw();
}
$('menu').onclick=()=>{location.hash=location.hash==='#settings'?'home':'settings'};
window.onhashchange=view;
function render(s,form){
  if(!s||typeof s.pwr!=='boolean'||!Array.isArray(s.effects)||!s.count)throw Error();
  const first=!state||restart||s.setup!==state.setup||s.chip!==state.chip||s.flashMB!==state.flashMB||s.flashOK!==state.flashOK;
  state=s;online=true;restart=false;
  if(first){
    $('effects').replaceChildren();
    for(const code of s.effects){
      const p=colors[code];if(!p)continue;
      const b=document.createElement('button'),i=document.createElement('i');
      i.style.setProperty('--swatch','linear-gradient(40deg,'+p.slice(1).join(',')+')');
      b.value=code;b.append(i,p[0]);b.onclick=()=>write({effect:code});
      $('effects').append(b);
    }
    $('menu').disabled=false;
    const mismatch=s.flashOK===false;
    $('flashError').hidden=!mismatch;
    $('wifiSection').hidden=$('mqttSection').hidden=!s.setup||mismatch;
    $('setupHelp').hidden=s.setup||mismatch;
    $('lengthForm').elements.count.disabled=mismatch;
    $('wifiForm').elements.pass.value=$('mqttForm').elements.password.value='';
    $('wifiForm').elements.ssid.value=s.ssid||'';
    for(const name of ['host','port','user','prefix'])$('mqttForm').elements[name].value=s[name]||'';
    view();
  }
  if(first||form===$('lengthForm')){
    const count=$('lengthForm').elements.count;count.max=s.max;count.value=s.count;
  }
  $('power').setAttribute('aria-pressed',String(s.pwr));
  $('effect').textContent=preset()[0];
  $('strip').textContent=s.count+' LED · '+(s.pwr?'Свет включён':'Свет выключен');
  $('lamp').style.setProperty('--glow',s.pwr?preset()[2]+'32':'transparent');
  $('limit').hidden=!(s.pwr&&s.limited&&Number.isFinite(s.drive));
  $('limit').textContent=$('limit').hidden?'':'Защита по току · яркость ограничена до '+s.drive+' %';
  $('remaining').textContent=s.sleep?'Осталось '+s.sleep+' мин':s.pwr?'Выключен':'Включите ленту';
  // Mini 1.0 only reported ledPin and ran on ESP8266 with 4 MB.
  const chip=s.chip||'ESP8266',esp32=chip.startsWith('ESP32-');
  $('ledPin').textContent='GPIO'+(s.ledPin??13)+(esp32?'':' (D7)');
  $('setupButton').textContent=(esp32?'BOOT':'FLASH')+' (GPIO'+(s.buttonPin??0)+')';
  $('info').textContent=(s.flashOK===false?'Прошивка для ':'')+chip+' · '+(s.flashMB??4)+' МБ · '+(s.oled?'OLED подключён':'OLED не обнаружен')+'\n'+
    (s.setup?'Точка доступа':s.connected?'Wi-Fi · '+s.ssid:'Wi-Fi отключён')+' · '+s.ip+'\nMQTT · '+
    (s.mqtt?'на связи':s.host?'нет связи':'отключён')+
    (Number.isInteger(s.sda)&&Number.isInteger(s.scl)?'\nSDA · GPIO'+s.sda+'   SCL · GPIO'+s.scl:'');
  for(const b of $('effects').children)b.setAttribute('aria-pressed',String(b.value===s.effect_lbl));
  if(!drag)slider.value=s.brtpct;
  level();controls();
}
async function request(path,fields){
  const cancel=new AbortController(),timeout=setTimeout(()=>cancel.abort(),7000);
  try{
    const opt={cache:'no-store',signal:cancel.signal};
    if(fields)Object.assign(opt,{method:'POST',headers:{'X-FireLamp':'1'},body:new URLSearchParams(fields)});
    const r=await fetch(path,opt);
    if(!r.ok){
      const payload=await r.json().catch(()=>({}));
      throw {status:r.status,detail:payload&&payload.error};
    }
    return await r.json();
  }finally{clearTimeout(timeout)}
}
function schedule(){clearTimeout(poll);poll=setTimeout(refresh,3000)}
async function refresh(){
  if(saving)return;
  if(document.hidden){schedule();return}
  const turn=++revision;
  try{
    const s=await request('/state');
    if(turn!==revision)return;
    if(!online)showNotice();
    render(s);
  }catch(e){
    if(turn!==revision)return;
    online=false;drag=false;controls();
    if(!restart)showNotice('Нет ответа от лампы. Проверьте подключение к Wi-Fi.',true,true);
  }finally{if(turn===revision)schedule()}
}
async function write(data,form){
  if(!online||saving||(form&&state.flashOK===false))return;
  saving=true;revision++;clearTimeout(poll);controls();showNotice();
  try{
    const s=await request(form?'/config':'/cmd',data);
    if(s.restart){
      online=false;restart=true;form.reset();
      showNotice('Настройки приняты. Идёт перезапуск. Подключитесь к сети лампы и откройте адрес с OLED или из USB-монитора.',false,true);
    }else{
      render(s,form);
      if(form)showNotice('Длина ленты сохранена.');
    }
  }catch(e){
    if(!e.status)online=false;
    const msg=typeof e.detail==='string'&&e.detail?e.detail:e.status===403?'Откройте настройки через точку доступа лампы.':
      e.status?form?'Не удалось сохранить. Проверьте значения полей.':'Лампа отклонила команду.':
      'Нет подтверждения от лампы. Проверьте подключение и состояние устройства.';
    showNotice(msg,true,!online);
    if(!drag){slider.value=state.brtpct;level()}
  }finally{
    if(form)form.querySelectorAll('[type=password]').forEach(f=>f.value='');
    saving=false;controls();schedule();
  }
}
$('power').onclick=()=>write(state.pwr?{off:1}:{on:1});
slider.oninput=()=>{drag=true;level()};
slider.onchange=()=>{drag=false;write({brtpct:slider.value})};
slider.onblur=()=>{if(drag){drag=false;slider.value=state.brtpct;level()}};
for(const b of $('times').children)b.onclick=()=>write({sleep:b.value});
for(const form of document.forms)form.onsubmit=ev=>{
  ev.preventDefault();
  const f=Object.fromEntries(new FormData(form));
  if('pass' in f&& (new Blob([f.ssid]).size>32||new Blob([f.pass]).size>63))
    return showNotice('Имя сети до 32 байт, пароль до 63 байт. Кириллица занимает больше места.',true);
  if('host' in f){
    f.host=f.host.trim();f.prefix=f.prefix.trim();
    if(f.host&&(!/^[A-Za-z0-9.-]+$/.test(f.host)||!/^([A-Za-z0-9-]+\/)+$/.test(f.prefix)))
      return showNotice('Проверьте адрес брокера и префикс. Пример — firelamp/main/',true);
    if(!f.password)delete f.password;
  }
  write(f,form);
};
$('menu').disabled=true;
$('retry').onclick=refresh;
document.onvisibilitychange=()=>{if(!document.hidden)refresh()};
refresh();
</script></html>)HTML";
