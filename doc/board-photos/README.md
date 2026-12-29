# Как отличить ESP32-S3 от обычной ESP32

Отключите питание и сравните надпись на металлической крышке модуля.
Для увеличения нажмите на фотографию. На этих снимках платы лежат разъёмами в разные стороны.

| ESP32-S3-DevKitC-1 v1.1 | ESP32-DevKitC V4 |
|---|---|
| [![Два порта, справа на снимке](esp32-s3-devkitc-1.png)](esp32-s3-devkitc-1.png) | [![Один порт, слева на снимке](esp32-devkitc-v4.png)](esp32-devkitc-v4.png) |
| На модуле написано **ESP32-S3-WROOM-1**. Для первой прошивки через мост USB–UART используйте порт с надписью UART. | На модуле написано **ESP32-WROOM-32E**. Кабель передачи данных подключается к единственному порту Micro-USB. |

Число разъёмов зависит от производителя. Платы с USB-C могут выглядеть иначе.
На фотографии S3 видно обозначение E1N8. Проверьте память своей платы по артикулу,
даже если разъёмы и расположение кнопок совпадают.

* Для **ESP32-S3 N16R8** с 16 МБ Flash и 8 МБ PSRAM подходит FireLamp Pro, сборка `esp32S3_16MiB`.
* Для **классической ESP32 с 4 МБ Flash** рекомендуем FireLamp Lite, сборка `esp32_lite`.
* Если маркировка отличается, перед прошивкой сверьте [поддерживаемые платы](../../README.md#какая-плата-нужна) и [схемы подключения](../wiring/README.md).

## Интерактивная галерея

В локальной копии проекта откройте [index.html](index.html) в браузере.
Вкладки показывают одновременно на двух платах разъёмы, маркировку, общий вид и исходные иллюстрации.
Нажмите на снимок и увеличьте его кнопкой «+». Для возврата нажмите Esc.
Проверка выбранной памяти работает без связи с лампой.

Для размещения в своей справке скопируйте каталог целиком и укажите относительный путь
к галерее. Параметр `embed=1` оставляет сравнение и сведения об авторстве.

```html
<iframe src="board-photos/index.html?embed=1"
        title="Сравнение плат ESP32-S3 и ESP32"
        width="100%" height="940" loading="lazy"></iframe>
```

## Фотографии и лицензия

Оба аннотированных снимка предоставлены **Espressif Systems (Shanghai) Co., Ltd**
в [документации esp-dev-kits](https://github.com/espressif/esp-dev-kits/blob/aaa12ed05912ef3cda43debe8e4a45f06781da18/README.md#open-source-licensing).
Лицензия [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
распространяется на фотографии и их повёрнутые фрагменты. Доступен
[локальный текст лицензии](CC-BY-SA-4.0.txt). PNG сохранены без изменений.
Поворот, выделение участка и увеличение выполняются при просмотре.

* [ESP32-S3-DevKitC-1, вид спереди](https://github.com/espressif/esp-dev-kits/blob/aaa12ed05912ef3cda43debe8e4a45f06781da18/docs/_static/esp32-s3-devkitc-1/ESP32-S3-DevKitC-1_v2-annotated-photo.png) · [Руководство v1.1](https://github.com/espressif/esp-dev-kits/blob/aaa12ed05912ef3cda43debe8e4a45f06781da18/docs/en/esp32-s3-devkitc-1/user_guide_v1.1.rst) · [Сочетания памяти](https://github.com/espressif/esp-dev-kits/blob/aaa12ed05912ef3cda43debe8e4a45f06781da18/docs/en/esp32-s3-devkitc-1/ordering-info.inc).
* [ESP32-DevKitC V4 с ESP32-WROOM-32E](https://github.com/espressif/esp-dev-kits/blob/aaa12ed05912ef3cda43debe8e4a45f06781da18/docs/_static/esp32-devkitc/esp32-devkitc-v4-functional-overview.png) · [Руководство V4](https://github.com/espressif/esp-dev-kits/blob/aaa12ed05912ef3cda43debe8e4a45f06781da18/docs/en/esp32-devkitc/user_guide.rst).
