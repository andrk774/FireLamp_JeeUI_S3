const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ui-kit-')),dir=path.join(temp,'out');
 try{
  require('node:child_process').execFileSync('python3',[path.join(__dirname,'../ui_modules.py'),dir]);
  const p=await browser.newPage({viewport:{width:320,height:690}}),unexpected=[],writes=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(7500);
  let state={pwr:false,brtpct:17},ignore=false;
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(['/mini.html','/FireLamp-Workshop.html'].includes(u.pathname))
    return r.fulfill({path:path.join(dir,path.basename(u.pathname))});
   if(u.pathname==='/cmd'){
    writes.push(u.search);
    if(!ignore){
     if(u.searchParams.has('brtpct'))state.brtpct=+u.searchParams.get('brtpct');
     else state.pwr=u.search==='?on';
    }
   }else if(u.pathname!=='/state'){unexpected.push(r.request().url());return r.abort()}
   return r.fulfill({json:state});
  });
  await p.goto('http://lamp.local/mini.html');
  await p.getByText('Свет выключен').waitFor();
  await p.click('#on');
  await p.getByText('Свет включён').waitFor();
  await p.fill('#level','23');await p.click('#apply');
  await p.getByText('Данные получены от лампы').waitFor();
  assert.equal(await p.textContent('#value'),'23%');
  ignore=true;await p.click('#off');
  await p.getByText(/Команда не подтверждена/).waitFor();
  assert.deepEqual(writes,['?on','?brtpct=23','?off']);
  await p.goto('http://lamp.local/FireLamp-Workshop.html');
  await p.locator('#workshop-host #surface').waitFor();
  assert.ok(await p.locator('#workshop-host #stream').isDisabled());
  await p.locator('#workshop-host #exit').click();
  await p.click('#reopen');await p.locator('#workshop-host #surface').waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('Self-contained light studio and single-file control passed');
 }finally{await browser.close();fs.rmSync(temp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
