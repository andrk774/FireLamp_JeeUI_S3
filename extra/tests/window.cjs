const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const doc=path.resolve(__dirname,'../../doc');
async function atlas(page){
 const html=fs.readFileSync(path.join(doc,'wiring/atlas.html'),'utf8');
 await page.setContent(html);
 const checks=await page.evaluate(async()=>{
  await document.fonts.ready;
  return [...document.querySelectorAll('article svg')].map(svg=>{
   const texts=[...svg.querySelectorAll('text')];
   const bad=[];
   const within=(a,b)=>a.x+a.width>b.x&&a.x<b.x+b.width&&a.y+a.height>b.y&&a.y<b.y+b.height;
   const conductors=[...svg.querySelectorAll('path,circle')].map(el=>{
    const b=el.getBBox(),m=Number(el.getAttribute('stroke-width')||0)/2;
    return {x:b.x-m,y:b.y-m,width:b.width+2*m,height:b.height+2*m};
   });
   const boxes=[];
   for(const t of texts){
    const b=t.getBBox(),view=svg.viewBox.baseVal;
    if(b.x<0||b.y<0||b.x+b.width>view.width||b.y+b.height>view.height||
      [...conductors,...boxes].some(o=>within(b,o)))bad.push(t.textContent);
    boxes.push(b);
   }
   return {header:texts[0].textContent,title:texts[1].textContent,bad};
  });
 });
 assert.equal(checks.length,46);
 assert.deepEqual(checks.filter(c=>c.bad.length),[]);
 const pdf=await page.pdf({format:'A4',printBackground:true,margin:{top:'10mm',bottom:'10mm'}});
 if(process.env.WIRING_PDF)fs.writeFileSync(process.env.WIRING_PDF,pdf);
 const txt=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
 const norm=s=>s.normalize('NFKC').replace(/\s/g,'');
 const pages=txt.split('\f').map(norm);
 const printed=pages.join('');
 assert.equal(printed.split('FIRELAMP/').length-1,checks.length);
 for(const {header,title} of checks){
  const block=norm(header+title);
  assert.equal(pages.filter(p=>p.includes(block)).length,1,block);
 }
 console.log('46 SVG layouts and PDF card titles OK');
}
async function planner(page){
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(4000);
 await page.setContent(fs.readFileSync(path.join(doc,'balcony/FireLamp-Balcony.html'),'utf8'));
 const L=id=>page.locator('#'+id);
 const mode=name=>page.locator('[data-mode="'+name+'"]').click();
 const plan=()=>page.evaluate(()=>framePlan);
 await mode('frame');
 if(process.env.UPDATE_WINDOW)fs.writeFileSync(path.join(doc,'balcony/window.json'),JSON.stringify(await plan(),null,2)+'\n');
 assert.deepEqual(await plan(),JSON.parse(fs.readFileSync(path.join(doc,'balcony/window.json'),'utf8')));
 assert.equal((await plan()).total,324);
 for(const [display,led] of [[0,36],[6,68],[7,73],[59,30],[0,36]]){
  await L('minute').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))},display);
  assert.equal(await L('timeLabel').textContent(),'Минута '+display+' · LED '+led);
 }
 await L('reed').click();
 assert.match(await L('vent').textContent(),/Проветривание/);
 await L('reed').click();
 assert.match(await L('vent').textContent(),/сброшен/);
 await L('reed').click();
 assert.match(await L('vent').textContent(),/0 мин 0 с/);
 await L('reed').click();
 for(const width of [320,390,960]){
  await page.setViewportSize({width,height:850});
  for(const name of ['matrix','power','lab','bench','frame']){
   await mode(name);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+width);
  }
  if(process.env.WINDOW_SHOTS)await page.screenshot({path:path.join(process.env.WINDOW_SHOTS,'window-'+width+'.png'),fullPage:true});
 }
 await L('cut').fill('7');
 await L('roll').fill('670');
 const d=await plan();
 assert.ok(d.pieces.length>4);
 const rolls=d.reels.map(()=>0);
 let next=0;
 for(const p of d.pieces){
  assert.equal(p.first,next);assert.equal(p.count%7,0);
  next+=p.count;assert.equal(p.last,next-1);
  rolls[p.roll-1]+=p.count;
  assert.ok(rolls[p.roll-1]*1000/d.density<=d.roll);
 }
 assert.equal(next,d.total);
 const tags=await L('stickers').locator('b').allTextContents();
 assert.equal(tags.length,d.pieces.length*2);
 for(let i=1;i<d.pieces.length;i++){
  assert.equal(tags[2*i-1],'Кабель '+i+' · OUT');assert.equal(tags[2*i],'Кабель '+i+' · IN');
 }
 const pdf=await page.pdf({format:'A4',margin:{top:'8mm',bottom:'8mm'}});
 const txt=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
 assert.equal(txt.match(/\bOUT\b/g).length,d.pieces.length);
 assert.equal(txt.match(/\bIN\b/g).length,d.pieces.length);
 await L('repair').locator('summary').click();
 await L('segment').selectOption('2');
 const points=()=>page.evaluate(()=>framePoints(framePlan));
 const all=await points();
 await L('replacement').fill('8');
 await L('replace').click();
 assert.deepEqual(await plan(),d);
 await L('replacement').fill('14');
 await L('fold').check();
 await L('replace').click();
 const fixed=await plan();
 const remap=await points();
 const delta=d.pieces[1].count-14;
 assert.equal(fixed.pieces[1].folded,true);
 assert.equal(fixed.total,d.total-delta);
 assert.deepEqual(fixed.pieces[0],d.pieces[0]);
 assert.deepEqual(remap.slice(0,d.pieces[1].first),all.slice(0,d.pieces[1].first));
 assert.deepEqual(remap.slice(fixed.pieces[2].first),all.slice(d.pieces[2].first));
 assert.equal(fixed.pieces[2].first,d.pieces[2].first-delta);
 await mode('matrix');await mode('frame');
 assert.deepEqual(await plan(),fixed);
 await L('replacement').fill(String(d.pieces[1].count));
 await L('fold').uncheck();
 await L('replace').click();
 assert.deepEqual(await plan(),d);
 await L('roll').fill('30');
 assert.ok(await L('bill').isHidden());
 await L('roll').fill('5000');
 const before=await plan();
 await L('bottommm').fill('1600');
 const after=await plan();
 const addresses=d=>d.pieces.slice(0,2).map(p=>[p.first,p.last]);
 assert.deepEqual(addresses(before),addresses(after));
 assert.notEqual(before.pieces[3].first,after.pieces[3].first);
 await mode('power');
 await L('example').click();
 const el=L('branches').locator('fieldset').last();
 const branch=()=>el.evaluate(n=>n.report());
 assert.equal((await branch()).drop_V,.3);
 assert.equal((await branch()).loss_W,.28);
 await el.locator('input').nth(5).fill('4');
 assert.equal((await branch()).loss_W,1.12);
 await L('branch').click();
 await L('powerSave').click();
 assert.match(await L('branchError').textContent(),/Заполните/);
 await L('boardmA').fill('120');
 await L('blackmA').fill('410');
 assert.match(await L('idle').textContent(),/290 мА/);
 await L('battery').fill('8');
 await L('load').fill('1');
 assert.match(await L('batteryTime').textContent(),/1,6 ч/);
 await L('load').fill('2');
 assert.match(await L('batteryTime').textContent(),/0,8 ч/);
 await L('runs').fill('Огонь | 120 | 4,2 | 4,4\nТень | 120 | 1 | 1,05\nПусто | 120 | | 1\nКороткий | 30 | 0 | 1');
 assert.equal(await L('ranking').locator('li').count(),2);
 assert.match(await L('ranking').locator('li').first().textContent(),/Тень/);
 assert.match(await L('skipped').textContent(),/3, 4/);
 await mode('matrix');
 await L('cone').locator('summary').click();
 await L('base').fill('60');
 await L('tip').fill('60');
 await L('height').fill('120');
 await L('turns').fill('4');
 assert.match(await L('winding').textContent(),/7,63 м/);
 assert.equal(await L('routes').locator('li').count(),4);
 assert.match(await L('routes').locator('li').first().textContent(),/90 см/);
 await L('w').fill('60');
 assert.ok(await L('alert').isVisible());
 await L('w').fill('20');
 assert.equal(await L('count').textContent(),'200 LED');
 await mode('lab');
 await page.evaluate(()=>{
  // Capture the actual payload on both the Android-sized and desktop layout.
  URL.createObjectURL=blob=>{window.blob=blob;return 'blob:test'};
  HTMLAnchorElement.prototype.click=()=>{};
 });
 const download=async id=>{
  await L(id).click();
  return page.evaluate(async()=>JSON.parse(await window.blob.text()));
 };
 const sign=await download('saveMap');
 assert.equal(sign.map.length,15*10*4);
 assert.equal(sign.map.match(/ffff/g).length,6*7);
 assert.match(await L('scrapResult').textContent(),/Стыков — 1/);
 assert.match(await L('checkResult').textContent(),/108 LED/);
 await L('scrapStep').fill('2');
 assert.match(await L('scrapResult').textContent(),/делиться/);
 await L('scrapStep').fill('1');
 await L('cutX').fill('13');
 assert.ok(await L('saveMap').isDisabled());
 await L('cutX').fill('4');
 await page.locator('#lab details summary').click();
 await L('signJSON').fill('{"w":2,"h":2,"map":[1,1,0,0]}');
 assert.match(await L('checkResult').textContent(),/исправьте 1, 0/);
 await L('mirrors').fill('1');
 assert.match(await L('checkResult').textContent(),/зеркал — 1 · исправьте 0/);
 assert.ok(await L('saveMap').isDisabled());
 await L('makeMap').click();
 await L('gaps').fill('10 10 70 5');
 await L('tail').fill('100 200');
 assert.deepEqual(await download('pathSave'),{mm:[0,10,20,90,95]});
 await L('motion').click();
 await page.waitForFunction(()=>document.getElementById('position').textContent.includes('ближайший виртуальный'),null,{timeout:10000});
 await L('motion').click();
 await L('tail').fill('-1');
 assert.ok(await L('motion').isDisabled());
 await mode('power');
 await L('branches').locator('fieldset').last().locator('button').click();
 const saved=await download('powerSave');
 assert.equal(saved.length,1);
 assert.equal(saved[0].loss_W,1.12);
 await mode('bench');
 const samples=await page.evaluate(()=>{
  const out={};
  for(const [key,sheet] of worksheets){
   $("method").value=key;loadSheet(false);
   if($("fault").textContent||$("reportSave").disabled)throw Error(key);
   out[key]=worksheet(key,sheet.sample).results.join(" ");
  }
  return out;
 });
 const expected={
  budget:/За сутки 8 Вт·ч · 0,048 ₽/,shunt:/1 А · пик 2,1 А.*недостоверно.*другая плата/,
  heat:/8 °C.*4 °C.*1 °C/,bank:/отключение.*режим 24 мА/,return:/0.03 В.*0.01 В/,
  wall:/2 зам.*97 лк/,bus:/100 кГц.*SDA 2,35 кОм.*400 кГц/,missing:/0x68.*пропуск 100 мс.*0x40/,
  ambient:/30 лк .*35 лк/,neutral:/RGB 100 \/ 100 \/ 100/,glass:/72 лк.*40 лк.*нет поправки/,
  motion:/510 мс/,traffic:/вход.*неоднозначно.*людей 1/,soil:/вне шкалы.*50 %/,angle:/359,9.*360°/,
  scale:/680 мс.*снято/,ds:/A · Окно.*B · Окно/,co2:/120 ppm\/мин/,sound:/яркость 128/,
  up:/сверху/,shake:/50–55 %/,rgbw:/GRBW 00000030/,reset:/280 мкс · короткая.*324 мкс · достаточно/,
  shift:/0 14 0 14/,lines:/G2/
 };
 assert.deepEqual(Object.keys(samples),Object.keys(expected));
 for(const key of Object.keys(samples))assert.match(samples[key],expected[key],key);
 const solve=async(id,raw)=>page.evaluate(([id,raw])=>worksheet(id,raw).results.join(" "),[id,raw]);
 assert.match(await solve('budget','2\nТ 0 0 5\nТ 22 0 2\nР А 23 30 60 6\nА Б 8 0 60 4'),/Б · 0 из 4.*3 Вт·ч.*3 Вт·ч.*0,021 ₽.*на 4 Вт·ч/);
 assert.match(await solve('shunt','B 10\nНОЛЬ A 100\nB 100 1'),/0,01 А · без поправки/);
 assert.match(await solve('shunt','B 10\nB -81920 1'),/недостоверно/);
 assert.match(await solve('motion','0 400\n150 50\n300 50\n450 50'),/нет/);
 assert.match(await solve('up','0 0 1\n'.repeat(5)),/вручную/);
 assert.match(await solve('up','0 0 0\n'+'0 1 0\n'.repeat(5)),/стабилизации/);
 assert.match(await solve('scale','20\n0 0\n1 10\n2 20\n3 30\n500 40'),/нет/);
 assert.match(await solve('traffic','0 700 50\n120 80 80\n200 900 900'),/выход.*-1/);
 for(const [id,text] of [
   ['budget','30\nТ 0 0 1\nА А 23 30 60 1\nР Б 0 10 45 1'],['soil','1 1\n2'],
   ['heat','0 30\n0 40'],['reset','rev 270 <\n360'],['shift','8 8 8 2'],['neutral','0 0 0\n0 0 0']
 ])await assert.rejects(solve(id,text),undefined,id);
 await L('method').selectOption('heat');
 assert.ok(await L('trace').isVisible());
 if(process.env.WINDOW_SHOTS)await page.screenshot({path:path.join(process.env.WINDOW_SHOTS,'bench.png'),fullPage:true});
 await L('readings').fill('0 20\n30 25');
 const heat=await download('reportSave');
 assert.deepEqual(heat.trace,{x:[0,30],y:[20,25]});
 await L('method').selectOption('shift');
 await L('openMap').click();
 assert.equal(await L('saveMap').isEnabled(),true);
 const map=JSON.parse(await L('signJSON').inputValue());
 assert.equal(new Set(map.map).size,128);
 assert.ok(map.map.every((a,i)=>Math.floor(a/16)===Math.floor(i/16)&&(a+2*(Math.floor(i/16)%2))%16===i%16));
 await mode('bench');
 const load=async report=>{
  await L('reportOpen').setInputFiles({name:'data.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(report))});
 };
 await load({...heat,raw:'0 20\n60 100',results:['Spoof']});
 await page.waitForFunction(()=>document.getElementById('method').value==='heat');
 assert.match(await L('results').textContent(),/80 °C/);
 await load({...heat,raw:'-1 -1'});
 await page.waitForFunction(()=>document.getElementById('loadError').textContent.length>0);
 assert.match(await L('results').textContent(),/80 °C/);

 await L('readings').fill('0 20\n30 NaN');
 assert.ok(await L('reportSave').isDisabled());
 assert.ok(await L('trace').isHidden());
 assert.deepEqual(errors,[]);
 console.log('Perimeter repairs, paired labels, reel capacities, 60 divisions, ventilation, cable reports and 25 bench worksheets OK');
}
async function signals(page){
 const html=fs.readFileSync(path.join(doc,'balcony/FireLamp-Studio.html'),'utf8');
 const state={key:'example',host:null,w:0,h:0,signals:true};
 let probe={id:40,raw:'9',seq:1},reads=0;
 await page.route('**/*',route=>{
  const req=route.request();
  if(req.url()==='http://meter.test/')return route.fulfill({
   contentType:'text/html',body:html.replace('const bridge=null;','const bridge='+JSON.stringify(state)+';')
  });
  if(req.url()==='http://meter.test/input'){
   reads++;
   return route.fulfill({json:probe});
  }
  return route.abort();
 });
 await page.goto('http://meter.test/');
 await page.locator('#project').selectOption('40');
 assert.ok(await page.locator('#livePanel').isHidden());
 assert.equal(reads,0);
 await page.locator('#monitor').click();
 await page.waitForFunction(()=>document.getElementById('args').value==='9');
 probe={id:110,raw:'6 12',seq:2};
 await page.waitForTimeout(400);
 assert.equal(await page.locator('#args').inputValue(),'9');
 probe={id:40,raw:'500',seq:3};
 await page.waitForFunction(()=>document.getElementById('monitor').getAttribute('aria-pressed')==='false');
 assert.equal(await page.locator('#args').inputValue(),'9');
 await page.locator('#monitor').click();
 await page.locator('#project').selectOption('152');
 assert.equal(await page.locator('#monitor').getAttribute('aria-pressed'),'false');
 console.log('Supervised sensor input, project filtering and validation OK');
}
async function stream(page){
 const html=fs.readFileSync(path.join(doc,'balcony/FireLamp-Studio.html'),'utf8');
 const state={key:'example',host:'192.168.1.105',w:12,h:16,brightness:3};
 const frames=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const req=route.request();
  if(req.url()==='http://studio.test/')return route.fulfill({
   contentType:'text/html',body:html.replace('const bridge=null;','const bridge='+JSON.stringify(state)+';')
  });
  if(req.url()==='http://studio.test/frame'){
   frames.push({key:req.headers()['x-studio'],type:req.headers()['content-type'],data:req.postDataBuffer()});
   return route.fulfill({status:204});
  }
  return route.abort();
 });
 await page.goto('http://studio.test/');
 await page.waitForTimeout(125);
 assert.equal(frames.length,0);
 await page.locator('#transmit').click();
 await page.waitForResponse('http://studio.test/frame');
 assert.equal(frames[0].key,'example');
 assert.equal(frames[0].type,'application/octet-stream');
 assert.equal(frames[0].data.length,2+2*12*16);
 assert.deepEqual(Array.from(frames[0].data.subarray(0,2)),[12,16]);
 await page.locator('#project').selectOption('154');
 assert.equal(await page.locator('#transmit').getAttribute('aria-pressed'),'false');
 assert.ok(await page.locator('#transmit').isDisabled());
 await page.waitForTimeout(200);
 const before=frames.length;
 await page.waitForTimeout(200);
 assert.equal(frames.length,before);
 assert.deepEqual(errors,[]);
 console.log('Opt-in live stream, RGB565 frame format and stop on size change OK');
}
async function studio(page){
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.setContent(fs.readFileSync(path.join(doc,'balcony/FireLamp-Studio.html'),'utf8'));
 const L=id=>page.locator('#'+id);
 const choose=n=>L('project').selectOption(String(n));
 for(const width of [320,390,960]){
  await page.setViewportSize({width,height:920});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'studio '+width);
  if(process.env.WINDOW_SHOTS&&width!==320)await page.screenshot({path:path.join(process.env.WINDOW_SHOTS,'studio-'+width+'.png'),fullPage:true});
 }
 const examples=await page.evaluate(()=>{
  const clips={};
  for(const [id,item] of scenes){
   const clip=compile(id,item.sample);
   const a=clip.data;
   let s="";
   for(let i=0;i<a.length;i+=4096)s+=String.fromCharCode(...a.slice(i,i+4096));
   clips[id]=[item.sample,btoa(s)];
  }
  return clips;
 });
 assert.equal(Object.keys(examples).length,254);
 // Use the actual DDP player's decoder on every fixture, including panels with odd widths.
 execFileSync('python3',['-c',`
import base64,json,sys
from pixel_movie import inspect,unpack,pack
from studio import Signals
signals=Signals()
for id,(sample,clip) in json.load(sys.stdin).items():
    assert signals.feed(f'{id} {sample}\\n'.encode('utf-8')),id
    event=json.loads(signals.snapshot())
    assert event['id']==int(id) and event['raw']==sample,id
    data=base64.b64decode(clip)
    w,h,n,stride=inspect(data,'565')
    assert w*h<=480 and (id=='22' or any(data[3:])),id
    for i in range(n):
        frame=data[3+i*stride:3+(i+1)*stride]
        assert pack(unpack(frame,'565'),'565')==frame,id
`],{input:JSON.stringify(examples),cwd:path.resolve(doc,'../extra')});
 await page.evaluate(()=>{
  URL.createObjectURL=blob=>{window.blob=blob;return 'blob:test'};
  HTMLAnchorElement.prototype.click=()=>{};
 });
 const exercises=await page.evaluate(()=>{
  const outputs={};
  function show(id,raw){
   $("project").value=String(id);
   choose(true);
   if(raw!==undefined){$("args").value=raw;rebuild()}
   if(!current)throw Error(id+" "+$("issue").textContent);
  }
  function hit(label){
   const b=Array.from(controls.querySelectorAll("button")).find(el=>el.textContent===label);
   if(!b)throw Error("Missing button "+label);
   b.click();
  }
  function adjustValue(n){
   const e=controls.querySelector("input[type=range]");
   e.value=n;e.dispatchEvent(new Event("input"));
  }
  function lit(){
   return Array.from({length:current.w*current.h},(_,i)=>current.data[3+2*i]|current.data[4+2*i]).filter(Boolean).length;
  }
  show(10);outputs.shelves=lit();
  show(16,'100');outputs.drawer=lit();
  show(34,'30 600');outputs.gap=current.note;
  show(44);outputs.sun=current.note;
  show(50,'1 1 1 1');outputs.folded=lit();
  show(2);hit("Справа");outputs.pair=lit();
  show(17,"2024-02-29 1 28");outputs.feb=lit();
  show(22,"2000-01-06");outputs.newMoon=lit();
  show(35);outputs.wind=lit();
  show(46,"0 2026-06-21");outputs.equator=current.note;
  show(49);outputs.dew=current.note;
  show(52);hit("6");outputs.advent=current.note;
  show(61);for(const n of ["1","3","2","4"])hit(n);outputs.secret=current.note;
  show(66,"2024-02-28 2024-03-01");outputs.date=current.note;
  show(82);adjustValue(24);hit("+1");outputs.row=words()[0];
  show(104);hit("128");outputs.binary=current.note;
  show(109);hit("AB");outputs.route=current.note;hit("AC");outputs.isolated=current.note;
  show(119,"30");outputs.echo=current.frames;
  show(125,"XY 1");outputs.symmetry=lit();
  show(136);hit("↻ 2");hit("↻ 4");outputs.wheels=current.note;
  show(139);outputs.domino=current.note;
  show(140,"1 1");hit("←");outputs.bug=current.note;
  show(146);hit("2");hit("3");outputs.winner=words()[0];hit("Новый вопрос");outputs.ready=words()[0];
  show(149);outputs.code=current.note;
  show(155);hit("−1");outputs.tray=words()[0];
  show(160);hit("Подсветить");outputs.hide=lit();
  show(168);hit("№2 −");outputs.stock=words();
  show(173);outputs.breaks=current.note;
  show(202);hit("Запомнить");adjustValue(21);hit("Запомнить");outputs.height=words();
  show(206);outputs.roots=current.note;
  show(208,"1 11-2 3-8");outputs.bloom=lit();
  show(221);outputs.evap=current.note;
  show(226,"0 2 1");outputs.detour=current.note;
  show(227);hit("Добавить цвет");outputs.tiles=lit();
  show(229);hit("Голос 2");outputs.votes=words();
  show(232);hit("Ответили");hit("2");outputs.queue=words();
  show(241);hit("2");hit("4");outputs.teams=current.note;
  show(247);hit("Принесли");hit("Забрали");outputs.books=current.note;
  show(250);hit("+1");outputs.arch=lit();
  return outputs;
 });
 assert.equal(exercises.shelves,12);
 assert.equal(exercises.drawer,30);
 assert.match(exercises.gap,/300 мм/);
 assert.match(exercises.sun,/640/);
 assert.equal(exercises.folded,0);
 assert.equal(exercises.pair,24);
 assert.equal(exercises.feb,3);
 assert.ok(exercises.newMoon<5);
 assert.equal(exercises.wind,44);
 assert.match(exercises.equator,/12\.00 → 12\.00/);
 assert.match(exercises.dew,/12\.9 °C/);
 assert.match(exercises.advent,/6/);
 assert.match(exercises.secret,/Решено/);
 assert.match(exercises.date,/000002/);
 assert.equal(exercises.row,'25');
 assert.match(exercises.binary,/198/);
 assert.match(exercises.route,/AC → CE → ED/);
 assert.match(exercises.isolated,/нет/);
 assert.equal(exercises.echo,175);
 assert.equal(exercises.symmetry,4);
 assert.match(exercises.wheels,/открыт/);
 assert.match(exercises.domino,/5/);
 assert.match(exercises.bug,/край/);
 assert.equal(exercises.winner,'2');
 assert.equal(exercises.ready,'0');
 assert.match(exercises.code,/месте — 1.*месте — 2/);
 assert.equal(exercises.tray,'1');
 assert.equal(exercises.hide,0);
 assert.deepEqual(exercises.stock,['7','1','4','9']);
 assert.match(exercises.breaks,/Разрывов — 2.*200 мкс/);
 assert.deepEqual(exercises.height,['21','6','9','11','14','21']);
 assert.match(exercises.roots,/15 \/ 13 \/ 11 \/ 7/);
 assert.equal(exercises.bloom,1);
 assert.match(exercises.evap,/38 и 16/);
 assert.match(exercises.detour,/0 → 8 → 9 → 10 → 2/);
 assert.equal(exercises.tiles,5);
 assert.deepEqual(exercises.votes,['8','4','5']);
 assert.deepEqual(exercises.queue,['7','1','2']);
 assert.match(exercises.teams,/Все готовы/);
 assert.match(exercises.books,/13/);
 assert.equal(exercises.arch,30);
 await choose(157);
 await L('args').fill('FF0000 00FF00 0000FF');
 await L('save').click();
 assert.deepEqual(await page.evaluate(async()=>Array.from(new Uint8Array(await blob.arrayBuffer()).slice(0,9))),
  [3,1,50,248,0,7,224,0,31]);
 await L('play').click();
 await page.waitForFunction(()=>document.getElementById('step').valueAsNumber>=1);
 await L('next').click();
 assert.equal(await L('play').getAttribute('aria-pressed'),'false');
 await page.getByText('Параметры проекта',{exact:true}).click();
 await L('draftSave').click();
 const draft=await page.evaluate(async()=>JSON.parse(await blob.text()));
 assert.deepEqual(draft,{format:'firelamp-studio-1',id:157,raw:'FF0000 00FF00 0000FF'});
 const readDraft=source=>L('draftOpen').setInputFiles({name:'draft.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(source))});
 await L('category').selectOption('1');
 assert.equal(await L('project').inputValue(),'26');
 await readDraft(draft);
 await page.waitForFunction(()=>document.getElementById('draftResult').textContent.includes('157'));
 assert.equal(await L('project').inputValue(),'157');
 assert.equal(await L('args').inputValue(),draft.raw);
 await readDraft({...draft,raw:'<invalid>'});
 await page.waitForFunction(()=>document.getElementById('draftResult').textContent.includes('Проверьте'));
 assert.equal(await L('args').inputValue(),draft.raw);
 await choose(154);
 await L('print').evaluate(()=>{window.print=()=>{}});
 await L('print').click();
 assert.equal(await L('grid').locator('td').count(),80);
 await choose(829);
 await L('args').fill('0,0,2 1,0,3');
 await L('geometry').click();
 const pair=await page.evaluate(async()=>JSON.parse(await blob.text()));
 assert.ok(pair.path.some((n,i)=>n===4&&pair.path[i+1]===6),'opposite edges account for rotations');
 await choose(831);
 const faces=await page.evaluate(()=>current.model);
 for(let i=0;i<24;i++){
  let x=faces.path[i]%6,y=Math.floor(faces.path[i]/24);
  for(let j=0;j<faces.rotations[Math.floor(i/6)];j++)[x,y]=[5-y,x];
  assert.deepEqual([x,y],[i%6,2]);
 }
 await choose(832);
 assert.deepEqual(await page.evaluate(()=>current.model.layers),[0,1,2]);
 assert.ok(await page.evaluate(()=>current.model.points.every(p=>{
  const at=3+(p.z*10*current.w+p.address)*2;
  return ((current.data[at]<<8)|current.data[at+1])===((38>>3)<<11|(238>>2)<<5|180>>3);
 })));
 await choose(833);
 assert.ok(await page.evaluate(()=>current.model.points.every(p=>{
  const frame=Math.round(119*p.distance/Math.max(...current.model.points.map(q=>q.distance)));
  return current.data[3+2*(frame*current.w+p.address)]>=224;
 })));
 await choose(108);
 assert.equal(await page.evaluate(()=>Array.from({length:100},(_,i)=>current.data[3+2*i]).filter(Boolean).length),28);
 await choose(113);
 assert.equal(await page.evaluate(()=>Array.from({length:100},(_,i)=>current.data[3+2*(100*(current.frames-1)+i)]).filter(Boolean).length),1);
 for(const [id,args] of [[17,'2025-02-29'],[35,'0 0 0 0 0 0 0 0'],[110,'2 7'],[151,'23 12 35'],[829,'0,0,1 2,2,3'],
    [831,'12 3 0 0 0 0'],[832,'0,0,0 / 0,0,0'],[833,'1,10,2']]){
   await choose(id);await L('args').fill(args);
   assert.ok(await L('save').isDisabled(),String(id));
   assert.ok(await L('issue').textContent());
 }
 assert.deepEqual(errors,[]);
 console.log('254 DIY projects, RGB565 decoder, teaching models, axial edges, cube rotations, XYZ layers and branch distances OK');
}
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await b.newPage();
  await atlas(p);
  await planner(p);
  await studio(await b.newPage());
  await stream(await b.newPage());
  await signals(await b.newPage());
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
