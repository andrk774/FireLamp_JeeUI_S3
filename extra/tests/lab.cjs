const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
 for(const width of [320,390,1280]){
 const p=await b.newPage({viewport:{width,height:940}}),errors=[],calls=[];
 p.setDefaultTimeout(5000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>{
  const name=new URL(r.request().url()).pathname;
  if(['/lab.html','/lab.js','/lamp.webmanifest','/lamp.svg'].includes(name))return r.fulfill({path:path.join(__dirname,'../../data',name)});
  if(name==='/studio'){calls.push(r.request().postDataJSON());return r.fulfill({json:{}})}
  return r.fulfill({json:{lab:true,show12:0,studio:1,pwr:true,width:16,height:16,profile:'FireLamp Pro',fps:48,psram_free:6000000,heap_block:70000,mic:true,bpm:88,bands:Array.from({length:16},(_,i)=>20+i*12),cpuC:41}});
 });
 await p.goto('http://lamp.test/lab.html');
 await p.waitForSelector('#send:enabled');
 await p.waitForTimeout(360);
 if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'Lab-'+width+'.png')});
 await p.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true));
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'width '+width);
 for(let i=0;i<10;i++){
  await p.selectOption('#effect',String(i));await p.waitForTimeout(90);
  assert(await p.evaluate(()=>frame.some(v=>v>0)),'empty '+i);
 }
 await p.click('#shape');await p.selectOption('#effect','5');await p.click('#view');
 await p.selectOption('#layer','1');await p.click('#send');await p.waitForTimeout(400);
 await p.click('#send');assert(calls.some(x=>x.op==='live'&&x.rgb.length===1536));assert.equal(calls.at(-1).op,'release');
 await p.click('#quiet');assert(calls.some(x=>x.calibrate));
 await p.setInputFiles('#file',{name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"effect":"run"}')});
 assert.equal(await p.locator('#shelf div').count(),0);
 await p.setInputFiles('#file',{name:'scene.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({effect:2,layer:'',speed:40,mix:23,tone:'#aa5522',format:'FireLamp 1'}))});
 await p.waitForSelector('#shelf div');
 assert.equal(await p.locator('#shelf div').count(),1);
 await p.click('#swatches button:nth-child(3)');
 assert.equal(await p.textContent('#hexColor'),'#0000FF');
 await p.click('#setRGB');
 await p.waitForFunction(()=>document.querySelector('#msg').textContent.length>0);
 assert(calls.some(x=>x.mode===7&&x.color==='0000ff'));
 await p.selectOption('#kind','1');await p.selectOption('#pattern','7');await p.selectOption('#palette','4');
 await p.click('#runShow');await p.waitForTimeout(120);
 assert(calls.some(x=>x.mode===1&&x.variant===39));
 await p.click('#zig');await p.check('#mapped');
 assert(await p.evaluate(()=>layout[16]===31&&new Set(layout).size===256));
 await p.click('#startGame');await p.waitForTimeout(160);
 assert(await p.evaluate(()=>playing&&frame.some(v=>v>0)));
 await p.click('#startGame');
 assert.deepEqual(errors,[]);await p.close();console.log('Lab OK',width);
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
