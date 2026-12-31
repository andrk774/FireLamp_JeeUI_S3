// node extra/tests/pages_flasher.cjs <packaged site directory>
// Use the distributed ES modules, device detection, compression and verification.
// Only bootloader and serial I/O are simulated. No physical USB port is opened.
'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {inflateSync} = require('node:zlib');
const root = path.resolve(process.argv[2]);
const load = name => fs.readFileSync(path.join(root, name));
const moduleURL = src => 'data:text/javascript;base64,' + Buffer.from(src).toString('base64');
const digest = data => createHash('md5').update(data).digest();
const magic = {'ESP32':0x00f01d83,'ESP32-S3':9,'ESP32-S2':0x7c6,'ESP32-C3':0x6921506f,'ESP8266':0xfff0c101};
const MiB = 1048576;

function board({chip,mb}, options = {}) {
  return {
    chip, mb, reset:false, closed:false, writes:0, params:null, registers:[], ...options,
    getInfo:() => ({}),
    async setSignals(signals) {
      if (signals.requestToSend === true) this.held = true;
      if (signals.requestToSend === false && this.held) this.reset = true;
    },
    async open() {
      this.readable = new ReadableStream();
      this.writable = new WritableStream();
    },
    async close() {
      assert.ok(!this.readable.locked && !this.writable.locked);
      this.closed = true;
    }
  };
}

function hardware(proto) {
  proto._connectAttempt = async () => 'success';
  proto.main = async function() {
    const b = this.fixture = this.transport.device;
    assert.equal(this.transport.hexConvert(Uint8Array.of(0x41)), '');
    this.transport.trace('test packet');
    assert.equal(this.transport.traceLog, '');
    await this.detectChip();
    this.IS_STUB = true;
    this.transport.read = async function* () {
      assert.ok(b.trailer);
      const trailer = b.trailer;
      b.trailer = null;
      yield b.badTrailer ? new Uint8Array(16) : trailer;
    };
  };
  proto.readReg = async function(addr) {
    if (addr === this.CHIP_DETECT_MAGIC_REG_ADDR) return magic[this.fixture.chip];
    if (addr === this.chip.SPI_REG_BASE + this.chip.SPI_W0_OFFS) {
      // ESP8266 has a shared data length register, unlike ESP32.
      if (this.fixture.chip === 'ESP8266')
        assert.ok(this.fixture.registers.some(([addr,v]) => addr === 0x60000220 && v === (23 << 8)));
      return (Math.log2(this.fixture.mb * MiB) << 16) | 0x40ef;
    }
    return 0;
  };
  proto.writeReg = async function(addr,val) { this.fixture.registers.push([addr,val]); };
  proto.command = async function(op, packet) {
    const b = this.fixture;
    const args = new Uint32Array(packet.buffer);
    if (op === 0x0b) {
      assert.deepEqual([...args],[0,b.mb*MiB,65536,4096,256,65535]);
      b.params = true;
      return [0,[0,0]];
    }
    assert.equal(op,0x0a);
    return [b.efuses?.[args[0]] ?? (args[0] === 0x60007054 ? 8 : 0),[b.error ? 1 : 0,0]];
  };
  proto.readFlash = async function(pos,size) {
    const b = this.fixture;
    assert.ok(!b.trailer && b.params);
    const bytes = b.raw.subarray(pos,pos+size);
    b.trailer = digest(bytes);
    return bytes;
  };
  proto.flashDeflBegin = async function(size,length,address) {
    assert.equal(address,0);
    assert.ok(this.fixture.params);
    this.fixture.writes++;
    this.fixture.blocks = [];
    return Math.ceil(length/this.FLASH_WRITE_SIZE);
  };
  proto.flashDeflBlock = async function(bytes,seq) {
    assert.equal(seq,this.fixture.blocks.length);
    this.fixture.blocks.push(bytes);
  };
  proto.flashMd5sum = async function(addr,size) {
    const b = this.fixture;
    assert.equal(addr,0);
    if (b.blocks) b.raw = inflateSync(Buffer.concat(b.blocks));
    assert.equal(size,b.raw.length);
    return b.badDigest ? '0'.repeat(32) : digest(b.raw).toString('hex');
  };
  proto.flashBegin = async (size,offset) => assert.deepEqual([size,offset],[0,0]);
  proto.flashDeflFinish = async () => {};
}

async function main() {
  globalThis.SparkMD5 = require(path.join(root,'spark-md5.min.js'));
  const bundle = moduleURL(load('bundle.js'));
  const {ESPLoader} = await import(bundle);
  hardware(ESPLoader.prototype);
  const {connect} = await import(moduleURL(load('flasher.js').toString().replace('./bundle.js',bundle)));
  const {images} = JSON.parse(load('images.json'));
  assert.equal(images.length,8);
  const find = id => images.find(item=>item.id===id);
  for (const image of images) {
    const b = board(image);
    const device = await connect(b);
    assert.deepEqual([device.chip,device.mb],[image.chip,image.mb]);
    if (image.id === 'PRO') assert.equal(device.psramMb,8);
    const data = load(image.file);
    if (['PRO','D1LITE'].includes(image.id)) {
      b.raw = Buffer.alloc(b.mb*MiB,0x5a);
      const saved = await device.backup();
      assert.ok(b.raw.equals(saved));
    }
    const progress = [];
    await device.write(data,image.md5,p=>progress.push(p));
    assert.equal(progress.at(-1),100);
    assert.ok(data.equals(b.raw) && b.reset && b.writes === 1);
    await assert.rejects(device.write(data,image.md5));
    await device.close();
    assert.ok(b.closed);
  }
  for (const b of [
    board(find('PRO'),{efuses:{0x60007054:16}}), board(find('PRO'),{efuses:{0x60007058:1<<19}}),
    board(find('LITE'),{efuses:{0x3ff5a018:0x10}}), board(find('S2MINI'),{efuses:{0x3f41a034:1<<18}}),
    board(find('C3MINI'),{efuses:{0x60008838:1<<20}}),board(find('PRO'),{error:true}),
    board(find('MINI'),{mb:8})
  ]) {
    await assert.rejects(connect(b));
    assert.ok(b.closed && !b.writes);
  }
  const target = find('D1LITE');
  for (const fault of ['badDigest','badTrailer']) {
    const b = board(target,{raw:Buffer.alloc(MiB), [fault]:true});
    const device = await connect(b);
    await assert.rejects(device.backup(), /сумм|чтении/);
    await device.close();
    assert.ok(!b.writes);
  }
  for (const fault of ['wrongImage','wrongHash','badDigest']) {
    const b = board(target,{[fault]:true});
    const device = await connect(b);
    const image = b.wrongImage ? find('MINI') : target;
    await assert.rejects(device.write(load(image.file), b.wrongHash?'0'.repeat(32):image.md5));
    await device.close();
    assert.ok(!b.reset && b.writes === Number(!!b.badDigest));
  }
  console.log('Web Serial: 8 packaged images verified, backup checks, PSRAM, security, mismatch and cleanup passed.');
}
main().catch(e=>{console.error(e.message, e.stack?.split('\n').slice(1,4).map(s=>s.slice(0,120)));process.exitCode=1;});
