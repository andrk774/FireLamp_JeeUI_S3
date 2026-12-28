'use strict';
const StageScenes=(()=>{
 const {list,palettes}=StageFX;
 function validate(item){
   if(item===null||typeof item!=='object'||Array.isArray(item))throw Error('Ошибка структуры сцены');
   const {id,palette,title,level,rate,tilt,min,max,weight,seconds}=item;
   const number=(n,low,high)=>Number.isInteger(n)&&n>=low&&n<=high;
   if(!number(id,0,list.length-1)||typeof palette!=='string'||!Object.hasOwn(palettes,palette))throw Error('Не найдена палитра или эффект');
   if(typeof title!=='string'||!title.trim()||title.length>36||!number(level,1,100)||!number(rate,10,300)||!number(tilt,-90,90)||
      !number(min,10,300)||!number(max,min,300)||!number(weight,1,100)||!number(seconds,1,3600))throw Error('Проверьте диапазоны сцены');
   return {id,palette,title,level,rate,tilt,min,max,weight,seconds}
 }
 function check(items){
   if(!Array.isArray(items)||items.length>48)throw Error('Нужен список до 48 сцен');
   return items.map(validate)
 }
 // Weighted random permutation without replacement. Every scene plays once.
 function order(items,shuffle,prev){
   const sorted=items.map((s,i)=>({i,cost:shuffle?-Math.log(1-Math.random())/s.weight:i})).sort((a,b)=>a.cost-b.cost).map(v=>v.i);
   if(shuffle&&sorted.length>1&&sorted[0]===prev)sorted.push(sorted.shift());
   return sorted
 }
 function nextTime(seconds,bpm){
   const bar=240/bpm;
   return Math.ceil(seconds/bar)*bar
 }
 // Exponentially weighted low-frequency energy with a refractory period.
 function onsets(){
   let floor=0,pulse=-Infinity;
   return {
     push(level,now){
       if(!Number.isFinite(level))return;
       if(level>Math.max(38,floor*1.45)&&now-pulse>=220)pulse=now;
       floor=.8*floor+.2*level
     },
     recent(now){return now>=pulse&&now-pulse<=100}
   }
 }
 function mix(prev,frame,t,mode){
   if(!prev||prev.length!==frame.length||mode===2||t>=1)return;
   const u=Math.max(0,t);
   if(mode===0)for(let i=0;i<frame.length;i++)frame[i]=prev[i]*(1-u)+frame[i]*u;
   else for(let i=0;i<frame.length;i++)frame[i]=u<.5?prev[i]*(1-u*2):frame[i]*(u*2-1)
 }
 function init(tools){
   const {$,on,settings,apply,save,read,warn,download,number,available,option,btn,tempo,cap,stopLive}=tools;
   const queues=[0,1].map(i=>{try{return check(read('day'+i,[]))}catch{return []}});
   const day=()=>[0,6].includes(new Date().getDay())?1:0;
   let today=day();$('day').selectedIndex=today;
   let queue=queues[today],index=-1,remaining=0,bag=[],timer,preview,manual,drag;
   function persist(){
     save('day'+$('day').selectedIndex,queue);bag=[];refresh()
   }
   function select(i){
     const item=queue[i];
     if(!item)return;
     const rate=item.min+Math.floor(Math.random()*(1+item.max-item.min));
     apply({...item,rate});index=i;
     remaining=$('beat').checked?nextTime(item.seconds,tempo()):item.seconds;
     highlight()
   }
   function advance(){
     if(!queue.length)return stop();
     if(!bag.length)bag=order(queue,$('random').checked,index);
     select(bag.shift())
   }
   function restore(){
     if(preview){apply(preview.before);preview=null}
     if(manual){apply(manual.before);manual=null}
   }
   function stop(){
     index=-1;bag=[];preview=manual=null;highlight();
   }
   function highlight(){
     [...$('queue').children].forEach((li,i)=>li.classList.toggle('current',i===index));
     $('play').textContent=index<0?'Запустить':'С начала';
   }
   function schedule(){
     stop();$('day').selectedIndex=today=day();queue=queues[today];refresh();advance()
   }
   function manualChange(){
     if(preview)restore();
     if(index!==-1)manual={before:manual?.before||settings(),left:number('hold')};
   }
   function move(src,dst){
     if(!Number.isInteger(src)||!queue[src]||!queue[dst]||src===dst)return;
     const active=queue[index];
     queue.splice(dst,0,queue.splice(src,1)[0]);index=queue.indexOf(active);persist();
   }
   function targetList(id,placeholder){
     const select=$(id),value=id==='startup'?read('startup',''):select.value;
     select.replaceChildren(option(placeholder,''));
     queue.forEach((item,i)=>select.append(option((i+1)+' · '+item.title,item.title)));
     select.value=queue.some(q=>q.title===value)?value:'';
   }
   function refresh(){
     const holder=$('queue');holder.replaceChildren();
     queue.forEach((item,i)=>{
       const row=document.createElement('div'),bar=document.createElement('div'),label=document.createElement('strong');
       label.textContent=(i+1)+' · '+item.title;label.className='wide';
       row.className='slot';bar.className='row';row.append(bar);
       row.draggable=true;
       row.ondragstart=e=>{drag=i;e.dataTransfer.setData('text/plain',String(i))};
       row.ondragover=e=>e.preventDefault();
       row.ondrop=e=>{e.preventDefault();move(drag,i);drag=null};
       row.ondragend=()=>drag=null;
       bar.append(label,btn('5 с',()=>{
         preview={before:preview?.before||settings(),left:5};apply(item)
       }),btn('Выбрать',()=>{manualChange();apply(item)}),btn('↑',()=>move(i,i-1)),btn('↓',()=>move(i,i+1)),btn('Удалить',()=>{
         const active=queue[index];queue.splice(i,1);
         if(active===item)stop();else index=queue.indexOf(active);persist()
       }));
       const params=document.createElement('div');params.className='row';
       const field=(key,name,min,max)=>{
         const l=document.createElement('label'),el=document.createElement('input');
         l.textContent=name;Object.assign(el,{type:'number',value:item[key],min,max});
         el.onchange=()=>{
           try{Object.assign(item,validate({...item,[key]:+el.value}));bag=[];save('day'+$('day').selectedIndex,queue)}
           catch(e){warn(e.message);el.value=item[key]}
         };
         l.append(el);params.append(l)
       };
       row.append(params);field('seconds','Секунды',1,3600);field('min','Мин.',10,300);field('max','Макс.',10,300);field('weight','Вес',1,100);
       const text=document.createElement('p');
       text.textContent=[list[item.id].title,item.palette,item.level+'%',available(list[item.id])].filter(Boolean).join(' · ');
       row.append(text);holder.append(row);
     });
     if(!queue.length)holder.textContent='Добавьте сцену из каталога или выберите настроение.';
     targetList('startup','Обычный запуск');targetList('target','Выберите сцену');highlight();
   }
   function insert(item){
     if(queue.length>=48)throw Error('В очереди уже 48 сцен');
     const base=item.title;
     for(let k=2;queue.some(q=>q.title===item.title);k++)item.title=base.slice(0,31)+' · '+k;
     queue.push(validate(item));
   }
   function tick(dt){
     if($('auto').checked&&day()!==today)schedule();
     if(timer&&(timer.left-=dt)<=0){stop();apply(timer.scene);timer=null}
     if(preview){
       if((preview.left-=dt)<=0){apply(preview.before);preview=null}
     }else if(manual){
       if((manual.left-=dt)<=0)restore()
     }else if(index!==-1&&dt>0&&(remaining-=dt)<=0){
       const wait=$('beat').checked&&tools.listen()&&remaining>-Math.min(1,60/tempo());
       if(!wait||tools.onBeat())advance()
     }
     const status=[];
     if(index!==-1)status.push((index+1)+' / '+queue.length+' · '+(remaining<=0?'ожидание удара':Math.ceil(remaining)+' с'));
     if(preview)status.push('Просмотр '+Math.ceil(preview.left)+' с');
     if(manual)status.push('Возврат через '+Math.ceil(manual.left)+' с');
     if(timer)status.push(timer.scene.title+' через '+Math.ceil(timer.left)+' с');
     $('position').textContent=status.join(' · ');
   }
   on('save',()=>{
     const item=settings();item.title=$('preset').value.trim()||item.title;
     insert(item);$('preset').value='';persist();warn('Сцена сохранена · '+item.title)
   });
   on('day',()=>{stop();queue=queues[$('day').selectedIndex];refresh()},'change');
   on('generate',()=>{
     const choices=list.filter(d=>d.category===$('mood').value&&!available(d)&&!d.flash);
     if(!choices.length)throw Error('Нет совместимых эффектов без вспышек');
     if(queue.length>=48)throw Error('В очереди уже 48 сцен');
     for(const d of choices.slice(0,Math.min(4,48-queue.length))){
       insert({...settings(),id:d.id,palette:d.palette,title:d.title,level:Math.min(cap(),d.category==='Спокойные'?35:75)})
     }
     persist()
   });
   on('play',()=>{stop();if(!queue.length)throw Error('Очередь пуста');advance()});
   on('random',()=>bag=[],'change');
   on('halt',()=>{stop();stopLive()});
   on('timer',()=>{
     const scene=queue.find(item=>item.title===$('target').value);
     if(!scene)throw Error('Выберите сцену');
     timer={left:number('delay'),scene:{...scene}};
   });
   on('cancel',()=>timer=null);
   on('importList',async()=>{
     const file=$('importList').files[0];if(!file)return;
     if(file.size>65536)throw Error('Файл больше 64 КиБ');
     const doc=JSON.parse(await file.text());
     if(doc.version!==1)throw Error('Нужен экспорт «Сцены»');
     const items=check(doc.items);
     if(items.length+queue.length>48)throw Error('Недостаточно места, предел 48 сцен');
     for(const item of items)if(JSON.stringify(doc.palettes?.[item.palette])!==JSON.stringify(palettes[item.palette]))throw Error('Версия палитры изменилась');
     for(const item of items)insert(item);
     persist();$('importList').value=''
   },'change');
   on('exportList',()=>{
     const items=check(queue);if(!items.length)throw Error('Очередь пуста');
     download('stage.json',JSON.stringify({version:1,items,palettes:Object.fromEntries(items.map(i=>[i.palette,palettes[i.palette]]))}))
   });
   on('startup',()=>save('startup',$('startup').value),'change');
   $('auto').checked=read('auto',false);
   on('auto',()=>{save('auto',$('auto').checked);if($('auto').checked)schedule()},'change');
   refresh();
   const first=queue.find(q=>q.title===$('startup').value);
   if($('auto').checked)schedule();else if(first)apply(first);
   return {tick,manualChange,refresh}
 }
 return {validate,check,order,mix,nextTime,init,onsets}
})();
