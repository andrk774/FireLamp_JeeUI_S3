// Wearables, science exhibits and tabletop games. Each replay starts with
// fresh state. Only explicit reboot events carry a durable snapshot forward.
(()=>{
 const fields=(a,n)=>{need(a.length===n,'Проверьте количество полей события.');return a};
 const values=(a,n,lo,hi)=>fields(a,n).map(v=>int(v,lo,hi));
 const one=(a,lo,hi)=>int(fields(a,1)[0],lo,hi);
 const choice=(s,all)=>{need(all.includes(s),'Неизвестное действие. Сверьтесь с примером.');return s};
 const result=(data,note)=>({raw:Array.isArray(data)?data.join(' '):String(data),note});
 const gives=(raw,part='')=>r=>r.raw===raw&&r.note.includes(part);
 const contains=part=>r=>r.note.includes(part);
 const wrap=(v,n)=>((v%n)+n)%n;
 const word=s=>{need(/^[А-Яа-яЁёA-Za-z0-9-]{1,24}$/u.test(s),'Нужно одно слово до 24 знаков.');return s};
 const persist=v=>JSON.parse(JSON.stringify(v));
 function cadence(events,limit){
  need(events.length<=limit,'Проверьте число отсчётов.');
  need(events.every((e,i)=>e.t-events[0].t===i*100),'Нужен шаг ровно 100 мс.');
 }
 define(76,{
  hint:'Контакт нити, 1 при касании и 0 при отпускании. Уровень должен держаться 40 мс. Завершите запись контрольным отсчётом.',
  example:'0 0\n10 1\n25 0\n100 1\n200 1\n1100 1\n1200 0\n1300 0',
  run(events){
   let stable=0,candidate=0,since=0,taps=0;
   for(const {t,a} of events){
    const bit=one(a,0,1);
    if(candidate!==stable&&t-since>=40){
     stable=candidate;
     if(stable)taps++;
    }
    if(bit!==candidate){candidate=bit;since=t}
   }
   return result(1+taps%3,'Касаний после фильтрации — '+taps+'. На ткани '+['сердце','стрелка','ромб'][taps%3]+'.');
  },
  checks:[['0 1\n39 0\n100 0',gives('1')],['0 1\n40 1\n1000 1',gives('2')],['0 1\n60 0\n120 1\n180 0',gives('3')]]
 });
 define(77,{
  hint:'Угол регулятора в градусах от 0 до 180. На каждые 36° раскрывается ещё одна точка каждого лепестка.',
  example:'0 0\n200 36\n400 108\n650 180\n900 108\n1050 36',
  run(events){
   const angles=events.map(e=>one(e.a,0,180)),last=angles.at(-1);
   return result(last,'Раскрытие лепестка — '+(last/36).toFixed(1)+' из 5. Максимум — '+Math.max(...angles)+'°. '+
    (last===angles[0]?'Возврат к исходному узору.':'Изменение от начала — '+(last-angles[0])+'°.'));
  },
  checks:[['0 0\n1 180\n2 0',gives('0','Возврат')],['0 180',gives('180','5.0')],['0 -1',null]]
 });
 define(80,{
  hint:'Скорость поворота от −360 до 360°/с. Скорость меняется между соседними отсчётами плавно, фаза волны сохраняется.',
  example:'0 0\n300 120\n900 120\n1200 0\n1500 -120\n1850 -120',
  run(events){
   let previous=events[0].t,rate=0,angle=0,direction=0,turns=0;
   for(const {t,a} of events){
    const next=one(a,-360,360);
    // A linear change of angular speed gives trapezoidal integration.
    angle=wrap(angle+(rate+next)*(t-previous)/2000,360);
    if(next&&direction&&Math.sign(next)!==direction)turns++;
    if(next)direction=Math.sign(next);
    rate=next;previous=t;
   }
   return result([rate,angle],'Смен направления — '+turns+'. Накопленная фаза — '+angle.toFixed(1)+'°, позиция на кольце — '+(angle*48/360).toFixed(2)+' из 48.');
  },
  checks:[['0 180\n1000 -180',gives('-180 0','0.0°')],['0 90\n1000 90\n2000 0\n3000 -90',gives('-90 90','90.0°')],['0 361',null]]
 });
 define(81,{
  hint:'«имя» или «тема» и одно слово сразу выводят его на значок. «режим» и число 1, 2 или 3 выбирают имя, тему или паузу.',
  example:'0 имя Саша\n500 тема Звёзды\n1200 режим 3\n2500 тема Роботы',
  run(events){
   const labels=['Друг','Свет','Пауза'];let mode=1;
   for(const {a} of events){
    const [op,arg]=fields(a,2);
    if(op==='режим')mode=int(arg,1,3);
    else{mode=choice(op,['имя','тема'])==='имя'?1:2;labels[mode-1]=word(arg)}
   }
   return result([mode,...labels.slice(0,2)],'Надпись на значке — «'+labels[mode-1]+'».');
  },
  checks:[['0 имя Ёж\n1 режим 3',gives('3 Ёж Свет','Пауза')],['0 режим 3\n20 тема Кино',gives('2 Друг Кино')],['0 режим 4',null]]
 });
 define(84,{
  hint:'Два сигнала 0 или 1. Первый означает открытую крышку, второй — очки в футляре.',
  example:'0 0 0\n100 0 1\n400 1 1\n2600 1 0',
  run(events){
   let state,lit=false,since=0,total=0;
   for(const {t,a} of events){
    if(lit)total+=t-since;
    state=values(a,2,0,1);lit=state.every(Boolean);since=t;
   }
   return result(state,(lit?'Контур включён.':'Контур погашен.')+' Время освещения — '+total+' мс.');
  },
  checks:[...['0 0','1 0','0 1','1 1'].map(pair=>['0 '+pair,gives(pair,pair==='1 1'?'включён':'погашен')]),['0 1 1\n90 1 0',gives('1 0','90 мс')]]
 });
 define(85,{
  hint:'Азимут 0–360° и поправка от −180 до 180°. Поправка прибавляется. Нумерация пикселей от 0 до 35.',
  example:'0 357 2\n100 359 2\n200 360 2\n300 8 2',
  run(events){
   let angle;const track=[];
   for(const {a} of events){
    fields(a,2);angle=wrap(int(a[0],0,360)+int(a[1],-180,180),360);
    track.push(wrap(Math.round(wrap(-angle,360)/10),36));
   }
   return result(angle,'Север у пикселя '+track.at(-1)+'. Последние позиции — '+track.slice(-8).join(' → ')+'.');
  },
  checks:[['0 359 1',gives('0','пикселя 0')],['0 360 -10',gives('350','пикселя 1')],['0 1 9',gives('10','пикселя 35')]]
 });
 define(86,{
  hint:'Присутствие 0 или 1 и длительность паузы в секундах от 1 до 1800. Время запоминается при укладке.',
  example:'0 0 60\n200 1 60\n10200 1 60\n43200 1 60',
  run(events){
   let start=null,duration,cycles=0;
   for(const {t,a} of events){
    fields(a,2);const inside=int(a[0],0,1),seconds=int(a[1],1,1800);
    if(!inside){start=null;duration=seconds}
    else if(start===null){start=t;duration=seconds;cycles++}
   }
   const elapsed=start===null?0:Math.floor((events.at(-1).t-start)/1000);
   return result([Number(start!==null),Math.min(elapsed,1800),duration],'Укладок — '+cycles+'. '+
    (start===null?'Наушники извлечены.':elapsed>=duration?'Пауза завершена.':'Осталось '+(duration-elapsed)+' с.'));
  },
  checks:[['0 1 10\n10000 1 20',gives('1 10 10','завершена')],['0 1 10\n2000 0 10\n3000 1 7\n4000 1 7',gives('1 1 7')],['0 1 0',null]]
 });
 define(88,{
  hint:'Три канала АЦП от 0 до 4095. Открытая ладонь даёт 300, полный сгиб — 3600. Знак «-» отключает оборванный канал.',
  example:'0 300 300 300\n200 1100 1950 2700\n500 4095 - 1950',
  run(events){
   let broken=0,rgb;
   for(const {a} of events)rgb=fields(a,3).map(v=>{
    if(v==='-'){broken++;return 0}
    return clamp(Math.round((int(v,0,4095)-300)/33),0,100);
   });
   return result(rgb,'Уровни RGB в процентах — '+rgb.join(' / ')+'. Отсчётов с обрывом канала — '+broken+'.');
  },
  checks:[['0 0 300 299',gives('0 0 0')],['0 3600 - 4095',gives('100 0 100','обрывом')],['0 4096 0 0',null]]
 });
 define(90,{
  hint:'«поиск» и номер команды, «отмена», «обрыв», «связь» или «тик». Повтор не продлевает поиск. Подсветка работает до 10 с.',
  example:'0 поиск 1\n1000 поиск 1\n1800 отмена\n2000 обрыв\n2300 поиск 2\n3000 связь\n3500 поиск 3\n5200 тик',
  run(events){
   let online=true,stop=0,starts=0;const seen=new Set();
   for(const {t,a} of events){
    const op=choice(a[0],['поиск','отмена','обрыв','связь','тик']);
    fields(a,op==='поиск'?2:1);
    if(op==='поиск'){
     const id=int(a[1],1,999999);
     if(online&&!seen.has(id)&&t>=stop){starts++;stop=t+10000}
     seen.add(id);
    }
    if(op==='отмена'||op==='обрыв')stop=0;
    if(op==='обрыв')online=false;
    if(op==='связь')online=true;
   }
   const left=Math.max(0,stop-events.at(-1).t);
   return result(+!!left,'Запусков — '+starts+'. '+(left?'До отключения '+left+' мс.':online?'Свет погашен.':'Нет связи, свет погашен.'));
  },
  checks:[['0 поиск 7\n9000 поиск 7\n10000 тик',gives('0','Запусков — 1')],['0 поиск 9\n1 отмена',gives('0')],['0 поиск 1\n1 обрыв\n2 связь\n3 поиск 2',gives('1','Запусков — 2')]]
 });
 define(91,{
  hint:'2–120 отсчётов амплитуды через 100 мс от 0 до 4095. Шум до 120 отсеивается, на 2120 шкала заполнена.',
  example:'0 30\n100 90\n200 2450\n300 200\n400 80\n500 20\n600 1850\n700 60\n800 15',
  run(events){
   cadence(events,120);
   let peak=0,claps=0,armed=true;
   const levels=events.map(({a})=>{
    const level=clamp(Math.round((one(a,0,4095)-120)/20),0,100);
    if(armed&&level>=60){claps++;armed=false}
    if(level<20)armed=true;
    peak=Math.max(level,Math.floor(peak*.55));return peak;
   });
   return result(levels.length===1?'пусто':levels,'Хлопков — '+claps+'. Пиковый уровень — '+Math.max(...levels)+' %.');
  },
  checks:[['0 0\n100 120',gives('0 0','Хлопков — 0')],['0 4095\n100 4095\n200 0',gives('100 100 55','Хлопков — 1')],['0 0\n50 5',null]]
 });
 define(92,{
  hint:'Номер дня от 1, дневная цель и накопленные за день шаги. «перезапуск» читает последнюю запись. Старые пакеты игнорируются.',
  example:'0 15 8000 7300\n100 15 8000 7300\n300 перезапуск\n600 16 8000 4\n850 16 8000 8100',
  run(events){
   let stored,skips=0,restarts=0;
   for(const {a} of events){
    if(a[0]==='перезапуск'){
     fields(a,1);need(stored,'Сначала укажите первый пакет.');stored=persist(stored);restarts++;continue;
    }
    const [day,goal,steps]=values(a,3,0,100000);need(day&&goal);
    if(stored&&(day<stored.day||day===stored.day&&steps<=stored.steps)){skips++;continue}
    stored={day,goal,steps};
   }
   return result([stored.goal,stored.steps],'День '+stored.day+'. Пропущено повторных или устаревших пакетов — '+skips+
    '. Перезапусков — '+restarts+'. Сверх цели — '+Math.max(0,stored.steps-stored.goal)+' шагов.');
  },
  checks:[['0 1 100 150\n1 1 100 150\n2 перезапуск',gives('100 150','50 шагов')],['0 1 100 98\n2 2 100 0\n3 1 100 99',gives('100 0')],['0 1 0 1',null]]
 });
 define(94,{
  hint:'Сначала «строки» и до 8 слов. Дальше «кнопка» и номер строки, «вперёд», «назад» или «тик». Колонки 31 и 0 соседние.',
  example:'0 строки Привет Ёлка Фокус\n300 кнопка 3\n500 вперёд\n600 кнопка 2\n3800 тик',
  run(events){
   const [op,...list]=events[0].a;
   need(op==='строки'&&list.length&&list.length<=8);list.forEach(word);
   let row=0,start=events[0].t;
   for(const {a,t} of events.slice(1)){
    fields(a,a[0]==='кнопка'?2:1);
    const k=choice(a[0],['кнопка','вперёд','назад','тик']);
    if(k==='тик')continue;
    const next=k==='кнопка'?int(a[1],1,list.length)-1:wrap(row+(k==='вперёд'?1:-1),list.length);
    if(next!==row){row=next;start=t}
   }
   const shift=Math.floor((events.at(-1).t-start)/100);
   return result([row+1,...list],'Строка «'+list[row]+'». Сдвиг по кольцу — '+shift%32+' столбцов. Переходов через стык — '+Math.floor(shift/32)+'.');
  },
  checks:[['0 строки Ёж Май\n100 назад\n3300 тик',gives('2 Ёж Май','стык — 1')],['0 строки А Б\n10 кнопка 2\n20 вперёд',gives('1 А Б')],['0 строки А\n1 кнопка 2',null]]
 });
 const palette='111111 222222 333333 444444 555555 666666 777777 888888';
 define(98,{
  hint:'Начните с восьми цветов RRGGBB. «запись» с номером 1–8 и цветом заменяет образец, «перезапуск» загружает сохранённую палитру.',
  example:'0 '+palette+'\n200 запись 3 66FF00\n300 перезапуск',
  run(events){
   const hex=v=>{need(/^[0-9a-f]{6}$/i.test(v),'Укажите шесть цифр RRGGBB.');return v.toUpperCase()};
   let saved=fields(events[0].a,8).map(hex),before=saved.slice(),slot=1,boots=0;
   for(const {a} of events.slice(1)){
    if(a[0]==='перезапуск'){fields(a,1);saved=persist(saved);boots++;continue}
    fields(a,3);need(a[0]==='запись');slot=int(a[1],1,8);
    before=saved.slice();saved[slot-1]=hex(a[2]);
   }
   return result([slot,saved[slot-1],...before],'Перезапусков — '+boots+'. В памяти '+saved.join(' · ')+'.');
  },
  checks:[['0 '+palette+'\n100 запись 8 abcdef\n500 перезапуск',gives('8 ABCDEF '+palette,'777777 · ABCDEF')],
   ['0 '+palette+'\n1 запись 1 000000\n2 запись 2 000001\n3 перезапуск',contains('000000 · 000001 · 333333')],['0 '+palette+'\n10 запись 0 FFFFFF',null]]
 });
 define(100,{
  hint:'Угол трубки от −60 до 60°. Шаг модели 100 мс. Отсчёт задаёт наклон до следующей строки. Запись до минуты.',
  example:'0 60\n2700 -60\n6100 45\n8000 45',
  run(events){
   const first=events[0].t;let x=17.5,v=0,hits=[0,0],angle=0,tick=first;
   for(const {t,a} of events){
    need(t-first<=60000&&(t-first)%100===0,'Используйте шаг 100 мс, общая длительность до 60 с.');
    for(;tick<t;tick+=100){
     v=.98*v+.18*Math.sin(angle*Math.PI/180);x+=v;
     if(x<0||x>35){hits[+(x>35)]++;x=clamp(x,0,35);v*=-.62}
    }
    angle=one(a,-60,60);
   }
   return result(angle,'Отскоков слева и справа — '+hits.join(' / ')+'. Положение — '+x.toFixed(2)+' из 35. Скорость — '+v.toFixed(2)+' деления за шаг.');
  },
  checks:[['0 0\n1000 0',contains('17.50')],['0 60\n2000 -60\n5000 0',r=>/слева и справа — [1-9]\d* \/ [1-9]/.test(r.note)],['0 61',null]]
 });
 define(103,{
  hint:'«удар» или «тик» в пределах минуты. Три разных нажатия за 500 мс запускают импульс, затем 500 мс идёт восстановление.',
  example:'0 удар\n200 удар\n500 удар\n510 удар\n1000 удар\n1100 удар\n1300 удар\n1800 тик',
  run(events){
   let recent=[],ready=0,fires=0,marks=[],previous=-1;
   for(const {t,text} of events){
    need(t<=60000);choice(text,['удар','тик']);
    if(text==='тик'||t<ready||previous===t)continue;
    previous=t;marks.push(t);recent=recent.filter(v=>t-v<=500);recent.push(t);
    if(recent.length===3){fires++;ready=t+500;recent=[]}
   }
   need(marks.length<=120,'Допустимо до 120 принятых нажатий.');
   return result(marks.length<2?'пусто':marks,'Импульсов — '+fires+'. '+(events.at(-1).t>=ready?'Готов к запуску.':'Идёт восстановление.'));
  },
  checks:[['0 удар\n100 удар\n500 удар\n500 удар\n510 удар',gives('0 100 500','Импульсов — 1')],
   ['0 удар\n200 удар\n501 удар',contains('Импульсов — 0')],['0 удар\n1 удар\n2 удар\n502 тик',contains('Готов')]]
 });
 const morse='.- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --..'.split(' ');
 define(112,{
  hint:'Время нажатия и длительность в мс. Точка и короткая пауза 80–120, тире и пауза между буквами 240–360. До 18 букв латиницы.',
  example:'0 100\n200 300\n800 300\n1200 100',
  run(events){
   const unit=d=>{need(d>=80&&d<=120||d>=240&&d<=360,'Длительность сигнала или паузы вне допуска.');return d<=120?1:3};
   let end=null;const letters=[''];
   for(const {t,a} of events){
    if(end!==null&&unit(t-end)===3)letters.push('');
    const width=one(a,80,360);
    letters[letters.length-1]+=unit(width)===1?'.':'-';end=t+width;
   }
   need(letters.length<=18&&letters.every(x=>morse.includes(x)),'Неизвестная буква Морзе или превышена длина.');
   return result(letters,'На табло — '+letters.map(x=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[morse.indexOf(x)]).join('')+'.');
  },
  checks:[['0 80\n160 360\n760 120',gives('.- .','AE')],['0 240\n600 120',gives('- .','TE')],['0 121',null],
   ['0 80\n160 80\n320 80\n480 80\n640 80',null],['0 80\n201 80',null]]
 });
 define(117,{
  hint:'Строка USB после времени — 117, затем «пузырёк» или «выбор» и 2–10 высот от 1 до 10. Используется последняя полная строка.',
  example:'0 117 пузырёк 3 1 2 1\n300 117 выбор 3 1 2 1',
  run(events){
   const reports=[];let raw;
   for(const {a,text} of events){
    const [id,method,...columns]=a;
    need(id==='117'&&columns.length>=2&&columns.length<=10&&text.length<=120,'Ожидается снимок USB проекта 117.');
    choice(method,['пузырёк','выбор']);
    const v=columns.map(s=>{need(/^\d+$/.test(s));return int(s,1,10)});
    raw=[method,...v];
    const reference=v.slice().sort((a,b)=>a-b),swaps=[];
    function swap(i,j){[v[i],v[j]]=[v[j],v[i]];swaps.push((i+1)+'↔'+(j+1))}
    for(let i=0;i<v.length;i++){
     if(method==='пузырёк'){
      for(let j=1;j<v.length-i;j++)if(v[j]<v[j-1])swap(j-1,j);
     }else{
      let smallest=i;
      for(let j=i+1;j<v.length;j++)if(v[j]<v[smallest])smallest=j;
      if(i!==smallest)swap(i,smallest);
     }
    }
    need(v.every((n,i)=>n===reference[i]));
    reports.push(method+' · обменов '+swaps.length+' · '+(swaps.join(', ')||'без перестановок')+' → '+v.join(' '));
   }
   return result(raw,'USB, снимков — '+reports.length+'. '+reports.slice(-2).join('. ')+'.');
  },
  checks:[['0 117 пузырёк 3 1 1',contains('1↔2, 2↔3 → 1 1 3')],['0 117 выбор 2 2 8',contains('обменов 0')],
   ['0 117 выбор 3 1 1',contains('1↔2, 2↔3 → 1 1 3')],['0 118 выбор 1 2',null]]
 });
 define(118,{
  hint:'Узлы 0–7, путь от 0 к 7. После времени укажите «+» или «-» и два узла контакта. На панели две строки для полных путей.',
  example:'0 + 0 1\n10 + 1 2\n20 + 2 7\n30 + 0 3\n40 + 3 4\n50 + 4 7',
  run(events){
   const graph=Array.from({length:8},()=>new Set());
   for(const {a} of events){
    fields(a,3);const op=choice(a[0],['+','-'])==='+'?'add':'delete';
    const [x,y]=values(a.slice(1),2,0,7);need(x!==y);
    graph[x][op](y);graph[y][op](x);
   }
   const paths=[];
   function walk(path){
    if(paths.length>=2)return;
    const x=path.at(-1);
    if(x===7){paths.push(path.join('→'));return}
    for(const y of graph[x])if(!path.includes(y))walk([...path,y]);
   }
   walk([0]);
   return result([0,1].flatMap(i=>Array(3).fill(+!!paths[i])),paths.length?'Замкнутые пути на панели — '+paths.join(' и ')+'.':'Полного пути нет. Контур погашен.');
  },
  checks:[['0 + 0 1\n1 + 1 2\n2 + 2 0',gives('0 0 0 0 0 0')],['0 + 0 1\n1 + 1 7\n2 + 0 7',gives('1 1 1 1 1 1')],
   ['0 + 0 7\n1 + 0 1\n2 + 1 7\n3 - 0 7',gives('1 1 1 0 0 0')],['0 + 3 3',null]]
 });
 define(123,{
  hint:'Сначала три опорных периода в мс от 500 до 6000. Затем номера прошедших центр маятников 1–3. Дребезг короче 100 мс игнорируется.',
  example:'0 600 800 1000\n0 1 2 3\n20 1\n600 1\n800 2\n1000 3\n1200 1\n2000 3\n2400 2',
  run(events){
   const ref=values(events[0].a,3,500,6000),first=[],last=[],cycles=[0,0,0];
   let missed=0,noise=0;
   for(const {t,a} of events.slice(1))for(const key of a){
    const i=int(key,1,3)-1;
    if(last[i]===undefined){last[i]=first[i]=t;continue}
    const dt=t-last[i];
    if(dt<100){noise++;continue}
    const count=Math.max(1,Math.round(dt/ref[i]));
    missed+=count-1;cycles[i]+=count;last[i]=t;
   }
   if(!cycles.every(Boolean))return result('пусто','Нужны два прохождения каждого маятника.');
   const periods=cycles.map((n,i)=>Math.round((last[i]-first[i])/n));
   need(periods.every(ms=>ms>=500&&ms<=6000),'Длительность периода вне шкалы.');
   return result(periods.map(s=>s*10),'Периоды в мс — '+periods.join(' / ')+'. Пропусков — '+missed+'. Помех — '+noise+'.');
  },
  checks:[['0 500 500 500\n0 1 2 3\n10 1\n500 1 2 3',gives('5000 5000 5000','Помех — 1')],
   ['0 1000 1000 1000\n0 1 2 3\n2000 1 2 3',gives('10000 10000 10000','Пропусков — 3')],['0 200 300 400',null]]
 });
 define(124,{
  hint:'Слагаемые одного синтетического звука. Укажите частоту 100–800 Гц с шагом 100 и амплитуду 0–100. Время задаёт начало фазы.',
  example:'0 200 75\n0 400 25\n0 600 12',
  run(events){
   // 100 ms at 3.2 kHz. Evaluate the complex DFT only at our eight centres.
   const count=320,signal=new Float64Array(count);
   for(const {a,t} of events){
    fields(a,2);const f=int(a[0],100,800),level=int(a[1],0,100);
    need(f%100===0,'Выберите центральную частоту полосы.');
    for(let i=0;i<count;i++)signal[i]+=level*Math.sin(2*Math.PI*f*(i/3200-t%1000/1000));
   }
   const bins=Array.from({length:8},(_,j)=>{
    let re=0,im=0;
    for(let i=0;i<count;i++){
     const p=2*Math.PI*(j+1)*100*i/3200;
     re+=signal[i]*Math.cos(p);im-=signal[i]*Math.sin(p);
    }
    return Math.min(100,Math.round(2*Math.hypot(re,im)/count));
   });
   const first=bins.findIndex(Boolean)+1,partials=bins.flatMap((v,i)=>v&&i+1>first&&(i+1)%first===0?[100*(i+1)]:[]);
   return result([100,100,...bins],first?'Нижний тон — '+first*100+' Гц. Высшие гармоники — '+(partials.join(', ')||'нет')+'.':'Тишина, частотного пика нет.');
  },
  checks:[['0 200 80\n0 400 20',gives('100 100 0 80 0 20 0 0 0 0','400')],['0 100 0',gives('100 100 0 0 0 0 0 0 0 0','Тишина')],
   ['0 700 30\n0 800 45',gives('100 100 0 0 0 0 0 0 30 45')],['0 115 60',null]]
 });
 define(126,{
  hint:'Номер уложенной дощечки 1–7. Вода поднимается ровно на 8000 мс. При совпадении времени выигрывает вода.',
  example:'500 1\n1100 2\n2000 3\n3000 4\n4100 5\n5200 6\n7900 7',
  run(events){
   const deck=Array(7).fill(null);
   for(const {t,a} of events){
    need(t<=20000);const i=one(a,1,7)-1;
    if(deck[i]===null)deck[i]=t;
   }
   const total=deck.filter(t=>t!==null&&t<8000).length;
   return result(deck.map(t=>t===null?20:Math.floor(t/1000)),total===7?'Мост готов. Запас — '+(8000-Math.max(...deck))+' мс.':
    'До подъёма воды уложено '+total+' из 7.'+(deck.includes(8000)?' В момент подъёма ставить поздно.':''));
  },
  checks:[['0 1\n1 2\n2 3\n3 4\n4 5\n5 6\n7999 7',contains('Запас — 1 мс')],['0 1\n1 2\n2 3\n3 4\n4 5\n5 6\n8000 7',contains('6 из 7')],['0 8',null]]
 });
 define(127,{
  hint:'Уровни кнопок двух игроков, 1 нажато и 0 отпущено. Первый импульс от 50 мс. Интервал между нажатиями каждого игрока до 2000 мс.',
  example:'0 0 0\n100 1 1\n150 0 1\n200 1 1\n250 0 0\n300 1 1\n400 0 0\n1000 1 1',
  run(events){
   const cars=[0,1].map(()=>({held:0,last:0,heat:0,lost:0,steps:0,beats:[]}));
   for(const {t,a} of events){
    need(t<=20000);
    values(a,2,0,1).forEach((bit,i)=>{
     const c=cars[i],dt=t-c.last,rise=bit&&!c.held;c.held=bit;
     if(!rise||dt<50)return;
     need(dt<=2000,'Слишком большой перерыв между нажатиями.');
     c.beats.push(dt);c.last=t;c.heat=Math.max(0,c.heat-dt/10)+25;
     if(c.heat>55){c.lost++;c.heat=0}else c.steps+=dt<=300?2:1;
    });
   }
   return result(cars.every(c=>c.beats.length)?cars.map(c=>c.beats.join(',')):'пусто',
    cars.map((c,i)=>'Игрок '+(i+1)+' · нажатий '+c.beats.length+', шагов '+c.steps+', перегревов '+c.lost+
     ', нагрев '+Math.max(0,c.heat-(events.at(-1).t-c.last)/10).toFixed(1)).join('. ')+'.');
  },
  checks:[['100 1 1\n200 1 1\n1000 1 1',gives('100 100','нагрев 0.0')],
   ['50 1 1\n60 0 0\n100 1 1\n120 0 0\n150 1 1',contains('перегревов 1')],['100 1 1\n200 0 0\n2201 1 1',null]]
 });
 define(128,{
  hint:'Ворота от 1 до 8 или «сброс». Уже пройденные ворота не засчитываются заново, пропуск виден красным.',
  example:'0 1\n200 2\n400 2\n800 4\n1200 сброс\n1400 1\n1600 2\n2100 3',
  run(events){
   let path=[],duplicates=0,missed=[];
   for(const {a,text} of events){
    if(text==='сброс'){path=[];missed=[];duplicates=0;continue}
    const gate=one(a,1,8);
    if(path.includes(gate)){duplicates++;continue}
    const prev=path.at(-1)||0;
    if(gate<prev)continue;
    for(let k=prev+1;k<gate;k++)missed.push(k);
    path.push(gate);
   }
   return result(path.length?path:'пусто',(missed.length?'Пропущены ворота '+missed.join(', '):path.length===8?'Финиш':'Пройдено ворот — '+path.length)+'. Повторов — '+duplicates+'.');
  },
  checks:[['0 1\n1 1\n2 3',gives('1 3','Пропущены ворота 2')],['0 1\n2 сброс',gives('пусто')],['0 1\n1 2\n2 3\n3 4\n4 5\n5 6\n6 7\n7 8',contains('Финиш')]]
 });
 define(129,{
  hint:'Первая строка задаёт порядок стаканов цифрами 1–4. Затем номер и 1 при установке, 0 при снятии. Стакан должен простоять от 150 мс.',
  example:'0 3142\n200 3 1\n500 1 1\n800 4 1\n1100 2 1\n1300 2 1',
  run(events){
   const target=events[0].text;need(/^[1-4]{1,12}$/.test(target));
   const down=new Map();let answer='',early=0;
   for(const {t,a} of events.slice(1)){
    fields(a,2);const cup=int(a[0],1,4),put=int(a[1],0,1);
    for(const [key,stamp] of down)if(stamp!==null&&t-stamp>=150){
     if(answer.length<target.length)answer+=key;
     down.set(key,null);
    }
    if(put&&!down.has(cup))down.set(cup,t);
    else if(!put&&down.has(cup)){
     if(down.get(cup)!==null)early++;
     down.delete(cup);
    }
   }
   const bad=[...answer].findIndex((c,i)=>c!==target[i]);
   return result(answer?[target,answer]:'пусто',(bad>=0?'Ошибка на ходу '+(bad+1):answer===target?'Верный порядок':'Принято ходов — '+answer.length)+'. Снято раньше времени — '+early+'.');
  },
  checks:[['0 12\n10 1 1\n160 2 1\n310 2 0',gives('12 12','Верный')],['0 12\n10 1 1\n159 1 0',gives('пусто','раньше времени — 1')],
   ['0 12\n1 1 1\n200 3 1\n400 3 0',gives('12 13','ходу 2')]]
 });
 define(130,{
  hint:'«цель» и номер лунки 1–8. Затем «снять» и номер. Только первая попытка за раунд, на 2000 мс лунка уже остывает.',
  example:'0 цель 3\n1999 снять 3\n2000 снять 3\n3000 цель 5\n5000 снять 5',
  run(events){
   let hole,start,catchId,delay,score=0,repeats=0;
   for(const {t,a} of events){
    fields(a,2);const n=int(a[1],1,8);
    if(a[0]==='цель'){hole=n;start=t;catchId=0;continue}
    need(a[0]==='снять'&&hole);
    if(catchId){repeats++;continue}
    catchId=n;delay=t-start;
    if(n===hole&&delay<2000)score++;
   }
   return result(catchId?[hole,catchId,Math.min(delay,10000)]:'пусто','Очков — '+score+'. Повторов — '+repeats+'. '+
    (catchId?'Первая попытка через '+delay+' мс.':'Ожидается попытка в лунке '+hole+'.'));
  },
  checks:[['0 цель 4\n1999 снять 4\n1999 снять 4',gives('4 4 1999','Очков — 1')],['0 цель 4\n2000 снять 4',gives('4 4 2000','Очков — 0')],['0 снять 1',null]]
 });
 define(131,{
  hint:'Координаты X и Y обеих шайб в мм от −100 до 100. Для подсчёта обе должны находиться в пределах 1 мм от своих позиций не менее 300 мс.',
  example:'0 90 20 -90 10\n200 50 20 -65 10\n500 15 20 -40 10\n800 15 20 -40 10',
  run(events){
   let anchor,start,xy;
   for(const {t,a} of events){
    xy=values(a,4,-100,100);
    if(!anchor||[0,2].some(i=>Math.hypot(xy[i]-anchor[i],xy[i+1]-anchor[i+1])>1)){anchor=xy;start=t}
   }
   if(events.at(-1).t-start<300)return result('пусто','Ожидаем остановки обеих шайб. Очки не подсчитаны.');
   const points=[0,2].map(i=>clamp(4-Math.max(1,Math.ceil(Math.hypot(xy[i],xy[i+1])/20)),0,3));
   return result(xy,'Шайбы остановились. Очки по кольцам — '+points.join(' / ')+'.');
  },
  checks:[['0 0 0 10 20\n299 0 0 10 20',gives('пусто')],['0 20 0 60 0\n300 20 0 60 0',gives('20 0 60 0','3 / 1')],['0 5 5 20 0\n450 5 5 27 0',gives('пусто')]]
 });
 define(132,{
  hint:'Номер конца дорожки 1 или 2. Первый приём на конце 2 через 2000 мс, затем по очереди. Допуск ±250 мс. Одновременное нажатие даёт промах.',
  example:'1750 2\n4250 1\n6000 2\n8000 1',
  run(events){
   const presses=new Map();
   for(const {t,a} of events){
    need(t<=20000);
    if(!presses.has(t))presses.set(t,new Set());
    presses.get(t).add(one(a,1,2));
   }
   const stamps=[];let miss='';
   for(const [t,ends] of presses){
    need(stamps.length<8,'До восьми этапов.');
    const end=stamps.length%2?1:2,delta=t-2000*(stamps.length+1);
    miss=ends.size>1?'Одновременное нажатие':!ends.has(end)?'Другой конец дорожки':Math.abs(delta)>250?'Промах по времени':'';
    stamps.push(miss&&Math.abs(delta)<=250?0:t);
    if(miss)break;
   }
   return result(stamps,miss?miss+'. Этап '+stamps.length+'.':'В пределах допуска — '+stamps.length+'.');
  },
  checks:[['1750 2\n4250 1',contains('допуска — 2')],['2251 2',contains('Промах')],['2000 1\n2000 2',gives('0','Одновременное')],['2000 2\n4000 2',gives('2000 0','Другой')]]
 });
 define(133,{
  hint:'Номер площадки от 1 до 4. Ритм 1, 2, 1, 4 в моменты 0, 500, 1000 и 1500 мс. Допуск ±120 мс. Повтор в том же окне лишний.',
  example:'50 1\n490 2\n590 2\n1050 1\n1620 4',
  run(events){
   const beats=[1,2,1,4],slots=Array(4).fill(null);let extra=0;
   for(const {t,a} of events){
    const pad=one(a,1,4),i=Math.round(t/500);
    if(i>=4||Math.abs(t-500*i)>120||slots[i]){extra++;continue}
    slots[i]={t,pad};
   }
   const missed=slots.filter(x=>!x).length,correct=slots.filter((x,i)=>x?.pad===beats[i]).length;
   // Pad zero cannot match any target and keeps later hits aligned.
   return result(slots.map(hit=>hit?hit.pad+','+hit.t:'0,0'),'Совпадений — '+correct+'. Пропусков — '+missed+'. Лишних ударов — '+extra+'.');
  },
  checks:[['120 1\n380 2\n1000 1\n1620 4',contains('Совпадений — 4')],['0 1\n500 2\n501 2\n1500 4',gives('1,0 2,500 0,0 4,1500','Лишних ударов — 1')],['121 1',contains('Пропусков — 4')]]
 });
 define(138,{
  hint:'Начальная строка задаёт центр корзины от 0 до 7. Затем номер метеора 1–10 и столбец падения. Ширина корзины по одному столбцу с каждой стороны.',
  example:'0 3\n2000 1 2\n2050 1 2\n4000 2 5\n6000 3 4',
  run(events){
   const center=one(events[0].a,0,7),rocks=new Map();let duplicates=0;
   for(const {a} of events.slice(1)){
    fields(a,2);const id=int(a[0],1,10),col=int(a[1],0,7);
    if(rocks.has(id)){duplicates++;continue}
    rocks.set(id,col);
   }
   const drops=[...rocks.values()],caught=drops.filter(c=>Math.abs(c-center)<=1).length;
   return result(drops.length?[center,...drops]:'пусто','Поймано — '+caught+'. Промахов — '+(drops.length-caught)+'. Повторов — '+duplicates+'.');
  },
  checks:[['0 0\n1000 1 1\n1000 1 1\n2000 2 7',gives('0 1 7','Поймано — 1')],['0 6\n1 1 5\n2 2 7',contains('Поймано — 2')],['0 8',null]]
 });
 define(141,{
  hint:'Крен и тангаж от −45 до 45°. Каждый отсчёт действует до следующего. Сглаживание 300 мс, предупреждение от 10°, сброс ниже 2°.',
  example:'0 0 0\n100 15 0\n600 15 0\n900 0 0\n2100 0 0',
  run(events){
   let value=[0,0],filtered=[0,0],last=events[0].t,warning=false,count=0;
   for(const {t,a} of events){
    const gain=1-Math.exp(-(t-last)/300);
    filtered=filtered.map((v,i)=>v+gain*(value[i]-v));
    const tilt=Math.hypot(...filtered);
    if(!warning&&tilt>=10){count++;warning=true}
    if(tilt<2)warning=false;
    value=values(a,2,-45,45);last=t;
   }
   return result(filtered.map(Math.round),'Предупреждений — '+count+'. '+(warning?'Заметный наклон.':Math.hypot(...filtered)<2?'Равновесие.':'Ниже порога предупреждения.'));
  },
  checks:[['0 0 0\n100 35 0\n130 0 0\n1400 0 0',gives('0 0','Предупреждений — 0')],
   ['0 20 -5\n800 0 0\n2400 0 0',gives('0 0','Предупреждений — 1')],['0 12 0\n1200 12 0',contains('Заметный')]]
 });
 define(142,{
  hint:'Два геркона слева и справа, 1 означает замыкание. Первый включает станцию до срабатывания противоположного. Время в целых секундах до 20 с.',
  example:'0 0 0\n2000 1 0\n3000 0 0\n6000 1 0\n7000 0 0\n11000 0 1\n12000 0 0',
  run(events){
   let current=null,previous=[0,0],visits=0,clear=true;
   for(const {t,a} of events){
    need(t<=20000&&t%1000===0,'Шаг времени — 1000 мс, максимум 20000 мс.');
    const bits=values(a,2,0,1),edge=bits.map((b,i)=>b&&!previous[i]);
    previous=bits;
    if(!bits.some(Boolean)){clear=true;continue}
    if(edge.every(Boolean))continue;
    if(!current||current.end!=null){
     if(!clear||!edge.some(Boolean))continue;
     need(t<20000,'Оставьте хотя бы секунду для показа станции.');
     current={start:t/1000,side:edge.indexOf(true)};visits++;clear=false;
    }else if(edge[1-current.side]){
     need(t/1000>current.start,'Отправление должно быть позже прибытия.');
     current.end=t/1000;clear=false;
    }
   }
   if(!current)return result('пусто','Станция ожидает поезд.');
   return result([current.start,current.end??20],(current.side?'Справа налево.':'Слева направо.')+' Прибытий — '+visits+'. '+
    (current.end==null?'Поезд на станции, показ до 20 с.':'Отправление на '+current.end+' с.'));
  },
  checks:[['1000 1 0\n2000 0 0\n4000 1 0\n6000 0 1',gives('1 6','Прибытий — 1')],
   ['0 0 1\n3000 0 1\n5000 1 0',gives('0 5','Справа налево')],['0 1 0\n9000 1 0',gives('0 20','на станции')],['0 0 0',gives('пусто')]]
 });
 define(143,{
  hint:'Первая строка задаёт до пяти разных кодов 0–65535 в порядке слоёв. Дальше код под палочкой или «-» после удаления.',
  example:'0 38 174 509\n200 174\n250 174\n400 -\n600 820\n900 509',
  run(events){
   const list=events[0].a.map(n=>int(n,0,65535));need(list.length<=5&&new Set(list).size===list.length);
   let tag=null,reads=0,unknown=0;
   for(const {a,text} of events.slice(1)){
    if(text==='-'){tag=null;continue}
    const next=one(a,0,65535);
    if(tag===next)continue;
    tag=next;reads++;if(!list.includes(tag))unknown++;
   }
   const status=tag===null?'Метка убрана, индикатор погашен.':list.includes(tag)?'Слой '+(list.indexOf(tag)+1)+'.':'Неизвестная метка.';
   return result(tag===null?'пусто':[tag,...list],status+' Считываний — '+reads+'. Неизвестных — '+unknown+'.');
  },
  checks:[['0 4 5\n1 5\n2 5',gives('5 4 5','Считываний — 1')],['0 4 5\n1 0',contains('Неизвестная')],
   ['0 0 1\n1 0\n2 -',gives('пусто','погашен')],['0 1 1',null]]
 });
 define(145,{
  hint:'«карта» с номером письма и адресом, «дом» с номером 1–7 или «перезапуск». Повтор той же карточки не добавляет доставку.',
  example:'0 карта 10 3\n1000 дом 2\n1200 перезапуск\n1600 дом 3\n1800 карта 10 3\n1900 дом 3',
  run(events){
   let state={letters:[],route:null,last:null},restarts=0,duplicates=0;
   for(const {a} of events){
    const op=choice(a[0],['карта','дом','перезапуск']);
    if(op==='перезапуск'){fields(a,1);state=persist(state);restarts++;continue}
    if(op==='карта'){
     fields(a,3);const id=int(a[1],1,65535),to=int(a[2],1,7);
     if(state.letters.includes(id)||state.route?.id===id){duplicates++;continue}
     need(!state.route,'Сначала завершите текущую доставку.');
     state.route={id,to};state.last=null;
    }else{
     fields(a,2);const home=int(a[1],1,7);
     if(!state.route){duplicates++;continue}
     state.last=[state.route.to,home];
     if(home===state.route.to){state.letters.push(state.route.id);state.route=null}
    }
   }
   return result(state.last||'пусто','Доставлено — '+state.letters.length+'. Повторов — '+duplicates+'. Перезапусков — '+restarts+'. '+
    (state.route?'Осталось доставить письмо в дом '+state.route.to+'.':'Маршрут свободен.'));
  },
  checks:[['0 карта 7 1\n1 дом 1\n2 карта 7 1\n3 дом 1',gives('1 1','Доставлено — 1')],
   ['0 карта 1 4\n1 дом 2\n2 перезапуск',gives('4 2','дом 4')],['0 карта 4 7\n1 перезапуск\n2 дом 7',gives('7 7','Доставлено — 1')],['0 карта 1 8',null]]
 });
 define(148,{
  hint:'Два уровня давления от 0 до 100 через 100 мс. Инерция сохраняет 80 % скорости. Ничья при достижении деления 23 за один такт.',
  example:'0 100 60\n100 0 60\n200 0 60\n300 0 60\n400 0 60\n500 0 60\n600 0 60\n700 0 60\n800 0 60',
  run(events){
   cadence(events,100);
   const boats=[0,1].map(()=>({x:0,v:0,trace:[],finish:null}));
   for(const {a,t} of events)values(a,2,0,100).forEach((pressure,i)=>{
    const b=boats[i];b.trace.push(pressure);b.v=b.v*.8+pressure*.02;b.x=Math.min(23,b.x+b.v);
    if(b.x>=23&&b.finish===null)b.finish=t;
   });
   const [a,b]=boats.map(b=>b.finish??Infinity);
   const winner=Math.min(a,b)===Infinity?'Гонка продолжается.':a===b?'Ничья на '+a+' мс.':'Победитель — игрок '+(a<b?1:2)+' на '+Math.min(a,b)+' мс.';
   return result(events.length===1?'пусто':boats.map(b=>b.trace.join(',')),winner+' Дистанции — '+boats.map(b=>b.x.toFixed(1)).join(' / ')+'.');
  },
  checks:[['0 100 100\n100 100 100\n200 100 100\n300 100 100\n400 100 100',contains('Ничья на 400 мс')],
   ['0 100 100\n100 0 100\n200 0 100\n300 0 100\n400 0 100',contains('игрок 2')],['0 10 20\n150 0 0',null]]
 });
})();
