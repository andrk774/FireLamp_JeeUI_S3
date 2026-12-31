// Test the published folder at a project Pages subpath. No physical port is opened.
// Usage: node extra/tests/pages.cjs <packaged site directory>
'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {once} = require('node:events');

const prefix = '/FireLamp_JeeUI_S3/';
const profiles = {
  PRO: ['ESP32-S3',16], CLASSIC: ['ESP32',4], LITE: ['ESP32',4],
  MINI: ['ESP8266',4], D1LITE: ['ESP8266',1], D1PRO: ['ESP8266',16],
  C3MINI: ['ESP32-C3',4], S2MINI: ['ESP32-S2',4]
};
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css',
              '.json':'application/json','.svg':'image/svg+xml','.bin':'application/octet-stream'};

function serve(root) {
  return http.createServer((req,res) => {
    const url = new URL(req.url,'http://localhost');
    const filename = path.resolve(root,url.pathname.slice(prefix.length) || 'index.html');
    if (!url.pathname.startsWith(prefix) || !filename.startsWith(root+path.sep) ||
        req.method !== 'GET' || !fs.statSync(filename,{throwIfNoEntry:false})?.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type',mime[path.extname(filename)] || 'text/plain');
    res.setHeader('Cache-Control','no-store');
    fs.createReadStream(filename).pipe(res);
  });
}

// Keep the complete UI, actual manifest and binary responses. Only the serial
// session is replaced; record the bytes that would have reached the chip.
const mock = `
export async function connect(port, progress) {
  const t = window.fixture;
  if (port !== t.port) throw Error('Wrong serial port');
  if (t.error === 'connect') throw Error('Порт занят');
  const {chip,mb} = t;
  progress(100);
  return {
    chip, mb, psramMb: chip === 'ESP32-S3' && t.error !== 'psram' ? 8 : 0,
    async backup(update) {
      if (t.error === 'backup') throw Error('Ошибка чтения');
      update(100);
      return new Uint8Array(mb*1048576).fill(0xa5);
    },
    async write(data,md5,update) {
      const record = {chip,mb,md5,bytes:data.length};
      t.writes.push(record);
      if (t.error === 'write') throw Error('Ошибка записи');
      const digest = await crypto.subtle.digest('SHA-256', data);
      record.hash = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
      update(100);
    },
    async close() { t.closed++; }
  };
}`;

async function exercise(browser,base,root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root,'images.json'),'utf8'));
  const page = await browser.newPage({serviceWorkers:'block',acceptDownloads:true});
  page.setDefaultTimeout(12000);
  const unexpected = [], fetched = [];
  let corrupt = false, virtual = false, badCatalog = false;
  page.on('pageerror',error=>unexpected.push(error.message));
  await page.route('**/*',route=>{
    const request = route.request();
    const url = request.url();
    if (!url.startsWith(base) || request.method() !== 'GET') {
      unexpected.push(request.method()+' '+url);
      return route.abort();
    }
    const name = new URL(url).pathname.slice(prefix.length);
    if (name.endsWith('.bin')) fetched.push(name);
    if (badCatalog && name==='images.json') {
      const incorrect = structuredClone(manifest);
      incorrect.images[0].file='https://invalid.example/other.bin';
      return route.fulfill({json:incorrect});
    }
    if (virtual && name==='flasher.js') return route.fulfill({contentType:'text/javascript',body:mock});
    if (corrupt && name===manifest.images.find(image=>image.id==='MINI').file) {
      const body = fs.readFileSync(path.join(root,name));
      body[body.length-1] ^= 1;
      return route.fulfill({contentType:mime['.bin'],body});
    }
    return route.continue();
  });
  await page.addInitScript(()=>{
    const fixture = window.fixture = {writes:[],closed:0};
    const serial = new EventTarget();
    serial.requestPort = async()=>{
      if (fixture.error==='cancel') throw new DOMException('Порт не выбран','NotFoundError');
      fixture.port = new EventTarget();
      fixture.port.getInfo = ()=>({usbVendorId:0x1a86});
      fixture.port.close = async()=>{};
      return fixture.port;
    };
    if (location.search==='?unsupported') delete Navigator.prototype.serial;
    else Object.defineProperty(navigator,'serial',{value:serial});
  });
  const status = ()=>page.evaluate(()=>document.getElementById('status')?.textContent);
  const noWrite = async()=>assert.equal(await page.evaluate(()=>window.fixture.writes.length),0);
  const fits = async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),
                                    'Installer overflows at '+page.viewportSize().width);
  const ready = ()=>page.waitForSelector('#connect:enabled');
  async function attach(chip,mb,error='') {
    await ready();
    await page.evaluate(d=>Object.assign(window.fixture,d),{chip,mb,error});
    await page.click('#connect');
  }
  async function select(id,width=390) {
    await page.setViewportSize({width,height:820});
    await page.goto(base);
    await fits();
    fetched.length = 0;
    await attach(...profiles[id]);
    const radios = page.locator('#profiles input[type=radio]:enabled');
    await page.waitForSelector('#profiles input:checked',{state:'attached'});
    assert.deepEqual((await radios.evaluateAll(list=>list.map(r=>r.value))).sort(),
                     ['LITE','CLASSIC'].includes(id)?['CLASSIC','LITE']:[id]);
    if (id==='CLASSIC') {
      assert(await page.isChecked('#profiles input[value=LITE]'));
      await page.check('#consent'); // Changing profiles must revoke consent.
      await page.locator('#profiles label:has(input[value=CLASSIC])').click();
    }
    assert(await page.isChecked('#profiles input[value='+id+']'));
    assert(!await page.isChecked('#consent'));
    assert(await page.isDisabled('#install'));
    assert.deepEqual(fetched,[]);
    await fits();
    await noWrite();
  }
  const confirm = async()=>{
    await page.check('#consent');
    await page.click('#install');
    await page.waitForSelector('#confirm[open]');
    await noWrite();
    await fits();
  };

  try {
    await page.setViewportSize({width:320,height:820});
    await page.goto(base+'?unsupported');
    await fits();
    assert(await page.isDisabled('#connect'));
    // Load the shipped ES module, CSP and local dependencies before substituting
    // the fake transport. Do not ask for any ports during this smoke test.
    assert(await page.evaluate(async()=>{
      const {connect} = await import('./flasher.js');
      return typeof connect==='function' && !!window.SparkMD5?.ArrayBuffer?.hash &&
             !navigator.serial && document.querySelectorAll('img').length &&
             [...document.images].every(image=>image.complete && image.naturalWidth>0);
    }));
    assert(await page.isVisible('#helpLink'));
    virtual=true;
    badCatalog=true;
    await page.goto(base);
    await page.waitForSelector('#feedback');
    assert(await page.isDisabled('#connect'));
    await noWrite();
    badCatalog=false;
    await page.goto(base);
    for (const device of [['ESP32',4,'cancel'],['ESP32',4,'connect'],['ESP32-C6',4],['ESP8266',2],['ESP32-S3',16,'psram']]) {
      await attach(...device);
      await ready();
      assert(!await page.isVisible('#install') || await page.isDisabled('#install'));
      await noWrite();
    }
    await select('MINI');
    await page.click('#disconnect');
    await attach('ESP32-C3',4);
    await page.waitForSelector('#profiles input[value=C3MINI]:checked',{state:'attached'});
    assert.equal(await page.locator('#profiles input[value=MINI]:enabled').count(),0);
    await confirm();
    await page.evaluate(()=>{
      const event = new Event('disconnect');
      Object.defineProperty(event,'port',{value:window.fixture.port});
      navigator.serial.dispatchEvent(event);
    });
    await ready();
    assert(!await page.isVisible('#confirm'));
    await noWrite();

    corrupt=true;
    await select('MINI');
    await page.check('#consent');
    await page.click('#install');
    await ready();
    assert.match(await status(),/SHA-256/);
    assert(!await page.isVisible('#confirm'));
    await noWrite();
    corrupt=false;

    await select('MINI');
    await page.evaluate(()=>window.fixture.error='backup');
    await page.click('#backup');
    await ready();
    assert.match(await status(),/Ошибка чтения/);
    await noWrite();

    await select('MINI');
    await confirm();
    await page.evaluate(()=>window.fixture.error='write');
    await page.click('#write');
    await ready();
    assert(!await page.isVisible('#success'));
    assert.match(await status(),/Ошибка записи/);

    await select('D1LITE');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#backup')]);
    assert((await fs.promises.readFile(await download.path())).equals(Buffer.alloc(1048576,0xa5)));
    await download.delete();
    await confirm();
    assert.match(await page.textContent('#warning'),/копия сохранена/i);
    await page.click('#cancel');
    await noWrite();

    for (const [index,id] of Object.keys(profiles).entries()) {
      await select(id,[320,390,1280][index%3]);
      await confirm();
      if (id==='PRO') {
        await page.click('#cancel');
        await noWrite();
        await confirm();
      }
      await page.click('#write');
      await page.waitForSelector('#success');
      const image = manifest.images.find(item=>item.id===id);
      const [chip,mb] = profiles[id];
      assert.deepEqual([...new Set(fetched)],[image.file]);
      assert.deepEqual(await page.evaluate(()=>window.fixture.writes),
                       [{chip,mb,md5:image.md5,bytes:image.size,hash:image.sha256}]);
      await fits();
      assert.equal(await page.evaluate(()=>window.fixture.closed),1);
      await page.click('#again');
      await ready();
      console.log('Pages',id,chip,mb,'MiB passed');
    }
    assert.deepEqual(unexpected,[]);
  } catch(error) {
    console.error('Installer state:',await status().catch(()=>''),unexpected);
    throw error;
  }
}

async function main() {
  if (!process.argv[2]) throw Error('Provide the packaged Pages directory');
  const root = path.resolve(process.argv[2]);
  const server = serve(root);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    await exercise(browser,'http://127.0.0.1:'+server.address().port+prefix,root);
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
