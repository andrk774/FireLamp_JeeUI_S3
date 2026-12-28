// Procedural scenes. All calculations and state stay on the client.
'use strict';
const StageFX=(()=>{
 const {cos,sin,PI,pow,abs,hypot,max,min,floor,exp,sqrt}=Math,T=2*PI;
 const clip=x=>max(0,min(1,x)),frac=x=>x-floor(x),noise=x=>frac(sin(x*321.177+97)*37713.271);
 const palettes={
   'Арктика':['#07122a','#174881','#24c7c7','#c2ffec'],
   'Янтарь':['#17071a','#862044','#fe7737','#fff1a6'],
   'Сирень':['#09062b','#54298f','#ff52ac','#ffe7ee'],
   'Роща':['#011422','#107069','#77d868','#f5f0af'],
   'Небо':['#0c132c','#45458c','#ff8877','#ffffdf']
 };
 const descriptors=[
 ['Угли','embers bass',2,3,'Звук','bass','Янтарь',1],
 ['Капли на стекле','rain drops',6,6,'Спокойные','','Арктика'],
 ['Дюны','desert dunes',4,4,'Спокойные','','Янтарь'],
 ['Иней','ice crystals',6,6,'Спокойные','','Арктика'],
 ['Орбиты','planet clock',6,6,'Спокойные','','Сирень'],
 ['Перевал','mountain parallax',5,5,'Спокойные','','Небо'],
 ['Круги','ripple encoder',3,3,'Быстрые','','Арктика'],
 ['Росчерк','bezier calligraphy',5,5,'Быстрые','','Сирень'],
 ['Лунная дорожка','moon phase',6,6,'Спокойные','','Небо'],
 ['Метроном','metronome beat',1,1,'Звук','','Янтарь',1],
 ['Коралловый риф','cellular coral',6,6,'Спокойные','','Роща'],
 ['Кольцевые часы','ring clock',1,1,'Спокойные','','Арктика'],
 ['Спектрограмма','spectrogram history',4,4,'Звук','mic','Роща'],
 ['Фронт тумана','humidity fog',4,3,'Спокойные','rh','Арктика'],
 ['Витраж','voronoi glass',3,3,'Спокойные','','Сирень'],
 ['Интерференция','double slit',3,4,'Быстрые','','Арктика'],
 ['Лабиринт','maze shortest path',7,7,'Быстрые','','Роща'],
 ['Два источника','dual audio wave',4,4,'Звук','dual','Сирень'],
 ['Песок','grain tilt encoder',3,4,'Быстрые','','Янтарь'],
 ['Узор дня','daily geometry',1,1,'Спокойные','','Сирень']
 ];
 const list=descriptors.map(([title,aliases,w,h,category,input,palette,flash],id)=>({id,title,aliases,w,h,category,input,palette,flash:!!flash}));
 function table(key){
   const p=palettes[key].map(s=>s.match(/[0-9a-f]{2}/gi).map(v=>parseInt(v,16)));
   return Array.from({length:256},(_,i)=>{const k=min(2,floor(i/85)),f=i/85-k;return p[k].map((a,j)=>a+(p[k+1][j]-a)*f)});
 }
 const tones=Object.fromEntries(Object.keys(palettes).map(key=>[key,table(key)]));
 function neighbours(i,w,h){const a=[];if(i%w)a.push(i-1);if(i%w<w-1)a.push(i+1);if(i>=w)a.push(i-w);if(i<w*(h-1))a.push(i+w);return a}
 function maze(w,h,n){
   // Reserve one guaranteed route, then breadth-first search over all passages.
   const size=w*h, cells=Float32Array.from({length:size},(_,i)=>noise(n*36+i)>.36?.15:0);
   for(let x=0;x<w;x++)cells[x]=.15;
   for(let y=0;y<h;y++)cells[y*w+w-1]=.15;
   let order=[0],prev=new Int32Array(size).fill(-1),path=[];prev[0]=0;
   for(let k=0;k<order.length;k++){
     const i=order[k];if(i===size-1)break;
     for(const j of neighbours(i,w,h))if(cells[j]&&prev[j]===-1){prev[j]=i;order.push(j)}
   }
   for(let j=size-1;j;j=prev[j])path.unshift(j);
   return {n,cells,order,path};
 }
 function create(w,h){
   let tick=-1,memory={},prevId=-1;
   const pixels=new Uint8ClampedArray(3*w*h);
   function tap(x=.5,y=.5){(memory.waves??=[]).push({x,y,age:0});if(memory.waves.length>6)memory.waves.shift()}
   function draw(id,palette,t,state={},settings={}){
     if(prevId!==id){memory={};tick=-1;prevId=id}
     const M=memory,p=tones[palette],step=floor(t*16),advance=step!==tick;
     const size=w*h,now=new Date(),day=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000;
     const dt=advance?min(0.25,max(0,(step-tick)/16)):0; tick=step;
     const sec=now.getSeconds()+now.getMilliseconds()/1e3,minute=now.getMinutes()+sec/60,hour=now.getHours()%12+minute/60;
     const mic=state.bands||Array.from({length:16},(_,i)=>130+90*sin(.4*i+t*3));
     const bass=mic[1]/255,tilt=settings.tilt??0,bpm=settings.bpm||120;
     const humidity=clip((state.rh??55)/100);
     if(id===1){
       const drops=M.drops??=[{x:.55,y:.2,r:.1}];
       if(advance&&drops.length<18&&noise(step*3)>.73)drops.push({x:noise(step),y:-.04,r:.035+.04*noise(step/20)});
       for(let j=drops.length-1;j>=0;j--){
         const d=drops[j];d.y+=dt*(.04+d.r*1.65);
         if(d.y>1.2){drops.splice(j,1);continue}
         for(let k=0;k<j;k++){
           const b=drops[k];
           if(hypot(b.x-d.x,b.y-d.y)<b.r+d.r){
             b.x=(b.x*b.r+d.x*d.r)/(b.r+d.r);b.y=max(b.y,d.y);
             b.r=min(.22,hypot(b.r,d.r));drops.splice(j,1);break
           }
         }
       }
     }
     if(id===3||id===10){
       const cycle=floor(t/12);
       if(M.cycle!==cycle){
         M.cycle=cycle;M.field=new Float32Array(size);
         if(id===10)M.field[size-floor(w/2)-1]=1;
         else for(let i=0;i<size;i++)if((i<w||i>=size-w||i%w===0||i%w===w-1)&&noise(i+cycle)>.6)M.field[i]=1;
       }
       if(advance){
         const next=M.field.slice();
         M.field.forEach((f,i)=>{
           if(f){next[i]=max(.28,f-.016);return}
           const near=neighbours(i,w,h).filter(j=>M.field[j]>0).length;
           const chance=id===3?.18:(near===1?.30:.018);
           if(near&&noise(i+step*size)<chance)next[i]=1
         });M.field=next;
       }
     }
     if(id===6){
       if(!M.waves||!M.waves.length)tap(.45,.58);
       M.waves.forEach(r=>r.age+=dt);M.waves=M.waves.filter(r=>r.age<2.5)
     }
     if(id===7){
       M.trail=[];
       for(let k=0;k<40;k++){
         const a=frac(.27*t-k*.009),b=1-a;
         M.trail.push([.11*b**3+3*b*b*a*(.44+.34*sin(t))+3*b*a*a*(.55+.32*cos(t))+.88*a**3,
           .8*b**3+.05*3*b*b*a+.94*3*b*a*a+.2*a**3,1-k/50]);
       }
     }
     if(id===12){
       if(!M.field){
         M.field=new Float32Array(size);
         for(let i=0;i<size;i++)M.field[i]=mic[floor(i/w*16/h)]/255*.25
       }
       if(advance)for(let j=0;j<h;j++){
         M.field.copyWithin(j*w,j*w+1,(j+1)*w);
         M.field[(j+1)*w-1]=mic[floor((h-1-j)*16/h)]/255
       }
     }
     if(id===14)M.sites=Array.from({length:10},(_,k)=>[.5+.48*sin(t*.19+51*k),.5+.48*cos(.23*t+k*3.75)]);
     if(id===16){
       const n=floor(t/12);
       if(M.map?.n!==n)M.map=maze(w,h,n);
       const {cells,order,path}=M.map;
       M.field=cells.slice();
       for(let j=0;j<order.length*clip((t%12)/7);j++)M.field[order[j]]=.47;
       for(let j=0;j<path.length*clip((t%12-7)/3);j++)M.field[path[j]]=1;
       M.field[0]=1;M.field[size-1]=1;
     }
     if(id===18){
       if(!M.field)M.field=Float32Array.from({length:size},(_,i)=>i<size*.34?.6+.4*noise(i):0);
       if(advance){
         const dx=Math.sign(tilt),dy=1;
         for(let i=size-1;i>=0;i--){
           if(!M.field[i])continue;
           const x=i%w,y=floor(i/w),a=noise(step+i)>.5?1:-1;
           const options=dx&&noise(i+step*7)<abs(tilt)/90?[[dx,dy],[dx,0],[0,dy]]:[[0,dy],[a,dy],[-a,dy]];
           for(const [u,v] of options){
             const k=i+u+w*v;
             if(x+u<0||x+u>=w||y+v>=h||M.field[k])continue;
             M.field[k]=M.field[i];M.field[i]=0;break
           }
         }
       }
     }
     const lunar=T*frac((Date.now()-Date.UTC(2000,0,6,18,14))/2551442877);
     for(let i=0;i<size;i++){
       const x=(i%w+.5)/w,y=(floor(i/w)+.5)/h,X=x-.5,Y=y-.5,r=hypot(X,Y);
       let f=.03;
       switch(id){
         case 0:{
           const coal=noise(i)*.22+.15*(1+sin(x*19+cos(y*6+t)+t))+y*.28;
           f=coal+((bass>.62&&noise(step+i)>.91)?.75:0);break}
         case 1:
           f=.12+.07*cos(x*21+y*10+t);
           for(const d of M.drops){
             const a=(x-d.x)/d.r,b=(y-d.y)/d.r;
             if(a*a+b*b<1.2)f=max(f,.32+.18*b+.7*exp(-10*((a+.25)**2+(b+.36)**2)));
           }break;
         case 2:{
           const k=y*19+2*sin(x*4+y*6+t*.1)+x*5;
           const slope=cos(k)*(5+8*cos(x*4+y*6+t*.1));
           f=.14+.51*y+.36*sin(Math.atan(slope*.22)+sin(t*.4)*1.2);break}
         case 3:case 10:case 12:case 16:case 18:f=M.field[i];break;
         case 4:{
           f=.94*exp(-680*r*r);
           for(let j=0;j<3;j++){
             const a=T*[hour/12,minute/60,sec/60][j],d=.15+.145*j;
             f=max(f,.18*exp(-85*abs(r-d)),exp(-220*((X-d*sin(a))**2+(Y+d*cos(a))**2))*(1-.15*j))
           }break}
         case 5:
           f=.29+.6*y;
           for(let j=1;j<=4;j++){
             const k=x*6+j*.12*t;
             if(y>.12+.16*j+.13*sin(k+j*11)+.04*cos(3*k+j))f=.76-.16*j;
           }break;
         case 6:
           for(const q of M.waves)f+=exp(-32*abs(hypot(x-q.x,y-q.y)-q.age*.48))*(1-q.age/3);
           break;
         case 7:
           for(const [u,v,b] of M.trail)f=max(f,b*exp(-170*((x-u)**2+(y-v)**2)));
           break;
         case 8:{
           const a=(x-.52)/.14,b=(y-.27)/.14;
           if(a*a+b*b<1)f=.15+.85*clip(7*(a*sin(lunar)-sqrt(1-a*a-b*b)*cos(lunar)));
           if(y>.52)f=.12+.86*exp(-8*abs(x-.52-.07*sin(y*56+t*2)))*(.6+.4*sin(y*70+cos(x*36)+t))*(1-cos(lunar))*.5;
           break}
         case 9:{
           const beat=t*bpm/60,k=floor(beat)%4;
           f=.07+(k===0?.9:.49)*exp(-4*frac(beat));
           if(floor(i*4/size)===k)f+=.25;
           break}
         case 11:{
           const phase=i/size;
           for(const a of [hour/12,minute/60,sec/60]){
             const d=abs(a-phase);f=max(f,exp(-min(d,1-d)*min(size*.85,72)))
           }break}
         case 13:{
           const edge=x-.5-.36*cos(.24*t)-.09*sin(y*8+t*.2);
           f=.15+clip(humidity*1.8-edge*4-.6)*(.48+.19*cos(y*16+sin(x*6+t)+t*.4));break}
         case 14:{
           let near=5,next=5;
           M.sites.forEach(([u,v],j)=>{const d=(x-u)**2+(y-v)**2;if(d<near){next=near;near=d;f=.3+.68*noise(j+1)}else next=min(next,d)});
           f*=clip((next-near)*85);break}
         case 15:{
           const d1=hypot(x-.37,y+.02),d2=hypot(x-.63,y+.02);
           f=.08+.85*(.5+.5*cos((d1-d2)*90))*(.8+.2*sin((d1+d2)*22-t*3));break}
         case 17:{
           const left=bass*sin(hypot(x-.2,Y)*31-t*5);
           const right=(state.other??mic[13]/255)*cos(hypot(x-.8,Y)*27-t*4);
           f=.48+.42*(left+right);break}
         case 19:{
           const s=3+floor(noise(day)*7),a=Math.atan2(Y,X);
           const u=sin(s*a+t*.18+noise(day+4)*6),b=r*(12+noise(day+1)*18);
           f=.1+.85*pow(.5+.5*cos(2*b+u*(1+noise(day+9)*3)+day*.177),2);break}
       }
       const c=p[Math.round(clip(f)*255)];pixels.set(c,3*i);
     }
     return pixels;
   }
   return {draw,tap}
 }
 return {create,list,palettes,clip}
})();
