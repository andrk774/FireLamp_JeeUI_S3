import {connect} from './flasher.js';

const $ = id => document.getElementById(id);
const profiles = new Map([
  ['PRO',     ['ESP32-S3',16,'FireLamp Pro','N16R8 · 8 МБ PSRAM',18]],
  ['LITE',    ['ESP32',4,'FireLamp Lite','Рекомендуется для 4 МБ. Больше свободной памяти.',18]],
  ['CLASSIC', ['ESP32',4,'FireLamp ESP32','Обычная версия для ESP32 WROOM-32 и D1 mini32.',18]],
  ['MINI',    ['ESP8266',4,'FireLamp Mini','NodeMCU, D1 mini, D1 R1 или R2',13]],
  ['D1LITE',  ['ESP8266',1,'FireLamp Mini · D1 mini Lite','ESP8285 · режим DOUT',13]],
  ['D1PRO',   ['ESP8266',16,'FireLamp Mini · D1 mini Pro','ESP8266 · 16 МБ',13]],
  ['C3MINI',  ['ESP32-C3',4,'FireLamp Mini · C3','LOLIN C3 Mini',4]],
  ['S2MINI',  ['ESP32-S2',4,'FireLamp Mini · S2','LOLIN S2 Mini',11]]
]);
const MiB = 1024*1024;
let images, revision, port, session, selected, prepared;
let busy = false, writing = false, copied = false;

function report(text = '', error = false, value = null) {
  $('status').textContent = text;
  $('feedback').hidden = !text;
  $('feedback').classList.toggle('error', error);
  $('progress').hidden = value === null;
  if (value !== null) $('progress').value = value;
}
function progress(percent, message) {
  const value = Math.round(percent);
  report((message || 'Подготовка')+' · '+value+'%', false, value);
}
function lock(active) {
  busy = active;
  $('connect').disabled = busy || !images || !!session;
  $('profiles').disabled = $('consent').disabled = $('backup').disabled = busy;
  $('disconnect').disabled = busy;
  $('install').disabled = busy || !session || !$('consent').checked;
}
function show(id) {
  for (const section of ['intro','device','success']) $(section).hidden = section !== id;
}
async function end(message, failed = false) {
  lock(true);
  const device = session;
  port = session = selected = prepared = null;
  if ($('confirm').open) $('confirm').close();
  if (device) await device.close().catch(()=>{});
  $('consent').checked = copied = false;
  $('saved').hidden = true;
  $('profiles').querySelectorAll('label').forEach(node=>node.remove());
  show('intro');
  lock(false);
  report(message, failed);
  if (failed) $('feedback').scrollIntoView({block:'nearest'});
}
function select(id) {
  selected = images.get(id);
  $('consent').checked = false;
  $('match').textContent = 'Проверьте маркировку платы. Сигнал ленты — GPIO'+profiles.get(id)[4]+'.';
  $('notice').textContent = selected.chip === 'ESP8266'
    ? 'Подтверждаю модель платы. Запись заменит программу, возможна потеря настроек.'
    : 'Подтверждаю модель платы и согласен на полную замену прошивки, настроек и файлов.';
  lock(false);
}

async function pair() {
  if (busy || session) return;
  lock(true);
  report('Выберите USB-порт платы в окне браузера.');
  try {
    port = await navigator.serial.requestPort();
    const active = port;
    session = await connect(port,progress);
    if (active !== port) throw Error('Соединение прервано.');
    const {chip,mb,psramMb} = session;
    const matches = [...profiles].filter(([,row])=>row[0]===chip && row[1]===mb);
    if (!matches.length || (chip==='ESP32-S3' && psramMb!==8))
      throw Error('Нет подходящей прошивки для этой платы и памяти.');
    $('detected').textContent = chip+' · '+mb+' МБ Flash'+(psramMb?' · '+psramMb+' МБ PSRAM':'');
    for (const [id,[,,title,subtitle]] of matches) {
      const option = document.createElement('label'), radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'firmware';
      radio.value = id;
      radio.checked = matches[0][0]===id;
      radio.onchange = ()=>select(id);
      const text = document.createElement('span'), sub = document.createElement('small');
      text.textContent = title;
      sub.textContent = subtitle;
      text.append(sub);
      option.append(radio,text);
      $('profiles').append(option);
    }
    select(matches[0][0]);
    report();
    show('device');
    $('detected').focus();
  } catch (error) {
    const note = error.name === 'NotFoundError' ? 'Порт не выбран.' : error.message+' Закройте монитор порта и проверьте кабель.';
    await end(note+' Записи не было.',true);
  }
}
async function backup() {
  if (busy || !session) return;
  lock(true);
  const device = session;
  try {
    progress(0,'Подготовка копии');
    const data = await device.backup(progress);
    if (session!==device) return;
    if (data.length!==device.mb*MiB) throw Error('Считана неполная память.');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
    link.download = 'FireLamp-'+device.chip+'-'+device.mb+'MB-'+Date.now()+'.bin';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    copied = true;
    $('saved').textContent = 'Копия проверена. Убедитесь, что файл '+link.download+' сохранён.';
    $('saved').hidden = false;
    report();
    lock(false);
  } catch (error) {
    if (session===device) await end(error.message+' Резервная копия не создана. Записи не было.',true);
  }
}
async function get(path) {
  const response = await fetch('./'+path,{cache:'no-store',redirect:'error',credentials:'omit'});
  if (!response.ok) throw Error('Не удалось загрузить файлы прошивки. Обновите страницу.');
  return response;
}
async function prepare() {
  if (busy || !session || !$('consent').checked) return;
  lock(true);
  const image = selected, device = session;
  try {
    progress(5,'Загрузка прошивки');
    const data = new Uint8Array(await (await get(image.file)).arrayBuffer());
    if (device!==session) return;
    progress(85,'Проверка SHA-256');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    if (device!==session) return;
    if (image.chip!==device.chip || image.mb!==device.mb || data.length!==image.size ||
        Array.from(digest,v=>v.toString(16).padStart(2,'0')).join('')!==image.sha256)
      throw Error('Файл не прошёл проверку SHA-256 или не подходит плате.');
    prepared = {device,image,data};
    report();
    $('summary').textContent = profiles.get(image.id)[2]+' · '+device.chip+' · '+device.mb+' МБ · '+revision.slice(0,7);
    $('warning').textContent = (device.chip==='ESP8266'?'Заменится программа. Настройки могут быть потеряны. ':'Все данные платы будут заменены. ')+
      (copied?'Проверьте, что копия сохранена. ':'Копия не скачана. Чтобы сделать её, нажмите «Отмена». ')+
      'Не отключайте USB и не закрывайте вкладку во время записи.';
    $('confirm').showModal();
  } catch (error) {
    if (device===session) await end(error.message+' Записи не было.',true);
  }
}
function cancel() {
  prepared = null;
  $('confirm').close();
  lock(false);
}
async function install() {
  if (!$('confirm').open || !prepared || writing || !$('consent').checked) return;
  const {device,image,data} = prepared;
  if (session!==device || image!==selected) return;
  prepared = null;
  writing = true;
  $('confirm').close();
  progress(0,'Не отключайте плату');
  $('feedback').scrollIntoView({block:'nearest'});
  try {
    await device.write(data,image.md5,progress);
    const mini = !['PRO','LITE','CLASSIC'].includes(image.id);
    await end();
    $('next').textContent = profiles.get(image.id)[2]+'. Дождитесь перезагрузки. Если плата не запустилась, нажмите RESET. '+
      (mini?'Имя Wi-Fi и пароль Mini доступны на OLED или в мониторе порта на 115200 бод по команде «?». ':'Подключитесь к сети FireLamp с телефона. ')+
      'Откройте адрес шлюза лампы, обычно http://192.168.4.1/. Подключайте ленту только при отключённом питании.';
    show('success');
    $('success').querySelector('h2').focus();
  } catch (error) {
    await end(error.message+' Установка не подтверждена. Оставьте ленту отключённой и подключитесь заново.',true);
  } finally {
    writing = false;
  }
}

$('connect').onclick = pair;
$('disconnect').onclick = ()=>end('Порт освобождён. Для запуска лампы при необходимости нажмите RESET.');
$('backup').onclick = backup;
$('consent').onchange = ()=>{ if (!busy) lock(false); };
$('install').onclick = prepare;
$('cancel').onclick = cancel;
$('confirm').oncancel = event=>{event.preventDefault();cancel();};
$('write').onclick = install;
$('again').onclick = ()=>{show('intro');$('connect').focus();};
window.addEventListener('beforeunload',event=>{
  if (writing) { event.preventDefault(); event.returnValue = ''; }
});
window.addEventListener('pagehide',()=>{session?.close().catch(()=>{});});

async function init() {
  if (!isSecureContext || !navigator.serial?.requestPort || window.top!==window.self) {
    $('badge').textContent = 'Нужен Web Serial';
    $('lead').textContent = 'Для прошивки откройте эту страницу в отдельной вкладке Chrome или Edge на компьютере.';
    $('hint').hidden = true;
    $('helpLink').hidden = false;
    return;
  }
  navigator.serial.addEventListener('disconnect',event=>{
    if (port && (event.port || event.target)===port && !writing) {
      if (session) end('Плата отключена. Для продолжения выберите порт заново.', true);
      else port = null;
    }
  });
  try {
    const manifest = await (await get('images.json')).json();
    const invalid = ()=>{throw Error('Не удалось проверить каталог прошивок. Обновите страницу.');};
    if (!/^[0-9a-f]{40}$/.test(manifest.revision) || manifest.images?.length!==profiles.size) invalid();
    const catalog = new Map();
    for (const row of manifest.images) {
      const spec = profiles.get(row.id);
      if (!spec || catalog.has(row.id) || row.chip!==spec[0] || row.mb!==spec[1] ||
          !Number.isSafeInteger(row.size) || row.size<0x1018 || row.size>row.mb*MiB ||
          !/^[0-9a-f]{64}$/.test(row.sha256) || !/^[0-9a-f]{32}$/.test(row.md5) ||
          row.file!=='images/'+row.id.toLowerCase()+'-'+row.sha256+'.bin') invalid();
      catalog.set(row.id,row);
    }
    revision = manifest.revision;
    images = catalog;
    $('revision').textContent = '· '+revision.slice(0,7);
    $('badge').textContent = 'Браузер готов';
    $('badge').classList.add('ready');
    lock(false);
  } catch(error) {
    $('badge').textContent = 'Каталог недоступен';
    report(error.message,true);
  }
}
init();
