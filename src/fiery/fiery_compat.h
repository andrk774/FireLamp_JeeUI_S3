/*
    Compatibility layer to run effects from FieryLedLamp project in FireLamp_JeeUI
    https://github.com/... (FieryLedLamp, GyverLamp community firmware)

    FieryLedLamp effects are written in a "GyverLamp" style - plain functions working with global variables,
    'leds[]' buffer with XY() mapping and Speed/Scale settings in 'modes[currentMode]'.
    This layer provides those globals within 'fiery' namespace, effects code is included almost unchanged.
    Coordinates: x - from left to right, y - from BOTTOM to top (GyverLamp convention),
    the buffer is flipped vertically when copied to FireLamp canvas.

    Effects authors: SottNick, Stepko, kostyamat, Palpalych, SlingMaster, Vortigont, kDn, Сотнег and others
    from GyverLamp community, see comments in the effects code.
*/
#pragma once
#include <Arduino.h>
#include <FastLED.h>

namespace fiery {

// ---- matrix size ----
#define WIDTH_MAX             (64U)
#define HEIGHT_MAX            (64U)
#define NUM_LEDS_MAX          (uint16_t)(WIDTH_MAX * HEIGHT_MAX)
#define MAX_NOISE_DIMENSION   ((WIDTH_MAX > HEIGHT_MAX) ? WIDTH_MAX : HEIGHT_MAX)
#define WIDTH_MIN             (8U)
#define HEIGHT_MIN            (8U)

extern uint8_t matrixWidth, matrixHeight;
#define WIDTH                 (matrixWidth)
#define HEIGHT                (matrixHeight)
#define NUM_LEDS              (uint16_t)(WIDTH * HEIGHT)
#define CENTER_X_MINOR        ((uint8_t)((WIDTH / 2U) - ((WIDTH - 1U) & 0x01U)))
#define CENTER_Y_MINOR        ((uint8_t)((HEIGHT / 2U) - ((HEIGHT - 1U) & 0x01U)))
#define CENTER_X_MAJOR        ((uint8_t)(WIDTH / 2U + (WIDTH % 2U)))
#define CENTER_Y_MAJOR        ((uint8_t)(HEIGHT / 2U + (HEIGHT % 2U)))
#define MAX_DIMENSION_RUNTIME ((uint8_t)max(WIDTH, HEIGHT))
#define SEGMENTS              (1U)
#define DYNAMIC               (0U)
#define MODE_AMOUNT           (132U)
#define trackingOBJECT_MAX_COUNT (100U)  // max number of tracked objects in effects

// ---- effects ids (same numbering as in FieryLedLamp) ----
#define EFF_WHITE_COLOR         (  0U)    // Бeлый cвeт
#define EFF_AVRORA              (  1U)    // Аврора
#define EFF_WATERCOLOR          (  2U)    // Акварель
#define EFF_FLOWERRUTA          (  3U)    // Аленький цветочек
#define EFF_BUTTERFLY           (  4U)    // Бабочка
#define EFF_EFF_POOL            (  5U)    // Бассейн
#define EFF_BAMBOO              (  6U)    // Бамбук
#define EFF_MADNESS             (  7U)    // Безумие
#define EFF_BALLROUTINE         (  8U)    // Блуждающий кубик
#define EFF_WATERFALL           (  9U)    // Водопад
#define EFF_WATERFALL_4IN1      ( 10U)    // Водопад 4в1
#define EFF_WAVES               ( 11U)    // Волны
#define EFF_MAGICLANTERN        ( 12U)    // Волшебный Фонарик
#define EFF_WINE                ( 13U)    // Вино
#define EFF_WHIRL               ( 14U)    // Вихри пламени
#define EFF_WHIRL_MULTI         ( 15U)    // Вихри разноцветные
#define EFF_STARFALL            ( 16U)    // Вьюга
#define EFF_STORMY_RAIN         ( 17U)    // Гроза в банке
#define EFF_DNA                 ( 18U)    // ДНК
#define EFF_SMOKE               ( 19U)    // Дым
#define EFF_SMOKE_COLOR         ( 20U)    // Дым разноцветный
#define EFF_SMOKEBALLS          ( 21U)    // Дымовые шашки
#define EFF_LIQUIDLAMP          ( 22U)    // Жидкая лампа
#define EFF_LIQUIDLAMP_AUTO     ( 23U)    // Жидкая лампа авто
#define EFF_SWIRL               ( 24U)    // Завиток
#define EFF_STARS               ( 25U)    // Звезды
#define EFF_NEW_STARS           ( 26U)    // Звезды Новые
#define EFF_ZEBRA               ( 27U)    // Зебра
#define EFF_TIXYLAND            ( 28U)    // Земля Тикси
#define EFF_SNAKES              ( 29U)    // Змейки
#define EFF_FOUNTAIN            ( 30U)    // Источник
#define EFF_DROP_IN_WATER       ( 31U)    // Капли на воде
#define EFF_DROPS               ( 32U)    // Капли на стекле
#define EFF_LLAND               ( 33U)    // Кипение
#define EFF_RINGS               ( 34U)    // Кодовый замок
#define EFF_COMET               ( 35U)    // Комета
#define EFF_COMET_COLOR         ( 36U)    // Комета одноцветная
#define EFF_COMET_TWO           ( 37U)    // Комета двойная
#define EFF_COMET_THREE         ( 38U)    // Комета тройная
#define EFF_CONTACTS            ( 39U)    // Контакты
#define EFF_SPARKLES            ( 40U)    // Конфетти
#define EFF_CUBE2D              ( 41U)    // Кубик Рубика
#define EFF_LAVA                ( 42U)    // Лава
#define EFF_LAVALAMP            ( 43U)    // Лавовая лампа
#define EFF_BUTTERFLYS_LAMP     ( 44U)    // Лампа с мотыльками
#define EFF_FOREST              ( 45U)    // Лес
#define EFF_LUMENJER            ( 46U)    // Люмeньep
#define EFF_MAGMA               ( 47U)    // Магма
#define EFF_PAINTS              ( 48U)    // Масляные краски
#define EFF_MATRIX              ( 49U)    // Матрица
#define EFF_TWINKLES            ( 50U)    // Мерцание
#define EFF_METABALLS           ( 51U)    // Метоболз
#define EFF_WEB_TOOLS           ( 52U)    // Мечта дизайнера
#define EFF_MOSAIC              ( 53U)    // Мозайка
#define EFF_BUTTERFLYS          ( 54U)    // Moтыльки
#define EFF_BBALLS              ( 55U)    // Мячики
#define EFF_BALLS_BOUNCE        ( 56U)    // Мячики без границ
#define EFF_CHRISTMAS_TREE      ( 57U)    // Новогодняя Елка
#define EFF_NIGHTCITY           ( 58U)    // Ночной Город
#define EFF_FIRE                ( 59U)    // Огонь
#define EFF_FIRE_2012           ( 60U)    // Огонь 2012
#define EFF_FIRE_2018           ( 61U)    // Огонь 2018
#define EFF_FIRE_2020           ( 62U)    // Огонь 2020
#define EFF_FIRE_2021           ( 63U)    // Огонь 2021
#define EFF_FIREFLY_TOP         ( 64U)    // Огoнь верховой
#define EFF_FIREFLY             ( 65U)    // Огoнь парящий
#define EFF_FIRESPARKS          ( 66U)    // Огонь с искрами
#define EFF_COLOR_RAIN          ( 67U)    // Осадки
#define EFF_OSCILLATING         ( 68U)    // Осциллятор
#define EFF_CLOUDS              ( 69U)    // Облака
#define EFF_OCEAN               ( 70U)    // Океан
#define EFF_OCTOPUS             ( 71U)    // Осьминог
#define EFF_RAINBOW_STRIPE      ( 72U)    // Павлин
#define EFF_HOURGLASS           ( 73U)    // Песочные часы
#define EFF_PAINTBALL           ( 74U)    // Пейнтбол
#define EFF_PICASSO             ( 75U)    // Пикассо
#define EFF_PLASMA              ( 76U)    // Плазма
#define EFF_SPIDER              ( 77U)    // Плазменная лампа
#define EFF_PLASMA_WAVES        ( 78U)    // Плазменные волны
#define EFF_FLAME               ( 79U)    // Пламя
#define EFF_PLANETEARTH         ( 80U)    // Планета Земля
#define EFF_BY_EFFECT           ( 81U)    // Побочный эффект
#define EFF_POPCORN             ( 82U)    // Попкорн
#define EFF_PRISMATA            ( 83U)    // Призмата
#define EFF_ATTRACT             ( 84U)    // Притяжение
#define EFF_LEAPERS             ( 85U)    // Пpыгyны
#define EFF_PULSE               ( 86U)    // Пульс
#define EFF_PULSE_WHITE         ( 87U)    // Пульс белый
#define EFF_PULSE_RAINBOW       ( 88U)    // Пульс радужный
#define EFF_RADIAL_WAWE         ( 89U)    // Радиальная волна
#define EFF_RAINBOW_VER         ( 90U)    // Радуга
#define EFF_RAINBOW             ( 91U)    // Радуга 3D
#define EFF_RAINBOW_SPOT        ( 92U)    // Радужное Пятно
#define EFF_RAINBOW_RINGS       ( 93U)    // Радужные кольца
#define EFF_SNAKE               ( 94U)    // Радужный змей
#define EFF_RAIN                ( 95U)    // Разноцветный дождь
#define EFF_DANDELIONS          ( 96U)    // Разноцветные одуванчики
#define EFF_RIVERS              ( 97U)    // Реки Ботсваны
#define EFF_LIGHTERS            ( 98U)    // Светлячки
#define EFF_LIGHTER_TRACES      ( 99U)    // Светлячки со шлейфом
#define EFF_FEATHER_CANDLE      (100U)    // Свеча
#define EFF_AURORA              (101U)    // Северное сияние
#define EFF_SERPENTINE          (102U)    // Серпантин
#define EFF_SCANNER             (103U)    // Сканер
#define EFF_SINUSOID3           (104U)    // Синусоид
#define EFF_COLORS              (105U)    // Смена цвета
#define EFF_SNOW                (106U)    // Снегопад
#define EFF_SPECTRUM            (107U)    // Спектрум
#define EFF_SPIRO               (108U)    // Спирали
#define EFF_FLOCK               (109U)    // Стая
#define EFF_FLOCK_N_PR          (110U)    // Стая и хищник
#define EFF_ARROWS              (111U)    // Стрелки
#define EFF_STROBE              (112U)    // Строб.Хаос.Дифузия
#define EFF_SHADOWS             (113U)    // Тени
#define EFF_PACIFIC             (114U)    // Тихий океан
#define EFF_TORNADO             (115U)    // Торнадо
#define EFF_SIMPLE_RAIN         (116U)    // Tyчкa в банке
#define EFF_FIREWORK            (117U)    // Фейерверк
#define EFF_FIREWORK_2          (118U)    // Фейерверк 2
#define EFF_FAIRY               (119U)    // Фея
#define EFF_FONTAN              (120U)    // Фонтан
#define EFF_TRICOLOR            (121U)    // Флаг (Триколор)
#define EFF_COLOR               (122U)    // Цвет
#define EFF_EFF_COLORED_PYTHON  (123U)    // Цветной Питон
#define EFF_EFF_SAND            (124U)    // Цветные драже
#define EFF_COLOR_FRIZZLES      (125U)    // Цветные кудри
#define EFF_EFF_LOTUS           (126U)    // Цветок лотоса
#define EFF_TURBULENCE          (127U)    // Цифровая турбулентность
#define EFF_SPHERES             (128U)    // Шapы
#define EFF_NEXUS               (129U)    // Nexus
#define EFF_EFF_COLOR_FADED     (130U)    // Цвет с затуханием
#define EFF_CLOCK               (131U)    // Часы

// ---- effect settings ----
struct ModeType {
  uint8_t Brightness = 50U;
  uint8_t Speed = 225U;
  uint8_t Scale = 40U;
};
extern ModeType modes[MODE_AMOUNT];
extern uint8_t currentMode;
extern bool loadingFlag;
extern bool ONflag;
extern uint8_t FPSdelay;

// default {brightness, speed, scale} for each effect
static const uint8_t defaultSettings[][3] PROGMEM = {
  {  10,   1,  50}, // Бeлый cвeт
  {  35,  90,  50}, // Аврора
  {  25, 200,  65}, // Акварель
  {  20, 215,  60}, // Аленький цветочек
  {  20,  11,   3}, // Бабочка
  {  25, 185,  63}, // Бассейн
  {  20, 215,  90}, // Бамбук
  {  35,  20,  60}, // Безумие
  {  20, 150,  50}, // Блуждающий кубик
  {  30, 212,  54}, // Водопад
  {  20, 195,  22}, // Водопад 4в1
  {  40, 233,  80}, // Волны
  {  45, 175,  60}, // Волшебный Фонарик
  {  80, 205,  40}, // Вино
  {  25, 210,   1}, // Вихри пламени
  {  20, 210,  86}, // Вихри разноцветные
  {  55, 191,  54}, // Вьюга
  {  40, 210,   8}, // Гроза в банке
  {  30,  80,  95}, // ДНК
  {  25, 195, 100}, // Дым
  {  25, 190,  30}, // Дым разноцветный
  {  30, 170,  25}, // Дымовые шашки
  {  20, 110,   1}, // Жидкая лампа
  {  20, 124,  39}, // Жидкая лампа авто
  {  30, 195,  30}, // Завиток
  {  25, 215,  99}, // Звезды
  {  25,  18,  26}, // Звезды Новые
  {  15,   8,  21}, // Зебра
  {  20, 212,  76}, // Земля Тикси
  {  20,  40,  15}, // Змейки
  {  25, 233,  30}, // Источник
  {  20, 200,  55}, // Капли на воде
  {  20,  40,  59}, // Капли на стекле
  {  15, 240,  18}, // Кипение
  {  30, 205,  91}, // Кодовый замок
  {  20, 205,  28}, // Комета
  {  20, 212,  69}, // Комета одноцветная
  {  25, 186,  19}, // Комета двойная
  {  25, 186,   9}, // Комета тройная
  {  25, 200,  60}, // Контакты
  {  30, 142,  63}, // Конфетти
  {  45, 222,  92}, // Кубик Рубика
  {  15,   9,  24}, // Лава
  {  15, 240,   1}, // Лавовая лампа
  {  30,  61,  20}, // Лампа с мотыльками
  {  15,  15,  95}, // Лес
  {  20, 200,  40}, // Люмeньep
  {  16, 205,  20}, // Магма
  {  15, 195,  50}, // Масляные краски
  {  25, 186,  23}, // Матрица
  {  25, 235,   4}, // Мерцание
  {  15,  72,   3}, // Метоболз
  {  28,  70,  20}, // Мечта дизайнера
  {  15, 205,  50}, // Мозайка
  {  20,  61,  20}, // Moтыльки
  {  15, 255,  26}, // Мячики
  {  25, 255,  85}, // Мячики без границ
  {  30, 165,  30}, // Новогодняя Елка
  {  35,  50,  25}, // Ночной Город
  {  25, 210,   1}, // Огонь
  {  15, 220,  63}, // Огонь 2012
  {  30, 220,  15}, // Огонь 2018
  {  20, 225,  11}, // Огонь 2020
  {  25, 150,  22}, // Огонь 2021
  {  26, 190,  15}, // Огoнь верховой
  {  30, 200,  15}, // Огoнь парящий
  {  30,  80,  64}, // Огонь с искрами
  {  20, 205, 149}, // Осадки
  {  15, 208, 100}, // Осциллятор
  {  20,  15,  34}, // Облака
  {  20,   8,  12}, // Океан
  {  15, 200,  51}, // Осьминог
  {  20,   5,  12}, // Павлин
  {  20, 150,   1}, // Песочные часы
  {  25, 195,   1}, // Пейнтбол
  {  15, 220,  40}, // Пикассо
  {  10,  20,  35}, // Плазма
  {  10,  30,  82}, // Плазменная лампа
  {  15,  15,  50}, // Плазменные волны
  {  30,  45,   3}, // Пламя
  {  25, 128,  75}, // Планета Земля
  {  40, 165,  30}, // Побочный эффект
  {  10,  70,  16}, // Попкорн
  {  15, 100,  88}, // Призмата
  {  20, 205,  65}, // Притяжение
  {  25, 203,   5}, // Пpыгyны
  {  20, 185,   6}, // Пульс
  {  20, 179,  11}, // Пульс белый
  {  20, 185,  31}, // Пульс радужный
  {  15, 220,  50}, // Радиальная волна
  {  10, 215,  50}, // Радуга
  {  10,  13,  60}, // Радуга 3D
  {  40, 200,  40}, // Радужное Пятно
  {  20, 128,  25}, // Радужные кольца
  {  15, 205, 100}, // Радужный змей
  {  15, 205,   1}, // Разноцветный дождь
  {  20,  50,  90}, // Разноцветные одуванчики
  {  12, 175,  50}, // Реки Ботсваны
  {  15, 180,  23}, // Светлячки
  {  15, 185,  93}, // Светлячки со шлейфом
  {  20, 220,   8}, // Свеча
  {  15, 160,  64}, // Северное сияние
  {  15,  75,  50}, // Серпантин
  {  50, 230,  40}, // Сканер
  {  20, 127,  75}, // Синусоид
  {  25, 240,   1}, // Смена цвета
  {  10, 205,  90}, // Снегопад
  {  25, 175, 100}, // Спектрум
  {  15,  45,   3}, // Спирали
  {  15, 136,   4}, // Стая
  {  15, 128,  80}, // Стая и хищник
  {  80, 165,  40}, // Стрелки
  {  25,   1,  45}, // Строб.Хаос.Дифузия
  {  50, 160,   1}, // Тени
  {  20, 127, 100}, // Тихий океан
  {  15, 127,  50}, // Торнадо
  {  50, 210,   2}, // Tyчкa в банке
  {  25, 180,  70}, // Фейерверк
  {  15, 240,  75}, // Фейерверк 2
  {  20, 212,  85}, // Фея
  {  40, 250,  75}, // Фонтан
  {  20,  55,  13}, // Флаг (Триколор)
  {  20, 240,  65}, // Цвет
  {  20, 127,  92}, // Цветной Питон
  {  15, 195,  80}, // Цветные драже
  {  25, 128,  60}, // Цветные кудри
  {  15, 150,  45}, // Цветок лотоса
  {  15, 215,  35}, // Цифровая турбулентность
  {  20,  50,   5}, // Шapы
  {  25,  85,  20}, // Nexus
  {   2,   1,   3}, // Цвет с затуханием
  {  30, 214,  80}  // Часы
};

// ---- frame buffer ----
extern CRGB *leds;

uint16_t XY(uint8_t x, uint8_t y);
uint16_t getPixelNumber(uint8_t x, uint8_t y);
void drawPixelXY(int16_t x, int16_t y, CRGB color);
uint32_t getPixColor(uint32_t thisSegm);
uint32_t getPixColorXY(int16_t x, int16_t y);
void fillAll(CRGB color);
inline void effectServiceTick(){}
uint16_t matrixFrameDelay(uint16_t baseDelay);
uint16_t dynamicFrameDelay();

// some effects call pixel mapping via lamp object
struct LampStub {
  uint16_t getPixelNumber(uint8_t x, uint8_t y){ return XY(x, y); }
};
extern LampStub myLamp;

// FireLamp hook: power off the lamp (used by "color with fade" effect)
void lampPowerOff();

// ---- effects runner interface ----

/**
 * @brief run one frame of an effect with FieryLedLamp id
 * @return true if frame was rendered, false if frame was skipped due to frame rate control
 */
bool run(uint8_t effect_id);

/**
 * @brief prepare buffers for a matrix of specified size and reset effect state
 * @return false if memory can't be allocated
 */
bool begin(uint8_t w, uint8_t h);

// release buffers
void end();

}   // namespace fiery
