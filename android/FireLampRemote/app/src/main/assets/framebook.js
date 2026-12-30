'use strict';
window.FrameBook=(()=>{
 const black='#000000',clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
 const rgb=LampColor.rgb,hex=LampColor.hex;
 // Full transparency travels with the pixel through transforms, linked copies and undo.
 // The display and the lamp continue to receive ordinary RGB colours.
 const hole='#00000000',rgbOnly=v=>v===hole?black:v,unlit=v=>v===black||v===hole;
 function decodePixels(pixels){
  return Array.from({length:pixels.length/4},(_,i)=>{
   const k=4*i,alpha=pixels[k+3]/255;
   if(!alpha)return hole;
   return hex([pixels[k]*alpha,pixels[k+1]*alpha,pixels[k+2]*alpha]);
  });
 }
 const eq=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
 function shift(c,n,x,y){
  return c.map((_,i)=>c[((Math.floor(i/n)-y)%n+n)%n*n+((i%n-x)%n+n)%n]);
 }
 function fill(c,n,start,value,wrap){
  const original=c[start];if(original===value)return;
  const stack=[start];
  while(stack.length){
   const i=stack.pop();if(c[i]!==original)continue;
   c[i]=value;
   if(i>=n)stack.push(i-n);
   if(i+n<c.length)stack.push(i+n);
   if(i%n)stack.push(i-1);else if(wrap)stack.push(i+n-1);
   if(i%n<n-1)stack.push(i+1);else if(wrap)stack.push(i-n+1);
  }
 }
 function resize(colors,n,m){
  const sample=x=>Math.floor((x+.5)*n/m);
  return Array.from({length:m*m},(_,i)=>colors[sample(Math.floor(i/m))*n+sample(i%m)]);
 }
 function pack(c){const [r,g,b]=rgb(c);return (r&224)|((g&224)>>3)|(b>>6)}
 function unpack(v){return hex([(v>>5)*255/7,((v>>2)&7)*255/7,(v&3)*85])}
 function duration(frames,total){
  const open=frames.filter(f=>!f.lock),room=frames.filter(f=>f.lock).reduce((sum,f)=>sum-f.ms,total);
  if(!open.length||room<20*open.length||room>60000*open.length)throw Error('Проверьте длительность и закреплённые паузы');
  let used=0,rest=open.reduce((v,f)=>v+f.ms,0);
  for(let i=0;i<open.length;i++){
   const left=open.length-i-1,free=room-used;
   const ms=clamp(Math.round(free*open[i].ms/rest),Math.max(20,free-left*60000),Math.min(60000,free-left*20));
   rest-=open[i].ms;open[i].ms=ms;used+=ms;
  }
 }
 function collapse(frames){
  const out=[];
  for(const item of frames){
   const prev=out[out.length-1];
   if(prev&&!prev.lock&&!item.lock&&prev.ms+item.ms<=60000&&eq(prev.c,item.c))prev.ms+=item.ms;
   else out.push({...item});
  }return out;
 }
 const markup=`
 <div class="row"><button id="grab">Снять кадр</button><button id="blank">Чистый</button><button id="linkFrame">Связанная копия</button><button id="cloneFrame">Копия</button><button id="undoFrame">Отменить</button></div>
 <div id="frames" class="row"></div>
 <p id="flashAlert" hidden role="status"></p><div class="row"><button id="playBook" class="go">Смотреть</button><button id="deleteFrame">Удалить</button><label>мс <input id="ms" type="number" value="180" min="20" max="60000"></label><label><input type="checkbox" id="lock"> Закрепить паузу</label></div>
 <div class="row"><input type="color" id="ink" value="#ff9052"><select id="brush" aria-label="Кисть">
 <option value="dot">Карандаш</option><option value="erase">Ластик по цвету</option><option value="pour">Заливка</option><option value="pick">Пипетка</option><option value="region">Выделение</option><option value="stamp">Штамп</option><option value="pen">Наклон пера</option></select>
 <select id="mirror" aria-label="Отражение"><option>Без зеркала</option><option>По X</option><option>По Y</option><option>По обеим</option></select></div>
 <div class="row"><label><input type="checkbox" id="wrap"> Цилиндр</label><label><input type="checkbox" id="ghost"> Соседи</label>
 <label><input type="checkbox" id="fault"> Дефекты</label><label><input type="checkbox" id="blink"> Инверсии</label></div>
 <canvas id="repeat" hidden></canvas>
 <output id="cursor"></output>
 <div class="row" id="pickLayers" hidden></div>
 <div class="row" id="faultList" aria-label="Одиночные отличия" hidden></div>
 <details><summary>Выделение, движение и кисти</summary>
 <p>Выберите инструмент «Выделение» и протяните прямоугольник. Без выделения используется весь кадр. Координаты с нуля.</p>
 <label><input type="checkbox" id="stampHoles" checked> Чёрный в штампе прозрачный</label>
 <div class="row"><button id="deselect">Весь кадр</button><button id="outline">Обводка</button><button id="pickStamp">Запомнить штамп</button><button id="quarter">Плитка ↻</button></div>
 <div class="row">Центр X <input id="cx" type="number" value="7" min="-64" max="64"> Y <input id="cy" type="number" value="7" min="-64" max="64"><button id="pivot">Вращать ↻</button></div>
 <div class="row">Сдвиг X <input id="dx" type="number" value="1" min="-64" max="64"> Y <input id="dy" type="number" value="0" min="-64" max="64"><button id="moveFrame">Сдвинуть</button></div>
 <div class="row">Шаги <input id="steps" type="number" value="4" min="2" max="12"><button id="tween">Промежуточные кадры</button><button id="steady">Стабилизировать по области</button></div>
 <div class="row"><button id="mask">Маска из светлых точек</button><button id="unmask">Убрать маску</button>
 <button id="replace">Заменить оттенок</button><label>±° <input type="number" id="radius" min="0" max="180" value="15"></label></div>
 <p>Для замены выберите исходный цвет пипеткой, затем новый в палитре кисти. Изменятся все кадры внутри маски.</p>
 </details>
 <details><summary>Монтаж и проверка клипа</summary>
 <div class="row"><button id="collapse">Склеить повторы</button><label>Оставить <input type="number" id="nKeep" min="2" max="64" value="4"></label><button id="keep">Ключевые кадры</button></div>
 <div class="row">Всего мс <input type="number" id="total" min="20" max="360000" value="3000"><button id="stretch">Растянуть</button></div>
 <div class="row"><button id="hist">Статистика цветов</button><output id="histOut"></output></div>
 <p id="budget"></p><button id="reel">Цикл RGB332 на Pro</button>
 <canvas id="rounded"></canvas>
 <p>Оригинал и RGB332. Автономный цикл показывает все кадры с одной паузой, взятой из текущего кадра.</p>
 </details>
 <details><summary>Фото, лист спрайтов и PNG</summary>
 <p>Укажите размер сетки, одинаковое внешнее поле и промежуток в пикселях.</p>
 <div class="row">Столбцы <input type="number" id="cols" value="1" min="1" max="16"> Строки <input type="number" id="rows" value="1" min="1" max="16"> Поле <input type="number" id="pad" value="0" min="0" max="512"> Зазор <input type="number" id="gap" value="0" min="0" max="512"></div>
 <label><input type="checkbox" id="letterbox"> Сохранить пропорции в квадрате</label>
 <p>Края кадра в процентах от исходного снимка</p>
 <div class="row">
 <label>Слева <input type="number" id="cropLeft" min="0" max="99" value="0"></label>
 <label>Справа <input type="number" id="cropRight" min="0" max="99" value="0"></label>
 <label>Сверху <input type="number" id="cropTop" min="0" max="99" value="0"></label>
 <label>Снизу <input type="number" id="cropBottom" min="0" max="99" value="0"></label>
 </div>
 <div class="row"><button id="reframe" disabled>Снова из оригинала</button>
 <button id="fullPhoto">Всё фото</button><button id="cancelCrop">Отменить правки</button></div>
 <p>Каждая обрезка добавляет кадр. Чтобы убрать его, нажмите «Отменить» в списке кадров.</p>
 <button id="reduce" hidden>Уменьшить фото локально</button>
 <output id="scaleHelp"></output><input type="file" id="sheet" accept="image/png,image/jpeg">
 <p>Чтобы вернуться к фото позднее, сохраните оригинал с параметрами. Фото вместе с метаданными останется в приложении на этом устройстве и будет доступно всем его пользователям. В перенос и экспорт альбома оригиналы не входят.</p>
 <button id="savePhoto" disabled>Сохранить оригинал</button>
 <div id="photoList" hidden>
 <label>Фото на устройстве<select id="storedPhoto" style="display:block;max-width:100%"></select></label>
 <div class="row"><button id="loadPhoto">Открыть оригинал</button><button id="deletePhoto">Удалить</button></div>
 <div id="deleteCheck" hidden><p>Удалить выбранный оригинал и настройки обрезки? Готовые кадры останутся.</p>
 <button id="confirmDeletePhoto">Удалить оригинал</button> <button id="keepPhoto">Отмена</button></div>
 </div><output id="photoStatus" role="status"></output>
 <p>Порог силуэта <input type="range" id="threshold" max="255" value="120"><button id="binary">Применить силуэт</button></p>
 <button id="contact">Нумерованный лист PNG</button><div id="sheetOutput"></div>
 </details>`;
 // Only an explicit save writes the original. A crop edit updates metadata
 // without rewriting the Blob. Deleting a source removes both in one transaction.
 function photoStore(op,id,blob,settings){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('FireLampPhotos',1);
   req.onupgradeneeded=()=>{
    req.result.createObjectStore('originals');
    req.result.createObjectStore('settings',{keyPath:'id'});
   };
   req.onerror=()=>reject(req.error);
   req.onsuccess=()=>{
    const db=req.result;
    try{
     const tx=db.transaction(['originals','settings'],op==='load'||op==='list'?'readonly':'readwrite');
     const images=tx.objectStore('originals'),recipes=tx.objectStore('settings');
     let result,meta;
     if(op==='list')meta=recipes.getAll();
     if(op==='load'){result=images.get(id);meta=recipes.get(id)}
     if(op==='save'){
      if(blob)images.add(blob,id);
      else{
       const key=images.getKey(id);
       key.onsuccess=()=>{if(key.result===undefined)tx.abort()};
      }
      recipes.put({id,...settings});
     }
     if(op==='delete'){images.delete(id);recipes.delete(id)}
     tx.oncomplete=()=>resolve([result?.result,meta?.result]);
     tx.onabort=()=>reject(tx.error);
    }catch(e){reject(e)}finally{db.close()}
   };
  });
 }
 function mount($,say,grab,send,saveFile,panel={}){
  const num=id=>{let e=$(id);return Math.round(clamp(+e.value,+e.min,+e.max))};
  const side=()=>+$('size').value;
  let n=side(),frames=[],index=0,play=false,origin=0,mask=null,stamp=null,area=null,lastColor='',undo=[],drag=null;
  const frame=c=>({c,ms:180,lock:false}),now=()=>frames[index],empty=()=>Array(n*n).fill(black);
  frames=[frame(empty())];
  const copy=c=>c.slice(),bounds=()=>area||[0,0,n-1,n-1];
  function each(fn){
   const [a,b,x,y]=bounds();
   for(let j=b;j<=y;j++)for(let i=a;i<=x;i++)fn(j*n+i,i,j);
  }
  function backup(){
   const aliases=new Map();
   undo.push({n,index,frames:frames.map(f=>{
    if(!aliases.has(f.c))aliases.set(f.c,copy(f.c));return {...f,c:aliases.get(f.c)};
   })});if(undo.length>10)undo.shift();
  }
  const total=()=>frames.reduce((s,f)=>s+f.ms,0);
  function view(canvas,c,w=n,h=n){
   if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
   const g=canvas.getContext('2d');
   c.forEach((v,i)=>{g.fillStyle=rgbOnly(v);g.fillRect(i%w,Math.floor(i/w),1,1)});
  }
  const both=(a,b)=>Array.from({length:n},(_,i)=>a.slice(i*n,i*n+n).concat(b.slice(i*n,i*n+n))).flat();
  let inversions=null,faultPage=0;
  function single(j,i){
   const len=frames.length,prev=frames[(j+len-1)%len].c[i];
   return len>=3&&prev!==frames[j].c[i]&&prev===frames[(j+1)%len].c[i];
  }
  function showFaults(){
   const list=$('faultList');list.hidden=!$('fault').checked;
   list.replaceChildren();if(list.hidden)return;
   const hits=[],size=6;
   frames.forEach((f,j)=>f.c.forEach((_,i)=>{if(single(j,i))hits.push(j*n*n+i)}));
   faultPage=clamp(faultPage,0,Math.max(0,Math.ceil(hits.length/size)-1));
   const start=faultPage*size;
   list.append(hits.length?'Отличий '+hits.length:'Одиночных отличий нет');
   function add(label,fn){
    const b=document.createElement('button');b.textContent=label;b.onclick=fn;list.append(b);
   }
   for(const hit of hits.slice(start,start+size)){
    const j=Math.floor(hit/(n*n)),x=hit%n,y=Math.floor(hit/n)%n;
    add('Кадр '+(j+1)+' · '+x+', '+y,()=>{index=j;play=false;area=null;refresh()});
   }
   if(start)add('Назад',()=>{faultPage--;showFaults()});
   if(start+size<hits.length)add('Ещё',()=>{faultPage++;showFaults()});
  }
  $('fault').onchange=()=>{faultPage=0;showFaults()};
  function blinkMap(){
   const period=total();
   return now().c.map((_,i)=>{
    let count=0,previous=frames[frames.length-1].c[i];
    for(const frame of frames){
     const current=frame.c[i];
     if(current!==previous){
      const a=rgb(current),b=rgb(previous);
      if(a.some((v,k)=>Math.abs(v-b[k])>120))count++;
     }
     previous=current;
    }
    // Include the loop seam. Mark at least three strong changes per second.
    return count>=2&&count*1000>=3*period;
   });
  }
  function clearLayers(){$('pickLayers').hidden=true;$('pickLayers').replaceChildren()}
  $('ghost').onchange=$('brush').onchange=clearLayers;
  function pick(x,y){
   const at=y*n+x,len=frames.length,list=$('pickLayers');
   clearLayers();
   const labels=['Текущий','Предыдущий','Следующий'];
   const sources=[index,(index+len-1)%len,(index+1)%len];
   const show=$('ghost').checked&&len>1;
   function select(j){
    lastColor=rgbOnly(frames[j].c[at]);$('ink').value=lastColor;
    $('cursor').textContent='Кадр '+(j+1)+' · '+x+', '+y+' · '+lastColor+' · RGB332 '+pack(lastColor);
    Array.from(list.children).forEach((b,k)=>b.setAttribute('aria-pressed',sources[k]===j));
   }
   if(show){
    list.hidden=false;
    sources.slice(0,Math.min(len,3)).forEach((j,k)=>{
     const b=document.createElement('button'),v=frames[j].c[at];
     b.textContent=labels[k]+' · '+(j+1)+' · '+(v===hole?'прозрачно':v);b.style.borderBottom='5px solid '+v;
     b.onclick=()=>select(j);list.append(b);
    });
   }
   let source=index;
   if(show&&unlit(now().c[at])){
    if(!unlit(frames[sources[2]].c[at]))source=sources[2];
    else if(!unlit(frames[sources[1]].c[at]))source=sources[1];
   }
   select(source);
  }
  function refresh(){
   inversions=null;showFaults();clearLayers();
   const f=now();$('ms').value=f.ms;$('lock').checked=!!f.lock;
   const flash=frames.length>1&&frames.some((frame,i)=>{
    if(frame.ms>200)return false;
    const next=frames[(i+1)%frames.length];
    let changed=0;
    for(let j=0;j<frame.c.length;j++){
     if(frame.c[j]===next.c[j])continue;
     const a=rgb(frame.c[j]),b=rgb(next.c[j]);
     if(a.some((v,k)=>Math.abs(v-b[k])>115))changed++;
    }
    return changed>=frame.c.length*.2;
   });
   $('flashAlert').hidden=!flash;
   $('flashAlert').textContent=flash?'Возможны резкие вспышки. Для статичного просмотра выбирайте отдельные кадры.':'';
   $('playBook').textContent=play?'Стоп':flash?'Запустить с мерцанием':'Смотреть';
   const cap=Math.min(64,Math.floor(3840/n/n));
   $('frames').replaceChildren(...frames.map((f,i)=>{
    const a=document.createElement('button');a.textContent=(i+1)+(f.lock?' •':'');
    const fits=i<cap;
    a.dataset.fit=fits?'yes':'no';
    a.title='Кадр '+(i+1)+(fits?' · входит в цикл':' · за пределом цикла');
    a.setAttribute('aria-label',a.title+(f.lock?' · пауза закреплена':''));
    a.style.borderBottom='3px solid '+(fits?'#41c9b0':'#ffb060');
    if(!fits)a.textContent+=' !';
    a.setAttribute('aria-pressed',i===index);a.onclick=()=>{index=i;play=false;refresh()};return a;
   }));
   $('undoFrame').disabled=!undo.length;
   $('budget').textContent=frames.length+' кадров · '+total()+' мс. Автономно до '+cap+' кадров '+n+' × '+n+'.'+
    (frames.length>cap?' За пределом цикла (!) — '+(frames.length-cap)+'.':'');
   $('reel').disabled=!send||frames.length>cap;
   view($('rounded'),both(f.c,f.c.map(v=>unpack(pack(v)))),2*n,n);
   $('repeat').hidden=!$('wrap').checked;if(!$('repeat').hidden)view($('repeat'),both(f.c,f.c),2*n,n);
  }
  function image(time,overlays=true){
   if(play){
    let t=(time-origin)%total();if(t<0)t+=total();
    return (frames.find(f=>(t-=f.ms)<0)||now()).c.map(rgbOnly);
   }
   const c=now().c.map(rgbOnly);
   if(!overlays)return c;
   const prev=frames[(index+frames.length-1)%frames.length].c,next=frames[(index+1)%frames.length].c;
   const ghost=$('ghost').checked,fault=$('fault').checked,blink=$('blink').checked;
   if(blink&&!inversions)inversions=blinkMap();
   for(let i=0;i<n*n;i++){
    if(ghost&&c[i]===black){
     if(!unlit(prev[i]))c[i]='#1d6675';
     if(!unlit(next[i]))c[i]=unlit(prev[i])?'#903973':'#85559f';
    }
    if(fault&&single(index,i))c[i]='#ff0022';
    if(blink&&inversions[i])c[i]='#ffe544';
   }
   if(area)each((i,x,y)=>{if(x===area[0]||x===area[2]||y===area[1]||y===area[3])c[i]='#58ffe8'});
   return c;
  }
  function edit(id,fn){
   $(id).onclick=()=>{try{play=false;backup();fn();refresh()}catch(e){say(e.message)}};
  }
  function insert(c){
   if(c.length!==n*n)throw Error('Размер кадра изменился. Повторите захват.');
   if(frames.length>=64)throw Error('Предел в 64 кадра');
   frames.splice(++index,0,frame(c));
  }
  edit('blank',()=>insert(empty()));
  edit('cloneFrame',()=>insert(copy(now().c)));edit('linkFrame',()=>insert(now().c));
  edit('grab',()=>{insert(grab());say('Кадр добавлен')});
  edit('deleteFrame',()=>{frames.splice(index,1);if(!frames.length)frames.push(frame(empty()));index=Math.min(index,frames.length-1)});
  $('playBook').onclick=()=>{play=!play;origin=performance.now();refresh()};
  $('undoFrame').onclick=()=>{
   const prior=undo.pop();if(!prior)return;
   ({frames,index,n}=prior);$('size').value=n;$('size').dispatchEvent(new Event('input'));
   play=false;area=mask=drag=null;refresh();
  };
  $('size').addEventListener('input',()=>{
   if(n===side())return;
   backup();const cache=new Map();
   for(const f of frames){if(!cache.has(f.c))cache.set(f.c,resize(f.c,n,side()));f.c=cache.get(f.c)}
   n=side();area=mask=drag=null;refresh();
  });
  $('ms').onchange=()=>{backup();now().ms=num('ms');refresh()};
  $('lock').onchange=()=>{backup();now().lock=$('lock').checked;refresh()};
  $('wrap').onchange=refresh;
  function touch(x,y,e,first,column){
   x=clamp(Math.floor(x*n),0,n-1);y=clamp(Math.floor(y*n),0,n-1);
   const brush=$('brush').value,ink=$('ink').value,c=now().c,at=y*n+x;
   // Keep the unwrapped column for interpolation across the two copies.
   if(column===undefined)column=x;
   if(first){
    if(play){play=false;refresh()}
    drag=[x,y,column];
    if(brush!=='pick'&&brush!=='region')backup();
   }else if(!drag)return;
   if(brush==='region'){
    area=[Math.min(drag[0],x),Math.min(drag[1],y),Math.max(drag[0],x),Math.max(drag[1],y)];return;
   }
   if(brush==='pick')return pick(x,y);
   inversions=null;
   const put=(x,y,v)=>{
    if($('wrap').checked)x=((x%n)+n)%n;
    if(x>=0&&y>=0&&x<n&&y<n&&(!mask||mask[y*n+x]))c[y*n+x]=v;
   };
   if(brush==='pour'){
    const tmp=copy(c);fill(tmp,n,at,ink,$('wrap').checked);
    tmp.forEach((v,i)=>{if(!mask||mask[i])c[i]=v});
   }else if(brush==='stamp'){
    if(!stamp)return say('Сначала запомните штамп');
    const holes=$('stampHoles').checked;
    stamp.forEach(([a,b,v])=>{if(v!==hole&&(!holes||v!==black))put(x+a,y+b,v)});
   }else if(brush==='pen'){
    const q=Math.atan2(e.tiltY||0,e.tiltX||0);
    for(let k=-2;k<=2;k++)put(x+Math.round(k*Math.cos(q)),y+Math.round(k*Math.sin(q)),ink);
   }else{
    const m=$('mirror').selectedIndex;
    const steps=Math.max(1,Math.abs(drag[2]-column),Math.abs(drag[1]-y));
    for(let k=1;k<=steps;k++){
     let a=Math.round(drag[2]+(column-drag[2])*k/steps)%n,b=Math.round(drag[1]+(y-drag[1])*k/steps);
     for(let i of m&1?[a,n-1-a]:[a])for(let j of m&2?[b,n-1-b]:[b]){
      if(brush==='erase'){if(c[j*n+i]===ink)put(i,j,black)}else put(i,j,ink);
     }
    }
   }
   drag=[x,y,column];
  }
  function end(){const picked=drag&&$('brush').value==='pick';drag=null;if(!picked)refresh()}
  const repeat=$('repeat');
  function repeatPen(e,first){
   const rect=repeat.getBoundingClientRect(),column=clamp(Math.floor((e.clientX-rect.x)/rect.width*2*n),0,2*n-1);
   touch((column%n+.5)/n,(e.clientY-rect.y)/rect.height,e,first,column);
  }
  repeat.onpointerdown=e=>{repeat.setPointerCapture(e.pointerId);repeatPen(e,true)};
  repeat.onpointermove=e=>{if(drag)repeatPen(e,false)};repeat.onpointerup=repeat.onpointercancel=end;
  $('deselect').onclick=()=>area=null;
  $('mask').onclick=()=>{mask=now().c.map(c=>!unlit(c));say('Маска зафиксирована')};
  $('unmask').onclick=()=>{mask=null;say('Маска снята')};
  $('pickStamp').onclick=()=>{
   stamp=[];const [x,y]=bounds();each((i,a,b)=>stamp.push([a-x,b-y,now().c[i]]));
   area=null;$('brush').value='stamp';
  };
  edit('outline',()=>{
   const old=copy(now().c);
   each((i,x,y)=>{
    const edge=(x&&!unlit(old[i-1]))||(x<n-1&&!unlit(old[i+1]))||(y&&!unlit(old[i-n]))||(y<n-1&&!unlit(old[i+n]));
    if(unlit(old[i])&&edge)now().c[i]=$('ink').value;
   });area=null;
  });
  function transform(source,fn){
   const out=copy(source),clear=source.includes(hole)?hole:black;each(i=>out[i]=clear);
   each((i,x,y)=>{
    const [a,b]=fn(x,y).map(Math.round);
    if(a>=0&&a<n&&b>=0&&b<n)out[b*n+a]=source[i];
   });
   return out;
  }
  function apply(c){now().c.splice(0,n*n,...c);area=null}
  edit('quarter',()=>{
   const [l,t,r,b]=bounds();if(r-l!==b-t)throw Error('Выберите квадрат');
   apply(transform(now().c,(x,y)=>[r-y+t,t+x-l]));
  });
  edit('pivot',()=>{const a=num('cx'),b=num('cy');apply(transform(now().c,(x,y)=>[a-y+b,b+x-a]))});
  edit('moveFrame',()=>apply(shift(now().c,n,num('dx'),num('dy'))));
  edit('tween',()=>{
   let steps=num('steps'),c=now().c;
   if(frames.length+steps>64)throw Error('Слишком много кадров');
   for(let j=1;j<=steps;j++)insert(transform(c,(x,y)=>[x+num('dx')*j/steps,y+num('dy')*j/steps]));
   area=null;
  });
  edit('steady',()=>{
   const ref=now().c;
   for(const source of new Set(frames.map(f=>f.c))){
    if(source===ref)continue;
    let best=Infinity,stable=source;
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
     const test=shift(source,n,i,j);let error=Math.abs(i)+Math.abs(j);
     each(k=>{if(ref[k]!==test[k])error+=10});
     if(error<best){best=error;stable=test}
    }
    source.splice(0,n*n,...stable);
   }area=null;
  });
  edit('replace',()=>{
   if(!lastColor)throw Error('Сначала выберите исходный цвет пипеткой');
   const angle=c=>{const [,a,b]=LampColor.lab(rgb(c));return Math.atan2(b,a)*180/Math.PI};
   const start=angle(lastColor),target=$('ink').value,range=num('radius');
   for(const c of new Set(frames.map(f=>f.c)))c.forEach((v,i)=>{
    if(v===hole)return;
    const d=Math.abs(start-angle(v));
    if((!mask||mask[i])&&(v===lastColor||(v!==black&&Math.min(d,360-d)<=range)))c[i]=target;
   });
  });
  edit('collapse',()=>{frames=collapse(frames);index=0});
  edit('stretch',()=>duration(frames,num('total')));
  edit('keep',()=>{
   const ranks=frames.map((f,i)=>[i,i===0?Infinity:f.c.filter((v,k)=>frames[i-1].c[k]!==v).length]);
   const keep=new Set(ranks.sort((a,b)=>b[1]-a[1]).slice(0,num('nKeep')).map(x=>x[0]));
   frames=frames.filter((f,i)=>keep.has(i));index=0;
  });
  $('hist').onclick=()=>{
   const freq=new Map();let visible=0;
   for(const frame of frames)for(const c of frame.c){
    if(c===hole)continue;
    visible+=frame.ms;freq.set(c,(freq.get(c)||0)+frame.ms);
   }
   $('histOut').textContent=visible?[...freq].sort((a,b)=>b[1]-a[1]).slice(0,10)
    .map(([c,t])=>c+' '+(100*t/visible).toFixed(1)+'%').join(' · '):'Нет видимых точек';
  };
  $('reel').onclick=async()=>{
   try{
    if(!send||frames.length*n*n>3840)throw Error('Уменьшите размер клипа');
    if(now().ms<50)throw Error('На лампе нужно от 50 мс на кадр');
    if(frames.some(f=>f.ms!==now().ms))throw Error('Для автономного показа выберите одинаковые паузы');
    await send({op:'reel',w:n,h:n,n:frames.length,ms:now().ms,peak:48,
     pixels:frames.map(f=>f.c.map(c=>pack(c).toString(16).padStart(2,'0')).join('')).join('')});
    say('Цикл передан на Pro');
   }catch(e){say(e.message)}
  };
  const cropKeys=['cols','rows','pad','gap','cropLeft','cropRight','cropTop','cropBottom'];
  const cropState=()=>({...Object.fromEntries(cropKeys.map(k=>[k,num(k)])),letterbox:$('letterbox').checked});
  const applyCrop=s=>{
   for(const k of cropKeys)$(k).value=s[k];
   $('letterbox').checked=!!s.letterbox;
  };
  const defaults=cropState();
  let lastCrop=defaults,original=null,imageRevision=0,sourceId='',descriptor=null,saving=false;
  const photoMessage=msg=>$('photoStatus').textContent=msg;
  const selected=$('storedPhoto');
  function updatePhoto(){
   $('savePhoto').disabled=saving||!original||!descriptor;
   $('savePhoto').textContent=sourceId?'Сохранить настройки кадра':'Сохранить оригинал';
   $('reframe').disabled=saving||!original;
   for(const k of ['sheet','storedPhoto','loadPhoto','deletePhoto','confirmDeletePhoto'])$(k).disabled=saving;
  }
  async function sources(preferred=''){
   const [,items]=await photoStore('list');
   selected.replaceChildren(...items.sort((a,b)=>b.saved-a.saved).map(s=>
    new Option(new Date(s.saved).toLocaleString('ru-RU')+' · '+s.dimensions,s.id)));
   if(preferred)selected.value=preferred;
   $('photoList').hidden=!items.length;
  }
  async function managePhoto(op){
   if(saving)return;
   const id=selected.value;
   saving=true;updatePhoto();$('deleteCheck').hidden=true;
   try{
    if(op==='save'){
     if(!original||!descriptor)return;
     // Persist the last successfully rendered recipe, never half-edited fields.
     const photoId=sourceId||Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
     await photoStore('save',photoId,sourceId?null:original.slice(0,original.size,original.type),
      {...descriptor,crop:lastCrop,saved:Date.now()});
     sourceId=photoId;
     await sources(photoId);photoMessage('Сохранены оригинал и настройки последнего кадра.');
    }else if(op==='load'){
     const [blob,meta]=await photoStore('load',id);
     if(!meta||!(blob instanceof Blob))throw Error();
     imageRevision++;sourceId=id;original=blob;descriptor=meta;
     applyCrop(lastCrop=meta.crop);$('sheet').value='';$('scaleHelp').textContent='';
     $('reduce').hidden=!meta.reduce;
     photoMessage('Оригинал открыт. Проверьте края и добавьте новый кадр.');
    }else if(op==='delete'){
     await photoStore('delete',id);
     if(sourceId===id){
      imageRevision++;sourceId='';original=descriptor=null;
      $('sheet').value='';$('scaleHelp').textContent='';$('reduce').hidden=true;
      applyCrop(lastCrop=defaults);
     }
     await sources();photoMessage('Оригинал и его настройки удалены.');
    }else await sources();
   }catch{
    photoMessage('Хранилище фото недоступно. Проверьте свободное место. Можно продолжить без сохранения.');
   }finally{saving=false;updatePhoto()}
  }
  $('savePhoto').onclick=()=>managePhoto('save');
  $('loadPhoto').onclick=()=>managePhoto('load');
  $('deletePhoto').onclick=()=>$('deleteCheck').hidden=false;
  $('keepPhoto').onclick=selected.onchange=()=>$('deleteCheck').hidden=true;
  $('confirmDeletePhoto').onclick=()=>managePhoto('delete');
  $('cancelCrop').onclick=()=>{imageRevision++;applyCrop(lastCrop);photoMessage('Возвращены настройки последнего кадра.')};
  $('fullPhoto').onclick=()=>applyCrop({...defaults,letterbox:true});
  managePhoto('list');
  $('sheet').onchange=()=>{
   if(!$('sheet').files[0])return;
   sourceId='';descriptor=null;original=$('sheet').files[0];
   $('deleteCheck').hidden=true;photoMessage('');updatePhoto();
   importImage(false);
  };
  $('reduce').onclick=()=>importImage(true);
  $('reframe').onclick=()=>importImage(!!descriptor?.reduce);
  async function importImage(reduce){
   const turn=++imageRevision,f=original;
   if(!f||saving)return;
   $('reduce').hidden=true;
   let im;
   try{
    if(!['image/png','image/jpeg'].includes(f.type))throw Error('Нужен снимок PNG или JPEG');
    if(f.size>24000000)throw Error('Файл больше 24 МБ');
    if(f.size>4000000&&!reduce){
     $('reduce').hidden=false;
     return say('Фото больше 4 МБ. Можно уменьшить копию для одного кадра.');
    }
    if(cropKeys.some(k=>!$(k).value||!$(k).validity.valid))throw Error('Проверьте параметры кадра');
    const crop=cropState(),{rows,cols,pad,gap,cropLeft,cropTop,cropRight,cropBottom,letterbox:fit}=crop;
    if(reduce&&(rows!==1||cols!==1||pad||gap))throw Error('Для уменьшения выберите один кадр без полей');
    im=reduce?await createImageBitmap(f,{resizeWidth:512,resizeQuality:'high'}):await createImageBitmap(f);
    if(imageRevision!==turn||!$('sheet').isConnected)return;
    const left=Math.round(im.width*cropLeft/100),top=Math.round(im.height*cropTop/100);
    const width=im.width-left-Math.round(im.width*cropRight/100);
    const height=im.height-top-Math.round(im.height*cropBottom/100);
    const w=(width-2*pad-(cols-1)*gap)/cols,h=(height-2*pad-(rows-1)*gap)/rows;
    if(w<1||h<1||rows*cols+frames.length>64)throw Error('Проверьте края, сетку и лимит 64 кадров');
    const tmp=document.createElement('canvas');tmp.width=tmp.height=n;
    const g=tmp.getContext('2d',{willReadFrequently:true}),pending=[];
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
     g.clearRect(0,0,n,n);
     const tw=fit?n*w/Math.max(w,h):n,th=fit?n*h/Math.max(w,h):n;
     g.drawImage(im,left+pad+i*(w+gap),top+pad+j*(h+gap),w,h,(n-tw)/2,(n-th)/2,tw,th);
     const pix=g.getImageData(0,0,n,n).data;
     pending.push(decodePixels(pix));
    }
    backup();pending.forEach(insert);
    lastCrop=crop;descriptor={reduce,dimensions:im.width+' × '+im.height};
    updatePhoto();
    const physical=Number.isInteger(panel.width)&&Number.isInteger(panel.height);
    const loss=[...(w>n||h>n?['кадр → холст']:[]),...(physical&&(n>panel.width||n>panel.height)?['холст → матрица']:[])];
    $('scaleHelp').textContent=(reduce?'Копия ':'Изображение ')+im.width+' × '+im.height+' · кадр '+Math.round(w)+' × '+Math.round(h)+' · холст '+n+' × '+n+' · матрица '+(physical?panel.width+' × '+panel.height:'не подключена')+(loss.length?'. Потеря деталей · '+loss.join(', '):'');
    $('scaleHelp').style.color=loss.length?'#ffd17c':'';
    refresh();say('Добавлено кадров '+(rows*cols));
   }catch(e){say(e.message)}finally{im?.close()}
  };
  edit('binary',()=>apply(now().c.map(v=>v===hole?hole:rgb(v).reduce((a,b)=>a+b)>3*num('threshold')?$('ink').value:black)));
  $('contact').onclick=()=>{
   const sheet=document.createElement('canvas');sheet.width=4*144;sheet.height=158*Math.ceil(frames.length/4);
   const g=sheet.getContext('2d');g.fillStyle='#0a1724';g.fillRect(0,0,sheet.width,sheet.height);g.imageSmoothingEnabled=false;
   frames.forEach((f,i)=>{
    let tmp=document.createElement('canvas');view(tmp,f.c);
    const x=i%4*144+6,y=Math.floor(i/4)*158+4;g.drawImage(tmp,x,y,132,132);g.fillStyle='white';g.font='14px sans-serif';g.fillText((i+1)+' · '+f.ms+' мс',x,y+150);
   });
   $('sheetOutput').replaceChildren(sheet);saveFile('FireLamp.png',sheet.toDataURL('image/png'));
  };
  refresh();
  function all(){
   return frames.map(f=>f.c.includes(hole)?{...f,c:f.c.map(rgbOnly),
    transparent:f.c.map(v=>v===hole?'1':'0').join('')}:f);
  }
  return {touch,end,image,all,preview:()=>now().c.map(rgbOnly),load(list){
   backup();
   frames=list.map(({transparent,...f})=>{
    if(transparent)f.c=f.c.map((v,i)=>transparent[i]==='1'?hole:v);
    return f;
   });
   area=mask=drag=null;index=0;play=false;refresh();
  }};
 }
 return {markup,mount,shift,fill,pack,unpack,resize,duration,collapse};
})();

// Frames carry RGB, timing and an optional transparency mask. Never evaluate a file or
// forward it to a lamp while it is being previewed or imported.
window.LampGallery=(()=>{
 const markup=`
 <p>Альбом хранится на устройстве. Кадры сохраняются отдельной версией, исходник остаётся в списке.</p>
 <div class="row"><input id="artName" maxlength="52" placeholder="Название"><input id="author" maxlength="48" placeholder="Автор"><input id="origin" maxlength="120" placeholder="Источник"></div>
 <div class="row"><input id="tags" list="tagOptions" maxlength="120" placeholder="Подборки через запятую"><datalist id="tagOptions"></datalist>
 <input id="license" maxlength="100" placeholder="Условия использования"></div>
 <div class="row"><label><input id="publish" type="checkbox"> Публичный показ</label><label><input id="remix" type="checkbox"> Изменение</label>
 <label><input type="checkbox" id="personal" checked> Личное</label></div>
 <div class="row"><label>Обложка · кадр <input id="coverFrame" type="number" min="1" value="1" max="64"></label><button id="archive" class="go">Сохранить версию</button></div>
 <div class="row">
 <select id="albumSize" aria-label="Альбом по размеру матрицы"><option value="">Все размеры</option>
 <option value="8">8 × 8</option><option value="16">16 × 16</option><option value="24">24 × 24</option><option value="32">32 × 32</option></select>
 <select id="importBatch" aria-label="Дата и источник импорта"><option value="">Все поступления</option></select>
 <input id="tagSearch" aria-label="Поиск по тегам, автору или названию" placeholder="Теги, автор, название">
 <select id="silhouette" aria-label="Форма рисунка"><option>Все формы</option><option>Горизонтальные</option><option>Вертикальные</option><option>Квадратные</option></select>
 <select aria-label="Условия" id="rights"><option>Все</option><option>Публичные</option><option>Для правок</option><option>Корзина · 7 дней</option></select>
 <select id="sortBy" aria-label="Сортировка"><option>Новые</option><option>Источник</option><option>Близкие к образцу</option></select></div>
 <small>Укажите несколько тегов через запятую. В списке останутся работы со всеми этими тегами.</small>
 <p><output id="artUsage"></output></p>
 <button id="clearTrash" hidden>Удалить видимые из корзины</button>
 <div id="trashCheck" hidden><p id="trashCount"></p>
 <div class="row"><button id="keepTrash">Отмена</button><button id="purgeNow">Удалить навсегда</button></div></div>
 <output id="freedSpace" role="status"></output>
 <div id="artList" style="overflow-wrap:anywhere"></div>
 <div class="row"><button id="bundle">Сохранить подборку</button><button id="share">Поделиться JSON</button><button id="poster">Лист миниатюр PNG</button></div>
 <details><summary>Открыть подборку</summary>
 <input id="incoming" type="file" multiple accept=".json,application/json">
 <textarea id="pasted" placeholder="Можно вставить JSON"></textarea>
 <button id="inspect">Проверить без импорта</button><div id="candidates"></div>
 <button id="acceptArt" hidden>Добавить выбранные</button><p id="report" role="status" style="overflow-wrap:anywhere"></p></details>`;
 const clean=(v,n=120)=>typeof v==='string'?v.slice(0,n):'';
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 function parse(v){
  if(!v||![8,16,24,32].includes(v.n)||!Array.isArray(v.frames)||!v.frames.length||v.frames.length>64)throw Error('Размер или количество кадров');
  const frames=v.frames.map(f=>{
   if(typeof f?.rgb!=='string'||f.rgb.length!==v.n*v.n*6||!/^[\da-f]+$/i.test(f.rgb)||!Number.isInteger(f.ms)||f.ms<20||f.ms>60000)throw Error('Повреждённый кадр');
   const frame={rgb:f.rgb.toLowerCase(),ms:f.ms,lock:f.lock===true};
   if(f.transparent!==undefined){
    if(typeof f.transparent!=='string'||f.transparent.length!==v.n*v.n||/[^01]/.test(f.transparent))throw Error('Повреждена маска прозрачности');
    if(f.transparent.includes('1'))frame.transparent=f.transparent;
   }
   return frame;
  });
  const personal=v.personal!==false;
  return {title:clean(v.title,52)||'Без имени',author:clean(v.author,48),origin:clean(v.origin),license:clean(v.license,100),
    tags:clean(v.tags),publish:!personal&&v.publish===true,remix:v.remix===true,personal,
    cover:Number.isInteger(v.cover)&&v.cover>=0&&v.cover<frames.length?v.cover:0,frames,n:v.n};
 }
 function unique(a,b){return a.n!==b.n||a.frames.length!==b.frames.length||a.frames.some((f,i)=>f.rgb!==b.frames[i].rgb||f.ms!==b.frames[i].ms||f.transparent!==b.frames[i].transparent)}
 function encode(type,source){
  const data=new TextEncoder().encode(source);if(data.length>2097152)throw Error('Подборка больше 2 МиБ');
  let text='';for(let i=0;i<data.length;i+=4096)text+=String.fromCharCode(...data.subarray(i,i+4096));
  return 'data:'+type+';base64,'+btoa(text);
 }
 function cover(v){
  const c=document.createElement('canvas');c.width=c.height=v.n;const ctx=c.getContext('2d');
  const frame=v.frames[v.cover].rgb;
  for(let i=0;i<v.n*v.n;i++){ctx.fillStyle='#'+frame.slice(i*6,i*6+6);ctx.fillRect(i%v.n,Math.floor(i/v.n),1,1)}
  c.style.width='76px';c.setAttribute('aria-label',v.title);return c;
 }
 function preview(v){
  return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
   '<title>'+escape(v.title)+'</title><body style="max-width:580px;margin:auto;padding:20px;background:#102136;color:white;font:18px system-ui"><h1>'+escape(v.title)+'</h1>'+
   '<img width="256" alt="Обложка" style="image-rendering:pixelated" src="'+cover(v).toDataURL()+'"><p>'+escape(v.author+' · '+v.license)+'</p>'+
   '<p>Откройте «Мастерская света → Альбом → Открыть подборку». Скопируйте данные ниже в поле JSON, нажмите «Проверить без импорта» и укажите работу. Для показа выберите «Кадры» и включите личную Pro.</p>'+
   '<textarea readonly rows="8" style="width:100%">'+escape(JSON.stringify({clips:[parse(v)]}))+'</textarea></body></html>';
 }
 function mount($,say,book,saveFile,project){
  const store='firelamp.clips.v1',targets=['author','origin','tags','license'];
  const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const bytes=v=>new TextEncoder().encode(JSON.stringify(v)).length;
  let stored,clips=[],selection=[],pending=[],loaded='',focus=null,sourceSize=0;
  let importRevision=0,purge=null;
  const storageSize=()=>new TextEncoder().encode(stored||'').length;
  const kib=n=>(n/1024).toFixed(1)+' КиБ';
  try{
   stored=localStorage.getItem(store);
   const decoded=JSON.parse(stored||'[]');
   for(const v of decoded)try{
    if(v.deleted&&Date.now()-v.deleted>7*86400000)continue;
    const item={...parse(v),id:clean(v.id)||uid(),saved:Number(v.saved)||0,deleted:Number(v.deleted)||0,last:clean(v.last)};
    // Batch metadata stays on this device. parse() strips it from exports and incoming files.
    if(clean(v.batchId))Object.assign(item,{batchId:clean(v.batchId),filename:clean(v.filename)});
    clips.push(item);
   }catch{}
  }catch{}
  function commit(next){
   if(next.some(item=>item.personal)&&window.Native?.canLockAlbum&&!Native.canLockAlbum())
    throw Error('Для личных работ сначала настройте PIN, пароль или графический ключ Android.');
   if(next.length>96||bytes(next)>2000000)throw Error('Для альбома доступно до 96 записей и 2 МБ. Сохраните копию.');
   if(localStorage.getItem(store)!==stored)throw Error('Альбом изменился в другой вкладке. Экспортируйте текущую работу и откройте мастерскую заново.');
   const text=JSON.stringify(next);
   localStorage.setItem(store,text);stored=text;clips=next;
   $('freedSpace').textContent='';
  }
  function guard(fn){return ()=>{try{fn()}catch(e){say(e.message)}}}
  function button(el,label,fn){
   const b=document.createElement('button');b.textContent=label;b.onclick=guard(fn);el.append(b);return b;
  }
  function build(){
   const fields=Object.fromEntries(targets.map(k=>[k,$(k).value]));
   return {id:uid(),saved:Date.now(),...parse({...fields,n:+$('size').value,title:$('artName').value,cover:+$('coverFrame').value-1,
    publish:$('publish').checked,remix:$('remix').checked,personal:$('personal').checked,
    frames:book.all().map(f=>({rgb:f.c.join('').replaceAll('#',''),ms:f.ms,lock:f.lock,transparent:f.transparent}))})};
  }
  function read(v){
   const target=+$('size').value;
   book.load(v.frames.map(f=>({ms:f.ms,lock:f.lock,
    c:FrameBook.resize(f.rgb.match(/.{6}/g).map(x=>'#'+x),v.n,target),
    transparent:f.transparent?FrameBook.resize([...f.transparent],v.n,target).join(''):undefined})));
   loaded=v.id;sourceSize=v.n;$('artName').value=v.title+' · вариант';
   for(const k of targets)$(k).value=v[k];
   for(const k of ['publish','personal','remix'])$(k).checked=v[k];
   $('coverFrame').value=v.cover+1;
   $('tab-editor').click();say('Открыта копия '+v.n+' × '+v.n+' → '+target+' × '+target+
    (target!==v.n?'. Сохраните версию в альбом нового размера. Оригинал останется.':''));
  }
  function distance(v,w){
   const map=t=>FrameBook.resize(t.frames[t.cover].rgb.match(/.{6}/g).map(c=>'#'+c),t.n,6);
   const b=map(w);
   return map(v).reduce((s,c,i)=>s+LampColor.rgb(c).reduce((k,x,j)=>k+Math.abs(x-LampColor.rgb(b[i])[j]),0),0);
  }
  function shape(v){
   const frame=v.frames[v.cover].rgb;
   let l=v.n,t=v.n,r=-1,b=-1;
   for(let j=0;j<v.n*v.n;j++){
    if(frame.slice(j*6,j*6+6)==='000000')continue;
    const x=j%v.n,y=Math.floor(j/v.n);
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
   }
   return r-l>b-t?1:r-l<b-t?2:3;
  }
  function listImports(){
   const groups=new Map(),select=$('importBatch'),previous=select.value;
   for(const clip of clips){
    if(!clip.batchId)continue;
    if(!groups.has(clip.batchId))groups.set(clip.batchId,{time:clip.saved,files:new Set()});
    groups.get(clip.batchId).files.add(clip.filename);
   }
   select.replaceChildren(new Option('Все поступления',''));
   for(const [id,{time,files}] of [...groups].sort((a,b)=>b[1].time-a[1].time)){
    const label=new Date(time).toLocaleString('ru-RU')+' · '+[...files].join(', ');
    const option=new Option(label,id);option.title=label;select.add(option);
   }
   if(groups.has(previous))select.value=previous;
   select.hidden=!groups.size;
  }
  function cancelPurge(){
   purge=null;$('trashCheck').hidden=true;
   $('clearTrash').hidden=$('rights').selectedIndex!==3||!selection.length;
  }
  $('keepTrash').onclick=cancelPurge;
  $('clearTrash').onclick=()=>{
   if($('rights').selectedIndex!==3||!selection.length)return;
   purge=new Set(selection.filter(v=>v.deleted));
   $('trashCount').textContent='Удалить без возможности восстановления? В фильтре '+purge.size+' работ, '+kib(bytes([...purge]))+'.';
   $('clearTrash').hidden=true;$('trashCheck').hidden=false;
  };
  $('purgeNow').onclick=guard(()=>{
   if(!purge||!purge.size)return;
   const before=storageSize(),count=purge.size;
   commit(clips.filter(v=>!purge.has(v)));refresh();
   $('freedSpace').textContent='Удалено работ — '+count+'. Освобождено '+(before-storageSize())+' байт в JSON альбома.';
  });
  function refresh(){
   const host=$('artList'),rights=$('rights').selectedIndex,q=$('tagSearch').value.trim().toLowerCase();
   const tagMode=q.includes(',');
   const terms=(tagMode?q.split(',').map(t=>t.trim()):q.split(/\s+/)).filter(Boolean),size=+$('albumSize').value;
   listImports();const batch=$('importBatch').value;
   host.replaceChildren();
   const tags=new Set(clips.flatMap(v=>v.tags.split(',').map(s=>s.trim()).filter(Boolean)));
   $('tagOptions').replaceChildren(...[...tags].map(t=>new Option(t,t)));
   selection=clips.filter(v=>(!size||v.n===size)&&(!batch||v.batchId===batch)&&
    (tagMode?terms.every(t=>v.tags.toLowerCase().split(',').some(s=>s.trim()===t)):
     terms.every(t=>(v.tags+' '+v.title+' '+v.author).toLowerCase().includes(t)))&&
    (!$('silhouette').selectedIndex||shape(v)===$('silhouette').selectedIndex)&&
    (rights===3?!!v.deleted:!v.deleted&&(!rights||(rights===1?v.publish:v.remix))));
   if($('sortBy').selectedIndex===1)selection.sort((a,b)=>a.origin.localeCompare(b.origin));
   else if($('sortBy').selectedIndex===2&&focus)selection.sort((a,b)=>distance(a,focus)-distance(b,focus));
   else selection.sort((a,b)=>b.saved-a.saved);
   cancelPurge();
   const trash=clips.filter(v=>v.deleted);
   $('artUsage').textContent='Видно работ — '+selection.length+' · '+kib(selection.length?bytes(selection):0)+
    '. Весь альбом — '+kib(storageSize())+' из 2 МБ. Корзина — '+kib(trash.length?bytes(trash):0)+'. Личные работы исключены из обмена.';
   for(const v of selection){
    const line=document.createElement('div');line.className='row';line.append(cover(v));
    const title=document.createElement('span');
    title.textContent=[v.title,v.n+' × '+v.n,v.frames.length+' к.',v.author,v.origin,v.license,v.tags,v.filename,v.personal?'личное':'',new Date(v.saved).toLocaleDateString('ru-RU'),v.last].filter(Boolean).join(' · ');
    line.append(title);
    if(!v.deleted){
     button(line,'Открыть копию',()=>read(v));
     button(line,'Похожие',()=>{focus=v;$('sortBy').selectedIndex=2;refresh()});
     button(line,'Добавить теги',()=>{
      const tags=[...new Set((v.tags+','+$('tags').value).split(',').map(t=>t.trim()).filter(Boolean))].join(', ');
      if(tags.length>120)throw Error('Слишком много тегов');
      commit(clips.map(c=>c===v?{...c,tags}:c));refresh();
     });
     if(v.publish&&!v.personal)button(line,'HTML',()=>saveFile('FireLamp.html',encode('text/html',preview(v))));
    }
    button(line,v.deleted?'Восстановить':'В корзину',()=>{commit(clips.map(c=>c===v?{...c,deleted:v.deleted?0:Date.now()}:c));refresh()});
    host.append(line);
   }
  }
  $('archive').onclick=guard(()=>{
   const item=build();commit([item,...clips]);loaded=item.id;
   if(sourceSize&&sourceSize!==item.n||$('albumSize').value)$('albumSize').value=String(item.n);
   sourceSize=item.n;$('importBatch').value='';refresh();
   say('Версия сохранена · альбом '+item.n+' × '+item.n);
  });
  $('albumSize').onchange=$('importBatch').onchange=$('silhouette').onchange=$('rights').onchange=$('sortBy').onchange=$('tagSearch').oninput=refresh;
  function shareable(){
   const list=selection.filter(v=>!v.deleted&&!v.personal&&v.publish);
   if(!list.length)throw Error('Нет работ с разрешённым показом. Снимите «Личное» только для своих публичных работ.');
   return list;
  }
  function bundle(share){
   const uri=encode('application/json',JSON.stringify({clips:shareable().map(parse)}));
   if(share&&window.Native?.shareStudio){
    if(!window.Native.shareStudio('FireLamp.json',uri))throw Error('Не удалось открыть меню обмена');
   }else saveFile('FireLamp.json',uri);
  }
  $('bundle').onclick=guard(()=>bundle(false));$('share').onclick=guard(()=>bundle(true));
  $('poster').onclick=guard(()=>{
   const list=shareable(),canvas=document.createElement('canvas');canvas.width=720;canvas.height=Math.ceil(list.length/4)*168;
   const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.fillStyle='#091725';ctx.fillRect(0,0,720,canvas.height);
   list.forEach((v,i)=>{
    const x=i%4*180+12,y=Math.floor(i/4)*168+6;
    ctx.drawImage(cover(v),x,y,130,130);
    ctx.fillStyle='#69ffcc';ctx.font='bold 16px sans-serif';ctx.fillText(String(i+1),x+135,y+18,26);
    ctx.font='14px sans-serif';ctx.fillStyle='white';ctx.fillText(v.title,x,y+149,154);
   });
   saveFile('FireLamp.png',canvas.toDataURL());
  });
  function clearImport(){
   pending=[];$('acceptArt').hidden=true;$('candidates').replaceChildren();$('report').textContent='';
   return ++importRevision;
  }
  function inspect(sources){
   const host=$('candidates'),issues=[];
   for(const [filename,text] of sources){
    try{
     if(typeof text!=='string'||text.length>2100000||new TextEncoder().encode(text).length>2097152)throw Error();
     const list=JSON.parse(text).clips;
     if(!Array.isArray(list)||list.length>96||!list.length)throw Error();
     list.forEach((row,i)=>{
      try{
       const v=parse(row),name=filename+' · '+v.title;
       const existing=clips.find(c=>!unique(v,c));
       if(existing){
        issues.push(name+' (повтор)');
        const line=document.createElement('div');line.className='row';
        line.append(document.createTextNode(name));
        button(line,(existing.deleted?'Показать в корзине · ':'Открыть копию · ')+existing.title,()=>{
         const current=clips.find(c=>c.id===existing.id);
         if(!current)throw Error('Проверьте подборку заново');
         if(!current.deleted)return read(current);
         $('rights').selectedIndex=3;$('albumSize').value='';$('importBatch').value='';
         $('silhouette').selectedIndex=0;$('tagSearch').value=current.title.replace(/,/g,' ');refresh();
        });
        host.append(line);return;
       }
       if(pending.some(p=>!unique(p.v,v))){issues.push(name+' (повтор в подборке)');return}
       const label=document.createElement('label'),input=document.createElement('input');
       label.className='row';input.type='checkbox';label.append(input,cover(v),document.createTextNode(name));
       host.append(label);pending.push({v,input,filename});
      }catch{issues.push(filename+' № '+(i+1)+' (повреждён)')}
     });
    }catch{issues.push(filename+' (неверный файл)')}
   }
   $('report').textContent=issues.join(' · ');$('acceptArt').hidden=!pending.length;
  }
  $('pasted').oninput=clearImport;
  $('inspect').onclick=()=>{clearImport();inspect([['JSON',$('pasted').value]])};
  $('incoming').onchange=async()=>{
   const revision=clearImport(),files=[...$('incoming').files];
   $('incoming').value=''; // Allow choosing a corrected file with the same name.
   if(!files.length)return;
   if(files.length>10||files.reduce((a,f)=>a+f.size,0)>2097152){
    const message='Не более 10 файлов общим объёмом до 2 МиБ. '+files.slice(0,10).map(f=>f.name).join(', ');
    $('report').textContent=message;say(message);return;
   }
   $('report').textContent='Проверяем файлы…';
   const sources=await Promise.all(files.map(async f=>{
    try{return [clean(f.name),await f.text()]}catch{return [clean(f.name),null]}
   }));
   if(revision===importRevision)inspect(sources);
  };
  $('acceptArt').onclick=guard(()=>{
   if(!pending.length)return;
   const batchId=uid(),saved=Date.now(),added=[],results=[];
   for(const {v,input,filename} of pending){
    const duplicate=clips.some(c=>!unique(v,c));
    const add=input.checked&&!duplicate;
    if(add)added.push({...v,id:uid(),saved,batchId,filename});
    results.push(filename+' · '+v.title+(duplicate?' (повтор)':add?' (добавлено)':' (пропуск)'));
   }
   if(added.length){commit([...added,...clips]);$('importBatch').value='';refresh()}
   const report=[$('report').textContent,...results].filter(Boolean).join(' · ');
   clearImport();$('report').textContent=report;
  });
  return {refresh,hasPrivate:()=>clips.some(item=>item.personal),shown(){
   if(!loaded)return;
   const last=project.name+' · '+new Date().toLocaleString('ru-RU');
   try{commit(clips.map(c=>c.id===loaded?{...c,last}:c))}catch{}
  }};
 }
 return {markup,mount,parse,unique,preview};
})();
