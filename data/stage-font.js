'use strict';
const StageFont=(()=>{
 // Five-bit rows, top to bottom. Lowercase shares the same shapes.
 const glyphs={' ':[0,0,0,0,0,0,0]};
 const add=(alphabet,patterns)=>[...alphabet].forEach((letter,i)=>{
   glyphs[letter]=[...patterns.split(' ')[i]].map(row=>parseInt(row,32));
 });
 add('0123456789','ehjlphe 4c4444e eh1248v u11e11u 26aiv22 vggu11u egguhhe v124888 ehhehhe ehhf11e');
 add('ABCDEFGHIJKLMNOPQRSTUVWXYZ',
   'ehhvhhh uhhuhhu fgggggf uhhhhhu vgguggv vgguggg fggnhhf hhhvhhh e44444e 71111he hikokih ggggggv hrllhhh hplljhh ehhhhhe uhhuggg ehhhlid uhhukih fgge11u v444444 hhhhhhe hhhhha4 hhhllla hha4ahh hha4444 v1248gv');
 for(const [ru,en] of Object.entries({А:'A',В:'B',Е:'E',К:'K',М:'M',Н:'H',О:'O',Р:'P',С:'C',Т:'T',Х:'X'}))glyphs[ru]=glyphs[en];
 add('БГДЁЖЗИЙЛПУФЦЧШЩЪЫЬЭЮЯ',
   'vgguhhu vgggggg 6aaaavh a0vgugv lllelll u11e11u hhjlthh a0hjlth 79999ah vhhhhhh hhha448 4ellle4 iiiiiv1 hhhf111 llllllv lllllv1 o88e99e hhhtllt ggguhhu u11f11u 9lltll9 fhhf59h');
 add('.,-:+/%!?°×()=','0000066 0000664 000v000 0660660 004v400 01248g0 ops476j 4444404 eh12404 a4a0000 0ha4ah0 2488842 8422248 00v0v00');
 add('♥◆↑↓→←☀♪','avve4 4eve4 4el44 44le4 42v24 48v84 4lel4 733rr');
 const upper=s=>s.toUpperCase(),missing=s=>[...new Set([...upper(s)].filter(c=>!Object.hasOwn(glyphs,c)))];
 const width=s=>Math.max(0,[...s].length*6-1);
 function subset(s){return Object.fromEntries([...new Set([...upper(s)])].filter(c=>Object.hasOwn(glyphs,c)).map(c=>[c,glyphs[c]]))}
 function wrap(s,w){
   const lines=[''];
   for(const word of s.trim().replace(/(\d)\s+(°[CС]?|ММ|СМ|КМ|ЛК|КГ|PPM|%|М|С|Г|В|Ч)(?=\s|$)/giu,'$1\u00a0$2').split(/ +/)){
     const tail=lines.length-1;
     if(lines[tail]&&width(lines[tail]+' '+word)>w)lines.push(word);
     else lines[tail]+=(lines[tail]?' ':'')+word
   }
   return lines.map(l=>l.replaceAll('\u00a0',' '))
 }
 const clock=()=>new Date().toTimeString().slice(0,5);
 function format(s,state,date){
   const left=Math.max(0,Math.ceil((Date.parse(date)-Date.now())/1000))||0;
   const vars={time:clock(),temp:state.roomC,rh:state.rh,co2:state.co2,lux:state.lux,
     left:[Math.floor(left/3600),Math.floor(left/60)%60,left%60].map(n=>String(n).padStart(2,'0')).join(':')};
   return s.replace(/\{(time|temp|rh|co2|lux|left)\}/g,(_,k)=>vars[k]??'--');
 }
 function paint(rgb,w,h,text,row,x){
   if(row>=h)return;
   const tall=[...text].every(c=>glyphs[c]?.length===5)?5:7;
   let light=0;
   const end=Math.min(h,row+tall);
   for(let i=row*w;i<end*w;i++)light+=rgb[i*3]*.2+rgb[i*3+1]*.7+rgb[i*3+2]*.1;
   const bg=light/(w*(end-row))>125?238:6;
   rgb.fill(bg,row*w*3,end*w*3);
   for(const c of upper(text)){
     const g=glyphs[c]||glyphs['?'];
     g.forEach((bits,j)=>{
       const y=row+j+Math.floor((tall-g.length)/2);
       if(y>=end)return;
       for(let k=0;k<5;k++)if(x+k>=0&&x+k<w&&bits&(16>>k)){
         const i=3*(y*w+x+k);
         rgb.fill(255-bg,i,i+3)
       }
     });
     x+=6;
   }
 }
 // Compact numerals for clocks where the 5×7 HH:MM line will not fit.
 const compact=['75557','26227','71747','71717','55711','74717','74757','71222','75757','75717'];
 function clockColor(hour){
   if(hour<6||hour>=22)return [179,133,248];
   if(hour<10)return [255,186,90];
   if(hour<18)return [135,242,255];
   return [255,122,92]
 }
 function perimeter(w,h){
   const ring=[];
   for(let x=0;x<w;x++)ring.push(x);
   for(let y=1;y<h;y++)ring.push(y*w+w-1);
   if(h>1)for(let x=w-2;x>=0;x--)ring.push((h-1)*w+x);
   if(w>1)for(let y=h-2;y>0;y--)ring.push(y*w);
   return ring
 }
 function seconds(rgb,w,h,date){
   const ring=perimeter(w,h);
   const active=Math.floor(date.getSeconds()*ring.length/60);
   ring.forEach((px,n)=>rgb.set(n===active?[255,236,155]:n<active?[18,160,126]:[4,18,27],3*px))
 }
 function digital(rgb,w,h,row,options,date){
   const pad=options.border?1:0,avail=w-2*pad;
   const big=avail>=29&&h>=7+2*pad,stacked=avail<15;
   const width=big?29:stacked?7:15,height=big?7:stacked?11:5;
   const top=Math.max(pad,row),dy=h-pad-height-top;
   if(width>avail||dy<0)return null;
   const step=Math.floor(date.getTime()/5000);
   const bounce=(t,n)=>n?n-Math.abs(t%(n*2)-n):0;
   const x=pad+(options.drift?bounce(step,avail-width):Math.floor((avail-width)/2));
   const y=top+(options.drift?bounce(Math.floor(step/2),dy):0);
   const ink=options.daylight?clockColor(date.getHours()):[225,253,240];
   const text=date.toTimeString().slice(0,5);
   for(let j=y;j<y+height;j++)rgb.fill(5,j*w*3,(j+1)*w*3);
   function digit(pattern,x0,y0,bits){
     for(let j=0;j<pattern.length;j++)for(let k=0;k<bits;k++){
       if(pattern[j]&(1<<(bits-1-k)))rgb.set(ink,3*((y0+j)*w+x0+k))
     }
   }
   if(big)[...text].forEach((char,i)=>digit(glyphs[char],x+6*i,y,5));
   else {
     if(!stacked)digit([0,1,0,1,0],x+7,y,1);
     [...text.replace(':','')].forEach((char,i)=>{
       digit(compact[+char],x+4*(stacked?i%2:i),y+(stacked&&i>=2?6:0),3)
     })
   }
   return {x,y,width,height}
 }
 function queue(){
   let list=[],personalFrame=false;
   const prune=()=>{list=list.filter(m=>m.end>Date.now())};
   function push(text,priority,ttl,loops,personal=false){
     prune();
     const end=Date.now()+ttl*1000;
     const old=list.find(m=>m.text===text&&m.personal===personal);
     if(old)Object.assign(old,{count:old.count+1,end,priority:Math.max(old.priority,priority),loops,travel:0});
     else list.push({text,end,loops,priority,count:1,travel:0,personal});
     list.sort((a,b)=>b.priority-a.priority);list.length=Math.min(list.length,8);
   }
   function draw(rgb,w,h,state,opts,dt){
     prune();if(opts.shared)list=list.filter(m=>!m.personal);
     const msg=list[0];personalFrame=!!msg?.personal;if(!msg)return '';
     const text=format(msg.text,state,opts.date)+(msg.count>1?' ×'+msg.count:'');
     const lines=wrap(text,w),fits=lines.length*8-1<=h&&lines.every(line=>width(line)<=w);
     if(fits)lines.forEach((line,i)=>paint(rgb,w,h,line,i*8,Math.floor((w-width(line))/2)));
     else {
       const span=w+width(text)+4;
       paint(rgb,w,h,text,0,w-1-Math.floor(msg.travel%span));
       if(!opts.pause)msg.travel+=dt*opts.speed;
       if(msg.travel>=span*msg.loops)list.shift();
     }
     return list.length+' · '+text
   }
   return {push,draw,get personal(){return personalFrame},clear(){list=[];personalFrame=false},get length(){prune();return list.length}}
 }
 return {digital,seconds,clockColor,perimeter,width,missing,wrap,paint,format,subset,queue,glyphs}
})();
