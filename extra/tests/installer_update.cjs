// A real loopback server, packaged UI, and synthetic ESP32 Lite. No physical serial access.
'use strict';
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {once}=require('node:events');
const path=require('node:path');
const assert=require('node:assert/strict');
const readline=require('node:readline');

async function main(){
  if(!process.env.USB_RELEASE)throw Error('Define USB_RELEASE as the unpacked firmware directory');
  const server=spawn(process.env.PYTHON||'python3',['-B','-c',String.raw`
from pathlib import Path
import start, preserve, tempfile, sys, threading, http.server
with tempfile.TemporaryDirectory() as work:
    start.BACKUPS=Path(work)/'copies'
    board=bytearray((start.ROOT.parent/'esp32_lite/factory.bin').read_bytes())
    fs=preserve.mount(board[0x330000:])
    with fs.open('/pro.html','wb') as stream:
        stream.write(b'older page')
    fs.unmount()
    board[0x330000:]=fs.context.buffer
    sample=Path(work)/'fixture.bin'
    sample.write_bytes(board)
    start.FILES['/fixture.bin']=sample
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),start.Handler) as httpd:
        start.HOST='127.0.0.1:'+str(httpd.server_port)
        print('http://'+start.HOST,flush=True)
        threading.Thread(target=httpd.serve_forever,daemon=True).start()
        sys.stdin.read()
        httpd.shutdown()
`],{cwd:path.resolve(process.env.USB_RELEASE,'usb'),stdio:['pipe','pipe','inherit']});
  let browser;
  try{
    const lines=readline.createInterface({input:server.stdout});
    const origin=await Promise.race([once(lines,'line').then(row=>row[0]),once(server,'exit').then(()=>{throw Error('Local test server exited')})]);
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
    const p=await browser.newPage({serviceWorkers:'block'});
    p.setDefaultTimeout(25000);
    await p.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await p.addInitScript(()=>{
      Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>({close:async()=>{},getInfo:()=>({})})}});
      window.confirm=()=>window.approve;
    });
    await p.goto(origin);
    const hash=data=>createHash('md5').update(data).digest('hex');
    const response=await p.request.get(origin+'/fixture.bin');
    const md5=hash(await response.body());
    await p.exposeFunction('digest',s=>hash(Buffer.from(s,'latin1')));
    await p.evaluate(async md5=>{
      const {ESPLoader}=await import('./bundle.js');
      const proto=ESPLoader.prototype;
      const raw=new Uint8Array(await (await fetch('/fixture.bin')).arrayBuffer());
      window.writes=[];
      proto.main=async function(){
        this.chip={CHIP_NAME:'ESP32'};
        this.transport.read=async function*(){yield new Uint8Array(16)};
      };
      proto.getFlashSize=async()=>4096;
      proto.readReg=async()=>0;
      proto.readFlash=async(pos,size)=>raw.slice(pos,pos+size);
      proto.flashMd5sum=async()=>window.badRead?'0'.repeat(32):md5;
      proto.writeFlash=async opts=>{
        if(opts.eraseAll)throw Error('Unexpected erase');
        for(const [i,item] of opts.fileArray.entries()){
          if(opts.calculateMD5Hash(item.data)!==await window.digest(item.data))throw Error('Mismatch');
          window.writes.push(item.address);
          opts.reportProgress(i,1,1);
        }
      };
      proto.after=async()=>window.writes.push('reset');
    },md5);
    async function run(badRead,approve,expected){
      await p.evaluate(([badRead,approve])=>Object.assign(window,{badRead,approve}),[badRead,approve]);
      await p.check('#backup');await p.click('#connect');
      await p.waitForFunction(()=>!document.getElementById('backup').disabled);
      assert.match(await p.textContent('#info'),expected);
      return p.evaluate(()=>window.writes);
    }
    await p.selectOption('#target','esp32_lite');
    assert.deepEqual(await run(true,true,/сверить/),[]);
    await p.selectOption('#target','esp32');
    assert.deepEqual(await run(false,true,/профиль/),[]);
    await p.selectOption('#target','esp32_lite');
    assert.deepEqual(await run(false,false,/Отменено/),[]);
    assert.match(await p.textContent('#copy'),/FireLamp-backups/);
    assert.deepEqual(await run(false,true,/Передача завершена/),[0x1a0000,0x330000,0xf000,'reset']);
    console.log('USB update OK: bad read, wrong profile, cancellation, local backup, app, LittleFS and OTA selector last');
  }finally{
    server.stdin.end();
    if(browser)await browser.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
