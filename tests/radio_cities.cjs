'use strict';
// Run with node tests/radio_cities.cjs. No network, local storage or browser DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const file = path.join(__dirname, '../data/radio-cities.js');
const source = fs.readFileSync(file);
assert.ok(source.length<95000);
const window = {};
vm.runInNewContext(source.toString('utf8'),{window});
const {suggest, match} = window.RadioCities;
const all = suggest('','',10000);
const ru = suggest('','ru',10000);
assert.ok(all.length>1900 && ru.length>1100);
assert.ok(new Set(all.map(city=>city.code)).size>=190);
assert.ok(ru.every(c=>c.code==='RU'));
for (const c of all) {
  assert.ok(c.name.length>0 && c.name.length<=60 && /^[А-ЯЁ]/.test(c.name));
  assert.match(c.code,/^[A-Z]{2}$/);
  assert.ok(Number.isFinite(c.lat) && Math.abs(c.lat)<=90);
  assert.ok(Number.isFinite(c.lon) && Math.abs(c.lon)<=180);
  assert.ok(c.aliases.length>0 && c.aliases.every(s=>typeof s==='string' && s.length>0));
  assert.equal(match(c.name,c.code),c,c.name+' / '+c.code);
}
assert.equal(suggest('', '').length,15);
assert.equal(suggest('м','ru',3).length,3);
assert.equal(suggest('м','RU',0).length,0);
assert.equal(suggest('м','RU',-1).length,0);
assert.equal(suggest('м','RU')[0].name,'Москва');
assert.equal(suggest('Миас','RU')[0].name,'Миасс');
assert.equal(suggest('Chelya','RU')[0].name,'Челябинск');
assert.equal(suggest('Петерб','RU')[0].name,'Санкт-Петербург');
assert.equal(match('Миасское','RU').name,'Миасское');
assert.equal(match('Миа','RU'),null);
assert.equal(match('Миасс','DE'),null);
assert.equal(match('','RU'),null);
assert.equal(match('unknown-city',''),null);
assert.equal(match('Троицк','RU'),null);
assert.equal(suggest('Троицк','RU').filter(c=>c.name.includes('(')).length,2);
assert.equal(match('Троицк (Челябинская обл.)','RU').name,'Троицк (Челябинская обл.)');
assert.equal(match('Аксай',''),null);
assert.equal(match('Аксай','RU').code,'RU');
assert.equal(match('Аксай','KZ').code,'KZ');
for (const [query,code,name,lat,lon] of [
  ['  miASS  ','ru','Миасс',55.05,60.11],['москва','RU','Москва',55.75,37.62],
  ['Санкт Петербург','RU','Санкт-Петербург',59.94,30.31],['Златоуст','RU','Златоуст',55.17,59.65],
  ['Астана','KZ','Астана',51.18,71.43],['Мінск','BY','Минск',53.9,27.57],
  ['Київ','UA','Киев',50.44,30.52],['LONDON','GB','Лондон',51.51,-.12],
  ['New York','US','Нью-Йорк',40.75,-73.98],['Tokyo','JP','Токио',35.69,139.75],
  ['Кишинев','MD','Кишинёв',47.01,28.86],['Buenos Aires','AR','Буэнос-Айрес',-34.6,-58.4],
]) {
  const city=match(query,code);
  assert.equal(city.name,name);
  assert.ok(Math.abs(city.lat-lat)<.03 && Math.abs(city.lon-lon)<.03);
}
for (const [query,name] of [
  ['Moskva','Москва'],['Moscow','Москва'],['СПб','Санкт-Петербург'],['St.Petersburg','Санкт-Петербург'],
  ['Питер','Санкт-Петербург'],['Nizhny Novgorod','Нижний Новгород'],['Орел','Орёл'],
  ['Алма-Ата','Алматы'],['Нур-Султан','Астана'],['München','Мюнхен'],['Wien','Вена'],
  ['New‑York','Нью-Йорк'],['Пекин','Пекин'],['Париж','Париж'],['Berlin','Берлин'],
]) assert.equal(match(query,'').name,name);
const centers='Абакан|Анадырь|Архангельск|Астрахань|Барнаул|Белгород|Биробиджан|Благовещенск|Брянск|Великий Новгород|Владивосток|Владикавказ|Владимир|Волгоград|Вологда|Воронеж|Горно-Алтайск|Грозный|Екатеринбург|Иваново|Ижевск|Иркутск|Йошкар-Ола|Казань|Калининград|Калуга|Кемерово|Киров|Кострома|Краснодар|Красноярск|Курган|Курск|Кызыл|Липецк|Магадан|Магас|Майкоп|Махачкала|Москва|Мурманск|Нальчик|Нарьян-Мар|Нижний Новгород|Новосибирск|Омск|Оренбург|Орёл|Пенза|Пермь|Петрозаводск|Петропавловск-Камчатский|Псков|Ростов-на-Дону|Рязань|Салехард|Самара|Санкт-Петербург|Саранск|Саратов|Смоленск|Ставрополь|Сыктывкар|Тамбов|Тверь|Томск|Тула|Тюмень|Улан-Удэ|Ульяновск|Уфа|Хабаровск|Ханты-Мансийск|Чебоксары|Челябинск|Черкесск|Чита|Элиста|Южно-Сахалинск|Якутск|Ярославль'.split('|');
for (const name of centers) assert.equal(match(name,'RU').name,name);
console.log('Offline city search OK',all.length,'localities,',ru.length,'RU,',centers.length,'regional centers,',source.length,'bytes');
