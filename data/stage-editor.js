'use strict';
const StageEditor=(()=>{
 function clips(tools){
   const {$,on,warn,download,number,checked,btn,geometry,canvas}=tools;
   const M=StageMedia;
   function profile(){
     const {w,h}=geometry();
     const model=M.xlights(w,h,+$('xlU').value,+$('xlC').value);
     $('xlPreview').textContent=w+' × '+h+' · '+(3*w*h)+' каналов · '+model.start+' → #'+model.last+':'+model.end;
     return model
   }
   function describe(){try{profile()}catch(e){$('xlPreview').textContent=e.message}}
   on('xlU',describe,'input');on('xlC',describe,'input');
   on('xmodel',()=>download('FireLamp.xmodel',profile().xml));
   describe();
   let frames=[],library=[],timeline=[],index=0,elapsed=0,ascending=false,busy=false,pixels=0;
   let dirty=false;
   window.addEventListener('beforeunload',e=>{if(dirty&&frames.length){e.preventDefault();e.returnValue=''}});
   const picked=()=>frames[index],duration=()=>number('ms');
   const output=()=>M.sequence(frames,$('order').value);
   function check(n){
     const {w,h}=geometry();
     if(n>255||w*h*n>2097152)throw Error('Достигнут предел в 255 кадров или 2 Мп');
   }
   function estimate(){
     const {w,h}=geometry(),fps=number('fps');
     timeline=output();
     const total=timeline.reduce((t,f)=>t+f.ms,0);
     const count=Math.max(1,Math.round(total*fps/1000));
     $('estimate').textContent=timeline.length?[frames.length+' исходных · '+total+' мс',
       count>255?'После пересчёта больше 255 кадров':count+' кадров · 332 — '+(3+w*h*count)+' Б · 565 — '+(3+w*h*count*2)+' Б',
       'Буфер RGBA на секунду — '+w*h*4*Math.min(count,fps)+' Б'].join(' · '):'Кадров пока нет';
   }
   function thumb(frame,id){
     const c=id?$(id):document.createElement('canvas'),{w,h}=geometry();
     c.width=w;c.height=h;
     if(frame)c.getContext('2d').putImageData(new ImageData(frame.data,w,h),0,0);
     return c;
   }
   function pad(){
     if(!picked())return;
     const {w,h}=geometry(),c=$('pad'),scale=Math.max(4,Math.floor(512/Math.max(w,h)));
     c.width=w*scale;c.height=h*scale;
     const ctx=c.getContext('2d');
     ctx.fillStyle='#071826';ctx.fillRect(0,0,c.width,c.height);
     ctx.imageSmoothingEnabled=false;ctx.drawImage(thumb(picked()),0,0,c.width,c.height);
     ctx.fillStyle='#a0e7ff4a';
     for(let i=0;i<w;i++)ctx.fillRect(i*scale,0,1,c.height);
     for(let i=0;i<h;i++)ctx.fillRect(0,i*scale,c.width,1);
   }
   function refresh(){
     const film=$('film');film.replaceChildren();
     $('pad').parentElement.hidden=$('ends').hidden=!picked();
     if(picked()){
       $('ms').value=picked().ms;pad();
       frames.forEach((frame,i)=>{
         const b=btn('#'+(i+1)+' · '+frame.ms+' мс',()=>{
           index=i;const left=film.scrollLeft;refresh();film.scrollLeft=left
         });
         b.prepend(thumb(frame));b.setAttribute('aria-pressed',String(i===index));film.append(b)
       });
       const active=film.children[index];film.scrollLeft=active.getBoundingClientRect().left-film.getBoundingClientRect().left;
     }
     estimate();thumb(timeline[0],'first');thumb(timeline.at(-1),'last');
   }
   function append(add){
     check(frames.length+add.length);
     index=frames.length;
     dirty=true;frames.push(...add.map(f=>({ms:f.ms,data:f.data.slice()})));
     if(checked('safe')&&M.limitFlash(frames))warn('Резкие изменения сглажены для всей шкалы');
     elapsed=0;refresh()
   }
   function shelf(){
     const row=$('library');row.replaceChildren();
     for(const item of library.slice().sort((a,b)=>ascending?a.size-b.size:b.size-a.size)){
       const b=btn(item.name+' · '+item.size+' Б',()=>append(item.frames));
       b.prepend(thumb(item.frames[0]));row.append(b);
     }
   }
   function paint(e){
     if(!picked())return;
     const {w,h}=geometry(),r=$('pad').getBoundingClientRect();
     const x=Math.floor((e.clientX-r.left)/r.width*w),y=Math.floor((e.clientY-r.top)/r.height*h);
     if(x<0||y<0||x>=w||y>=h)return;
     const color=$('ink').value.match(/[a-f0-9]{2}/gi).map(c=>parseInt(c,16));
     dirty=true;picked().data.set([...color,checked('rub')?0:255],4*(y*w+x));pad();
     const el=$('film').children[index].firstElementChild;el.replaceWith(thumb(picked()));
     if(index===0||index===frames.length-1){thumb(timeline[0],'first');thumb(timeline.at(-1),'last')}
   }
   let cx=0,cy=0;
   $('pad').onkeydown=e=>{
     if(!picked()||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' ','Enter'].includes(e.key))return;
     e.preventDefault();
     const {w,h}=geometry(),r=$('pad').getBoundingClientRect();
     cx=Math.max(0,Math.min(w-1,cx+(e.key==='ArrowRight')-(e.key==='ArrowLeft')));
     cy=Math.max(0,Math.min(h-1,cy+(e.key==='ArrowDown')-(e.key==='ArrowUp')));
     const mark=e.key===' '||e.key==='Enter';
     if(mark)paint({clientX:r.left+r.width*(cx+.5)/w,clientY:r.top+r.height*(cy+.5)/h});
     $('coord').textContent='Столбец '+(cx+1)+' · строка '+(cy+1)+(mark?(checked('rub')?' · стёрто':' · цвет '+$('ink').value):'');
   };
   $('pad').onpointerdown=e=>{$('pad').setPointerCapture(e.pointerId);paint(e)};
   $('pad').onpointermove=e=>{if($('pad').hasPointerCapture(e.pointerId))paint(e)};
   on('append',async()=>{
     if(busy)return;
     const files=[...$('files').files].sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));
     if(!files.length)throw Error('Выберите файлы');
     check(frames.length+files.length);
     const {w,h}=geometry(),crop=checked('crop'),ms=duration(),staged=[];
     busy=$('append').disabled=true;
     try{
       let n=0;
       for(const file of files){
         const list=await M.load(file,w,h,crop,ms);
         n+=list.length;check(frames.length+n);
         staged.push({name:file.name,size:file.size,frames:list});
       }
       append(staged.flatMap(item=>item.frames));
       library.push(...staged);pixels+=n*w*h;
       while(library.length>64||pixels>2097152)pixels-=library.shift().frames.length*w*h;
       shelf();$('files').value='';
     }finally{busy=$('append').disabled=false}
   });
   on('sort',()=>{ascending=!ascending;$('sort').textContent='По размеру '+(ascending?'↑':'↓');shelf()});
   on('blank',()=>{
     const {w,h}=geometry();check(frames.length+1);
     dirty=true;index=frames.length;frames.push({data:new Uint8ClampedArray(w*h*4),ms:duration()});refresh()
   });
   on('copy',()=>{
     if(!picked())return;
     check(frames.length+1);
     dirty=true;const frame=picked();frames.splice(++index,0,{data:frame.data.slice(),ms:frame.ms});refresh()
   });
   on('erase',()=>{dirty=true;frames.splice(index,1);index=Math.max(0,Math.min(index,frames.length-1));refresh()});
   on('clear',()=>{if(frames.length&&confirm('Очистить шкалу кадров?')){frames=[];index=0;refresh()}});
   on('ms',()=>{if(picked()){try{picked().ms=duration();dirty=true}finally{refresh()}}},'change');
   for(const [key,step] of [['left',-1],['right',1]])on(key,()=>{
     const next=index+step;
     if(frames[next]){dirty=true;[frames[index],frames[next]]=[frames[next],frames[index]];index=next;refresh()}
   });
   on('order',refresh,'change');on('fps',estimate,'change');
   document.querySelectorAll('[data-format]').forEach(b=>b.onclick=()=>{
     try{
       const mode=b.dataset.format,{w,h}=geometry();
       if(!frames.length)throw Error('Сначала добавьте кадр');
       const bytes=mode==='stg'?M.delta(frames,w,h):M.pack(M.fixed(output(),number('fps')),w,h,mode,checked('dither'));
       download('clip.'+mode,bytes);if(mode==='stg')dirty=false
     }catch(e){warn(e.message)}
   });
   refresh();
   return {
     draw(rgb,dt){if(timeline.length&&checked('overlay')){
       elapsed+=dt*1000;M.overlay(rgb,M.at(timeline,elapsed).data)
     }},
     describe,
     resize(){if(busy||frames.length)throw Error('Завершите импорт и очистите шкалу перед сменой размера');
       if(library.length&&!confirm('Смена размера очистит библиотеку сеанса. Продолжить?'))return false;
       library=[];pixels=0;shelf();return true
     }
   }
 }
 function dashboard(tools){
   const {$,on,warn,download,number,checked,btn,option,geometry,save,read}=tools;
   const F=StageFont,queue=F.queue(),rows=[],vars=['time','temp','rh','co2','lux','left'];
   const labels=['Часы','Температура','Влажность','CO₂','Освещённость','Отсчёт'];
   const tokens=['{time}','{temp}°C','{rh}%','{co2}','{lux}','{left}'];
   const text=()=>$('text').value.trim();
   const expand=(s,state)=>F.format(s,state,$('date').value);
   const chars=()=>text().replace(/\{(time|temp|rh|co2|lux|left)\}/g,'0123456789.-:');
   for(const token of [...vars.map(k=>'{'+k+'}'),...'♥◆↑↓→←☀♪']){
     $('vars').append(btn(token,()=>{
       const input=$('text');if(input.value.length+token.length>180)return;
       input.setRangeText(token,input.selectionStart,input.selectionEnd,'end');input.focus()
     }))
   }
   for(let i=0;i<3;i++){
     const bar=document.createElement('div'),field=document.createElement('select'),row=document.createElement('input'),label=document.createElement('label');
     bar.className='row';field.append(option('Пусто',''));
     field.setAttribute('aria-label','Блок '+(i+1));
     labels.forEach((title,n)=>field.append(option(title,n)));
     Object.assign(row,{type:'number',min:1,max:128,value:1+i*8});
     label.textContent='Строка';label.append(row);bar.append(field,label);$('widgets').append(bar);
     rows.push({field,row})
   }
   on('showClock',()=>{
     const existing=rows.find(r=>r.field.value==='0');
     if(existing)return warn('Часы уже добавлены');
     const available=rows.find(r=>r.field.value==='');
     if(!available)return warn('Освободите один блок');
     available.field.value='0'
   });
   $('shared').checked=read('shared',true)!==false;
   on('shared',()=>save('shared',checked('shared')),'change');
   on('message',()=>{
     if(!text())throw Error('Введите текст');
     if(F.missing(chars()).length)throw Error('Замените неизвестные символы');
     if(checked('shared')&&checked('personal'))throw Error('Личное сообщение на общей лампе запрещено');
     if(text().includes('{left}')&&!$('date').value)throw Error('Укажите дату');
     queue.push(text(),number('priority'),number('ttl'),number('loops'),checked('personal'))
   });
   on('flush',queue.clear);
   on('subset',()=>{
     if(!chars()||F.missing(chars()).length)throw Error('Проверьте строку и набор знаков');
     download('font.json',JSON.stringify({advance:6,width:5,rows:F.subset(chars())}))
   });
   function draw(rgb,state,dt){
     const {w,h}=geometry(),occupied=new Set(),parts=[],issues=new Set(),date=new Date();
     const optsClock={drift:checked('drift'),border:checked('border'),daylight:checked('daylight')};
     for(const {field,row} of rows){
       if(field.value==='')continue;
       const value=expand(tokens[field.value],state),y=+row.value-1;
       if(!Number.isInteger(y)||y<0||y>=h){issues.add('Область вне матрицы');continue}
       if(field.value==='0'){
         const bounds=F.digital(rgb,w,h,y,optsClock,date);
         if(!bounds){issues.add('Мало места для цифр');continue}
         for(let k=0;k<bounds.height;k++){
           if(occupied.has(bounds.y+k))issues.add('Блоки пересекаются');
           occupied.add(bounds.y+k)
         }
         parts.push(labels[0]+' '+value);continue
       }
       if(y+7>h){issues.add('Область вне матрицы');continue}
       if([...occupied].some(p=>p>=y&&p<y+7)){issues.add('Блоки пересекаются');continue}
       if(F.width(value)>w){issues.add('Значение шире экрана');continue}
       for(let k=0;k<7;k++)occupied.add(y+k);
       F.paint(rgb,w,h,value,y,w-F.width(value));
       parts.push(labels[field.value]+' '+value);
     }
     if(optsClock.border)F.seconds(rgb,w,h,date);
     const opts={shared:checked('shared'),pause:checked('pauseText'),date:$('date').value,
       speed:Math.max(1,Math.min(90,+$('speed').value||1))};
     const status=queue.draw(rgb,w,h,state,opts,dt);
     const unknown=F.missing(chars()),line=expand(text(),state);
     $('metrics').textContent=unknown.length?'Нет в шрифте · '+unknown.join(' '):
       F.width(line)+' пикс. · '+F.wrap(line,w).length+' строк · '+line;
     $('message').disabled=!!unknown.length;
     $('card').textContent=parts.join(' · ');$('overlap').textContent=[...issues].join(' · ');
     $('pending').textContent=status?'Сообщений · '+status:'Нет сообщений';
   }
   return {draw,personal:()=>queue.personal,active:()=>queue.length>0}
 }
 return {clips,dashboard}
})();
