'use strict';
window.LampSigns=(()=>{
 const markup=`
 <div class="row"><label>Сообщение <input id="message" maxlength="180" value="Уютный дом — свет рядом."></label>
 <label>Второй язык <input id="other" maxlength="180" value="A warm glow"></label>
 <label>Секунды <input id="sec1" type="number" value="4" min="1" max="120"> / <input id="sec2" type="number" value="3" min="1" max="120"></label></div>
 <label>Акценты через пробел <input id="keywords" value="свет дом"></label>
 <div class="row"><label>Зона 1 <input id="zoneA" value="Asia/Yekaterinburg"></label><label>Зона 2 <input id="zoneB" value="Europe/Moscow"></label></div>
 <div class="row"><label><input type="checkbox" id="hZero"> ЧЧ</label><label><input type="checkbox" id="mZero" checked> ММ</label><label><input type="checkbox" id="sZero" checked> СС</label><button id="resetTime">Обнулить секундомер</button></div>
 <div class="row"><label><input type="checkbox" id="showDate" checked> Дата под часами</label><label><input type="checkbox" id="dayZero" checked> ДД</label><label><input type="checkbox" id="monthZero" checked> ММ (месяц)</label></div>
 <div class="row"><label>Показание <input id="measure" type="number" step=".1" value="21"></label><button id="capture">Записать</button><label>Шаг тренда <input type="number" min="1" max="59" id="backSteps" value="1"></label></div>
 <label>Отрицательная / ноль / положительная <input type="color" value="#4991ff" id="cold"><input type="color" value="#def9ff" id="neutral"><input type="color" value="#ff7844" id="hot"></label>
 <label>Занято, часы <input id="occupied" value="9-11,14-15,17-19"></label>
 <label>Счёт <input id="scores" value="Аня 8,Иван 4,Лена 6"></label>
 <div class="row"><label>Шаг, мм <input type="number" id="pitch" value="12" min="1" max="80"></label><label>Дистанция, м <input id="viewer" type="number" value="3" min=".2" max="50" step=".1"></label></div>
 <output id="signValue"></output>
 <details><summary>Собственный знак · 5 × 7</summary><p>Выберите букву и нарисуйте её по точкам. Замена действует во всех словах с этой буквой с учётом регистра. Нижняя строка — базовая линия.</p>
 <div class="row"><label>Буква <input id="glyphLetter" size="3" maxlength="2" value="А"></label><button id="glyphClear">Вернуть обычный знак</button></div>
 <div id="glyph"></div></details>`;
 const pad=(x,zero)=>String(x).padStart(zero?2:1,'0');
 function elapsed(seconds,zeros){
  const fields=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60];
  return fields.map((x,i)=>pad(x,zeros[i])).slice(seconds<3600?1:0).join(':');
 }
 function zone(time,name){
  const format=new Intl.DateTimeFormat('en-GB',{timeZone:name,hour:'2-digit',minute:'2-digit',hourCycle:'h23',day:'2-digit',month:'2-digit',year:'numeric'});
  const p=Object.fromEntries(format.formatToParts(time).map(p=>[p.type,p.value]));
  return {t:p.hour+':'+p.minute,d:Date.UTC(+p.year,+p.month-1,+p.day)/86400000};
 }
 const units='ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать'.split(' ');
 function word(n){return n<20?units[n]:['','','двадцать','тридцать','сорок','пятьдесят'][Math.floor(n/10)]+(n%10?' '+units[n%10]:'')}
 function mount($,ctx,say){
  const live=document.createElement('canvas');live.width=live.height=160;
  const font=live.getContext('2d',{willReadFrequently:true});
  let title='',prev='',started=Date.now(),since=started,readings=[],board=[],sortedAt=0;
  const value=id=>+$(id).value;
  const dataKey='firelamp.sign.day';
  function today(){return new Date().toDateString()}
  const glyphKey='firelamp.sign.glyphs',letters=new Map();
  try{
   for(const [ch,mask] of Object.entries(JSON.parse(localStorage.getItem(glyphKey))||{})){
    if([...ch].length===1&&typeof mask==='string'&&/^[01]{35}$/.test(mask))letters.set(ch,mask);
   }
  }catch{}
  const letter=()=>Array.from($('glyphLetter').value.trim())[0]||'';
  function loadLetter(){
   const mask=letters.get(letter());
   glyph.forEach((b,i)=>{b.disabled=!letter();b.setAttribute('aria-pressed',mask?.[i]==='1')});
   $('glyphClear').disabled=!mask;
  }
  let version=0;
  function saveLetter(mask){
   version++;
   if(mask.includes('1'))letters.set(letter(),mask);else letters.delete(letter());
   try{localStorage.setItem(glyphKey,JSON.stringify(Object.fromEntries(letters)))}catch{say('Замена действует до закрытия панели')}
   loadLetter();
  }
  const glyph=Array.from({length:35},(_,i)=>{
   const b=document.createElement('button');b.setAttribute('aria-label','Точка '+(i+1));
   b.onclick=()=>{
    b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
    saveLetter(glyph.map(dot=>dot.getAttribute('aria-pressed')==='true'?'1':'0').join(''));
   };
   $('glyph').append(b);return b;
  });
  $('glyphLetter').oninput=loadLetter;
  $('glyphLetter').onchange=()=>{$('glyphLetter').value=letter();loadLetter()};
  $('glyphClear').onclick=()=>saveLetter('');loadLetter();
  let day={};
  try{day=JSON.parse(localStorage.getItem(dataKey))||{}}catch{}
  function recordedToday(){
   return day.when===today() && Number.isFinite(day.min) && Number.isFinite(day.max) && day.min<=day.max;
  }
  function record(){
   if(!$('measure').value||!Number.isFinite(value('measure')))return say('Проверьте число');
   const x=value('measure');
   readings.push(x);if(readings.length>60)readings.shift();since=Date.now();
   if(!recordedToday())day={when:today(),min:x,max:x};
   day.min=Math.min(day.min,x);day.max=Math.max(day.max,x);day.last=x;
   try{localStorage.setItem(dataKey,JSON.stringify(day))}catch{}
  }
  $('capture').onclick=record;$('resetTime').onclick=()=>started=Date.now();
  function layout(t,s,compact=false){
   ctx.font='bold '+s+'px sans-serif';
   const runs=[];
   let plain='',width=0;
   function flush(){
    if(!plain)return;
    const w=ctx.measureText(plain).width;runs.push({plain,w});width+=w;plain='';
   }
   for(const c of String(t)){
    const mask=letters.get(c);
    if(compact&&!mask&&(c==='℃'||c==='℉')){
     // Draw the two ordinary characters tightly even on devices missing the Unicode ligature.
     flush();const unit=c==='℃'?'°C':'°F',w=ctx.measureText(unit).width*.78;
     runs.push({plain:unit,w});width+=w;continue;
    }
    if(!mask){plain+=c;continue}
    flush();const w=6*s/7;runs.push({mask,w});width+=w;
   }
   flush();
   return {runs,width};
  }
  function text(t,x,y,s,color='#ecf8ff',align='center',line,target=ctx){
   target.font='bold '+s+'px sans-serif';target.fillStyle=color;target.textAlign=align;target.textBaseline='middle';
   if(!line&&!letters.size){target.fillText(t,x,y);return}
   const {runs,width}=line||layout(t,s);
   x-=align==='center'?width/2:align==='right'?width:0;target.textAlign='left';
   for(const run of runs){
    if(run.mask){
     const d=s/7;
     for(let i=0;i<35;i++)if(run.mask[i]==='1')target.fillRect(x+i%5*d,y-s/2+Math.floor(i/5)*d,d,d);
    }else target.fillText(run.plain,x,y,run.w);
    x+=run.w;
   }
  }
  // Stop when the leading edge of a period or trailing edge of a dash reaches the centre.
  let scroll;
  function punctuation(msg,t){
   if(!scroll||scroll.msg!==msg||scroll.version!==version){
    const line=layout(msg,23),stops=[];
    for(const m of msg.matchAll(/[.—]/g)){
     const end=m.index+(m[0]==='—'?1:0);
     stops.push({at:50+layout(msg.slice(0,end),23).width,pause:m[0]==='.' ? .4 : .9});
    }
    scroll={msg,version,line,stops,period:(100+line.width)/55+stops.reduce((sum,s)=>sum+s.pause,0)};
   }
   let time=t%scroll.period;
   for(const stop of scroll.stops){
    if(time<stop.at/55)break;
    if(time<stop.at/55+stop.pause)return 100-stop.at;
    time-=stop.pause;
   }
   return 100-time*55;
  }
  const box=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)};
  const accent='#69ffcc',gold='#ffc671',blue='#77a5ff',dark='#061226';
  function render(id,t){
   ctx.setTransform(ctx.canvas.width/100,0,0,ctx.canvas.height/100,0,0);
   box(0,0,100,100,dark);
   let now=new Date(),q=now.getSeconds(),m=now.getMinutes(),h=now.getHours();
   const words=$('message').value.trim().split(/\s+/),msg=words.join(' ');
   const x=readings[readings.length-1]??value('measure'),zeros=['hZero','mZero','sZero'].map(k=>$(k).checked);
   const dateLabel=()=>pad(now.getDate(),$('dayZero').checked)+'.'+pad(now.getMonth()+1,$('monthZero').checked);
   const hhmm=pad(h,zeros[0])+':'+pad(m,zeros[1]),sw=elapsed(Math.floor((Date.now()-started)/1000),zeros);
   title='';
   switch(id){
    case 376:{
     const bits=[63,6,91,79,102,109,125,7,127,111],progress=Math.min(1,now.getMilliseconds()/370);
     for(let j=0;j<2;j++){
      let a=bits[Math.floor((q+59)%60/(j?1:10))%10],b=bits[Math.floor(q/(j?1:10))%10];
      const segments=[[0,0,25,5],[23,0,5,31],[23,31,5,31],[0,60,25,5],[-2,31,5,31],[-2,0,5,31],[0,30,25,5]];
      segments.forEach(([x,y,w,h],i)=>{
       const old=(a>>i)&1,fresh=(b>>i)&1;if(!old&&!fresh)return;
       ctx.globalAlpha=old&&fresh?1:old?1-progress:progress;
       box(13+49*j+x,y+17+(old===fresh?0:old?-progress*8:(1-progress)*8),w,h,accent);ctx.globalAlpha=1;
      });
     }title='Секунды · '+q;break;
    }
    case 377:{
     const phrase=(word(h)+' '+word(m)).toUpperCase(),rows=phrase.split(' ');
     for(let j=0;j<6;j++){
      const w=rows[j]||'',s=Math.min(13,153/Math.max(1,w.length)),start=(13-w.length)>>1;
      for(let i=0;i<13;i++){
       const ch=w[i-start];
       text(ch||'АБВГДЕЖЗИКЛМН'[(i+4*j)%13],4+i*7.66,10+j*16,s,ch?accent:'#18324c');
      }
     }title=phrase;break;
    }
    case 378:{
     const past=readings[readings.length-1-Math.max(1,Math.round(value('backSteps')))];
     title=x+' '+(past==null?'…':x>past?'↑':x<past?'↓':'→');text(title,50,50,26,accent);break;
    }
    case 379:{
     text(x,50,22,26,gold);
     const lo=Math.min(...readings),hi=Math.max(...readings);
     readings.forEach((v,i)=>{const h=5+42*(v-lo)/(hi-lo||1),w=96/readings.length;box(2+i*w,92-h,w,h,accent)});
     title=readings.length+' замеров';break;
    }
    case 380:{
     let month=now.getMonth(),year=now.getFullYear(),start=(new Date(year,month,1).getDay()+6)%7;
     for(let i=1;i<=new Date(year,month+1,0).getDate();i++){
      const j=start+i-1;
      box(2+j%7*14,5+Math.floor(j/7)*15,11,12,now.getDate()===i?gold:j%7>4?blue:'#287371');
     }title=dateLabel()+'.'+year;break;
    }
    case 381:
     readings.slice(-4).forEach((v,i)=>{let [l,r]=String(v).split('.');text(l,53,15+23*i,20,accent,'right');if(r)text(','+r,53,15+23*i,20,gold,'left')});break;
    case 382:{
     try{
      let a=zone(now,$('zoneA').value),b=zone(now,$('zoneB').value),second=t%8>=4;
      const label=$(second?'zoneB':'zoneA').value.split('/').pop();
      const days=second?b.d-a.d:0,delta=(days>0?'+':'−')+Math.abs(days);
      title=label+' '+(second?b.t:a.t)+(days?' '+delta+(Math.abs(days)===1?' день':' дня'):'');
      text(label,50,24,Math.min(15,143/label.length),blue);text(second?b.t:a.t,50,55,28,accent);
      if(days)text(delta,50,84,17,gold);
     }catch{title='Проверьте названия часовых поясов'}break;
    }
    case 383:{
     const full=x+' градусов';title=full.length*5>value('size')?x+'°':full;text(title,50,50,25,accent);break;
    }
    case 384:{
     let w=words[Math.floor(t)%words.length];text(w,50,50,Math.min(34,157/w.length),accent);title=w;break;
    }
    case 385:{
     const letters=Array.from(msg.slice(0,10));ctx.font='bold 16px sans-serif';
     const widths=letters.map(c=>Math.max(5,ctx.measureText(c).actualBoundingBoxRight+ctx.measureText(c).actualBoundingBoxLeft+1));
     let at=50-widths.reduce((a,b)=>a+b,0)/2;
     letters.forEach((c,i)=>{text(c,at+widths[i]/2,50,16);at+=widths[i]});break;
    }
    case 386:{
     const a=Math.max(1,value('sec1')),b=Math.max(1,value('sec2')),j=t%(a+b);
     const m=j<a?msg:$('other').value;
     text(m,100-(100+m.length*14)*(j<a?j/a:(j-a)/b),50,23,accent,'left');title=m;break;
    }
    case 387:{
     const [a,b]=msg.match(/\d+/g)||[];
     let f=a||1,d=b||2;
     if(value('size')>=16){text(f,50,25,30,gold);text(d,50,75,30,accent);box(16,48,68,5,blue)}
     else text(f+'/'+d,50,50,26);break;
    }
    case 388:
     text(x,50,40,33);box(0,83,100*Math.max(0,1-(Date.now()-since)/60000),9,accent);
     title='Обновлено '+Math.floor((Date.now()-since)/1000)+' с назад';break;
    case 389:{
     const list=$('scores').value.split(',').map(v=>v.trim().match(/^(.+?)\s+(-?\d+)$/)).filter(Boolean).slice(0,5).sort((a,b)=>+b[2]-a[2]);
     if(title!==null&&prev!==$('scores').value){
      board=list.map((v,i)=>({label:v[1],points:v[2],start:Math.max(0,board.findIndex(x=>x.label===v[1]))}));
      prev=$('scores').value;sortedAt=t;
     }
     board.forEach((v,i)=>{
      const y=11+19*(i+(v.start-i)*Math.max(0,1-(t-sortedAt)*1.8));
      text(v.label,2,y,15,accent,'left');text(v.points,98,y,15,gold,'right');
     });break;
    }
    case 390:{
     const dots=Math.max(5,Math.ceil(value('viewer')*10/Math.max(1,value('pitch'))));
     title='Желательная высота от '+dots+' пикселей';text('ABC',50,50,Math.min(46,100*dots/value('size')),gold);break;
    }
    case 391:{
     const line=layout(msg,49);
     font.fillStyle=dark;font.fillRect(0,0,160,160);
     text(msg,155-t*28%(line.width+160),82,49,accent,'left',line,font);
     for(let i=0;i<100;i++)ctx.drawImage(live,Math.floor(79+79*Math.sin((i-50)*.03)),0,2,160,i,0,1,100);break;
    }
    case 392:{
     title=msg.replaceAll('->','→').replaceAll('...','…').replaceAll('<=','≤').replaceAll('>=','≥').replaceAll('1/2','½').replaceAll('+/-','±')
      .replace(/°[CС]/g,'℃').replaceAll('°F','℉');
     const line=layout(title,22,true);
     text(title,100-t*18%(line.width+100),50,22,gold,'left',line);break;
    }
    case 393:{
     const accents=$('keywords').value.toLowerCase().split(/\s+/),w=words[Math.floor(t)%words.length];
     text(w,50,50,Math.min(36,155/w.length),accents.includes(w.toLowerCase())?gold:blue);title=w;break;
    }
    case 394:
     text(msg,punctuation(msg,t),50,23,gold,'left',scroll.line);break;
    case 395:
     words.slice(0,6).forEach((w,i)=>{let a=2*Math.PI*i/Math.min(6,words.length)+t*.4;text(w,50+32*Math.sin(a),50+34*Math.cos(a),11+3*Math.cos(a),Math.cos(a)>.7?gold:accent)});break;
    case 396:{
     const sample=msg||letter(),line=layout(sample,29);
     text(letter(),50,29,46,accent);
     text(sample,line.width>100?100-t*22%(100+line.width):50,76,29,gold,line.width>100?'left':'center',line);
     title=sample;break;
    }
    case 397:case 398:{
     const date=id===398&&$('showDate').checked;
     title=id===397?sw:hhmm+':'+pad(q,zeros[2]);text(title,50,date?34:50,Math.min(23,146/title.length),accent);
     if(date){
      const d=dateLabel();
      text(d,50,71,19,blue);title+=' · '+d;
     }
     break;
    }
    case 399:
     for(let i=0;i<24;i++){const busy=$('occupied').value.split(',').some(s=>{let [a,b]=s.split('-').map(Number);return i>=a&&i<b});box(2+i%6*16,10+Math.floor(i/6)*20,13,17,busy?'#8d3956':accent)}
     title='Часы 0–23 · мята означает свободный час';break;
    case 400:{
     if(!recordedToday()){title='Нет замеров за сегодня';text('—',40,48,29);break}
     const temp=v=>Math.min(92,Math.max(5,52-v));
     if(Number.isFinite(day.last)){
      const stops=['cold','neutral','hot'].map(k=>LampColor.rgb($(k).value));
      const c=LampColor.hex(LampColor.mix(stops[1],stops[day.last<0?0:2],Math.min(1,Math.abs(day.last)/35)));
      text(day.last+'°',40,48,29,c);box(83,temp(day.last),7,96-temp(day.last),c);
     }else text('—',40,48,29);
     for(let t of [day.min,day.max])box(79,temp(t),16,4,gold);
     title='За день '+day.min+'…'+day.max+' °C';break;
    }
   }
   if($('signValue').textContent!==title)$('signValue').textContent=title;
  }
  return render;
 }
 return {mount,markup,elapsed,zone};
})();
