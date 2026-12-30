// Exercise the offline artifact, its UI and exported bytes, without a lamp or a server.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const ids=[5, 6, 9, 20, 21, 24, 28, 33, 37, 41, 49, 51, 52, 54, 55, 58, 59, 60, 63, 68, 69, 70, 71, 74, 76, 77, 80, 81, 84, 85, 86, 88, 90, 91, 92, 94, 98, 100, 103, 112, 117, 118, 123, 124, 126, 127, 128, 129, 130, 131, 132, 133, 138, 141, 142, 143, 145, 148, 159, 162, 164, 165, 173, 174, 175, 177, 180, 183, 186, 189, 194, 196, 199, 200, 203, 205, 209, 210, 211, 212, 217, 232, 233, 235, 236, 237, 238, 240, 246, 247, 248, 249];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:["--no-sandbox"]});
 try{
  const errors=[],requests=[];
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>requests.push(r.url()));
  await page.setContent(fs.readFileSync(path.join(__dirname,"../../doc/balcony/FireLamp-Studio.html"),"utf8"));
  assert.deepEqual(errors,[]);
  const results=await page.evaluate(expected=>{
   const results=[],api=StudioEvents;
   function check(ok,msg){if(!ok)throw Error(msg)}
   function lit(c,k){
    let count=0;
    for(let i=0,p=3+2*c.w*c.h*k;i<c.w*c.h;i++,p+=2)if(c.data[p]||c.data[p+1])count++;
    return count;
   }
   function reject(fn,label){
    try{fn()}catch(e){if(e.name==="Error")return;throw e}
    throw Error(label+" accepted");
   }
   const single=api.evaluate(186,'0 100'),pair=api.evaluate(186,'0 100\n100 0');
   const scale=api.evaluate(211,'0 30 60 20 30\n100 50 95 20 30');
   const photo=at=>{
    const r=api.evaluate(237,'0 старт 2 100\n'+at+' итог');
    const clip=compile(237,r.raw);
    return [r,lit(clip,r.frame??0)];
   };
   const exposure=[0,1999,2000,2099,2100,2101].map(photo);
   check(single.raw==="25"&&pair.raw==="25 15"&&lit(compile(186,single.raw),0)===3,"#186 single sample");
   check(scale.note.includes("0.26 мм")&&compile(211,scale.raw).note==="Изменение 0.26 мм","#211 scaling");
   check(exposure.map(e=>e[1]).join()==="48,3,1,1,1,0"&&exposure[4][0].note.includes("снимков 1"),"#237 sectors");
   for(const t of [0,1000]){
    const r=api.evaluate(237,"0 старт 20 "+t+"\n"+(20000+t)+" итог");
    check(lit(compile(237,r.raw),r.frame)===1,"#237 shutter");
   }
   check(api.evaluate(237,"0 старт 2 100\n2050 отмена\n2100 итог").raw==="пусто","#237 cancellation");
   for(const text of [""," ","x 9","-1 A","0.5 A","1","1 a\n0 b","10000000000001 x","0 x\n".repeat(257),"0 "+"1".repeat(16000)])
    reject(()=>api.parse(text),"Invalid event");
   check(api.parse(" 0 аб в  \r\n0 77\n")[0].text==="аб в","Cyrillic or simultaneous");
   check(api.parse("0 1\n".repeat(256)).length===256,"Limit");
   check(scenes.size===254,"Scene count");
   const actual=Array.from(api.entries(),([id])=>id).sort((a,b)=>a-b);
   check(actual.join()===expected.join(),"Expected 92 projects, got "+actual);
   $("category").value="events";$("category").dispatchEvent(new Event("change"));
   check(Array.from($("project").options,o=>Number(o.value)).join()===expected.join()&&$("eventPanel").open,"Replay filter");
   $("category").value="all";$("category").dispatchEvent(new Event("change"));
   // Cross-check the replay journal, editor and bytes from the same user action.
   const faults=[];
   function expect(ok,msg){if(!ok)faults.push(msg)}
   function loadLog(id,text){
    $("project").value=String(id);choose(true);
    $("eventLog").value=text;$("eventLog").dispatchEvent(new Event("input"));
    $("eventRun").click();
    check(current&&!$("eventError").textContent,"Apply #"+id+" "+$("eventError").textContent);
    return current;
   }
   function pixel(c,k,i){
    const p=3+2*(k*c.w*c.h+i);
    return c.data[p]*256+c.data[p+1];
   }
   for(const [a,b,dir] of [[1000,1001,1],[1001,1000,-1]]){
    const pressure=loadLog(41,"0 "+a+"\n3600000 "+b+"\n12600000 "+b);
    const change=(dir*.5)+" гПа";
    expect($("eventNote").textContent.includes(change)&&pressure.note.includes(change)
      &&pixel(pressure,0,(4-dir)*16+15),"#41 fractional pressure "+change);
   }
   const midnight="0 2026-12-31 23:59:59\n1000 2027-01-01 00:00:00";
   const star=loadLog(59,midnight);
   const atMidnight=$("step").valueAsNumber;
   const colors=new Set(Array.from({length:40},(_,i)=>pixel(star,atMidnight,i)));
   expect(lit(star,atMidnight)===40&&colors.size===5,"#59 five complete rays at midnight");
   loadLog(59,midnight+"\n6000 2027-01-01 00:00:05");
   expect($("step").valueAsNumber===atMidnight+50,"#59 seek five seconds into celebration");
   loadLog(59,"0 2026-12-31 23:59:59");
   expect($("step").valueAsNumber===atMidnight-10,"#59 one second before midnight");
   for(const sign of [1,-1]){
    const rate=sign*90,position=sign===1?18:30;
    const belt=loadLog(80,"0 "+rate+"\n1000 "+rate+"\n2000 0");
    const peak=k=>Array.from({length:48},(_,i)=>pixel(belt,k,i));
    for(const k of [0,belt.frames-1]){
     const v=peak(k);
     expect(v.indexOf(Math.max(...v))===position,"#80 phase at rest "+position+", frame "+k);
    }
   }
   for(const [ma,expected] of [[100.49,"6.03"],[.49,"0.03"]]){
    const generator=loadLog(240,"0 1 "+ma+"\n60000 1 "+ma);
    expect(generator.note.startsWith(expected+" Дж")&&lit(generator,0)>0,"#240 energy "+expected);
    const edge=pixel(generator,0,Math.floor(Number(expected)));
    expect(edge>0&&edge<pixel(compile(240,"100 100 100 100 100 100"),0,0),"#240 fractional indicator");
   }
   const books=loadLog(247,"0 запас 0\n10 выдача 1\n10 приём 1");
   $("eventStep").click();$("eventStep").click();
   expect(!$("eventError").textContent&&$("args").value==="0 0 0","#247 simultaneous pending");
   $("eventStep").click();
   expect(!$("eventError").textContent&&$("args").value==="0 1 1"&&current.note===books.note,"#247 batch and steps");
   reject(()=>api.evaluate(247,"0 запас 0\n10 выдача 1\n11 приём 1",2),"#247 genuine shortage");
   check(!faults.length,faults.join(", "));
   for(const id of expected){
    const m=api.get(id);
    const count=api.parse(m.example).length;
    const example=api.evaluate(id,m.example);
    const clip=compile(id,example.raw);
    const off=compile(id,"пусто");
    check(!off.data.slice(3).some(Boolean)&&off.frames===1,"Off "+id);
    let valid=0,invalid=0;
    for(const [text,pred] of m.checks){
     const run=()=>{
      const r=api.evaluate(id,text);
      compile(id,r.raw);
      return r;
     };
     if(pred===null){reject(run,"#"+id+" "+text);invalid++}
     else{
      const r=run();
      check(pred(r),"#"+id+" "+text+" "+JSON.stringify(r));valid++;
     }
    }
    check(valid&&valid+invalid>=2,"Insufficient checks #"+id);
    check(JSON.stringify(example)===JSON.stringify(api.evaluate(id,m.example)),"State leak #"+id);
    $("project").value=String(id);choose(true);
    check(!$("eventPanel").hidden&&$("eventLog").value===m.example,"Example binding "+id);
    $("eventPanel").open=true;
    $("eventRun").click();
    check(current&&!$("eventError").textContent&&$("eventNote").textContent.includes(example.note)
      &&$("args").value===example.raw&&current.data.length===clip.data.length,"Apply #"+id+" "+$("eventError").textContent+" "+$("issue").textContent);
    if(example.frame!==undefined)check($("step").valueAsNumber===example.frame,"Playback position #"+id);
    for(let i=0;i<count;i++){
     $("eventStep").click();
     check(current&&!$("eventError").textContent&&$("eventNote").textContent.startsWith((i+1)+" / "+count+" "),
       "Step #"+id+" / "+(i+1)+" "+$("eventError").textContent);
    }
    check(current&&!$("eventError").textContent&&$("args").value===example.raw
      &&current.data.every((v,i)=>v===clip.data[i]),"Step #"+id);
    check(document.documentElement.scrollWidth<=innerWidth,"Narrow screen #"+id);
    results.push({id,hint:m.hint,example:m.example,note:example.note,raw:example.raw,valid,invalid,
      size:[clip.w,clip.h,clip.frames],count});
   }
   for(const id of [51,81,94,236,246]){
    $("project").value=String(id);choose(true);
    const raw=id===51?"1 Привет":id===81?"2 Оля Лёша":id===236?"2 Раз/Два":id===246?"Снег -6":"1 Привет";
    $("args").value=raw;$("args").dispatchEvent(new Event("input"));
    check(current&&lit(current,$("step").valueAsNumber)>4,"Ticker #"+id);
   }
   for(const flip of ["0","1"]){
    const c=compile(5,flip);
    for(let k=0;k<c.frames;k++)check(lit(c,k)===64,"Grains in frame "+k);
   }
   // Chamber A keeps its grains on a partial reversal.
   for(const [log,remaining] of [["0 0",64],["0 0\n10 120\n3010 121",49],
                              ["0 0\n10 120\n3010 60\n3410 0",51],["0 0\n10 120\n12810 180",0]]){
    const r=api.evaluate(5,log),c=compile(5,r.raw);
    const start=3+2*(c.w*c.h*r.frame+64);
    let grains=0;
    for(let p=start;p<start+128;p+=2)if(c.data[p]||c.data[p+1])grains++;
    check(grains===remaining,"Hourglass transfer "+grains+" / "+remaining);
   }
   const silence=compile(124,"400 10 0 0 0 0 0 0 0 0");
   check(!silence.data.slice(3).some(Boolean),"Silence");
   $("project").value="5";choose(true);$("eventRun").click();
   const good=current,raw=$("args").value;
   $("eventLog").value="12 150\n1 180";$("eventLog").dispatchEvent(new Event("input"));$("eventRun").click();
   check(current===good&&raw===$("args").value&&$("eventError").textContent,"Error overwrote scene");
   $("project").value="29";choose(false);
   check($("eventPanel").hidden===!api.has(29),"Visibility");
   $("project").value="5";choose(false);
   check($("eventLog").value.startsWith("12 "),"Draft");
   $("eventReset").click();$("eventRun").click();
   check($("eventLog").value===api.get(5).example&&!$("eventError").textContent,"Reset");
   return results;
  },ids);
  for(const width of [320,390,1280]){
   await page.setViewportSize({width,height:980});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  await require("./studio_gallery.cjs")(browser);
  if(process.env.STUDIO_REPORT)fs.writeFileSync(process.env.STUDIO_REPORT,JSON.stringify(results,null,2));
  if(process.env.STUDIO_SCREEN)await page.screenshot({path:process.env.STUDIO_SCREEN,fullPage:true});
  console.log(results.length+" projects, "+results.reduce((s,r)=>s+r.valid+r.invalid,0)+" replay checks, step and batch UI, 5 tickers, 256 hourglass frames OK");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
