'use strict';
// Original tabletop puzzles. Logical coordinates are the centres of seven cells.
// Each instance owns one board, a simulation clock and only its own two buttons.
window.LampGames=(()=>{
 const markup='<div><p id="game-help"></p><p id="game-progress" role="status"></p>'+
  '<button id="game-action" type="button" hidden></button> <button type="button" id="game-reset">Заново</button></div>';
 const {abs,cos,sin,PI,round,floor,hypot,min,max}=Math,T=PI*2;
 const mint='#52f5bf',blue='#4cbaff',violet='#bb94ff',red='#ff6861',sun='#ffbe52',snow='#f4fcff',sea='#15445e',ink='#0b1828';
 const colors=[mint,sun,blue,red,violet,snow];
 const clamp=(n,a=0,b=6)=>min(b,max(a,n));
 const xy=i=>[i%7,floor(i/7)],index=(x,y)=>x+7*y,inside=(x,y)=>x>=0&&x<=6&&y>=0&&y<=6;
 const near=(a,b)=>abs(a%7-b%7)+abs(floor(a/7)-floor(b/7))===1;
 const all=(n,f)=>Array.from({length:n},(_,i)=>f(i));
 const around=i=>[i-7,i+1,i+7,i-1].filter(j=>j>=0&&j<49&&near(i,j));
 const distance=(a,b)=>hypot(a[0]-b[0],a[1]-b[1]);
 function sample(n){
  const deck=all(49,i=>i);
  return all(n,()=>deck.splice(floor(Math.random()*deck.length),1)[0]);
 }
 function mount($,g,say){
  const a=$('game-action'),reset=$('game-reset'),help=$('game-help'),progress=$('game-progress');
  let game,id,last,now,done,closed=false;
  function status(text){if(!done&&progress.textContent!==text)progress.textContent=text}
  function finish(text,win=true){
   if(done)return;
   status((win?'Готово! ':'Попробуйте ещё. ')+text);
   done=win?1:-1;a.disabled=true;
   if(say)say(progress.textContent);
  }
  function setup(hint,label,action){
   help.textContent=hint;
   a.hidden=!action;a.textContent=label||'';game.action=action;
  }
  function line(x,y,u,v,c,w=.16){
   g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.strokeStyle=c;g.lineWidth=w;g.stroke();
  }
  function link(i,j,c,w){line(...xy(i),...xy(j),c,w)}
  function box(x,y,c,w=.78,h=w){g.fillStyle=c;g.fillRect(x-w/2,y-h/2,w,h)}
  function tile(i,c,w){box(...xy(i),c,w)}
  function dot(x,y,c,r=.32){g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,T);g.fill()}
  function token(i,c,r){dot(...xy(i),c,r)}
  function ring(x,y,c,r=.4,width=.12){
   g.beginPath();g.arc(x,y,r,0,T);g.strokeStyle=c;g.lineWidth=width;g.stroke();
  }
  function mark(i,c){ring(...xy(i),c)}
  function arrow(x,y,theta,c){
   const u=cos(theta)*.34,v=sin(theta)*.34;
   line(x-u,y-v,x+u,y+v,c);
   for(const s of [-1,1])line(x+u,y+v,x-v*s*.65,y+u*s*.65,c);
  }
  function grid(){for(let i=0;i<49;i++)tile(i,'#183047',.91)}
  function bloom(x,y){
   for(let k=0;k<5;k++)dot(x+.36*cos(k*T/5),y+.36*sin(k*T/5),mint,.2);
   dot(x,y,sun,.24);
  }
  function resetGame(){
   game={};now=0;last=null;done=0;a.disabled=false;progress.textContent='';
   switch(id){
    case 401:{
     const boxes=new Set([1,2,4,5]),rails=[[],[]];
     let ship=-.1;
     setup('Разберите четыре ящика с фарватера. Коснитесь столбца над водой или под ней, чтобы выбрать один из двух кранов. Каждый поднимает два ящика.');
     status('До отправления · 4 ящика');
     game.press=(x,y)=>{
      const crane=rails[y<3?0:1];
      if(crane.length===2){status('Этот кран занят. Выберите другой берег.');return}
      if(!boxes.delete(x))return;
      crane.push(x);status(boxes.size?'Осталось ящиков · '+boxes.size:'Путь свободен');
     };
     game.update=dt=>{if(!boxes.size&&(ship+=dt*3)>6.3)finish('Корабль вышел из порта.')};
     game.draw=()=>{
      box(3,3,sea,7,1.7);
      rails.forEach((rack,k)=>{
       const y=k?5.7:.3,c=k?blue:mint;
       line(0,y,6,y,c,.22);
       for(const x of rack){line(x,y,x,k?4.8:1.2,c);box(x,k?4.8:1.2,sun)}
       if(rack.length<2)for(const x of boxes)arrow(x,k?4.2:1.8,k?-PI/2:PI/2,c);
      });
      for(const x of boxes){box(x,3,sun);line(x-.26,2.72,x+.26,3.28,red)}
      box(ship,3.1,snow,1.05,.43);dot(ship,2.78,red,.2);
     };break;
    }
    case 402:{
     const mirrors=new Map([[30,false],[9,false],[12,false],[33,true]]);
     // The path from the left turns north at (2,4), east at (2,1), then
     // south at (5,1) and east at (5,4). Trace at most four visits per tile.
     let path=[],open=false;
     function trace(){
      let x=-.4,y=4,u=1,v=0;path=[[x,y]];x=0;
      for(let i=0;i<196&&inside(x,y);i++){
       path.push([x,y]);
       if(x===6&&y===4){open=true;finish('Цветок раскрылся.');return}
       const key=index(x,y);
       if(mirrors.has(key)){
        const sign=mirrors.get(key)?-1:1;
        [u,v]=[sign*v,sign*u];
       }
       x+=u;y+=v;
      }
      path.push([x,y]);
     }
     setup('Нажимайте на зеркала, пока луч слева не попадёт в бутон справа.');
     game.press=(x,y,i)=>{if(mirrors.has(i)){mirrors.set(i,!mirrors.get(i));trace()}};
     game.draw=()=>{
      grid();
      for(let i=1;i<path.length;i++)line(...path[i-1],...path[i],sun,.23);
      mirrors.forEach((slash,i)=>{
       const [x,y]=xy(i),r=slash?.36:-.36;
       line(x-.36,y+r,x+.36,y-r,snow,.17);
      });
      if(open)bloom(6,4);else dot(6,4,red);
     };
     trace();break;
    }
    case 403:{
     let pos=0,dir=1,sent=0;
     const point=k=>[3+2.72*cos(k),3+2.72*sin(k)],homes=[PI/2,PI*1.45,PI];
     setup('Касание кольца меняет направление. Вручите письмо, когда бегущая точка дойдёт до адресата цвета центрального конверта.','Вручить',()=>{
      if(distance(point(pos),point(homes[sent]))>.82){status('Другой адрес. Подождите совпадения.');return}
      if(++sent===homes.length)finish('Три письма доставлены.');
      else status('Доставлено · '+sent+' из 3');
     });
     game.press=()=>{dir=-dir};
     game.update=dt=>{pos+=dir*dt*1.02};
     game.draw=()=>{
      ring(3,3,sea,2.72,.32);
      homes.forEach((v,i)=>dot(...point(v),colors[i],.5));
      const c=colors[sent]||mint;
      dot(...point(pos),snow,.28);box(3,3,c,1.8,1.2);
      line(2.2,2.5,3,3,ink);line(3,3,3.8,2.5,ink);
     };break;
    }
    case 404:{
     const stars=sample(5),guess=new Set();
     setup('Запомните пять звёзд. После исчезновения отметьте их на поле. Лишняя точка уменьшит точность.','Проверить',()=>{
      if(now<4)return;
      const hits=stars.filter(i=>guess.has(i)).length;
      finish('Точность '+round(hits/(5+guess.size-hits)*100)+'%',hits===5&&guess.size===5);
     });
     game.press=(x,y,i)=>{if(now>=4){if(guess.has(i))guess.delete(i);else guess.add(i)}};
     game.draw=()=>{
      grid();status(now<4?'Запоминайте · '+Math.ceil(4-now):'Отмечено · '+guess.size);
      if(now<4||done){
       stars.forEach((i,k)=>{if(k)link(stars[k-1],i,sea);token(i,sun)});
      }
      for(const i of guess)mark(i,done&&!stars.includes(i)?red:mint);
     };break;
    }
    case 405:{
     const bridge=[[21],[27]];
     let side=0,left=7;
     setup('Играйте вдвоём по очереди. Поставьте плиту рядом с концом своего моста по горизонтали или вертикали. Обойдите скалу в центре.');
     game.press=(x,y,i)=>{
      if(i===24||bridge.some(path=>path.includes(i))||!near(bridge[side].slice(-1)[0],i))return;
      bridge[side].push(i);left--;side=1-side;
      if(bridge[side].some(v=>near(i,v)))finish('Берега соединены.');
      else if(!left)finish('Закончились плиты.',false);
     };
     game.draw=()=>{
      grid();tile(24,red);
      bridge.forEach((path,k)=>{path.forEach(i=>tile(i,colors[k]));if(side===k)token(path[path.length-1],snow,.2)});
      status((side?'Ход янтарного':'Ход зелёного')+' · плит '+left);
     };break;
    }
    case 406:{
     const rocks=new Set();
     let wave=0,remaining=5;
     const needed=()=>wave%2?[30,32]:[16,18];
     setup('Защитите два острова от четырёх волн. Нажмите на подсвеченные клетки, чтобы поставить камни. После смены прилива снимите их повторным нажатием и переставьте.');
     game.press=(x,y,i)=>{
      if(![16,18,30,32].includes(i))return;
      if(rocks.has(i))rocks.delete(i);else if(rocks.size<2)rocks.add(i);
     };
     game.update=dt=>{
      remaining-=dt;
      if(remaining>0)return;
      if(!needed().every(i=>rocks.has(i)))return finish('Вода дошла до острова.',false);
      if(++wave===4)finish('Оба острова спасены.');
      remaining=5;
     };
     game.draw=()=>{
      grid();[23,25].forEach(i=>token(i,mint,.46));
      const h=(5-remaining)*.5;
      box(3,wave%2?6.2-h:h-.2,blue,7,.44);
      for(const i of needed())mark(i,sun);
      for(const i of rocks)tile(i,snow,.58);
      status('Волна '+(wave+1)+' из 4 · '+Math.ceil(remaining)+' с');
     };break;
    }
    case 407:{
     let mask=0,n=0;
     const rgb=x=>'rgb('+(x&1?255:0)+','+(x&2?255:0)+','+(x&4?255:0)+')',targets=[3,5,6,7];
     setup('Образец сверху. Включайте и выключайте три нижних луча. Получите тот же цвет в центре.');
     game.press=x=>{
      mask^=1<<clamp(round((x-1)/2),0,2);
      if(mask===targets[n]&&++n===targets.length)finish('Все четыре цвета собраны.');
     };
     game.draw=()=>{
      for(let k=0;k<3;k++){
       const x=1+k*2,c=rgb(1<<k);
       if(mask&(1<<k))line(x,5.7,3,3,c,.35);
       dot(x,5.7,c,.57);
      }
      box(3,.45,rgb(targets[n]||7),2.2,1);
      ring(3,3,snow,.93);dot(3,3,rgb(mask),.85);
      status('Совпадения · '+n+' из 4');
     };break;
    }
    case 408:{
     const signs=new Map([[36,0],[39,0],[18,0],[20,0]]),delta=[1,7,-1,-7];
     let ant=36,tick=0,stock=0,running=false;
     setup('Поверните стрелки, чтобы провести муравья от зёрнышка слева в гнездо справа. Доставьте три зерна.','Пустить',()=>{running=!running;a.textContent=running?'Пауза':'Пустить'});
     game.press=(x,y,i)=>{if(signs.has(i))signs.set(i,(signs.get(i)+1)%4)};
     let d=0;
     game.update=dt=>{
      if(!running||(tick+=dt)<.32)return;
      tick=0;if(signs.has(ant))d=signs.get(ant);
      const next=ant+delta[d];
      if(!around(ant).includes(next)){ant=36;running=false;a.textContent='Пустить';status('Тропа оборвалась. Поверните указатель.');return}
      ant=next;
      if(ant===6){
       if(++stock===3)return finish('Муравейник получил три зерна.');
       ant=36;status('Запас · '+stock+' из 3');
      }
     };
     game.draw=()=>{
      grid();token(6,mint,.44);
      signs.forEach((dir,i)=>arrow(...xy(i),dir*PI/2,snow));
      token(ant,sun,.24);
     };break;
    }
    case 409:{
     let x=3,y=4,goal=3;
     const thermal=()=>3+2.48*sin(now*1.4);
     setup('Перемещайте планер пальцем влево и вправо. В голубом потоке он набирает высоту. Продержитесь 18 секунд.');
     game.press=(px,py,i,u)=>goal=clamp(u);
     game.drag=game.press;
     game.update=dt=>{
      x+=clamp(goal-x,-dt*6,dt*6);
      y=max(.1,y+dt*(abs(x-thermal())<.92?-1.15:.68));
      if(y>=6)finish('Планер приземлился раньше времени.',false);
      else if(now>=18)finish('Планер пересёк долину.');
     };
     game.draw=()=>{
      box(thermal(),3,sea,1.8,7);
      for(let k=0;k<3;k++)arrow(thermal(),6.35-(k*2+now*2)%6.5,-PI/2,blue);
      line(-.5,6.2,6.5,6.2,mint,.33);
      line(x-.68,y+.22,x,y-.16,sun,.23);line(x,y-.16,x+.68,y+.22,sun,.23);
      status('Осталось · '+Math.ceil(18-now)+' с');
     };break;
    }
    case 410:{
     const wheels=[3,2,3];
     setup('Нажимайте на три сцепленные шестерни. Соседи поворачиваются в обратную сторону. Совместите все стрелки с верхними метками.');
     game.press=x=>{
      const selected=clamp(round((x-1)/2),0,2);
      for(let i=0;i<3;i++)wheels[i]=(wheels[i]+4+(i===selected?1:abs(i-selected)===1?-1:0))%4;
      if(wheels.every(w=>!w))finish('Часы пошли.');
     };
     game.draw=()=>wheels.forEach((dir,i)=>{
      const x=1+2*i,c=dir?colors[i]:mint;
      ring(x,3,c,.88,.22);dot(x,1.35,sun,.22);
      for(let j=0;j<8;j++)dot(x+cos(T*j/8),3+sin(T*j/8),c,.16);
      arrow(x,3,(dir-1)*PI/2,snow);
     });break;
    }
    case 411:{
     const wind=[-1,0,1,0,-1],targets=[5,1,4];
     let x=3,y=0,score=0,flying=false;
     setup('Нажатием меняйте направление ветра в каждой из пяти полос. Одна стрелка сдвигает самолётик на клетку. Посадите его на три указанных поля.','Запуск',()=>{flying=true;a.disabled=true});
     game.press=(u,v)=>{if(!flying&&v>=1&&v<=5)wind[v-1]=(wind[v-1]+2)%3-1};
     game.update=dt=>{
      if(!flying)return;
      y+=dt*2.3;
      const row=clamp(floor(y-.5),0,4);
      x=clamp(3+wind.slice(0,row).reduce((a,b)=>a+b,0)+wind[row]*clamp(y-row-.5,0,1));
      if(y<6)return;
      if(abs(x-targets[score])<.5){
       if(++score===3)return finish('Три посылки доставлены.');
       status('Доставлено · '+score+' из 3');
      }else status('Промах. Поправьте полосы ветра.');
      flying=false;a.disabled=false;x=3;y=0;
     };
     game.draw=()=>{
      wind.forEach((dir,i)=>{
       box(3,i+1,sea,7,.81);
       for(let k=1;k<7;k+=2)if(dir)arrow(k,i+1,dir>0?0:PI,mint);else dot(k,i+1,blue,.12);
      });
      tile(42+(targets[score]??4),mint);arrow(x,y,PI/2,sun);
     };break;
    }
    case 412:{
     const required=[2,1,3],depth=[0,0,0],on=[false,false,false];
     setup('Откройте заслонки касанием. Одна подача заполняет по одной клетке в каждом открытом канале. Доведите воду до меток без перелива.','Подать воду',()=>{
      for(let k=0;k<3;k++)if(on[k])depth[k]++;
      if(depth.some((d,i)=>d>required[i]))finish('Грядку залило.',false);
      else if(depth.every((d,i)=>d===required[i]))finish('Каждая грядка получила воду.');
      else status('Заполнение · '+depth.join(' / '));
     });
     game.press=x=>{const i=clamp(round((x-1)/2),0,2);on[i]=!on[i]};
     game.draw=()=>{
      line(0,0,6,0,blue,.45);
      required.forEach((n,i)=>{
       const x=i*2+1;
       line(x,0,x,5.7,sea,.44);box(x,1,on[i]?mint:red);
       for(let k=0;k<depth[i];k++)box(x,5.6-k,blue);
       line(x-.62,6.1-n,x+.62,6.1-n,sun,.18);
      });
     };break;
    }
    case 413:{
     let player=42,trail=[42],repeat=false,step=0;
     setup('От старта слева внизу пройдите семь шагов по соседним клеткам. Затем повторите путь. Тень идёт на четыре шага позади. Не пересекайтесь с ней.');
     function resetLap(){player=42;step=0;repeat=true}
     game.press=(x,y,i)=>{
      if(!near(i,player))return;
      if(repeat&&trail[step+1]!==i){status('Вернитесь к началу и повторите маршрут.');resetLap();return}
      if(step>=3&&trail[step-3]===i)return finish('Тень догнала вас.',false);
      if(!repeat)trail.push(i);
      player=i;step++;
      status((repeat?'Повтор · ':'Маршрут · ')+step+' / 7');
      if(step===7){
       if(repeat)finish('Весь маршрут пройден дважды.');
       else{resetLap();status('Повторите маршрут от старта.')}
      }
     };
     game.draw=()=>{
      grid();
      if(!repeat)trail.forEach((i,n)=>{if(n)link(trail[n-1],i,blue)});
      else if(step<7)mark(trail[step+1],blue);
      if(step>=4)token(trail[step-4],violet,.38);
      mark(42,mint);token(player,sun);
     };break;
    }
    case 414:{
     const route=sample(5);
     let step=0,errorUntil=0,misses=0;
     setup('Запомните пять плиток в порядке вспышек. После показа повторите маршрут. При ошибке нужная клетка загорится снова.');
     game.press=(x,y,i)=>{
      if(now<5||now<errorUntil)return;
      if(i!==route[step]){misses++;errorUntil=now+.72;return}
      if(++step===5)finish('Маршрут пройден. Ошибок · '+misses);
     };
     game.draw=()=>{
      grid();status(now<5?'Смотрите · '+(floor(now)+1)+' / 5':'Повторите · '+step+' / 5');
      if(now<5&&now%1<.84)tile(route[floor(now)],sun);
      if(now<errorUntil)tile(route[step],red);
      route.slice(0,step).forEach(i=>tile(i,mint));
     };break;
    }
    case 415:{
     const rows=[2,1,0,3],cols=[0,3,2,1],image=[0,1,2,3,2,0,1,3,1,3,0,2,3,2,1,0];
     let horizontal=true,pick=-1;
     setup('Слева сверху образец. Выберите две строки большой картинки для обмена, затем переключитесь на столбцы.','Выбрать столбцы',()=>{
      pick=-1;horizontal=!horizontal;a.textContent=horizontal?'Выбрать столбцы':'Выбрать строки';
     });
     game.press=(x,y)=>{
      if(x<2||y<2)return;
      const i=clamp((horizontal?y:x)-2,0,3);
      if(pick<0){pick=i;return}
      const axis=horizontal?rows:cols;
      [axis[pick],axis[i]]=[axis[i],axis[pick]];pick=-1;
      if(image.every((v,k)=>v===image[4*rows[k>>2]+cols[k%4]]))finish('Мозаика восстановлена.');
     };
     game.draw=()=>{
      status(horizontal?'Меняем строки':'Меняем столбцы');
      for(let i=0;i<16;i++){
       const u=i%4,v=i>>2;
       box(u*.55-.1,v*.55-.1,colors[image[i]],.48);
       box(u+2,v+2,colors[image[4*rows[v]+cols[u]]]);
      }
      if(pick>=0)if(horizontal)arrow(1,pick+2,0,snow);else arrow(pick+2,1,PI/2,snow);
     };break;
    }
    case 416:{
     const walls=new Set();
     let spark=24,moves=10;
     setup('Поставьте стенки вокруг искры за десять ходов. Она прыгает на соседнюю свободную клетку. Закройте все пути к границе.');
     function sealed(){
      const seen=new Set([spark]);
      for(const i of seen){
       if(around(i).length<4)return false;
       for(const j of around(i))if(!walls.has(j))seen.add(j);
      }
      return true;
     }
     game.press=(x,y,i)=>{
      if(i===spark||walls.has(i))return;
      walls.add(i);moves--;
      if(sealed())return finish('Контур замкнут.');
      const choices=around(spark).filter(j=>!walls.has(j));
      choices.sort((a,b)=>distance(xy(a),[3,3])-distance(xy(b),[3,3]));
      spark=choices[0];
      if(!moves)finish('Искра на свободе.',false);
     };
     game.draw=()=>{
      grid();status('Стенок осталось · '+moves);
      for(const i of walls)tile(i,blue);
      token(spark,sun,.34+.08*sin(now*5));
     };break;
    }
    case 417:{
     const crates=[];
     let x=1,y=-.2,torque=0,started=false;
     setup('Нажмите, чтобы выбрать место падения. Поставьте шесть грузов по обе стороны опоры. Допустимый перекос до трёх делений. Центральная клетка занята.');
     game.press=u=>{if(u!==3){x=u;started=true}};
     game.drag=game.press;
     game.update=dt=>{
      if(!started)return;
      y+=dt*2.4;
      if(y<4.7)return;
      if(crates.includes(x))return finish('Ячейка уже занята.',false);
      crates.push(x);torque+=x-3;
      if(abs(torque)>3)return finish('Платформа опрокинулась.',false);
      if(crates.length===6)return finish('Платформа в равновесии.');
      x=all(7,i=>6-i).find(i=>i!==3&&!crates.includes(i));y=-.2;
     };
     game.draw=()=>{
      const h=u=>5.2+(u-3)*torque*.06;
      line(3,6.25,3,5.25,blue,.46);line(-.3,h(-.3),6.3,h(6.3),mint,.3);
      crates.forEach(k=>box(k,h(k)-.55,sun));
      if(!done)box(x,y,red);
      status('Грузы · '+crates.length+' / 6   Перекос · '+torque);
     };break;
    }
    case 418:{
     let vx=2.7,vy=-5,time=0,flight=false;
     const terrace=5.3,ground=4.35,point=t=>[.23+vx*t,5.68+vy*t+3.5*t*t];
     setup('Укажите верхнюю точку прицела. Длина и угол линии задают бросок. Попадите на зелёную террасу.','Бросить семя',()=>{flight=true;time=0});
     game.press=(x,y,i,u,v)=>{if(!flight){vx=clamp(u-.23,.1,6);vy=clamp(v-5.68,-6,-.5)}};
     game.drag=game.press;
     game.update=dt=>{
      if(!flight)return;
      time+=dt;
      const [x,y]=point(time);
      if(x>=terrace-.85&&x<=terrace+.85&&y>=ground&&point(time-dt)[1]<ground)return finish('Семя проросло!');
      if(y>6.25||x>6.45){time=0;flight=false;status('Попробуйте изменить высоту и дальность.')}
     };
     game.draw=()=>{
      box(terrace,5.3,sea,1.85,1.9);box(terrace,ground,mint,1.85,.27);
      if(!flight){
       line(.23,5.68,.23+vx,5.68+vy,blue);
       for(let k=0;k<16;k++)dot(...point(k/10),sun,.09);
      }
      if(done)bloom(point(time)[0],ground-.49);else dot(...point(time),sun);
     };break;
    }
    case 419:{
     const beats=[.4,1.05,1.95,2.55,3.35],events=[];
     const tap=()=>{
      if(now<4)return;
      events.push(now);if(events.length<beats.length)return;
      const error=events.slice(1).reduce((n,t,i)=>n+abs(t-events[i]-(beats[i+1]-beats[i])),0);
      const points=round(100*clamp(1-error/1.6,0,1));
      finish('Точность интервалов · '+points+'%',points>=60);
     };
     setup('Запомните ритм пяти вспышек, затем повторите его одной кнопкой. Важны интервалы между нажатиями.','Импульс',tap);
     game.press=tap;
     game.draw=()=>{
      const demo=now<4,marks=demo?beats:events;
      const n=marks.filter(t=>t<=now).length;
      status(demo?'Смотрите вспышки':'Ваш ритм · '+n+' / 5');
      for(let i=0;i<5;i++)dot(i+1,6,i<n?mint:sea,.25);
      const flash=marks.some(t=>now>=t&&now-t<.23);
      ring(3,2.7,demo?sun:mint,1.8,.32);
      if(flash)dot(3,2.7,demo?sun:mint,1.54);
     };break;
    }
    case 420:{
     const guards=[16,32];
     let p=42,seen=0,until=0;
     const angle=k=>k?PI-now*.89:now*.75;
     setup('Шагайте по соседним клеткам к зелёному выходу справа вверху. Красные сектора возвращают на старт.');
     game.press=(x,y,i)=>{if(near(p,i)&&!guards.includes(i))p=i;if(p===6)finish('Выход достигнут.')};
     game.update=()=>{
      guards.forEach((i,k)=>{
       const [x,y]=xy(i),[u,v]=xy(p),d=hypot(u-x,v-y);
       if(d<2.58&&((u-x)*cos(angle(k))+(v-y)*sin(angle(k)))>d*cos(.52)){p=42;seen++;until=now+.35}
      });
     };
     game.draw=()=>{
      grid();status('Обнаружений · '+seen);
      guards.forEach((i,k)=>{
       const [x,y]=xy(i),theta=angle(k);
       g.fillStyle='#b33747';g.beginPath();g.moveTo(x,y);g.arc(x,y,2.58,theta-.52,theta+.52);g.fill();
       token(i,red);
      });
      mark(6,mint);token(p,now<until?red:snow);
     };break;
    }
    case 421:{
     const tunnel=new Set([21]),rocks=new Set([16,18,24,32]),supports=new Set();
     let p=21,fuel=14;
     setup('Копайте по соседним клеткам к кристаллу справа. Если над вами красная глыба, поставьте подпорку до следующего шага. Шаг и подпорка расходуют энергию.','Подпорка',()=>{
      if(!rocks.has(p-7)||supports.has(p)){status('Здесь подпорка не нужна.');return}
      supports.add(p);spend();
     });
     function spend(){
      fuel--;
      if(p===27)finish('Кристалл добыт.');
      else if(!fuel)finish('Энергия закончилась.',false);
      else status('Энергия · '+fuel);
     }
     status('Энергия · 14');
     game.press=(x,y,i)=>{
      if(!near(p,i)||rocks.has(i))return;
      if(rocks.has(p-7)&&!supports.has(p)){
       rocks.delete(p-7);rocks.add(p);tunnel.delete(p);tunnel.add(p-7);
      }
      p=i;tunnel.add(i);spend();
     };
     game.draw=()=>{
      for(let i=0;i<49;i++)tile(i,tunnel.has(i)?ink:'#604a39',.91);
      for(const i of rocks)token(i,red,.43);
      for(const i of supports){const [x,y]=xy(i);line(x,y-.4,x,y+.4,snow,.24)}
      token(27,mint,.43);token(p,sun);
     };break;
    }
    case 422:{
     const target=sample(1)[0],tried=new Set();
     let focus=-1;
     setup('Найдите клад за девять попыток. Синие точки далеко, красные рядом. Повторное касание не расходует попытку.');
     game.press=(x,y,i)=>{
      focus=i;tried.add(i);
      if(i===target)finish('Клад найден. Попыток · '+tried.size);
      else if(tried.size>=9)finish('Клад под жёлтой меткой.',false);
     };
     game.draw=()=>{
      grid();status('Осталось попыток · '+(9-tried.size));
      for(const i of tried){
       const d=distance(xy(target),xy(i));
       tile(i,d<=1.5?red:d<=2.5?sun:d<=4?mint:blue);
      }
      if(focus>=0)mark(focus,snow);
      if(done)token(target,sun,.46);
     };break;
    }
    case 423:{
     const homes=[0,6,48,42],targets=[10,26,38,22],paths=homes.map(i=>[i]);
     let chosen=0,launch=null;
     setup('Коснитесь робота, затем проложите до четырёх шагов по соседним клеткам к кольцу его цвета. Повторное касание старта очищает его путь.','Выполнить',()=>{
      if(paths.some(path=>path.length<2)){status('Составьте путь для каждого робота.');return}
      launch=now;a.disabled=true;
     });
     game.press=(x,y,i)=>{
      if(launch!==null)return;
      if(homes.includes(i)){
       const k=homes.indexOf(i);
       if(k===chosen)paths[k]=[i];
       chosen=k;
      }else{
       const path=paths[chosen];
       if(path.length<5&&near(path[path.length-1],i))path.push(i);
      }
      status('Шагов · '+paths.map(p=>p.length-1).join(' / '));
     };
     const turn=()=>launch===null?0:floor((now-launch)/.42);
     const positions=()=>paths.map(p=>p[min(turn(),p.length-1)]);
     game.update=()=>{
      if(launch===null)return;
      const robots=positions();
      if(new Set(robots).size!==4){launch=null;a.disabled=false;status('Пути пересеклись. Исправьте команды.');return}
      if(turn()>=4){
       if(robots.every((i,k)=>i===targets[k]))finish('Роботы выстроились ромбом.');
       else{launch=null;a.disabled=false;status('Поправьте команды и повторите.')}
      }
     };
     game.draw=()=>{
      grid();targets.forEach((i,k)=>mark(i,colors[k]));
      if(launch===null)paths.forEach((path,k)=>path.forEach((i,j)=>{if(j)link(path[j-1],i,colors[k],.13)}));
      positions().forEach((i,k)=>tile(i,colors[k],.57));
      if(launch===null)mark(homes[chosen],snow);
     };break;
    }
    case 424:{
     const points=[[.6,.7],[5.4,5.1],[5.4,.7],[.6,5.1]];
     let moving=-1,lastPoint;
     const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
     function intersections(){
      let count=0;
      for(let k=0;k<2;k++){
       const [a,b,c,d]=all(4,i=>points[(k+i)%4]);
       if(cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0)count++;
      }
      return count;
     }
     setup('Перетащите цветные узлы так, чтобы нити больше не перекрещивались. Оставьте расстояние между узлами.');
     game.press=(x,y,i,u,v)=>{
      moving=points.findIndex(p=>distance(p,[u,v])<.81);lastPoint=points[moving];
     };
     game.drag=(x,y,i,u,v)=>{if(moving>=0)points[moving]=[clamp(u),clamp(v)]};
     game.release=()=>{
      if(moving<0)return;
      if(points.some((p,k)=>k!==moving&&distance(p,points[moving])<.75))points[moving]=lastPoint;
      moving=-1;
      if(!intersections())finish('Пересечений · 0');
     };
     game.draw=()=>{
      status('Пересечений · '+intersections());
      points.forEach((p,i)=>line(...p,...points[(i+1)%4],snow,.16));
      points.forEach((p,i)=>dot(...p,colors[i],moving===i?.53:.42));
     };break;
    }
    case 425:{
     const harbors=[0,14,5,13,36,38,45],towers=new Set();
     const lit=i=>[...towers].some(j=>distance(xy(i),xy(j))<=1.5);
     setup('Поставьте до трёх маяков на свободных клетках. Они освещают соседей, включая диагонали. Повторное касание убирает маяк.');
     game.press=(x,y,i)=>{
      if(harbors.includes(i))return;
      if(towers.has(i))towers.delete(i);else if(towers.size<3)towers.add(i);
      if(harbors.every(lit))finish('Все семь причалов освещены.');
     };
     game.draw=()=>{
      grid();
      status('Маяки · '+towers.size+' / 3   Причалы · '+harbors.filter(lit).length+' / 7');
      for(let i=0;i<49;i++)if(lit(i))tile(i,sea,.95);
      for(const i of towers){ring(...xy(i),blue,1.5);token(i,sun,.44)}
      for(const i of harbors)tile(i,lit(i)?mint:red,.64);
     };break;
    }
   }
   game.wait=[404,406,409,414,419].includes(id);
  }
  function action(){
   if(!done&&!closed&&game){
    if(game.wait)game.wait=false;
    else game.action?.();
   }
  }
  a.onclick=action;reset.onclick=()=>{if(game&&!closed)resetGame()};
  function render(next,t){
   if(closed||!(next>=401&&next<=425))return;
   if(+next!==id){id=+next;resetGame()}
   const elapsed=last===null?0:clamp(t-last,0,.18);
   last=t;
   if(!done&&!game.wait){
    // Advance in small bounded steps so a thrown seed cannot skip a terrace.
    const n=Math.ceil(elapsed*60);
    for(let i=0;i<n&&!done;i++){now+=elapsed/n;game.update?.(elapsed/n)}
   }
   g.save();
   try{
    const tile=128/7;
    g.setTransform(tile,0,0,tile,tile/2,tile/2);
    g.globalAlpha=1;g.globalCompositeOperation='source-over';g.lineCap='round';
    box(3,3,ink,7);
    if(!game.wait)game.draw();
    else{
     grid();ring(3,3,mint,1.8,.21);arrow(3,3,0,snow);
     status('Коснитесь поля для старта');
    }
    if(done){g.strokeStyle=done>0?mint:red;g.lineWidth=.21;g.strokeRect(-.37,-.37,6.74,6.74)}
   }finally{g.restore()}
  }
  function touch(x,y,e,first){
   if(!game||done||closed)return;
   if(game.wait){if(first)game.wait=false;return}
   const u=x*7-.5,v=y*7-.5,i=clamp(round(u)),j=clamp(round(v));
   const h=first?game.press:game.drag;
   if(h)h(i,j,index(i,j),u,v);
  }
  return {render,touch,end(){if(game&&!done&&!closed)game.release?.()},
   destroy(){closed=true;a.onclick=reset.onclick=null;game=null}};
 }
 return {markup,mount};
})();
