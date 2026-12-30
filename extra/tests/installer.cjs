// Run against the release's local esptool-js 0.5.7 bundle. No physical ports or HTTP servers.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '../..');
const usb = path.join(root, 'extra/usb');
const origin = 'http://127.0.0.1:8791';
const targets = ['esp32S3_16MiB','esp32','esp32_lite'];
const bundle = process.env.ESPTOOL_BUNDLE ||
  [path.join(usb,'bundle.js'),path.join(root,'node_modules/esptool-js/bundle.js'),
   path.join(root,'../serial/node_modules/esptool-js/bundle.js'),path.join(root,'../out500/usb/bundle.js')]
    .find(p=>fs.existsSync(p));
assert.ok(bundle,'Set ESPTOOL_BUNDLE to a local esptool-js 0.5.7 bundle.js');

// Exercise start.py with in-memory HTTP requests and a temporary tree of tiny fixtures.
const csp = execFileSync(process.env.PYTHON || 'python3',['-B','-c',String.raw`
import sys, io, tempfile
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import start
class Socket:
    def settimeout(self, timeout): pass
    def __init__(self, data):
        self.data=io.BytesIO(data)
        self.reply=io.BytesIO()
    def makefile(self, *args):
        return self.data
    def sendall(self, chunk):
        self.reply.write(chunk)
class Handler(start.Handler):
    def log_message(self, *args): pass
def request(path, host="127.0.0.1:8791", method="GET", status=200):
    raw=f"{method} {path} HTTP/1.1\r\nHost: {host}\r\n\r\n"
    fake=Socket(raw.encode("ascii"))
    Handler(fake, ("127.0.0.1", 8080), None)
    head,body=fake.reply.getvalue().split(b"\r\n\r\n",1)
    assert int(head.split()[1])==status,(path,head)
    if status!=200: return
    values=dict(line.split(": ",1) for line in head.decode().splitlines()[1:])
    assert int(values["Content-Length"])==len(body)
    assert values.get("Cache-Control")=="no-store"
    assert "frame-ancestors 'none'" in values["Content-Security-Policy"]
    return values,body
with tempfile.TemporaryDirectory() as folder:
    start.ROOT=Path(folder)/'usb'
    start.ROOT.mkdir()
    for route in ["/", "/usb.js","/bundle.js","/images.json"]:
        (start.ROOT/start.FILES[route]).write_bytes(b"fixture")
    print(request("/")[0]["Content-Security-Policy"])
    assert request("/usb.js")[0]["Content-Type"]=="application/javascript"
    assert request("/bundle.js")[0]["Content-Type"]=="application/javascript"
    assert request("/images.json")[0]["Content-Type"]=="application/json"
    for target in ["esp32S3_16MiB","esp32","esp32_lite"]:
        url="/"+target+".bin"
        request(url,status=404)
        image=Path(folder)/target/"factory.bin"
        image.parent.mkdir()
        image.write_bytes(target.encode())
        assert request(url)[1].decode()==target
    request("/",host="localhost:8791",status=404)
    request("/",method="POST",status=404)
    request("/prepare",method="POST",status=403)
    assert request("/ready")[0]["Content-Type"]=="application/json"
    for bad in ["/start.py","/../","/usb.js?1","/images.json/","/ESP32.bin"]:
        request(bad,status=404)
`,usb],{encoding:'utf8'}).trim();

if(process.env.USB_RELEASE){
 const base=path.resolve(process.env.USB_RELEASE);
 for(const name of ['index.html','usb.js','start.py','preserve.py','README.md'])assert.deepEqual(fs.readFileSync(path.join(base,'usb',name)),fs.readFileSync(path.join(usb,name)));
 assert.deepEqual(fs.readFileSync(path.join(base,'usb/bundle.js')),fs.readFileSync(bundle));
 const manifest=JSON.parse(fs.readFileSync(path.join(base,'usb/images.json'),'utf8'));
 for(const target of targets){
   const data=fs.readFileSync(path.join(base,target,'factory.bin'));
   assert.equal(createHash('sha256').update(data).digest('hex'),manifest[target]);
   assert.equal(createHash('md5').update(data).digest('hex'),manifest.flashMD5[target]);
   assert.equal(data.length,(target===targets[0]?16:4)*1048576);
   assert.equal(data[65536],233);
   assert.equal(data.readUInt16LE(65548),target===targets[0]?9:0);
 }
 console.log('USB package matches source, SHA-256, lengths and target IDs');
}

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
   const p=await browser.newPage({viewport:{width:320,height:900},serviceWorkers:'block'});
   p.setDefaultTimeout(5500);
   const errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',async dialog=>{errors.push('Unmocked dialog');await dialog.dismiss()});
   await p.route('**/*',r=>{
     const url=new URL(r.request().url());
     const files={'/':path.join(usb,'index.html'),'/usb.js':path.join(usb,'usb.js'),'/bundle.js':bundle};
     if(url.origin!==origin||!Object.hasOwn(files,url.pathname)){
       errors.push('Unexpected HTTP request');return r.abort()
     }
     return r.fulfill({path:files[url.pathname],contentType:url.pathname==='/'?'text/html; charset=utf-8':'application/javascript',
       headers:{'Content-Security-Policy':csp,'Cache-Control':'no-store'}});
   });
   await p.addInitScript(()=>{
     const mock=window.mock={events:[],fail:'',enabled:false};
     const event=s=>mock.events.push(s);
     const serial={requestPort:async()=>{
       event('request');
       if(mock.fail==='cancelPort')throw new DOMException('cancel','NotFoundError');
       if(mock.fail==='hold')await new Promise(resolve=>{mock.resume=resolve});
       return {getInfo:()=>({usbVendorId:1,usbProductId:2}),close:async()=>event('close')};
     }};
     // Never delegate any serial request to the native browser implementation.
     Object.defineProperty(navigator,'serial',{get:()=>mock.enabled?serial:undefined});
     window.confirm=message=>{event('confirm');mock.message=message;return mock.fail!=='cancelWrite'};
     window.fetch=async(url,opts)=>{
       if(opts.cache!=='no-store')throw Error('Incorrect cache policy');
       const name=new URL(url,location.href).pathname;
       const target=document.getElementById('target').value;
       const pro=target==='esp32S3_16MiB';
       if(name==='/images.json'){
         event('manifest');
         if(mock.fail==='missing')return new Response(null,{status:404});
         const data=mock.bytes=new Uint8Array((pro?16:4)*1048576-(mock.fail==='length'?1:0));
         data[65536]=mock.fail==='header'?0:233;
         data[65548]=mock.fail==='headerChip'?5:pro?9:0;
         data[data.length-1]=254;
         // WebCrypto real digest, then one-bit mutation for the negative case.
         const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
         if(mock.fail==='sha')data[42]^=1;
         return Response.json({[target]:hash,revision:12,flashMD5:{[target]:'a'.repeat(32)},firmware:{[target]:1024}});
       }
       if(name==='/'+target+'.bin'){event('image');return new Response(mock.bytes)}
       throw Error('Unexpected URL')
     };
   });
   await p.goto(origin+'/');
   await p.waitForFunction(()=>document.getElementById('info').textContent.includes('недоступен'));
   assert.ok(await p.isChecked('#update'));
   await p.check('#fresh');
   await p.check('#backup');
   assert.ok(await p.isDisabled('#connect'));
   const wide=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   assert.equal(wide,0,'Installer overflow at 320px');
   await p.evaluate(async()=>{
     // Import the actual ES module. Replace the serial-facing calls only.
     const {ESPLoader}=await import('./bundle.js');
     const proto=ESPLoader.prototype;
     for(const method of ['main','writeFlash','after','readFlashId','getFlashSize']){
       if(typeof proto[method]!=='function')throw Error('Missing '+method)
     }
     // Real 0.5.7 readFlash on a virtual stub. Check the last sector on S3
     // and that no terminal MD5 packets leak into the next command.
     const {readBackup}=await import('./usb.js');
     let index=0,packets=0,tailPending=false;
     const loader=Object.create(proto);
     loader.transport={
       async *read(){
         if(packets>0){packets--;yield new Uint8Array(4096).fill(index);return}
         if(!tailPending)throw Error('Unexpected read');
         tailPending=false;
         yield new Uint8Array(16);
       },
       async write(data){
         if(new DataView(data.buffer).getUint32(0,true)!==(64-packets)*4096)throw Error('Bad read ACK');
       }
     };
     loader.checkCommand=async (name,code,data)=>{
       const request=new DataView(data.buffer,data.byteOffset);
       if(tailPending||packets||request.getUint32(0,true)!==index*262144||
          request.getUint32(4,true)!==262144||request.getUint32(8,true)!==4096)throw Error('Bad read command');
       index++;
       tailPending=true;
       packets=64;
       return 0;
     };
     const snapshot=await readBackup(loader,16777216);
     if(index!==64||snapshot[0]!==1||snapshot[0xffffff]!==64||tailPending)throw Error('Bad 16 MiB read');
     mock.enabled=true;
     proto.main=async function(){
       mock.events.push('identify');
       if(mock.fail==='identify')throw Error('Не удалось открыть порт');
       this.chip={CHIP_NAME:mock.fail==='chip'?'ESP32-C3':mock.pro?'ESP32-S3':'ESP32'};
     };
     // Keep getFlashSize from esptool-js, exercise its actual JEDEC-to-KiB mapping.
     proto.readFlashId=async()=>{mock.events.push('capacity');return (mock.fail==='unknown'?0:mock.fail==='size'?0x17:mock.pro?0x18:0x16)<<16};
     proto.readReg=async address=>mock.fail==='protected' ? 0xffffffff : 0;
     proto.writeFlash=async options=>{
       mock.events.push('write');
       if(mock.fail==='write')throw Error('Ошибка записи');
       if(options.calculateMD5Hash()!=='a'.repeat(32))throw Error('missing checksum');
       const file=options.fileArray[0];
       mock.write=[file.address,file.data.length,file.data.charCodeAt(65536),file.data.charCodeAt(file.data.length-1),
                   options.fileArray.length,options.eraseAll,options.compress,options.flashSize];
       options.reportProgress(0,1,2);mock.mid=document.getElementById('progress').value;
       options.reportProgress(0,2,2)
     };
     proto.after=async()=>mock.events.push('reset');
   });
   await p.selectOption('#target','esp32_lite');
   assert.ok(!await p.isChecked('#backup')&&await p.isDisabled('#connect'));
   async function run(fail,result,target='esp32_lite'){
     await p.selectOption('#target',target);
     await p.evaluate(([fail,pro])=>Object.assign(mock,{events:[],fail,pro,write:null,bytes:null,message:null}),[fail,target===targets[0]]);
     await p.check('#backup');await p.click('#connect');
     if(fail==='hold'){
       assert.ok(await p.isDisabled('#backup')&&await p.isDisabled('#connect')&&await p.isDisabled('#target'));
       await p.evaluate(()=>{document.getElementById('connect').click();mock.fail='cancelWrite';mock.resume()})
     }
     await p.waitForFunction(()=>!document.getElementById('backup').disabled);
     const captured=await p.evaluate(()=>({events:mock.events,write:mock.write,mid:mock.mid,message:mock.message}));
     assert.match(await p.textContent('#info'),result,fail||target);
     assert.ok(!await p.isChecked('#backup')&&await p.isDisabled('#connect'));
     assert.equal(captured.events.filter(v=>v==='request').length,1);
     if(!['','write'].includes(fail)){
       assert.ok(!captured.events.includes('write')&&!captured.events.includes('reset'));
       assert.equal(await p.locator('#progress').evaluate(el=>el.value),0);
     }
     return captured
   }
   assert.deepEqual((await run('cancelPort',/Порт не выбран/)).events,['request']);
   assert.deepEqual((await run('missing',/отсутствует/)).events,['request','manifest']);
   for(const failure of ['sha','length','header','headerChip']){
     const r=await run(failure,/контрольная сумма/);
     assert.deepEqual(r.events,['request','manifest','image']);
   }
   for(const failure of ['chip','size','unknown']){
     const r=await run(failure,/Профиль не совпадает/);
     assert.deepEqual(r.events,['request','manifest','image','identify','capacity','close']);
   }
   assert.deepEqual((await run('identify',/открыть порт/)).events.slice(-2),['identify','close']);
   await run('protected',/Secure Boot/);
   await run('hold',/Отменено/);
   const stop=await run('cancelWrite',/Отменено/);
   assert.deepEqual(stop.events.slice(-2),['confirm','close']);
   assert.deepEqual((await run('write',/Ошибка записи/)).events.slice(-2),['write','close']);
   for(const target of targets){
     const success=await run('',/Передача завершена/,target);
     assert.deepEqual(success.events,['request','manifest','image','identify','capacity','confirm','write','reset','close']);
     assert.deepEqual(success.write,[0,(target===targets[0]?16:4)*1048576,233,254,1,false,true,'keep']);
     assert.equal(success.mid,50);assert.equal(await p.locator('#progress').evaluate(el=>el.value),100);
   }
   assert.deepEqual(errors,[]);
   console.log('Installer mock passed: local routes, CSP, missing port, cancellation, chip, capacity, header, digest, progress, cleanup, all targets');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
