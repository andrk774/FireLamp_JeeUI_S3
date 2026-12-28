const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=['fx','media','font','scenes'].map(name=>fs.readFileSync(path.join(__dirname,'../../data/stage-'+name+'.js'),'utf8')).join('\n');
const [FX,M,F,S]=Function(src+'; return [StageFX,StageMedia,StageFont,StageScenes]')();
for(const [n,d] of FX.list.entries()){
  assert.equal(d.id,n);assert.ok(FX.palettes[d.palette]);
  for(const [w,h] of [[16,16],[5,7],[1,32],[32,1]]){
    const e=FX.create(w,h);
    for(let k=0;k<20;k++){
      const image=e.draw(n,d.palette,k*.66);assert.equal(image.length,w*h*3);assert.ok(image.some(v=>v));
    }
  }
}
// The two audio sources and two encoder actions must change the pixels independently.
const audioFrame=(left,right)=>FX.create(16,16).draw(17,'Роща',1,{bands:Array(16).fill(left),other:right});
assert.notDeepEqual(audioFrame(0,0),audioFrame(255,0));
assert.notDeepEqual(audioFrame(0,0),audioFrame(0,1));
const circles=FX.create(16,16);
const before=circles.draw(6,'Роща',0).slice();
circles.tap(.1,.1);assert.notDeepEqual(circles.draw(6,'Роща',0),before);
function sand(tilt){
 const engine=FX.create(16,16);
 for(let i=0;i<60;i++)engine.draw(18,'Роща',i/8,{}, {tilt});
 return engine.draw(18,'Роща',8,{}, {tilt});
}
assert.notDeepEqual(sand(-90),sand(90));
for(const mode of ['332','565']){
 const bytes=mode==='565'?[248,0,7,224,0,31]:[224,28,3];
 const pixels=new Uint8ClampedArray([255,0,0,255,0,255,0,255,0,0,255,255]);
 const data=M.pack([{data:pixels,ms:100}],3,1,mode);
 assert.deepEqual([...data],[3,1,1,...bytes]);
 assert.deepEqual(M.unpack(data,mode,100).frames[0].data,pixels);
 assert.throws(()=>M.unpack(data.slice(0,-1),mode,100));
}
const frames=[40,100,220].map(ms=>({ms,data:new Uint8ClampedArray([ms,0,0,255,0,0,0,0])}));
assert.equal(M.at(frames,360*50+40),frames[1]);
assert.deepEqual(M.sequence(frames,'ping').map(f=>f.ms),[40,100,220,100]);
assert.equal(M.sequence(frames,'back')[0].ms,220);assert.equal(M.fixed(frames,25).length,9);
const encoded=M.delta(frames,2,1);assert.deepEqual(M.restore(encoded).frames,frames);
for(const cut of [0,2,5,11,encoded.length-1])assert.throws(()=>M.restore(encoded.slice(0,cut)));
assert.ok(M.limitFlash(frames));assert.ok(frames[2].data[0]-frames[0].data[0]<=48);
assert.deepEqual([...M.fit(frames[0].data,2,1,4,2,false).slice(0,8)],[...frames[0].data.slice(0,4),...frames[0].data.slice(0,4)]);
assert.deepEqual(F.missing('Абвгдеёжзийклмнопрстуфхцчшщъыьэюя ABCDEFGHIJKLMNOPQRSTUVWXYZ'),[]);
assert.equal(F.width('СЦЕНА 123'),F.width('STAGE 123'));
assert.deepEqual(F.wrap('СЕЙЧАС 10 °C',48),['СЕЙЧАС','10 °C']);
assert.equal(F.glyphs['♥'].length,5);
assert.ok(Object.values(F.glyphs).every(g=>[7,5].includes(g.length)&&g.every(row=>Number.isInteger(row)&&row>=0&&row<=31)));
const q=F.queue();
for(let i=0;i<10;i++)q.push('A'+i,i,5,1);
assert.equal(q.length,8);q.push('A9',9,4,1);
assert.ok(q.draw(new Uint8ClampedArray(16*16*3),16,16,{}, {speed:3},.1).includes('A9 ×2'));
q.clear();q.push('PRIVATE',2,10,1,true);q.draw([],16,16,{}, {shared:true},1);assert.equal(q.length,0);
q.push('PRIVATE',2,10,1,true);q.draw([],1,1,{}, {shared:false,speed:100},2);
assert.equal(q.length,0);assert.equal(q.personal,true);
q.draw([],1,1,{}, {shared:false},1);assert.equal(q.personal,false);
q.push('OLD',4,0,1);assert.equal(q.length,0);
const scene={id:1,palette:'Арктика',title:'A',level:15,rate:105,tilt:0,min:10,max:100,seconds:40,weight:3};
assert.deepEqual(S.validate(scene),scene);
for(const change of [{palette:'__proto__'},{id:20},{level:-1},{min:101},{weight:0}])assert.throws(()=>S.validate({...scene,...change}));
for(let j=0;j<30;j++){
 const bag=S.order(Array(8).fill(scene),true,2);assert.notEqual(bag[0],2);assert.equal(new Set(bag).size,8)
}
assert.equal(S.nextTime(7,120),8);
const beat=S.onsets();beat.push(0,10);assert.equal(beat.recent(10),false);
beat.push(200,100);assert.equal(beat.recent(190),true);
beat.push(255,250);assert.equal(beat.recent(250),false);
beat.push(180,500);assert.equal(beat.recent(500),true);
const frame=[200,0,50];S.mix([100,0,150],frame,.5,0);assert.deepEqual(frame,[150,0,100]);S.mix(frame,frame,.5,1);assert.deepEqual(frame,[0,0,0]);
const xl=M.xlights(16,16,1,1);
assert.equal(xl.start,'#1:1');assert.equal(xl.last,2);assert.equal(xl.end,258);
assert.equal(M.xlights(2,1,3,508).end,3);
assert.throws(()=>M.xlights(16,16,1,2));assert.throws(()=>M.xlights(16,16,63999,1));
for(const [w,h] of [[16,16],[1,20],[20,1],[1,1],[32,8]]){
 const ring=F.perimeter(w,h);
 assert.equal(ring.length,w*h-Math.max(w-2,0)*Math.max(h-2,0));
 assert.equal(new Set(ring).size,ring.length);
 const rgb=new Uint8ClampedArray(w*h*3);
 F.seconds(rgb,w,h,new Date(2026,0,1,0,0,30));
 assert.equal(rgb[ring[Math.floor(ring.length/2)]*3],255);
}
assert.equal(new Set([1,7,12,20].map(t=>F.clockColor(t).join())).size,4);
for(const [w,h] of [[9,13],[16,16],[17,7],[31,9],[64,32]]){
 const image=new Uint8ClampedArray(w*h*3),opts={drift:true,border:true,daylight:true};
 for(let step=0;step<20;step++){
   const bounds=F.digital(image,w,h,0,opts,new Date(2026,0,1,7,16,step*5));
   assert.ok(bounds.x>=1&&bounds.y>=1&&bounds.x+bounds.width<w&&bounds.y+bounds.height<h);
   assert.ok(image.includes(255));
 }
}
const drawAt=n=>F.digital(new Uint8ClampedArray(16*16*3),16,16,0,{drift:true,border:true},new Date(n));
assert.notEqual(drawAt(0).x,drawAt(5000).x);
console.log(JSON.stringify(FX.list));
