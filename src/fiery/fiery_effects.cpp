/*
    Effects from FieryLedLamp project (GyverLamp community firmware), running via compatibility layer
    see fiery_compat.h for details
*/

#include "fiery_compat.h"
#include <memory>
#include <ctime>
#include <LittleFS.h>

namespace fiery {

// ---- compatibility layer globals ----
uint8_t matrixWidth{16}, matrixHeight{16};
ModeType modes[MODE_AMOUNT];
uint8_t currentMode{0};
bool loadingFlag{true};
bool ONflag{true};
uint8_t FPSdelay{DYNAMIC};
CRGB *leds{nullptr};
LampStub myLamp;
static uint32_t effTimer{0};

uint16_t XY(uint8_t x, uint8_t y){ return static_cast<uint16_t>(y) * WIDTH + x; }
uint16_t getPixelNumber(uint8_t x, uint8_t y){ return XY(x, y); }

void drawPixelXY(int16_t x, int16_t y, CRGB color){
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  leds[XY(x, y)] = color;
}

uint32_t getPixColor(uint32_t i){
  if (i >= NUM_LEDS) return 0;
  return (static_cast<uint32_t>(leds[i].r) << 16) | (static_cast<uint32_t>(leds[i].g) << 8) | leds[i].b;
}

uint32_t getPixColorXY(int16_t x, int16_t y){
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return 0;
  return getPixColor(XY(x, y));
}

void fillAll(CRGB color){
  for (uint16_t i = 0; i < NUM_LEDS; i++) leds[i] = color;
}

uint16_t matrixFrameDelay(uint16_t baseDelay){ return baseDelay; }
uint16_t dynamicFrameDelay(){ return 256U - modes[currentMode].Speed; }

// ---- stubs for FieryLedLamp internals referenced by effects code ----
#define LOG                   if(0) Serial
#define ORIENTATION           (0U)          // strip goes up, matches buffer layout
#define LOW_DELAY             (15U)
#define HIGH_DELAY            (50U)
#define WARNING_BRI_DAY       (128U)
#define WARNING_BRI_NIGHT     (16U)
using fs::File;

static unsigned char (*matrixValue)[WIDTH_MAX]{nullptr};   // [HEIGHT_MAX] rows, allocated in begin()
static int16_t offset{0};
static uint8_t RuninTextOverEffects{0};
static bool day_night{true};
static const char* TextTicker = "";
static uint8_t ColorRunningText{0};
static void SetBrightness(uint8_t){}
// effects cycle interval, used by some effects to change patterns
struct FavoritesManager { static constexpr uint16_t Interval = 60; };
static bool fillString(const char*, CRGB, bool){ return true; }

// неточный, зато более быстрый квадратный корень
static float sqrt3(const float x){
  union { int i; float x; } u;
  u.x = x;
  u.i = (1<<29) + (u.i >> 1) - (1<<22);
  return u.x;
}

static uint8_t SpeedFactor(uint8_t spd){
  uint16_t result = ((uint32_t)spd * NUM_LEDS) / 1024UL;
  return result > 255U ? 255U : result;
}

// local time helpers (TimeLib style)
static time_t getCurrentLocalTime(){ return time(nullptr); }
static uint8_t hour(time_t t){ std::tm tm; localtime_r(&t, &tm); return tm.tm_hour; }
static uint8_t minute(time_t t){ std::tm tm; localtime_r(&t, &tm); return tm.tm_min; }

// effects access FastLED object to clear their buffer, within this namespace it is redirected to effect's buffer,
// brightness and output are controlled by FireLamp
struct FastLEDCompat {
  void clear(bool = false){ fillAll(CRGB::Black); }
  void show(){}
  void showColor(const CRGB&){}         // instant full-screen flash is not supported
  void setBrightness(uint8_t){}
  uint8_t getBrightness() const { return 255; }
  void delay(unsigned long ms){ ::delay(ms); }
};
static FastLEDCompat FastLED;

// forward declarations of effects functions
#include "fiery_protos.inc"

// ---- effects code ----
#include "fiery_effects.inc"
#include "fiery_effects_new.inc"
#include "fiery_noise.inc"

// ---- runner ----
bool run(uint8_t effect_id){
  currentMode = effect_id;
  switch (effect_id){
    case EFF_AVRORA: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); Avrora(); break;   // Аврора
    case EFF_FLOWERRUTA: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); FlowerRuta(); break;   // Аленький цветочек
    case EFF_BUTTERFLY: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); butterflyRoutine(); break;   // Бабочка
    case EFF_EFF_POOL: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); poolRoutine(); break;   // Бассейн
    case EFF_BAMBOO: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Bamboo(); break;   // Бамбук
    case EFF_MADNESS: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); madnessNoiseRoutine(); break;   // Безумие
    case EFF_WATERFALL: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); fire2012WithPalette(); break;   // Водопад
    case EFF_WATERFALL_4IN1: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); fire2012WithPalette4in1(); break;   // Водопад 4в1
    case EFF_MAGICLANTERN: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); MagicLantern(); break;   // Волшебный Фонарик
    case EFF_WINE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); colorsWine(); break;   // Вино
    case EFF_WHIRL_MULTI: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); whirlRoutine(false); break;   // Вихри разноцветные
    case EFF_STORMY_RAIN: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); stormyRain(); break;   // Гроза в банке
    case EFF_SMOKE_COLOR: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); MultipleStreamSmoke(true); break;   // Дым разноцветный
    case EFF_SWIRL: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Swirl(); break;   // Завиток
    case EFF_NEW_STARS: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); StarsEffect(); break;   // Звезды Новые
    case EFF_ZEBRA: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); zebraNoiseRoutine(); break;   // Зебра
    case EFF_TIXYLAND: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); TixyLand(); break;   // Земля Тикси
    case EFF_SNAKES: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); snakesRoutine(); break;   // Змейки
    case EFF_DROP_IN_WATER: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); DropInWater(); break;   // Капли на воде
    case EFF_DROPS: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); newMatrixRoutine(); break;   // Капли на стекле
    case EFF_LLAND: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); LLandRoutine(); break;   // Кипение
    case EFF_RINGS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); ringsRoutine(); break;   // Кодовый замок
    case EFF_COMET: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); RainbowCometRoutine(); break;   // Комета
    case EFF_COMET_COLOR: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); ColorCometRoutine(); break;   // Комета одноцветная
    case EFF_COMET_TWO: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); MultipleStream(); break;   // Комета двойная
    case EFF_COMET_THREE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); MultipleStream2(); break;   // Комета тройная
    case EFF_CONTACTS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Contacts(); break;   // Контакты
    case EFF_LAVA: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); lavaNoiseRoutine(); break;   // Лава
    case EFF_LAVALAMP: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); LavaLampRoutine(); break;   // Лавовая лампа
    case EFF_BUTTERFLYS_LAMP: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); butterflysRoutine(false); break;   // Лампа с мотыльками
    case EFF_FOREST: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); forestNoiseRoutine(); break;   // Лес
    case EFF_LUMENJER: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); lumenjerRoutine(); break;   // Люмeньep
    case EFF_PAINTS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); OilPaints(); break;   // Масляные краски
    case EFF_MATRIX: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); matrixRoutine(); break;   // Матрица
    case EFF_WEB_TOOLS: if (millis() - effTimer < matrixFrameDelay(FPSdelay)) return false; effTimer = millis(); WebTools(); break;   // Мечта дизайнера
    case EFF_MOSAIC: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); squaresNdotsRoutine(); break;   // Мозайка
    case EFF_BUTTERFLYS: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); butterflysRoutine(true); break;   // Moтыльки
    case EFF_BALLS_BOUNCE: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); bounceRoutine(); break;   // Мячики без границ
    case EFF_CHRISTMAS_TREE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); ChristmasTree(); break;   // Новогодняя Елка
    case EFF_NIGHTCITY: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); NightCity(); break;   // Ночной Город
    case EFF_FIRE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); fireRoutine(true); break;   // Огонь
    case EFF_FIRE_2018: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Fire2018_2(); break;   // Огонь 2018
    case EFF_FIRE_2020: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); fire2020Routine2(); break;   // Огонь 2020
    case EFF_FIRE_2021: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); Fire2021Routine(); break;   // Огонь 2021
    case EFF_FIREFLY_TOP: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); MultipleStream5(); break;   // Огoнь верховой
    case EFF_FIREFLY: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); MultipleStream3(); break;   // Огoнь парящий
    case EFF_FIRESPARKS: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); FireSparks(); break;   // Огонь с искрами
    case EFF_COLOR_RAIN: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); coloredRain(); break;   // Осадки
    case EFF_CLOUDS: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); cloudsNoiseRoutine(); break;   // Облака
    case EFF_OCEAN: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); oceanNoiseRoutine(); break;   // Океан
    case EFF_OCTOPUS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Octopus(); break;   // Осьминог
    case EFF_RAINBOW_STRIPE: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); rainbowStripeNoiseRoutine(); break;   // Павлин
    case EFF_HOURGLASS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Hourglass(); break;   // Песочные часы
    case EFF_PLASMA: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); plasmaNoiseRoutine(); break;   // Плазма
    case EFF_SPIDER: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); spiderRoutine(); break;   // Плазменная лампа
    case EFF_PLASMA_WAVES: if (millis() - effTimer < matrixFrameDelay(FPSdelay)) return false; effTimer = millis(); Plasma_Waves(); break;   // Плазменные волны
    case EFF_FLAME: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); execStringsFlame(); break;   // Пламя
    case EFF_PLANETEARTH: if (millis() - effTimer < matrixFrameDelay(FPSdelay)) return false; effTimer = millis(); PlanetEarth(); break;   // Планета Земля
    case EFF_BY_EFFECT: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); ByEffect(); break;   // Побочный эффект
    case EFF_POPCORN: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); popcornRoutine(); break;   // Попкорн
    case EFF_PRISMATA: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); PrismataRoutine(); break;   // Призмата
    case EFF_LEAPERS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); LeapersRoutine(); break;   // Пpыгyны
    case EFF_PULSE_WHITE: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); pulseRoutine(8U); break;   // Пульс белый
    case EFF_PULSE_RAINBOW: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); pulseRoutine(4U); break;   // Пульс радужный
    case EFF_RADIAL_WAWE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); RadialWave(); break;   // Радиальная волна
    case EFF_RAINBOW: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); rainbowNoiseRoutine(); break;   // Радуга 3D
    case EFF_RAINBOW_SPOT: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); RainbowSpot(); break;   // Радужное Пятно
    case EFF_RAINBOW_RINGS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); RainbowRings(); break;   // Радужные кольца
    case EFF_SNAKE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); MultipleStream8(); break;   // Радужный змей
    case EFF_RAIN: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); RainRoutine(); break;   // Разноцветный дождь
    case EFF_DANDELIONS: if (millis() - effTimer < matrixFrameDelay(FPSdelay)) return false; effTimer = millis(); Dandelions(); break;   // Разноцветные одуванчики
    case EFF_RIVERS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); BotswanaRivers(); break;   // Реки Ботсваны
    case EFF_LIGHTERS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); lightersRoutine(); break;   // Светлячки
    case EFF_FEATHER_CANDLE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); FeatherCandleRoutine(); break;   // Свеча
    case EFF_AURORA: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); polarRoutine(); break;   // Северное сияние
    case EFF_SERPENTINE: if (millis() - effTimer < matrixFrameDelay(50U)) return false; effTimer = millis(); Serpentine(); break;   // Серпантин
    case EFF_SCANNER: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Scanner(); break;   // Сканер
    case EFF_SNOW: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Snowfall(); break;   // Снегопад
    case EFF_SPECTRUM: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Spectrum(); break;   // Спектрум
    case EFF_ARROWS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); arrowsRoutine(); break;   // Стрелки
    case EFF_STROBE: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); StrobeAndDiffusion(); break;   // Строб.Хаос.Дифузия
    case EFF_SHADOWS: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); shadowsRoutine(); break;   // Тени
    case EFF_PACIFIC: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); pacificRoutine(); break;   // Тихий океан
    case EFF_TORNADO: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); Tornado(); break;   // Торнадо
    case EFF_SIMPLE_RAIN: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); simpleRain(); break;   // Tyчкa в банке
    case EFF_FIREWORK: if (millis() - effTimer < matrixFrameDelay(FPSdelay)) return false; effTimer = millis(); Firework(); break;   // Фейерверк
    case EFF_FIREWORK_2: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); fireworksRoutine(); break;   // Фейерверк 2
    case EFF_FONTAN: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Fountain(); break;   // Фонтан
    case EFF_TRICOLOR: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); FlagRoutine(); break;   // Флаг (Триколор)
    case EFF_COLOR: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); colorRoutine(); break;   // Цвет
    case EFF_EFF_COLORED_PYTHON: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); Colored_Python(); break;   // Цветной Питон
    case EFF_EFF_LOTUS: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); LotusFlower(); break;   // Цветок лотоса
    case EFF_TURBULENCE: if (millis() - effTimer < dynamicFrameDelay()) return false; effTimer = millis(); Turbulence(); break;   // Цифровая турбулентность
    case EFF_SPHERES: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); spheresRoutine(); break;   // Шapы
    case EFF_EFF_COLOR_FADED: if (millis() - effTimer < matrixFrameDelay(15U)) return false; effTimer = millis(); colorFaded(); break;   // Цвет с затуханием
    default: return false;
  }
  return true;
}

static std::unique_ptr<CRGB[]> _buff;

// large shared buffers are allocated only while FieryLedLamp effect is running
void end(){
  leds = nullptr;
  _buff.reset();
  delete[] ledsbuff;     ledsbuff = nullptr;
  delete[] noise3d;      noise3d = nullptr;
  delete[] noise;        noise = nullptr;
  delete[] matrixValue;  matrixValue = nullptr;
}

bool begin(uint8_t w, uint8_t h){
  end();
  matrixWidth = constrain(w, WIDTH_MIN, WIDTH_MAX);
  matrixHeight = constrain(h, HEIGHT_MIN, HEIGHT_MAX);
  _buff.reset(new (std::nothrow) CRGB[NUM_LEDS]);
  leds = _buff.get();
  ledsbuff = new (std::nothrow) CRGB[NUM_LEDS_MAX]();
  noise3d = new (std::nothrow) uint8_t[NUM_LAYERSMAX][WIDTH_MAX][HEIGHT_MAX]();
  noise = new (std::nothrow) uint8_t[MAX_NOISE_DIMENSION][MAX_NOISE_DIMENSION]();
  matrixValue = new (std::nothrow) unsigned char[HEIGHT_MAX][WIDTH_MAX]();
  if (!leds || !ledsbuff || !noise3d || !noise || !matrixValue){
    end();
    return false;
  }
  fillAll(CRGB::Black);
  loadingFlag = true;
  effTimer = 0;
  FPSdelay = DYNAMIC;
  return true;
}

}   // namespace fiery
