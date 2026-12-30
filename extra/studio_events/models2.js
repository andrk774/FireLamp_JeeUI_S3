// Recordings from workbench, nature and public displays. Each replay owns its
// state. Time in the journal always refers to the same monotonic millisecond axis.
(()=>{
  const blank="пусто";
  const fields=(a,n)=>need(a.length===n,"Проверьте количество полей в строке.");
  const result=(v,note)=>({raw:Array.isArray(v)?v.join(" "):String(v),note});
  const raw=s=>r=>r.raw===s;
  const has=s=>r=>r.note.includes(s);
  const ints=(a,n,lo,hi)=>{fields(a,n);return a.map(x=>int(x,lo,hi))};
  function key(s){
    need(/^[a-zа-яё0-9_-]{1,32}$/i.test(s),"Укажите метку длиной до 32 букв, цифр или знаков _ и -.");
    return s;
  }
  function date(s){
    const ms=Date.parse(s+"T00:00:00Z");
    need(/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===s,"Проверьте календарную дату.");
    return ms/86400000;
  }
  // Shortest signed step, preserving the sign in the ambiguous half-turn case.
  const turn=(from,to)=>{const d=to-from;return d>180?d-360:d< -180?d+360:d};

  define(159,{
    hint:"Старт имя слои, слой имя номер, пауза имя, дальше имя или отмена имя. Номера слоёв накопительные.",
    example:"0 старт Лиса 40\n100 слой Лиса 12\n200 пауза Лиса\n400 отмена Лиса\n500 старт Слон 80\n600 слой Слон 42",
    run(events){
      const jobs=new Map();let active=null;
      for(const {a} of events){
        const [op,id,n]=a;
        fields(a,["старт","слой"].includes(op)?3:2);
        key(id);
        if(op==="старт"){
          need(!jobs.has(id)&&!active,"Закончите текущее задание и задайте новое имя.");
          active={done:0,total:int(n,1,50000),status:"печать"};jobs.set(id,active);continue;
        }
        const j=jobs.get(id);
        need(j&&j===active,"Укажите активное задание.");
        if(op==="отмена"){j.status="отменено";active=null}
        else if(op==="пауза"&&j.status==="печать")j.status="пауза";
        else if(op==="дальше"&&j.status==="пауза")j.status="печать";
        else{
          need(op==="слой"&&j.status==="печать","Продолжите печать перед новым слоем.");
          j.done=int(n,j.done,j.total);
          if(j.done===j.total){j.status="готово";active=null}
        }
      }
      const j=[...jobs.values()].at(-1);
      return result(j.status==="отменено"?blank:[j.done,j.total],[...jobs].map(([id,x])=>id+" "+x.done+"/"+x.total+" ("+x.status+")").join(", "));
    },
    checks:[["0 старт a 2\n1 слой a 1\n2 отмена a\n3 старт b 3",raw("0 3")],["0 старт a 3\n1 пауза a\n2 слой a 2",null],["0 старт a 1\n1 слой a 1",has("готово")]]
  });

  define(162,{
    hint:"Зажим 1–3 и выдержка в минутах, снять номер, рестарт или итог. При рестарте восстанавливаются сроки окончания.",
    example:"0 зажим 1 30\n30000 зажим 2 12\n50000 зажим 3 5\n60000 снять 3\n65000 рестарт\n180000 итог",
    run(events){
      let due=[0,0,0],saved="",early=0,boots=0;
      for(const {t,a} of events){
        const [op,k,m]=a;
        if(op==="рестарт"||op==="итог"){
          fields(a,1);
          if(op==="рестарт"){due=saved?JSON.parse(saved):[0,0,0];boots++}
          continue;
        }
        fields(a,op==="зажим"?3:2);
        const i=int(k,1,3)-1;
        if(op==="зажим"){need(due[i]<=t,"Зажим уже занят.");due[i]=t+int(m,1,60)*60000}
        else{need(op==="снять"&&due[i]>0,"Зажим не установлен.");if(t<due[i])early++;due[i]=0}
        saved=JSON.stringify(due);
      }
      const left=due.map(x=>Math.max(0,Math.ceil((x-events.at(-1).t)/60000)));
      return result(left,"Осталось минут "+left.join(", ")+". Досрочно снято "+early+". Перезапусков "+boots+".");
    },
    checks:[["0 зажим 1 2\n0 зажим 2 5\n60000 рестарт\n120000 итог",raw("0 3 0")],["0 зажим 3 1\n59999 снять 3",has("снято 1")],["0 зажим 2 0",null]]
  });

  define(164,{
    hint:"Тара или вес и два показания в граммах 0–100000. Разность равна правой массе минус левая.",
    example:"0 тара 50 70\n300 вес 230 250\n600 вес 230 259",
    run(events){
      let zero=[0,0],mass=null;
      for(const {a} of events){
        const v=ints(a.slice(1),2,0,100000);
        if(a[0]==="тара"){zero=v;mass=null;continue}
        need(a[0]==="вес","Используйте «тара» или «вес».");
        mass=v.map((x,i)=>x-zero[i]);
        need(Math.min(...mass)>=0,"Масса ниже тары. Повторите установку нуля.");
      }
      if(!mass)return result([0,0],"Тара учтена. Положите груз на чаши.");
      const d=mass[1]-mass[0];
      return result(mass,d===0?"Чаши уравновешены.":(d>0?"Справа тяжелее на ":"Слева тяжелее на ")+Math.abs(d)+" г.");
    },
    checks:[["0 тара 1 2\n1 вес 11 12",has("уравновешены")],["0 вес 7 3",has("Слева тяжелее на 4")],["0 вес 100001 0",null]]
  });

  define(165,{
    hint:"Импульс означает один оборот. Итог задаёт конец записи. Отсекаются интервалы короче 20 мс, остановка через 3 с без импульсов.",
    example:"0 импульс\n4 импульс\n500 импульс\n1000 импульс\n1050 итог",
    run(events){
      let pulses=[],bounce=0;
      for(const {t,text} of events){
        if(pulses.length&&t-pulses.at(-1)>=3000)pulses=[];
        if(text==="итог")continue;
        need(text==="импульс","Отметьте «импульс» или «итог».");
        if(pulses.length&&t-pulses.at(-1)<20){bounce++;continue}
        pulses.push(t);
        while(pulses.length>120||t-pulses[0]>60000)pulses.shift();
      }
      const rpm=pulses.length<2?0:60000*(pulses.length-1)/(pulses.at(-1)-pulses[0]);
      return result(rpm?pulses.map(t=>t-pulses[0]):blank,rpm.toFixed(1)+" об/мин. Отброшено импульсов "+bounce+".");
    },
    checks:[["0 импульс\n5 импульс\n500 импульс",r=>r.raw==="0 500"&&has("120.0 об/мин")(r)],["0 импульс\n500 импульс\n3500 итог",raw(blank)],["0 100",null]]
  });

  define(173,{
    hint:"Состояние контакта 1 или 0 при переходе. Команда «итог» завершает запись. Шкала 1 мс, до 120 мс. Разрыв короче 5 мс считается дребезгом.",
    example:"0 1\n4 0\n5 1\n16 0\n23 1\n35 итог",
    run(events){
      const start=events[0].t;
      let state="",bits="";
      for(const {t,text} of events){
        need(t-start<120,"Запишите не более 120 мс.");
        bits+=state.repeat(t-start-bits.length);
        if(text==="итог")need(state,"Укажите начальный уровень.");
        else{need(text==="1"||text==="0","Укажите цифровой уровень 1 или 0.");state=text}
      }
      bits+=state;
      if(bits.length<2)return result(blank,"Начальный уровень "+state+". Ожидание перехода или конца записи.");
      const gaps=[...bits.matchAll(/0+/g)];
      const marks=gaps.map(g=>(g[0].length<5?"дребезг ":"разрыв ")+(g.index+start)+" мс ("+g[0].length+" мс)");
      return result([1000,bits],marks.join(", ")||"Контакт непрерывен.");
    },
    checks:[["0 1\n2 0\n4 1\n5 итог",r=>r.raw==="1000 110011"&&has("дребезг 2")(r)],["0 1\n1 0\n6 1",has("разрыв 1")],["0 1\n120 итог",null]]
  });

  define(174,{
    hint:"Сначала шаг в градусах, затем по одному углу 0–360°. Изменение между замерами до 180°. Пропущенные сектора учитываются отдельно.",
    example:"0 шаг 45\n0 350\n100 360\n110 0\n250 95\n350 44",
    run(events){
      const [first,...rest]=events;fields(first.a,2);
      const d=int(first.a[1],1,360);
      need(first.a[0]==="шаг"&&360%d===0,"Выберите шаг, на который делится 360.");
      if(!rest.length)return result(blank,"Задан шаг "+d+"°. Ожидание первого угла.");
      let last=null,changes=0,skips=0,back=0;
      for(const {a} of rest){
        const angle=ints(a,1,0,360)[0]%360;
        if(last!==null&&d!==360){
          const steps=Math.floor((last+turn(last,angle))/d)-Math.floor(last/d);
          if(steps){changes++;skips+=Math.abs(steps)-1;if(steps<0)back++}
        }
        last=angle;
      }
      return result([last,d],"Смен фона "+changes+", из них назад "+back+". Пропущено позиций "+skips+".");
    },
    checks:[["0 шаг 45\n1 359\n2 360\n3 0",has("Смен фона 1")],["0 шаг 45\n1 100\n2 10",r=>has("назад 1")(r)&&has("позиций 1")(r)],["0 шаг 13\n1 30",null]]
  });

  define(175,{
    hint:"Жетон проекта 1–4, «простой» или «итог». Время до следующей отметки учитывается один раз, шкала показывает полные минуты.",
    example:"0 1\n30000 1\n600000 простой\n900000 2\n1500000 3\n1800000 итог",
    run(events){
      const spent=[0,0,0,0],start=events[0].t;
      let token=0,last=start,sessions=0;
      for(const {t,text} of events){
        need(t-start<=86400000,"Ограничьте запись одними сутками.");
        if(token)spent[token-1]+=t-last;
        const next=["простой","итог"].includes(text)?0:int(text,1,4);
        if(next&&next!==token)sessions++;
        token=next;last=t;
      }
      const v=spent.map((ms,i)=>ms>=60000?(i+1)+","+Math.floor(ms/60000):"").filter(Boolean);
      return result(v.length?v:blank,"Сеансов "+sessions+". Секунд по проектам "+spent.map(x=>x/1000).join(", ")+".");
    },
    checks:[["0 1\n100 1\n60000 простой\n120000 итог",r=>r.raw==="1,1"&&has("Сеансов 1")(r)],["0 простой\n60000 итог",raw(blank)],["0 5",null]]
  });

  define(177,{
    hint:"Три пары период в мс и начальная фаза в градусах. Далее «отсчёт». При нулевой фазе маятник в центре. В ролике показаны периоды, в расчёте учтены фазы.",
    example:"0 1600 0 1850 90 2100 180\n800 отсчёт\n800 отсчёт\n3200 отсчёт",
    run(events){
      const [first,...rest]=events;fields(first.a,6);
      const p=[0,2,4].map(i=>int(first.a[i],1000,6000));
      const phase=[1,3,5].map(i=>int(first.a[i],0,359));
      const count=phase.map(x=>x%180===0?1:0);
      const sector=(i,t)=>Math.floor(((t-first.t)*360+phase[i]*p[i])/(180*p[i]));
      let last=first.t;
      for(const {t,text} of rest){
        need(text==="отсчёт"&&t-first.t<=86400000,"Добавьте отсчёт в пределах суток.");
        for(let i=0;i<3;i++)count[i]+=sector(i,t)-sector(i,last);
        last=t;
      }
      return result(p,"Проходов через центр с начального момента "+count.join(", ")+".");
    },
    checks:[["0 1000 0 1000 90 1000 180\n500 отсчёт\n500 отсчёт",has("2, 1, 2")],["0 1000 0 2000 0 3000 0\n1000 отсчёт",has("3, 2, 1")],["0 900 0 1000 0 1000 0\n1 отсчёт",null]]
  });

  define(180,{
    hint:"Два целых значения потока от −10 до 10. Положительные направления вправо и вниз. «Обрыв» и 2 с без данных до «итог» гасят движение.",
    example:"0 2 0\n500 обрыв\n3000 4 -2\n3100 итог",
    run(events){
      let v=null,at=0;
      for(const {t,a,text} of events){
        if(text==="обрыв"||t-at>=2000)v=null;
        if(text!=="итог"&&text!=="обрыв"){v=ints(a,2,-10,10);at=t}
      }
      const [x,y]=v||[0,0],direction=[x>0?"вправо":x<0?"влево":"",y>0?"вниз":y<0?"вверх":""].filter(Boolean);
      return result([x,y],direction.length?"Поток "+direction.join(" и ")+", скорость "+Math.hypot(x,y).toFixed(1)+".":v?"Штиль.":"Нет свежих данных. Движение остановлено.");
    },
    checks:[["0 -3 4",has("влево и вниз")],["0 10 0\n2000 итог",raw("0 0")],["0 12 0",null]]
  });

  define(183,{
    hint:"Частота тона и первой трубки в Гц, от 20 до 5000. Для тишины введите 0 и частоту первой трубки. Восемь соседних полутонов. Базовая частота задаётся целым числом.",
    example:"0 339.66 330\n200 339.67 330\n400 0 330\n600 440 330",
    run(events){
      let display=blank;const notes=[];
      for(const {a} of events){
        fields(a,2);
        const f=num(a[0],0,5000),base=int(a[1],20,5000);
        need(!f||f>=20,"Минимальная частота тона 20 Гц.");
        const n=f?Math.round(12*Math.log2(f/base)):-1;
        const on=n>=0&&n<8;
        notes.push(on?n+1:f?"вне ряда":"тишина");
        // Studio accepts integer Hertz. Use a precise reference pair to encode
        // the chosen semitone even when input lies on a fractional boundary.
        display=on?[Math.round(440*2**(n/12)),440]:blank;
      }
      return result(display,"Трубки по порядку "+notes.join(" → ")+".");
    },
    checks:[["0 339.66 330\n1 339.67 330",has("1 → 2")],["0 440 440\n1 0 440",raw(blank)],["0 440 0",null]]
  });

  define(186,{
    hint:"Уровень 0–100 или «пауза» на сетке 100 мс. До 120 отсчётов. За шаг атака добавляет до 25 единиц, спад убирает до 10, пауза сразу гасит столбцы.",
    example:"0 0\n100 100\n500 50\n900 0\n1400 пауза\n1700 70\n2200 0",
    run(events){
      const start=events[0].t,steps=new Map();
      for(const {t,text} of events){
        need((t-start)%100===0&&t-start<=11900,"Выберите интервал 100 мс и длительность до 11,9 с.");
        steps.set(t-start,text==="пауза"?null:int(text,0,100));
      }
      const v=[];let level=0,target=0;
      for(let t=0;t<=events.at(-1).t-start;t+=100){
        if(steps.has(t))target=steps.get(t);
        level=target===null?0:level+clamp(target-level,-10,25);
        v.push(level);
      }
      return result(v,"Пик "+Math.max(...v)+" %. Последний уровень "+v.at(-1)+" %.");
    },
    checks:[["0 100\n400 0\n500 пауза",raw("25 50 75 100 90 0")],["0 0\n100 100\n200 0",raw("0 25 15")],["0 100\n150 0",null]]
  });

  define(189,{
    hint:"В первой строке после времени укажите до 100 байтов рисунка в HEX. Далее «+» или «-» на импульс колеса и «стоп». Первый плюс открывает левый столбец.",
    example:"0 18 24 42 81 42 24 18\n100 +\n200 +\n300 +\n400 -\n450 стоп",
    run(events){
      const [first,...rest]=events,cols=first.a,seq=[];
      need(cols.length<=100&&cols.every(x=>/^[0-9a-f]{2}$/i.test(x)),"Укажите байты из двух цифр HEX.");
      let x=-1,stopped=false;
      for(const {text} of rest){
        if(text==="стоп"){stopped=true;continue}
        need(!stopped&&(text==="+"||text==="-"),"После остановки начните новую запись.");
        const next=x+(text==="+"?1:-1);
        if(next>=0&&next<cols.length){x=next;seq.push(cols[x])}
      }
      need(seq.length<=100,"До 100 перемещений за выдержку.");
      return result(seq.length?seq:blank,(stopped?"Остановка. ":"")+"Столбец "+(x+1)+" из "+cols.length+". Показано "+seq.length+".");
    },
    checks:[["0 11 22 44\n1 +\n2 +\n3 -\n4 стоп",raw("11 22 11")],["0 01 02\n1 +\n2 стоп",has("Столбец 1 из 2")],["0 0X\n1 +",null]]
  });

  define(194,{
    hint:"Уровень шума 0–100 или «пропуск». Кольца от центра показывают последние четыре секунды от старшей к новой. Пустые интервалы погашены.",
    example:"0 20\n500 60\n1000 90\n2100 пропуск\n3050 12\n4100 55",
    run(events){
      const last=Math.floor(events.at(-1).t/1000),sum=[0,0,0,0],n=[0,0,0,0];
      for(const {t,text} of events){
        if(text==="пропуск")continue;
        const v=int(text,0,100),i=3+Math.floor(t/1000)-last;
        if(i>=0){sum[i]+=v;n[i]++}
      }
      return result(sum.map((x,i)=>n[i]?Math.round(x/n[i]):0),"Отсчётов по секундам "+n.join(", ")+". Интервалов без записи "+n.filter(x=>!x).length+".");
    },
    checks:[["0 90\n999 10\n1000 33\n3000 10",raw("50 33 0 10")],["0 55\n4000 пропуск",raw("0 0 0 0")],["0 -1",null]]
  });

  define(196,{
    hint:"Три уровня Холла 0–1023. Новая жила включается при перевесе от 20 единиц. При максимуме ниже 10 все три гаснут.",
    example:"0 200 190 2\n30 198 200 1\n60 185 210 0\n90 201 200 3",
    run(events){
      let active=-1,switches=0;
      for(const {a} of events){
        const v=ints(a,3,0,1023),top=Math.max(...v),i=v.indexOf(top);
        const next=top<10?-1:active<0||top-v[active]>=20?i:active;
        if(next!==active&&next>=0)switches++;
        active=next;
      }
      return result(active<0?blank:[0,1,2].map(i=>i===active?1:0),"Включений "+switches+". "+(active<0?"Поле слабое.":"Активна жила "+(active+1)+"."));
    },
    checks:[["0 50 20 0\n5 40 59 0",raw("1 0 0")],["0 50 20 0\n5 40 60 0",raw("0 1 0")],["0 1 2 3",raw(blank)],["0 2 1024 0",null]]
  });

  define(199,{
    hint:"Углы всех пластин от 0 до 359° в каждом отсчёте. Лицевая сторона светится при угле меньше 90° или больше 270°.",
    example:"0 0 88 180 270\n300 90 91 270 271\n600 91 269 271 359",
    run(events){
      const count=events[0].a.length,flips=Array(count).fill(0);
      need(count>=2&&count<=120,"Укажите углы 2–120 пластин.");
      const front=x=>x<90||x>270;
      let previous;
      for(const {a} of events){
        const v=ints(a,count,0,359);
        if(previous)v.forEach((x,i)=>{if(front(x)!==front(previous[i]))flips[i]++});
        previous=v;
      }
      return result(previous,"Лицевых сторон "+previous.filter(front).length+". Переходов по пластинам "+flips.join(", ")+".");
    },
    checks:[["0 89 271\n1 90 270",has("Лицевых сторон 0. Переходов по пластинам 1, 1")],["0 0 180\n1 359 180",has("пластинам 0, 0")],["0 0 30\n2 30",null]]
  });

  define(200,{
    hint:"Угол энкодера в градусах 0–360. Между отсчётами поворот до 180°. Суммарный ход сохраняется при переходе через ноль.",
    example:"0 340\n100 355\n200 0\n300 17\n400 12\n500 358",
    run(events){
      let pos=null,sum=0,dir=0,reversals=0;
      for(const {text} of events){
        const x=int(text,0,360)%360;
        if(pos!==null&&x!==pos){
          const d=turn(pos,x);
          if(dir&&dir!==Math.sign(d))reversals++;
          dir=Math.sign(d);sum+=d;
        }
        pos=x;
      }
      return result(pos,"Поворот "+sum+"°. Смен направления "+reversals+".");
    },
    checks:[["0 359\n1 0\n2 1",r=>r.raw==="1"&&has("Поворот 2°")(r)],["0 0\n1 359\n2 359\n3 0",has("Смен направления 1")],["0 361",null]]
  });

  define(203,{
    hint:"Название образца по таблице карманов. 1 клён, 2 дуб, 3 берёза. Незнакомая метка гасит световоды.",
    example:"0 клён\n300 осина\n600 дуб\n1000 берёза",
    run(events){
      const table=["клён","дуб","берёза"];
      let index=0,unknown=0;
      for(const {a} of events){
        fields(a,1);index=1+table.indexOf(key(a[0]).toLowerCase().replace(/^клен$/,"клён").replace(/^береза$/,"берёза"));
        if(!index)unknown++;
      }
      return result(index||blank,(index?"Карман "+index+", "+table[index-1]+".":"Выбор сброшен.")+" Неизвестных меток "+unknown+".");
    },
    checks:[["0 дуб\n1 вяз",raw(blank)],["0 вяз\n1 Береза",r=>r.raw==="3"&&has("меток 1")(r)],["0 дуб клён",null]]
  });

  define(205,{
    hint:"Посев или всход, номер ячейки 1–6 и дата ГГГГ-ММ-ДД. Срок от 1 до 21 дня. «Рестарт» загружает сохранённый календарь.",
    example:"0 посев 1 2028-02-28\n0 посев 2 2028-02-27\n100 всход 1 2028-03-02\n200 рестарт\n300 всход 2 2028-03-04",
    run(events){
      let cells=Array(6).fill(null),saved=JSON.stringify(cells),duplicates=0;
      for(const {a,text} of events){
        if(text==="рестарт"){cells=JSON.parse(saved);continue}
        fields(a,3);
        const i=int(a[1],1,6)-1,day=date(a[2]),c=cells[i];
        if(a[0]==="посев"){
          if(c&&day===c.day){duplicates++;continue}
          need(!c||(c.days&&day>c.day+c.days),"Эта ячейка ещё занята.");
          cells[i]={day,days:0};
        }else{
          need(a[0]==="всход"&&c,"Сначала укажите дату посева.");
          const days=day-c.day;
          need(days>=1&&days<=21,"Укажите дату через 1–21 день после посева.");
          if(c.days){need(c.days===days,"Уже записана другая дата всхода.");duplicates++;continue}
          c.days=days;
        }
        saved=JSON.stringify(cells);
      }
      const days=cells.map(c=>c?.days||0);
      return result(days,"Взошло ячеек "+days.filter(Boolean).length+". Исключено повторов "+duplicates+".");
    },
    checks:[["0 посев 1 2028-02-28\n1 рестарт\n2 всход 1 2028-03-01\n3 всход 1 2028-03-01",r=>r.raw==="2 0 0 0 0 0"&&has("повторов 1")(r)],["0 посев 1 2027-02-29",null],["0 всход 2 2026-03-03",null]]
  });

  define(209,{
    hint:"Время от полуночи в мс. «Визит» приходит от датчика, «обрыв» отключает передачу, «связь» догружает журнал. Новый визит после 5 с тишины.",
    example:"0 обрыв\n60000 визит\n60008 визит\n61500 визит\n68000 визит\n70000 связь\n3600000 визит",
    run(events){
      const visits=[],sent=new Set();let online=true,last=-Infinity,bounce=0,repeat=0;
      for(const {t,text} of events){
        need(t<86400000,"Используйте журнал одних суток.");
        if(text==="обрыв")online=false;
        else if(text==="связь")online=true;
        else{
          need(text==="визит","Укажите «визит», «обрыв» или «связь».");
          if(t-last<80)bounce++;
          else if(t-last<5000)repeat++;
          else visits.push(t);
          last=t;
        }
        if(online)for(const stamp of visits)sent.add(stamp);
      }
      return result(visits.length?visits.map(t=>Math.floor(t/60000)):blank,"Посещений "+visits.length+", дребезг "+bounce+", повторы "+repeat+". Передано "+sent.size+", в очереди "+(visits.length-sent.size)+".");
    },
    checks:[["0 обрыв\n1 визит\n20 визит\n1000 визит\n6000 визит\n6100 связь\n6200 связь",r=>r.raw==="0 0"&&has("Передано 2, в очереди 0")(r)],["0 обрыв\n3600000 визит",has("в очереди 1")],["86400000 визит",null]]
  });

  define(210,{
    hint:"Четыре амплитуды 0–100 по порядку север, восток, юг, запад. При равном максимуме или тишине сектор не выбирается.",
    example:"0 0 0 0 0\n500 10 40 40 12\n1000 12 40 75 12",
    run(events){
      const points=["север","восток","юг","запад"],history=[];
      let v;
      for(const {a} of events){
        v=ints(a,4,0,100);
        const max=Math.max(...v),top=v.indexOf(max);
        if(!max||top!==v.lastIndexOf(max)){history.push(max?"равенство":"тишина");v=null}
        else history.push(points[top]);
      }
      return result(v||blank,"Направления по записи "+history.join(" → ")+".");
    },
    checks:[["0 10 12 12 1",raw(blank)],["0 10 12 1 1\n1 0 0 0 0",has("восток → тишина")],["0 1 3 4 101",null]]
  });

  define(211,{
    change(a,b,d){return "Изменение "+(10*(b-a)/d).toFixed(2)+" мм"},
    hint:"Диаметр бутона и длина эталона 10 мм в пикселях, затем координаты эталона X Y. Ноль означает отсутствие бутона. Сдвиг более 3 пикселей исключает кадр.",
    example:"0 30 60 20 30\n100 0 60 20 30\n200 80 60 40 30\n300 90 90 21 30",
    run(events){
      let first=null,end=0,n=0,missing=0,shift=0;
      for(const {a} of events){
        const [d,r,x,y]=ints(a,4,0,10000);
        need(r>0,"Укажите ненулевую длину эталона.");
        if(!d){missing++;continue}
        if(!first)first={d,r,x,y};
        if(Math.hypot(first.x-x,first.y-y)>3){shift++;continue}
        n++;end=d*first.r/r;
      }
      const note="Принято кадров "+n+", без бутона "+missing+", со сдвигом "+shift+".";
      if(n<2)return result(blank,note+" Нужны два устойчивых кадра.");
      need(end>=1&&end<=10000,"Проверьте масштаб эталона.");
      return result([first.d,end,first.r],note+" "+this.change(first.d,end,first.r)+".");
    },
    checks:[["0 10 20 0 0\n1 50 20 4 0\n2 40 40 0 0",r=>r.raw==="10 20 20"&&has("со сдвигом 1")(r)],["0 0 1 3 4",raw(blank)],["0 10 0 1 1",null]]
  });

  define(212,{
    hint:"Дата ГГГГ-ММ-ДД и влажность в целых процентах. Ошибки датчика пропускаются, при смене даты начинается новый диапазон.",
    example:"0 2026-08-10 42\n100 2026-08-11 54\n200 2026-08-11 ошибка\n300 2026-08-11 76\n400 2026-08-11 47",
    run(events){
      let day=-Infinity,low,high,rejected=0,n=0;
      for(const {a} of events){
        fields(a,2);const d=date(a[0]);
        need(d>=day,"Даты должны идти по порядку.");
        if(d!==day){day=d;low=101;high=-1;n=0}
        if(!/^\d+$/.test(a[1])||+a[1]>100){rejected++;continue}
        low=Math.min(low,+a[1]);high=Math.max(high,+a[1]);n++;
      }
      return result(n?[low,high]:blank,"За дату "+events.at(-1).a[0]+" принято "+n+". Всего ошибок "+rejected+".");
    },
    checks:[["0 2026-01-01 83",raw("83 83")],["0 2026-01-01 20\n1 2026-01-02 101\n2 2026-01-02 70",raw("70 70")],["0 2025-02-29 50",null]]
  });

  define(217,{
    hint:"Осмотр и длительность 1–15 с, затем «итог». Повтор блокируется до окончания и ещё на 30 с. Это имитация таймера.",
    example:"0 осмотр 6\n1000 осмотр 10\n6000 итог\n9000 осмотр 1\n37000 осмотр 4",
    run(events){
      let end=-Infinity,blocked=0,starts=0;
      for(const {t,a,text} of events){
        if(text==="итог")continue;
        fields(a,2);need(a[0]==="осмотр","Укажите «осмотр» и секунды.");
        const sec=int(a[1],1,15);
        if(t<end+30000){blocked++;continue}
        end=t+1000*sec;starts++;
      }
      const left=Math.max(0,end-events.at(-1).t);
      return result(left?Math.ceil(left/1000):blank,(left?"До выключения "+left+" мс.":"Свет выключен.")+" Запусков "+starts+", заблокировано "+blocked+".");
    },
    checks:[["0 осмотр 1\n1000 итог",raw(blank)],["0 осмотр 2\n31999 осмотр 4\n32000 осмотр 3",r=>r.raw==="3"&&has("заблокировано 1")(r)],["0 осмотр 16",null]]
  });

  define(232,{
    hint:"Запрос номер столика 1–8, отмена номер или «ответ» первому в очереди. Одновременные запросы идут в порядке строк.",
    example:"0 запрос 4\n0 запрос 2\n10 запрос 4\n500 запрос 8\n700 отмена 2\n900 ответ",
    run(events){
      const q=[];let duplicates=0,answers=0;
      for(const {a,text} of events){
        if(text==="ответ"){need(q.length,"Очередь пуста.");q.shift();answers++;continue}
        fields(a,2);
        const id=int(a[1],1,8),i=q.indexOf(id);
        if(a[0]==="запрос"){if(i<0)q.push(id);else duplicates++}
        else{need(a[0]==="отмена","Используйте «запрос», «отмена» или «ответ».");if(i>=0)q.splice(i,1)}
      }
      return result(q.length?q:0,"Ответов "+answers+", повторов "+duplicates+". "+(q.length?"Микрофон столику "+q[0]+".":"Очередь пуста."));
    },
    checks:[["0 запрос 8\n0 запрос 3\n0 запрос 8",raw("8 3")],["0 запрос 1\n1 отмена 1",raw("0")],["0 ответ",null]]
  });

  define(233,{
    hint:"Метка NFC из тестовой таблицы А1–А8 или Б1–Б8. Буква задаёт команду, цифра участника. Показан герб последней распознанной команды.",
    example:"0 А1\n20 А1\n100 Б2\n200 Б4\n300 Б1",
    run(events){
      const roster=new Map(),teams=new Map();
      for(const team of ["А","Б"]){
        teams.set(team,new Set());
        for(let n=1;n<=8;n++)roster.set(team+n,{team,n});
      }
      let selected=null,unknown=0,repeated=0;
      for(const {a} of events){
        fields(a,1);
        const found=roster.get(key(a[0]).toUpperCase());
        if(!found){unknown++;continue}
        selected=teams.get(found.team);
        if(selected.has(found.n))repeated++;
        selected.add(found.n);
      }
      return result(selected?[...selected]:blank,"Команда А — "+teams.get("А").size+", команда Б — "+teams.get("Б").size+". Повторов "+repeated+", неизвестных "+unknown+".");
    },
    checks:[["0 А2\n1 А2\n2 Б2",r=>r.raw==="2"&&has("Команда А — 1, команда Б — 1")(r)],["0 Z3",raw(blank)],["0 Б1\n1 Б1",has("Повторов 1")]]
  });

  define(235,{
    hint:"Метка музейной модели. «Кодекс» — 1200 год, «призма» — 1666, «луноход» — 1970. При снятии предмета введите «нет».",
    example:"0 кодекс\n500 нет\n1000 призма\n1100 макет\n1700 луноход",
    run(events){
      const objects=new Map([["кодекс",1200],["призма",1666],["луноход",1970]]);
      let item=null,changed=0,unknown=0;
      for(const {a} of events){
        fields(a,1);const tag=key(a[0]).toLowerCase();
        if(!objects.has(tag)){item=null;if(tag!=="нет")unknown++;continue}
        if(item!==tag)changed++;
        item=tag;
      }
      const year=objects.get(item),era=year<1500?"Средневековье":year<1900?"Новое время":"Новейшее время";
      return result(item?[[...objects.keys()].indexOf(item)+1,...objects.values()]:blank,(item?era+", "+year+" г.":"Предмет не выбран.")+" Выборов "+changed+", неизвестных "+unknown+".");
    },
    checks:[["0 призма\n10 кодекс",r=>r.raw==="1 1200 1666 1970"&&has("Средневековье")(r)],["0 призма\n1 камень",raw(blank)],["0 луноход",has("1970")]]
  });

  define(236,{
    hint:"Каждая строка после времени задаёт новый титр до 24 знаков. «Убрать» очищает табло. Повтор текста сохраняет текущую фразу.",
    example:"0 Свет и цвет\n1200 Три канала RGB\n1800 убрать\n2000 Перерыв 10 минут",
    run(events){
      let caption="",updates=0,at=0;
      for(const {text,t} of events){
        need(text.length<=24&&!text.includes("/"),"До 24 знаков без косой черты на один титр.");
        const next=text==="убрать"?"":text;
        if(next!==caption){caption=next;updates++;at=t}
      }
      return result(caption?"1 "+caption:blank,(caption?"Последний титр с "+at+" мс.":"Табло погашено.")+" Изменений "+updates+".");
    },
    checks:[["0 Привет\n50 Вопросы залу\n60 Вопросы залу",r=>r.raw==="1 Вопросы залу"&&has("с 50 мс")(r)],["0 Свет\n500 убрать",raw(blank)],["0 А/Б",null]]
  });

  define(237,{
    hint:"Старт, длительность 2–20 секунд и задержка затвора 0–1000 мс. «Отмена» прерывает отсчёт, «итог» продвигает модель. Затвор имитируется.",
    example:"0 старт 2 80\n500 отмена\n1000 старт 5 100\n6000 итог\n6100 итог\n6100 итог",
    run(events){
      let shot=null,exposure=null,frames=0,zeros=0,stops=0;
      for(const {t,text,a} of events){
        if(shot&&!shot.zero&&t>=shot.due){zeros++;shot.zero=true}
        if(shot&&t>=shot.due+shot.delay){frames++;exposure=shot;shot=null}
        if(text==="итог")continue;
        if(text==="отмена"){if(shot){shot=null;stops++}continue}
        fields(a,3);
        need(a[0]==="старт"&&!shot,"Дождитесь затвора или отмените отсчёт.");
        const sec=int(a[1],2,20);
        shot={start:t,sec,due:t+sec*1000,delay:int(a[2],0,1000),zero:false};
      }
      const now=events.at(-1).t;
      // Keep the single point through the shutter delay and at the exact exposure.
      const active=shot||(exposure&&now===exposure.due+exposure.delay?exposure:null);
      const note="Нулевых отметок "+zeros+", снимков "+frames+", отмен "+stops+"."+
        (shot?" До затвора "+(shot.due+shot.delay-now)+" мс.":"");
      if(!active)return result(blank,note);
      const frame=Math.min(active.sec*10,Math.floor((now-active.start)/100));
      return {...result(active.sec,note),frame};
    },
    checks:[["0 старт 2 100\n2000 итог\n2000 итог\n2099 итог",has("отметок 1, снимков 0")],["0 старт 2 0\n2000 итог\n2000 итог",has("отметок 1, снимков 1")],["0 старт 2 10\n1999 отмена\n3000 итог",has("снимков 0, отмен 1")],["0 старт 1 0",null]]
  });

  define(238,{
    hint:"Координаты планшета X Y от 0 до 1000. «Готово» проверяет росчерк в этом журнале. Для сохранения нажмите «В галерею». Повторы объединяются после приведения к 16 × 12.",
    example:"0 0 800\n50 200 120\n90 480 900\n140 850 20\n200 готово\n250 готово",
    run(events){
      const gallery=new Set();
      let path=[],last="",repeated=0;
      for(const {a,text} of events){
        if(text==="готово"){
          if(!path.length&&last){repeated++;continue}
          need(path.length>=2,"Для росчерка нужны две разные точки.");
          last=path.join(" ");if(gallery.has(last))repeated++;
          gallery.add(last);path=[];continue;
        }
        const [x,y]=ints(a,2,0,1000);
        const pixel=Math.round(x*15/1000)+","+Math.round(y*11/1000);
        if(pixel!==path.at(-1))path.push(pixel);
        need(path.length<=50,"Максимум 50 точек на один росчерк.");
      }
      return result(path.length>=2?path:last||blank,"В галерее "+gallery.size+", повторов "+repeated+". Точек в черновике "+path.length+".");
    },
    checks:[["0 0 0\n1 1000 1000\n2 готово\n3 готово",r=>r.raw==="0,0 15,11"&&has("В галерее 1, повторов 1")(r)],["0 0 0\n1 1000 1000\n2 готово\n3 1 1\n4 999 999\n5 готово",has("повторов 1")],["0 1001 0",null]]
  });

  define(240,{
    hint:"Напряжение в В и ток в мА от первой до последней точки за 60 с. Предел мощности 50000 мВт. Между отсчётами мощность меняется линейно.",
    example:"0 5 100\n7000 5 150\n22500 5 90\n49000 4 100\n60000 5 80",
    run(events){
      const start=events[0].t,energy=Array(6).fill(0);
      let previous=null;
      for(const {a,t} of events){
        fields(a,2);
        const ms=t-start,p=num(a[0],0,100)*num(a[1],0,50000);
        need(p<=50000&&ms<=60000,"Проверьте длительность и предел мощности.");
        if(previous){
          const x=previous.ms,y=previous.p;
          need(ms>x,"Каждой паре измерений нужно своё время.");
          const at=n=>y+(p-y)*(n-x)/(ms-x);
          for(let b=0;b<6;b++){
            const left=Math.max(x,b*10000),right=Math.min(ms,(b+1)*10000);
            if(right>left)energy[b]+=(at(left)+at(right))*(right-left)/2;
          }
        }
        previous={ms,p};
      }
      const joules=energy.reduce((a,b)=>a+b,0)/1e6;
      const complete=previous.ms===60000;
      return result(complete?energy.map(e=>e/10000):blank,(complete?"Энергия за минуту ":"Неполная минута. Накоплено ")+joules.toFixed(4)+" Дж.");
    },
    checks:[["0 5 100\n12345 5 100\n60000 5 100",r=>r.raw==="500 500 500 500 500 500"&&has("30.0000 Дж")(r)],["0 1 0\n15000 1 150\n60000 1 600",r=>r.raw==="50 150 250 350 450 550"&&has("18.0000 Дж")(r)],["0 5 100\n0 4 10",null]]
  });

  define(246,{
    hint:"Показание датчика «Ясно», «Дождь» или «Снег» и −60…60 °C. «Обрыв» отключает датчик. «USB» имитирует запрос табло. Срок данных 30 с.",
    example:"0 Ясно 24\n100 USB\n500 обрыв\n700 USB\n2000 Дождь 17\n2050 USB",
    run(events){
      let reading=null,at=0,display=blank,command="",sent=0;
      for(const {t,text,a} of events){
        if(t-at>=30000||text==="обрыв"){reading=null;display=blank}
        if(text==="обрыв")continue;
        if(text==="USB"){
          display=reading||blank;
          command=reading?"TEXT "+reading+"°":"CLEAR";
          sent++;continue;
        }
        fields(a,2);
        need(["Ясно","Дождь","Снег"].includes(a[0]),"Проверьте режим датчика погоды.");
        reading=a[0]+" "+int(a[1],-60,60);at=t;
      }
      return result(display,"Виртуальных передач USB "+sent+"."+(command?" Последняя команда «"+command+"».":" Добавьте USB для отправки.")+(reading?"":" Свежие данные отсутствуют."));
    },
    checks:[["0 Снег -1\n29999 USB",r=>r.raw==="Снег -1"&&has("TEXT Снег -1°")(r)],["0 Ясно 24\n30000 USB",r=>r.raw===blank&&has("CLEAR")(r)],["0 Ясно 24\n1 обрыв\n2 USB",raw(blank)],["0 Дождь 61",null]]
  });

  define(247,{
    hint:"Первая строка задаёт «запас» и количество книг. Затем «приём» или «выдача» и номер сообщения. Для каждого лотка номера независимы.",
    example:"0 запас 12\n100 приём 1\n100 выдача 1\n150 приём 1\n500 приём 2",
    run(events,pending){
      const [first,...rest]=events;
      fields(first.a,2);need(first.a[0]==="запас","Укажите начальный запас.");
      // Commit intake and checkout together. A partial group keeps the prior balance.
      if(pending)while(rest.at(-1)?.t===events.at(-1).t)rest.pop();
      const initial=int(first.a[1],0,9999),incoming=new Set(),outgoing=new Set();
      let replay=0;
      rest.forEach(({t,a},i)=>{
        fields(a,2);
        need(a[0]==="приём"||a[0]==="выдача","Укажите лоток «приём» или «выдача».");
        const channel=a[0]==="приём"?incoming:outgoing,code=int(a[1],0,1e9);
        if(channel.has(code))replay++;
        channel.add(code);
        if(rest[i+1]?.t!==t)need(initial+incoming.size>=outgoing.size,"Для выдачи не хватает книг.");
      });
      return result([initial,incoming.size,outgoing.size],"Остаток "+(initial+incoming.size-outgoing.size)+". Повторных сообщений "+replay+"."+(pending?" Ожидаются остальные операции этой отметки времени.":""));
    },
    checks:[["0 запас 0\n10 выдача 1\n10 приём 1\n11 выдача 1",raw("0 1 1")],["0 запас 2\n1 приём 1\n1 приём 1",has("Остаток 3")],["0 запас 0\n1 выдача 1\n2 приём 1",null]]
  });

  define(248,{
    hint:"Гнездо 1–9, код детали 1–9 и угол 0, 90, 180 или 270°. Для удаления укажите «снять» и гнездо. Единственный сигнал за всю сборку.",
    example:"0 1 1 0\n10 2 2 90\n20 3 3 0\n30 4 4 0\n40 5 5 0\n50 6 6 0\n60 7 7 0\n70 8 8 0\n80 9 9 0\n90 2 2 0",
    run(events){
      const cells=Array(9).fill(0);
      let at=null;
      for(const {a,t} of events){
        if(a[0]==="снять"){fields(a,2);cells[int(a[1],1,9)-1]=0}
        else{
          fields(a,3);
          const slot=int(a[0],1,9)-1,id=int(a[1],1,9),angle=int(a[2],0,270);
          need(angle%90===0,"Поверните деталь на угол, кратный 90°.");
          const previous=cells.findIndex(x=>Math.abs(x)===id);
          if(previous>=0)cells[previous]=0;
          cells[slot]=angle?-id:id;
        }
        if(at===null&&cells.every((v,i)=>v===i+1))at=t;
      }
      // Render a rotated piece as a non-matching code, so it stays red.
      const v=cells.map((x,i)=>x<0?(i+1)%9+1:x);
      return result(v,"Правильно "+cells.filter((x,i)=>x===i+1).length+" из 9. "+(at===null?"Сигнала ещё нет.":"Один сигнал в "+at+" мс."));
    },
    checks:[["0 1 1 90\n1 2 2 0\n2 снять 2",raw("2 0 0 0 0 0 0 0 0")],["0 1 1 0\n1 2 2 0\n2 3 3 0\n3 4 4 0\n4 5 5 0\n5 6 6 0\n6 7 7 0\n7 8 8 0\n8 9 9 0\n9 снять 3\n10 3 3 0",has("Один сигнал в 8 мс")],["0 1 3 45",null]]
  });

  define(249,{
    hint:"Координата 0–100 % или «потеря». После пропажи сигнала линия начинает новый след. Остановку задайте повтором координаты. Хранятся 48 последних полусекунд.",
    example:"0 30\n500 потеря\n800 10\n1800 80\n2800 80\n3800 50\n4800 20",
    run(events){
      const points=[];let dir=0,stops=0,lost=0,turns=0;
      for(const {t,text} of events){
        if(text==="потеря"){points.length=0;dir=0;lost++;continue}
        const x=num(text,0,100),prev=points.at(-1);
        if(prev){
          need(t>prev.t,"Для разных координат укажите разное время.");
          const d=Math.sign(x-prev.x);
          if(!d)stops++;
          else{if(dir&&d!==dir)turns++;dir=d}
        }
        points.push({t,x});
      }
      const samples=[];
      if(points.length){
        const end=points.at(-1).t;
        let j=0;
        for(let t=end-23500;t<=end;t+=500){
          if(t<points[0].t)continue;
          while(j+1<points.length&&points[j+1].t<=t)j++;
          const a=points[j],b=points[j+1];
          samples.push(Math.round(b?a.x+(b.x-a.x)*(t-a.t)/(b.t-a.t):a.x));
        }
        if(samples.length===1)samples.unshift(Math.round(points[0].x));
      }
      return result(samples.length?samples:blank,"Остановок "+stops+", потерь "+lost+", смен направления "+turns+".");
    },
    checks:[["0 0\n1000 100\n1500 100\n2000 50",r=>r.raw==="0 50 100 100 50"&&has("смен направления 1")(r)],["0 10\n500 потеря",raw(blank)],["0 100\n500 потеря\n1000 3\n1500 9",raw("3 9")],["0 -10",null]]
  });
})();
