// Shared by the 16 × 12 editor, the thumbnails and the RGB565 renderer.
function readInk(tokens){
  const colored=/^c[0-5]$/.test(tokens[0]);
  const color=colored?Number(tokens[0][1]):3;
  const coords=colored?tokens.slice(1):tokens;
  demand(coords.length>=2&&coords.length<=50,"Укажите от 2 до 50 точек.");
  const points=coords.map((s,i)=>{
    const m=/^(\d+)([,/])(\d+)$/.exec(s);
    demand(m&&(i||m[2]===","),"Проверьте координаты и разделители.");
    return {x:integer(m[1],0,15),y:integer(m[3],0,11),lift:m[2]==="/"};
  });
  demand(points.some(p=>p.x!==points[0].x||p.y!==points[0].y),"Нужны две разные точки.");
  return {color,points};
}
function inkGrid(points){
  const grid=Array(192).fill(Infinity);
  points.forEach((p,j)=>{
    const a=j&&!p.lift?points[j-1]:p;
    for(let i=0;i<=24;i++){
      const pos=16*Math.round(a.y+(p.y-a.y)*i/24)+Math.round(a.x+(p.x-a.x)*i/24);
      grid[pos]=Math.min(j,grid[pos]);
    }
  });
  return grid;
}
function signatureScene(t){
  const {color,points}=readInk(t),grid=inkGrid(points);
  return scene(16,12,5*points.length,(x,k,y)=>grid[16*y+x]<=k/5?hues[color]:dark);
}

const galleryMode=false;
function makeGallery(){
  const pad=$("ink"),panel=$("inkPanel"),save=$("inkSave"),status=$("albumStatus");
  const localKey="studio.ink.1",sessionKey="studio.album.key";
  let token="",entries=[],busy=false,volatile=false,editing=false,pointer=null;
  let color=3,points=[],fresh=true;
  if(galleryMode){
    $("intro").textContent="Общая галерея · Все гости по ссылке увидят ваш рисунок после нажатия «В галерею». Не рисуйте настоящую подпись.";
    $("albumRefresh").hidden=false;
    token=new URLSearchParams(location.hash.slice(1)).get("album")||"";
    try{
      if(token)sessionStorage.setItem(sessionKey,token);
      else token=sessionStorage.getItem(sessionKey)||"";
    }catch{}
    history.replaceState(null,"",location.pathname);
  }
  const rgb=i=>"rgb("+hues[i].join(",")+")";
  function paint(canvas,ink){
    const ctx=canvas.getContext("2d"),size=canvas.width/16;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    inkGrid(ink.points).forEach((v,i)=>{
      const lit=Number.isFinite(v);
      ctx.fillStyle=lit?rgb(ink.color):"#243746";
      ctx.beginPath();ctx.arc((i%16+.5)*size,(Math.floor(i/16)+.5)*size,(lit ? .42 : .13)*size,0,TAU);ctx.fill();
    });
  }
  function draw(){
    paint(pad,{color,points});
    $("inkLength").textContent=points.length+" / 50";
    [...$("palette").children].forEach((b,i)=>b.setAttribute("aria-pressed",String(i===color)));
    save.disabled=busy||!points.some(p=>p.x!==points[0].x||p.y!==points[0].y);
  }
  const encode=()=>"c"+color+" "+points.map(p=>p.x+(p.lift?"/":",")+p.y).join(" ");
  function apply(){
    haltStream();stopInput();clearCountdown();
    $("args").value=points.length?encode():"пусто";
    editing=true;
    try{rebuild()}finally{editing=false}
    if(current){$("step").value=current.frames-1;render()}
  }
  function sync(id,raw){
    if(id!==238||editing)return;
    pointer=null;fresh=true;
    try{({color,points}=readInk(raw.trim().split(/\s+/)))}catch{points=[]}
    draw();
  }
  ["Мятный","Синий","Фиолетовый","Золотой","Красный","Белый"].forEach((name,i)=>{
    const b=document.createElement("button");
    b.style.setProperty("--ink",rgb(i));b.setAttribute("aria-label",name);
    b.onclick=()=>{color=i;draw();if(points.length)apply()};
    $("palette").append(b);
  });
  function add(e,start=false){
    const rect=pad.getBoundingClientRect(),last=points.at(-1);
    const x=Math.max(0,Math.min(15,Math.floor((e.clientX-rect.left)*16/rect.width)));
    const y=Math.max(0,Math.min(11,Math.floor((e.clientY-rect.top)*12/rect.height)));
    if(last&&x===last.x&&y===last.y)return;
    if(points.length===50){status.textContent="Достигнут предел в 50 точек. Сохраните рисунок или очистите холст.";return}
    points.push({x,y,lift:start&&!!last});draw();
  }
  pad.onpointerdown=e=>{
    if(pointer!==null||e.button!==0)return;
    pad.setPointerCapture(e.pointerId);pointer=e.pointerId;
    if(fresh)points=[];
    fresh=false;status.textContent="";add(e,true);
  };
  pad.onpointermove=e=>{if(pointer===e.pointerId)add(e)};
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
    if(pointer!==e.pointerId)return;
    if(e.type==="pointerup")add(e);
    pointer=null;apply();
  };
  $("inkClear").onclick=()=>{pointer=null;points=[];draw();apply();status.textContent=""};

  function display(list){
    demand(Array.isArray(list)&&list.length<=120);
    if(JSON.stringify(list)===JSON.stringify(entries)&&$("albumCount").textContent)return;
    const buttons=list.map((raw,i)=>{
      const ink=readInk(raw.split(" ")),b=document.createElement("button"),thumb=document.createElement("canvas");
      b.setAttribute("aria-label","Открыть рисунок № "+(i+1));
      thumb.width=144;thumb.height=108;paint(thumb,ink);b.append(thumb);
      b.onclick=()=>{sync(238,raw);apply();status.textContent="Открыт рисунок № "+(i+1)};
      return b;
    });
    entries=list;$("album").replaceChildren(...buttons.reverse());
    $("albumCount").textContent=entries.length+" / 120";
  }
  async function share(raw){
    demand(token,"Откройте полную ссылку из окна сервера.");
    const res=await fetch("/album",{method:raw?"POST":"GET",body:raw,redirect:"error",mode:"same-origin",
      headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(6000)});
    demand(res.status!==403,"Откройте новую ссылку из окна сервера.");
    demand(res.status!==409,"Галерея заполнена.");
    demand(res.ok,"Сервер отклонил запрос.");
    display(await res.json());
    return res.status===201;
  }
  function local(raw){
    if(!volatile){
      try{display(JSON.parse(localStorage.getItem(localKey)||"[]"))}
      catch{volatile=true;display(entries)}
    }
    const added=raw&&!entries.includes(raw);
    if(added){
      demand(entries.length<120,"Галерея заполнена.");
      display([...entries,raw]);
      if(!volatile){
        try{localStorage.setItem(localKey,JSON.stringify(entries))}
        catch{volatile=true}
      }
    }
    return added;
  }
  async function refresh(raw){
    if(busy||panel.hidden)return;
    busy=true;draw();
    try{
      const added=galleryMode?await share(raw):local(raw);
      $("albumInfo").textContent=galleryMode?"Общий альбом гостей":volatile?"Хранилище недоступно. Рисунки сохраняются только до закрытия вкладки.":"Альбом этого браузера";
      if(raw)status.textContent=added?"Рисунок добавлен.":"Такой рисунок уже есть.";
    }catch(e){
      $("albumInfo").textContent=e.name==="Error"?e.message:"Нет связи с галереей. Проверьте сервер.";
    }finally{busy=false;draw()}
  }
  save.onclick=()=>refresh(encode());
  $("albumRefresh").onclick=()=>refresh();
  if(galleryMode)setInterval(()=>{if(!document.hidden&&pointer===null)refresh()},5000);
  else window.addEventListener("storage",e=>{if(e.key===localKey)refresh()});
  return {sync,show(id){panel.hidden=id!==238;if(!panel.hidden)refresh()}};
}
