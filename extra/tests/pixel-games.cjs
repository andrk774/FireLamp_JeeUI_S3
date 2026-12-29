// Offline. Play through each board via the same controls and pointer callbacks as Studio.
const {chromium}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:320,height:700}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<canvas width="128" height="128"></canvas><main></main>');
  await page.addScriptTag({path:path.join(__dirname,'../../data/pixel-games.js')});
  const wins=await page.evaluate(()=>{
   Math.random=()=>0; // stable memory boards and treasure for deterministic solutions
   document.querySelector('main').innerHTML=LampGames.markup;
   const $=id=>document.getElementById(id),c=document.querySelector('canvas').getContext('2d',{willReadFrequently:true});
   const messages=[],result=[],g=LampGames.mount($,c,s=>messages.push(s));
   let id,time;
   function check(ok,text){if(!ok)throw Error('Game '+id+' · '+text+' · '+$('game-progress').textContent)}
   function render(){g.render(id,time)}
   function advance(t){
    const n=Math.ceil(t*20);
    for(let i=0;i<n;i++){time+=t/n;render()}
   }
   function begin(n){
    id=n;time=0;messages.length=0;
    c.setTransform(3,0,0,3,600,600);c.clearRect(-200,-200,128,128);
    render();
    check($('game-help').textContent.length>25,'description');
    check(c.getImageData(0,0,128,128).data.some(v=>v),'canvas transform');
    check(!$('game-action').disabled,'action enabled after reset');
   }
   function tap(x,y){g.touch((x+.5)/7,(y+.5)/7,{},true);g.end();render()}
   function cells(...ids){for(const i of ids)tap(i%7,Math.floor(i/7))}
   function action(){check(!$('game-action').hidden,'action visible');$('game-action').click();render()}
   function restart(){$('game-reset').click();messages.length=0;render()}
   function won(){
    render();
    check(messages.length===1&&messages[0].startsWith('Готово!'),'win expected');
    const before=messages[0];
    cells(0,10);advance(.1);
    check(messages.length===1&&$('game-progress').textContent===before,'result frozen');
    result.push(id);restart();check(!$('game-action').disabled,'restart');
   }
   begin(401);cells(1,2,46,47);advance(3);won();
   begin(402);cells(30,9,33);won();
   begin(403);action();check(!messages.length,'wrong destination');
   advance(1.54);action();advance(2.93);action();cells(24);advance(1.39);action();won();
   begin(404);cells(24);advance(4.1);cells(0,1,2,3,4,5);action();
   check(messages[0]?.includes('83%'),'penalty for extra star');
   restart();cells(24);advance(4.1);cells(0,1,2,3,4);action();won();
   begin(405);cells(22,26,23,25,16,18,17);won();
   begin(406);cells(24,16,18);advance(5.1);cells(16,18,30,32);advance(5);
   cells(30,32,16,18);advance(5);cells(16,18,30,32);advance(5);won();
   begin(407);cells(43,45,45,47,43,45,43);won();
   begin(408);cells(39,39,39,20,20,20);action();advance(11);won();
   begin(409);cells(24);for(let i=0;i<182;i++){tap(3+2.48*Math.sin(time*1.4),3);advance(.1)}won();
   begin(410);cells(22,26);won();
   begin(411);cells(7,7,35);action();advance(3);cells(7,21);action();advance(3);cells(7,7,21);action();advance(3);won();
   begin(412);cells(8,10,12);action();cells(10);action();cells(8);action();won();
   begin(413);cells(43,36,35,42);check(messages[0]?.includes('Тень'),'shadow collision');
   restart();for(let i=0;i<2;i++)cells(43,44,45,46,47,48,41);won();
   begin(414);cells(24);advance(5.1);cells(14);advance(.8);cells(0,1,2,3,4);
   check(messages[0]?.includes('Ошибок · 1'),'memory correction');won();
   begin(415);cells(16,30);action();cells(17,19);won();
   begin(416);cells(17,31,23,26,18,32);won();
   begin(417);for(const x of [0,6,1,5,2,4]){tap(x,4);advance(2.1)}won();
   begin(418);tap(4.44,.6);action();advance(2);won();
   begin(419);cells(24);advance(4.1);action();
   for(const t of [.65,.90,.6,.8]){advance(t);action()}won();
   begin(420);for(const i of [35,28,21,14,7,0,1,2,3,4,5,6]){cells(i);advance(.1)}won();
   begin(421);cells(22,23);action();cells(30,31,38,39,40,33,26,27);won();
   begin(422);cells(48,2,0);won();
   begin(423);cells(1,2,3,10,6,13,20,27,26,48,47,46,45,38,42,35,28,21,22);action();advance(2);won();
   begin(424);g.touch(5.9/7,5.6/7,{},true);g.touch(2.5/7,.7/7,{},false);g.end();won();
   begin(425);cells(7,12,37);won();
   g.destroy();check(!$('game-reset').onclick&&!$('game-action').onclick,'teardown');
   return result;
  });
  assert.deepEqual(wins,Array.from({length:25},(_,i)=>401+i));assert.deepEqual(errors,[]);
  console.log('Pixel games 401–425 solved in Chromium. Failure, retry, timing and cleanup checks passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
