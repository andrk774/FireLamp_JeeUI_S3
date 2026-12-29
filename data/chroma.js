'use strict';
window.LampColor=(()=>{
 const clamp=v=>Math.min(1,Math.max(0,v)),byte=v=>Math.round(clamp(v/255)*255);
 const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
 const hex=c=>'#'+c.map(v=>byte(v).toString(16).padStart(2,'0')).join('');
 const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
 function lab(c){
  const [r,g,b]=c.map(n=>n/255).map(t=>t<=.04045?t/12.92:((t+.055)/1.055)**2.4);
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),
        m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),
        s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return [.2104542553*l+.793617785*m-.0040720468*s,
          1.9779984951*l-2.428592205*m+.4505937099*s,
          .0259040371*l+.7827717662*m-.808675766*s];
 }
 function linear([v,a,b]){
  const l=(v+.3963377774*a+.2158037573*b)**3,
        m=(v-.1055613458*a-.0638541728*b)**3,
        s=(v-.0894841775*a-1.291485548*b)**3;
  return [4.0767416621*l-3.3077115913*m+.2309699292*s,
    -1.2684380046*l+2.6097574011*m-.3413193965*s,
    -.0041960863*l-.7034186147*m+1.707614701*s];
 }
 function output([l,a,b]){
  // Reduce chroma along the hue ray instead of clipping the brightest channel.
  let k=1,lo=0,hi=1,c=linear([l,a,b]);
  if(c.some(v=>v<-.00001||v>1.00001))for(let i=0;i<12;i++){
   k=(lo+hi)/2;
   if(linear([l,k*a,k*b]).every(v=>v>=0&&v<=1))lo=k;else hi=k;
   c=linear([l,lo*a,lo*b]);
  }
  return c.map(v=>byte(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055)));
 }
 function polar(c,deg){
  const [l,a,b]=lab(c),t=deg*Math.PI/180;
  return output([l,a*Math.cos(t)-b*Math.sin(t),b*Math.cos(t)+a*Math.sin(t)]);
 }
 function mix(a,b,t,mode='lab'){
  if(mode==='rgb')return lerp(a,b,t).map(byte);
  let x=lab(a),y=lab(b),p=lerp(x,y,t);
  if(mode==='cw'||mode==='ccw'){
   const h=Math.atan2(x[2],x[1]),e=Math.atan2(y[2],y[1]),T=Math.PI*2;
   const u=h+t*((e-h+T)%T-(mode==='cw'?0:T)),r=Math.hypot(x[1],x[2])*(1-t)+Math.hypot(y[1],y[2])*t;
   p=[p[0],r*Math.cos(u),r*Math.sin(u)];
  }
  return output(p);
 }
 function dist(a,b){return a.reduce((s,x,i)=>s+(x-b[i])**2,0)}
 function clusters(colors,n){
  if(!colors.length)return [];
  let centers=[colors[0]];
  while(centers.length<n){
   let best=0,pt;
   for(const c of colors){const d=Math.min(...centers.map(p=>dist(p,c)));if(d>best){best=d;pt=c}}
   if(!pt)break;
   centers.push(pt);
  }
  for(let j=0;j<6;j++){
   const sums=centers.map(()=>[0,0,0,0]);
   for(const c of colors){
    const d=centers.map(p=>dist(p,c)),s=sums[d.indexOf(Math.min(...d))];
    for(let k=0;k<3;k++)s[k]+=c[k];s[3]++;
   }
   centers=sums.map((s,i)=>s[3]?s.slice(0,3).map(v=>byte(v/s[3])):centers[i]);
  }
  return centers;
 }
 function gpl(text){
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);
  if(lines.shift()?.trim()!=='GIMP Palette')throw Error('В начале нужен заголовок GIMP Palette');
  const items=[];
  for(const line of lines){
   if(!line.trim()||/^\s*(#|Name:|Columns:)/.test(line))continue;
   const m=line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)(?:\s+(.+))?\s*$/);
   if(!m||m.slice(1,4).some(x=>+x>255))throw Error('Проверьте значения RGB в GPL');
   items.push({c:hex(m.slice(1,4).map(Number)),name:(m[4]||'Образец').slice(0,48)});
   if(items.length>128)throw Error('До 128 образцов');
  }
  if(!items.length)throw Error('В файле нет цветов');
  return items;
 }
 function family(c){
  const [,a,b]=lab(rgb(c));
  return Math.hypot(a,b)<.025?'серый':['красный','оранжевый','жёлтый','зелёный','бирюзовый','голубой','синий','фиолетовый'][Math.floor((Math.atan2(b,a)*180/Math.PI+372)%360/45)];
 }
 const markup=`
 <div class="row"><label>Цветовой режим <select id="tint"><option value="off">Исходный</option><option value="ramp">По яркости</option><option value="split">Свет и тени</option><option value="gray">Серый</option><option value="tiles">Мозаика</option></select></label>
 <select id="mode" aria-label="Смешивание"><option value="lab">OKLab</option><option value="rgb">RGB</option><option value="cw">По кругу ↻</option><option value="ccw">По кругу ↺</option></select></div>
 <canvas id="ramp" width="256" height="20"></canvas>
 <p>Цвет · позиция в % · доля мозаики · закрепить</p><div id="stops"></div>
 <div class="row"><button id="random">Перемешать</button><button id="triad">Триада</button><button id="opposite">Пара</button><button id="seam">Мягкий стык</button></div>
 <label>Блок, уровней <input id="bands" type="range" min="1" max="100" value="1"></label>
 <label>Насыщенность <input id="sat" type="range" value="100"></label>
 <label>Рассеиватель, мм <input id="diffuse" type="range" min="0" max="10" value="0"></label>
 <p>Ток на весь экран для каждого цвета, без учёта яркости и потребления контроллера. Модель одного пикселя при полном белом <input type="number" min="1" max="100" value="60" id="ma"> мА.</p><output id="amps"></output>
 <details><summary>Фото и палитры GIMP</summary>
 <input id="ref" type="file" accept="image/png,image/jpeg"><canvas id="crop" hidden width="200" height="160"></canvas>
 <p>Выделите на снимке прямоугольник. Фото остаётся на устройстве.</p>
 <div class="row"><button id="sample">Взять 5 цветов</button><button id="paper">Эталон</button><button id="surround">Сравнить фон</button></div><output id="comparison"></output>
 <textarea id="gplText" placeholder="Вставьте текст GIMP Palette"></textarea>
 <input type="file" accept=".gpl,text/plain" id="gplFile">
 <button id="loadGpl">Импорт GPL</button>
 <div class="row"><input id="findColor" placeholder="Имя или семейство"><select id="library" aria-label="Библиотека"></select><button id="pickColor">В начало</button></div>
 <div class="row"><input id="colorName" maxlength="48" placeholder="Имя первого цвета"><button id="nameColor">Запомнить</button></div>
 <div class="row"><label>Оставить тонов <input type="number" min="2" max="5" id="reduceN" value="3"></label><button id="reduce">Объединить близкие</button></div>
 </details>
 <details><summary>Смешение и поправки</summary>
 <p>Смешайте первые две краски и сохраните пропорции.</p>
 <div class="row"><input type="range" id="ratio" value="50"><button id="mix">В последний образец</button></div><select id="mixed" aria-label="Сохранённые смеси"></select><button id="again">Повторить смесь</button>
 <p>Поправка для плафона или второй ленты. Сравните один и тот же образец и укажите измеренные цвета.</p>
 <div class="row">Эталон <input type="color" id="ideal" value="#ffffff"> На ленте <input type="color" id="actual" value="#ffffff"></div>
 <div class="row"><input id="shadeName" placeholder="Название плафона" maxlength="32"><button id="storeShade">Запомнить поправку</button></div>
 <select id="shade" aria-label="Поправка"></select><output id="gains"></output></details>`;
 function mount($,say){
  const key='firelamp.color.v1';
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{}
  const list=n=>Array.isArray(saved[n])?saved[n].slice(0,128):[];
  let colors=['#0b102e','#5648e7','#ef4678','#faab66','#fff6cf'],selected=[],map=[],paper=null;
  let library=list('library').filter(x=>/^#[0-9a-f]{6}$/i.test(x?.c)),mixtures=list('mixtures'),shades=list('shades');
  function persist(){try{localStorage.setItem(key,JSON.stringify({library,mixtures,shades}))}catch{say('Локальное хранилище недоступно')}}
  const stops=colors.map((color,i)=>{
   const el=document.createElement('div');el.className='row';
   el.innerHTML='<input type="color" value="'+color+'"><input type="number" min="0" max="100" value="'+25*i+'"><input type="range" min="0" max="100" value="50"><input type="checkbox">';
   const controls=[...el.children];
   controls.forEach((x,k)=>{x.setAttribute('aria-label',['Цвет','Позиция','Вес','Фиксация'][k]+' '+(i+1));x.oninput=update});
   $('stops').append(el);
   return controls;
  });
  function update(){
   colors=stops.map(r=>r[0].value);
   const knots=stops.map(([c,pos,w])=>[rgb(c.value),clamp(+pos.value/100),+w.value]).sort((a,b)=>a[1]-b[1]);
   const scale=+ $('bands').value;
   map=Array.from({length:256},(_,i)=>{
    const v=floorBlock(i,scale)/255;
    const n=knots.findIndex(k=>k[1]>=v);
    if(n<=0)return knots[n===0?0:4][0];
    const [a,x]=knots[n-1],[b,y]=knots[n];
    return mix(a,b,(v-x)/(y-x),$('mode').value);
   });
   const ctx=$('ramp').getContext('2d');
   map.forEach((v,i)=>{ctx.fillStyle=hex(v);ctx.fillRect(i,0,1,20)});
   const count=Number($('size').value)**2,ma=Math.min(100,Math.max(1,+$('ma').value));
   $('amps').textContent=colors.map(s=>(rgb(s).reduce((a,b)=>a+b,0)*count*ma/765000).toFixed(2)).join(' · ')+' А';
  }
  function floorBlock(i,b){return Math.floor(i/b)*b}
  function set(values){values.forEach((v,i)=>{if(i<5)stops[i][0].value=v});update();$('tint').value='ramp'}
  for(const id of ['bands','mode','ma','size'])$(id).addEventListener('input',update);
  $('random').onclick=()=>set(stops.map(([c,,,locked])=>locked.checked?c.value:hex([0,1,2].map(()=>Math.random()*255))));
  $('triad').onclick=()=>set([0,120,240,120,0].map(a=>hex(polar(rgb(colors[0]),a))));
  $('opposite').onclick=()=>set([0,180,0,180,0].map(a=>hex(polar(rgb(colors[0]),a))));
  $('seam').onclick=()=>{
   const d=colors.map((c,i)=>dist(lab(rgb(c)),lab(rgb(colors[(i+1)%5]))));
   const k=1+d.indexOf(Math.min(...d));set(colors.slice(k).concat(colors.slice(0,k)));
   say('Ближайшие оттенки перенесены на края шкалы');
  };
  function options(){
   const q=$('findColor').value.toLowerCase();
   $('library').replaceChildren(...library.map((v,i)=>new Option(v.name+' · '+family(v.c)+' '+v.c,i)).filter(o=>o.text.toLowerCase().includes(q)));
   $('mixed').replaceChildren(...mixtures.map((v,i)=>new Option(v.a+' + '+v.b+' · '+v.r+'%',i)));
   $('shade').replaceChildren(new Option('Без коррекции',''),...shades.map((v,i)=>new Option(v.name,i)));
  }
  $('nameColor').onclick=()=>{library.unshift({name:$('colorName').value||'Образец',c:colors[0]});library.length=Math.min(128,library.length);options();persist()};
  $('pickColor').onclick=()=>{let c=library[$('library').value];if(c)set([c.c])};
  $('findColor').oninput=options;
  $('loadGpl').onclick=()=>{
   try{library=gpl($('gplText').value);options();persist();set(library.slice(0,5).map(x=>x.c))}catch(e){say(e.message)}
  };
  $('gplFile').onchange=async()=>{
   try{const f=$('gplFile').files[0];if(!f||f.size>65536)throw Error('Нужен GPL до 64 КиБ');
    $('gplText').value=await f.text();$('loadGpl').click()}catch(e){say(e.message)}
  };
  $('reduce').onclick=()=>{
   const c=clusters(colors.map(rgb),Math.round(Math.min(5,Math.max(2,+$('reduceN').value))));
   set(colors.map(x=>{let d=c.map(y=>dist(y,rgb(x)));return hex(c[d.indexOf(Math.min(...d))])}));
  };
  function doMix({a,b,r}){set([...colors.slice(0,4),hex(mix(rgb(a),rgb(b),r/100))])}
  $('mix').onclick=()=>{
   const v={a:colors[0],b:colors[1],r:+$('ratio').value};
   mixtures.unshift(v);mixtures=mixtures.slice(0,24);options();persist();doMix(v);
  };
  $('again').onclick=()=>{const v=mixtures[$('mixed').value];if(v)doMix(v)};
  $('storeShade').onclick=()=>{
   const src=rgb($('actual').value),ideal=rgb($('ideal').value);
   const gain=ideal.map((x,i)=>Math.min(2,x/Math.max(1,src[i])));
   shades.unshift({name:$('shadeName').value||'Плафон',gain});shades=shades.slice(0,16);options();persist();$('shade').value='0';$('shade').onchange();
  };
  $('shade').onchange=()=>{$('gains').textContent=(shades[$('shade').value]?.gain||[1,1,1]).map(x=>x.toFixed(2)).join(' × ')};
  let start=null,photo;
  const crop=$('crop'),src=crop.getContext('2d',{willReadFrequently:true});
  $('ref').onchange=async()=>{
   const f=$('ref').files[0];if(!f||f.size>6e6)return say('Выберите изображение до 6 МБ');
   try{const im=await createImageBitmap(f);src.drawImage(im,0,0,200,160);im.close();
    photo=src.getImageData(0,0,200,160);crop.hidden=false;region([0,0],[200,160]);
   }catch{say('Не удалось прочитать изображение')}
  };
  function region(a,b){
   const x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]),w=Math.abs(a[0]-b[0])||1,h=Math.abs(a[1]-b[1])||1;
   src.putImageData(photo,0,0);
   const pixels=src.getImageData(x,y,w,h).data;selected=[];
   for(let i=0;i<pixels.length;i+=4*Math.max(1,Math.floor(w*h/720)))selected.push(Array.from(pixels.slice(i,i+3)));
   src.strokeStyle='white';src.strokeRect(x,y,w,h);
  }
  function xy(e){
   const rect=crop.getBoundingClientRect();
   return [199*clamp((e.clientX-rect.x)/rect.width),159*clamp((e.clientY-rect.y)/rect.height)].map(Math.round);
  }
  crop.onpointerdown=e=>{start=xy(e);crop.setPointerCapture(e.pointerId)};
  crop.onpointermove=e=>{if(start)region(start,xy(e))};
  crop.onpointerup=e=>{if(start)region(start,xy(e));start=null};
  crop.onpointercancel=()=>{start=null};
  $('sample').onclick=()=>{if(selected.length)set(clusters(selected,5).map(hex));else say('Выберите фотографию')};
  $('paper').onclick=()=>{if(selected.length){paper=clusters(selected,1)[0];say('Эталон '+hex(paper))}};
  $('surround').onclick=()=>{
   if(!paper||!selected.length)return say('Выберите эталонный участок');
   const background=clusters(selected,1)[0];$('comparison').textContent=hex(paper)+' / '+hex(background)+' · разница RGB '+background.map((v,i)=>v-paper[i]).join(', ');
  };
  options();update();
  return {colors:()=>colors,process(bytes){
   const type=$('tint').value,sat=+$('sat').value/100,gain=shades[$('shade').value]?.gain||[1,1,1];
   const weights=stops.map(x=>+x[2].value),sum=weights.reduce((a,b)=>a+b);
   if(type==='off'&&sat===1&&!$('shade').value)return;
   for(let i=0;i<bytes.length;i+=4){
    const y=Math.round(.213*bytes[i]+.715*bytes[i+1]+.072*bytes[i+2]);
    let c=type==='gray'?[y,y,y]:type==='ramp'?map[y]:type==='split'?lerp(rgb(colors[0]),rgb(colors[4]),y/255):bytes.subarray(i,i+3);
    if(type==='tiles'){
     let r=((i/4+3)*.61803398875%1)*sum;
     c=rgb(colors[Math.max(0,weights.findIndex(k=>(r-=k)<0))]);
    }
    const l=.213*c[0]+.715*c[1]+.072*c[2];
    for(let j=0;j<3;j++)bytes[i+j]=byte((l+(c[j]-l)*sat)*gain[j]);
   }
  }};
 }
 return {rgb,hex,lab,output,mix,clusters,gpl,mount,markup};
})();
