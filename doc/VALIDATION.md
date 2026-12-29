# Проверки FireLamp

## Быстрый запуск без глобальных пакетов

Из корня проекта в Linux с Python 3.12–3.13, модулем venv и g++ выполните `bash extra/tests/fresh_install.sh`. Этот сценарий также запускается в GitHub Actions. Он создаёт чистый временный HOME и отдельное окружение без pip, отключает пользовательские пакеты Python, проверяет расчёт напряжения, часы по готовой раскладке, запуск справки проигрывателя и тесты стенда. Содержимое каталога пользователя сохраняется. Сценарий покрывает автономный запуск и не устанавливает Android SDK и драйверы.

Для остальных Python-тестов установите зависимости в новом окружении.

```sh
python3 -m venv /tmp/firelamp-host
. /tmp/firelamp-host/bin/activate
python -m pip install -r extra/requirements-host.txt
python -B extra/tests/verify_tools.py
python -B extra/tests/verification_test.py
python -B extra/tests/offline_kit_test.py
python -B extra/tests/pixel_relay_test.py
python -B extra/tests/lamp_gateway_test.py
```

Проверка импортов использует AST для Python-файлов в extra. Динамические загрузки, исполняемые файлы системы и необязательные драйверы в служебных утилитах требуют отдельной проверки. Для теста Node-RED запустите `node extra/gateway/node-red-test.cjs` с Node.js 22.

## Обновление Remote

В Actions выберите Build firmware → Run workflow и отметьте проверку Remote 1.3 → 1.4. Она собирает исторические версии из двух закреплённых коммитов, подписывает их одним временным ключом и устанавливает на чистый эмулятор Android 14. Проверяются имя демонстрационного проекта UpgradeDemo и интервал обновления в 30 секунд после установки поверх предыдущей версии. APK и ключ не публикуются. Сценарий не запускается на телефоне. Для локального воспроизведения нужен чистый запущенный эмулятор с доступным adb, Android SDK 35, Build Tools 35.0.0, Java 17 и полная история Git. Команда — `python3 -B extra/tests/remote_upgrade.py`. Автоматизация использует дерево доступности WebView. Изменения клавиатуры или образа Android могут потребовать настройки поиска элементов. На момент добавления этот сценарий ещё не прошёл фактическую проверку в эмуляторе.

## Отчёт о стендах

В [таблицу](verified-kits.csv) добавляйте только фактические замеры. Для каждого экземпляра задайте обезличенную метку, дату в формате ГГГГ-ММ-ДД, плату, матрицу, приёмник, версию прошивки, число LED, измеренное напряжение в вольтах, пиковый ток в амперах, число успешных приёмов и число попыток. Десятичный разделитель — точка. Уникальная запись определяется датой, образцом и версией. Не добавляйте MAC-адреса, имена владельцев или сетевые данные.

Команда `python3 -B extra/tests/verified_kits.py` формирует таблицу для сводки Actions. Пустой список означает, что подтверждённых аппаратных замеров пока нет. В сводке отдельно отмечены пропуски публикации без тега, проверки обновления вне ручного запуска и пропуски из-за зависимостей. Результаты проверки таймера и сравнения с эталоном указаны в сводках соответствующих профилей.

## Дополнительные проверки 1.6

Для проверки изменений в радио, обновлении и обмене с контроллером установите Python-зависимости из списка выше. Понадобятся g++, FFmpeg, Node.js 22 и Playwright с Chromium. Для тестов радио нужны установленные зависимости профиля Pro. Все команды выполняются из корня репозитория. Они не прошивают плату.

```sh
python3 -B extra/tests/schedule_pair_test.py
python3 -B extra/tests/pilot_test.py
python3 -B extra/tests/family_test.py
python3 -B extra/tests/label_budget_test.py
python3 -B extra/tests/radio_reuse.py
bash tests/test_radio_player.sh
bash tests/test_radio.sh
node extra/tests/family.cjs
node extra/tests/repair.cjs
node extra/tests/workshop.cjs
node android/FireLampRemote/tests/city_slices.cjs
bash android/FireLampRemote/tools/test.sh
```

Чтобы проверить по USB файлы реального комплекта с имитацией последовательного порта, задайте переменную `UI_DIR` с путём к каталогу `ui` перед запуском `node extra/tests/repair.cjs`. Для самого микроконтроллера используйте шаги из [REPAIR.md](REPAIR.md).

Для программных проверок на моделях отдельных стендов выполните следующие команды.

```sh
g++ -std=c++17 -Wall -Wextra -Werror -pedantic extra/FieldDeck/simulate.cpp -o /tmp/firelamp-field-test
/tmp/firelamp-field-test
g++ -std=c++17 -Wall -Wextra -Werror -pedantic -fsanitize=undefined extra/PixelDeck/simulate.cpp -o /tmp/firelamp-pixels
/tmp/firelamp-pixels
g++ -std=c++17 -Wall -Wextra -Werror -pedantic -fsanitize=undefined extra/tests/panel_transfer.cpp -o /tmp/firelamp-transfer
/tmp/firelamp-transfer
python3 -B extra/tests/ir_bench_test.py
python3 -B extra/tests/frame_lab_test.py
python3 -B extra/tests/pixel_probe_test.py
```

Сборки стендов можно проверить с PlatformIO через `pio run -d extra/FieldDeck`, `pio run -d extra/IrBench`, `pio run -d extra/FrameLab` и `pio run -d extra/PixelDeck`. Для работы с датчиками или подключённым усилителем обязательно сверяйте распиновку отдельного проекта. Обычная прошивка и четыре стенда собираются по отдельности.
