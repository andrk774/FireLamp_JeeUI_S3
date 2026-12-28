import {ESPLoader,Transport} from './bundle.js';
const el=id=>document.getElementById(id);
const report=s=>el('info').textContent=s;
let active=false;
function lock(busy){
 active=busy;
 el('backup').disabled=el('target').disabled=busy;
 el('connect').disabled=busy||!el('backup').checked||!navigator.serial;
}
el('target').onchange=()=>{el('backup').checked=false;lock(false)};
el('backup').onchange=()=>lock(false);
window.addEventListener('beforeunload',e=>{if(active){e.preventDefault();e.returnValue=''}});
async function get(url){
 const res=await fetch(url,{cache:'no-store'});
 if(!res.ok)throw Error('Файл отсутствует в комплекте');
 return res;
}
export function verifyChip(chip,sizeKB,pro){
 if(chip!==(pro?'ESP32-S3':'ESP32')||sizeKB!==(pro?16384:4096))
  throw Error('Профиль не совпадает с платой или объём памяти неизвестен. Запись отменена.');
}
async function imageFor(target,pro){
 const manifest=await (await get('./images.json')).json();
 const data=new Uint8Array(await (await get('./'+target+'.bin')).arrayBuffer());
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
 if(manifest[target]!==digest||data.length!==(pro?16:4)*1048576||data[65536]!==233||data[65548]!==(pro?9:0)||data[65549]!==0)
   throw Error('Неверный размер, заголовок или контрольная сумма. Запись отменена.');
 let value='';
 for(let i=0;i<data.length;i+=16384)value+=String.fromCharCode(...data.subarray(i,i+16384));
 return value;
}
el('connect').onclick=async()=>{
 if(!el('backup').checked||active)return;
 lock(true);el('progress').value=0;
 const target=el('target').value,pro=target==='esp32S3_16MiB';
 let transport;
 try{
  const port=await navigator.serial.requestPort();
  report('Проверка SHA-256…');
  const data=await imageFor(target,pro);
  transport=new Transport(port);
  const loader=new ESPLoader({transport,baudrate:460800,terminal:{writeLine(){},write(){},clean(){}}});
  report('Проверка платы…');
  await loader.main();
  const sizeKB=await loader.getFlashSize();
  verifyChip(loader.chip.CHIP_NAME,sizeKB,pro);
  if(!confirm(loader.chip.CHIP_NAME+' · '+sizeKB/1024+' МБ. Заменить все данные на плате?')){
   report('Отменено. Нажмите RESET на плате.');return;
  }
  report('Идёт запись. Не отключайте питание.');
  await loader.writeFlash({fileArray:[{data,address:0}],flashSize:'keep',flashMode:'keep',flashFreq:'keep',eraseAll:false,compress:true,
   reportProgress:(_,n,total)=>{if(total)el('progress').value=100*n/total}});
  await loader.after();
  report('Передача завершена. Проверьте загрузку и настройки лампы.');
 }catch(e){report(e.name==='NotFoundError'?'Порт не выбран':e.message)}
 finally{
  if(transport)await transport.disconnect().catch(()=>{});
  el('backup').checked=false;lock(false);
 }
};
report(navigator.serial?'Готов к подключению':'Web Serial недоступен. Откройте локальный адрес в поддерживаемом браузере.');
lock(false);
