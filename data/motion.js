// FireLamp scenes, rendered in logical 100 × 100 coordinates. State evolves
// in fixed simulation steps even if the browser misses a preview frame.
'use strict';
window.LampMotion=(()=>{
 const {sin,cos,PI,sqrt,abs,hypot,floor,max,min,exp}=Math,T=2*PI;
 const all=(n,f)=>Array.from({length:n},(_,i)=>f(i));
 const noise=i=>{const n=43758.5*sin(i*17.23+4);return n-floor(n)};
 function hilbert(d,n=16){
  let x=0,y=0;
  for(let s=1;s<n;s*=2){
   const rx=(d>>1)&1,ry=(d^rx)&1;
   if(!ry){if(rx){x=s-1-x;y=s-1-y}[x,y]=[y,x]}
   x+=s*rx;y+=s*ry;d>>=2;
  }
  return [x,y];
 }
 function knight(){
  const seen=new Set(),path=[],steps=[];
  function moves(i){
   const list=[];
   for(let x of [-2,-1,1,2])for(let y of [-2,-1,1,2]){
    if(abs(x)===abs(y))continue;
    const a=i%8+x,b=(i>>3)+y,v=a+8*b;
    if(a>=0&&b>=0&&a<8&&b<8&&!seen.has(v))list.push(v);
   }
   return list;
  }
  function visit(i){
   if(steps.length>6000)return false;
   path.push(i);seen.add(i);steps.push([...path]);
   if(path.length===64)return true;
   for(const j of moves(i).sort((a,b)=>moves(a).length-moves(b).length))if(visit(j))return true;
   seen.delete(i);path.pop();steps.push([...path]);return false;
  }
  visit(0);return steps;
 }
 function sorts(){
  const src=all(14,i=>i*5%14+1),a=[src.slice()],b=[src.slice()];
  const swap=(out,i,j)=>{const l=out[out.length-1].slice();[l[i],l[j]]=[l[j],l[i]];out.push(l)};
  for(let n=13;n>0;n--)for(let j=0;j<n;j++)if(a[a.length-1][j]>a[a.length-1][j+1])swap(a,j,j+1);
  for(let i=0;i<13;i++){let l=b[b.length-1],k=l.indexOf(min(...l.slice(i)));if(k!==i)swap(b,k,i)}
  return [a,b];
 }
 function stepCA(row,rule){
  return row.map((v,i)=>rule>>((row[i-1]||0)*4+v*2+(row[i+1]||0))&1);
 }
 function prime(n){if(n<2)return false;for(let f=2;f*f<=n;f++)if(n%f===0)return false;return true}
 function bowl(phase){
  const a=46,b=30,c=sqrt(a*a-b*b);
  let x=a*cos(phase),y=b*sin(phase),u=c-x,v=-y;
  const dt=-2*(x*u/a/a+y*v/b/b)/(u*u/a/a+v*v/b/b);
  x+=u*dt;y+=v*dt;
  const nx=x/a/a,ny=y/b/b,d=2*(nx*u+ny*v)/(nx*nx+ny*ny);
  return {x,y,u:u-d*nx,v:v-d*ny,c};
 }
 function create(ctx){
  const ocean='#0a3856',mint='#62fbd0',gold='#ffbe66',blue='#63bcff',pink='#ff709d',white='#fffede',dark='#071327';
  const hue=h=>'hsl('+h+' 85% 62%)';
  const box=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)};
  function dot(x,y,r,c,ry=r){
   ctx.fillStyle=c;ctx.beginPath();ctx.ellipse(x,y,max(.01,r),max(.01,ry),0,0,T);ctx.fill();
  }
  function line(x,y,a,b,c,w=2){
   ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
  }
  function ring(x,y,r,c,w=2,a=0,b=T){
   ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.arc(x,y,max(0,r),a,b);ctx.stroke();
  }
  function path(n,f,c,w=2){
   ctx.beginPath();
   for(let i=0;i<n;i++){const [x,y]=f(i);if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y)}
   ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke();
  }
  function grid(n,fn){
   for(let y=0;y<n;y++)for(let x=0;x<n;x++)fn(x,y,100/n);
  }
  const field=fn=>grid(32,(x,y,s)=>box(x*s,y*s,s+.1,s+.1,fn(x*s,y*s)));
  const particles=(n,fn)=>{for(let i=0;i<n;i++)fn(i,noise(i)*100,noise(i+804)*100)};
  let cache='',state={},stepNo=0;
  function render(id,t,a=3,b=2,p={}){
   let tick=floor(24*t),u=p.x??(50+26*sin(.8*t)),v=p.y??(50+22*cos(.95*t));
   let next=[id,a,b].join();
   if(next!==cache||tick<stepNo){state={};stepNo=0;cache=next}
   let s=state;
   function advance(f){if(tick-stepNo>32)stepNo=tick-32;while(stepNo<tick)f(++stepNo/24)}
   ctx.setTransform(ctx.canvas.width/100,0,0,ctx.canvas.height/100,0,0);
   ctx.lineCap='round';box(0,0,100,100,dark);
   switch(id){
    case 251:{
     const x=(t*14+5*sin(t*1.5))%175-35;
     field((i,j)=>'hsl('+(86+noise(i)*20)+' 50% '+(48+noise(i+j)*14-36*exp(-(((i-x+7*sin(j/13))/20)**2)))+'%)');break;
    }
    case 252:{
     let w=(t%10)/10;
     path(101,i=>{let m=i/100,l=max(0,m-w)*10;return [50+sin(l)*l*3,98-88*min(m,w)-cos(l)*l*3]},mint,3);
     for(let i=1;i<10;i++)for(let h of [-1,1]){
      const l=min(1,max(0,w*10-i))*min(28,40-i*3);
      line(50,95-8*i,50+h*l,95-8*i-l*.55,h>0?mint:'#329654',4);
     }break;
    }
    case 253:{
     const f=(t%9)/9;
     field((x,y)=>{let d=min(1,f*f*2+exp(-(((x-50-sin(y*.09-t)*y*.27)/(2+f*16))**2))*max(0,min(1,(f*180-y)*.1)));
      return 'hsl('+(40-20*d)+' 76% '+(87-57*d)+'%)'});break;
    }
    case 254:
     box(0,0,100,100,'#dfa768');
     for(let i=0;i<50;i++){
      let end=52+18*sin(t*1.7+i*.11)+5*sin(i*.41);
      box(2*i,0,2,end,'#0b86a0');dot(2*i,end,2,mint);
      for(let j=0;j<5;j++){let old=52+18*sin(t*1.7+i*.11-.26*j)+5*sin(i*.41);
       if(old>end&&noise(i*7+j)>.24)dot(2*i,old,1.7-j*.22,white)}
     }break;
    case 255:{
     let y=90-t*15%130;
     dot(50,y,4,white,7);
     particles(120,(i,x,h)=>dot(50+(x>50?1:-1)*h*.35+(x%8-4),y+h,1+sin(i+t*4)*.8,blue));break;
    }
    case 256:{
     const birds=s.birds??=all(30,i=>[noise(i)*34,30+40*noise(i+20),.66,0]);
     advance(time=>{
      const target=50+9*sin(time);
      for(const bird of birds){
       let [x,y,vx,vy]=bird,dx=0,dy=0,n=0;
       for(const [a,b,h,k] of birds)if(hypot(x-a,y-b)<17){dx+=h;dy+=k;n++}
       const near=hypot(x-50,y-50);
       bird[2]=.64*vx+.22*dx/n+.12;
       bird[3]=.7*vy+.14*dy/n+(near<29?(y<50?-1:1)*.32:(target-y)*.006);
       bird[0]=(x+bird[2])%100;bird[1]=y+bird[3];
      }
     });
     box(0,0,100,100,ocean);dot(50,50,15,dark);for(const [x,y] of birds)dot(x,y,2.1,white);break;
    }
    case 257:{
     box(0,0,100,100,ocean);let x=32+20*sin(t*.5),y=50+27*sin(t);
     dot(x,y,15,dark,7);line(x-10,y,x-20,y+5*cos(t),dark,6);dot(x+8,y,1.6,white);
     for(let i=0;i<3;i++)ring(x+12,y,3+(t*18+i*13)%39,blue,1.6,-1,1);break;
    }
    case 258:
     for(let i=0;i<4;i++){
      let y=9+24*i;
      line(0,y,40+i%2*18,y+5,'#31764c',5);
      line(100,y+13,59-i%2*18,y+16,mint,3);
      let f=(t+i*.36)%2;
      dot(40+i%2*18,y+6+min(1,f*f)*10,2.9,blue);
      if(f>1)dot(59-i%2*18,y+16+13*(f-1)**2,2.7,white);
     }break;
    case 259:
     box(0,0,100,100,'#1c5436');
     particles(24,(i,x,y)=>dot(x+3*sin(i+t),y+cos(t+i),5+2*sin(t+i*.7),i%2?gold:'#bee963',4+cos(t*2+i)));break;
    case 260:{
     const f=t*2,r=25+5*cos(f),y=36+9*sin(f);
     for(let i=-3;i<=3;i++)path(35,j=>[50+i*r/4+sin(t*2-j*.24+i)*j*.18,y+j*1.4],hue(170+i*8));
     dot(50,y,r,'#174872',15);ring(50,y,r,mint,5,PI,T);break;
    }
    case 261:
     field((x,y)=>{const d=hypot(x-50,y-50),r=d+7*exp(-((x-65)**2+(y-38)**2)/92);
      return d>t*7%72?dark:'hsl(26 70% '+(49+14*sin(r+1.4*sin(r*.3)))+'%)'});break;
    case 262:
     line(40,100,43,52,mint,3);
     particles(38,(i,x,y)=>{let q=i*T/38,d=i<(p.shakes||0)*5?max(0,t-(p.when||0))*16:0;
      dot(43+21*cos(q)+d*(.4+x/80),44+21*sin(q)-d*y/160,2.8,white)});break;
    case 263:
     for(let i=0;i<5;i++){
      const y=25+12*i,f=t%(3+i*.61),h=f/(3+i*.61);
      box(20*i,y,18,5,blue);box(20*i,y-20*h,18,20*h,white);
      if(f<.7)dot(20*i+9,y+80*f*f,7,white);
     }particles(30,(i,x,y)=>dot(x,(y+t*12)%100,1.3,white));break;
    case 264:
     field((x,y)=>{const k=sin(x/8+sin(y/9+t))+cos(y/7-t*.32)+sin((x+y)/9);
      return abs(k)<.22?gold:abs(k)<.57?'#ff4c16':'#351c2b'});break;
    case 265:{
     dot(50,50,8,gold);let x=50+26*cos(t),y=50+20*sin(t);
     particles(48,(i,h,j)=>dot(x+(x-50)*h/105+4*sin(j),y+(y-50)*h/105+3*sin(i),2.4-h*.019,blue));
     dot(x,y,4.4,white);break;
    }
    case 266:
     particles(180,(i,x,y)=>{let h=(y+t*6)%100,k=x+6*sin(i+t);if(abs(k-50-13*sin(t*.5))<h*.32)dot(k,h,1.8,gold)});break;
    case 267:
     box(0,0,100,100,'#b4e8ff');for(let i=0;i<10;i++){
      const y=(t*12+i*10)%100;
      dot(50+10*sin((t*12-y)*.05)+(i%2?5:-5),y,4,'hsl(210 64% '+(24+.61*y)+'%)',6);
     }break;
    case 268:{
     const bed=s.bed??=all(25,x=>noise(x)*3);
     const outlet=s.outlet??=[];
     advance(time=>{if(floor(time*24)%4)return;
      for(let i=0;i<3;i++){
       const from=i*8;let j=from;
       for(let k=from+1;k<from+8;k++)if(bed[k]<bed[j])j=k;
       outlet[i]=j;bed[j]+=.5;
      }
     });
     box(0,0,100,100,'#865739');box(0,86,100,14,ocean);
     path(20,j=>[50+6*sin(j/6),j*2.6],blue,8);
     outlet.forEach((n,i)=>line(50,49,4*n,86,blue,4));
     bed.forEach((h,i)=>box(i*4,85,4,min(h,14),gold));break;
    }
    case 269:
     for(let i=0;i<9;i++)line(50,50,50+63*cos(i*T/9),50+63*sin(i*T/9),ocean);
     for(let r=12;r<=48;r+=12){ring(50,50,r,blue,.9);
      for(let j=0;j<9;j++){let l=j*T/9;dot(50+r*cos(l),50+r*sin(l),2+1.8*cos(l-t),white)}
     }break;
    case 270:{
     const phase=s.phase??=all(40,i=>noise(i)*T);
     advance(()=>{const prior=[...phase];for(let i=0;i<40;i++)phase[i]+=.1+prior.reduce((z,h,j)=>z+(hypot(noise(i)-noise(j),noise(i+804)-noise(j+804))<.33?.033*sin(h-prior[i]):0),0)});
     particles(40,(i,x,y)=>dot(x,y,2.4+2.3*sin(phase[i]),'#d7ff61'));break;
    }
    case 271:
     for(let i=0;i<18;i++){let x=6*i,y=66*noise(i)+12,k=t*2-x*.06;let d=10*sin(k)*exp(-1+cos(k));
      line(x,100,x+d,y,'#639849',2);dot(x+d,y,2.7,gold,6)}break;
    case 272:{
     box(0,0,100,100,ocean);
     let fish=s.fish??=all(8,i=>[100*noise(i),100*noise(i+8)]);
     advance(time=>fish.forEach((f,i)=>{f[0]+=(u+15*cos(i+time)-f[0])*.035;f[1]+=(v+18*sin(i+time)-f[1])*.035}));
     dot(u,v,2,white);fish.forEach(([x,y],i)=>dot(x,y,6,i%2?gold:pink,3));break;
    }
    case 273:{
     box(42,24,16,80,'#3ea775');line(47,71,22,55,mint,9);line(55,60,76,47,mint,10);
     const k=s.bloom=(s.bloom||0)*.94+.06*(1-a/100);
     for(const [x,y] of [[21,53],[50,22],[76,45]])for(let i=0;i<6;i++)dot(x+9*k*cos(i*T/6),y+9*k*sin(i*T/6),2+3*k,pink);break;
    }
    case 274:
     particles(140,(i,x,y)=>{
      const d1=hypot(x-u,y-v)+.5,d2=hypot(x-25,y-50)+.5;
      let q=Math.atan2((y-v)/d1**3-(y-50)/d2**3,(x-u)/d1**3-(x-25)/d2**3);
      line(x,y,x+5*cos(q),y+5*sin(q),blue,1.5);
     });dot(u,v,5,pink);dot(25,50,5,mint);break;
    case 275:{
     const food=[[22,27],[76,25],[80,85],[26,78]];
     for(const [x,y] of food)dot(x,y,6,gold);
     const threads=s.lines??=[];
     advance(time=>{if(threads.length>=440)return;
      const f=food[floor(time*24)%4],pt=threads.length&&noise(time)<.76?threads[floor(noise(time+1)*threads.length)].slice(2):[50,50];
      const dx=f[0]-pt[0],dy=f[1]-pt[1],l=hypot(dx,dy)+.1;
      threads.push([pt[0],pt[1],pt[0]+dx*.22+3*sin(time*34),pt[1]+dy*.22+3*cos(time*29)]);
     });
     for(const seg of threads)line(...seg,mint,1);break;
    }
    case 276:{
     const pt=(q,k)=>[50+(32+k*cos(q/2))*cos(q),50+.7*(32+k*cos(q/2))*sin(q)+k*sin(q/2)];
     for(let i=0;i<120;i++){
      const q=T*i/120;line(...pt(q,-11),...pt(q,11),hue(165+55*cos(q)),2);
     }
     dot(...pt(t,11),5,gold);break;
    }
    case 277:
     path(180,i=>{let q=t-i/30,r=44*exp(-i/150);return [50+r*cos(a*q),50+r*sin(b*q)]},mint);break;
    case 278:{
     let x=0,y=0,n=1,ux=1,uy=0;
     for(let l=1;l<32;l++)for(let d=0;d<2;d++){
      for(let j=0;j<l;j++){
       if(prime(n)&&n<=1+t*38%500)dot(50+x*5,50+y*5,2.2,n%4===1?gold:mint);
       x+=ux;y+=uy;++n;
      }
      [ux,uy]=[-uy,ux];
     }break;
    }
    case 279:
     field((x,y)=>{let z=sin(x/18)+cos(y/13)+sin((x+y)/18);return abs(sin(4*z-t))<.38?mint:hue(180+20*z)});break;
    case 280:
     field((x,y)=>{const q=t*.17;let h=sin((x-25)*cos(q)+(y-32)*sin(q)),k=sin((x-75)*cos(q*1.1)+(y-42)*sin(q*1.1));
      return 'hsl(200 76% '+(15+16*(h+k+2))+'%)'});break;
    case 281:{
     let chain=s.chain??=all(11,i=>[10*i,50,0,0]);
     advance(()=>{
      for(let i=1;i<10;i++){
       const pt=chain[i];
       for(let h=0;h<2;h++)pt[2+h]=.94*pt[2+h]+.16*(chain[i-1][h]+chain[i+1][h]-2*pt[h]);
      }
      for(let [i,f] of chain.entries()){
       f[0]+=f[2];f[1]+=f[3];
       if(i===5&&p.down){f[0]=u;f[1]=v;f[2]=f[3]=0}
      }
     });
     path(11,i=>chain[i],blue,2);chain.forEach(([x,y],i)=>dot(x,y,i===5?5:3,i===5?gold:white));break;
    }
    case 282:{
     let pts=all(4,i=>[cos(t+i*PI/2),.33*sin(t+i*PI/2),sin(t+i*PI/2)]).concat([[0,1,0],[0,-1,0]]);
     for(let wall of [true,false]){
      const pt=i=>{let [x,y,z]=pts[i];return [50+25*x+(wall?(50-u)*.24*(z+1.4):0),50+25*y+(wall?(50-v)*.24*(z+1.4):0)]};
      for(let i=0;i<4;i++)for(let j of [4,5,(i+1)%4])line(...pt(i),...pt(j),wall?'#253b74':mint,wall?5:2);
     }break;
    }
    case 283:{
     const slots=[0,1,2],colors=[gold,pink,blue];
     let h=t*12%60-60;
     for(let i=0;i<9;i++,h+=20){
      let j=(a>>(i%4))&1;
      for(let m of [0,1,2].sort((x,y)=>Number(x===j)-Number(y===j))){
       let n=m===j?j+1:m===j+1?j:m;
       line(24+26*m,h,24+26*n,h+20,dark,11);line(24+26*m,h,24+26*n,h+20,colors[slots[m]],7);
      }
      [slots[j],slots[j+1]]=[slots[j+1],slots[j]];
     }break;
    }
    case 284:{
     let cloud=s.cloud??=[[.1,1,0]];
     advance(()=>{for(let i=0;i<9;i++){
      const [x,y,z]=cloud[cloud.length-1],h=.006;
      cloud.push([x+10*(y-x)*h,y+(x*(28-z)-y)*h,z+(x*y-8*z/3)*h]);
      if(cloud.length>700)cloud.shift();
     }});
     cloud.forEach(([x,y,z],i)=>dot(50+2*x,98-z*1.8,1.4,'hsl(185 80% '+(10+70*i/cloud.length)+'%)'));break;
    }
    case 285:
     path(301,i=>[50+45*cos(T*i*a/300+t*.32),50+44*sin(T*i*b/300)],gold,2.6);break;
    case 286:{
     const steps=s.steps??=knight(),seq=steps[floor(t*5)%(steps.length+10)]||steps[steps.length-1];
     const pos=i=>[6.25+12.5*(i%8),6.25+12.5*(i>>3)];
     grid(8,(x,y,h)=>{if((x+y)%2)box(x*h,y*h,h,h,ocean)});
     path(seq.length,i=>pos(seq[i]),mint,1.8);dot(...pos(seq[seq.length-1]),5,gold);break;
    }
    case 287:{
     const rows=s.rows??=sorts(),j=floor(t*5)%(rows[0].length+9);
     rows.forEach((list,k)=>list[min(j,list.length-1)].forEach((val,i)=>box(i*7+2,49+50*k-val*3,5,val*3,k?gold:blue)));break;
    }
    case 288:{
     const wall=(x,y)=>(x===6&&y<11)||(x===10&&y>6);
     s.heat??=new Float32Array(256);
     advance(()=>{for(let m=0;m<4;m++){
      let h=s.heat,next=h.slice();
      for(let i=0;i<256;i++){
       const x=i%16,y=i>>4;if(wall(x,y))continue;
       for(const j of [i-16,i+16,i-1,i+1])if(j>=0&&j<256&&abs(x-j%16)<=1&&!wall(j%16,j>>4))next[i]+=.22*(h[j]-h[i]);
       if(x===0)next[i]=1;if(x===15)next[i]=0;
      }
      s.heat=next;
     }});
     grid(16,(x,y,d)=>box(x*d,y*d,d,d,wall(x,y)?dark:hue(226*(1-s.heat[x+y*16]))));break;
    }
    case 289:{
     let row=all(31,i=>+(i===15));
     const n=floor(t*5)%38;
     for(let y=0;y<min(31,n+1);y++){
      row.forEach((val,i)=>{if(val)box(i*3.23,y*3.23,3.3,3.3,hue(140+4*y))});
      row=stepCA(row,a);
     }break;
    }
    case 290:{
     const xy=i=>[50+44*sin(T*i/a+t*.3),50-44*cos(T*i/a+t*.3)];
     for(let i=0;i<a;i++)line(...xy(i),...xy(i+b),hue(190+130*i/a),2.5);break;
    }
    case 291:
     grid(24,(x,y,d)=>box(x*d,y*d,d+.1,d+.1,hue((x*y%a)*360/a+t*18)));break;
    case 292:{
     const warp=(x,y)=>{let k=.8*exp(-((x-u)**2+(y-v)**2)/430);return [x+(x-u)*k,y+(y-v)*k]};
     for(let j=0;j<11;j++){path(51,i=>warp(j*10,i*2),mint);path(51,i=>warp(i*2,j*10),blue)}
     break;
    }
    case 293:{
     const h=floor(t*22)%256,pt=i=>hilbert(i).map(x=>3.125+6.25*x);
     path(h+1,pt,mint,2.8);dot(...pt(h),4,gold);break;
    }
    case 294:
     for(let j=0;j<3;j++)for(let i=0;i<8;i++){
      const angle=max(0,min(1,t*4%14-i))*1.45;
      const phi=j===1&&i>a?0:angle;
      if(j===1&&i===a)continue;
      const x=i*11+9,y=50+(j-1)*min(30,i*6);
      line(x,y,x+10*sin(phi),y-11*cos(phi),[pink,blue,mint][j],4);
     }break;
    case 295:{
     const angle=.2+t*.6,{x,y,u:dx,v:dy,c}=bowl(angle);
     path(101,i=>[50+46*cos(i*T/100),50+30*sin(i*T/100)],blue);
     line(50+46*cos(angle),50+30*sin(angle),50+x,50+y,white);
     const k=-2*(x*dx/2116+y*dy/900)/(dx*dx/2116+dy*dy/900);
     line(50+x,50+y,50+x+k*dx,50+y+k*dy,mint);
     dot(50+c,50,3,gold);dot(50-c,50,3,gold);break;
    }
    case 296:{
     const r=40*a/10,R=40-r;
     path(700,i=>{let q=t-i*.04;return [50+R*cos(q)+r*.8*cos(q*R/r),50+R*sin(q)-r*.8*sin(q*R/r)]},pink,2.6);
     ring(50+R*cos(t),50+R*sin(t),r,blue,1);break;
    }
    case 297:{
     const ink=s.ink??=all(110,i=>[noise(i)*100,44+12*noise(i+55)]);
     advance(()=>ink.forEach(pt=>{
      for(const [x,k] of [[25,1],[75,-1]]){
       const a=pt[0]-x,b=pt[1]-50,f=k*.1*exp(-(a*a+b*b)/700);
       pt[0]=x+a*cos(f)-b*sin(f);pt[1]=50+a*sin(f)+b*cos(f);
      }
     }));ink.forEach(([x,y],i)=>dot(x,y,2,i%2?mint:pink));break;
    }
    case 298:{
     if(!s.A){
      s.A=new Float32Array(1024).fill(1);s.B=new Float32Array(1024);
      grid(32,(x,y)=>{if((x-16)**2+(y-16)**2<18||noise(x+y*32)>.994)s.B[x+y*32]=1});
      s.nextA=s.A.slice();s.nextB=s.B.slice();
     }
     const F=a===1?.035:.058,K=a===1?.060:.065;
     advance(()=>{for(let i=0;i<6;i++){
      const {A,B,nextA,nextB}=s;
      for(let j=0;j<1024;j++){
       const l=j%32?j-1:j+31,r=(j+1)%32?j+1:j-31,u=(j+992)%1024,d=(j+32)%1024;
       const react=A[j]*B[j]*B[j];
       nextA[j]=A[j]+.2*(A[l]+A[r]+A[u]+A[d]-4*A[j])-react+F*(1-A[j]);
       nextB[j]=B[j]+.1*(B[l]+B[r]+B[u]+B[d]-4*B[j])+react-(K+F)*B[j];
      }
      s.A=nextA;s.B=nextB;s.nextA=A;s.nextB=B;
     }});
     grid(32,(x,y,d)=>box(x*d,y*d,d+.1,d+.1,'hsl(171 78% '+(7+140*s.B[x+y*32])+'%)'));break;
    }
    case 299:
     grid(16,(x,y,d)=>{let v=x^((y+a)%16);box(x*d,y*d,d,d,v?hue(v*20):dark)});break;
    case 300:{
     const r=23+12*sin(t);
     for(let i=0;i<22;i++){
      const q=T*i/22+t*.28,x=50+r*cos(q),y=50+r*sin(q);
      line(x+56*sin(q),y-56*cos(q),x-56*sin(q),y+56*cos(q),hue(i*15),1.4);
     }break;
    }
   }
  }
  return render;
 }
 return {create,hilbert,knight,sorts,stepCA,bowl,prime};
})();
