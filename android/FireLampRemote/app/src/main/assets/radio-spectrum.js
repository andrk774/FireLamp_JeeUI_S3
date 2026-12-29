'use strict';
// Local instruments. A frame contains 64 ms at 16 kHz. No audio is written to
// storage. Only the explicitly enabled 16×16 rendered image can reach a lamp.
window.RadioSpectrum=(()=>{
 const N=1024,HZ=16000,STEP=HZ/N,TAU=Math.PI*2;
 const clip=(v,max=1)=>Math.max(0,Math.min(max,v));
 const modes=['След голоса','Баланс стерео','Обертоны','Начало звука','Пульс тишины',
  'Барабанные круги','Громкость за минуту','Камертон','Октавы','Плотность атак',
  'Спектральный центр','Ровность ритма','Спад после хлопка','Гравюра','Подавление гула',
  'Перекличка','Осциллограф','Три пика','Согласие каналов','Струны','Делитель ритма',
  'Звуковая обстановка','Контур паузы','След на цилиндре','Отклик микрофона'];
 const calibration=[125,250,500,1000,2000,4000,6000];
 const dotColors=['#5ce9c7','#ffba69','#bba0ff'];
 function controls(detail,button){
  const options=items=>items.map((v,i)=>'<option value="'+i+'">'+v+'</option>').join('');
  return detail('eq','Свет и звук',
   '<small>Микрофон телефона работает только при открытом анализаторе, до 15 минут. Звук внутри приложения не записывается и не отправляется. Демосигнал беззвучный.</small>'+
   '<label>Рисунок<select data-sound="mode">'+options(modes)+'</select></label>'+
   '<canvas width="256" height="256" aria-label="Световой анализ звука" data-sound="canvas" style="border-radius:16px;background:#0b121b;width:min(100%,256px);margin:auto"></canvas>'+
   '<small data-sound="readout" role="status">Выберите источник.</small>'+
   '<div class="rd-actions">'+button('mic','Микрофон')+button('synthetic','Демосигнал')+button('silence','Стоп','rd-danger')+'</div>'+
   '<small data-sound="hint"></small>'+
   '<label>Фильтр гула<select data-sound="notch"><option value="0">Выкл.</option><option value="50">50 Гц</option><option value="60">60 Гц</option></select></label>'+
   '<label hidden>Камертон, Гц<input type="number" value="440" min="80" max="3000" data-sound="target"></label>'+
   '<label hidden>Световой акцент<select data-sound="divide"><option value="2">Каждый второй удар</option><option value="4">Каждый четвёртый</option></select></label>'+
   '<div hidden data-sound="colors">'+dotColors.map((c,i)=>'<input type="color" aria-label="Пик '+(i+1)+'" value="'+c+'">').join('')+'</div>'+
   '<div hidden data-sound="test"><label>Внешний тон, Гц<select data-sound="frequency">'+options(calibration)+'</select></label>'+
   button('measure','Измерить отклик')+'<small data-sound="response"></small></div>'+
   '<label class="rd-check"><input type="checkbox" data-sound="stream">Передавать только пиксели на Pro</label>'+
   '<small data-sound="connection"></small>');
 }
 // Second-order notch. Preserve filter state across contiguous windows.
 function filter(input,hz,state){
  if(!hz)return input;
  if(state.hz!==hz)Object.assign(state,{hz,x1:0,x2:0,y1:0,y2:0});
  const c=2*Math.cos(TAU*hz/HZ),r=.997;
  return input.map(x=>{
   const y=x-c*state.x1+state.x2+r*c*state.y1-r*r*state.y2;
   state.x2=state.x1;state.x1=x;state.y2=state.y1;state.y1=y;
   return y;
  });
 }
 function fft(samples){
  const re=new Float64Array(N),im=new Float64Array(N);
  for(let i=0,j=0;i<N;i++){
   re[j]=samples[i]*(.5-.5*Math.cos(TAU*i/N));
   let bit=N>>1;
   while(bit&&j&bit){j^=bit;bit>>=1}
   j|=bit;
  }
  for(let len=2;len<=N;len*=2){
   const half=len>>1;
   for(let k=0;k<half;k++){
    const c=Math.cos(-TAU*k/len),s=Math.sin(-TAU*k/len);
    for(let i=k;i<N;i+=len){
     const j=i+half,x=c*re[j]-s*im[j],y=c*im[j]+s*re[j];
     re[j]=re[i]-x;im[j]=im[i]-y;re[i]+=x;im[i]+=y;
    }
   }
  }
  return re.slice(0,N/2).map((v,i)=>4*Math.hypot(v,im[i])/N);
 }
 function analyze(left,right,notch,filters){
  const a=filter(left,notch,filters[0]),b=right?filter(right,notch,filters[1]):a;
  let l=0,r=0,cross=0;
  for(let i=0;i<N;i++){l+=a[i]*a[i];r+=b[i]*b[i];cross+=a[i]*b[i]}
  const x=l>=r?a:b,mag=fft(x),oct=new Float64Array(8),peaks=[];
  let energy=0,first=0,second=0,trigger=0;
  for(let i=2;i<mag.length-1;i++){
   const hz=i*STEP,power=mag[i]*mag[i];
   energy+=power;first+=power*hz;second+=power*hz*hz;
   oct[Math.min(7,Math.floor(Math.log2(hz/31.25)))]+=power;
   if(mag[i]>.002&&mag[i]>mag[i-1]&&mag[i]>=mag[i+1]){
    const l=Math.log(mag[i-1]+1e-10),m=Math.log(mag[i]),r=Math.log(mag[i+1]+1e-10);
    peaks.push({hz:(i+.5*(l-r)/(l-2*m+r))*STEP,power:mag[i]});
   }
  }
  peaks.sort((a,b)=>b.power-a.power);
  const max=peaks[0]?.power||0;
  // Prefer a strong lower component if the loudest peak is its harmonic.
  const fundamental=peaks.slice(0,5).filter(p=>p.power>max*.25&&p.hz>=65&&
   Math.abs(peaks[0].hz/p.hz-Math.round(peaks[0].hz/p.hz))<.04).sort((a,b)=>a.hz-b.hz)[0];
  const pitch=fundamental?.hz||0;
  const harmonics=peaks.filter(p=>pitch&&Math.abs(p.hz/pitch-Math.round(p.hz/pitch))<.05).map(p=>Math.round(p.hz/pitch));
  for(let i=1;i<N/2;i++)if(x[i-1]<=0&&x[i]>0){trigger=i;break}
  const center=first/(energy||1);
  return {pitch,peaks,harmonics,mag,center,width:Math.sqrt(Math.max(0,second/(energy||1)-center**2)),
   trigger,wave:x.slice(trigger,trigger+400),oct:oct.map(Math.sqrt),level:Math.sqrt(Math.max(l,r)/N),
   pan:(Math.sqrt(r)-Math.sqrt(l))/(Math.sqrt(l)+Math.sqrt(r)||1),corr:cross/(Math.sqrt(l*r)||1),stereo:!!right};
 }
 function meter(){
  let last=0,lastHit=-Infinity,quiet=0,total=0,accent=-Infinity,phase=0,old=0,background=0;
  let held=null,filters=[{},{}],noise=[],decay=[],hits=[],points=[],median=[],strings=new Float64Array(8);
  return (a,b,t,notch=0,divide=2)=>{
   if(!notch)filters=[{},{}];
   const frame=analyze(a,b,notch,filters),{level,center,oct}=frame;
   const dt=Math.max(0,t-last);last=t;
   const hit=level>Math.max(.012,old*1.8)&&t-lastHit>=125;
   old=level*.65+old*.35;
   if(hit){
    lastHit=t;hits.push(t);total++;
    if(total%divide===0)accent=t;
   }
   if(level>.009){quiet=t;held=oct}
   if(t-lastHit<1800&&Number.isFinite(lastHit)){
    if(hit)decay=[];
    decay.push([t-lastHit,level]);
   }
   hits=hits.filter(v=>t-v<6000);
   const rate=hits.filter(v=>t-v<1000).length;
   const gaps=hits.slice(1).map((v,i)=>v-hits[i]),avg=gaps.reduce((x,y)=>x+y,0)/(gaps.length||1);
   const regular=gaps.length<3?0:clip(1-3*Math.sqrt(gaps.reduce((x,y)=>x+(y-avg)**2,0)/gaps.length)/avg);
   phase=(phase+dt*.0003*(1+rate))%1;
   strings=strings.map((v,i)=>Math.max(v*Math.exp(-dt/400),clip(oct[i]*5)));
   points.push({...{level,hit,center},pitch:frame.pitch});if(points.length>64)points.shift();
   median.push([t,level]);while(t-median[0][0]>=60000)median.shift();
   const sorted=median.map(row=>row[1]).sort((a,b)=>a-b);
   noise.push([t,level>.008?center:0]);while(t-noise[0][0]>4000)noise.shift();
   if(t-noise[0][0]>=3000)background=noise.map(row=>row[1]).sort((a,b)=>a-b)[noise.length>>1];
   return Object.assign(frame,{t,hit,total,rate,regular,phase,background,strings,points,held,decay,
    median:sorted[sorted.length>>1],quiet:t-quiet,pulse:clip(1-(t-lastHit)/250),accent:clip(1-(t-accent)/250)});
  };
 }
 function decode(value){
  const [n,seq,payload]=value.split(':'),bytes=atob(payload);
  if(!['1','2'].includes(n)||bytes.length!==N*n*2)throw Error('Неполное окно сигнала.');
  const a=new Float32Array(N),b=n==='2'?new Float32Array(N):null;
  const read=i=>((bytes.charCodeAt(i+1)<<24|bytes.charCodeAt(i)<<16)>>16)/32768;
  for(let i=0;i<N;i++){a[i]=read(2*i*n);if(b)b[i]=read(4*i+2)}
  return {a,b,seq};
 }
 const hue=hz=>'hsl('+(165+135*clip(hz/4000))+' 82% 64%)';
 const pitchY=hz=>235-210*clip(Math.log2(Math.max(65,hz)/65)/5);
 function draw(g,mode,f,target,colors,response){
  const [mint,gold,violet]=dotColors,level=clip(f.level*5),time=f.t/1000;
  function line(x,y,X,Y,c,weight=5){
   g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.strokeStyle=c;g.lineWidth=weight;g.stroke();
  }
  function disc(x,y,r,c){g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,TAU);g.fill()}
  function ring(r,c,n=1){
   g.beginPath();g.arc(128,128,r,-TAU/4,TAU*(clip(n)-.25));g.lineWidth=12;g.strokeStyle=c;g.stroke();
  }
  function bars(values){
   for(let i=0;i<values.length;i++){
    const x=256*(i+.5)/values.length;
    line(x,240,x,240-218*clip(values[i]),dotColors[i%3],20);
   }
  }
  g.globalAlpha=1;g.fillStyle='#0a151e';g.fillRect(0,0,256,256);
  const n=f.points.length;
  switch(mode){
   case 0:
    for(const [i,p] of f.points.entries())if(p.pitch)disc(244-4*(n-1-i),pitchY(p.pitch),i===n-1?9:3,mint);
    break;
   case 1:
    line(128,12,128,244,'#294451');
    disc(128+f.pan*85,128,6+level*36,mint);break;
   case 2:
    for(const k of f.harmonics.filter(k=>k<=6)){
     const x=22+42*(k-1);
     if(k===1)disc(x,128,13,mint);
     else if(k===2){g.fillStyle=gold;g.fillRect(x-13,115,26,26)}
     else {line(x-12,137,x,113,violet);line(x,113,x+12,137,violet)}
    }
    break;
   case 3:
    f.points.forEach((p,i)=>{const x=254-4*(n-1-i);if(p.hit)line(x,218,x,30,gold);else disc(x,218,2,mint)});
    break;
   case 4:
    disc(128,128,54+23*Math.sin(time*2),hue(f.quiet/3));break;
   case 5:
    ring(32+clip((f.oct[0]+f.oct[1]+f.oct[2])*4)*25,mint);
    ring(74+clip((f.oct[6]+f.oct[7])*4)*36,gold);break;
   case 6:ring(94,mint,level);ring(66,gold,5*f.median);break;
   case 7:{
    const cents=f.pitch?1200*Math.log2(f.pitch/target):0;
    line(128,45,128,211,'#506878');line(18,128,238,128,'#506878');
    if(f.pitch)disc(16+224*clip(.5+cents/200),128,11,Math.abs(cents)<6?mint:gold);break;
   }
   case 8:bars(f.oct.map(v=>Math.sqrt(v*3)));break;
   case 9:
    for(let k=0;k<4;k++)disc(128+89*Math.cos(TAU*(f.phase+k/4)),128+89*Math.sin(TAU*(f.phase+k/4)),10+k*3,mint);
    break;
   case 10:disc(128,128,27+level*82,hue(f.center));break;
   case 11:ring(48+55*f.regular*f.pulse,violet);break;
   case 12:
    for(let i=1;i<f.decay.length;i++){
     const [x,y]=f.decay[i-1],[X,Y]=f.decay[i];
     line(x*.14,230-215*clip(y*4),X*.14,230-215*clip(Y*4),mint);
    }break;
   case 13:
    f.points.forEach((p,i)=>{
     const u=i%8*32+16,v=Math.floor(i/8)*32+16,a=Math.PI*clip(p.center/3200),l=12*clip(p.level*7);
     if(l)line(u-Math.cos(a)*l,v-Math.sin(a)*l,u+Math.cos(a)*l,v+Math.sin(a)*l,hue(p.center),4);
    });break;
   case 14:bars(f.mag.slice(1,11).map(v=>Math.sqrt(v*3)));break;
   case 15:
    for(const [i,p] of f.points.slice(-12).entries()){
     const x=p.center<1000?55:201;
     if(p.level>.009)disc(x,18+19*i,i+2,hue(p.center));
    }break;
   case 16:
    for(let i=1;i<f.wave.length;i++)line(.64*(i-1),128-f.wave[i-1]*112,.64*i,128-f.wave[i]*112,mint,3);
    break;
   case 17:
    f.peaks.slice(0,3).forEach((p,i)=>disc(i*84+44,128,8+clip(p.power*4)*30,colors[i]));break;
   case 18:{
    const w=(f.corr+1)*45+16;
    line(128-w,128,128+w,128,f.corr>0?mint:gold,30);break;
   }
   case 19:
    f.strings.forEach((v,i)=>{
     const y=16+32*i,dy=Math.sin(time*15)*v*14;
     line(0,y,128,y+dy,dotColors[i%3],3);line(128,y+dy,256,y,dotColors[i%3],3);
    });break;
   case 20:disc(128,128,12+96*f.accent,gold);break;
   case 21:
    g.globalAlpha=.35;g.fillStyle=hue(f.background);g.fillRect(0,0,256,256);g.globalAlpha=1;
    ring(40+54*level,mint);break;
   case 22:
    if(f.held){g.globalAlpha=f.quiet?.54:1;
     for(let i=1;i<f.held.length;i++)line(16+(i-1)*32,215-190*clip(f.held[i-1]*5),16+i*32,215-190*clip(f.held[i]*5),violet,7)}
    break;
   case 23:
    for(let i=0;i<12;i++){g.globalAlpha=1-i/12;disc(128+82*Math.cos(time*2-i*.13),128+82*Math.sin(time*2-i*.13),5+25*clip(f.width/2000),mint)}
    break;
   case 24:bars(response.map(x=>x==null?0:(x+75)/75));break;
  }
  g.globalAlpha=1;
 }
 function attach(find,send){
  const q=id=>find('[data-sound="'+id+'"]'),btn=key=>find('[data-rd="'+key+'"]');
  const g=q('canvas').getContext('2d',{willReadFrequently:true});
  const miniature=document.createElement('canvas');miniature.width=miniature.height=16;
  const mini=miniature.getContext('2d',{willReadFrequently:true});
  const response=calibration.map(()=>null);
  let live=false,pending=null,stream=false,timer=0,seq='',measure,current,start;
  const message=text=>q('readout').textContent=text;
  function release(){
   q('stream').checked=false;
   if(stream){
    stream=false;
    Promise.resolve(pending).then(()=>send({op:'release'})).catch(()=>{q('connection').textContent='Проверьте подключение лампы.'});
   }
  }
  function stop(){
   clearInterval(timer);timer=0;
   if(live)window.Native?.radioSound?.('stop');
   live=false;seq='';measure=current=null;
   release();message('Остановлено.');
   g.clearRect(0,0,256,256);
   btn('silence').disabled=true;btn('measure').disabled=true;
  }
  function change(){
   const m=+q('mode').value;
   q('target').parentElement.hidden=m!==7;q('divide').parentElement.hidden=m!==20;
   q('colors').hidden=m!==17;q('test').hidden=m!==24;
   q('hint').textContent=({
    0:'Держите устойчивый звук. Это оценка высоты, без распознавания слов.',
    1:'Положение показывает баланс левого и правого каналов.',
    2:'Круг — основной тон, квадрат — вторая гармоника, уголки — следующие.',
    5:'Внутреннее кольцо — низкие частоты, внешнее — высокие.',
    6:'Снаружи текущий уровень, внутри медиана за последнюю минуту.',
    7:'Середина шкалы соответствует частоте настройки. Ширина шкалы ±100 центов.',
    8:'Восемь полос от 31 Гц до 8 кГц.',
    12:'Хлопните один раз. Кривая показывает спад за 1,8 с.',
    14:'Выберите частоту фильтра ниже. Десять полос до 156 Гц.',
    18:'Широкая полоса — совпадение, узкая — противофаза.',
    24:'Воспроизводите внешние тоны на одинаковом уровне, не меняйте расстояние. Нажимайте «Измерить» для каждого. Сравнение относительное, с учётом динамика и комнаты.'
   })[m]||'Меняйте рисунок без перезапуска анализа.';
  }
  function transmit(t){
   if(!q('stream').checked||pending||t-lastSent<190)return;
   lastSent=t;stream=true;
   mini.drawImage(g.canvas,0,0,16,16);
   const data=mini.getImageData(0,0,16,16).data;
   let rgb='';
   for(let i=0;i<data.length;i++)if(i%4!==3)rgb+=Math.round(data[i]*.16).toString(16).padStart(2,'0');
   pending=send({op:'live',personal:true,w:16,h:16,rgb,blendMs:90}).catch(()=>{
    stream=false;q('stream').checked=false;q('connection').textContent='Нужна личная включённая лампа Pro.';
   }).finally(()=>pending=null);
  }
  let lastSent=0;
  function tick(){
   if(document.hidden||!q('canvas')?.closest('details')?.open){stop();return}
   const t=performance.now()-start;
   if(t>900000){stop();return}
   let a,b;
   if(live){
    const value=window.Native.radioSound('read');
    if(value==='wait')return;
    if(value==='off'||value==='error'){stop();message('Микрофон недоступен или сеанс завершён.');return}
    const frame=decode(value);if(frame.seq===seq)return;
    seq=frame.seq;a=frame.a;b=frame.b;
   }else{
    const hz=+q('mode').value===24?calibration[+q('frequency').value]:220+220*Math.sin(t*.001)**2;
    a=Float32Array.from({length:N},(_,i)=>.32*Math.sin(TAU*i*hz/HZ)*(t%1200<780?1:.01));
    b=a.map(x=>x*Math.sin(t*.002));
   }
   const f=current=measure(a,b,t,+q('notch').value,+q('divide').value);
   const mode=+q('mode').value,target=Math.max(80,Math.min(3000,+q('target').value||440));
   const colors=Array.from(q('colors').children,c=>c.value);
   draw(g,mode,f,target,colors,response);
   const detail=mode===7&&f.pitch?' · '+Math.round(1200*Math.log2(f.pitch/target))+' центов':
    mode===9?' · '+f.rate+' атак/с':mode===18&&f.stereo?' · r = '+f.corr.toFixed(2):'';
   message((live?'Микрофон':'Демо')+' · '+(f.stereo?'стерео':'моно')+' · '+(f.pitch?f.pitch.toFixed(1)+' Гц':'нет тона')+detail);
   btn('measure').disabled=!live;
   transmit(t);
  }
  function begin(mic){
   stop();
   if(mic){
    const status=window.Native.radioSound('start');
    if(status!=='wait'){
     message(status==='permission'?'Разрешите доступ и повторно нажмите «Микрофон».':'Микрофон недоступен.');return;
    }
   }
   message(mic?'Микрофон включён. Ожидание сигнала.':'Демосигнал');
   live=mic;start=performance.now();measure=meter();btn('silence').disabled=false;
   timer=setInterval(()=>{try{tick()}catch(e){stop();message('Анализ остановлен. Проверьте доступ к микрофону.')}},64);
  }
  btn('mic').disabled=!window.Native?.radioSound;
  btn('mic').onclick=()=>begin(true);btn('synthetic').onclick=()=>begin(false);
  btn('silence').onclick=stop;btn('silence').disabled=true;btn('measure').disabled=true;
  btn('measure').onclick=()=>{
   const i=+q('frequency').value;
   if(!current?.pitch||Math.abs(current.pitch-calibration[i])>calibration[i]*.04){
    q('response').textContent='Нет устойчивого тона выбранной частоты.';return;
   }
   response[i]=Math.round(20*Math.log10(current.level||.00001));
   q('response').textContent=calibration.map((v,k)=>v+' Гц · '+(response[k]??'—')+' дБFS').join(' / ');
  };
  q('canvas').closest('details').addEventListener('toggle',e=>{if(!e.target.open)stop()});
  q('mode').onchange=change;
  q('stream').disabled=!send;
  q('stream').onchange=()=>{
   if(!q('stream').checked){release();return}
   if(!timer){q('stream').checked=false;q('connection').textContent='Сначала выберите источник.';return}
   q('connection').textContent='На Pro отправляются кадры 16×16. Яркость до 16%.';
  };
  change();
  return {stop};
 }
 return {controls,attach,analyze,meter,decode,draw,modes};
})();
