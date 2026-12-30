'use strict';
window.openWorkshop=function(project,request,sharedText){
 if(document.getElementById('workshop-host'))return;
 const host=document.createElement('div');host.id='workshop-host';
 Object.assign(host.style,{position:'fixed',inset:0,zIndex:5000,overflow:'auto',background:'#081421'});
 const root=host.attachShadow({mode:'open'}),$=id=>root.getElementById(id);
 const home=document.getElementById('app');
 const previous=document.activeElement;
 if(home)home.inert=true;
 document.body.append(host);
 const entries={"251": ["Бегущая тень облака", "Пропускать мягкую тень над полем, меняя скорость порывами ветра."], "252": ["Распускание папоротника", "Разворачивать побег из спирали с попарным раскрытием листьев."], "253": ["Чайное облако", "Пускать струйку красителя в виртуальную чашку с медленным растворением."], "254": ["Береговая пена", "Оставлять на берегу разрозненные точки пены после отката волны."], "255": ["Мерцание планктона", "Зажигать россыпь голубых точек вдоль следа воображаемой лодки."], "256": ["Стая скворцов", "Моделировать стаю с выравниванием курса и обходом тёмных препятствий."], "257": ["Эхо китов", "Показывать ныряющие силуэты и расходящиеся под водой звуковые дуги."], "258": ["Лес после дождя", "Сбрасывать капли с концов ветвей на нижние ярусы кроны."], "259": ["Солнечные зайчики", "Рисовать световые пятна под листвой с мягким дрожанием краёв."], "260": ["Дыхание медузы", "Сжимать светящийся купол, вытягивая за ним гибкие щупальца."], "261": ["Годичные кольца", "Наращивать срез дерева с переменной толщиной годовых слоёв."], "262": ["Танец одуванчика", "Отрывать парашютики от головки цветка при резких движениях телефона."], "263": ["Снежные карнизы", "Накапливать снег на уступах до локального обвала под собственным весом."], "264": ["Жар под лавой", "Наращивать тёмную корку над потоком с раскрывающимися трещинами."], "265": ["Шлейф кометы", "Поворачивать пылевой хвост в сторону от виртуального солнца."], "266": ["Пыльца в луче", "Проявлять блуждающие частицы только внутри узкого конуса света."], "267": ["Следы на снегу", "Оставлять цепочки парных следов с постепенным заносом метелью."], "268": ["Дельта реки", "Разветвлять русло по уклону и откладывать наносы в устьях."], "269": ["Паутинка на рассвете", "Подсвечивать росинки на нитях с движением источника света."], "270": ["Стая светляков", "Сводить циклы свечения соседних насекомых к общему ритму."], "271": ["Колоски на ветру", "Передавать наклон по рядам стеблей с упругим возвратом."], "272": ["Японский пруд", "Вести рыбок к точкам корма, отмеченным пальцем на холсте."], "273": ["Цветение кактуса", "Привязать раскрытие ночных цветков к плавному снижению освещённости."], "274": ["Магнитный песок", "Выстраивать металлические крупинки вдоль поля пары подвижных магнитов."], "275": ["Рост мицелия", "Пускать тонкие нити к светлым участкам питательной среды."], "276": ["Бегущая лента Мёбиуса", "Проецировать поворот ленты с цветной меткой на одной кромке."], "277": ["Рисунок маятника", "Чертить траекторию двух затухающих колебаний с разными периодами."], "278": ["Волна простых чисел", "Зажигать простые числа на растущей квадратной спирали Улама."], "279": ["Карта высот", "Секущей плоскостью выделять движущиеся горизонтали на виртуальном рельефе."], "280": ["Муаровые решётки", "Вращать две полосатые маски вокруг разных точек матрицы."], "281": ["Пружина Гука", "Соединить световые узлы упругими связями и потянуть один пальцем."], "282": ["Тени многогранников", "Проецировать каркас вращающегося октаэдра на виртуальную стену."], "283": ["Плетение косы", "Переплетать цветные нити по заданной последовательности смены соседей."], "284": ["Орбиты аттрактора", "Накапливать проекцию траектории Лоренца с медленным выцветанием."], "285": ["Траектории колебаний", "Строить фигуры Лиссажу с частотами из выбранной пары чисел."], "286": ["Обход доски конём", "Показывать поиск обхода шахматной доски ходом коня с возвратами."], "287": ["Диаграмма сортировки", "Сравнивать две сортировки одинаковых столбиков на половинах панели."], "288": ["Тепловое равновесие", "Моделировать перетекание тепла через пластину с изолирующими прорезями."], "289": ["Искры автомата", "Дать зрителю выбирать номер правила одномерного клеточного автомата."], "290": ["Звёздчатые многоугольники", "Соединять вершины окружности постоянным шагом с изменением числа вершин."], "291": ["Спектр остатков", "Красить таблицу произведений координат по остатку от деления."], "292": ["Резиновая сетка", "Деформировать прямоугольную решётку под движущейся увеличительной линзой."], "293": ["Путь Гильберта", "Заполнять квадрат непрерывной кривой с подсветкой текущего шага."], "294": ["Каскад домино", "Запускать опрокидывание световых плиток вдоль ветвящегося пути."], "295": ["Бильярд в эллипсе", "Отражать луч от эллипса с выделением его фокусов."], "296": ["Лепестки спирографа", "Катить малую окружность внутри большой с меткой вне центра."], "297": ["Поле вихрей", "Переносить цветные чернила через сетку вращающихся потоков."], "298": ["Реакция и диффузия", "Выращивать пятна и полосы по модели Грея — Скотта."], "299": ["Двоичный ковёр", "Показывать побитовое исключающее ИЛИ координат с циклическим сдвигом."], "300": ["Касательные к окружности", "Рисовать семейство прямых, огибающих меняющийся круг без заливки."], "376": ["Цифры с переходом", "Перемещать общие сегменты цифр при смене числовых показаний."], "377": ["Словесные часы", "Подсвечивать в сетке букв фразу с текущим временем."], "378": ["Знак тренда", "Приписывать к показателю стрелку изменения за настраиваемый интервал."], "379": ["Линия последних замеров", "Рисовать компактный график последних значений рядом с числом."], "380": ["Календарная полоска", "Размечать дни месяца блоками с выделением выходных и сегодня."], "381": ["Выравнивание по запятой", "Располагать числа с разной точностью вдоль общей десятичной оси."], "382": ["Табло двух городов", "Чередовать часы разных часовых поясов с меткой соседней даты."], "383": ["Замена длинной единицы", "Предлагать краткую подпись единицы при нехватке места по ширине."], "384": ["Режим чтения словами", "Показывать слова по очереди в одной фиксированной позиции."], "385": ["Оптические интервалы", "Подбирать расстояние между буквами по контурам соседних знаков."], "386": ["Двуязычная вывеска", "Связать две языковые версии сообщения с разной длительностью показа."], "387": ["Читаемые дроби", "Рисовать числитель над знаменателем при достаточной высоте панели."], "388": ["Маркер достоверности", "Указывать давность обновления показателя угасающей полосой под числом."], "389": ["Таблица результатов", "Фиксировать имена участников при сортировке счёта с плавным перемещением строк."], "390": ["Шрифт по расстоянию", "Подбирать высоту знака по шагу диодов и расстоянию просмотра."], "391": ["Подстройка к цилиндру", "Растягивать крайние буквы видимого сектора по проекции поверхности."], "392": ["Лигатуры для табло", "Упаковывать частые комбинации символов в компактные составные знаки."], "393": ["Акценты в строке", "Выделять ключевые слова отдельным цветом по словарю пользователя."], "394": ["Паузы пунктуации", "Замедлять движение строки перед точкой и после длинного тире."], "395": ["Круговое меню меток", "Распределять подписи по кольцу с поворотом к зрителю."], "396": ["Буквы по точкам", "Редактировать отдельный символ шрифта на увеличенной сетке с базовой линией."], "397": ["Разбивка спортивного времени", "Переключать формат секундомера при переходе от минут к часам."], "398": ["Скрытие ведущих нулей", "Настраивать пропуск начальных нулей отдельно для каждого поля табло."], "399": ["Деловой календарь", "Отображать свободные интервалы дня полосой занятости без названий встреч."], "400": ["Пиксельный термометр", "Добавлять боковую шкалу с памятью минимума и максимума дня."], "401": ["Портовые краны", "Перемещать ящики двумя кранами, освобождая проход к причалу."], "402": ["Сад зеркал", "Поворачивать отражатели на сетке, направляя луч к закрытому цветку."], "403": ["Курьер на кольце", "Переключать направление по кольцевой ленте для доставки цветных писем."], "404": ["Забытые созвездия", "Запоминать звёздную фигуру и повторять её на пустом поле."], "405": ["Общий мост", "Двум игрокам строить мост от разных берегов при ограниченном запасе плит."], "406": ["Два прилива", "Переставлять камни между волнами, спасая островки от затопления."], "407": ["Сборщик света", "Соединять цветные лучи до получения заданного образца RGB."], "408": ["Муравьиные тропы", "Ставить указатели, направляющие муравьёв от зерна к муравейнику."], "409": ["Полёт на термиках", "Вести планер по восходящим потокам с ограниченным запасом высоты."], "410": ["Часовой мастер", "Вращать сцепленные шестерни до совпадения меток на циферблатах."], "411": ["Ветряная почта", "Подбирать направление воздушных струй для посадки бумажного самолётика."], "412": ["Хранитель теплицы", "Распределять воду по грядкам открытием заслонок на сетке каналов."], "413": ["Догоняющий силуэт", "Повторять свой предыдущий маршрут, избегая встречи с запоздавшим двойником."], "414": ["Тропа по памяти", "Наступать на скрывающиеся плитки в показанной ранее последовательности."], "415": ["Починка мозаики", "Менять местами строки и столбцы для восстановления маленькой картинки."], "416": ["Ловушка для искры", "Замыкать контур вокруг подвижной точки за ограниченное число ходов."], "417": ["Световой балансир", "Распределять падающие грузы по платформе, удерживая её горизонтально."], "418": ["Меткий садовник", "Выбирать угол и силу броска семени на террасу."], "419": ["Ритм мастерской", "Повторять интервалы световых импульсов одной кнопкой пульта."], "420": ["Смена караула", "Провести фигурку между вращающимися секторами видимости до выхода."], "421": ["Добыча кристаллов", "Прокладывать тоннель с учётом осыпания породы и доступной энергии."], "422": ["Карта сокровищ", "Искать спрятанную клетку по цветовой шкале расстояния от курсора."], "423": ["Парад роботов", "Составить команды для одновременного построения роботов в заданный знак."], "424": ["Узлы на нитях", "Распутывать пересекающиеся отрезки перетаскиванием цветных точек на телефоне."], "425": ["Островные маяки", "Размещать маяки с ограниченным радиусом для освещения всех причалов."]};
 const parameters={
  273:['Свет, %',20,0,100],277:['Маятник X',3,1,9,'Маятник Y',4,1,9],283:['Порядок плетения',10,1,15],
  285:['Частота X',3,1,12,'Частота Y',2,1,12],289:['Правило',90,0,255],
  290:['Вершины',5,3,24,'Шаг',2,1,11],291:['Делитель',7,2,22],
  294:['Разрыв',4,1,7],296:['Радиус',3,1,9],298:['Модель',1,1,2],299:['Сдвиг',0,0,15]
 };
 let screen='motion',id=251,paused=false,elapsed=0,last=0,lastPaint=0,raf=0,closed=false;
 let pointer={shakes:0},row=[],playing=false,duration=0,selected=0,final=null,flash=false,marks=[],replay=[];
 const send=project.kind==='fire'?body=>request(project,'/studio',body):null;
 root.innerHTML=`<style>
 *{box-sizing:border-box}section{--a:#65edcf;max-width:1000px;margin:auto;color:#e9f4fc;font:15px/1.5 system-ui;padding:14px 14px 72px}
 header,nav,.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}header{justify-content:space-between}
 h1{font-size:clamp(19px,4vw,28px);letter-spacing:-.8px;margin:0}small,p{color:#abbfd1}p{margin:8px 0}
 button,input,select,textarea{min-width:0;max-width:100%;color:inherit;background:#203451;font:inherit;border:1px solid #30496a;border-radius:12px;min-height:42px;padding:7px 11px}
 input[type=color]{padding:3px;width:48px}input[type=number]{width:76px}input[type=checkbox]{min-height:auto;accent-color:var(--a)}
 input[type=range]{accent-color:var(--a);padding:0;vertical-align:middle}input[type=file],textarea{width:100%}
 button,select,summary{cursor:pointer}button:hover{border-color:var(--a)}button:disabled{opacity:.5;cursor:default}
 button.go,button[aria-pressed=true]{color:#052721;background:var(--a);font-weight:650}
 button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #ffb874}
 nav{flex-wrap:nowrap;overflow:auto;scrollbar-width:thin;padding:4px 0}nav button{flex:1 0 auto;white-space:nowrap}
 main{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-items:start}
 article,aside{min-width:0;border-radius:20px;background:#112339;border:1px solid #243951;padding:14px}
 article{background:#0c1b2e}#scene,#title{font-size:17px;width:100%;font-weight:600}
 canvas{max-width:100%;image-rendering:pixelated;touch-action:none}#surface{width:100%;max-height:44vh;aspect-ratio:1;display:block;margin:auto;max-width:44vh;background:#050c16;border-radius:12px}
 #ramp,#crop,#repeat,#rounded{width:100%;border-radius:8px;margin-top:8px}#stops input[type=range]{flex:1}
 #stops input[type=checkbox]{width:23px;height:23px}details{margin-top:12px;border-top:1px solid #304863}summary{padding:12px 0;font-weight:600}
 #glyph{display:grid;grid-template-columns:repeat(5,minmax(28px,44px));gap:4px}#glyph button:nth-child(n+31){border-bottom:2px solid #ffb76c}
 #notice{position:sticky;bottom:6px;background:#193d48;color:#c1ffee;padding:9px 13px;border-radius:14px;overflow-wrap:anywhere;z-index:1;margin-top:8px}
 #buttons button{flex:1}label,output,#hint{overflow-wrap:anywhere;max-width:100%}
 #surface:focus{outline:2px solid var(--a)}#size{width:auto}
 #meta{color:var(--a);font:14px monospace}#status{margin-left:auto}#guide{display:block;line-height:1.4}#gallery img{image-rendering:pixelated}
 #frames{max-height:140px;overflow:auto}#frames button{min-width:40px;padding:5px}
 .muted{opacity:.72}#queueList{padding-left:22px}#queueList li{padding:5px 0}
 [hidden]{display:none!important}
 @media(min-width:740px){main{grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr)}article{position:sticky;top:12px}#surface{max-width:100%;max-height:none}}
 @media(max-width:420px){section{padding:8px}article,aside{padding:10px}button,select{padding:6px 9px}h1{font-size:19px}}
 #albumShield{text-align:center;max-width:420px;margin:18vh auto;padding:18px;color:#e9f4fc;font:16px system-ui}
 #foldPanel{display:none}
 @media(min-width:620px){
  #foldPanel{display:block}
  section.spread{max-width:none}
  section.spread main{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:56px}
  section.spread article{position:sticky;top:8px}
  section.spread nav{width:calc(50% - 28px);margin-inline-start:auto}
  section.spread header{gap:56px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  section.spread header div{display:flex;flex-wrap:wrap;gap:4px;justify-content:end}
  section.spread #notice{width:calc(50% - 28px)}
 }
 @media (horizontal-viewport-segments:2){
  section{max-width:none}
  section main,section header{display:grid;grid-template-columns:calc(env(viewport-segment-width 0 0) - 24px) minmax(0,1fr)!important;gap:calc(env(viewport-segment-left 1 0) - env(viewport-segment-right 0 0) + 20px)!important}
  section nav,section #notice{width:calc(env(viewport-segment-width 1 0) - 28px)!important;margin-inline-start:auto}
 }
 </style><div id="albumShield" hidden><h2>Альбом закрыт</h2><p id="albumPrompt">Подтвердите доступ системным кодом устройства.</p><button id="authenticate">Подтвердить</button> <button id="closeAlbum">Закрыть мастерскую</button></div><section>
 <header><h1>Мастерская света</h1><div class="row"><button id="foldPanel" aria-pressed="false">Сгиб</button><button id="exit">Закрыть</button></div></header>
 <nav id="tabs" aria-label="Разделы мастерской"></nav>
 <main><article><div class="row"><span id="meta"></span><span id="status">Предпросмотр</span></div>
 <canvas id="surface" width="480" height="480" tabindex="0" aria-label="Светодиодная матрица"></canvas>
 <div class="row" id="buttons"><button id="pause">Пауза</button><button id="reset">Сначала</button>
 <select id="size" aria-label="Сторона матрицы"><option value="8">8 × 8</option><option selected value="16">16 × 16</option><option value="24">24 × 24</option><option value="32">32 × 32</option></select></div>
 <div class="row"><button class="go" id="stream">Вывести на Pro</button><button id="stop">Стоп потока или цикла</button><label><input type="checkbox" id="led" checked> Диоды</label></div>
 <small id="guide"></small></article>
 <aside>
 <div id="motion">
 <select id="scene" aria-label="Эффект"></select>
 <div class="row"><button id="prev">←</button><button id="next">→</button><button id="randomScene">Случайный</button><button id="star">☆</button></div>
 <div class="row"><select id="stars" aria-label="Избранное"></select></div>
 <p id="hint"></p><div class="row" id="params"></div>
 <label>Скорость <input type="range" id="speed" min="25" max="200" value="100"> <output id="percent">100%</output></label>
 <p>Коснитесь пруда, магнита, линзы или середины пружины, чтобы изменить движение.</p>
 <button id="shake" hidden>Сдуть семена</button>
 <div class="row"><button id="take">В кадры</button><button id="addShow">В шоу</button><button id="track">Записать движение</button></div>
 </div>
 <div id="palette" hidden>${LampColor.markup}</div>
 <div id="editor" hidden>${FrameBook.markup}</div>
 <div id="show" hidden>
 <p>Добавляйте эффекты в очередь из раздела «Сцены». Время перехода — последняя секунда каждого номера.</p>
 <div class="row">Секунды <input type="number" min="2" max="90" value="6" id="span">
 <select id="maskType" aria-label="Переход"><option>Полосы</option><option>По яркости</option><option>Спираль</option><option>Капли</option><option>Контуры</option><option>Страница</option><option>Каналы RGB</option><option>Мозаика</option></select></div>
 <div class="row"><button id="append">Добавить текущий</button><button id="playShow" class="go">Запустить</button><button id="clearShow">Очистить</button></div>
 <ol id="queueList"></ol>
 <label>Курсор <input id="seek" type="range" value="0" min="0" max="0" step=".05"></label><output id="position"></output>
 <div class="row"><button id="marker">Метка</button><button id="hold">Удерживать для заставки</button><button id="encore">На бис</button></div>
 <div id="marks" class="row"></div>
 <div class="row">Повтор с <input type="number" id="from" value="1" min="1" max="24"> по <input type="number" id="to" value="2" min="1" max="24"> раз <input type="number" id="times" value="2" min="1" max="6"><button id="loop">Повторить фрагмент</button></div>
 <div class="row">Заставка после <input type="number" id="every" value="2" min="1" max="24"> номеров <button id="breaks">Вставить заставки</button></div>
 <label>Ускорение перехода <input id="ease" type="range" value="50"></label><canvas width="240" height="70" id="curve"></canvas>
 <h3>Партии на одной матрице</h3>
 <select id="parts" aria-label="Дорожки"><option value="single">Одна дорожка</option><option value="mirror">Зеркальный дуэт</option><option value="relay">Эстафета</option><option value="canon">Канон</option><option value="dialog">Диалог</option><option value="peaks">Разнести пики</option></select>
 <label>Задержка или пауза, с <input id="lag" type="number" min="0.1" max="8" step="0.1" value="1"></label>
 <p id="duoGuide"></p><canvas id="gainGraph" width="240" height="70" hidden></canvas>
 <label><input type="checkbox" id="spot"> Общее движение светлячка между сценами</label>
 <div class="row"><label>Блок мозаики <input type="number" id="mosaic" min="2" max="12" value="4"></label></div>
 <div class="row"><button id="match">Сшить по движению</button><button id="alignPhase">По фазе</button><button id="applyMarks">Применить метки</button></div>
 </div>
 <div id="sign" hidden><select id="signId" aria-label="Табло"></select><p id="signHint"></p>${LampSigns.markup}</div>
 <div id="games" hidden><select id="gameId" aria-label="Игра"></select><p id="gameHint"></p>${window.LampGames?.markup||''}</div>
 <div id="gallery" hidden>${window.LampGallery?.markup||''}</div>
 </aside></main><div role="status" id="notice" hidden></div></section>`;
 const say=s=>{$('notice').hidden=!s;$('notice').textContent=s};
 const side=()=>+$('size').value;
 const main=$('surface'),front=main.getContext('2d'),strip=document.createElement('canvas'),small=strip.getContext('2d',{willReadFrequently:true});
 const mk=()=>{const c=document.createElement('canvas');c.width=c.height=128;return c.getContext('2d',{willReadFrequently:true})};
 const left=mk(),right=mk(),leftScene=LampMotion.create(left),rightScene=LampMotion.create(right);
 const sign=LampSigns.mount($,left,say),games=window.LampGames?.mount($,left,say);
 let revision=0,recordShow=false,releasing=null,raw=[],latest=[],live=false,sending=null,sent=0,wasSent=false,recording=false,began=0,replayMs=0,mode='motion';

 function saveFile(name,data){
  if(window.Native?.studioFile){
   if(!window.Native.studioFile(name,data))say('Не удалось открыть диалог сохранения');
   return;
  }
  const link=document.createElement('a');link.href=data;link.download=name;link.textContent='Сохранить '+name;
  host.append(link);link.click();link.remove();
 }
 async function stop(){
  revision++;recordShow=false;
  if(releasing)return releasing;
  const release=live||wasSent;live=false;wasSent=false;
  $('status').textContent='Предпросмотр';
  if(!send||!release)return;
  $('stream').disabled=true;
  releasing=Promise.resolve(sending).then(()=>send({op:'release'})).catch(()=>{
   say('Нет ответа о завершении. На Pro есть таймер остановки потока.');
  }).finally(()=>{releasing=null;$('stream').disabled=screen==='gallery'});
  return releasing;
 }
 const palette=LampColor.mount($,say);
 async function beginLoop(body){
  const pending=stop(),ticket=revision;
  await pending;
  if(ticket!==revision||closed||document.hidden||live||screen!=='editor')throw Error('Запуск цикла отменён');
  await send(body);
 }
 function capture(){
  pixels(performance.now(),0);
  return raw.slice();
 }
 const book=FrameBook.mount($,say,capture,send?beginLoop:null,saveFile,window.Device?.profile?.(project));
 const album=window.LampGallery?.mount($,say,book,saveFile,project);
 const switches=[['motion','Сцены'],['palette','Палитра'],['editor','Кадры'],['show','Шоу'],['sign','Табло'],['games','Игры'],['gallery','Альбом']];
 const area=root.querySelector('section');
 $('foldPanel').onclick=()=>{
  const split=area.classList.toggle('spread');
  $('foldPanel').setAttribute('aria-pressed',String(split));
 };
 let privateSession=false,checking=false;
 // Use the same normalized, non-expired records as the rendered album.
 const hasPrivate=()=>!!window.Native?.checkAlbum&&!!album?.hasPrivate();
 function lockAlbum(){
  if(!closed&&hasPrivate())privateSession=true;
  if(closed||!privateSession)return;
  stop();last=0;area.hidden=true;$('albumShield').hidden=false;
  $('authenticate').focus();
 }
 window.lockAlbum=lockAlbum;
 window.albumResponse=ok=>{
  if(closed||!checking)return;
  checking=false;
  if(!ok){$('albumPrompt').textContent='Доступ не подтверждён. Проверьте, что для устройства задан код блокировки.';return}
  area.hidden=false;$('albumShield').hidden=true;
  if(screen==='gallery')album?.refresh();
 };
 $('authenticate').onclick=()=>{
  if(checking)return;
  checking=true;Native.checkAlbum();
 };
 $('closeAlbum').onclick=()=>$('exit').click();
 function tab(name){
  if(screen==='games'&&name!=='games')games?.end();
  if(name==='gallery'){
   stop();
   window.Native?.albumScreen?.(true);
   if(hasPrivate()&&!privateSession){
    privateSession=true;lockAlbum();
   }else album?.refresh();
  }
  if(name!=='palette'&&name!=='gallery')mode=name;
  screen=name;
  for(const [key] of switches){
   $(key).hidden=key!==name;
   $('tab-'+key).setAttribute('aria-pressed',name===key);
  }
  $('stream').disabled=!send||live||!!releasing||screen==='gallery';
  $('meta').textContent=mode==='motion'?entries[id][0]:switches.find(([k])=>k===mode)[1];
  if(name==='editor')book.end();
 }
 for(const [key,label] of switches){
  const bt=document.createElement('button');bt.id='tab-'+key;bt.textContent=label;
  bt.hidden=key==='games'&&!games||key==='gallery'&&!album;
  bt.onclick=()=>{tab(key);bt.scrollIntoView({block:'nearest',inline:'nearest'})};$('tabs').append(bt);
 }
 function params(){return ['A','B'].map((k,i)=>{
  let el=$('param'+k);
  return el?Math.round(Math.min(+el.max,Math.max(+el.min,+el.value))):3-i;
 })}
 let favorites=[];
 try{const items=JSON.parse(localStorage.getItem('fl.stars'));if(Array.isArray(items))favorites=items.filter(x=>Number.isInteger(x)&&x>=251&&x<=300)}catch{}
 function stars(){
  $('star').textContent=favorites.includes(id)?'★':'☆';
  $('star').setAttribute('aria-label',favorites.includes(id)?'Убрать из избранного':'В избранное');
  $('stars').replaceChildren(new Option('Избранное',''),...favorites.map(n=>new Option(entries[n][0],n)));
  $('stars').hidden=!favorites.length;
 }
 $('star').onclick=()=>{
  if(favorites.includes(id))favorites=favorites.filter(x=>x!==id);else favorites.push(id);
  stars();try{localStorage.setItem('fl.stars',JSON.stringify(favorites))}catch{say('Избранное доступно до закрытия')}
 };
 $('stars').onchange=()=>{if($('stars').value)choose(+$('stars').value)};
 function choose(n){
  id=n;elapsed=0;pointer={shakes:0};$('scene').value=n;
  $('meta').textContent=entries[n][0];$('hint').textContent=entries[n][1];$('params').replaceChildren();
  const a=parameters[n]||[];
  for(let i=0;i<a.length;i+=4){
   const l=document.createElement('label'),input=document.createElement('input');l.textContent=a[i]+' ';
   input.type='number';input.id=i?'paramB':'paramA';input.value=a[i+1];input.min=a[i+2];input.max=a[i+3];l.append(input);$('params').append(l);
  }
  $('shake').hidden=n!==262;stars();
 }
 for(let [id,start,end,hint] of [['scene',251,300,'hint'],['signId',376,400,'signHint'],['gameId',401,425,'gameHint']]){
  for(let i=start;i<=end;i++)$(id).add(new Option(i+' · '+entries[i][0],i));
  $(id).onchange=()=>{elapsed=0;$(hint).textContent=entries[$(id).value][1];if(id==='scene')choose(+$(id).value)};
  $(id).onchange();
 }
 $('prev').onclick=()=>choose(id===251?300:id-1);
 $('next').onclick=()=>choose(id===300?251:id+1);
 $('randomScene').onclick=()=>choose(251+Math.floor(Math.random()*50));
 $('speed').oninput=()=>$('percent').textContent=$('speed').value+'%';
 $('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'Продолжить':'Пауза'};
 $('reset').onclick=()=>{elapsed=duration=selected=0;final=null;pointer={shakes:0}};
 $('take').onclick=()=>{$('grab').click();tab('editor')};
 function puff(){if(id===262){pointer.shakes++;pointer.when=elapsed}}
 $('shake').onclick=puff;
 let shook=0;
 function shake(e){
  const a=e.acceleration;
  if(screen==='motion'&&id===262&&a&&Math.hypot(a.x,a.y,a.z)>11&&performance.now()-shook>650){shook=performance.now();puff()}
 }
 window.addEventListener('devicemotion',shake);
 const clip=v=>Math.max(0,Math.min(1,v));
 function pos(e,first){
  const rect=main.getBoundingClientRect(),x=clip((e.clientX-rect.left)/rect.width),y=clip((e.clientY-rect.top)/rect.height);
  if(screen==='editor')book.touch(x,y,e,first);
  else if(screen==='games')games?.touch(x,y,e,first);
  else{
   pointer.x=100*x;pointer.y=100*y;pointer.down=true;
   if(recording&&replay.length<600)replay.push([performance.now()-began,x,y]);
  }
 }
 let holdTimer=0,holdX,holdY;
 const stopHold=()=>{clearTimeout(holdTimer);holdTimer=0};
 const pen=document.createElement('div');pen.className='row';pen.hidden=true;main.after(pen);
 for(const [target,label] of [['pause','Пауза / продолжить'],['star','Избранное'],['take','Снять кадр']]){
  const b=document.createElement('button');b.textContent=label;
  b.onclick=()=>{pen.hidden=true;$(target).click()};pen.append(b);
 }
 main.onpointerdown=e=>{
  stopHold();
  if(e.pointerType==='pen'&&(e.buttons&2||e.button===2)&&screen==='motion'){
   e.preventDefault();pen.hidden=false;return;
  }
  pen.hidden=true;
  if(['motion','sign','show'].includes(screen)&&!paused){
   holdX=e.clientX;holdY=e.clientY;
   holdTimer=setTimeout(()=>{if(!closed&&!paused&&main.hasPointerCapture(e.pointerId))$('pause').click()},650);
  }
  main.setPointerCapture(e.pointerId);pos(e,true)
 };
 main.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-holdX,e.clientY-holdY)>12)stopHold()});
 main.addEventListener('lostpointercapture',stopHold);
 main.addEventListener('contextmenu',e=>{if(e.pointerType==='pen')e.preventDefault()});
 main.onpointermove=e=>{if(main.hasPointerCapture(e.pointerId))pos(e,false)};
 main.onpointerup=main.onpointercancel=()=>{pointer.down=false;if(screen==='editor')book.end();if(screen==='games')games?.end()};
 $('track').onclick=()=>{
  const now=performance.now();
  if(!recording)replay=[];
  else if(replay.length)replayMs=Math.max(now-began,replay[replay.length-1][0]+250);
  began=now;
  recording=!recording;$('track').textContent=recording?'Завершить запись':'Записать движение';
  if(!recording)say('Точек в траектории '+replay.length);
 };
 function trace(ctx,now){
  if(recording||!replay.length)return;
  const at=(now-began)%replayMs;
  let i=replay.length-1;
  while(i>=0&&replay[i][0]>at)i--;
  if(i<0)return;
  const [,x,y]=replay[i];
  ctx.fillStyle='#fffbd7';ctx.beginPath();ctx.arc(x*100,y*100,5,0,2*Math.PI);ctx.fill();
 }
 const scale=t=>Math.pow(t,2**((+$('ease').value-50)/25));
 function curve(){
  const g=$('curve').getContext('2d');g.fillStyle='#091a2b';g.fillRect(0,0,240,70);g.fillStyle='#8efadc';
  for(let i=0;i<239;i++)g.fillRect(i,66-63*scale(i/239),2,3);
 }
 $('ease').oninput=curve;curve();
 const length=()=>row.reduce((n,r)=>n+r.span,0);
 function queue(){
  if(row.length>24)row.length=24;
  playing=false;selected=0;$('playShow').textContent='Запустить';
  $('queueList').replaceChildren(...row.map((r,i)=>{
   const li=document.createElement('li');li.textContent=(r.id?entries[r.id][0]:'Заставка')+' · '+Number(r.span.toFixed(2))+' с ';
   const del=document.createElement('button');del.textContent='Удалить';del.onclick=()=>{row.splice(i,1);queue()};
   li.append(del);return li;
  }));$('seek').max=length();duration=0;final=null;marks=[];$('marks').replaceChildren();
 }
 $('append').onclick=()=>{
  if(row.length>=24)return say('До 24 номеров');
  row.push({id,span:Math.max(2,Math.min(90,+$('span').value)),params:params(),mask:$('maskType').selectedIndex});queue();
 };
 $('addShow').onclick=()=>{$('append').click();say('В программе '+row.length+' номеров')};
 $('playShow').onclick=()=>{
  if(!row.length)return say('Добавьте хотя бы одну сцену');
  if(duration>=+$('seek').max)duration=0;
  if(playing)selected=0;
  playing=!playing;$('playShow').textContent=playing?'Остановить':'Запустить';
 };
 $('clearShow').onclick=()=>{row=[];queue()};
 $('seek').oninput=()=>{duration=+$('seek').value;selected=0;final=null;playing=false;$('playShow').textContent='Запустить'};
 $('marker').onclick=()=>{
  if(!row.length||marks.length>=30)return;
  let at=duration;marks.push(at);const b=document.createElement('button');b.textContent=at.toFixed(1)+' с';b.onclick=()=>{$('seek').value=at;$('seek').oninput()};$('marks').append(b);
 };
 $('loop').onclick=()=>{
  const a=Math.floor(+$('from').value)-1,b=Math.floor(+$('to').value),n=Math.floor(+$('times').value);
  if(a<0||b>row.length||a>=b||n<1||n>6||row.length+(b-a)*(n-1)>24)return say('Проверьте диапазон и лимит 24 номеров');
  const block=row.slice(a,b);
  const copies=Array.from({length:n-1},()=>block.map(r=>({...r})));
  row.splice(b,0,...copies.flat());queue();
 };
 $('breaks').onclick=()=>{
  const n=Math.min(24,Math.max(1,Math.floor(+$('every').value)));
  if(row.length+Math.floor((row.length-1)/n)>24)return say('До 24 номеров');
  row=row.flatMap((r,i)=>(i+1)%n===0&&i<row.length-1?[r,{id:0,span:2,mask:6}]:[r]);queue();
 };
 $('hold').onpointerdown=e=>{$('hold').setPointerCapture(e.pointerId);flash=true};
 $('hold').onpointerup=$('hold').onpointercancel=$('hold').onlostpointercapture=()=>flash=false;
 $('encore').onclick=()=>{
  if(!final)return say('Пока нет завершённого номера');
  duration=final.start;playing=true;$('playShow').textContent='Остановить';selected=final.end;
 };
 function sample(ctx){
  let n=side();if(strip.width!==n)strip.width=strip.height=n;
  small.imageSmoothingEnabled=true;small.imageSmoothingQuality='high';small.drawImage(ctx.canvas,0,0,n,n);return small.getImageData(0,0,n,n).data;
 }
 function renderRow(r,ctx,draw,t,clock){
  if(r?.id)draw(r.id,t,...r.params,pointer);
  else{ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#15243d';ctx.fillRect(0,0,128,128);ctx.fillStyle='#54d8b7';ctx.fillRect(0,62,128,5)}
  if(r?.id&&$('spot').checked)spot(ctx,clock);
  return sample(ctx);
 }
 function transition(a,b,f,k,n){
  const dst=a.slice();
  const bright=(d,i)=>.21*d[i]+.72*d[i+1]+.07*d[i+2];
  for(let j=0;j<n*n;j++){
   const i=j*4,x=j%n,y=Math.floor(j/n),u=(x+.5)/n,v=(y+.5)/n;
   let next=i,prior=i,light=1,m=0;
   switch(k){
    case 0:m=clip(2*f-Math.abs(2*u-1)-v*.8);break;
    case 1:m=clip((f+bright(a,i)/255-1)*5+f);break;
    case 2:{
     const h=(pointer.x??50)/100,l=(pointer.y??50)/100;
     const r=Math.hypot(u-h,v-l)/Math.max(.001,1-f),ang=Math.atan2(v-l,u-h)+5*f;
     const xx=h+Math.cos(ang)*r,yy=l+Math.sin(ang)*r;
     if(xx<0||xx>=1||yy<0||yy>=1)m=1;else prior=4*(Math.floor(yy*n)*n+Math.floor(xx*n));break;
    }
    case 3:{
     let d=2;
     for(let j=0;j<10;j++)d=Math.min(d,Math.hypot(u-(.23+j*.618)%1,v-(.1+j*j*.421)%1));
     m=clip(1+(f*.75-d)*n);break;
    }
    case 4:{
     const delta=Math.abs(bright(b,i)-bright(b,x===n-1?i:i+4))+Math.abs(bright(b,i)-bright(b,y===n-1?i:i+4*n));
     m=clip((f-(delta>52?.05:.55))*2.4);break;
    }
    case 5:{
     const edge=1-f+.12*Math.sin(v*Math.PI)*Math.sin(f*Math.PI);
     if(u>edge)m=1;
     else if(u>edge-.2){prior=4*(y*n+Math.floor(clip(edge+.5*(edge-u))*(n-1)));light=.32+3*(edge-u)}
     break;
    }
    case 7:{
     const size=Math.max(1,Math.round((1-Math.abs(1-f*2))*Math.min(n,bounded('mosaic'))));
     prior=next=4*(Math.floor(y/size)*size*n+Math.floor(x/size)*size);m=clip(8*f-3.5);break;
    }
   }
   for(let c=0;c<3;c++){
    let ratio=k===6?clip(f*3-c):m;
    dst[i+c]=a[prior+c]*light*(1-ratio)+b[next+c]*ratio;
   }
  }
  return dst;
 }
 // Two independently timed strips mapped to left and right areas of a matrix.
 const follower=mk(),followerNext=mk(),leader=[left,leftScene,right,rightScene];
 const echo=[follower,LampMotion.create(follower),followerNext,LampMotion.create(followerNext)];
 const spot=(ctx,t)=>{
  ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();ctx.fillStyle='#ffdf8e';
  ctx.arc(64+48*Math.cos(t*1.7),64+48*Math.sin(t),6,0,Math.PI*2);ctx.fill();ctx.restore();
 };
 function track(time,layer){
  const [ctx,draw,back,second]=layer;
  let j=0,t=time;
  while(j<row.length-1&&t>=row[j].span){t-=row[j].span;j++}
  const current=row[j],next=row[j+1];
  const from=current.phase||0;
  let px=renderRow(current,ctx,draw,t+from,time);
  if(t>current.span-1&&next){
   px=transition(px,renderRow(next,back,second,t-current.span+1+(next.phase||0),time),scale(t-current.span+1),current.mask,side());
  }
  return {px,j,t,current};
 }
 function splitAt(time){
  const n=side(),h=n/2,mode=$('parts').value,delay=bounded('lag');
  let a=time,b=time,peak=1,other=1;
  if(mode==='canon')b-=delay;
  if(mode==='dialog'){
   const k=3+delay,v=time%(2*k);
   if(v>=3)a=-1;
   if(v<k||v>=k+3)b=-1;
  }
  if(mode==='peaks'){
   peak=(1+Math.sin(Math.PI*time/2))*.5;other=1-peak;
  }
  // In dialogue mode, silencing A must not rewind B or the queue.
  const first=track(time,leader);
  if(mode==='single')return {...first,description:''};
  const second=mode==='canon'?track(Math.max(0,b),echo):first;
  const px=new Uint8ClampedArray(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const r=x>=h,idx=4*(y*n+x),u=mode==='mirror'&&r?n-1-x:x%h;
   const origin=(y*n+2*u)*4,src=r?second.px:first.px;
   const gain=(r?b:a)<0?0:r?other:peak;
   for(let c=0;c<3;c++)px[idx+c]=gain*(src[origin+c]+src[origin+c+4])*.5;
   px[idx+3]=255;
   if(mode==='relay'){
    const pulse=Math.exp(-(((x-(n+4)*(time%4)/4+2)/1.5)**2));
    for(let c=0;c<3;c++)px[idx+c]=.3*px[idx+c]+[85,249,215][c]*pulse;
   }
  }
  const label=(r,v)=>v<0?'пауза':'№ '+(r.j+1)+' · '+v.toFixed(1)+' с';
  return {...first,px,description:'А '+label(first,a)+' / Б '+label(second,b)};
 }
 function bounded(id){const e=$(id);return Math.max(+e.min,Math.min(+e.max,+e.value))}
 $('parts').onchange=()=>{
  $('duoGuide').textContent={
   single:'Одна матрица',relay:'Импульс пересекает стык слева направо.',
   canon:'Правая дорожка отстаёт. Для точного повтора выбирайте сцены без взаимодействия.',
   dialog:'Три секунды на реплику, роли меняются после паузы.',
   mirror:'Две симметричные панели с общим центром.',peaks:'Поочерёдный подъём яркости. График показывает множители, фактический ток зависит от сцен.'
  }[$('parts').value];
  $('gainGraph').hidden=$('parts').value!=='peaks';
  const g=$('gainGraph').getContext('2d');g.clearRect(0,0,240,70);
  for(let i=0;i<240;i++){
   let y=35+30*Math.sin(i*Math.PI/60);
   g.fillStyle='#fcb35e';g.fillRect(i,y,2,3);g.fillStyle='#65edcf';g.fillRect(i,70-y,2,3);
  }
 };
 $('alignPhase').onclick=()=>{
  let count=0;
  for(let i=0;i<row.length-1;i++){
   const r=row[i],period=({276:4*Math.PI,277:2*Math.PI,285:2*Math.PI/.32})[r.id];
   if(!period)continue;
   const t=r.span-1+(r.phase||0),next=Math.ceil(t/period-1e-8)*period;
   if(r.span+next-t<=90){r.span+=next-t;count++}
  }
  if(count)queue();say('Переходов по фазе '+count+' · поддерживаются № 276, 277 и 285');
 };
 // Estimate screen-space motion by a bounded luminance block search.
 function flow(r,t){
  const ctx=mk(),draw=LampMotion.create(ctx);
  const frame=s=>{
   draw(r.id,s,...r.params,pointer);
   const rgb=sample(ctx);
   return Array.from({length:side()**2},(_,i)=>rgb[4*i]+2*rgb[4*i+1]+rgb[4*i+2]);
  };
  const l=frame(t),q=frame(t+.16),n=side();
  let best=Infinity,dx=0,dy=0;
  for(const i of [0,-1,1,-2,2])for(const j of [0,-1,1,-2,2]){
   let loss=0;
   for(let y=2;y<n-2;y++)for(let x=2;x<n-2;x++)loss+=Math.abs(l[y*n+x]-q[(y+j)*n+x+i]);
   if(loss<best){best=loss;dx=i;dy=j}
  }
  return [dx,dy];
 }
 $('match').onclick=()=>{
  const r=row[row.length-2],next=row[row.length-1];
  if(!r?.id||!next?.id)return say('Для стыка нужны две сцены подряд в конце очереди');
  const [u,v]=flow(r,(r.phase||0)+r.span-1);
  let best=0,offset=-1;
  for(let i=0;i<=20;i++){
   const [x,y]=flow(next,i*.25),score=(u*x+v*y)/(Math.hypot(u,v)*Math.hypot(x,y));
   if(score>best){best=score;offset=i*.25}
  }
  if(best<.7)return say('Совместимое направление не найдено');
  next.phase=offset;queue();say('Подходящее начало второй сцены · '+offset+' с');
 };
 $('applyMarks').onclick=()=>{
  const sorted=marks.slice().sort((a,b)=>a-b),end=length();
  if(sorted.length!==row.length-1||sorted.length===0)return say('Нужна одна метка на каждую смену номера');
  const spans=[...sorted,end].map((v,i)=>v-(sorted[i-1]||0));
  if(spans.some(v=>v<2||v>90))return say('Каждый интервал должен быть от 2 до 90 секунд');
  row.forEach((r,i)=>r.span=spans[i]);queue();say('Метки применены к очереди');
 };
 function show(dt){
  if(!row.length||flash)return renderRow(null,left,leftScene,0);
  const end=length()+($('parts').value==='canon'?bounded('lag'):0);
  $('seek').max=end;
  if(playing)duration=Math.min(duration+dt,end);
  if(selected&&duration>=selected){duration=selected;selected=0;playing=false}
  if(duration>=end)playing=false;
  if(!playing)$('playShow').textContent='Запустить';
  const {px,j,t,current,description}=splitAt(duration);
  if(t>=current.span)final={start:duration-t,end:duration-t+current.span};
  else if(j)final={start:duration-t-row[j-1].span,end:duration-t};
  $('seek').value=duration;
  $('position').textContent=description||'№ '+(j+1)+' · '+duration.toFixed(1)+' / '+end.toFixed(1)+' с';
  return px;
 }
 function pixels(now,dt){
  if(mode==='editor'){
   const c=book.image(now,true);raw=book.image(now,false);return c;
  }
  let v;
  if(mode==='show')v=show(dt);
  else{
   if(mode==='motion'){leftScene(id,elapsed,...params(),pointer);trace(left,now)}
   else if(mode==='sign')sign(+$('signId').value,elapsed);
   else if(mode==='games')games?.render(+$('gameId').value,elapsed);
   v=sample(left);
  }
  palette.process(v);
  raw=Array.from({length:side()**2},(_,i)=>LampColor.hex([v[4*i],v[4*i+1],v[4*i+2]]));
  return raw;
 }
 function paint(now,dt=0){
  const n=side(),step=480/n,bulbs=$('led').checked;
  latest=pixels(now,dt);
  front.fillStyle='#050c16';front.fillRect(0,0,480,480);
  for(let i=0;i<latest.length;i++){
   const x=i%n*step,y=Math.floor(i/n)*step;
   front.fillStyle=latest[i];
   if(bulbs){front.beginPath();front.arc(x+step*.5,y+step*.5,step*.44,0,Math.PI*2);front.fill()}
   else front.fillRect(x,y,step,step);
  }
  main.style.filter='blur('+(+$('diffuse').value*.58)+'px)';
  if(live&&now-sent>=145&&!sending&&!document.hidden){
   if(raw.length!==n*n){stop();say('Проверьте размер матрицы');return}
   const ticket=revision,clip=mode==='editor'&&recordShow;
   const rgb=raw.map(c=>LampColor.hex(LampColor.rgb(c).map(v=>v*.18)).slice(1)).join('');
   sent=now;wasSent=true;
   sending=send({op:'live',w:n,h:n,rgb,personal:true}).then(()=>{
    if(clip&&live&&!closed&&ticket===revision){recordShow=false;album?.shown()}
   }).catch(e=>{
    if(ticket!==revision)return;
    live=false;$('stream').disabled=!!releasing||screen==='gallery';$('status').textContent='Поток остановлен';say(e.message);
   }).finally(()=>sending=null);
  }
 }
 function tick(now){
  if(closed)return;
  if(!area.hidden&&!document.hidden&&now-lastPaint>40){
   const dt=paused||!last?0:Math.min((now-last)/1000,.15);
   last=lastPaint=now;elapsed+=dt*+$('speed').value/100;paint(now,dt);
  }
  raf=requestAnimationFrame(tick);
 }
 function visibility(){if(document.hidden){
  last=0;stop();lockAlbum()
 }}
 document.addEventListener('visibilitychange',visibility);
 $('stream').onclick=()=>{
  if(!send||sending||live||releasing)return;
  revision++;recordShow=mode==='editor';
  live=true;$('status').textContent='Pro · поток';$('stream').disabled=true;say('Поток на личную лампу · 18% значений RGB');
 };
 $('stop').onclick=async()=>{
  if(live||wasSent||releasing)await stop();
  else if(send)try{revision++;await send({op:'endLoop'});say('Запрос остановки цикла отправлен')}catch(e){say(e.message)}
 };
 $('guide').textContent=send?'Только личная Pro. Лампа должна быть включена. Поток использует до 18% RGB. Установите ограничение тока на самой лампе.':'Демонстрация без отправки на устройство.';
 $('stop').disabled=!send;
 $('exit').onclick=()=>{
  delete window.lockAlbum;delete window.albumResponse;
  window.Native?.albumScreen?.(false);
  closed=true;cancelAnimationFrame(raf);stop();window.removeEventListener('devicemotion',shake);
  document.removeEventListener('visibilitychange',visibility);games?.destroy?.();host.remove();
  if(home){home.inert=false;previous?.focus?.()}else location.assign('/pro.html');
 };
 choose(283);tab('motion');
 if(typeof sharedText==='string'){
  tab('sign');$('message').value=sharedText.slice(0,180);$('signId').value='394';$('signId').onchange();
 }
 $('exit').focus();paint(performance.now());raf=requestAnimationFrame(tick);
};
if(document.getElementById('lamp-workshop')){
 openWorkshop({kind:'fire',id:location.host,name:location.host},async(p,path,body)=>{
  const timeout=new AbortController(),timer=setTimeout(()=>timeout.abort(),5000);
  try{
  const result=await fetch(path,{signal:timeout.signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!result.ok)throw Error('HTTP '+result.status+' · Проверьте режим Pro и настройки доступа');
  return await result.json();
  }finally{clearTimeout(timer)}
 });
}
