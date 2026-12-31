'use strict';
// Mini uses the same FireLamp project and widgets. Hold setup data only while
// the user is editing the dialog, separate from saved projects and history.
const Mini=(()=>{
 function display(info){
  if(!info.oled)return 'Без OLED';
  const pins=Number.isInteger(info.sda)&&Number.isInteger(info.scl)?' · SDA '+info.sda+' · SCL '+info.scl:'';
  const address=[60,61].includes(info.addr)?' 0x'+info.addr.toString(16).toUpperCase():'';
  return 'OLED'+address+pins;
 }
 function summary(info){
  return 'ESP8266 · '+info.count+' LED · '+(info.oled?'OLED подключён':'Без OLED');
 }
 function banner(){
  const info=Device.profile(current);
  const link=info.setup?'Точка доступа':info.mqtt?'MQTT':'Wi-Fi';
  const title=connected?info.count+' LED · '+(info.oled?'OLED':'Без OLED')+' · '+link:'Обновите состояние';
  return btn('mini:settings','<span><strong>FireLamp <em>Mini</em></strong><small>'+esc(title)+'</small></span>'+icon('config'),
   'miniPanel','Настроить FireLamp Mini · '+title,busy||!connected);
 }
 function instructions(){
  return '<p>Подключите телефон к сети FireLamp-… и выберите «Оставаться в этой сети». Пароль и IP появятся на OLED. Без экрана откройте монитор USB на скорости 115200 и нажмите RST.</p>'+
    '<p>Для первого подключения используйте 192.168.4.1. В домашней сети введите адрес с экрана, из USB-монитора или списка устройств роутера.</p>'+
    '<h3>Лента WS2812B</h3><p>GPIO13 (D7 на D1 mini) → 74AHCT125 → 330 Ом → DIN. Подключайте при выключенном питании. Нужны отдельный источник 5 В для ленты, предохранитель и общая земля с платой.</p>'+
    '<h3>Внешний OLED на D1 mini</h3><p>SSD1306 128×64, I²C на 3,3 В. SDA → D2 (GPIO4), SCL → D1 (GPIO5), VCC → 3V3, GND → GND. Встроенный экран NodeMCU подключать повторно не нужно.</p>'+
    '<p>На D1 R1 другие подписи. SDA → GPIO4 (D4), SCL → GPIO5 (D3). Перед подачей питания сверьте GPIO со схемой своей ревизии.</p>';
 }
 function guide(){
  sheet('ESP8266 · FireLamp Mini','<p>Пульт распознаёт Mini по прошивке. Для D1 mini, D1 R1/R2 и NodeMCU на ESP8266 с 4 МБ используйте Mini. Проверьте чип и объём флеш-памяти. Образ на 4 МБ не подходит для D1 mini Lite (1 МБ) и Pro (16 МБ). Для D1 mini32 на ESP32 с 4 МБ выберите ESP32 или Lite.</p>'+
    instructions()+pick('make:fire','plus','Подключить лампу','Ввести IP или использовать адрес точки доступа'));
 }
 function settings(){
  if(!connected||!Device.isMini(current))return toast('Обновите состояние Mini на пульте');
  const info=Device.profile(current);
  const portal=Device.miniSetup(current);
  sheet('FireLamp Mini','<div class="miniData"><strong>'+esc(info.fw||'ESP8266')+' · GPIO13</strong><small>'+esc(display(info))+
    '</small><small>'+esc(info.setup?'Точка доступа':info.connected?'Wi-Fi · '+(info.ssid||'подключено'):'Wi-Fi отключён')+
    ' · '+esc(info.ip||current.base)+'</small><small>MQTT · '+(info.mqtt?'подключён':info.host?'нет связи':'выключен')+'</small></div>'+
    '<h3>Лента WS2812B</h3>'+numberField('miniCount','Число светодиодов от 1 до '+info.max,info.count,1,info.max)+
    btn('mini:length','Сохранить длину','outline')+
    (info.limited?'<p class="help">Действует ограничение тока. Яркость на выходе '+esc(info.drive)+'%.</p>':'')+
    (portal?'<h3>Настройка через точку доступа</h3><div class="panel">'+
     pick('mini:wifi','wifi','Домашняя сеть','Wi-Fi 2,4 ГГц')+
     pick('mini:mqtt','projects','MQTT и Home Assistant',info.host||'Настроить брокер')+'</div>':
     '<h3>Wi-Fi и MQTT</h3><p>Для настройки удерживайте FLASH три секунды после загрузки. На D1 mini без FLASH используйте кнопку между GPIO0 и GND после запуска. Подключитесь к точке доступа и откройте проект с адресом 192.168.4.1.</p>')+
    '<div id="miniStatus" role="status"></div>'+btn('mini:guide','Как подключить ленту и OLED','link'));
 }
 function credentials(wifi){
  const s=Device.profile(current);
  if(!connected||!Device.isMini(current)||!s.setup)return;
  const secret=label=>'<label>'+label+'<input type="password" id="miniPassword" autocomplete="new-password" maxlength="64"></label>';
  sheet(wifi?'Домашняя сеть':'MQTT и Home Assistant',
    '<p class="help">Проверьте, что телефон подключён к точке доступа вашей Mini. Данные передаются по локальному HTTP. Приложение не сохраняет эти пароли.</p>'+
    (wifi?input('miniSsid','Имя сети Wi-Fi 2,4 ГГц',s.ssid||'',32)+secret('Пароль сети · 8–63 байта'):
     input('miniHost','Брокер без протокола',s.host||'',63)+numberField('miniPort','Порт',Number.isInteger(s.port)?s.port:1883,1,65535)+
     input('miniUser','Пользователь',s.user||'',32)+secret('Пароль брокера')+
     input('miniPrefix','Префикс топиков',s.prefix||'firelamp/main/',48)+
     '<small>Для второй лампы задайте другой префикс, например firelamp/balcony/. Новый адрес, порт или пользователь требуют повторного ввода пароля. С пустым адресом MQTT отключится.</small>')+
    '<p id="miniStatus" role="alert"></p>'+primary(wifi?'mini:join':'mini:broker','Сохранить и перезапустить','check'));
 }
 async function apply(action){
  const p=current,base=p.base,status=$('#miniStatus');
  if(!status||!connected||busy||!Device.isMini(p))return;
  const length=action==='length',secret=$('#miniPassword');
  const params=length?{count:Number($('#miniCount').value)}:action==='join'?
   {ssid:$('#miniSsid').value,pass:secret.value}:
   {host:$('#miniHost').value.trim(),port:Number($('#miniPort').value),prefix:$('#miniPrefix').value.trim(),user:$('#miniUser').value,password:secret.value};
  const turn=revision;
  const button=overlay.querySelector('[data-action="mini:'+action+'"]');
  busy=true;button.disabled=true;status.textContent='Ждём подтверждения лампы…';
  try{
   const result=await Device.configureMini(p,request,params);
   if(turn!==revision||p!==current||base!==p.base)return;
   if(length){
    data=result;
    if(status.isConnected)close();
    toast('Длина ленты сохранена');
   }else{
    connected=false;clearTimeout(timerId);
    if(status.isConnected)sheet('Mini перезапускается','<p>После подключения к домашней сети проверьте IP на OLED, в USB-мониторе или роутере. Верните телефон в эту сеть и укажите адрес в проекте.</p>'+
      pick('cfg:'+p.id,'wifi','Изменить адрес проекта',p.name)+btn('recheck','Проверить прежний адрес','outline'));
   }
  }catch(e){
   status.textContent=({429:'Повторите через две секунды.',403:'Подключитесь к точке доступа Mini.',409:'Проверьте объём памяти платы и дождитесь перезапуска.',400:'Проверьте введённые данные.'})[e.status]||e.message;
   status.scrollIntoView({block:'nearest'});
  }finally{
   if(secret)secret.value='';
   button.disabled=false;
   if(turn===revision){busy=false;render();if(connected)schedule()}
  }
 }
 function act(action){
  if(action==='guide')return guide();
  if(action==='settings')return settings();
  if(action==='wifi'||action==='mqtt')return credentials(action==='wifi');
  if(action==='ap'){
   const address=$('#ip');
   if(!address)return;
   address.value='192.168.4.1';
   address.dispatchEvent(new Event('input',{bubbles:true}));
   return probe();
  }
  if(['length','join','broker'].includes(action))return apply(action);
 }
 return {act,banner,summary,guide};
})();
