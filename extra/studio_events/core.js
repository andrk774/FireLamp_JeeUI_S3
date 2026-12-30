// Standalone replay engine. A model translates a deterministic input log to normal Studio parameters.
(()=>{
"use strict";
const models=new Map();
function need(ok,msg="Проверьте значения сигнала и порядок событий."){
  if(!ok)throw new Error(msg);
}
function num(s,min=-Number.MAX_VALUE,max=Number.MAX_VALUE){
  need(/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(String(s))&&Number.isFinite(+s)&&+s>=min&&+s<=max,
    "Значение вне диапазона или неверный формат числа.");
  return +s;
}
function int(s,min=Number.MIN_SAFE_INTEGER,max=Number.MAX_SAFE_INTEGER){
  const n=num(s,min,max);
  need(Number.isSafeInteger(n),"Нужно целое число.");
  return n;
}
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
function define(id,model){
  need(Number.isInteger(id)&&!models.has(id)&&model.hint&&model.example&&typeof model.run==="function"
    && Array.isArray(model.checks)&&model.checks.length>=2,"Проверьте описание сценария №"+id);
  models.set(id,Object.freeze(model));
}
function parse(log){
  need(typeof log==="string"&&log.length<=16000,"Журнал слишком длинный.");
  const lines=log.split(/\r\n?|\n/);
  const events=[];
  lines.forEach((line,i)=>{
    if(!line.trim())return;
    const parts=/^(\d+)\s+(.+)$/u.exec(line.trim());
    need(parts,"Строка "+(i+1)+". Сначала укажите время в мс, затем сигнал.");
    const t=int(parts[1],0,1e13);
    need(!events.length||events[events.length-1].t<=t,"Время уменьшилось в строке "+(i+1)+".");
    events.push({t,a:parts[2].split(/\s+/u),text:parts[2]});
  });
  need(events.length&&events.length<=256,"Введите от 1 до 256 событий.");
  return events;
}
function evaluate(id,log,count){
  const m=models.get(id),events=parse(log);
  need(m,"Для этого проекта нет сценария.");
  const n=count===undefined?events.length:int(count,1,events.length);
  const t=events[n-1].t;
  // While stepping, tell the model if the current timestamp is still incomplete.
  const result=m.run(events.slice(0,n),events[n]?.t===t);
  need(typeof result?.raw==="string"&&result.raw.trim()&&typeof result.note==="string"&&result.note.trim(),
    "Недостаточно данных для результата.");
  return {...result,count:n,total:events.length,t};
}
// @models
globalThis.StudioEvents=Object.freeze({parse,evaluate,get:id=>models.get(id),has:id=>models.has(id),entries:()=>models.entries()});
})();
