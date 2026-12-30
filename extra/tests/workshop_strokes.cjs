// Run against both the firmware panel and the Android WebView assets.
module.exports=async page=>{
 await page.evaluate(()=>{
  const ok=(test,message)=>{if(!test)throw Error(message)};
  const root=document.createElement('div');document.body.append(root);
  root.innerHTML='<input id="size" value="16">'+FrameBook.markup+LampSigns.markup;
  const $=id=>root.querySelector('#'+id),book=FrameBook.mount($,()=>{},()=>{},null,()=>{});
  const black='#000000',red='#ff0000',green='#00ff00';
  const frame=(ms=180,color=black)=>({c:Array(256).fill(color),ms,lock:false});
  const repeat=$('repeat');$('wrap').checked=true;$('wrap').onchange();repeat.setPointerCapture=()=>{};
  repeat.getBoundingClientRect=()=>({x:0,y:0,width:320,height:160});
  $('ink').value=red;
  for(const [a,b] of [[155,165],[165,155]]){
   repeat.onpointerdown({pointerId:1,clientX:a,clientY:55});
   repeat.onpointermove({pointerId:1,clientX:b,clientY:55});repeat.onpointerup();
   ok(book.preview().every((v,i)=>v===([80,95].includes(i)?red:black)),'373 only paint seam neighbours');
   $('undoFrame').click();ok(book.preview().every(v=>v===black),'373 undo');
  }
  book.touch(.01,.01,{},true);book.touch(.99,.01,{},false);book.end();
  ok(book.preview().slice(0,16).every(v=>v===red),'373 regular long stroke');
  const frames=[frame(),frame(),frame()];
  frames[1].c[0]=red;frames[2].c[0]=green;book.load(frames);
  $('ghost').checked=true;$('brush').value='pick';book.touch(.01,.01,{},true);book.end();
  ok($('ink').value===red&&$('cursor').textContent.includes('Кадр 2'),'365 next layer on empty cell');
  const choices=$('pickLayers').querySelectorAll('button');
  ok(choices.length===3,'365 three layers');
  for(const [k,color] of [black,green,red].entries()){
   choices[k].click();ok($('ink').value===color&&$('cursor').textContent.includes('RGB332 '+FrameBook.pack(color)),'365 layer '+k);
  }
  $('ghost').checked=false;$('ghost').onchange();
  $('blink').checked=true;
  for(const [count,color,ms,expected] of [[2,'#ffffff',70,16],[4,'#ffffff',70,16],[2,'#0000ff',70,16],[2,black,70,0],[2,'#ffffff',1500,0]]){
   const cycle=Array.from({length:count},(_,i)=>frame(ms));
   for(let k=1;k<count;k+=2)for(let i=0;i<64;i++)if(i%16<4)cycle[k].c[i]=color;
   book.load(cycle);
   ok(book.image(0).filter(v=>v==='#ffe544').length===expected,'370 '+[count,color,ms]);
   ok(book.image(0,false).every(v=>v===black),'370 no overlays in transmission');
  }
  $('blink').checked=false;
  const dots=[frame(),frame(),frame()];dots[1].c[18]=red;book.load(dots);$('fault').click();
  ok($('faultList').textContent.includes('Кадр 2')&&$('faultList').textContent.includes('2, 1'),'360 coordinates');
  $('faultList').querySelector('button').click();ok(book.image(0)[18]==='#ff0022','360 navigate');
  $('brush').value='erase';$('ink').value=red;book.touch(.15,.08,{},true);book.end();
  ok(!$('faultList').querySelector('button'),'360 fix');
  const many=[frame(),frame(),frame()];many[1].c.fill(red);book.load(many);
  ok($('faultList').querySelectorAll('button').length===7,'360 bounded page');
  $('faultList').lastChild.click();ok($('faultList').textContent.includes('6, 0'),'360 next page');
  $('fault').click();
  for(const holes of [true,false]){
   const pattern=frame(180,green);pattern.c[0]=red;pattern.c[17]=black;book.load([pattern]);
   $('stampHoles').checked=holes;$('brush').value='region';book.touch(.01,.01,{},true);book.touch(.15,.15,{},false);book.end();
   $('pickStamp').click();book.touch(.51,.51,{},true);book.end();
   ok(book.preview()[136]===red&&book.preview()[153]===(holes?green:black),'366 transparent vs opaque');
  }
  root.remove();
 });
 await page.evaluate(()=>{
  const ok=(v,message)=>{if(!v)throw Error(message)};
  const root=document.createElement('div');root.innerHTML=LampSigns.markup;
  const $=id=>root.querySelector('#'+id),ctx=document.createElement('canvas').getContext('2d');
  let calls=[],dots=[];
  ctx.fillText=(...args)=>calls.push(args);ctx.fillRect=(...args)=>dots.push(args);
  const draw=LampSigns.mount($,ctx,()=>{});
  function show(id,msg,t=0){$('message').value=msg;calls=[];dots=[];draw(id,t);return $('signValue').textContent}
  ok(show(392,'23°C · °С · °F')==='23℃ · ℃ · ℉','392 compact units');
  ok(calls[1][0]==='°C'&&calls[1][3]>0&&calls[1][3]<ctx.measureText('°C').width,'392 actual compact width');
  const motion=mark=>Array.from({length:180},(_,i)=>{show(394,'AA'+mark+'BB',i/20);return calls[0][1]});
  const stop=arr=>arr.filter((x,i)=>x===arr[i-1]);
  const point=stop(motion('.')),dash=stop(motion('—'));
  ok(point.length>=6&&dash.length>point.length&&dash[0]<point[0],'394 pause before period, longer after dash');
  $('glyph').children[0].click();
  for(const [word,count] of [['ААА',3],['БАБ',1],['БББ',0]]){
   show(393,word);ok(dots.length===1+count,'396 glyph in '+word);
  }
  // Curved text uses a separate offscreen canvas. Its source must also respect the edited font.
  let arc='';
  ctx.drawImage=canvas=>{if(!arc)arc=canvas.toDataURL()};
  show(391,'АБ',3);const custom=arc;arc='';
  const next=document.createElement('div');next.innerHTML=LampSigns.markup;
  LampSigns.mount(id=>next.querySelector('#'+id),ctx,()=>{});
  ok(next.querySelector('#glyph button').getAttribute('aria-pressed')==='true','396 persist drawing');
  $('glyphClear').click();show(391,'АБ',3);ok(arc!==custom,'396 curved text');
  show(393,'ААА');ok(dots.length===1&&calls[0][0]==='ААА','396 restore font');
  const NativeDate=Date;
  try{
   window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[2026,4,3,7,8,9]))}};
   ok(show(398,'')==='7:08:09 · 03.05','398 date');
   $('monthZero').checked=false;$('hZero').checked=true;
   ok(show(398,'')==='07:08:09 · 03.5','398 independent fields');
   $('dayZero').checked=false;ok(show(380,'')==='3.5.2026','398 calendar formatting');
   $('showDate').checked=false;ok(show(398,'')==='07:08:09','398 time only');
  }finally{window.Date=NativeDate}
 });
};
