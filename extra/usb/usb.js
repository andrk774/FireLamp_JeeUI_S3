import {ESPLoader, Transport} from './bundle.js';

const el = id => document.getElementById(id);
const report = message => el('info').textContent = message;
const progress = percent => el('progress').value = percent;
const isUpdate = () => el('update').checked;
const MiB = 1048576;
let active = false;

function lock(busy) {
  active = busy;
  el('mode').disabled = el('backup').disabled = el('target').disabled = busy;
  el('connect').disabled = busy || !el('backup').checked || !navigator.serial;
}
function reset() {
  if (active) return;
  el('backup').checked = false;
  el('copy').textContent = '';
  progress(0);
  el('profile').textContent = el('target').value === 'esp32S3_16MiB'
    ? 'Проверьте маркировку N16R8. Установщик сверяет чип и Flash. Объём PSRAM проверяется отдельно.'
    : 'Для платы на 4 МБ у Lite больше запаса для обновлений. При обновлении оставьте прежний профиль.';
  el('note').textContent = isUpdate()
    ? 'Выберите прежний профиль. Мастер проверит плату, сохранит копию и перенесёт настройки. Нужен Python с littlefs-python. Чтение может занять несколько минут. Перед записью появится запрос.'
    : 'Полная запись с адреса 0x0 заменит прошивку, настройки, Wi-Fi, пульты, пресеты и файлы. В образ уже входит веб-панель.';
  el('consent').textContent = isUpdate()
    ? 'Разрешаю сохранить полную копию в домашней папке FireLamp-backups. Она может содержать пароли.'
    : 'Я сохранил нужные данные и согласен на полную перезапись.';
  report(navigator.serial ? 'Выберите USB-порт для проверки платы.' :
    'Web Serial недоступен. Откройте локальный адрес в Chrome или Edge на компьютере.');
  lock(false);
}
el('target').onchange = el('mode').onchange = reset;
el('backup').onchange = () => lock(false);
window.addEventListener('beforeunload', event => {
  if (active) { event.preventDefault(); event.returnValue = ''; }
});

async function get(url) {
  const res = await fetch(url, {cache:'no-store'});
  if (!res.ok) throw Error('Файл отсутствует в комплекте. Распакуйте архив ESP32 целиком.');
  return res;
}
async function sha(bytes) {
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b => b.toString(16).padStart(2,'0')).join('');
}
function binary(bytes) {
  let value = '';
  for (let i=0; i<bytes.length; i+=16384) value += String.fromCharCode(...bytes.subarray(i,i+16384));
  return value;
}
export function verifyChip(chip, sizeKB, pro) {
  if (chip !== (pro?'ESP32-S3':'ESP32') || sizeKB !== (pro?16384:4096))
    throw Error('Профиль не совпадает с платой или объём памяти неизвестен. Запись отменена.');
}
async function verifyUnprotected(loader,pro) {
  // Read-only checks from Espressif esptool 5.2 (ESP32 and ESP32-S3).
  // Refuse even previously configured encryption counters on this wizard.
  const crypt = await loader.readReg(pro ? 0x60007034 : 0x3ff5a000);
  const boot = await loader.readReg(pro ? 0x60007038 : 0x3ff5a018);
  if (!Number.isInteger(crypt) || !Number.isInteger(boot) ||
      (crypt & (pro ? 7<<18 : 127<<20)) || (boot & (pro ? 1<<20 : 0x30)))
    throw Error('Не удалось подтвердить отсутствие Secure Boot и Flash Encryption. Мастер остановлен.');
}
async function imageFor(target,pro) {
  const manifest = await (await get('./images.json')).json();
  const data = new Uint8Array(await (await get('./'+target+'.bin')).arrayBuffer());
  if (data.length !== (pro?16:4)*MiB || data[65536] !== 233 || data[65548] !== (pro?9:0) ||
      data[65549] !== 0 || manifest[target] !== await sha(data) ||
      !/^[0-9a-f]{32}$/.test(manifest.flashMD5?.[target]))
    throw Error('Неверный размер, заголовок или контрольная сумма. Запись отменена.');
  return {manifest,data};
}

export async function readBackup(loader,size) {
  const raw = new Uint8Array(size);
  // Bound esptool-js' repeated packet concatenation for 16 MiB boards.
  const step = 256*1024;
  for (let pos=0; pos<size; pos+=step) {
    const chunk = await loader.readFlash(pos,step);
    if (chunk.length !== step) throw Error('Чтение памяти прервано. Записи не было.');
    // In 0.5.7 readFlash leaves the last 16-byte stub digest on the wire.
    // Consume it before the next command. The whole flash is checked below.
    const tail = await loader.transport.read(5000).next();
    if (tail.value?.length !== 16) throw Error('Неполный ответ платы. Записи не было.');
    raw.set(chunk,pos);
    progress(50*(pos+step)/size);
    report('Считываю память платы. '+((pos+step)/MiB).toFixed(2)+' из '+size/MiB+' МБ');
  }
  return raw;
}
async function prepare(loader, target, manifest, factory) {
  const size = factory.length;
  const raw = await readBackup(loader,size);
  report('Проверяю резервную копию и переношу панель в копию файловой системы…');
  const deviceSum = await loader.flashMd5sum(0,size);
  const res = await fetch('./prepare', {method:'POST',cache:'no-store',body:raw,
    headers:{'Content-Type':'application/octet-stream','X-FireLamp-Profile':target,'X-Flash-MD5':deviceSum}});
  if (!res.ok) throw Error(res.status === 422 ? await res.text() : 'Не удалось проверить копию. Запись отменена.');
  const plan = JSON.parse(res.headers.get('X-FireLamp-Plan'));
  const payload = new Uint8Array(await res.arrayBuffer());
  const slot = size === 16*MiB ? 0x400000 : 0x190000;
  const fs = 0x10000+2*slot;
  const invalid = () => { throw Error('Не удалось сверить план обновления. Запись отменена.'); };
  if (!plan?.backup || ![2,3].includes(plan.files?.length)) invalid();
  el('copy').textContent = 'Личная копия в домашней папке FireLamp-backups/'+plan.backup;
  const files = [];
  let cursor = 0;
  for (const {address,length,sha256,md5} of plan.files) {
    const bytes = payload.subarray(cursor,cursor+length);
    if (files.length === 0) {
      if (![0x10000,0x10000+slot].includes(address) || length !== manifest.firmware[target] ||
          length > slot || sha256 !== await sha(factory.subarray(0x10000,0x10000+length))) invalid();
    } else if (files.length === plan.files.length-1) {
      if (![0xe000,0xf000].includes(address) || length !== 32) invalid();
    } else if (address !== fs || length !== size-fs) invalid();
    if (bytes.length !== length || !/^[0-9a-f]{32}$/.test(md5) || sha256 !== await sha(bytes)) invalid();
    files.push({address,data:binary(bytes),md5});
    cursor += length;
  }
  if (cursor !== payload.length) invalid();
  return files;
}

el('connect').onclick = async () => {
  if (!el('backup').checked || active) return;
  const updating = isUpdate();
  const target = el('target').value;
  const pro = target === 'esp32S3_16MiB';
  lock(true);
  progress(0);
  el('copy').textContent = '';
  let transport,writing=false;
  try {
    const port = await navigator.serial.requestPort();
    if (updating && !(await (await get('./ready')).json()).ready)
      throw Error('Для переноса файлов установите littlefs-python. Откройте инструкцию usb/README.md и перезапустите мастер.');
    report('Проверяю комплект по SHA-256…');
    const {manifest,data} = await imageFor(target,pro);
    transport = new Transport(port);
    const loader = new ESPLoader({transport,baudrate:460800,terminal:{writeLine(){},write(){},clean(){}}});
    report('Определяю чип и объём памяти…');
    await loader.main();
    const sizeKB = await loader.getFlashSize();
    verifyChip(loader.chip.CHIP_NAME,sizeKB,pro);
    await verifyUnprotected(loader,pro);
    const board = loader.chip.CHIP_NAME+' · '+sizeKB/1024+' МБ';
    const files = updating ? await prepare(loader,target,manifest,data)
                           : [{address:0,data:binary(data),md5:manifest.flashMD5[target]}];
    const question = updating
      ? 'Личная копия сохранена. Обновить прошивку и панель с переносом настроек? При отключении питания возможна потеря данных.'
      : 'Заменить все данные на плате, включая настройки и личные файлы?';
    if (!confirm(board+' · '+target+'\n'+question)) {
      report('Отменено. Записи не было. Нажмите RESET на плате.');
      return;
    }
    const checksums = files.map(file=>file.md5);
    writing = true;
    await loader.writeFlash({
      fileArray:files,flashSize:'keep',flashMode:'keep',flashFreq:'keep',eraseAll:false,compress:true,
      calculateMD5Hash:()=>checksums.shift(),
      reportProgress:(i,n,total)=>{
        report('Идёт запись '+(i+1)+' из '+files.length+'. Не отключайте питание.');
        if (total) progress((updating?50:0)+(updating?50:100)*(i+n/total)/files.length);
      }
    });
    if (checksums.length) throw Error('Не все части прошли проверку.');
    await loader.after();
    progress(100);
    report('Передача завершена. Проверьте загрузку и откройте /pro.html. В /state ожидается версия панели '+manifest.revision+'.');
  } catch (error) {
    const hint = writing ? ' Запись прервана. Не запускайте сброс настроек. Сохраните копию и проверьте кабель.' :
      transport ? ' Записи не было. Нажмите RESET на плате.' : '';
    report(error.name === 'NotFoundError' ? 'Порт не выбран' : error.message+hint);
  } finally {
    if (transport) await transport.disconnect().catch(()=>{});
    el('backup').checked = false;
    lock(false);
  }
};
reset();
