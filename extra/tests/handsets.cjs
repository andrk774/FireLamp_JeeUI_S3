const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'../..'),data=root+'/data',app=root+'/android/FireLampRemote/app/src/main/assets';
assert.deepEqual(fs.readFileSync(data+'/ir.js'),fs.readFileSync(app+'/ir.js'));
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
 for(const dir of [app,data]){
  const page=await browser.newPage({viewport:{width:360,height:800}});
  page.setDefaultTimeout(9000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let saved,seq=0;
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.pathname==='/api/ir'){
    const d=route.request().postDataJSON();
    if(d?.learn)return route.fulfill({json:{seq:seq++}});
    if(d?.keys)saved=d;
    return route.fulfill({json:{layout:[17,24,44],keys:[],seq,learnedSeq:seq,learnedType:1,learnedHex:'BA45FF00',version:1,protocol:1,hex:'BA45FF00',online:true}});
   }
   return route.fulfill({path:dir+u.pathname});
  });
  await page.goto('https://lamp.local/'+(dir===app?'index':'ir')+'.html');
  if(dir===app)await page.locator('[data-action=ir]').click();
  const L=id=>page.locator('#'+id);
  await L('grid').locator('button').first().waitFor();
  for(const [index,n] of [17,24,44].entries()){
   await L('remote').selectOption({index});
   assert.equal(await L('grid').locator('button').count(),n);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await L('remote').selectOption({index:0});
  await L('learn').click();
  await L('grid').locator('.bound').waitFor();
  await L('gesture').selectOption({index:1});
  await L('steps').locator('select').first().selectOption('12');
  await L('steps').locator('select').nth(1).selectOption('13');
  await page.locator('summary').first().click();await L('export').click();
  const config=JSON.parse(await L('json').inputValue());
  assert.deepEqual(config.keys[0].slice(6,9),[12,13,0]);
  await L('clear').click();
  await L('import').click();
  await L('save').click();
  await page.waitForFunction(()=>document.querySelector('#ir-page')?.shadowRoot?.getElementById('msg').textContent.includes('записаны')||localStorage.getItem('ir-demo'));
  if(dir===data)assert.deepEqual(saved.keys,config.keys);
  await page.screenshot({path:'/tmp/ir-'+(dir===app?'app':'web')+'.png'});
  assert.deepEqual(errors,[]);await page.close();
  console.log(dir,'OK');
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
