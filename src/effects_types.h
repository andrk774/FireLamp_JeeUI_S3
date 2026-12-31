/*
Copyright © 2020 Dmytro Korniienko (kDn)
JeeUI2 lib used under MIT License Copyright (c) 2019 Marsel Akhkamov

    This file is part of FireLamp_JeeUI.

    FireLamp_JeeUI is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    FireLamp_JeeUI is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with FireLamp_JeeUI.  If not, see <https://www.gnu.org/licenses/>.

  (Этот файл — часть FireLamp_JeeUI.

   FireLamp_JeeUI - свободная программа: вы можете перераспространять ее и/или
   изменять ее на условиях Стандартной общественной лицензии GNU в том виде,
   в каком она была опубликована Фондом свободного программного обеспечения;
   либо версии 3 лицензии, либо (по вашему выбору) любой более поздней
   версии.

   FireLamp_JeeUI распространяется в надежде, что она будет полезной,
   но БЕЗО ВСЯКИХ ГАРАНТИЙ; даже без неявной гарантии ТОВАРНОГО ВИДА
   или ПРИГОДНОСТИ ДЛЯ ОПРЕДЕЛЕННЫХ ЦЕЛЕЙ. Подробнее см. в Стандартной
   общественной лицензии GNU.

   Вы должны были получить копию Стандартной общественной лицензии GNU
   вместе с этой программой. Если это не так, см.
   <https://www.gnu.org/licenses/>.)
*/

/*
 * Aurora: https://github.com/pixelmatix/aurora
 * Copyright (c) 2014 Jason Coon
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

#pragma once
#include <FastLED.h>
#include "color_palette.h"

/**
 * @brief enumerated list of visual effects
 * 
 */
enum class effect_t : uint32_t {
empty = (0U),                             // пустой черный квадрат :)
whitelight,                               // Белый свет
colors,                                   // Смена цвета
attractor,                                // Притяжение
balls,                                    // Шары
bouncingballs,                            // Прыгающие мячики
bubbles,                                  // Бульбулятор (круги)
cells,                                    // Клеточки (Ёлки-палки)
cube,                                     // Блуждающий кубик
DNA,                                      // ДНК
drift,                                    // Дрифт
fairy,                                    // Фея
fire2012,                                 // Огонь 2012
fire2021,                                 // Огонь от Степко
fireflies,                                // Светлячки со шлейфом
fireveil,                                 // Огненная вуаль, Кометы, Парящие огни +
flags,                                    // Флаги
flock,                                    // Стая и Хищник
fountain,                                 // Источник
frizzles,                                 // Вьющийся цвет (с) Stepko
liquidlamp,                               // Лава-лампа
magma,                                    // Магма
matrix,                                   // Матрица
maze,                                     // Лабиринт
metaballs,                                // Метасферы
nexus,                                    // Nexus
noise3d,                                  // 3D-шум
oscillator,                               // Осциллятор 
paintball,                                // Пейнтбол
picassoBalls,                             // Пикассо Меташары
picassoShapes,                            // Пикассо фигуры
pile,                                     // Цветные Драже
pulse,                                    // Пульс
radialfire,                               // Радиальный Огонь (неопалимая купелина)
rainbow2d,                                // Радуга универсальная
rubik,                                    // Куб 2D, кубик-рубика
sinusoid,                                 // Синусоид
smokeballs,                               // Детские Сны (stepko)
smoker,                                   // Дым
sparkles,                                 // Конфетти
spballs,                                  // Н.Тесла
spiral,                                   // Спираль
starfall,                                 // Метель + Звездопад
stars,                                    // Звезды
starships,                                // Звездный Десант
tixyland,                                 // Тикси Ленд
twinkles,                                 // Мерцание
watercolors,                              // Акварель
waves,                                    // Волны
whirls,                                   // Вихри
spectrum,                                 // Спектр (звуковой эквалайзер)
// effects from FieryLedLamp project, see src/fiery
fy_avrora,                                // Аврора
fy_flowerruta,                            // Аленький цветочек
fy_butterfly,                             // Бабочка
fy_pool,                                  // Бассейн
fy_bamboo,                                // Бамбук
fy_madness,                               // Безумие
fy_waterfall,                             // Водопад
fy_waterfall4,                            // Водопад 4в1
fy_magiclantern,                          // Волшебный Фонарик
fy_wine,                                  // Вино
fy_whirlmulti,                            // Вихри разноцветные
fy_stormyrain,                            // Гроза в банке
fy_smokecolor,                            // Дым разноцветный
fy_swirl,                                 // Завиток
fy_newstars,                              // Звезды Новые
fy_zebra,                                 // Зебра
fy_tixyland,                              // Земля Тикси
fy_snakes,                                // Змейки
fy_dropinwater,                           // Капли на воде
fy_drops,                                 // Капли на стекле
fy_lland,                                 // Кипение
fy_rings,                                 // Кодовый замок
fy_comet,                                 // Комета
fy_cometcolor,                            // Комета одноцветная
fy_comettwo,                              // Комета двойная
fy_cometthree,                            // Комета тройная
fy_contacts,                              // Контакты
fy_lava,                                  // Лава
fy_lavalamp,                              // Лавовая лампа
fy_butterflylamp,                         // Лампа с мотыльками
fy_forest,                                // Лес
fy_lumenjer,                              // Люмeньep
fy_paints,                                // Масляные краски
fy_matrix,                                // Матрица
fy_webtools,                              // Мечта дизайнера
fy_mosaic,                                // Мозайка
fy_butterflys,                            // Moтыльки
fy_ballsbounce,                           // Мячики без границ
fy_xmastree,                              // Новогодняя Елка
fy_nightcity,                             // Ночной Город
fy_fire,                                  // Огонь
fy_fire2018,                              // Огонь 2018
fy_fire2020,                              // Огонь 2020
fy_fire2021,                              // Огонь 2021
fy_firefly_top,                           // Огoнь верховой
fy_firefly,                               // Огoнь парящий
fy_firesparks,                            // Огонь с искрами
fy_colorrain,                             // Осадки
fy_clouds,                                // Облака
fy_ocean,                                 // Океан
fy_octopus,                               // Осьминог
fy_peacock,                               // Павлин
fy_hourglass,                             // Песочные часы
fy_plasma,                                // Плазма
fy_spider,                                // Плазменная лампа
fy_plasmawaves,                           // Плазменные волны
fy_flame,                                 // Пламя
fy_planetearth,                           // Планета Земля
fy_byeffect,                              // Побочный эффект
fy_popcorn,                               // Попкорн
fy_prismata,                              // Призмата
fy_leapers,                               // Пpыгyны
fy_pulsewhite,                            // Пульс белый
fy_pulserainbow,                          // Пульс радужный
fy_radialwave,                            // Радиальная волна
fy_rainbow3d,                             // Радуга 3D
fy_rainbowspot,                           // Радужное Пятно
fy_rainbowrings,                          // Радужные кольца
fy_rainbowsnake,                          // Радужный змей
fy_rain,                                  // Разноцветный дождь
fy_dandelions,                            // Разноцветные одуванчики
fy_rivers,                                // Реки Ботсваны
fy_lighters,                              // Светлячки
fy_candle,                                // Свеча
fy_aurora,                                // Северное сияние
fy_serpentine,                            // Серпантин
fy_scanner,                               // Сканер
fy_snow,                                  // Снегопад
fy_fyspectrum,                            // Спектрум
fy_arrows,                                // Стрелки
fy_strobe,                                // Строб.Хаос.Дифузия
fy_shadows,                               // Тени
fy_pacific,                               // Тихий океан
fy_tornado,                               // Торнадо
fy_simplerain,                            // Tyчкa в банке
fy_firework,                              // Фейерверк
fy_firework2,                             // Фейерверк 2
fy_fontan,                                // Фонтан
fy_tricolor,                              // Флаг (Триколор)
fy_color,                                 // Цвет
fy_python,                                // Цветной Питон
fy_lotus,                                 // Цветок лотоса
fy_turbulence,                            // Цифровая турбулентность
fy_spheres,                               // Шapы
fy_colorfaded,                           // Цвет с затуханием
tetris,
snakegame,
arkanoid,
traffic,
curtain,
dawn,
patchwork,
patterns,
balance
};



// effect index names
static constexpr const char* T_attractor = "attractor";
static constexpr const char* T_balls = "balls";
static constexpr const char* T_bouncingballs = "bouncingballs";
static constexpr const char* T_bubbles = "bubbles";
static constexpr const char* T_cells = "cells";
static constexpr const char* T_colors = "colors";
static constexpr const char* T_cube = "cube";
static constexpr const char* T_DNA = "DNA";
static constexpr const char* T_drift = "drift";
static constexpr const char* T_empty = "empty";
static constexpr const char* T_fairy = "fairy";
static constexpr const char* T_fire2012 = "fire2012";
static constexpr const char* T_fire2021 = "fire2021";
static constexpr const char* T_fireflies = "fireflies";
static constexpr const char* T_fireveil = "fireveil";
static constexpr const char* T_flags = "flags";
static constexpr const char* T_flock = "flock";
static constexpr const char* T_fountain = "fountain";
static constexpr const char* T_frizzles = "frizzles";
static constexpr const char* T_liquidlamp = "liquidlamp";
static constexpr const char* T_magma = "magma";
static constexpr const char* T_matrix = "matrix";
static constexpr const char* T_maze = "maze";
static constexpr const char* T_metaballs = "metaballs";
static constexpr const char* T_nexus = "nexus";
static constexpr const char* T_noise3d = "noise3d";
static constexpr const char* T_oscillator = "oscillator";
static constexpr const char* T_paintball = "paintball";
static constexpr const char* T_picassoBalls = "picassoBalls";
static constexpr const char* T_picassoShapes = "picassoShapes";
static constexpr const char* T_pile = "pile";
static constexpr const char* T_pulse = "pulse";
static constexpr const char* T_radialfire = "radialfire";
static constexpr const char* T_rainbow2d = "rainbow2d";
static constexpr const char* T_rubik = "rubik";
static constexpr const char* T_sinusoid = "sinusoid";
static constexpr const char* T_smokeballs = "smokeballs";
static constexpr const char* T_smoker = "smoker";
static constexpr const char* T_sparkles = "sparkles";
static constexpr const char* T_spballs = "spballs";
static constexpr const char* T_spiral = "spiral";
static constexpr const char* T_starfall = "starfall";
static constexpr const char* T_stars = "stars";
static constexpr const char* T_starships = "starships";
static constexpr const char* T_tixyland = "tixyland";
static constexpr const char* T_twinkles = "twinkles";
static constexpr const char* T_watercolors = "watercolors";
static constexpr const char* T_waves = "waves";
static constexpr const char* T_whirls = "whirls";
static constexpr const char* T_whitelight = "whitelight";
static constexpr const char* T_spectrum = "spectrum";
static constexpr const char* T_fy_avrora = "fy_avrora";
static constexpr const char* T_fy_flowerruta = "fy_flowerruta";
static constexpr const char* T_fy_butterfly = "fy_butterfly";
static constexpr const char* T_fy_pool = "fy_pool";
static constexpr const char* T_fy_bamboo = "fy_bamboo";
static constexpr const char* T_fy_madness = "fy_madness";
static constexpr const char* T_fy_waterfall = "fy_waterfall";
static constexpr const char* T_fy_waterfall4 = "fy_waterfall4";
static constexpr const char* T_fy_magiclantern = "fy_magiclantern";
static constexpr const char* T_fy_wine = "fy_wine";
static constexpr const char* T_fy_whirlmulti = "fy_whirlmulti";
static constexpr const char* T_fy_stormyrain = "fy_stormyrain";
static constexpr const char* T_fy_smokecolor = "fy_smokecolor";
static constexpr const char* T_fy_swirl = "fy_swirl";
static constexpr const char* T_fy_newstars = "fy_newstars";
static constexpr const char* T_fy_zebra = "fy_zebra";
static constexpr const char* T_fy_tixyland = "fy_tixyland";
static constexpr const char* T_fy_snakes = "fy_snakes";
static constexpr const char* T_fy_dropinwater = "fy_dropinwater";
static constexpr const char* T_fy_drops = "fy_drops";
static constexpr const char* T_fy_lland = "fy_lland";
static constexpr const char* T_fy_rings = "fy_rings";
static constexpr const char* T_fy_comet = "fy_comet";
static constexpr const char* T_fy_cometcolor = "fy_cometcolor";
static constexpr const char* T_fy_comettwo = "fy_comettwo";
static constexpr const char* T_fy_cometthree = "fy_cometthree";
static constexpr const char* T_fy_contacts = "fy_contacts";
static constexpr const char* T_fy_lava = "fy_lava";
static constexpr const char* T_fy_lavalamp = "fy_lavalamp";
static constexpr const char* T_fy_butterflylamp = "fy_butterflylamp";
static constexpr const char* T_fy_forest = "fy_forest";
static constexpr const char* T_fy_lumenjer = "fy_lumenjer";
static constexpr const char* T_fy_paints = "fy_paints";
static constexpr const char* T_fy_matrix = "fy_matrix";
static constexpr const char* T_fy_webtools = "fy_webtools";
static constexpr const char* T_fy_mosaic = "fy_mosaic";
static constexpr const char* T_fy_butterflys = "fy_butterflys";
static constexpr const char* T_fy_ballsbounce = "fy_ballsbounce";
static constexpr const char* T_fy_xmastree = "fy_xmastree";
static constexpr const char* T_fy_nightcity = "fy_nightcity";
static constexpr const char* T_fy_fire = "fy_fire";
static constexpr const char* T_fy_fire2018 = "fy_fire2018";
static constexpr const char* T_fy_fire2020 = "fy_fire2020";
static constexpr const char* T_fy_fire2021 = "fy_fire2021";
static constexpr const char* T_fy_firefly_top = "fy_firefly_top";
static constexpr const char* T_fy_firefly = "fy_firefly";
static constexpr const char* T_fy_firesparks = "fy_firesparks";
static constexpr const char* T_fy_colorrain = "fy_colorrain";
static constexpr const char* T_fy_clouds = "fy_clouds";
static constexpr const char* T_fy_ocean = "fy_ocean";
static constexpr const char* T_fy_octopus = "fy_octopus";
static constexpr const char* T_fy_peacock = "fy_peacock";
static constexpr const char* T_fy_hourglass = "fy_hourglass";
static constexpr const char* T_fy_plasma = "fy_plasma";
static constexpr const char* T_fy_spider = "fy_spider";
static constexpr const char* T_fy_plasmawaves = "fy_plasmawaves";
static constexpr const char* T_fy_flame = "fy_flame";
static constexpr const char* T_fy_planetearth = "fy_planetearth";
static constexpr const char* T_fy_byeffect = "fy_byeffect";
static constexpr const char* T_fy_popcorn = "fy_popcorn";
static constexpr const char* T_fy_prismata = "fy_prismata";
static constexpr const char* T_fy_leapers = "fy_leapers";
static constexpr const char* T_fy_pulsewhite = "fy_pulsewhite";
static constexpr const char* T_fy_pulserainbow = "fy_pulserainbow";
static constexpr const char* T_fy_radialwave = "fy_radialwave";
static constexpr const char* T_fy_rainbow3d = "fy_rainbow3d";
static constexpr const char* T_fy_rainbowspot = "fy_rainbowspot";
static constexpr const char* T_fy_rainbowrings = "fy_rainbowrings";
static constexpr const char* T_fy_rainbowsnake = "fy_rainbowsnake";
static constexpr const char* T_fy_rain = "fy_rain";
static constexpr const char* T_fy_dandelions = "fy_dandelions";
static constexpr const char* T_fy_rivers = "fy_rivers";
static constexpr const char* T_fy_lighters = "fy_lighters";
static constexpr const char* T_fy_candle = "fy_candle";
static constexpr const char* T_fy_aurora = "fy_aurora";
static constexpr const char* T_fy_serpentine = "fy_serpentine";
static constexpr const char* T_fy_scanner = "fy_scanner";
static constexpr const char* T_fy_snow = "fy_snow";
static constexpr const char* T_fy_fyspectrum = "fy_fyspectrum";
static constexpr const char* T_fy_arrows = "fy_arrows";
static constexpr const char* T_fy_strobe = "fy_strobe";
static constexpr const char* T_fy_shadows = "fy_shadows";
static constexpr const char* T_fy_pacific = "fy_pacific";
static constexpr const char* T_fy_tornado = "fy_tornado";
static constexpr const char* T_fy_simplerain = "fy_simplerain";
static constexpr const char* T_fy_firework = "fy_firework";
static constexpr const char* T_fy_firework2 = "fy_firework2";
static constexpr const char* T_fy_fontan = "fy_fontan";
static constexpr const char* T_fy_tricolor = "fy_tricolor";
static constexpr const char* T_fy_color = "fy_color";
static constexpr const char* T_fy_python = "fy_python";
static constexpr const char* T_fy_lotus = "fy_lotus";
static constexpr const char* T_fy_turbulence = "fy_turbulence";
static constexpr const char* T_fy_spheres = "fy_spheres";
static constexpr const char* T_fy_colorfaded = "fy_colorfaded";
static constexpr const char* T_tetris = "tetris";
static constexpr const char* T_snakegame = "snakegame";
static constexpr const char* T_arkanoid = "arkanoid";
static constexpr const char* T_traffic = "traffic";
static constexpr const char* T_curtain = "curtain";
static constexpr const char* T_dawn = "dawn";
static constexpr const char* T_patchwork = "patchwork";
static constexpr const char* T_patterns = "patterns";
static constexpr const char* T_balance = "balance";


// firmware defined static index names for each of available effects
#ifdef LAMP_FEATURE_MIC
static constexpr std::array<effect_t, 151> fw_effects_index = {
#else
static constexpr std::array<effect_t, 150> fw_effects_index = {
#endif
  effect_t::empty,
  effect_t::bouncingballs,
  effect_t::fireveil,
  effect_t::fire2012,
  effect_t::liquidlamp,
  effect_t::magma,
  effect_t::metaballs,
  effect_t::nexus,
  effect_t::picassoBalls,
  effect_t::picassoShapes,
  effect_t::radialfire,
  effect_t::smokeballs,
  effect_t::whirls,
  effect_t::noise3d,
  effect_t::flock,
  // effects ported from older firmware
  effect_t::whitelight,
  effect_t::colors,
  effect_t::attractor,
  effect_t::balls,
  effect_t::bubbles,
  effect_t::cells,
  effect_t::cube,
  effect_t::DNA,
  effect_t::fairy,
  effect_t::fountain,
  effect_t::fireflies,
  effect_t::flags,
  effect_t::frizzles,
  effect_t::maze,
  effect_t::oscillator,
  effect_t::paintball,
  effect_t::pile,
  effect_t::pulse,
  effect_t::rainbow2d,
  effect_t::rubik,
  effect_t::sinusoid,
  effect_t::smoker,
  effect_t::sparkles,
  effect_t::spballs,
  effect_t::spiral,
  effect_t::starfall,
  effect_t::stars,
  effect_t::starships,
  effect_t::twinkles,
  effect_t::watercolors,
  effect_t::waves
#ifdef LAMP_FEATURE_MIC
  , effect_t::spectrum
#endif
  // effects from FieryLedLamp project
  , effect_t::fy_avrora
  , effect_t::fy_flowerruta
  , effect_t::fy_butterfly
  , effect_t::fy_pool
  , effect_t::fy_bamboo
  , effect_t::fy_madness
  , effect_t::fy_waterfall
  , effect_t::fy_waterfall4
  , effect_t::fy_magiclantern
  , effect_t::fy_wine
  , effect_t::fy_whirlmulti
  , effect_t::fy_stormyrain
  , effect_t::fy_smokecolor
  , effect_t::fy_swirl
  , effect_t::fy_newstars
  , effect_t::fy_zebra
  , effect_t::fy_tixyland
  , effect_t::fy_snakes
  , effect_t::fy_dropinwater
  , effect_t::fy_drops
  , effect_t::fy_lland
  , effect_t::fy_rings
  , effect_t::fy_comet
  , effect_t::fy_cometcolor
  , effect_t::fy_comettwo
  , effect_t::fy_cometthree
  , effect_t::fy_contacts
  , effect_t::fy_lava
  , effect_t::fy_lavalamp
  , effect_t::fy_butterflylamp
  , effect_t::fy_forest
  , effect_t::fy_lumenjer
  , effect_t::fy_paints
  , effect_t::fy_matrix
  , effect_t::fy_webtools
  , effect_t::fy_mosaic
  , effect_t::fy_butterflys
  , effect_t::fy_ballsbounce
  , effect_t::fy_xmastree
  , effect_t::fy_nightcity
  , effect_t::fy_fire
  , effect_t::fy_fire2018
  , effect_t::fy_fire2020
  , effect_t::fy_fire2021
  , effect_t::fy_firefly_top
  , effect_t::fy_firefly
  , effect_t::fy_firesparks
  , effect_t::fy_colorrain
  , effect_t::fy_clouds
  , effect_t::fy_ocean
  , effect_t::fy_octopus
  , effect_t::fy_peacock
  , effect_t::fy_hourglass
  , effect_t::fy_plasma
  , effect_t::fy_spider
  , effect_t::fy_plasmawaves
  , effect_t::fy_flame
  , effect_t::fy_planetearth
  , effect_t::fy_byeffect
  , effect_t::fy_popcorn
  , effect_t::fy_prismata
  , effect_t::fy_leapers
  , effect_t::fy_pulsewhite
  , effect_t::fy_pulserainbow
  , effect_t::fy_radialwave
  , effect_t::fy_rainbow3d
  , effect_t::fy_rainbowspot
  , effect_t::fy_rainbowrings
  , effect_t::fy_rainbowsnake
  , effect_t::fy_rain
  , effect_t::fy_dandelions
  , effect_t::fy_rivers
  , effect_t::fy_lighters
  , effect_t::fy_candle
  , effect_t::fy_aurora
  , effect_t::fy_serpentine
  , effect_t::fy_scanner
  , effect_t::fy_snow
  , effect_t::fy_fyspectrum
  , effect_t::fy_arrows
  , effect_t::fy_strobe
  , effect_t::fy_shadows
  , effect_t::fy_pacific
  , effect_t::fy_tornado
  , effect_t::fy_simplerain
  , effect_t::fy_firework
  , effect_t::fy_firework2
  , effect_t::fy_fontan
  , effect_t::fy_tricolor
  , effect_t::fy_color
  , effect_t::fy_python
  , effect_t::fy_lotus
  , effect_t::fy_turbulence
  , effect_t::fy_spheres
  , effect_t::fy_colorfaded
  , effect_t::tetris
  , effect_t::snakegame
  , effect_t::arkanoid
  , effect_t::traffic
  , effect_t::curtain
  , effect_t::dawn
  , effect_t::patchwork
  , effect_t::patterns
  , effect_t::balance
};

/**
 * @brief firmware defined index label for each of available effects
 * @warning the order of elements in this array MUST match the order in effect_t enum!
 */
static constexpr std::array<const char*, 155> fw_effects_nameindex = {
T_empty,
T_whitelight,
T_colors,
T_attractor,
T_balls,
T_bouncingballs,
T_bubbles,
T_cells,
T_cube,
T_DNA,
T_drift,
T_fairy,
T_fire2012,
T_fire2021,
T_fireflies,
T_fireveil,
T_flags,
T_flock,
T_fountain,
T_frizzles,
T_liquidlamp,
T_magma,
T_matrix,
T_maze,
T_metaballs,
T_nexus,
T_noise3d,
T_oscillator,
T_paintball,
T_picassoBalls,
T_picassoShapes,
T_pile,
T_pulse,
T_radialfire,
T_rainbow2d,
T_rubik,
T_sinusoid,
T_smokeballs,
T_smoker,
T_sparkles,
T_spballs,
T_spiral,
T_starfall,
T_stars,
T_starships,
T_tixyland,
T_twinkles,
T_watercolors,
T_waves,
T_whirls,
T_spectrum,
T_fy_avrora,
T_fy_flowerruta,
T_fy_butterfly,
T_fy_pool,
T_fy_bamboo,
T_fy_madness,
T_fy_waterfall,
T_fy_waterfall4,
T_fy_magiclantern,
T_fy_wine,
T_fy_whirlmulti,
T_fy_stormyrain,
T_fy_smokecolor,
T_fy_swirl,
T_fy_newstars,
T_fy_zebra,
T_fy_tixyland,
T_fy_snakes,
T_fy_dropinwater,
T_fy_drops,
T_fy_lland,
T_fy_rings,
T_fy_comet,
T_fy_cometcolor,
T_fy_comettwo,
T_fy_cometthree,
T_fy_contacts,
T_fy_lava,
T_fy_lavalamp,
T_fy_butterflylamp,
T_fy_forest,
T_fy_lumenjer,
T_fy_paints,
T_fy_matrix,
T_fy_webtools,
T_fy_mosaic,
T_fy_butterflys,
T_fy_ballsbounce,
T_fy_xmastree,
T_fy_nightcity,
T_fy_fire,
T_fy_fire2018,
T_fy_fire2020,
T_fy_fire2021,
T_fy_firefly_top,
T_fy_firefly,
T_fy_firesparks,
T_fy_colorrain,
T_fy_clouds,
T_fy_ocean,
T_fy_octopus,
T_fy_peacock,
T_fy_hourglass,
T_fy_plasma,
T_fy_spider,
T_fy_plasmawaves,
T_fy_flame,
T_fy_planetearth,
T_fy_byeffect,
T_fy_popcorn,
T_fy_prismata,
T_fy_leapers,
T_fy_pulsewhite,
T_fy_pulserainbow,
T_fy_radialwave,
T_fy_rainbow3d,
T_fy_rainbowspot,
T_fy_rainbowrings,
T_fy_rainbowsnake,
T_fy_rain,
T_fy_dandelions,
T_fy_rivers,
T_fy_lighters,
T_fy_candle,
T_fy_aurora,
T_fy_serpentine,
T_fy_scanner,
T_fy_snow,
T_fy_fyspectrum,
T_fy_arrows,
T_fy_strobe,
T_fy_shadows,
T_fy_pacific,
T_fy_tornado,
T_fy_simplerain,
T_fy_firework,
T_fy_firework2,
T_fy_fontan,
T_fy_tricolor,
T_fy_color,
T_fy_python,
T_fy_lotus,
T_fy_turbulence,
T_fy_spheres,
T_fy_colorfaded,
T_tetris,
T_snakegame,
T_arkanoid,
T_traffic,
T_curtain,
T_dawn,
T_patchwork,
T_patterns,
T_balance
};


// ==== Константы для эффектов ====

#define BALLS_AMOUNT           (7U)                 // максимальное количество "шариков"
#define LIGHTERS_AM            (32U)                // светлячки
#define LIGHTERS_MAX           (100U)               // максимальное количество снежинок/звезд в эффекте "Метель/Звездопад"

// ------------- светлячки со шлейфом -------------
//#define BALLS_AMOUNT         (7U)                 // максимальное количество "шариков"
#define CLEAR_PATH             (1U)                 // очищать путь
#define TRACK_STEP             (70U)                // длина хвоста шарика (чем больше цифра, тем хвост короче)

// ------------- метель -------------
#define SNOW_DENSE             (60U)                 // плотность снега
#define SNOW_TAIL_STEP         (100U)                // длина хвоста
#define SNOW_SATURATION        (0U)                  // насыщенность (от 0 до 255)

// ------------- звездопад -------------
#define STAR_DENSE             (60U)                 // плотность комет
#define STAR_TAIL_STEP         (100U)                // длина хвоста кометы
#define STAR_SATURATION        (150U)                // насыщенность кометы (от 0 до 255)


// ------------------------------ ЭФФЕКТ КУБИК 2D ----------------------
// (c) SottNick
// refactored by Vortigont
#define CUBE2D_MAX_SIZE 7       // максимальный размер обрабатываемых квадратов (AxA)
#define CUBE2D_PAUSE_FRAMES 20   // число кадров паузы между трансформациями

// ----------- Эффект "Звезды" адаптация SottNick
#define CENTER_DRIFT_SPEED 6U         // скорость перемещения плавающего центра возникновения звёзд
#define STAR_BLENDER 128U             // хз что это

// ---- Эффект "Мотыльки"
// (с) Сотнег, https://community.alexgyver.ru/threads/wifi-lampa-budilnik-obsuzhdenie-proekta.1411/post-49262
#define BUTTERFLY_MAX_COUNT           (64U) // максимальное количество мотыльков
#define BUTTERFLY_FIX_COUNT           (28U) // количество мотыльков для режима, конда бегунок Масштаб регулирует цвет

// ***************** НАСТРОЙКИ ГЕНЕРАЦИИ ЛАБИРИНТА *****************
#define MAZE_GAMEMODE 0        // режим игры: 0 - видим весь лабиринт, 1 - видим вокруг себя часть
#define MAZE_FOV 3             // область видимости в режиме игры 1
#define MAZE_SHIFT 0                   // (1 да / 0 нет) смещение лабиринта (чтобы не видеть нижнюю и левую стену)
