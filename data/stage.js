'use strict';
(()=>{
 const $=id=>document.getElementById(id),checked=id=>$(id).checked;
 const {list,palettes,create}=StageFX;
 const tag=(name,text,cls='')=>{const el=document.createElement(name);el.textContent=text;el.className=cls;return el};
 const option=(text,key)=>{const el=tag('option',text);el.value=key;return el};
 let notice;
 function warn(msg){
   $('toast').textContent=msg;$('toast').hidden=false;clearTimeout(notice);
   notice=setTimeout(()=>$('toast').hidden=true,4000)
 }
 function safe(fn){return async e=>{try{await fn(e)}catch(error){warn(error.message)}}}
 function on(id,fn,event='click'){$(id).addEventListener(event,safe(fn))}
 function btn(name,fn){const b=tag('button',name);if(['↑','↓'].includes(name))b.setAttribute('aria-label',name==='↑'?'Сдвинуть сцену выше':'Сдвинуть сцену ниже');b.onclick=safe(fn);return b}
 function number(id){
   if(!$(id).value||!$(id).checkValidity())throw Error('Проверьте значение от '+$(id).min+' до '+$(id).max);
   return +$(id).value
 }
 function download(name,data){
   const a=document.createElement('a');a.download=name;
   a.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
   a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000);
 }
 function read(key,fallback){try{return JSON.parse(localStorage.getItem('stage.'+key))??fallback}catch{return fallback}}
 function save(key,value){
   try{localStorage.setItem('stage.'+key,JSON.stringify(value))}
   catch{warn('Не удалось сохранить в этом браузере')}
 }
 function paint(c,rgb,w,h,span){
   if(c.width!==w||c.height!==h){c.width=w;c.height=h}
   if(span){
     c.style.width=Math.min(span,span*w/h)+'%';
     c.style.aspectRatio=w+'/'+h;
     c.style.objectFit='contain'
   }
   const ctx=c.getContext('2d'),image=ctx.createImageData(w,h);
   for(let i=0,k=0;i<rgb.length;i+=3,k+=4){
     image.data[k]=rgb[i];image.data[k+1]=rgb[i+1];image.data[k+2]=rgb[i+2];image.data[k+3]=255
   }
   ctx.putImageData(image,0,0);
 }
 let id=5,w=16,h=16,engine=create(w,h),state={},audio,scenes,clips,info;
 let clock=0,paused=false,transmitting=false,stopping=false,sending,serial=0;
 let frame,prior,fade=1,geometryChanged=false,firstState=true;
 const room=()=>$('room').value;
 const cap=()=>Math.min(100,Math.max(1,Math.round(+$('cap').value)||1));
 const tempo=()=>checked('beat')&&state.mic&&state.bpm>29&&state.bpm<=240?state.bpm:Math.max(30,Math.min(240,+$('bpm').value||100));
 const caption=d=>String(read('name.'+d.id,'')||d.title).slice(0,36);
 const favorites=()=>read('stars.'+room(),[]);
 const geometry=()=>({w,h});
 const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
 $('animate').checked=!reduced;
 for(const name of Object.keys(palettes))$('palette').append(option(name,name));
 $('palette').value=list[id].palette;
 let compare=null,mini=[],history=read('recent',[]),counts=read('counts',{}),seen=read('seen',[]);
 const added=list.filter(d=>seen.length&&!seen.includes(d.id)).map(d=>d.id);
 save('seen',list.map(d=>d.id));
 function available(d){
   if(w<d.w||h<d.h)return 'Минимум '+d.w+' × '+d.h;
   if(d.input==='rh'&&!Number.isFinite(state.rh))return 'Нужен датчик влажности';
   if(['mic','bass','dual'].includes(d.input)&&(!state.mic||!state.bands))return 'Нужен микрофон I2S';
   if(d.input==='dual'&&!audio)return 'Включите второй микрофон';
   return ''
 }
 function settings(){
   const rate=+$('rate').value;
   return {id,title:caption(list[id]),palette:$('palette').value,level:+$('level').value,rate,tilt:+$('tilt').value,
     min:rate,max:rate,weight:1,seconds:20}
 }
 const methods=['Мерцание от энергии басов','Стекание капель','Гребни песчаных волн','Рост ледяных узоров','Движение по орбитам','Параллакс горных склонов','Кольцевые волны от касания','Кривые Безье','Лунные фазы и отражения','Импульсы по BPM','Клеточный рост','Круговая шкала времени','История 16 полос частот','Плотность по влажности','Диаграмма Вороного','Интерференция двух волн','Поиск пути в ширину','Смешение двух аудиовходов','Падение зёрен с наклоном','Геометрия по дате'];
 const pulse=StageScenes.onsets();
 let cost=0;
 function sync(){
   const d=list[id],favorite=favorites().includes(id);
   $('title').textContent=caption(d);
   $('star').textContent=favorite?'★':'☆';
   $('star').setAttribute('aria-pressed',String(favorite));
   $('star').setAttribute('aria-label',favorite?'Убрать из избранного':'Добавить в избранное');
   $('caption').value=read('name.'+d.id,'');
   $('origin').textContent=d.title+' · '+d.aliases+' · '+methods[id]+'. Авторы — разработчики FireLamp Pro. Генератор stage-fx.js № '+id+' · '+d.category+' · от '+d.w+' × '+d.h+' пикс.';
   $('size').textContent=w+' × '+h;
   document.querySelectorAll('#tiles button').forEach(tile=>tile.setAttribute('aria-pressed',String(+tile.dataset.id===id)));
   sliders();status()
 }
 function sliders(){
   for(const input of document.querySelectorAll('.meters input')){
     input.nextElementSibling.value=input.value+(input.id==='tilt'?'°':'%')
   }
 }
 function apply(item){
   if(item.id!==id){compare=null;$('pair').hidden=$('recover').disabled=true}
   prior=paused?null:frame?.slice();fade=paused?1:0;
   id=item.id;cost=0;
   for(const key of ['palette','level','rate','tilt'])$(key).value=item[key];
   clock=0;engine=create(w,h);if(paused)frame=null;sync();
   if(transmitting&&available(list[id])){stopLive();warn('Нет источника для сцены. Передача остановлена')}
 }
 function choose(d){
   scenes.manualChange();
   apply({...settings(),id:d.id,palette:d.palette});
   history=[id,...history.filter(i=>i!==id)].slice(0,10);save('recent',history);
   counts[id]=(counts[id]||0)+1;save('counts',counts);
   if(checked('popular')||$('category').value==='Недавние')catalog()
 }
 function catalog(){
   const query=$('search').value.toLowerCase().trim(),cat=$('category').value;
   const choices=list.filter(d=>
     (!query||[d.title,d.aliases,caption(d)].some(s=>s.toLowerCase().includes(query)))&&
     (!checked('can')||!available(d))&&
     (!cat||cat===d.category||cat==='Лента 1×N'&&d.w===1||cat==='Избранное'&&favorites().includes(d.id)||cat==='Недавние'&&history.includes(d.id)));
   if(cat==='Недавние')choices.sort((a,b)=>history.indexOf(a.id)-history.indexOf(b.id));
   else if(checked('popular'))choices.sort((a,b)=>(counts[b.id]||0)-(counts[a.id]||0));
   $('count').textContent=choices.length+' / '+list.length;
   const root=$('tiles');root.replaceChildren();mini=[];
   if(!choices.length)root.append(tag('small','Ничего не найдено. Измените фильтр.'));
   for(const d of choices){
     const tile=btn('',()=>choose(d)),c=document.createElement('canvas'),reason=available(d);
     tile.className='tile';tile.dataset.id=d.id;
     tile.setAttribute('aria-pressed',String(d.id===id));
     tile.append(c,tag('span',caption(d)),tag('small',reason||d.category,reason?'warn':''));
     if(d.flash)tile.append(tag('em','Вспышки','warn'));
     else if(added.includes(d.id))tile.append(tag('em','Новое'));
     const sim=create(16,8);
     for(let i=0;i<6;i++)sim.draw(d.id,d.palette,i*.2);
     paint(c,sim.draw(d.id,d.palette,1.2),16,8);
     if(!d.flash)mini.push({c,sim,d});
     root.append(tile)
   }
 }
 function compareFrame(){
   if(!compare||!$('pair').offsetWidth)return;
   for(const side of ['a','b']){
     const item=side==='a'?compare.item:settings();
     const px=compare[side].draw(item.id,item.palette,compare.time*item.rate/100,state,item);
     for(let i=0;i<px.length;i++)px[i]*=Math.min(cap(),item.level)/100;
     paint($(side),px,w,h,46)
   }
 }
 on('compare',()=>{
   compare={item:settings(),a:create(w,h),b:create(w,h),time:0};
   $('pair').hidden=$('recover').disabled=false
 });
 on('recover',()=>{if(compare)apply(compare.item)});
 on('rename',()=>{save('name.'+id,$('caption').value.trim());sync();catalog()});
 on('star',()=>{
   const prev=favorites();save('stars.'+room(),prev.includes(id)?prev.filter(i=>id!==i):prev.concat(id));
   sync();catalog()
 });
 on('search',catalog,'input');
 for(const key of ['category','can','popular'])on(key,catalog,'change');
 on('share',()=>{
   const item=settings();delete item.title;
   $('link').value='#stage='+encodeURIComponent(JSON.stringify(item));$('link').select()
 });
 function accept(){
   const value=$('link').value.trim();
   if(value.length>512||!value.startsWith('#stage='))throw Error('Нужен код #stage=');
   const raw=JSON.parse(decodeURIComponent(value.slice(7)));
   const item=StageScenes.validate({...raw,title:'Просмотр'});
   stopLive();scenes.manualChange();apply(item)
 }
 on('accept',accept);
 on('pause',()=>{paused=!paused;$('pause').textContent=paused?'Продолжить':'Пауза'});
 for(const reset of document.querySelectorAll('[data-reset]'))reset.onclick=()=>{
   const input=$(reset.dataset.reset);input.value=input.defaultValue;sliders()
 };
 for(const key of ['level','rate','tilt'])on(key,sliders,'input');
 for(const b of document.querySelectorAll('[data-page]'))b.onclick=()=>{
   for(const other of document.querySelectorAll('[data-page]')){
     other.setAttribute('aria-pressed',String(b===other));$(other.dataset.page).hidden=b!==other
   }
 };
 function resize(width,height){
   if(!Number.isInteger(width)||!Number.isInteger(height)||Math.max(width,height)>128||Math.min(width,height)<1)throw Error('Размеры от 1 до 128');
   if(width!==w||height!==h){
     if(!clips.resize())return;
     stopLive();w=width;h=height;engine=create(w,h);prior=frame=compare=null;
     $('pair').hidden=$('recover').disabled=true;
     catalog();sync();scenes.refresh();clips.describe()
   }
   $('w').value=w;$('h').value=h;
 }
 on('geometry',()=>{resize(number('w'),number('h'));geometryChanged=true});
 on('native',()=>{if(!state.width)throw Error('Нет связи с лампой');resize(state.width,state.height);geometryChanged=true});
 function loadCap(){ $('cap').value=read('cap.'+room(),room()==='Спальня'?30:80) }
 loadCap();
 on('cap',()=>{save('cap.'+room(),number('cap'))},'change');
 let intro=0;
 on('room',()=>{loadCap();if(checked('intro'))intro=2;sync();catalog()},'change');
 on('screen',e=>{
   if(e.key===' '||e.key==='Enter'){e.preventDefault();engine.tap()}
 },'keydown');
 on('screen',e=>{
   const box=$('screen').getBoundingClientRect();
   engine.tap((e.clientX-box.left)/box.width,(e.clientY-box.top)/box.height);
 });
 $('screen').addEventListener('wheel',e=>{
   if(id===18){e.preventDefault();$('tilt').value=+$('tilt').value+Math.sign(e.deltaY)*6;sliders()}
 },{passive:false});
 function micOff(){
   if(audio){
     audio.stream.getTracks().forEach(t=>t.stop());audio.ctx.close();audio=null;
     $('mic').textContent='Включить второй микрофон';catalog()
   }
 }
 on('mic',async()=>{
   if(audio){micOff();return}
   if(!navigator.mediaDevices?.getUserMedia)throw Error('Для второго входа нужен HTTPS или localhost');
   $('mic').disabled=true;
   let stream,ctx;
   try{
     stream=await navigator.mediaDevices.getUserMedia({audio:true});
     if(document.hidden){stream.getTracks().forEach(t=>t.stop());return}
     ctx=new AudioContext();
     const analyser=ctx.createAnalyser();analyser.fftSize=256;
     ctx.createMediaStreamSource(stream).connect(analyser);
     audio={stream,ctx,analyser,samples:new Uint8Array(analyser.frequencyBinCount)};
     stream.getAudioTracks()[0].onended=micOff;
     $('mic').textContent='Отключить второй микрофон';catalog()
   }catch(e){stream?.getTracks().forEach(t=>t.stop());ctx?.close();throw e}
   finally{$('mic').disabled=false}
 });
 function blocked(){
   if(!state.lab||!state.studio)return 'Локальный просмотр · нужен FireLamp Pro для передачи';
   if(w>32||h>32)return 'Для передачи уменьшите размер до 32 × 32';
   if(!state.pwr)return 'Включите лампу';
   if(state.stream||state.rising||state.playlist||state.source==='studio'||(!transmitting&&state.source==='live'))return 'Завершите другой поток, рисунок, рассвет или очередь';
   return available(list[id])
 }
 function status(){
   const reason=blocked();
   $('device').textContent=[state.profile||'Без подключения',state.width?state.width+' × '+state.height:''].filter(Boolean).join(' · ');
   $('status').textContent=transmitting?'Передача · оставьте вкладку открытой':reason||'Предпросмотр · лампа готова';
   $('transfer').textContent=transmitting?'Остановить передачу':'На лампу';
   $('transfer').disabled=stopping||(!transmitting&&!!reason);
   $('transfer').classList.toggle('live',transmitting);
   const issue=available(list[id]);
   $('warning').textContent=[list[id].flash?'Возможны частые вспышки':'',issue?'Демо · '+issue:''].filter(Boolean).join(' · ');
   $('devicePrivacy').hidden=typeof state.sharedLamp!=='boolean';
   $('devicePrivacy').textContent=state.sharedLamp?'На лампе личное запрещено · разрешить':'На лампе личное разрешено · запретить';
   $('load').textContent=['Кадр RGB '+(3*w*h)+' Б','до '+(6*(w*h*6+86))+' Б/с JSON',
     cost?'Браузер '+cost.toFixed(2)+' мс/кадр':'',
     state.frameSamples?'Плата № '+(state.frameEffect??state.effect)+' · P95 '+(state.frameP95Us/1000).toFixed(2)+' мс':'',
     state.fps?'Лампа '+state.fps+' кадр/с':'',state.heap_block?'Свободный блок '+state.heap_block+' Б':''].filter(Boolean).join(' · ')
 }
 async function req(url,data){
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),2400);
   try{
     const r=await fetch(url,{cache:'no-store',signal:ctrl.signal,...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
     if(!r.ok)throw Error('Ответ лампы HTTP '+r.status);
     return data?null:await r.json()
   }finally{clearTimeout(timer)}
 }
 async function stopLive(){
   if(!transmitting)return;
   transmitting=false;stopping=true;serial++;status();
   try{
     if(sending)await sending.catch(()=>{});
     await req('/studio',{op:'release'});
     if(state.source==='live')state.source='effect';
   }catch{warn('Нет подтверждения остановки, действует тайм-аут лампы')}
   finally{stopping=false;status()}
 }
 on('devicePrivacy',async()=>{
   const shared=!state.sharedLamp;
   if(!shared&&!confirm('Разрешить личные сообщения со всех подключённых пультов?'))return;
   await req('/studio',{op:'privacy',shared});state.sharedLamp=shared;status();
 });
 on('transfer',()=>{
   if(transmitting)return stopLive();
   const reason=blocked();if(reason)throw Error(reason);
   transmitting=true;serial++;status()
 });
 const hex=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,'0'));
 function send(rgb){
   if(!transmitting||sending||document.hidden)return;
   if(blocked()){stopLive();return}
   const token=serial;
   let value='';for(const b of rgb)value+=hex[b];
   const personal=info.personal();
   if(personal&&(state.sharedLamp!==false||!state.liveBlend)){stopLive();warn('Личное запрещено на лампе или прошивка не поддерживает защиту');return}
   const extra=state.liveBlend?{blendMs:$('blend').selectedIndex===0?150:0,personal}:{};
   const request=req('/studio',{op:'live',w,h,rgb:value,...extra});sending=request;
   request.catch(e=>{if(token===serial){stopLive();warn('Передача прервана · '+e.message)}}).finally(()=>{sending=null});
 }
 let previousAvailability='';
 async function poll(){
   if(document.hidden){setTimeout(poll,1200);return}
   try{
     const s=await req('/state');
     if(!Array.isArray(s.bands)||s.bands.length<16||s.bands.some(v=>!Number.isFinite(v)||v<0||v>255))delete s.bands;
     state=s;
     if(!audio&&s.mic)pulse.push(s.bands?.[1]??s.peak,performance.now());
     if(firstState&&!geometryChanged&&s.width&&s.height&&s.width<=128&&s.height<=128){
       firstState=false;
       try{resize(s.width,s.height)}catch(e){warn(e.message)}
     }
   }catch{state={}}
   const key=list.map(available).join(';');
   if(key!==previousAvailability){catalog();previousAvailability=key}
   if(transmitting&&blocked())stopLive();
   status();
   setTimeout(poll,state.mic&&checked('beat')&&!audio?220:state.mic&&list[id].input?450:2000)
 }
 let lastGear;
 async function gear(){
   const active=(id===6||id===18)&&!document.hidden&&state.lab;
   if(active)try{
     const g=await req('/api/gear?input=1');
     if(lastGear){
       if(g.clickMs&&g.clickMs!==lastGear.clickMs)engine.tap();
       if(id===18&&g.encoderMs&&g.encoderMs!==lastGear.encoderMs&&Number.isFinite(g.encoderStep)){
         $('tilt').value=+$('tilt').value+6*g.encoderStep;sliders()
       }
     }
     lastGear=g
   }catch{lastGear=null}
   else lastGear=null;
   setTimeout(gear,active?280:950)
 }
 // Optional USB PIR. Parse only complete PIR 0/1 lines and never write to a port.
 let pir;
 async function detachPir(){
   const reader=pir;pir=null;
   if(reader)await reader.cancel().catch(()=>{});
 }
 on('connectPir',async()=>{
   if(pir)return detachPir();
   if(!navigator.serial)throw Error('Нужен браузер с Web Serial в HTTPS или localhost');
   const port=await navigator.serial.requestPort();
   await port.open({baudRate:9600});
   const reader=pir=port.readable.getReader(),decoder=new TextDecoder();
   let previous=null,input='';
   $('connectPir').textContent='Отключить датчик';
   $('pirState').textContent='Ожидание данных';
   try{
     while(reader===pir&&!document.hidden){
       const {done,value}=await reader.read();if(done||reader!==pir)break;
       input+=decoder.decode(value,{stream:true});
       const lines=input.split('\n');input=lines.pop();
       if(input.length>64)input='';
       for(const line of lines){
         if(!/^PIR [01]$/.test(line.trim()))continue;
         const active=line.trim()==='PIR 1';
         if(previous===false&&active&&checked('intro'))intro=2;
         previous=active;
         $('pirState').textContent=active?'Движение':'Ожидание входа';
       }
     }
   }finally{
     if(reader===pir)pir=null;
     reader.releaseLock();await port.close().catch(()=>{});
     $('connectPir').textContent='Выбрать датчик';$('pirState').textContent='';
   }
 });
 document.addEventListener('visibilitychange',()=>{if(document.hidden)detachPir()});
 window.addEventListener('pagehide',detachPir);
 const helpers={$,on,tag,warn,checked,read,save,download,number,option,btn,geometry,apply,available,settings,cap,tempo,stopLive,listen:()=>audio||state.mic,onBeat:()=>pulse.recent(performance.now())};
 clips=StageEditor.clips(helpers);info=StageEditor.dashboard(helpers);scenes=StageScenes.init(helpers);
 if(location.hash.startsWith('#stage=')){$('link').value=location.hash;safe(accept)()}
 catalog();sync();
 let last=0,sentAt=0,thumbAt=0;
 function render(now){
   requestAnimationFrame(render);
   if(document.hidden||now-last<40)return;
   const dt=last?Math.min(.25,(now-last)/1000):0;last=now;
   const elapsed=paused||info.active()?0:dt;
   scenes.tick(elapsed);
   const item=settings();clock+=elapsed*item.rate/100;
   if(audio){
     audio.analyser.getByteFrequencyData(audio.samples);
     pulse.push(Math.max(audio.samples[0],audio.samples[1]),performance.now());
     state.other=Math.min(1,audio.samples.reduce((a,b)=>a+b,0)/(audio.samples.length*70))
   }else delete state.other;
   const drawStart=performance.now();
   const target=paused&&frame?frame.slice():engine.draw(id,item.palette,clock,state,{tilt:item.tilt,bpm:tempo()}).slice();
   if(!paused)cost=.9*cost+.1*(performance.now()-drawStart);
   if(!paused)clips.draw(target,elapsed);
   if(intro>0&&!paused){
     intro-=elapsed;
     const x=Math.floor(w*(1-intro/2));
     for(let j=0;j<w*h;j++)if(j%w===x)target.set([110,244,188],j*3)
   }
   fade+=elapsed/.7;
   if(!paused)StageScenes.mix(prior,target,fade,$('blend').selectedIndex);
   if(fade>=1)prior=null;
   frame=target.slice();
   info.draw(target,state,dt);
   const intensity=Math.min(cap(),item.level)/100;
   for(let i=0;i<target.length;i++)target[i]*=intensity;
   paint($('screen'),target,w,h,100);
   if(now-sentAt>=167){sentAt=now;send(target)}
   if(compare){compare.time+=elapsed;compareFrame()}
   if(checked('animate')&&!$('catalog').hidden&&!paused&&now-thumbAt>320){
     thumbAt=now;
     for(const tile of mini)paint(tile.c,tile.sim.draw(tile.d.id,tile.d.palette,now/1000),16,8);
   }
 }
 document.addEventListener('visibilitychange',()=>{
   if(document.hidden){micOff();stopLive()}
   last=0;
 });
 window.addEventListener('pagehide',()=>{
   micOff();
   if(transmitting||stopping){
     transmitting=false;serial++;
     navigator.sendBeacon?.('/studio',new Blob(['{"op":"release"}'],{type:'application/json'}))
   }
 });
 if(location.protocol!=='file:'){poll();gear()}
 requestAnimationFrame(render)
})();
