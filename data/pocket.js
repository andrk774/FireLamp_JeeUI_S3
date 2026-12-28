// Shared mobile and web workspace. All pictures stay local until the user starts output.
(function(){
'use strict';
const presets=['Рюкзак','Фоторамка','Вывеска','Игротека','Лампа','Гирлянда','Окно','Телевизор','Табло','Светомузыка','Радио'];
const games=['Змейка','Отскок','Лови звезду','Метеоры','Слалом','Лабиринт'];
const icons=['Улыбка','Сердце','Подмигивание','Звезда','Кот','Горы','Ракета','Конверт'];
const options=a=>a.map((t,i)=>'<option value="'+i+'">'+t+'</option>').join('');
const css=`
:host{all:initial;display:block;color:#eaf4f7;background:#0c131f;font:15px/1.42 system-ui,sans-serif;min-height:100%;color-scheme:dark}
*{box-sizing:border-box} main{margin:auto;max-width:920px;padding:16px 14px 42px}
h1{font-size:23px;letter-spacing:-.7px;margin:8px 0}header,.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
header{justify-content:space-between}.brand{color:#60e9c1;font-weight:700;letter-spacing:1px;font-size:13px}
section{border-radius:18px;padding:14px;background:#172333;border:1px solid #283a4f;min-width:0;display:grid;gap:12px;align-content:start}
.grid{display:grid;gap:13px;margin-top:12px}@media(min-width:735px){.grid{grid-template-columns:1fr 1fr}}
label,small{font-size:13px;color:#b7c7da}label{display:grid;gap:5px;flex:1;min-width:70px}
input,select,button{font:inherit;border:1px solid #36485e;border-radius:12px;background:#101b2a;color:inherit;padding:10px;width:100%;min-width:0;min-height:44px}
input,select{font-size:16px;color:white}button{cursor:pointer;width:auto;touch-action:manipulation;font-size:14px;font-weight:600;background:#22344a}
button:active,button.on,.primary{background:#61ebc1;color:#082829}
button:disabled{opacity:.5;cursor:default}input[type=checkbox]{width:21px;min-height:21px;accent-color:#61ebc1}
input[type=color]{padding:4px}input[type=range]{padding:0;accent-color:#61ebc1}
canvas{display:block;width:100%;background:#090f19;border-radius:14px;image-rendering:pixelated;touch-action:none;max-height:min(340px,40vh);object-fit:contain}
#msg{font-size:14px;color:#ffc387;overflow-wrap:anywhere}.tray{display:grid;grid-template-columns:repeat(2,1fr);gap:7px}#art .row{margin:8px 0}.pad{display:grid;grid-template-columns:repeat(3,58px);gap:6px;justify-content:center}
.pad button{font-size:21px;touch-action:none;user-select:none}.pad button:first-child{grid-column:2}.pad button:nth-child(2){grid-column:1}.pad button:last-child{grid-column:2}
[hidden]{display:none!important}summary{cursor:pointer;color:#68efce;padding:7px 0}details>div{margin-top:8px}
`;
const hex=n=>n.toString(16).padStart(2,'0');
function mount(host,{io,exit,jump,key='web',app=false}){
 const root=host.attachShadow({mode:'open'}),q=id=>root.getElementById(id);
 root.innerHTML=`<style>${css}</style><main>
 <header><div><div class="brand">FIRELAMP · PRO</div><h1>Пиксельный экран</h1></div><button id="exit">Закрыть</button></header>
 <div class="grid"><section>
 <div class="row"><label>Режим<select id="mode">${options(presets)}</select></label><small id="level"></small></div>
 <canvas id="view" aria-label="Предпросмотр пикселей"></canvas>
 <div id="arcade" hidden><select id="game">${options(games)}</select><p id="score"></p>
 <div class="pad">${['↑','←','▶','→','↓'].map((t,i)=>'<button data-dir="'+i+'">'+t+'</button>').join('')}</div><small>Центр — пауза или новая игра. Можно играть стрелками клавиатуры.</small></div>
 <div id="msg" role="status">Предпросмотр · передача выключена</div>
 <div class="tray"><button class="primary" id="loop">На лампу</button><button id="mirror">Трансляция</button></div>
 <button id="stop">Остановить показ</button>
 <details><summary>Питание и заряд · яркость</summary><small>«На лампу» повторяет кадры в памяти Pro до смены режима или отключения питания. Для игр и уведомлений оставьте трансляцию открытой.</small>
 <div class="row"><label>Яркость кадра <span id="pct"></span><input id="gain" type="range" min="1" max="100" value="25"></label>
 <label class="row"><input type="checkbox" id="eco" checked>PowerBank</label></div>
 <small>PowerBank ограничивает канал до 15% и передачу до 4 кадров/с. Не заменяет защиту питания.</small>

 <div class="row"><label>Полезная ёмкость, Вт·ч<input type="number" id="capacity" min="1" max="1000" value="20"></label><button id="full">Заряжен</button></div>
 <div id="meter">Для оценки подключите INA226 в настройках оборудования.</div>
 <small>Оценка по расходу после отметки полного заряда. Счётчик сбрасывается при перезапуске платы.</small></details>
 </section><section>
 <div id="art"><div id="gallery" class="tray">${icons.map((name,i)=>'<button data-icon="'+i+'">'+name+'</button>').join('')}</div>
 <div class="row" style="margin-top:10px"><button id="draw">Рисовать</button><button id="erase">Стереть</button><button id="save">В альбом</button><button id="saveAll">Все кадры</button></div>
 <div class="row"><button id="open">Фото / GIF</button><button id="play">Альбом</button><button id="clear">Очистить альбом</button></div>
 <input hidden id="file" type="file" accept="image/png,image/jpeg,image/gif">
 <small id="count"></small></div>
 <div id="board" hidden><label>Показывать<select id="format"><option>Часы</option><option>Дата</option><option>Часы и дата</option></select></label></div>
 <div id="sign" hidden><label>Бегущая строка<input id="text" maxlength="100" value="Добро пожаловать!"></label><small>Текст хранится на этом экране до закрытия.</small></div>
 <div id="launch" hidden><button id="go"></button><p id="hint"></p></div>
 <div class="row"><label>Цвет<input type="color" value="#ff9955" id="color"></label><label>Кадр, мс<input type="number" id="speed" min="50" max="60000" value="300"></label></div>
 <div class="row"><label>Ширина<input type="number" id="w" min="1" max="32"></label><label>Высота<input type="number" id="h" min="1" max="32"></label></div>
 <div class="row"><button id="apply">Применить</button><button id="read">Считать с лампы</button></div>
 <small>Размер холста от 1 до 32 по каждой оси. Каждый режим запоминает свой размер. Проводка ленты задаётся в дисплее.</small>
 <div id="notify" hidden><label class="row"><input id="alerts" type="checkbox">Значок уведомления</label>
 <small>При активной трансляции на личной лампе покажем конверт на 3 секунды. Текст и отправитель не читаются. Доступ к уведомлениям выдаётся в Android отдельно.</small>
 <button id="access">Доступ в Android</button></div>
 </section></div></main>`;
 const store='pocket.1.'+key,read=(s,d)=>{try{return JSON.parse(localStorage.getItem(store+s))??d}catch{return d}};
 const msg=s=>q('msg').textContent=s;
 function save(s,d){try{localStorage.setItem(store+s,JSON.stringify(d));return true}catch{msg('Нет места для сохранения');return false}}
 const canvas=q('view'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const native=window.Native, val=id=>+q(id).value;
 let mode=0,w,h,frames=[],album=[],index=0,cycle=0,drawing=false,ticker,stream=false,pending=false,closed=false,epoch=0,game,noticeUntil=0;
 const color=()=>q('color').value,delay=()=>Math.max(50,Math.min(60000,Math.round(val('speed'))||300));
 const scale=()=>Math.min(val('gain'),q('eco').checked?15:100)/100;
 const frame=()=>ctx.getImageData(0,0,w,h);
 function present(im){ctx.putImageData(im,0,0)}
 function clear(){ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)}
 function dot(x,y,c){ctx.fillStyle=c;ctx.fillRect(x,y,1,1)}
 function art(id,t){
  clear();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const u=Math.floor(15*x/w),v=Math.floor(15*y/h),a=Math.abs(u-7),b=v-7;
   const eye=a>=2&&a<=4&&v>=4&&v<=6;
   let c;
   switch(id){
    case 0:case 2:
     if(a*a+b*b<=49)c='#ffb639';
     if(eye&&(t!==1||id===2&&u<7)||v===5&&a>=2&&a<=4||v===10+t%2-Math.floor(a*a/7)&&a<5)c='#100d25';
     break;
    case 1:if((a-3)**2+(v-5)**2<13+t*2||v>=5&&v+a<=13+t%2)c='#ff365c';break;
    case 3:if(a+Math.abs(b)<=3+t||a*Math.abs(b)===0)c='#ffd475';break;
    case 4:if((v>=5&&v<=12&&a<=6)||(a>2&&v>=8-a&&v<6))c='#cf8cff';
     if(eye&&v===6&&t!==2||v===9&&!a)c='#000';break;
    case 5:c=v>10-Math.abs(u-8)/2?'#057875':v>6+Math.abs(u-7)/2?'#4261a3':'#061731';
     if((u-9-t)**2+(v-3)**2<5)c='#ffbe56';break;
    case 6:if(v>=a*2&&v<10&&a<3)c=v===5?'#4acbff':'#f0e8cd';
     if(a>=3&&a<5&&v>=6+a/2&&v<11||v>=10&&v<13+t%2-a)c='#ff662a';break;
    case 7:if(a<=6&&Math.abs(b)<=4&&(a===6||Math.abs(b)===4||b===2-a))c='#54efcc';
   }
   if(c)dot(x,y,c);
  }
 }
 function select(id){epoch++;drawing=false;frames=[];for(const t of (w*h>960?[0,1,2]:[0,1,2,1])){art(id,t);frames.push(frame())}index=0;present(frames[0]);refresh()}
 function refresh(){
  const limit=Math.floor(3840/(w*h));
  q('count').textContent='Альбом · '+album.length+'/32   ·   Цикл Pro до '+limit+' кадров';
  q('pct').textContent=Math.round(scale()*100)+'%';
  q('mirror').textContent=stream?'Отключить эфир':'Трансляция';
  q('mirror').classList.toggle('on',stream);
 }
 function setFrames(list){drawing=false;frames=list;index=0;present(list[0]);refresh()}
 function marquee(){
  const el=document.createElement('canvas'),g=el.getContext('2d',{willReadFrequently:true});
  const now=new Date(),time=now.toTimeString().slice(0,5),day=now.toLocaleDateString('ru-RU');
  const text=mode===8?[time,day,time+'  '+day][q('format').selectedIndex]:q('text').value.trim()||'✦',font='bold '+Math.max(5,h-1)+'px sans-serif';
  g.font=font;const n=Math.ceil(g.measureText(text).width)+w;
  ticker=null;clear();
  if(n>2048||n*h>30720||h<5){msg('Укоротите строку и выберите высоту от 5');return}
  el.width=n;el.height=h;g.font=font;g.fillStyle='#fff';g.textBaseline='middle';g.fillText(text,0,h/2);
  const d=g.getImageData(0,0,n,h).data,bits=new Uint8Array(Math.ceil(n*h/8));
  for(let i=0;i<n*h;i++)if(d[4*i+3]>85)bits[i>>3]|=128>>(i%8);
  ticker={n,bits};index=0;scroll();
 }
 function scroll(){
  if(!ticker)return;clear();const {n,bits}=ticker;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const bit=y*n+(x+index)%n;if(bits[bit>>3]&(128>>(bit%8)))dot(x,y,color());
  }
  index=(index+1)%n;
 }
 function resize(a,b){
  if(![a,b].every(x=>Number.isInteger(x)&&x>=1&&x<=32))return msg('Размер от 1 до 32');
  w=canvas.width=a;h=canvas.height=b;q('w').value=w;q('h').value=h;
  const raw=read('.album'+w+'x'+h,[]);
  try{album=raw.slice(0,32).map(s=>new ImageData(Uint8ClampedArray.from(atob(s),c=>c.charCodeAt(0)),w,h))}
  catch{album=[]}
  select(mode===1?5:1);if(mode===2||mode===8)marquee();if(mode===3)resetGame();
 }
 function change(){
  disconnect();mode=val('mode');const ext=mode>=4&&mode!==8;
  q('board').hidden=mode!==8;
  q('art').hidden=mode>1;q('sign').hidden=mode!==2;q('arcade').hidden=mode!==3;
  q('launch').hidden=!ext;q('loop').disabled=mode>=3;q('mirror').disabled=ext;
  q('notify').hidden=ext||!native?.alertTime;
  q('alerts').checked=false;noticeUntil=0;
  q('go').textContent='Открыть · '+presets[mode];
  q('hint').textContent=mode===7?'Камера и DDP доступны в приложении':mode===9?'Включите микрофон в настройках лампы':'';
  q('speed').value=mode===1?3000:[2,8].includes(mode)?120:300;
  q('eco').checked=mode===0;
  resize(...read('.size'+mode,[2,8].includes(mode)?[32,12]:mode===6?[20,10]:[16,16]));
  if(mode===1&&album.length){setFrames(album)}
  msg(ext?'Быстрый переход':mode===8?'Табло · включите трансляцию для обновления времени':'Предпросмотр · передача выключена');
 }
 q('apply').onclick=()=>{disconnect();resize(val('w'),val('h'));save('.size'+mode,[w,h])};
 q('mode').onchange=change;q('text').oninput=q('format').onchange=marquee;
 q('gallery').onclick=e=>{if(e.target.dataset.icon!=null)select(+e.target.dataset.icon)};
 q('draw').onclick=()=>{drawing=true;msg('Рисуйте на экране. Чёрный цвет стирает точки.')};
 q('erase').onclick=()=>{drawing=true;clear()};
 canvas.onpointerdown=e=>{if(drawing){canvas.setPointerCapture(e.pointerId);paint(e)}};
 canvas.onpointermove=e=>{if(e.buttons&&drawing)paint(e)};
 function paint(e){
  const r=canvas.getBoundingClientRect(),s=Math.min(r.width/w,r.height/h);
  dot(Math.floor((e.clientX-r.left-r.width/2)/s+w/2),Math.floor((e.clientY-r.top-r.height/2)/s+h/2),color());
 }
 function persist(list){
  if(save('.album'+w+'x'+h,list.map(im=>btoa(String.fromCharCode(...im.data))))){album=list;refresh()}
 }
 q('save').onclick=()=>album.length<32?persist([...album,frame()]):msg('Альбом заполнен');
 q('saveAll').onclick=()=>{
  if(drawing||album===frames)return msg('Для одного кадра нажмите «В альбом»');
  if(album.length+frames.length>32)return msg('В альбоме до 32 кадров');
  persist([...album,...frames]);
 };
 q('clear').onclick=()=>{if(confirm('Удалить снимки этого размера?')){persist([]);select(0)}};
 q('play').onclick=()=>{if(album.length){setFrames(album)}else msg('Сначала сохраните кадр в альбом')};
 q('gain').oninput=q('eco').onchange=refresh;
 q('open').onclick=()=>q('file').click();
 q('file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  const token=++epoch;let dec;
  try{
   if(file.size>2097152||!/^image\/(gif|png|jpeg)$/.test(file.type))throw Error('Нужен PNG, JPEG или GIF до 2 МБ');
   const images=[];
   if(window.ImageDecoder&&await ImageDecoder.isTypeSupported(file.type)){
    dec=new ImageDecoder({type:file.type,data:await file.arrayBuffer()});await dec.tracks.ready;
   }
   const count=Math.min(32,dec?.tracks.selectedTrack.frameCount||1);
   for(let i=0;i<count;i++){
    const image=dec?(await dec.decode({frameIndex:i})).image:await createImageBitmap(file);
    try{
     if(closed||epoch!==token)return;
     clear();ctx.drawImage(image,0,0,w,h);images.push(frame());
    }finally{image.close()}
   }
   setFrames(images);msg('Загружено кадров · '+images.length+(file.type==='image/gif'&&!dec?' · только первый кадр':''));
  }catch(e){msg('Ошибка изображения · '+e.message)}finally{dec?.close()}
 };
 // The six games share a grid, the four directions and a pause key.
 const rnd=n=>Math.floor(Math.random()*n);
 const dirs=[[0,-1],[-1,0],[0,0],[1,0],[0,1]];
 function resetGame(){
  const k=val('game'),cx=w>>1,cy=h>>1;
  game={k,x:cx,y:h-1,bx:cx,by:cy,vx:1,vy:-1,score:0,dir:3,next:3,
    cells:[cy*w+cx,cy*w+cx-1],food:0,items:[],ticks:0,paused:true,over:false};
  if(w<8||h<8){q('score').textContent='Выберите холст от 8 × 8';clear();return}
  if(k===5){
   // Depth-first carving, so the green exit is always reachable.
   const cells=new Set([0]),stack=[0];
   while(stack.length){
    const i=stack[stack.length-1],x=i%w,y=i/w|0;
    const possible=dirs.filter(([dx,dy])=>x+2*dx>=0&&x+2*dx<w&&y+2*dy>=0&&y+2*dy<h&&!cells.has(i+2*(dy*w+dx)));
    if(!possible.length){stack.pop();continue}
    const [dx,dy]=possible[rnd(possible.length)],step=dy*w+dx;
    cells.add(i+step);cells.add(i+2*step);stack.push(i+2*step);
   }
   game.path=cells;game.food=Math.max(...cells);game.x=game.y=0;
  }
  drawGame();
 }
 function drawGame(){
  const g=game;clear();
  const put=(i,c)=>dot(i%w,i/w|0,c);
  if(g.k===0){g.cells.forEach((i,j)=>put(i,j?'#36ce84':'#fff'));put(g.food,'#ff6655')}
  else if(g.k===5){g.path.forEach(i=>put(i,'#38557d'));put(g.food,'#40ff80');dot(g.x,g.y,'#fff')}
  else{
   for(const i of g.items)dot(i.x,i.y,g.k===2?'#ffcd49':'#fc536c');
   if(g.k===1)dot(g.bx,g.by,'#ff9955');
   if(g.k<=2){dot(g.x-1,g.y,'#70d8ff');dot(g.x+1,g.y,'#70d8ff')}
   dot(g.x,g.y,'#fff');
  }
  q('score').textContent=(g.over?(g.won?'Победа':'Финиш')+' · ▶ заново':g.paused?'▶ Играть':games[g.k])+' · '+g.score;
 }
 function move(i){
  if(mode!==3||w<8||h<8)return;
  const g=game;
  if(i===2){if(g.over){resetGame();game.paused=false}else g.paused=!g.paused;drawGame();return}
  if(g.over)return;
  g.paused=false;
  if(g.k===0){if(i+g.dir!==4)g.next=i;return}
  const [dx,dy]=dirs[i],x=g.x+dx,y=g.y+dy;
  if(x>=0&&x<w&&y>=0&&y<h){
   if(g.k===5){if(g.path.has(y*w+x)){g.x=x;g.y=y;g.score++;g.won=g.over=y*w+x===g.food}}
   else{g.x=x;if(g.k===3)g.y=y}
  }
  drawGame();
 }
 function step(){
  const g=game;if(g.paused||g.over)return;
  if(!g.k){
   g.dir=g.next;const [dx,dy]=dirs[g.dir],i=g.cells[0],pos=((i/w|0)+dy+h)%h*w+(i%w+dx+w)%w;
   if(pos!==g.food)g.cells.pop();
   if(g.cells.includes(pos))g.over=true;
   g.cells.unshift(pos);
   if(pos===g.food){
    g.score++;const free=Array.from({length:w*h},(_,i)=>i).filter(i=>!g.cells.includes(i));
    if(!free.length)g.over=g.won=true;else g.food=free[rnd(free.length)];
   }
  }else if(g.k===1){
   if(g.bx+g.vx<0||g.bx+g.vx>=w)g.vx*=-1;
   if(g.by+g.vy<0)g.vy=1;
   g.bx+=g.vx;g.by+=g.vy;
   if(g.by===h-1){if(Math.abs(g.x-g.bx)>1)g.over=true;else{g.vy=-1;g.score++}}
  }else if(g.k!==5){
   if(g.ticks++%(g.k===3?2:5)===0){
    const x=rnd(w);
    if(g.k===4){for(let j=0;j<w;j++)if(Math.abs(j-x)>2)g.items.push({x:j,y:-1})}
    else g.items.push({x,y:-1});
   }
   for(const p of g.items){
    p.y++;
    if(p.y===g.y){
     if(g.k===2){if(Math.abs(p.x-g.x)<=1)g.score++;else g.over=true}
     else if(p.x===g.x)g.over=true;
    }
   }
   g.items=g.items.filter(i=>i.y<h);if(g.k!==2&&!g.over)g.score++;
  }
  drawGame();
 }
 q('game').onchange=resetGame;
 root.querySelector('.pad').onclick=e=>{if(e.target.dataset.dir!=null)move(+e.target.dataset.dir)};
 function keyboard(e){
  if(mode!==3||root.activeElement?.matches('input,select'))return;
  const n=['ArrowUp','ArrowLeft',' ','ArrowRight','ArrowDown'].indexOf(e.key);
  if(n>=0){e.preventDefault();move(n)}
 }
 document.addEventListener('keydown',keyboard);
 function rgb(im,packed){
  const d=im.data,f=packed?1:scale();let str='';
  for(let i=0;i<d.length;i+=4){
   const r=d[i]*f,g=d[i+1]*f,b=d[i+2]*f;
   if(packed)str+=hex(Math.round(r/255*7)*32+Math.round(g/255*7)*4+Math.round(b/255*3));
   else str+=hex(Math.round(r))+hex(Math.round(g))+hex(Math.round(b));
  }
  return str;
 }
 async function send(payload){
  if(!io)throw Error('Выберите подключённую FireLamp Pro');
  return io('/studio',payload);
 }
 function disconnect(){
  if(stream){stream=false;send({op:'release'}).catch(()=>{})}
  refresh();
 }
 async function guard(fn){try{await fn()}catch(e){msg(e.message)}}
 q('stop').onclick=()=>guard(async()=>{
  disconnect();await send({op:mode===9||mode===5?'endShow':'endLoop'});msg('Показ остановлен');
 });
 q('loop').onclick=()=>guard(async()=>{
  disconnect();
  const a={w,h,ms:delay()};
  if(mode===2){
   if(!ticker)throw Error('Проверьте длину текста');
   const ink=color().slice(1).match(/../g).map(s=>hex(Math.round(parseInt(s,16)*scale()))).join('');
   await send({...a,op:'ticker',ink,n:ticker.n,pixels:Array.from(ticker.bits,hex).join('')});
  }else{
   const list=drawing?[frame()]:frames;
   if(list.length*w*h>3840)throw Error('Уменьшите размер или число кадров');
   await send({...a,op:'reel',peak:Math.floor(scale()*255),n:list.length,pixels:list.map(im=>rgb(im,true)).join('')});
  }
  msg('Цикл включён · можно закрыть экран');
 });
 q('mirror').onclick=()=>{
  if(stream){disconnect();msg('Трансляция остановлена');return}
  if(!io)return msg('В демо доступен только предпросмотр');
  if((mode===2||mode===8)&&!ticker)return msg('Проверьте длину строки и размер');
  stream=true;refresh();msg('Эфир · оставьте экран открытым');
 };
 let sent=0,lastEvent=0;
 function tick(){
  if(closed||document.hidden)return;
  const now=performance.now();
  if(now-cycle>=(mode===3?180:delay())){
   cycle=now;
   if(mode===3)step();
   else if(mode===2||mode===8){if(mode===8&&!index)marquee();else scroll()}
   else if(!drawing&&frames.length){index=(index+1)%frames.length;present(frames[index])}
  }
  if(!stream||pending||now-sent<(q('eco').checked?250:166))return;
  if(q('alerts').checked&&native?.alertTime){
   const t=native.alertTime();
   if(t>lastEvent){noticeUntil=now+3000;lastEvent=t}
  }
  const personal=q('alerts').checked&&now<noticeUntil;
  const old=frame();if(personal)art(7,0);
  const pixels=rgb(personal?frame():old,false);if(personal)present(old);
  sent=now;pending=true;
  send({op:'live',w,h,rgb:pixels,personal}).catch(e=>{
   stream=false;refresh();msg(personal?'Уведомления доступны только на личной лампе':e.message)
  }).finally(()=>pending=false);
 }
 q('alerts').onchange=()=>{
  lastEvent=native?.alertTime?.()||0;noticeUntil=0;
  if(q('alerts').checked&&!native?.alertAccess?.()){q('alerts').checked=false;msg('Разрешите доступ в Android и включите значок снова')}
 };
 q('access').onclick=()=>native?.openAlerts?.();
 q('read').onclick=()=>guard(async()=>{
  if(!io)throw Error('Сначала выберите лампу');
  const s=await io('/state');
  if(!s.pocket)throw Error('Нужна прошивка Pro с пиксельным экраном');
  disconnect();resize(s.width,s.height);
 });
 async function power(full){
  if(!io)return;
  const s=await io('/api/gear');
  if(!(s.valid&2)||!Number.isFinite(s.wh))throw Error('Нет свежих данных INA226');
  const cap=val('capacity');
  if(full&&!(cap>=1&&cap<=1000))throw Error('Укажите ёмкость от 1 до 1000 Вт·ч');
  if(full)save('.battery',{cap,wh:s.wh,boot:Date.now()-s.uptime});
  const b=read('.battery',null);
  let label=s.watts.toFixed(2)+' Вт';
  if(b&&s.wh>=b.wh&&Math.abs(Date.now()-s.uptime-b.boot)<30000){
   label+=' · осталось ≈ '+Math.max(0,Math.round(100*(1-(s.wh-b.wh)/b.cap)))+'%';
  }else label+=' · отметьте полный заряд';
  q('meter').textContent=label;
  q('level').textContent=(q('level').textContent.split(' · Банк')[0])+(label.includes('≈')?' · Банк '+label.split('осталось ')[1]:'');
 }
 q('full').onclick=()=>guard(()=>power(true));
 function levels(){
  const n=native?.phoneCharge?.();q('level').textContent=n>=0?'Телефон '+n+'%':'';
  if(!document.hidden)power(false).catch(e=>q('meter').textContent=e.message);
 }
 q('go').onclick=()=>guard(async()=>{
  if(mode===9||mode===5){
   await send({op:'show',mode:mode===9?3:1,variant:0,period:200,hold:30,reverse:false,color:'ff8844'});
   msg('Режим включён');return;
  }
  jump(mode);
 });
 function visibility(){if(document.hidden){disconnect();if(game)game.paused=true;q('alerts').checked=false}}
 document.addEventListener('visibilitychange',visibility);
 function destroy(){
  closed=true;epoch++;disconnect();clearInterval(timer);clearInterval(meter);
  document.removeEventListener('keydown',keyboard);
  document.removeEventListener('visibilitychange',visibility);host.remove();
 }
 q('exit').onclick=exit;
 const timer=setInterval(tick,45),meter=setInterval(levels,15000);
 change();levels();return destroy;
}
window.Pocket={mount};
const web=document.getElementById('screen');
if(web)mount(web,{exit:()=>location.href='/pro.html',jump:i=>location.href=i===10?'/radio.html':i===4?'/pro.html':'/lab.html',
 io:async (url,data)=>{
  const r=await fetch(url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
  if(!r.ok)throw Error('Ошибка '+r.status+' · проверьте питание и версию Pro');
  return r.json();
 }});
})();
