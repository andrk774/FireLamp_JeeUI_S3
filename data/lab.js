'use strict';
const el=id=>document.getElementById(id),txt=(id,v)=>el(id).textContent=v;
const clamp=(n,max=1)=>Math.min(max,Math.max(0,n)),C=el('view'),ctx=C.getContext('2d');
const sin=Math.sin,cos=Math.cos,pi=Math.PI;
const names=['Северное сияние','Огонь и дым','Жидкость','Песок','Гравитация','Вода','Фрактал','Гроза','Спектр','Метроном'];
const colors=['#67ffd2','#ff8833','#7fbafa','#ffda73','#d9a1fc','#70deff','#ff87cd','#aca2ff','#7affe3','#ff9677'];
const demo=location.protocol==='file:'||window.demoLab;
let state={},w=16,h=16,angle=0,flat=false,t=0,pause=false,last=0,serial=0,transmitting=false,sending=false;
let pointer,scan=false,dx=0,dy=1,tilted=false,tabMsg,history=[],graphs=[],shelf=[],lastLux=0;
function read(k,d){try{return JSON.parse(localStorage.getItem('lab.'+k))??d}catch{return d}}
function store(k,v){try{localStorage.setItem('lab.'+k,JSON.stringify(v))}catch{warn('Хранилище браузера недоступно')}}
function warn(v){txt('msg',v);el('msg').hidden=false;clearTimeout(tabMsg);tabMsg=setTimeout(()=>el('msg').hidden=true,3600)}
async function req(url,body){
 if(demo)throw Error('Демонстрация без устройства');
 const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(4000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Error('Нет подтверждения · HTTP '+r.status);
 return r.json();
}
const cmd=data=>req('/studio',data);
function report(fn){return async()=>{try{await fn();warn('Команда принята')}catch(e){warn(e.message)}}}
function field(id){if(!el(id).value||!el(id).checkValidity())throw Error('Проверьте поле '+id);return +el(id).value}
function sync(){
 const n=+el('effect').value;
 txt('title',scan?'Проверка пикселей':names[n]);
 document.body.style.setProperty('--accent',el('theme').checked?colors[n]:'#ffbb86');
 el('pixel').max=w*h-1;
}
names.forEach((v,i)=>{for(const k of ['effect','layer'])el(k).add(new Option(v,i))});
function change(n){scan=false;el('effect').value=(n+names.length)%names.length;sync()}
el('effect').onchange=()=>change(+el('effect').value);
el('theme').onchange=sync;
el('next').onclick=()=>change(+el('effect').value+1);
el('prev').onclick=()=>change(+el('effect').value-1);
el('pause').onclick=()=>{pause=!pause;txt('pause',pause?'Продолжить':'Пауза')};
el('metro').onclick=()=>change(9);
el('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{warn('Полный экран не поддерживается')}};
el('shape').onclick=()=>{flat=!flat;el('shape').setAttribute('aria-pressed',!flat);txt('shape',flat?'Развёртка':'Цилиндр');C.classList.toggle('flat',flat)};
function touch(e){
 const r=C.getBoundingClientRect(),u=clamp((e.clientX-r.left)/r.width),v=clamp((e.clientY-r.top)/r.height);
 if(flat){dx=u*2-1;dy=v*2-1;for(const layer of layers)layer.wave[Math.min(h-1,Math.floor(v*h))*w+Math.min(w-1,Math.floor(u*w))]=2}
 else angle=pointer.angle+(u-pointer.u)*pi*2;
}
C.onpointerdown=e=>{C.setPointerCapture(e.pointerId);pointer={angle,u:(e.clientX-C.getBoundingClientRect().left)/C.getBoundingClientRect().width};touch(e)};
C.onpointermove=e=>{if(C.hasPointerCapture(e.pointerId))touch(e)};
el('tilt').onclick=async()=>{
 try{
 if(!window.DeviceOrientationEvent)throw Error('Датчик недоступен');
 if(DeviceOrientationEvent.requestPermission&&await DeviceOrientationEvent.requestPermission()!=='granted')throw Error('Нет доступа');
 tilted=!tilted;el('tilt').setAttribute('aria-pressed',tilted);
 }catch(e){warn(e.message)}
};
window.addEventListener('deviceorientation',e=>{if(tilted){dx=sin(e.gamma*pi/180);dy=sin(e.beta*pi/180)}});
const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
const mix=(a,b,k)=>a.map((v,i)=>v*(1-k)+b[i]*k);
class Layer {
 constructor(){
   const n=w*h;
   this.pixels=new Uint8ClampedArray(n*3);this.wave=new Float32Array(n);this.old=new Float32Array(n);
   this.sand=Array.from({length:n},(_,i)=>i<n*.24&&i%3?Math.random()+.2:0);
   this.heat=new Float32Array(n);
   this.balls=Array.from({length:14},()=>[Math.random(),Math.random(),0,0]);
 }
 draw(id,t){
   const {wave,old,heat,sand,balls,pixels}=this;
   const tint=rgb(el('tone').value),bpm=clamp(+el('tempo').value,180);
   if(id===3){
     const gx=Math.sign(dx),gy=Math.sign(dy),major=Math.abs(dx)>Math.abs(dy);
     for(let j=0;j<w*h;j++){
       const i=(gy||gx)>0?w*h-1-j:j;
       if(!sand[i])continue;
       const s=Math.random()<.5?-1:1;
       for(const d of [0,s,-s]){
         const x=i%w+(major?gx:d),y=Math.floor(i/w)+(major?d:gy),k=y*w+x;
         if(x>=0&&x<w&&y>=0&&y<h&&!sand[k]){sand[k]=sand[i];sand[i]=0;break}
       }
     }
   }
   if(id===4)for(const b of balls){
     b[2]+=.002*(.5+.35*sin(t)-b[0]);b[3]+=.002*(.5+.28*cos(t)-b[1]);
     for(let j=0;j<2;j++){b[j]+=b[j+2];if(b[j]<0||b[j]>1){b[j]=clamp(b[j]);b[j+2]*=-.86}}
   }
   if(id===5&&Math.random()<.06)wave[Math.floor(Math.random()*w*h)]=1;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const i=y*w+x,u=(x+.5)/w,v=(y+.5)/h;
     let a=0,c=[0,0,0];
     switch(id){
       case 0:{
        const line=.56+.19*sin(u*5+t)+.07*cos(u*12-t*.6);
        a=Math.exp(-Math.abs(v-line)*6)*(.8+.18*cos(u*48+sin(t)));
        c=mix([75,20,190],tint,clamp(1.4-v)).map(k=>k*a);break}
       case 1:{
        const below=(y+1)*w;
        a=heat[i]=y===h-1?.72+.4*Math.random():Math.max(0,(heat[below+x]*2+heat[below+(x+1)%w]+heat[below+(x+w-1)%w])/4-(.18+Math.random()*1.3)/h);
        const spark=sin(127*x+Math.floor(t*1.3+v)*73)>.88&&Math.abs((t*1.3+v)%1-.5)<.045;
        c=spark?[255,209,96]:a<.21?[a*185,a*158,a*185]:[a*390,a*a*209,a**5*116];break}
       case 2:
        for(let j=0;j<4;j++)a+=.025/(.008+(u-.5-.35*cos(t*.55+j*2))**2+(v-.5-.32*sin(t*.76+j*5))**2);
        c=tint.map(k=>k*clamp((a-.55)*1.8)+75*Math.exp(-Math.abs(a-.9)*12));break;
       case 3:c=tint.map(k=>k*sand[i]);break;
       case 4:
        for(const b of balls)a+=.0008/(.00045+(b[0]-u)**2+(b[1]-v)**2);
        c=[a*130,a*55,a*240];break;
       case 5:{
        const sum=wave[y*w+(x+w-1)%w]+wave[y*w+(x+1)%w]+wave[((y+1)%h)*w+x]+wave[((y+h-1)%h)*w+x];
        old[i]=(sum/2-old[i])*.976;a=clamp(.37+wave[i]);c=[a*a*140,a*182,a*242];break}
       case 6:{
        let r=(u-.5)*3,s=(v-.5)*3,n=0;
        while(n<24&&r*r+s*s<4){const z=r*r-s*s-.72+.07*cos(t);s=2*r*s+.23*sin(t*.6);r=z;n++}
        c=n===24?[9,4,18]:[n*11,3*n,120+112*sin(n*.6+t)];break}
       case 7:{
        const storm=Math.pow(clamp(cos(t*.95)),14),bolt=.54+.16*sin(v*8+Math.floor(t/6)*2)+.04*sin(y*19);
        a=storm*Math.exp(-Math.abs(u-bolt)*20);
        c=[14+140*a,15+167*a,36+190*a+storm*18];break}
       case 8:{
        const band=state.bands?.[Math.floor(u*16)]||0;
        c=(v>=1-band/255)?mix([255,108,54],tint,v):[2,4,8];break}
       case 9:{
        const beat=performance.now()*bpm/60000;
        if(Math.floor(beat)%4===Math.floor(u*4))c=tint.map(k=>k*(.15+.72*(1-beat%1)));break}
     }
     pixels.set(c,i*3);
   }
   if(id===5){this.wave=old;this.old=wave}
   return pixels;
 }
}
let layers=[new Layer(),new Layer()],frame=new Uint8ClampedArray(3*w*h);
function render(){
 const spin=angle+.16*sin(t*.4),cw=C.width,ch=C.height;
 ctx.fillStyle='#090c14';ctx.fillRect(0,0,cw,ch);
 if(!flat){
   const shade=ctx.createLinearGradient(115,0,505,0);
   shade.addColorStop(0,'#0c121c');shade.addColorStop(.52,'#242f41');shade.addColorStop(1,'#0c121c');
   ctx.fillStyle=shade;ctx.fillRect(120,56,380,335);
   for(const y of [56,391]){ctx.beginPath();ctx.ellipse(310,y,190,44,0,0,2*pi);ctx.fill()}
   ctx.strokeStyle='#405067';ctx.beginPath();ctx.ellipse(310,56,188,43,0,0,2*pi);ctx.stroke();
 }
 for(let x=0;x<w;x++){
   const a=spin+x/w*2*pi,d=cos(a);
   if(!flat&&d<=0)continue;
   for(let y=0;y<h;y++){
    const i=3*(y*w+x);
    ctx.fillStyle='rgb('+frame[i]+','+frame[i+1]+','+frame[i+2]+')';
    if(flat)ctx.fillRect(x*cw/w,y*ch/h,cw/w-1,ch/h-1);
    else {
      ctx.beginPath();ctx.ellipse(310+188*sin(a),63+(y+.5)*320/h+44*d,Math.min(35,505/w)*d,Math.min(40,139/h),0,0,2*pi);ctx.fill();
    }
   }
 }
}
async function stop(){
 const was=transmitting;serial++;transmitting=false;scan=false;txt('send','На лампу');sync();
 if(was)try{await cmd({op:'release'})}catch{warn('Не удалось вернуть эффект. Проверьте лампу.')}
}
function animate(now){
 requestAnimationFrame(animate);
 if(now-last<55||document.hidden)return;
 const dt=Math.min(100,now-last);last=now;
 if(playing)playFrame(now);
 else if(scan){
   frame.fill(0);const n=+el('pixel').value;
   if(Number.isInteger(n)&&n>=0&&n<w*h)frame.set([48,48,48],3*n);
 }else if(!pause){
   t+=dt*+el('speed').value/100000;
   const a=layers[0].draw(+el('effect').value,t);frame.set(a);
   if(el('layer').value!==''){
     const b=layers[1].draw(+el('layer').value,t),weight=+el('mix').value/100;
     for(let i=0;i<frame.length;i++)frame[i]=a[i]*(1-weight)+b[i]*weight;
   }
 }
 render();
 if(transmitting&&!sending&&now-lastSent>=155){
   lastSent=now;sending=true;
   const token=serial,rgb=toHex(outputFrame());
   cmd({op:'live',w,h,rgb}).catch(()=>{if(token===serial){stop();warn('Поток прерван')}}).finally(()=>sending=false);
 }
}
let lastSent=0;
el('send').onclick=()=>{
 if(transmitting)return stop();
 if(!state.pwr||state.stream||state.rising||state.playlist)return warn('Включите свет, остановите очередь, рассвет и внешний поток');
 transmitting=true;txt('send','Завершить');
};
el('pixel').oninput=()=>{scan=true;sync()};
el('scan').onclick=()=>{scan=!scan;sync()};
el('stop').onclick=stop;
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
window.addEventListener('pagehide',()=>{if(transmitting)navigator.sendBeacon('/studio',new Blob(['{"op":"release"}'],{type:'application/json'}))});
function recipe(){
 return {format:'FireLamp 1',effect:+el('effect').value,layer:el('layer').value,mix:+el('mix').value,speed:+el('speed').value,tone:el('tone').value};
}
function valid(r){
 return r?.format==='FireLamp 1'&&Number.isInteger(r.effect)&&!!names[r.effect]&&
 (r.layer===''||typeof r.layer==='string'&&/^[0-9]$/.test(r.layer))&&Number.isInteger(r.mix)&&r.mix>=0&&r.mix<=100&&
 Number.isInteger(r.speed)&&r.speed>=10&&r.speed<=200&&/^#[0-9a-f]{6}$/i.test(r.tone);
}
function use(r){
 if(!valid(r))return warn('Неподдерживаемая сцена');
 for(const k of ['effect','layer','mix','speed','tone'])el(k).value=r[k];
 sync();scan=false;
}
function buttons(){
 el('shelf').replaceChildren(...shelf.map((r,i)=>{
  const b=document.createElement('button');b.textContent=r.name;b.onclick=()=>use(r);
  const del=document.createElement('button');del.textContent='×';del.setAttribute('aria-label','Удалить '+r.name);
  del.onclick=()=>{shelf.splice(i,1);store('scenes',shelf);buttons()};
  const box=document.createElement('div');box.append(b,del);return box;
 }));
}
function install(r,name){
 if(shelf.length>=20)return warn('Освободите место. В коллекции 20 сцен.');
 if(!valid(r))return warn('Некорректный файл сцены');
 use(r);shelf.push({...recipe(),name:name.slice(0,26)});store('scenes',shelf);buttons();
}
shelf=read('scenes',[]).filter(valid);buttons();
el('save').onclick=()=>{const name=prompt('Название',names[+el('effect').value])?.trim();if(name)install(recipe(),name)};
el('export').onclick=()=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(recipe())],{type:'application/json'}));
 a.download='FireLamp-scene.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
el('import').onclick=()=>el('file').click();
el('file').onchange=async()=>{
 const f=el('file').files[0];el('file').value='';if(!f)return;
 if(f.size>4096)return warn('До 4 КиБ на сцену');
 try{install(JSON.parse(await f.text()),f.name.replace(/\.json$/i,''))}catch{warn('Ошибка чтения JSON')}
};
const panels=Array.from(el('widgets').children),saved=read('order',[]);
panels.sort((a,b)=>(saved.includes(a.id)?saved.indexOf(a.id):99)-(saved.includes(b.id)?saved.indexOf(b.id):99));
function move(i,j){
 if(j<0||j>=panels.length||!Number.isInteger(i)||i<0||i>=panels.length)return;
 panels.splice(j,0,panels.splice(i,1)[0]);store('order',panels.map(a=>a.id));order();
}
function order(){
 el('widgets').append(...panels);
 el('order').replaceChildren(...panels.map((p,i)=>{
  const line=document.createElement('div');line.draggable=true;line.className='row';
  line.textContent=p.querySelector('summary').textContent;
  line.ondragstart=e=>e.dataTransfer.setData('text/plain',String(i));
  line.ondragover=e=>e.preventDefault();
  line.ondrop=e=>{e.preventDefault();move(+e.dataTransfer.getData('text/plain'),i)};
  for(const d of [-1,1]){
   const b=document.createElement('button');b.textContent=d<0?'↑':'↓';b.disabled=!panels[i+d];b.onclick=()=>move(i,i+d);line.append(b);
  }
  return line;
 }));
}
order();
const guide=['Проверьте маркировку ленты, питание и общую землю. Стандартная WS2812B рассчитана на 5 В.','В настройках пульта выберите вывод, порядок цветов и размер матрицы. Перезагрузите лампу, если это требуется.','Включите свет на малой яркости. В блоке состояния выберите тест пикселей и номер 0. Сверьте первый угол.','Перейдите к следующей строке и проверьте направление. Затем остановите тест и выберите эффект.'];
let step=0;
function explain(){
 txt('step',guide[step]);txt('progress',(step+1)+' / '+guide.length);el('before').disabled=!step;txt('after',step===3?'Готово':'Далее');
}
el('before').onclick=()=>{step=Math.max(0,step-1);explain()};
el('after').onclick=()=>{if(step===3){el('guide').open=false;store('done',true);step=0}else step++;explain()};
el('guide').open=!read('done',false);explain();
el('preset').onchange=()=>{
 const [bass,high]=[[100,100],[165,70],[75,85],[75,155]][el('preset').selectedIndex];
 el('bass').value=bass;el('high').value=high;
};
for(const key of ['eq','quiet','clear'])el(key).onclick=report(()=>cmd({op:'audio',low:+el('bass').value,high:+el('high').value,auto:el('gain').checked,calibrate:key==='quiet',reset:key==='clear'}));
el('sensors').onclick=report(()=>cmd({op:'sensors',mask:[...document.querySelectorAll('[data-mask]:checked')].reduce((n,c)=>n|+c.dataset.mask,0),shunt:field('shunt')}));
el('mp3').onclick=report(()=>cmd({op:'mp3',track:field('track')}));
let audioUrl;
function play(url){
 if(audioUrl)URL.revokeObjectURL(audioUrl);
 audioUrl=url.startsWith('blob:')?url:null;
 el('player').src=url;el('player').play().catch(()=>warn('Браузер не смог воспроизвести поток'));
}
el('tune').onclick=()=>{
 try{const u=new URL(el('url').value);if(u.protocol!=='https:'||u.username||u.password)throw Error();play(u.href)}catch{warn('Укажите HTTPS-адрес потока без пароля')}
};
el('song').onchange=()=>{const f=el('song').files[0];if(f)play(URL.createObjectURL(f))};
function drawStats(s){
 const m={'FPS':s.fps,'Чип, °C':Number.isFinite(s.cpuC)?s.cpuC.toFixed(1):'—','Блок RAM, КиБ':Math.round(s.heap_block/1024),'PSRAM, МиБ':(s.psram_free/1048576).toFixed(1)};
 el('metrics').replaceChildren(...Object.entries(m).map(([label,value])=>{
  const d=document.createElement('div'),b=document.createElement('strong');d.textContent=label;b.textContent=value;d.append(b);return d;
 }));
 const a=el('levels').getContext('2d');a.clearRect(0,0,320,112);
 history.push(s.bands||[]);if(history.length>56)history.shift();
 history.forEach((bands,y)=>bands.forEach((v,x)=>{a.fillStyle='hsl('+(195-v*.66)+' 90% '+(v*.27)+'%)';a.fillRect(x*20,110-2*y,19,2)}));
 const b=el('graph').getContext('2d');b.clearRect(0,0,320,96);graphs.push([s.fps,s.heap_block]);if(graphs.length>80)graphs.shift();
 ['#64ffe0','#ffad67'].forEach((color,i)=>{
  const max=Math.max(1,...graphs.map(v=>v[i]));b.strokeStyle=color;b.lineWidth=2;b.beginPath();
  graphs.forEach((v,k)=>b.lineTo(k*4,92-v[i]*85/max));b.stroke();
 });
 txt('bpm',s.mic?(s.calibrating?'Калибровка…':(s.bpm||'—')+' BPM · порог '+(s.floor||0)):'Нет данных I2S');
 const labels={volts:'В',lux:'лк',watts:'Вт',amps:'А',roomC:'°C',rh:'% влажности',co2:'ppm CO₂'};
 txt('readings',Object.entries(labels).filter(([k])=>Number.isFinite(s[k])).map(([k,v])=>Number(s[k].toFixed(2))+' '+v).join(' · ')||'Нет свежих показаний');
 if(!tilted&&Number.isFinite(s.ax)){dx=s.ax;dy=s.ay}
}
// Pro shows run on the controller. The browser only submits a compact recipe.
let poster=null;
const modes=['','Гирлянда','Огонь','Светомузыка','Ступени','Световая кисть','Цвет с датчика','Один цвет','Закат'];
const hints=['','8 рисунков × 5 палитр.','Пламя с искрами выбранного цвета.','Включите микрофон в настройках.','Каждая строка матрицы — одна ступень. После выдержки гаснут по очереди.','Для линейки по вертикали. Ведите лампу равномерно перед камерой с длинной выдержкой. Изображение повторяется по столбцам.','Включите TCS34725 в разделе датчиков и направьте на экран.','Цвет применяется при текущей яркости.','Плавное затухание до выключения.'];
function options(id,items){el(id).replaceChildren(...items.map((s,i)=>new Option(s,i)))}
options('palette',['Мой цвет','Радуга','Хвоя и ягоды','Лёд','Янтарь']);
function chooseShow(){
 const k=+el('kind').value;
 options('pattern',k===3?['Спектр','Зеркало','Три полосы','Пульс баса']:['Волна','Комета','Искры','Дыхание','Бегущие огни','Диагональ','От центра','Светлячки']);
 for(const [id,list] of Object.entries({var:[1,3],pal:[1],color:[1,2,3,4,7,8],hold:[4,8],period:[1,2,4,5],reverse:[1,4,5],bmp:[5]}))
   el(id+'Row').hidden=!list.includes(k);
 txt('modeHint',hints[k]);
}
el('kind').onchange=chooseShow;chooseShow();
const toHex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
let imageSeq=0;
el('picture').onchange=async()=>{
 const seq=++imageSeq,file=el('picture').files[0],c=el('poster');
 poster=null;c.hidden=true;
 if(!file)return;
 if(file.size>4194304||!['image/png','image/jpeg','image/bmp','image/x-ms-bmp'].includes(file.type))return warn('Выберите BMP, PNG или JPEG до 4 МиБ');
 try{
  const b=await createImageBitmap(file);
  if(seq!==imageSeq){b.close();return}
  const ratio=Math.min(1,256/b.width,Math.min(64,state.height||16)/b.height,Math.sqrt(1280/(b.width*b.height)));
  c.width=Math.max(1,Math.floor(b.width*ratio));c.height=Math.max(1,Math.floor(b.height*ratio));
  const g=c.getContext('2d');g.fillRect(0,0,c.width,c.height);g.drawImage(b,0,0,c.width,c.height);b.close();
  poster={w:c.width,h:c.height,rgb:toHex(g.getImageData(0,0,c.width,c.height).data.filter((_,i)=>i%4!==3))};
  c.hidden=false;txt('modeHint',hints[5]+' '+c.width+' × '+c.height);
 }catch{warn('Изображение не открылось')}
};
el('runShow').onclick=report(async()=>{
 const mode=+el('kind').value;
 if(transmitting||state.stream||state.rising||state.playlist||!state.pwr)throw Error('Включите свет и завершите активные потоки, рассвет или очередь');
 if(mode===5&&!poster)throw Error('Выберите изображение');
 if(mode===6&&!Number.isFinite(state.ambient))throw Error('Нет сигнала TCS34725');
 if(mode===3&&!state.mic)throw Error('Включите микрофон');
 await cmd({op:'show',mode,variant:+el('pattern').value+(mode===1?8*+el('palette').value:0),
   period:el('periodRow').hidden?100:field('period'),hold:el('holdRow').hidden?15:field('hold'),
   reverse:el('reverse').checked,color:el('glow').value.slice(1),...(mode===5?poster:{})});
});
el('endShow').onclick=report(()=>cmd({op:'endShow'}));
function showStatus(s){
 const ok=Number.isInteger(s.show12);
 el("setRGB").disabled=!ok;txt("onDevice",ok?"Последний RGB на лампе · #"+Number(s.showRGB||0).toString(16).padStart(6,"0").toUpperCase():"Предпросмотр · для передачи нужна Pro");
 el('runShow').disabled=!ok;el('endShow').disabled=!s.show12;
 if(ok)txt('showStatus',s.show12?'На лампе · '+modes[s.show12]:'Готово к запуску');
}

let layout=[],mapKey;
function paintMap(){
 const g=el('grid').getContext('2d'),a=480/w,b=480/h;
 g.clearRect(0,0,480,480);g.textAlign='center';g.textBaseline='middle';
 g.font=Math.floor(Math.min(20,a/3,b*.6))+'px system-ui';
 for(let i=0;i<w*h;i++){
  const n=layout.indexOf(i),x=i%w*a,y=Math.floor(i/w)*b;
  g.fillStyle=n<0?'#273144':n===layout.length-1?'#ffb269':'#66d4bf';g.fillRect(x+1,y+1,a-2,b-2);
  if(n>=0){g.fillStyle='#101726';g.fillText(n,x+a/2,y+b/2)}
 }
 el('mapped').disabled=layout.length!==w*h;
 if(el('mapped').disabled)el('mapped').checked=false;
 txt('mapCount',layout.length+' / '+w*h);
 store(mapKey,{layout,on:el('mapped').checked});
}
function loadMap(){
 mapKey='map'+w+'x'+h;
 const saved=read(mapKey,{}),a=saved.layout;
 layout=Array.isArray(a)&&a.length<=w*h&&new Set(a).size===a.length&&a.every(n=>Number.isInteger(n)&&n>=0&&n<w*h)?a:[];
 el('mapped').checked=!!saved.on;paintMap();
}
function outputFrame(){
 if(scan||!el('mapped').checked||layout.length!==w*h)return frame;
 const data=new Uint8Array(frame.length);
 layout.forEach((p,i)=>data.set(frame.subarray(p*3,p*3+3),i*3));
 return data;
}
el('mapped').onchange=paintMap;
el('zig').onclick=()=>{layout=Array.from({length:w*h},(_,i)=>Math.floor(i/w)%2?i+w-1-2*(i%w):i);paintMap()};
el('resetMap').onclick=()=>{layout=[];paintMap()};
el('backMap').onclick=()=>{layout.pop();paintMap()};
el('grid').onclick=e=>{
 const r=el('grid').getBoundingClientRect();
 const x=Math.floor((e.clientX-r.left)*w/r.width),y=Math.floor((e.clientY-r.top)*h/r.height),p=y*w+x;
 if(x>=0&&x<w&&y>=0&&y<h&&!layout.includes(p)){layout.push(p);paintMap()}
};

let playing=false,paddle=6,star=7,row=0,points=0,lives=3,fall=0;
function playFrame(now){
 if(playing&&now-fall>Math.max(170,420-points*14)){
  fall=now;
  if(++row===13){
   if(Math.abs(paddle-star)<=1)points++;else lives--;
   row=0;star=Math.floor(Math.random()*18);
   if(!lives){playing=false;txt('startGame','Снова');warn('Игра окончена · '+points);stop()}
  }
 }
 const g=el('game').getContext('2d');
 g.clearRect(0,0,432,336);
 g.fillStyle='#ffbe59';g.fillRect(star*24+2,row*24+2,20,20);
 g.fillStyle='#56dac6';g.fillRect((paddle-1)*24,314,72,20);
 txt('score','Очки '+points+' · Жизни '+lives);
 if(!playing)return;
 frame.fill(0);
 for(let i=-1;i<=1;i++)frame.set([20,190,167],3*((h-1)*w+Math.floor((paddle+i)*w/18)));
 frame.set([245,148,16],3*(Math.floor(row*h/14)*w+Math.floor(star*w/18)));
}
el('startGame').onclick=()=>{
 playing=!playing;
 if(playing){points=row=0;lives=3;fall=performance.now();scan=false}
 txt('startGame',playing?'Закончить':'Играть');
};
el('arcade').ontoggle=()=>{if(!el('arcade').open&&playing)el('startGame').click()};
function steer(e){
 const r=el('game').getBoundingClientRect();
 paddle=Math.max(1,Math.min(16,Math.floor((e.clientX-r.left)*18/r.width)));
}
el('game').onpointerdown=steer;el('game').onpointermove=e=>{if(e.buttons)steer(e)};
window.addEventListener('keydown',e=>{
 if(!playing||!['ArrowLeft','ArrowRight'].includes(e.key)||e.target.matches('input,select'))return;
 e.preventDefault();paddle=Math.max(1,Math.min(16,paddle+(e.key==='ArrowLeft'?-1:1)));
});
playFrame(0);

let init=false;
async function poll(){
 if(!document.hidden){
 try{
 const s=demo?{profile:'Демо без платы',width:16,height:16,fps:42,heap_block:45000,psram_free:7100000}:await req('/state');
 state=s;showStatus(s);
  document.getElementById('radioLink').hidden=s.profile!=='FireLamp Pro'||!(s.uiExpected>=5);
 txt('status',s.profile+' · '+(s.width||0)+' × '+(s.height||0)+' · '+(s.pwr?'включена':demo?'пример данных':'выключена'));
 if(!init){
  init=true;
  w=Math.min(32,s.width||16);h=Math.min(32,s.height||16);layers=[new Layer(),new Layer()];frame=new Uint8ClampedArray(3*w*h);sync();
  loadMap();
  el('bass').value=s.bass??100;el('high').value=s.treble??100;el('gain').checked=!!s.autoGain;
  el('shunt').value=s.shunt||100;
  document.querySelectorAll('[data-mask]').forEach(c=>c.checked=!!(s.sensors&+c.dataset.mask));
 }
 if(transmitting&&(!s.pwr||s.rising||s.playlist||s.stream))stop();
 el('send').disabled=!s.lab;
 for(const k of ['eq','quiet','clear'])el(k).disabled=!s.lab||!s.mic;
 el('sensors').disabled=!s.lab;el('mp3').disabled=!s.dfplayer;
 drawStats(s);
 if(el('adaptive').checked&&s.pwr&&!s.rising&&!s.playlist&&Number.isFinite(s.lux)&&Date.now()-lastLux>5000){
  const target=Math.min(field('ceiling'),Math.round(2+Math.sqrt(s.lux)*1.8));
  lastLux=Date.now();if(Math.abs(s.brtpct-target)>=3)await req('/cmd?brtpct='+target);
 }
 }catch{txt('status','Потеря связи · проверяю повторно');if(transmitting)stop()}
 }
 setTimeout(poll,el('sound').open&&state.mic?350:1800);
}
sync();poll();requestAnimationFrame(animate);

const channels=['red','green','blue'];
function previewRGB(){
 const rgb=channels.map(id=>+el(id).value),hex='#'+toHex(rgb);
 channels.forEach((name,i)=>txt(name[0]+'Val',rgb[i]));
 txt('hexColor',hex.toUpperCase());el('chip').style.background=hex;
 return hex.slice(1);
}
for(const id of channels)el(id).oninput=previewRGB;
const labels=['Красный','Зелёный','Синий','Белый','Тёплый белый','Оранжевый','Жёлтый','Мятный','Бирюзовый','Голубой','Фиолетовый','Розовый'];
['ff0000','00ff00','0000ff','ffffff','ffae62','ff5800','ffdf00','36ffa8','00ffff','2790ff','8b35ff','ff2688'].forEach((hex,i)=>{
 const b=document.createElement('button');
 b.title=labels[i];b.setAttribute('aria-label',b.title);
 b.style.cssText='background:#'+hex+';padding:0;border-radius:12px';
 b.onclick=()=>{channels.forEach((id,k)=>el(id).value=parseInt(hex.slice(2*k,2*k+2),16));previewRGB()};
 el('swatches').append(b);
});
previewRGB();
el('setRGB').onclick=report(async()=>{
 if(!state.pwr||transmitting||state.stream||state.rising||state.playlist)throw Error('Включите свет и остановите текущий поток, очередь или рассвет');
 await cmd({op:'show',mode:7,color:previewRGB(),variant:0,period:100,hold:10,reverse:false});
});
