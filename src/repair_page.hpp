#pragma once
namespace panel {
static constexpr char repairPage[]=R"FL(<!doctype html><html lang="ru">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FireLamp Pro · Восстановление</title>
<style>
body{color:#f4f1e9;background:#101c27;font:17px/1.5 system-ui;max-width:38rem;margin:5vh auto;padding:18px}
h1{line-height:1.1;font-size:1.8rem}strong,a{color:#ffd782}p{color:#ccd9df}
button,input{display:block;border:0;max-width:100%;padding:12px;box-sizing:border-box;margin:12px 0;border-radius:14px;font:inherit}
button{background:#ffd782;color:#1e222b;font-weight:600}button+button{background:#ceddea}
button:disabled{opacity:.5}progress{width:100%;accent-color:#38d291}output{display:block}
</style><strong>FIRELAMP PRO · S3 N16R8</strong><h1>Восстановление панели</h1>
<p id="network">Сохраните <a href="/repair" download="FireLamp-repair.html">эту страницу</a> и откройте файл на компьютере в Chrome или Edge. Для работы нужен системный USB-порт S3 и кнопка энкодера.</p>
<p>Закройте монитор порта. Создайте резервную копию настроек. Распакуйте проверенный архив своей версии и выберите все файлы из папки <b>ui</b>. Выбранные файлы будут записаны во второй каталог. Не отключайте питание. После обрыва снова выберите весь комплект. Новая прошивка проверит уже записанные файлы и пропустит совпадающие.</p>
<label>Комплект панели 12<input type="file" id="files" multiple></label>
<button id="send" disabled>Установить через USB</button>
<button id="reset" disabled>Вернуться к корневому каталогу</button>
<progress id="progress" value="0" max="1"></progress><output id="message" role="status"></output>
<script>
'use strict';
const names='bridge.html bridge.js center.html center.js.gz chroma.js.gz command-confirmation.js framebook.js.gz gear-layout.js gear.html gear.js.gz guide.js.gz ir.html ir.js.gz lab.html lab.js.gz lamp-sw.js lamp.svg lamp.webmanifest motion.js.gz pixel-games.js.gz pocket.html pocket.js.gz pro.html pro.js.gz qr.js.gz radio-cities.js.gz radio-directory.js.gz radio.css radio.html radio.js.gz signage.js.gz stage-editor.js.gz stage-font.js stage-fx.js.gz stage-media.js.gz stage-scenes.js.gz stage.html stage.js.gz ui-version.txt workshop.html workshop.js.gz'.split(' ');
const $=id=>document.getElementById(id), say=t=>$('message').textContent=t;
const disable=b=>{$('send').disabled=$('reset').disabled=$('files').disabled=b};
const local=window.isSecureContext&&(location.protocol==='file:'||location.hostname==='127.0.0.1');
if(local){
 $('network').hidden=true;
 if(navigator.serial)disable(false);else say('Браузер не поддерживает Web Serial.');
}
function hash(data){
 let h=2166136261;
 for(const value of data)h=Math.imul(h^value,16777619)>>>0;
 return h;
}
async function prepare(list){
 const files=new Map(Array.from(list,f=>[f.name,f]));
 if(files.size!==names.length||list.length!==names.length)throw Error('Выберите весь комплект из папки ui.');
 const result=[];
 for(const name of names){
  const f=files.get(name);
  if(!f||!f.size||f.size>131072)throw Error('Проверьте файл '+name);
  const bytes=new Uint8Array(await f.arrayBuffer());
  if(name==='ui-version.txt'&&new TextDecoder().decode(bytes)!=='12\n')throw Error('Нужна версия 12.');
  if(name.endsWith('.gz')&&(bytes[0]!==31||bytes[1]!==139))throw Error('Повреждён файл '+name);
  result.push(bytes);
 }
 return result;
}
async function run(reset){
 if(!local||!navigator.serial)return;
 disable(true);$('progress').value=0;
 let port,reader,writer;
 try{
  port=await navigator.serial.requestPort();
  const bundle=reset?[]:await prepare($('files').files);
  await port.open({baudRate:115200});
  reader=port.readable.getReader();writer=port.writable.getWriter();
  const decoder=new TextDecoder(),encoder=new TextEncoder();
  let pending='',seq=0,skipped=0;
  const send=async(fl,body={})=>{
   const id=++seq;
   const timer=setTimeout(()=>{reader.cancel().catch(()=>{})},10000);
   try{
    await writer.write(encoder.encode(JSON.stringify({fl,id,...body})+'\n'));
    for(;;){
     const {value,done}=await reader.read();
     if(done)throw Error('Связь прервана. После перезапуска проверьте действующую панель.');
     const lines=(pending+decoder.decode(value,{stream:true})).split('\n');
     pending=lines.pop().slice(-512);
     for(const line of lines){
      if(line.trim()==='FLUI '+id+' OK')return false;
      if(fl==='ui-file'&&line.trim()==='FLUI '+id+' SKIP')return true;
      if(line.trim()==='FLUI '+id+' NO')throw Error('Отказ платы. Проверьте кнопку, блокировку и свободное место.');
     }
    }
   }finally{clearTimeout(timer)}
  };
  await send('ui-arm');
  if(!confirm('Нажмите кнопку энкодера на лампе. В течение 30 секунд нажмите ОК для подтверждения.'))return;
  if(reset)await send('ui-root');
  else{
   await send('ui-start');
   $('progress').max=bundle.reduce((sum,item)=>sum+item.length,0);
   for(let i=0;i<bundle.length;i++){
    const data=bundle[i];say('Запись '+(i+1)+' из '+bundle.length+' · '+names[i]);
    if(await send('ui-file',{i,size:data.length,hash:hash(data),reuse:true})){
     skipped++;$('progress').value+=data.length;
     continue;
    }
    for(let at=0;at<data.length;at+=128){
     const part=data.subarray(at,at+128);
     await send('ui-data',{i,at,data:Array.from(part,x=>x.toString(16).padStart(2,'0')).join('')});
     $('progress').value+=part.length;
    }
   }
   await send('ui-commit');
  }
  say('Выбор сохранён. '+(skipped?'Проверено без повторной записи файлов: '+skipped+'. ':'')+'Перезапустите лампу и проверьте панель в новой вкладке.');
 }catch(e){say(e.message||'Не удалось завершить перенос.')}
 finally{
  if(reader){await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(writer)writer.releaseLock();
  if(port)await port.close().catch(()=>{});
  disable(false);
 }
}
$('send').onclick=()=>run(false);$('reset').onclick=()=>run(true);
</script></html>)FL";
}
