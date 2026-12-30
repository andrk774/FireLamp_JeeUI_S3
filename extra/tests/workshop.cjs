const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const folder=path.resolve(__dirname,'../../data');
async function checkSigns(page){
 await page.clock.setFixedTime(new Date('2026-05-03T10:30:00Z'));
 const values=await page.evaluate(()=>{
  const panel=document.createElement('div');
  panel.innerHTML=LampSigns.markup;
  const get=id=>panel.querySelector('#'+id);
  const draw=LampSigns.mount(get,document.createElement('canvas').getContext('2d'),m=>{throw Error(m)});
  function read(id,t=0){draw(id,t);return get('signValue').textContent}
  function record(x){get('measure').value=x;get('capture').click();return read(400)}
  window.thermometer={read,record};
  function cities(a,b){get('zoneA').value=a;get('zoneB').value=b;return read(382,5)}
  const west='Pacific/Pago_Pago',east='Pacific/Kiritimati';
  return [cities(west,east),cities(east,west),cities('UTC',east),
          read(400),record(8),record(10),record(-2)];
 });
 assert.deepEqual(values,['Kiritimati 00:30 +2 дня','Pago_Pago 23:30 −2 дня','Kiritimati 00:30 +1 день',
                          'Нет замеров за сегодня','За день 8…8 °C','За день 8…10 °C','За день -2…10 °C']);
 await page.clock.setFixedTime(new Date('2026-05-04T10:30:00Z'));
 assert.deepEqual(await page.evaluate(()=>[thermometer.read(400),thermometer.record(27)]),
                  ['Нет замеров за сегодня','За день 27…27 °C']);
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 const shots=process.env.WORKSHOP_SCREENSHOTS;
 try{
 for(const android of [false,true]){
  const page=await browser.newPage({viewport:{width:360,height:800}});
  page.setDefaultTimeout(6500);
  const errors=[],packets=[];
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
  const dir=android?path.resolve(folder,'../android/FireLampRemote/app/src/main/assets'):folder;
  await page.route('**/*',r=>{
   const uri=new URL(r.request().url()).pathname;
   if(uri==='/studio'){packets.push(r.request().postDataJSON());return r.fulfill({json:{}})}
   const file=path.join(dir,path.basename(uri));
   if(!fs.existsSync(file))return r.abort();
   return r.fulfill({path:file});
  });
  await page.goto('https://lamp.local/'+(android?'index':'workshop')+'.html');
  if(android)await page.locator('[data-action=workshop]').first().click();
  const L=id=>page.locator('#workshop-host').locator('#'+id);
  await L('surface').waitFor();
  await require('./workshop_album.cjs')(page);
  await require('./workshop_strokes.cjs')(page);
  await require('./workshop_motion.cjs')(page);
  const overflow=async()=>page.evaluate(()=>{const h=document.querySelector('#workshop-host');return h.scrollWidth-h.clientWidth});
  assert.ok(await overflow()<=1);
  if(shots)await page.screenshot({path:shots+'/workshop-'+(android?'app':'web')+'.png'});
  if(!android){
   const result=await page.evaluate(()=>{
    const checks=[];
    const test=(v,n)=>{if(!v)throw Error(n);checks.push(n)};
    const a=LampMotion,k=a.knight(),last=k[k.length-1],pts=Array.from({length:256},(_,i)=>a.hilbert(i));
    test(new Set(last).size===64&&last.slice(1).every((p,i)=>Math.hypot(p%8-last[i]%8,Math.floor(p/8)-Math.floor(last[i]/8))===Math.sqrt(5)),'knight');
    test(pts.every(([x,y],i)=>!i||Math.abs(x-pts[i-1][0])+Math.abs(y-pts[i-1][1])===1),'Hilbert');
    test(a.sorts().every(r=>r[r.length-1].every((n,i)=>n===i+1)),'sort');
    test(!a.prime(1)&&a.prime(7)&&!a.prime(9),'primes');
    test(a.stepCA([0,0,1,0,0],90).join('')==='01010','rule 90');
    test(Array.from({length:29},(_,i)=>a.bowl(i*.218)).every(({x,y,u,v,c})=>Math.abs((x+c)*v-y*u)<.00001),'ellipse reflection');
    const C=LampColor;
    for(let v of [[255,0,0],[0,255,0],[1,2,3],[50,120,210],[255,255,255]]){
     test(C.hex(C.output(C.lab(v)))===C.hex(v),'color '+v);
    }
    test(C.gpl('GIMP Palette\n255 128 0 orange')[0].name==='orange','GPL');
    test(C.clusters([[255,0,0],[250,0,0],[0,0,100]],2).length===2,'clusters');
    const f=FrameBook;
    let v=[0,9,0,9,9,9,0,0,0];
    f.fill(v,3,0,4,true);test(v.join('')==='494999000','fill wrap');
    test(f.shift(v,3,-1,0).join('')==='944999000','shift');
    test(Array.from({length:256},(_,v)=>v).every(v=>f.pack(f.unpack(v))===v),'RGB332');
    const locked=[{ms:40,lock:true},{ms:40},{ms:80}];f.duration(locked,400);
    test(locked[0].ms===40&&locked[2].ms===240,'clip length');
    test(f.collapse([{ms:120,c:[1]},{ms:10,c:[1]}])[0].ms===130,'merge time');
    test(LampSigns.elapsed(3600,[true,true,true])==='01:00:00','hour');
    const c=document.createElement('canvas');c.width=c.height=128;
    const g=c.getContext('2d',{willReadFrequently:true}),scene=LampMotion.create(g);
    for(let id=251;id<=300;id++){
     let max=0;
     for(let t of [0,.4,1,2.5,4,9]){
      scene(id,t,id===289?90:5,2,{x:30,y:30,down:true});
     const data=g.getImageData(0,0,128,128).data,colors=new Set(new Uint32Array(data.buffer));
      max=Math.max(max,colors.size);
      if(id===253&&t===9)test(colors.size===1,'dissolved');
     }
     test(max>1,'scene '+id);
    }
    return checks.length;
   });
   console.log(result,'workshop assertions');
   await L('stream').click();await page.waitForTimeout(420);await L('stop').click();await page.waitForTimeout(180);
   assert.equal(packets.at(-1)?.op,'release');assert.ok(packets[0].personal);
   assert.equal(packets[0].rgb.length,16*16*6);
   assert.ok(packets[0].rgb.match(/../g).every(v=>parseInt(v,16)<=46));
   await L('tab-show').click();
   for(let i=0;i<8;i++){
    await L('maskType').selectOption({index:i});await L('append').click();
   }
   await L('append').click();
   for(let i=0;i<8;i++)await L('seek').evaluate((el,i)=>{el.value=i*6+5.55;el.dispatchEvent(new Event('input'))},i);
   for(const lane of ['mirror','relay','canon','dialog','peaks']){
    await L('parts').selectOption(lane);
    await L('seek').evaluate(el=>{el.value=.5;el.dispatchEvent(new Event('input'))});
    await page.waitForTimeout(130);
    assert.match(await L('position').innerText(),lane==='canon'||lane==='dialog'?/Б пауза/:/Б №/);
    if(lane==='mirror'){
     const mirrored=await L('surface').evaluate(el=>{
      const ctx=el.getContext('2d');
      for(let y=15;y<480;y+=30)for(let x=15;x<240;x+=30)
       if(String(ctx.getImageData(x,y,1,1).data)!==String(ctx.getImageData(480-x,y,1,1).data))return false;
      return true;
     });
     assert.ok(mirrored);
    }
   }
   await L('spot').check();await L('match').click();await L('alignPhase').click();
   await L('tab-sign').click();
   for(let i=376;i<=400;i++){await L('signId').selectOption(String(i));await page.waitForTimeout(65)}
  }
  await L('tab-motion').click();await L('scene').selectOption('290');await page.waitForTimeout(180);await L('take').click();
  await L('linkFrame').click();await L('surface').click();await L('editor').locator('summary').filter({hasText:'Монтаж'}).click();await L('collapse').click();
  assert.equal(await L('frames').locator('button').count(),2);
  await L('undoFrame').click();assert.equal(await L('frames').locator('button').count(),3);
  await L('tab-gallery').click();
  await L('artName').fill('Тест <&>');await L('archive').click();
  await L('share').click();assert.match(await L('notice').innerText(),/Нет работ/);
  await L('personal').uncheck();await L('publish').check();await L('archive').click();
  const json=await page.evaluate(()=>JSON.parse(localStorage.getItem('firelamp.clips.v1'))[0]);
  assert.equal(json.frames.length,3);
  const pack=await page.evaluate(obj=>LampGallery.preview(obj),json);assert.ok(pack.includes('&lt;&amp;&gt;'));
  await L('gallery').locator('summary').click();
  const other=structuredClone(json);other.title='New';other.frames[0].ms+=10;
  await L('pasted').fill(JSON.stringify({clips:[json,{...json,frames:[{}]},other]}));await L('inspect').click();
  assert.match(await L('report').innerText(),/повтор/);assert.match(await L('report').innerText(),/повреждён/);
  await L('candidates').locator('input').check();await L('acceptArt').click();
  assert.equal(await L('artList').locator('canvas').count(),3);
  await L('artList').getByText('В корзину').first().click();assert.equal(await L('artList').locator('canvas').count(),2);
  await L('rights').selectOption({index:3});await L('artList').getByText('Восстановить').click();
  assert.equal(await L('artList').locator('canvas').count(),0);
  await L('tab-palette').click();await L('triad').click();
  assert.equal(await L('tint').inputValue(),'ramp');assert.ok(await overflow()<=1);
  await L('tab-motion').click();await L('scene').selectOption('298');
  if(android)assert.equal(await L('stream').isDisabled(),true);
  const stale=await page.evaluate(()=>{
   const store='firelamp.clips.v1',r=document.getElementById('workshop-host').shadowRoot;
   const get=id=>r.getElementById(id);
   get('size').value='32';get('size').dispatchEvent(new Event('input'));get('take').click();
   get('tab-gallery').click();get('archive').click();
   const images=JSON.parse(localStorage.getItem(store));
   const length=images[0].frames.at(-1).rgb.length;
   images[0].title='Second window';localStorage.setItem(store,JSON.stringify(images));
   get('archive').click();
   return [length,JSON.parse(localStorage.getItem(store))[0].title,get('notice').textContent];
  });
  assert.deepEqual(stale.slice(0,2),[6144,'Second window']);assert.match(stale[2],/вкладке/);
  if(!android){
   const race=await page.evaluate(async()=>{
    const seen=[],sleep=ms=>new Promise(r=>setTimeout(r,ms));
    let allow;const hold=new Promise(resolve=>allow=resolve);
    window.fetch=async(url,opts)=>{
     const body=JSON.parse(opts.body);seen.push(body.op);
     if(body.op==='live')await hold;
     return {ok:true,json:()=>({})};
    };
    const r=document.getElementById('workshop-host').shadowRoot,get=id=>r.getElementById(id);
    get('size').value='8';get('size').dispatchEvent(new Event('input'));
    get('tab-editor').click();get('stream').click();
    for(let i=0;i<80&&!seen.length;i++)await sleep(30);
    if(get('reel').disabled)throw Error('cycle disabled');
    get('reel').click();get('tab-gallery').click();
    allow();await sleep(190);
    return seen;
   });
   assert.deepEqual(race,['live','release']);
  }
  await checkSigns(page);
  assert.deepEqual(errors,[]);await page.close();
  console.log(android?'APK assets':'Web','passed');
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
