'use strict';
// An invitation is scoped to this view. Never add the key to projects, traces or a URL request.
const Household=(()=>{
 let host,session;
 function stop(){
  if(!host)return;
  session?.destroy();session=null;
  host.remove();host=null;app.inert=false;document.body.classList.remove('locked');
  Comfort.syncKeys();
 }
 function createLayer(){
  close();app.inert=true;document.body.classList.add('locked');
  host=document.createElement('div');host.id='homeLayer';
  host.style.cssText='position:fixed;inset:0;overflow:auto;background:#0e141e;z-index:9999;overscroll-behavior:contain';
  const shadow=host.attachShadow({mode:'open'}),style=document.createElement('style'),root=document.createElement('div');
  style.textContent=window.FireHomeCSS;root.id='family';root.tabIndex=-1;
  shadow.append(style,root);document.body.append(host);root.focus();
  return root;
 }
 function exit(){stop();if(!document.hidden)open()}
 function open(){
  stop();
  sheet('Семейный дом',
   '<div class="panel"><h3>Вместе в одной сети Wi-Fi</h3><p>Вставьте личную ссылку от хозяина дома. Он выбирает комнаты и доступные действия.</p>'+
   '<label>Личная ссылка<input id="houseLink" type="password" maxlength="128" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="http://192.168.…"></label>'+
   '<button type="button" id="joinHome" class="primary">Войти в дом</button>'+
   '<p class="help">Только для доверенной сети. Ссылка даёт доступ к дому. После выхода её нужно вставить снова.</p></div>'+
   '<button class="outline" id="demoHome" type="button">Попробовать демо с четырьмя профилями</button>'+
   '<details class="panel"><summary>Как пригласить близких</summary><p>На компьютере запустите сервер FireLamp Дом с локальным IP. Войдите по ссылке хозяина. В разделе «Люди» выберите «Пригласить» и передайте каждому его собственную ссылку.</p><p>Для правки одной сцены используйте отдельный вход.</p>'+
   pick('familyEdit','projects','Редактор сцены','Временная ссылка на 5 минут')+'</details>');
  const field=$('#houseLink');
  const join=()=>{
   const m=/^http:\/\/((?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+):([1-9]\d{0,4})\/#([a-zA-Z0-9_-]{32})$/.exec(field.value.trim());
   if(!m||m[1].split('.').some(s=>+s>255||String(+s)!==s)||+m[2]>65535){
    invalid('houseLink','Нужна полная ссылка на дом с локальным IP, портом и приглашением после #.');return;
   }
   if(!window.Native?.request){invalid('houseLink','Вход в дом доступен в приложении Android.');return}
   field.value='';
   const origin='http://'+m[1]+':'+m[2];
   const root=createLayer();
   session=window.FireHome.mount(root,{origin,key:m[3],
    transport:async(key,payload)=>JSON.parse(await request('POST',origin+'/remote',JSON.stringify({...payload,key}),'')),
    exit
   });
  };
  $('#demoHome').onclick=()=>{session=window.bootFireHomeDemo(createLayer(),exit)};
  $('#joinHome').onclick=join;
  field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();join()}};
 }
 return {open,stop,active:()=>!!host,back(){if(!session)return false;session.back();return true}};
})();
