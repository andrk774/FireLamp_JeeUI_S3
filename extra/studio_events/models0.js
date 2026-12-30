(()=>{
const off='пусто';
const fields=(a,n)=>need(a.length===n,'Неверное количество значений.');
const bit=s=>int(s,0,1);
const last=list=>list[list.length-1];
const tick=a=>a.length===1&&a[0]==='ждать';
const result=(raw,note)=>({raw:String(raw),note});
const trace=list=>list.slice(-5).join(' · ');
function date(s){
 const ms=Date.parse(s+'T00:00:00Z');
 need(/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===s,'Проверьте дату.');
 return ms;
}
function register(id,hint,example,run,checks){define(id,{hint,example,run,checks})}

register(5,'Угол колбы 0–180°. Горизонталь 90°, зоны срабатывания до 65° и от 115°. Одна песчинка за 200 мс.',
 '0 0\n100 116\n130 114\n150 117\n3200 179\n12900 180',events=>{
 let orientation,cycles=0,top=64,anchor=events[0].t;
 for(const {a,t} of events){
  fields(a,1);
  const angle=num(a[0],0,180);
  if(cycles){
   const moved=Math.floor((t-anchor)/200);
   top=clamp(top+(orientation?-moved:moved),0,64);anchor+=200*moved;
  }
  const next=angle>=115?1:angle<=65?0:orientation;
  if(next===undefined||next===orientation)continue;
  if(orientation===undefined)top=next?0:64;
  else cycles++;
  orientation=next;anchor=t;
 }
 // Chamber A is the bottom matrix. Seek to the exact grain count
 // even on a partial turn back, without changing the exported movie format.
 const moved=orientation?64-top:top;
 return {...result(orientation??0,'Переворотов '+cycles+'. В камерах '+top+' + '+(64-top)+' = 64 песчинки.'),
   frame:Math.ceil(moved*127/64)};
},[['0 0\n10 115\n20 114\n210 116',r=>r.raw==='1'&&r.note.includes('Переворотов 1')&&r.note.includes('63 + 1')],
 ['0 180\n100 0\n12900 0',r=>r.raw==='0'&&r.note.includes('64 + 0')],['0 181',null]]);

register(6,'Два контакта, 1 — тапочек на месте. Уберите оба, чтобы на 8 с включить дорожку. Для повтора верните пару.',
 '0 1 1\n300 0 1\n800 0 0\n2700 0 0',events=>{
 let armed=false,end=0,count=0;
 for(const {a,t} of events){
  fields(a,2);
  const [left,right]=a.map(bit);
  if(left&&right)armed=true;
  if(!left&&!right&&armed){count++;armed=false;end=t+8000}
 }
 const left=Math.max(0,end-last(events).t);
 return result(left?'0 0':'1 1','Запусков '+count+'. До выключения '+left+' мс.');
},[['0 1 1\n50 1 0\n120 0 0\n600 0 0',r=>r.raw==='0 0'&&r.note.includes('Запусков 1')],
 ['0 1 1\n120 0 0\n8120 0 0',r=>r.raw==='1 1'],['0 0 2',null]]);

register(9,'Длительность 1–1800 с, два контакта (1 — кружка на полке), номер кольца 1 или 2. Возврат сбрасывает только своё кольцо.',
 '0 180 1 1 1\n500 180 0 1 1\n12000 180 0 0 2\n45000 180 1 0 2',events=>{
 const starts=[null,null];let total,selected;
 for(const {a,t} of events){
  fields(a,4);
  const duration=int(a[0],1,1800);
  need(!total||duration===total,'Задайте одну длительность для всего опыта.');
  total=duration;selected=int(a[3],1,2)-1;
  for(let i=0;i<2;i++){
   if(bit(a[i+1]))starts[i]=null;
   else if(starts[i]===null)starts[i]=t;
  }
 }
 const elapsed=starts.map(t=>t===null?null:Math.min(total,Math.floor((last(events).t-t)/1000)));
 return result(elapsed[selected]===null?off:total+' '+elapsed[selected],
  elapsed.map((n,i)=>'Кружка '+(i+1)+' — '+(n===null?'на месте':(total-n)+' с до конца')).join(' · '));
},[['0 10 0 1 1\n500 10 0 0 2\n2500 10 1 0 2',r=>r.raw==='10 2'],
 ['0 10 0 0 1\n10 10 1 0 1',r=>r.raw===off],['0 0 1 1 1',null]]);

register(20,'Сообщение телефона — прогноз, целые °C, вероятность осадков в %, срок действия в секундах. Команда «ждать» проверяет свежесть.',
 '0 прогноз 4 70 600\n100000 ждать',events=>{
 let raw,end;
 for(const {a,t} of events){
  if(tick(a))continue;
  fields(a,4);need(a[0]==='прогноз','Ожидается прогноз или ожидание.');
  raw=int(a[1],-60,60)+' '+int(a[2],0,100);end=t+1000*int(a[3],1,86400);
 }
 if(!raw||end<=last(events).t)return result(off,raw?'Нет свежих данных. Прогноз устарел.':'Нет данных от телефона.');
 return result(raw,'Прогноз действует ещё '+Math.ceil((end-last(events).t)/1000)+' с.');
},[['0 прогноз 0 60 1\n999 ждать',r=>r.raw==='0 60'],['0 прогноз 4 70 1\n1000 ждать',r=>r.raw===off],
 ['0 ждать',r=>r.raw===off],['0 прогноз 0 101 5',null]]);

register(21,'Угол крена от −45° до 45°. Сглаживание с постоянной времени 220 мс. В пределах ±3° поднос считается ровным.',
 '0 0\n25 8\n60 -8\n100 7\n130 -7\n480 -11',events=>{
 let filtered,then=0;
 for(const {t,a} of events){
  fields(a,1);
  const x=num(a[0],-45,45);
  filtered=filtered===undefined?x:filtered+(x-filtered)*(-Math.expm1(-(t-then)/220));then=t;
 }
 const raw=Math.abs(filtered)<=3?0:Math.round(filtered);
 return result(raw,'Средний крен '+filtered.toFixed(1)+'°. '+(raw>0?'Ниже правая сторона.':raw<0?'Ниже левая сторона.':'Поднос ровно.'));
},[['0 0\n10 45\n20 -45',r=>r.raw==='0'],['0 15\n2000 -15',r=>r.raw==='-15'],['0 4',r=>r.raw==='4'],['0 46',null]]);

register(24,'Чёрный и белый эталоны, затем карточки. Три отсчёта RGB от 0 до 4095. «нет» означает пустой слот.',
 '0 чёрный 20 30 40\n500 белый 820 830 840\n800 карта 420 30 840\n1100 карта 220 630 440',events=>{
 let lo,hi,raw=off;const colors=[];
 for(const {a} of events){
  if(a[0]==='нет'){fields(a,1);raw=off;continue}
  fields(a,4);
  const rgb=a.slice(1).map(v=>num(v,0,4095));
  if(a[0]==='чёрный'||a[0]==='черный'){lo=rgb;hi=null;raw=off;continue}
  if(a[0]==='белый'){
   need(lo&&rgb.every((x,i)=>x>lo[i]),'Нужен чёрный эталон ниже белого по всем каналам.');
   hi=rgb;raw=off;continue;
  }
  need(a[0]==='карта'&&hi,'Сначала откалибруйте чёрный и белый.');
  const c=rgb.map((x,i)=>Math.round(255*clamp((x-lo[i])/(hi[i]-lo[i]),0,1)));
  raw=c.join(' ');colors.push(c.map(x=>255-x).join('/'));
 }
 return result(raw,(raw===off?'Слот пуст. ':'')+(colors.length?'Дополнительные RGB по порядку — '+trace(colors):'Карточек нет.'));
},[['0 черный 1 1 1\n1 белый 3 3 3\n2 карта 3 2 1',r=>r.raw==='255 128 0'&&r.note.includes('0/127/255')],
 ['0 нет',r=>r.raw===off],['0 чёрный 0 0 9\n1 белый 5 5 9',null]]);

register(28,'Курс флюгера 0–359°. При переходе через север учитывается кратчайший поворот.',
 '0 347\n200 359\n300 1\n500 8',events=>{
 let prev,arc=0;const deltas=[];
 for(const {a} of events){
  fields(a,1);const angle=int(a[0],0,359);
  if(prev!==undefined){
   const change=(angle-prev+540)%360-180;
   deltas.push((change>0?'+':'')+change+'°');arc+=Math.abs(change);
  }
  prev=angle;
 }
 return result(prev,'Пройдено '+arc+'°. '+trace(deltas));
},[['0 359\n20 1',r=>r.raw==='1'&&r.note.includes('+2°')],['0 1\n20 359',r=>r.note.includes('-2°')],['0 360',null]]);

register(33,'Дата ГГГГ-ММ-ДД, час 0–23 и новые импульсы по 0,2 мм. «старт» перезапускает модуль, «нет 2» — два импульса без времени.',
 '0 2026-12-30 23 12\n200 старт\n400 2026-12-30 23 2\n600 2026-12-31 0 4\n800 нет 1\n1000 2026-12-31 1 3',events=>{
 const archive=new Map();let active=null,lost=0,restarts=0;
 for(const {a} of events){
  if(a[0]==='старт'){fields(a,1);active=null;restarts++;continue}
  if(a[0]==='нет'){fields(a,2);lost+=int(a[1],0,65535);active=null;continue}
  fields(a,3);date(a[0]);active=a[0];
  const hour=int(a[1],0,23),bucket=archive.get(active)||Array(24).fill(0);
  bucket[hour]+=int(a[2],0,65535);archive.set(active,bucket);
 }
 const status='Без времени '+lost+'. Перезапусков '+restarts+'.';
 if(!active)return result(off,'Нет точного времени. '+status);
 const hours=archive.get(active),sum=hours.reduce((s,v)=>s+v,0);
 need(sum<=65535,'Суточный счётчик переполнен.');
 return result('20 '+sum,active+' · '+(sum/5).toFixed(1)+' мм. '+hours.map((v,i)=>v?i+' ч — '+(v/5).toFixed(1):'').filter(Boolean).join(' · ')+' '+status);
},[['0 2026-11-30 23 7\n9 старт\n20 2026-11-30 23 1',r=>r.raw==='20 8'],
 ['0 2026-11-30 23 7\n10 2026-12-01 0 1',r=>r.raw==='20 1'],['0 нет 3',r=>r.raw===off],['0 2025-02-29 1 1',null]]);

register(37,'Температура от −60 до 50 °C. Новый луч через каждые 5° от нуля. Для выключения требуется потепление более чем на 0,3° выше порога.',
 '0 -4.8\n100 -5\n200 -4.9\n300 -5.1\n400 -4.9',events=>{
 let count=0,temp;
 for(const {a} of events){
  fields(a,1);temp=num(a[0],-60,50);
  while(count<6&&temp<=-5*count)count++;
  while(count&&temp>-5*(count-1)+.3)count--;
 }
 return result(count?-5*(count-1):1,temp+' °C. Горит лучей — '+count+'.');
},[['0 -5\n1 -4.9',r=>r.raw==='-5'],['0 -5\n1 -4.6',r=>r.raw==='0'],
 ['0 -60',r=>r.raw==='-25'],['0 51',null]]);

register(41,'Давление в гПа. «нет» отмечает пропуск. Точка три часа назад вычисляется между соседними измерениями при разрыве не более часа.',
 '0 1000\n1800000 нет\n3600000 1004\n12600000 1009',events=>{
 const points=new Map(),end=last(events).t,from=end-10800000;
 for(const {t,a} of events){
  fields(a,1);if(a[0]!=='нет')points.set(t,int(a[0],300,1100));
 }
 const xs=[...points.keys()],left=last(xs.filter(t=>t<=from)),right=xs.find(t=>t>=from);
 if(!points.has(end)||left===undefined||right===undefined||right-left>3600000)
  return result(off,'Недостаточно истории за 3 часа или нет текущего замера.');
 const before=left===right?points.get(left):points.get(left)+(points.get(right)-points.get(left))*(from-left)/(right-left);
 const after=points.get(end);
 return result(before+' '+after,'Изменение за 3 часа — '+(after-before).toFixed(1)+' гПа. '+(left===right?'Прямой замер.':'Начало интерполировано.'));
},[['0 1000\n10800000 1001',r=>r.raw==='1000 1001'],['0 1010\n900 нет\n1000 1012\n10800500 1014',r=>r.raw==='1011 1014'],
 ['0 980\n100 981',r=>r.raw===off],['0 1101',null]]);

register(49,'Температура воздуха 1–50 °C, влажность 1–100 %, стекло 0–50 °C. «нет» отмечает обрыв датчика.',
 '0 20 50 10\n500 нет\n850 21 60 12',events=>{
 let raw=off,note;
 for(const {a} of events){
  if(a[0]==='нет'){fields(a,1);raw=off;note='Нет сигнала датчика. Расчёт остановлен.';continue}
  fields(a,3);const air=int(a[0],1,50),h=int(a[1],1,100),glass=int(a[2],0,50);
  const x=Math.log(h/100)+17.62*air/(243.12+air),dew=243.12*x/(17.62-x);
  raw=[air,h,glass].join(' ');note='Точка росы '+dew.toFixed(2)+' °C. '+(glass<=dew?'Возможен конденсат.':'Стекло теплее точки росы.');
 }
 return result(raw,note);
},[['0 20 50 10',r=>r.note.includes('9.26')],['0 23 100 18',r=>r.note.includes('23.00')],['0 20 80 1\n2 нет',r=>r.raw===off],['0 20 0 1',null]]);

register(51,'«текст Удачи!» меняет сообщение до 24 знаков. Крышка закрыта при 0, открыта при 1. Текст можно передать вместе с 1.',
 '0 текст С днём рождения!\n100 1\n2000 0\n2500 1\n4000 текст Счастья!',events=>{
 let open=0,text='',count=0;
 for(const {a} of events){
  if(a[0]==='текст'||a.length>1){
   need(a[0]==='текст'||a[0]==='1','Сначала укажите состояние крышки.');
   const msg=a.slice(1).join(' ');
   need(msg&&msg.length<=24,'Сообщение должно содержать от 1 до 24 знаков.');
   if(open&&text!==msg)count++;
   text=msg;
   if(a[0]==='текст')continue;
  }
  const next=bit(a[0]);
  if(next&&!open){need(text,'Задайте сообщение.');count++}
  open=next;
 }
 return result(open?'1 '+text:'0','Показов '+count+'. Крышка '+(open?'открыта.':'закрыта.'));
},[['0 1 Привет\n10 0\n20 1',r=>r.raw==='1 Привет'&&r.note.includes('Показов 2')],
 ['0 1 Мира\n1 текст Тепла',r=>r.raw==='1 Тепла'],['0 1',null]]);

register(52,'«год 2026 5» выбирает календарь и день от 1 до 24. «открыть 4» отмечает ячейку, «старт» читает сохранённое состояние.',
 '0 год 2026 5\n50 открыть 1\n100 открыть 2\n200 старт\n300 год 2026 6',events=>{
 let state=null,saved='',restores=0;
 for(const {a} of events){
  if(a[0]==='год'){
   fields(a,3);
   const year=int(a[1],1,9999),day=int(a[2],1,24);
   if(!state||year!==state.year)state={year,opened:[]};
   state.day=day;
  }else if(a[0]==='старт'){
   fields(a,1);need(saved,'Сначала выберите календарь.');state=JSON.parse(saved);restores++;
  }else{
   fields(a,2);need(a[0]==='открыть'&&state,'Сначала выберите календарь.');
   const cell=int(a[1],1,24);
   if(!state.opened.includes(cell))state.opened.push(cell);
  }
  saved=JSON.stringify(state);
 }
 return result([state.day,...state.opened].join(' '),'Календарь '+state.year+'. Открыто '+state.opened.length+'. Восстановлений '+restores+'.');
},[['0 год 2025 1\n9 открыть 1\n90 старт',r=>r.raw==='1 1'],
 ['0 год 2025 1\n1 открыть 1\n9 год 2026 1',r=>r.raw==='1'],['0 старт',null]]);

register(54,'Возраст 1–99 и уровень шума 0–100. Для выдоха нужен уровень от 55 хотя бы 350 мс подряд с шагом до 200 мс.',
 '0 35 5\n90 35 98\n130 35 4\n500 35 70\n650 35 68\n800 35 65\n900 35 67',events=>{
 let age,previous,start=null,shown=null;
 for(const {a,t} of events){
  fields(a,2);const years=int(a[0],1,99),level=num(a[1],0,100);
  need(!age||age===years,'Возраст меняется только перед зажиганием.');
  age=years;
  if(level<55)start=null;
  else{
   if(start===null||t-previous>200)start=t;
   if(t-start>=350&&shown===null)shown=t;
  }
  previous=t;
 }
 return result(age+' '+Number(shown!==null),shown===null?'Пламя горит. Длительного выдоха нет.':'Показ возраста один раз на '+shown+' мс.');
},[['0 7 90\n80 7 5',r=>r.raw==='7 0'],['0 7 60\n150 7 60\n350 7 70\n410 7 60',r=>r.raw==='7 1'&&r.note.includes('350 мс')],
 ['0 7 90\n850 7 90',r=>r.raw==='7 0'],['0 0 10',null]]);

const code=s=>{need(/^[a-zA-Z0-9_-]{1,32}$/.test(s),'Код из 1–32 латинских букв, цифр, дефисов и подчёркиваний.');return s};
register(55,'«цвет A1 D67532» связывает код страницы с цветом RRGGBB. «лист A1» считывает метку. «нет» убирает подсветку.',
 '0 цвет P1 D67532\n20 цвет P2 3672E0\n100 лист P1\n250 нет\n500 лист P2',events=>{
 const pages=new Map();let tag=null;
 for(const {a} of events){
  if(a[0]==='нет'){fields(a,1);tag=null;continue}
  if(a[0]==='цвет'){
   fields(a,3);need(/^[a-fA-F0-9]{6}$/.test(a[2]),'Ожидается цвет RRGGBB.');
   pages.set(code(a[1]),a[2].toUpperCase());
  }else{
   fields(a,2);need(a[0]==='лист','Ожидается код страницы.');
   tag=code(a[1]);
  }
 }
 if(!pages.has(tag))return result(off,tag?'Неизвестный код. Подсветка погашена.':'Нет метки. Подсветка погашена.');
 return result([Array.from(pages.keys()).indexOf(tag)+1,...pages.values()].join(' '),'Страница '+tag+' · #'+pages.get(tag));
},[['0 цвет X 00ff11\n1 лист X',r=>r.raw==='1 00FF11'],['0 цвет X 112233\n1 лист X\n2 нет',r=>r.raw===off],
 ['0 цвет Q fff',null]]);

register(58,'Модуль ускорения в тысячных g. Отклонение от 1000 не менее чем на 500 запускает метель. Повтор возможен после покоя.',
 '0 1000\n100 993\n500 2200\n610 1030\n750 1002\n1800 990\n3100 1010',events=>{
 let peak=0,fired=null,count=0,rest=null,armed=true;
 for(const {t,a} of events){
  fields(a,1);const delta=Math.abs(num(a[0],0,8000)-1000);
  if(delta<=100){
   if(rest===null)rest=t;
   if(t-rest>=200)armed=true;
  }else rest=null;
  if(armed&&delta>=500){fired=t;peak=clamp(Math.round(delta/40),3,30);armed=false;count++}
 }
 const age=last(events).t-fired;
 return result(fired===null||age>=5000?off:Math.max(3,Math.round(peak*(1-age/5000))),
  'Встряхиваний '+count+'. '+(fired===null||age>=5000?'Покой.':'Затухание ещё '+(5000-age)+' мс.'));
},[['0 1000\n100 1080',r=>r.raw===off],['0 2200\n100 2150\n2500 1000',r=>r.raw==='15'&&r.note.includes('Встряхиваний 1')],
 ['0 1500\n5000 998',r=>r.raw===off],['0 -1',null]]);

register(59,'Виртуальная дата ГГГГ-ММ-ДД и местное время ЧЧ:ММ:СС. Последние 18 секунд запускают отсчёт. Одна полночь отмечается только один раз.',
 '0 2026-12-31 23:59:48\n12000 2027-01-01 00:00:00\n15000 2026-12-31 23:59:59\n16000 2027-01-01 00:00:00',events=>{
 let before,seconds=0,playing=false,sec;const launched=new Set();
 for(const {a} of events){
  fields(a,2);const day=date(a[0]);
  need(/^\d\d:\d\d:\d\d$/.test(a[1]),'Введите часы, минуты и секунды.');
  const parts=a[1].split(':');sec=int(parts[0],0,23)*3600+int(parts[1],0,59)*60+int(parts[2],0,59);
  const time=day+sec*1000;
  if(before!==undefined&&before<day&&sec<6&&!launched.has(day)){launched.add(day);playing=true}
  if(sec>=6||time<before)playing=false;
  seconds=launched.has(day+86400000)?0:86400-sec;
  before=time;
 }
 const countdown=seconds>0&&seconds<=18;
 const note='Праздничных запусков '+launched.size+'. ';
 if(!playing&&!countdown)return result(off,note+'Ожидание.');
 // Keep a single 18 s countdown + 6 s celebration timeline at 10 frames/s.
 const elapsed=playing?18+sec:18-seconds;
 return {...result(18,note+(playing?'Полночь.':'До полуночи '+seconds+' с.')),frame:elapsed*10};
},[['0 2025-12-31 23:59:50',r=>r.raw==='18'&&r.frame===80],
 ['0 2025-12-31 23:59:59\n1 2026-01-01 00:00:00\n2 2025-12-31 23:59:59\n3 2026-01-01 00:00:00',r=>r.note.includes('запусков 1')&&r.raw===off],
 ['0 2026-01-01 24:01:02',null]]);

register(60,'Код карточки и имя до 16 букв. После привязки можно повторять один код без имени.',
 '0 A1 Мира\n20 B2 Антон\n30 C3 Алёна\n50 B2',events=>{
 const guests=new Map();let id;
 for(const {a} of events){
  need(a.length===1||a.length===2,'Одно имя без пробелов.');
  id=code(a[0]);
  if(a.length===2){
   need(/^[\p{L}-]{1,16}$/u.test(a[1])&&a[1].toUpperCase().length<=16,'Введите имя до 16 букв.');
   need(!guests.has(id)||guests.get(id)===a[1],'Эта карточка уже принадлежит другому гостю.');
   guests.set(id,a[1]);
  }
  need(guests.has(id),'Неизвестная карточка.');
 }
 return result([Array.from(guests.keys()).indexOf(id)+1,...guests.values()].join(' '),guests.get(id)+' · гостей '+guests.size+'.');
},[['0 1 Лёша\n1 2 Вера\n2 1',r=>r.raw==='1 Лёша Вера'],['0 A Ева\n1 A Ева',r=>r.raw==='1 Ева'],
 ['0 A Лев\n1 A Ева',null]]);

register(63,'Ветка 1–8, код крючка и контакт 0/1. Устойчивость 40 мс. «ждать» завершает выдержку без новых сигналов.',
 '0 1 A 1\n10 1 A 0\n20 1 A 1\n100 1 B 1\n130 4 C 1\n220 1 A 0\n300 ждать',events=>{
 const hooks=new Map();
 for(const {t,a} of events){
  for(const h of hooks.values())if(t-h.since>=40)h.state=h.pending;
  if(tick(a))continue;
  fields(a,3);const branch=int(a[0],1,8),key=branch+'/'+code(a[1]),pending=bit(a[2]);
  const h=hooks.get(key)||{state:0,branch};
  if(h.pending!==pending){h.pending=pending;h.since=t}
  hooks.set(key,h);
 }
 const count=Array(8).fill(0);
 for(const h of hooks.values())count[h.branch-1]+=h.state;
 return result(count.map(v=>Number(v>0)).join(' '),'Записок '+count.reduce((s,v)=>s+v,0)+'. По веткам '+count.join(' / '));
},[['0 1 A 1\n20 1 A 0\n80 ждать',r=>r.raw==='0 0 0 0 0 0 0 0'],
 ['0 1 A 1\n0 1 B 1\n30 2 C 1\n40 1 A 0\n80 ждать',r=>r.raw==='1 1 0 0 0 0 0 0'&&r.note.includes('Записок 2')],
 ['0 0 A 1',null]]);

register(68,'Старший и младший контакты 0/1. «?» вместо любого бита означает неопределённый сигнал и гасит свет.',
 '0 0 0\n100 0 1\n200 1 ?\n300 1 0\n400 1 1',events=>{
 let raw;
 const codes=events.map(({a})=>{
  fields(a,2);const bits=a.map(v=>v==='?'?null:bit(v));raw=bits.includes(null)?off:bits.join(' ');
  return raw===off?'неопределённо':['пусто','золото','серебро','бронза'][2*bits[0]+bits[1]];
 });
 return result(raw,'Показания подставки — '+trace(codes));
},[['0 0 0\n10 0 1\n20 1 0\n30 1 1',r=>r.raw==='1 1'&&r.note.includes('пусто · золото · серебро · бронза')],
 ['0 0 1\n1 ? 1',r=>r.raw===off],['0 2 0',null]]);

register(69,'X Y Z в тысячных g. Зафиксируйте грань минимум на 200 мс двумя отсчётами. На ребре предыдущее пожелание сохраняется.',
 '0 1000 0 0\n220 1000 0 0\n400 700 700 0\n500 0 1000 0\n720 0 1000 0',events=>{
 let fixed=null,pending=null,since,count=0,raw=off;
 for(const {t,a} of events){
  fields(a,3);const v=a.map(x=>int(x,-1500,1500)),abs=v.map(Math.abs),i=abs.indexOf(Math.max(...abs));
  const side=abs[i]>850&&Math.abs(Math.hypot(...v)-1000)<120?2*i+Number(v[i]<0):null;
  if(pending!==side){pending=side;since=t}
  if(side!==null&&t-since>=200&&side!==fixed){fixed=side;raw=v.join(' ');count++}
 }
 return result(raw,'Зафиксировано граней '+count+'. '+(fixed===null?'Ожидание устойчивого положения.':['Смелости','Тепла','Радости','Удачи','Мира','Сил'][fixed]));
},[['0 1000 0 0\n200 1000 0 0\n400 710 710 0',r=>r.raw==='1000 0 0'],
 ['0 0 0 -1000\n199 0 0 -1000',r=>r.raw===off],['0 1501 0 0',null],
 ...Array.from({length:6},(_,i)=>{
  const a=[0,0,0];a[Math.floor(i/2)]=i%2?-1000:1000;const raw=a.join(' ');
  return ['0 '+raw+'\n200 '+raw,r=>r.raw===raw];
 })]);

register(70,'Номера сработавших колокольчиков 1–4 через пробел. «ждать» обновляет спад. Повтор запускает только свой канал.',
 '0 1 2\n900 3\n1200 2\n2400 ждать',events=>{
 const stamps=Array(4).fill(-Infinity);
 for(const {t,a} of events)if(!tick(a))for(const x of a)stamps[int(x,1,4)-1]=t;
 const ages=stamps.map(t=>Math.min(100,Math.floor((last(events).t-t)/100)));
 return result(ages.join(' '),'Свечение по каналам, % — '+ages.map(v=>Math.max(0,Math.round(100-2.5*v))).join(' / '));
},[['0 1 2\n300 ждать',r=>r.raw==='3 3 100 100'],['0 1 2\n4100 2',r=>r.raw==='41 0 100 100'],
 ['0 5',null]]);

register(71,'Геркон 0/1. При новом соединении обе половинки начинают общий двухсекундный цикл с нулевой фазы.',
 '0 0\n100 1\n660 1\n920 0\n1340 1\n1850 1',events=>{
 let joined=0,anchor,count=0;
 for(const {a,t} of events){
  fields(a,1);const next=bit(a[0]);
  if(!joined&&next){anchor=t;count++}
  joined=next;
 }
 const phase=joined?(last(events).t-anchor)%2000:0;
 return {...result(joined,'Соединений '+count+'. '+(joined?'Общая фаза '+phase+' мс из 2000.':'Обе половины разомкнуты.')),
   frame:Math.floor(phase/100)};
},[['0 1\n190 1\n500 0\n700 1\n740 1',r=>r.raw==='1'&&r.note.includes('фаза 40 мс')&&r.note.includes('Соединений 2')],
 ['0 1\n20 0',r=>r.raw==='0'],['0 9',null]]);

register(74,'Шаг механизма −1 или +1, 0 — покой. Кадры 1–4. Удар механического колокольчика совпадает с принятым шагом.',
 '0 0\n100 1\n200 1\n300 1\n500 1\n800 -1',events=>{
 let frame=1;const strikes=[];
 for(const {a,t} of events){
  fields(a,1);const next=clamp(frame+int(a[0],-1,1),1,4);
  if(next!==frame){frame=next;strikes.push(t+' мс → '+frame)}
 }
 return result(frame,'Ударов '+strikes.length+'. '+trace(strikes));
},[['0 -1\n10 1\n20 1\n30 1\n40 1',r=>r.raw==='4'&&r.note.includes('Ударов 3')&&r.note.includes('30 мс → 4')],
 ['0 1\n200 -1',r=>r.raw==='1'&&r.note.includes('200 мс → 1')],['0 2',null]]);
})();
