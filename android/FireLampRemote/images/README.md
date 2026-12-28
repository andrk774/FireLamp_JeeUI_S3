# Галерея FireLamp

[Пульт для Android](../README.md) · [Прошивка](../../../README.md) · [Радио](../../../doc/RADIO.md)

Нажмите на изображение, чтобы открыть его в полном размере. В галерее собраны снимки интерфейса и кадры демонстрации. Экраны показаны в браузере с тестовыми устройствами.

## Версия 1.4 · ИК-пульты

[Обучение кнопок](../../../doc/IR.md)

<p><img src="v1.4/hx17.png" alt="HX1838" width="200"> <img src="v1.4/hx24.png" alt="RGB 24" width="200"> <img src="v1.4/hx44.png" alt="RGB 44" width="200"></p>

## FireLamp Remote 1.3

[Пиксельный экран](../../../doc/POCKET.md)

<img src="v1.3/app.png" width="250" alt="Рюкзак и галерея"> <img src="v1.3/joy.png" width="250" alt="Лабиринт и джойстик">

## FireLamp Remote 1.2

Пульт, редактор виджетов, подсветка телевизора и гирлянда на окнах.

<p>
  <a href="v1.2/home.png"><img src="v1.2/home.png" width="180" alt="Пульт"></a>
  <a href="v1.2/editor.png"><img src="v1.2/editor.png" width="180" alt="Редактор виджетов"></a>
  <a href="v1.2/tv.png"><img src="v1.2/tv.png" width="180" alt="Подсветка ТВ"></a>
  <a href="v1.2/garland.png"><img src="v1.2/garland.png" width="180" alt="Гирлянда"></a>
</p>

[Гирлянда на балконе 20 × 10](v1.2/balcony.png) · [Выбор размеров, направления ленты и питания](../../../doc/BALCONY.md)

[Калькулятор для балкона](../../../doc/BALCONY.md) · [Экран телефона](../../../doc/balcony/planner-390.png) · [Экран компьютера](../../../doc/balcony/planner-1120.png)

## Интернет-радио

Слева показан экран телефона, справа — веб-плеер лампы. Для примера использованы вымышленные станции.

<p>
  <a href="v1.2/FireLamp-1.2-Android.png"><img src="v1.2/FireLamp-1.2-Android.png" width="185" alt="Радио в приложении"></a>
  <a href="v1.2/FireLamp-1.2-Web.png"><img src="v1.2/FireLamp-1.2-Web.png" width="550" alt="Радио в веб-панели"></a>
</p>

### Поиск по каталогу Radio Browser

Этот снимок показывает ответ каталога с реальными названиями станций. Доступность потока и звук проверяются отдельно.

![Каталог Radio Browser](v1.2/FireLamp-1.2-Radio-Browser.png)

## Веб-панели прошивки

<p>
  <a href="web/Plus-1280.png"><img src="web/Plus-1280.png" width="365" alt="Панель Pro"></a>
  <a href="web/stage-1280.png"><img src="web/stage-1280.png" width="365" alt="Редактор сцен"></a>
</p>

| Раздел | Телефон | Телефон | Планшет | Планшет | Компьютер |
|---|---:|---:|---:|---:|---:|
| Панель Pro | [320 px](web/Plus-320.png) | [390 px](web/Plus-390.png) | [720 px](web/Plus-720.png) | [980 px](web/Plus-980.png) | [1280 px](web/Plus-1280.png) |
| Студия | [320 px](web/Studio-320.png) | [390 px](web/Studio-390.png) | [720 px](web/Studio-720.png) | [980 px](web/Studio-980.png) | [1280 px](web/Studio-1280.png) |
| Мастерская | [320 px](web/Lab-320.png) | [390 px](web/Lab-390.png) | — | — | [1280 px](web/Lab-1280.png) |
| Сцены | [320 px](web/stage-320.png) | [390 px](web/stage-390.png) | — | — | [1280 px](web/stage-1280.png) |
| Центр управления | [320 px](web/Lamp-Center-320.png) | [390 px](web/Lamp-Center-390.png) | — | — | [1280 px](web/Lamp-Center-1280.png) |
| Ранний вариант пульта | [320 px](web/FireLamp-320.png) | [390 px](web/FireLamp-390.png) | — | — | [1280 px](web/FireLamp-1280.png) |

[Цвет и палитры RGB в Мастерской](web/FireLamp-RGB.png)

## Динамическая подсветка

Кадры демонстрации с синтетическим видеорядом. В каталоге приложения её можно собрать командой `bash tools/preview.sh`.

<p>
  <a href="lights/led-vid-1.png"><img src="lights/led-vid-1.png" width="365" alt="Подсветка ТВ"></a>
  <a href="lights/led-vid-6.png"><img src="lights/led-vid-6.png" width="365" alt="Бегущая строка"></a>
  <a href="lights/led-vid-9.png"><img src="lights/led-vid-9.png" width="365" alt="Огоньки"></a>
  <a href="lights/led-vid-11.png"><img src="lights/led-vid-11.png" width="365" alt="Часы и температура"></a>
</p>

## Проверка интерфейса радио

Тестовые экраны показывают пустой список и активный плеер. Строка с тегами проверяет безопасное отображение названия станции как текста.

| Клиент | Пустой список | Воспроизведение |
|---|---|---|
| Телефон | [Открыть](checks/phone-empty.png) | [Открыть](checks/phone-playing.png) |
| Лампа | [Открыть](checks/web-empty.png) | [Открыть](checks/web-playing.png) |

## Предыдущие версии

- Remote 1.1 с ручным вводом ссылок — [телефон](v1.1/FireLamp-Radio-Android.png) · [веб-плеер](v1.1/FireLamp-Radio-Web.png) · [телефон без станций](v1.1/ui-phone-empty.png) · [веб-плеер без станций](v1.1/ui-web-empty.png)
- Remote 1.0 — [Пульт](v1.0/FireLamp-Remote-home.png) · [Редактор виджетов](v1.0/FireLamp-Remote-editor.png) · [Подсветка ТВ](v1.0/FireLamp-Remote-tv.png) · [Гирлянда](v1.0/FireLamp-Remote-garland.png)
- Первые варианты пульта — [главная](prototypes/remote-home.png) · [телевизор](prototypes/remote-tv.png)
- Прототип радио — [телефон без станций](prototypes/rd-phone-empty.png) · [телефон с плеером](prototypes/rd-phone-playing.png) · [веб-панель без станций](prototypes/rd-web-empty.png) · [веб-панель с плеером](prototypes/rd-web-playing.png)
