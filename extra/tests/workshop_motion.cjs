// Fresh clock and canvas for each panel. Only the iframe's animation loop is driven manually.
module.exports=async page=>{
 const issues=await page.evaluate(async()=>{
  const issues=[],ok=(condition,msg)=>{if(!condition)issues.push(msg)};
  const frame=document.createElement('iframe');document.body.append(frame);
  const win=frame.contentWindow,doc=win.document;
  try{
   for(const name of ['motion','chroma','framebook','signage','pixel-games','workshop']){
    const script=doc.createElement('script');script.src=new URL(name+'.js',location.href);
    await new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=()=>reject(Error(name));doc.head.append(script)});
   }
   const root=doc.createElement('div');doc.body.append(root);
   root.innerHTML='<input id="size" value="16">'+win.FrameBook.markup+win.LampSigns.markup;
   const $=id=>root.querySelector('#'+id),black='#000000',red='#ff0000';
   const book=win.FrameBook.mount($,()=>{},()=>{},null,()=>{});
   const dot=(x,y)=>{book.touch(x,y,{},true);book.end()};
   $('linkFrame').click();$('steady').click();$('ink').value=red;dot(.01,.01);
   ok(book.all().every(f=>f.c[0]===red),'352 linked copies after stabilizing');
   $('undoFrame').click();dot(.01,.01);
   ok(book.all().every(f=>f.c[0]===red),'352 link survives undo');
   $('cloneFrame').click();dot(.08,.01);
   ok(book.all()[0].c[1]===black,'352 independent clone');
   $('moveFrame').click();$('linkFrame').click();$('frames').firstChild.click();$('steady').click();
   $('frames').lastChild.click();$('ink').value='#00ff00';dot(.01,.01);
   const [original,,moved,sibling]=book.all();
   ok(original.c[0]===red&&moved.c[0]==='#00ff00'&&sibling.c[0]===moved.c[0]&&moved.c[1]===red,'352 align a shared moving buffer once');
   const source=doc.createElement('canvas');source.width=source.height=16;
   const paint=source.getContext('2d');paint.fillStyle=red;paint.fillRect(0,0,8,16);
   const file=new File([await new Promise(resolve=>source.toBlob(resolve))],'half.png',{type:'image/png'});
   async function waitUntil(test){
    for(let i=0;i<200;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,10))}
    throw Error('PNG import timed out');
   }
   await waitUntil(()=>!$('sheet').disabled);
   const dt=new DataTransfer();dt.items.add(file);$('sheet').files=dt.files;$('sheet').onchange();
   await waitUntil(()=>book.all().length===5);
   const imported=book.all()[4];
   const hist=()=>{$('hist').click();return $('histOut').textContent};
   ok(imported.transparent==='0000000011111111'.repeat(16),'325 keep separate transparency mask');
   book.load([imported]);
   ok(hist()==='#ff0000 100.0%','325 transparent half excluded after reload');
   ok(book.image(0,false)[8]===black,'325 emit RGB black for unlit pixels');
   $('ink').value=black;dot(.55,.02);
   ok(hist()==='#ff0000 99.2% · #000000 0.8%','325 count explicit black');
   $('undoFrame').click();$('moveFrame').click();
   ok(hist()==='#ff0000 100.0%'&&book.all()[0].transparent?.[0]==='1','325 preserve alpha during undo and shift');
   book.load([{c:Array(256).fill(black),ms:100,transparent:'1'.repeat(256)}]);
   ok(!hist().includes('%')&&!hist().includes('NaN'),'325 no visible pixels');
   book.load([{c:Array(256).fill(black),ms:100},{c:Array(256).fill(red),ms:300}]);
   ok(hist()==='#ff0000 75.0% · #000000 25.0%','325 old clips and time weighting');
   // Saving a clip and resizing it on reopening must preserve the holes.
   const key='firelamp.clips.v1',prior=win.localStorage.getItem(key);
   try{
    win.localStorage.removeItem(key);
    root.insertAdjacentHTML('beforeend','<button id="tab-editor"></button>'+win.LampGallery.markup);
    win.LampGallery.mount($,()=>{},book,()=>{},{name:'test'});book.load([imported]);
    $('artName').value='Трафарет';$('archive').click();
    $('size').value='8';$('artList').querySelector('button').click();
    ok(hist()==='#ff0000 100.0%'&&book.all()[0].transparent==='00001111'.repeat(8),'325 mask in resized album copy');
   }finally{
    if(prior===null)win.localStorage.removeItem(key);else win.localStorage.setItem(key,prior);
   }
   const ctx=doc.createElement('canvas').getContext('2d'),calls=[];
   ctx.fillText=(value,x,y)=>calls.push([value,y]);
   const draw=win.LampSigns.mount($,ctx,()=>{});
   $('scores').value='А 1,Б 2,В 3,Г 4,Д 5,Е 99';draw(389,0);calls.length=0;draw(389,1);
   ok(calls.length===10&&calls[0][0]==='Е'&&calls[1][0]==='99'&&calls.at(-1)[0]==='2','389 rank before limiting list');
   root.remove();

   let time=0,raf;
   win.requestAnimationFrame=cb=>{raf=cb;return 1};win.performance.now=()=>time;
   win.openWorkshop({kind:'demo'});
   const w=id=>doc.getElementById('workshop-host').shadowRoot.getElementById(id);
   const tick=(dt=100)=>{time+=dt;raf(time)};
   const seek=t=>{w('seek').value=t;w('seek').oninput();tick()};
   const screen=w('surface');
   w('tab-show').click();w('span').value=3;w('append').click();w('append').click();
   w('parts').value='dialog';w('parts').onchange();w('lag').value=1;
   function lanes(t){
    seek(t);const ctx=screen.getContext('2d');
    return [0,240].map(x=>ctx.getImageData(x,0,240,480).data);
   }
   const same=(a,b)=>a.every((v,i)=>v===b[i]);
   const a=lanes(.1),aa=lanes(.9),pause=lanes(3.5),b=lanes(4.1),bb=lanes(4.9);
   ok(!same(a[0],aa[0])&&same(a[1],pause[1]),'334 A moves while B is muted');
   ok(!same(b[1],bb[1])&&same(b[0],pause[0])&&w('position').textContent.includes('Б № 2'),'334 B follows the queue while A is muted');
   w('parts').value='single';w('parts').onchange();
   w('from').value=1;w('to').value=1;w('times').value=2;w('loop').click();
   for(const t of [2,6]){seek(t);w('marker').click()}
   w('applyMarks').click();
   const spans=Array.from(w('queueList').children,li=>li.textContent.match(/([\d.]+) с/)[1]);
   ok(w('seek').max==='9'&&spans.join(',')==='2,4,3','336 each repetition has its own duration');
   w('tab-motion').click();screen.setPointerCapture=()=>{};
   const {left,top,width,height}=screen.getBoundingClientRect();
   function tap(x){screen.onpointerdown({clientX:left+x*width,clientY:top+.5*height,pointerId:1});screen.onpointerup()}
   w('track').click();time+=10;tap(.1);time+=2000;tap(.9);w('track').click();
   const proto=win.CanvasRenderingContext2D.prototype,arc=proto.arc,points=[];
   proto.arc=function(x,y,...args){
    if(this.fillStyle==='#fffbd7'&&args[0]===5)points.push(Math.round(x));
    return arc.call(this,x,y,...args);
   };
   tick(1000);tick(900);tick(120);
   ok(points.join(',')==='10,10,90','347 keep the last observed point through a pause');
  }finally{frame.remove()}
  return issues;
 });
 if(issues.length)throw Error(issues.join('\n'));
};
