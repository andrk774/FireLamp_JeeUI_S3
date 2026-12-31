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
 function model(info){
  return info.chip+' · '+info.flashMB+' МБ';
 }
 function summary(info){
  return model(info)+' · '+info.count+' LED · '+(info.oled?'OLED подключён':'Без OLED')+
   (info.flashOK?'':'. Проверьте объём памяти и прошивку');
 }
 function banner(){
  const info=Device.profile(current);
  const link=info.setup?'Точка доступа':info.mqtt?'MQTT':'Wi-Fi';
  const title=!connected?'Обновите состояние':!info.flashOK?'Проверьте прошивку':
   info.count+' LED · '+(info.oled?'OLED':'Без OLED')+' · '+link;
  return btn('mini:settings','<span><strong>FireLamp <em>Mini</em> · '+esc(info.chip)+'</strong><small>'+esc(title)+'</small></span>'+icon('config'),
   'miniPanel','Настроить FireLamp Mini · '+info.chip+' · '+title,busy||!connected);
 }
 function setupButton(board){
  return (board.chip.startsWith('ESP32-')?'BOOT':'FLASH')+' (GPIO'+board.buttonPin+')';
 }
 function pinCard(board){
  const pin=(label,n)=>'<span>'+label+'<b>GPIO'+n+'</b></span>';
  return '<div class="miniData"><strong>'+esc(board.name)+'</strong><small>'+model(board)+'</small>'+
   '<div class="miniPins">'+pin('Лента',board.ledPin)+pin('SDA',board.sda)+pin('SCL',board.scl)+'</div>'+
   '<small>Кнопка настройки · '+setupButton(board)+'</small></div>';
 }
 function guide(){
  const info=Device.isMini(current)&&connected?Device.profile(current):null;
  const board=info?.board;
  const boards=Device.miniBoards.filter(b=>b!==board).map(pinCard).join('');
  sheet('Подключение Mini',
    (board?pinCard(board):'<p>Сверьте чип и память с маркировкой платы. Для каждой строки нужен свой образ FireLamp Mini из USB-установщика.</p>'+boards)+
    (board&&info.oled?'<p>На вашей плате обнаружен '+esc(display(info))+'. Повторно подключать дисплей не нужно.</p>':'')+
    '<h3>Лента WS2812B</h3><p>От контакта ленты на плате → 74AHCT125 → 330 Ом → DIN. Нужны отдельный источник 5 В для ленты, предохранитель и общая земля с платой. Подключайте при выключенном питании.</p>'+
    '<h3>Внешний OLED</h3><p>SSD1306 128×64, I²C на 3,3 В. Подключите SDA и SCL по схеме выше, VCC → 3V3, GND → GND. Сверьте номера GPIO со схемой своей ревизии.</p>'+
    (!board||board.ledPin===13?'<p>На D1 mini контакты ленты, SDA и SCL подписаны D7, D2 и D1. На D1 R1 это D7, D4 и D3 соответственно.</p>':'')+
    '<h3>Подключение телефона</h3><p>Подключитесь к Wi-Fi FireLamp-… и выберите «Оставаться в этой сети». Пароль и IP появятся на OLED. Без экрана откройте монитор USB на 115200 бод. Для повторного вывода отправьте «?» в Mini 1.1 или нажмите RST в Mini 1.0.</p>'+
    '<p>Для первого подключения используйте 192.168.4.1. В домашней сети введите адрес с экрана, из USB-монитора или списка устройств роутера.</p>'+
    (board?'<details><summary>Остальные платы Mini</summary>'+boards+'</details>':'')+
    '<p>D1 mini32 на обычной ESP32 с 4 МБ использует прошивку ESP32 или Lite. У D1 mini Lite на ESP8285 свой образ Mini.</p>'+
    pick('make:fire','plus','Подключить лампу','Ввести IP или использовать адрес точки доступа'));
 }
 function settings(){
  if(!connected||!Device.isMini(current))return toast('Обновите состояние Mini на пульте');
  const info=Device.profile(current);
  const portal=Device.miniSetup(current);
  const status='<div class="miniData"><strong>'+esc(model(info))+'</strong><small>'+esc(info.fw)+
    ' · Лента GPIO'+info.ledPin+'</small><small>'+esc(display(info))+
    '</small><small>'+esc(info.setup?'Точка доступа':info.connected?'Wi-Fi · '+(info.ssid||'подключено'):'Wi-Fi отключён')+
    ' · '+esc(info.ip||current.base)+'</small><small>MQTT · '+(info.mqtt?'подключён':info.host?'нет связи':'выключен')+'</small></div>';
  const help=btn('mini:guide','Как подключить ленту и OLED','link');
  if(!info.flashOK)return sheet('FireLamp Mini',status+
    '<p class="alert">Объём памяти не совпадает с прошивкой. Настройки недоступны. Проверьте плату через USB-установщик.</p>'+help);
  sheet('FireLamp Mini',status+
    '<h3>Лента WS2812B</h3>'+numberField('miniCount','Число светодиодов от 1 до '+info.max,info.count,1,info.max)+
    btn('mini:length','Сохранить длину','outline')+
    (info.limited?'<p class="help">Действует ограничение тока. Яркость на выходе '+esc(info.drive)+'%.</p>':'')+
    (portal?'<h3>Настройка через точку доступа</h3><div class="panel">'+
     pick('mini:wifi','wifi','Домашняя сеть','Wi-Fi 2,4 ГГц')+
     pick('mini:mqtt','projects','MQTT и Home Assistant',info.host||'Настроить брокер')+'</div>':
     '<h3>Wi-Fi и MQTT</h3><p>Для настройки после загрузки удерживайте '+setupButton(info.board)+' три секунды. Если кнопки нет, можно установить нормально разомкнутую кнопку между GPIO'+info.buttonPin+' и GND. При подаче питания отпустите её. Подключитесь к точке доступа и откройте проект с адресом 192.168.4.1.</p>')+
    '<div id="miniStatus" role="status"></div>'+help);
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
