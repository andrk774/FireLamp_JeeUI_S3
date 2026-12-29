const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('path');
const {spawn}=require('node:child_process');
(async()=>{
 const s=spawn('python3',['-B',path.resolve(__dirname,'../family_panel.py'),'--port','0'],{stdio:['ignore','pipe','inherit']});
 let b;
 try{
  const url=await new Promise((ok,fail)=>{s.stdout.once('data',r=>ok(String(r).trim().split(' ').at(-1)));s.once('exit',fail)});
  b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
  const p=await b.newPage({viewport:{width:360,height:800}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5500);
  await p.goto(url);
  // The WebView bridge posts only to this simulation process. No LAN traffic.
  await p.getByText('Править с телефона',{exact:true}).click();
  const editorLink=await p.locator('input[readonly]').inputValue();
  const phone=await b.newPage({viewport:{width:350,height:710}});
  phone.setDefaultTimeout(6000);
  phone.on('pageerror',e=>errors.push(e.message));
  await phone.route('**/*',r=>{
   const location=new URL(r.request().url());
   if(location.host!=='app.local')return r.abort();
   return r.fulfill({path:path.join(__dirname,'../../android/FireLampRemote/app/src/main/assets',path.basename(location.pathname))});
  });
  await phone.exposeFunction('sendLocal',async(method,endpoint,body)=>{
   assert.equal(endpoint,'http://192.168.1.8:8768/edit');
   const res=await fetch(new URL('/edit',url),{method,headers:{'Content-Type':'application/json'},body});
   return [res.status,await res.text()];
  });
  await phone.goto('http://app.local/index.html');
  await phone.evaluate(()=>{
   window.Native={request:async(id,method,endpoint,body)=>window.nativeResult(id,...await window.sendLocal(method,endpoint,body))};
   familyEdit();
  });
  await phone.fill('#familyLink',editorLink.replace(/^http:\/\/127\.0\.0\.1:\d+/,'http://192.168.1.8:8768'));
  await phone.click('#loadFamily');
  await phone.fill('#familyName','Первая версия');
  await phone.click('#saveFamily');
  await phone.getByText(/Версия 2/).waitFor();
  await p.getByText('Сохранить сцену',{exact:true}).click();
  await p.getByText(/На другом устройстве сцена изменилась/).waitFor();
  await p.getByText('Завершить доступ к сцене',{exact:true}).click();
  await p.getByText('Версия 2',{exact:true}).waitFor();
  await phone.click('#refreshFamily');
  await phone.getByText(/отозвана/).waitFor();
  assert.equal(await phone.inputValue('#familyName'),'Первая версия');
  assert(!(await phone.evaluate(()=>JSON.stringify(localStorage))).includes(editorLink.split('#')[1]));
  await phone.close();
  await p.getByPlaceholder('Имя или устройство').fill('Гость');
  await p.locator('#admin article').nth(1).locator('select').nth(1).selectOption('en');
  await p.getByText('Предпросмотр',{exact:true}).click();
  await p.locator('#sample').getByText('Гость · Observer').waitFor();
  await p.locator('#return').click();
  await p.getByText('Создать ссылку').click();
  const link=await p.locator('input[readonly]').inputValue();
  const guest=await b.newPage({viewport:{width:360,height:800}});guest.setDefaultTimeout(5500);
  await guest.goto(link);await guest.getByText('Get help').click();
  await guest.getByText(/waiting/).waitFor();
  assert(!guest.url().includes('#'));
  assert.equal(await guest.locator('#admin').isVisible(),false);
  assert(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.getByText('Отозвать',{exact:true}).click();
  await p.getByText('Отозвать',{exact:true}).waitFor({state:'hidden'});
  await guest.getByText('Refresh',{exact:true}).click();
  await guest.getByText(/Open your invitation again/).waitFor();
  assert.deepEqual(errors,[]);console.log('Household panel preview, isolated guest and revoke OK');
 }finally{s.kill();if(b)await b.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
