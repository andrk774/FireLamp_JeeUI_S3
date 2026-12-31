// Web Serial adapter for the pinned esptool-js 0.5.7 browser bundle.
import {ESPLoader, Transport} from './bundle.js';

const MiB = 1024 * 1024;
const noop = () => {};
const chips = new Map([
  ['ESP32',    {id:0, boot:0x1000, sizes:[4],  efuse:0x3ff5a000}],
  ['ESP32-S2', {id:2, boot:0x1000, sizes:[4],  efuse:0x3f41a000}],
  ['ESP32-C3', {id:5, boot:0,      sizes:[4],  efuse:0x60008800}],
  ['ESP32-S3', {id:9, boot:0,      sizes:[16], efuse:0x60007000}],
  ['ESP8266',  {sizes:[1, 4, 16]}] // ESP8285 uses the same ROM.
]);

// 0.5.7 waits for unlocked streams on every baud change. Always release our
// locks, even when cancel() or a serial write failed after a cable disconnect.
class SerialTransport extends Transport {
  // 0.5.7 also formats and traces incoming packets when tracing is off.
  // Never expose backup bytes to the console or keep them in a trace log.
  trace() {}
  hexConvert() { return ''; }
  // The upstream error path waits for reader.closed before cancelling it.
  // An unsupported command must fail immediately, even on a live port.
  async flushInput() {
    this.buffer = new Uint8Array(0);
  }
  async disconnect() {
    if (this.reader) {
      await this.reader.cancel().catch(noop);
      this.reader.releaseLock();
      this.reader = undefined;
    }
    this.buffer = new Uint8Array(0);
    await super.disconnect();
  }
  async write(data) {
    const writer = this.device.writable?.getWriter();
    if (!writer) throw Error('Нет связи с платой.');
    try { await writer.write(this.slipWriter(data)); }
    finally { writer.releaseLock(); }
  }
}

// Avoid millions of one-character string concatenations inside writeFlash
// when converting the 16 MiB factory image and its compressed payload.
class BrowserLoader extends ESPLoader {
  ui8ToBstr(bytes) {
    let binary = '';
    for (let i=0; i<bytes.length; i+=16384)
      binary += String.fromCharCode(...bytes.subarray(i,i+16384));
    return binary;
  }
}

// Use the documented stub command status for read-only protection checks and
// SPI_SET_PARAMS. ESPLoader.readReg() alone discards the two status bytes.
async function command(loader, op, ...args) {
  const packet = new DataView(new ArrayBuffer(4 * args.length));
  args.forEach((v,i) => packet.setUint32(4*i,v,true));
  const [value, status] = await loader.command(op, new Uint8Array(packet.buffer));
  if (!Number.isInteger(value) || status?.length !== 2 || status[0] || status[1])
    throw Error('Не удалось проверить параметры платы. Запись запрещена.');
  return value;
}

async function checkBoard(loader, chip, target) {
  if (!target.efuse) return;
  // Register offsets and masks follow Espressif esptool 5.2 targets.
  const read = offset => command(loader, 0x0a, target.efuse + offset);
  const classic = chip === 'ESP32';
  const crypt = await read(classic ? 0 : 0x34);
  const boot = await read(classic ? 0x18 : 0x38);
  if ((crypt & (classic ? 127 << 20 : 7 << 18)) || (boot & (classic ? 0x30 : 1 << 20)))
    throw Error('Обнаружены настройки Secure Boot или Flash Encryption. Установка остановлена.');
  if (chip === 'ESP32-S3') {
    // Read all three bits of the embedded RAM capacity field.
    const code = ((await read(0x54) >>> 3) & 3) | (((await read(0x58) >>> 19) & 1) << 2);
    if (code !== 1) throw Error('Для Pro требуется ESP32-S3 N16R8. Не подтверждены 8 МБ встроенной PSRAM.');
  }
}

function checkImage(bytes, chip, mb) {
  const invalid = () => { throw Error('Размер или заголовок образа не соответствует плате.'); };
  if (!(bytes instanceof Uint8Array)) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (chip === 'ESP8266') {
    // Only write the Arduino eboot + application, preserving the flash tail.
    if (bytes.length < 0x1018 || bytes.length % 16 || bytes.length > (mb === 1 ? 0xeb000 : MiB) ||
        view.getUint32(0x1010, true) !== bytes.length) invalid();
    for (const start of [0, 0x1000]) {
      if (bytes[start] !== 0xe9 || bytes[start+2] !== (mb === 1 ? 3 : 2) ||
          (bytes[start+3] >> 4) !== ({1:2, 4:4, 16:9})[mb]) invalid();
    }
  } else {
    const {id, boot} = chips.get(chip);
    if (bytes.length !== mb * MiB) invalid();
    for (const start of [boot, 0x10000]) {
      if (bytes[start] !== 0xe9 || (bytes[start+3] >> 4) !== (mb === 16 ? 4 : 2) ||
          view.getUint16(start+12, true) !== id) invalid();
    }
  }
}

// MD5 here is the hardware stub's protocol checksum. The page authenticates
// the selected build separately against its SHA-256 digest before write().
function md5(bytes) {
  const raw = bytes.byteOffset || bytes.length !== bytes.buffer.byteLength
    ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) : bytes.buffer;
  return globalThis.SparkMD5.ArrayBuffer.hash(raw);
}

async function backup(loader, size, progress) {
  const raw = new Uint8Array(size);
  const step = 256 * 1024; // Keep 0.5.7's repeated packet concatenations bounded.
  for (let pos=0; pos<size; pos+=step) {
    const chunk = await loader.readFlash(pos,step);
    if (chunk?.length !== step) throw Error('Не удалось прочитать память целиком.');
    // readFlash leaves the stub's final 16-byte digest on the serial stream.
    const {value} = await loader.transport.read(5000).next();
    if (value?.length !== 16 || loader.toHex(value) !== md5(chunk))
      throw Error('Ошибка при чтении памяти. Проверьте USB-кабель.');
    raw.set(chunk,pos);
    progress(95*(pos+step)/size,'Чтение памяти платы');
  }
  progress(96,'Проверка резервной копии');
  if (await loader.flashMd5sum(0,size) !== md5(raw))
    throw Error('Контрольная сумма резервной копии не совпала.');
  progress(100,'Копия проверена');
  return raw;
}

async function flash(loader, bytes, expected, progress) {
  if (!/^[0-9a-f]{32}$/.test(expected) || md5(bytes) !== expected)
    throw Error('Контрольная сумма образа не совпала. Запись отменена.');
  progress(0,'Подготовка образа');
  let checking = false;
  await loader.writeFlash({
    fileArray:[{address:0, data:loader.ui8ToBstr(bytes)}],
    eraseAll:false, compress:true, flashMode:'keep', flashSize:'keep', flashFreq:'keep',
    // writeFlash compares the supplied checksum to flashMd5sum *before* reset.
    calculateMD5Hash() { checking = true; return expected; },
    reportProgress(_index, sent, total) {
      if (total) progress(95*sent/total, sent === total ? 'Проверка записи' : 'Запись прошивки');
    }
  });
  if (!checking) throw Error('Не удалось подтвердить запись прошивки.');
  // 0.5.7 hard_reset only releases RTS. Hold EN low with GPIO0 high first.
  await loader.transport.setDTR(false);
  await loader.transport.setRTS(true);
  await loader.after('hard_reset');
  progress(100,'Прошивка записана и проверена');
}

export async function connect(port, onProgress = noop) {
  if (!globalThis.SparkMD5?.ArrayBuffer?.hash)
    throw Error('Не загрузился модуль проверки данных. Обновите страницу.');
  const transport = new SerialTransport(port);
  try {
    const loader = new BrowserLoader({
      transport, baudrate:460800, serialOptions:{bufferSize:65536},
      terminal:{writeLine:noop, write:noop, clean:noop}
    });
    onProgress(5,'Подключение к загрузчику');
    await loader.main();
    if (!loader.IS_STUB) throw Error('Перезапустите плату кнопкой RESET и подключитесь заново.');
    const chip = loader.chip.CHIP_NAME;
    const target = chips.get(chip);
    if (!target) throw Error('Эта модель чипа не поддерживается.');
    onProgress(60,'Проверка памяти и защиты');
    await checkBoard(loader,chip,target);
    if (chip === 'ESP8266') {
      // 0.5.7 sets these absent registers to 0. Use its SPI_USR1 branch
      // for the ESP8266/8285 JEDEC read, as Espressif's Python driver does.
      loader.chip.SPI_MOSI_DLEN_OFFS = loader.chip.SPI_MISO_DLEN_OFFS = null;
    }
    const mb = (await loader.getFlashSize()) / 1024;
    if (!target.sizes.includes(mb)) throw Error('Объём флеш-памяти неизвестен или не поддерживается.');
    // Tell the RAM stub the actual capacity before accessing the upper sectors.
    await command(loader,0x0b,0,mb*MiB,65536,4096,256,0xffff);
    onProgress(100,'Плата определена');

    let busy, closing, finished = false;
    const run = async task => {
      if (busy || closing || finished) throw Error('Сеанс занят или завершён.');
      busy = Promise.resolve().then(task);
      try { return await busy; }
      catch (error) { finished = true; throw error; }
      finally { busy = null; }
    };
    return {
      chip, mb, psramMb:chip === 'ESP32-S3' ? 8 : undefined,
      backup: (progress = noop) => run(() => backup(loader,mb*MiB,progress)),
      write: (bytes, expected, progress = noop) => run(async () => {
        finished = true;
        checkImage(bytes,chip,mb);
        await flash(loader,bytes,expected,progress);
      }),
      close() {
        closing ??= Promise.resolve(busy).catch(noop).then(() => transport.disconnect());
        return closing;
      }
    };
  } catch (error) {
    await transport.disconnect().catch(noop);
    throw error;
  }
}
