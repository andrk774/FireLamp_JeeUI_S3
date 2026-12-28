const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const data=path.join(root,'data'),assets=path.join(root,'android/FireLampRemote/app/src/main/assets');
assert.deepEqual(fs.readFileSync(path.join(data,'pocket.js')),fs.readFileSync(path.join(assets,'pocket.js')));
(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
try{
for(const app of [true,false]){
 const p=await b.newPage({viewport:{width:390,height:865}});
 p.setDefaultTimeout(3000);
 const errors=[],sent=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>{
  const url=new URL(r.request().url());
  if(url.host!=='app.local')return r.abort();
  if(['/studio','/state','/api/gear'].includes(url.pathname)){
   if(r.request().method()==='POST')sent.push(r.request().postDataJSON());
   return r.fulfill({json:{pocket:1,width:16,height:16,valid:2,wh:1,watts:2,uptime:10}});
  }
  return r.fulfill({path:path.join(app?assets:data,path.basename(url.pathname))});
 });
 await p.goto('https://app.local/'+(app?'index.html':'pocket.html'));
 if(app)await p.locator('[data-action=pocket]').click();
 const L=id=>p.locator('#'+id);
 await L('view').waitFor();
 for(const width of [320,390,768,1280]){
  await p.setViewportSize({width,height:865});
  assert(await L('view').evaluate(c=>{const main=c.getRootNode().querySelector('main');return main.scrollWidth<=main.clientWidth+1}),width+' overflow');
 }
 await p.setViewportSize({width:390,height:865});
 await p.locator('[data-icon="2"]').click();
 await L('save').click();await L('play').click();
 assert.match(await L('count').innerText(),/1\/32/);
 await L('view').evaluate(c=>{c.getRootNode().host.scrollTop=0;window.scrollTo(0,0)});
 if(process.env.POCKET_SHOTS)await p.screenshot({path:process.env.POCKET_SHOTS+(app?'app':'web')+'.png'});
 if(!app){
  await L('loop').click();assert.equal(sent.at(-1).pixels.length,512);assert.equal(sent.at(-1).peak,38);
  await L('mirror').click();await p.waitForTimeout(350);assert.equal(sent.at(-1).op,'live');
  await L('stop').click();await p.waitForTimeout(120);assert(sent.some(x=>x.op==='endLoop'));
  await p.locator('summary').click();await L('full').click();await p.waitForTimeout(100);assert.match(await L('meter').innerText(),/100%/);
 }
 await L('mode').selectOption('2');await L('text').fill('Вечер');
 if(!app){await L('loop').click();const s=sent.at(-1);assert.equal(s.op,'ticker');assert.equal(s.pixels.length,2*Math.ceil(s.h*s.n/8))}
 await L('mode').selectOption('8');await L('format').selectOption({index:1});
 await L('mode').selectOption('3');
 if(process.env.POCKET_SHOTS){
  await L('game').selectOption('5');
  await L('view').evaluate(c=>{c.getRootNode().host.scrollTop=0;window.scrollTo(0,0)});
  await p.screenshot({path:process.env.POCKET_SHOTS+(app?'joy':'maze')+'.png'});
 }
 for(let i=0;i<6;i++){
  await L('game').selectOption(String(i));await p.locator('[data-dir="2"]').click();
  await p.locator('[data-dir="3"]').click();await p.waitForTimeout(190);assert((await L('score').innerText()).includes('·'));
 }
 await L('mode').selectOption('0');
 await L('w').fill('12');await L('apply').click();await L('mode').selectOption('1');await L('mode').selectOption('0');
 assert.equal(await L('w').inputValue(),'12');
 await L('file').setInputFiles(path.join(root,'android/FireLampRemote/images/v1.2/home.png'));
 await p.waitForFunction(()=>[...document.querySelectorAll('div')].some(x=>x.shadowRoot?.getElementById('msg')?.textContent.includes('Загружено')));
 if(app){await L('exit').click();await p.locator('[data-action=pocket]').waitFor()}
 assert.deepEqual(errors,[]);await p.close();
 console.log(app?'Android':'Web','Pocket controls, layouts, games, frames OK');
}
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
