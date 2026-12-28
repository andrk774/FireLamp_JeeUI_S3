const assert=require('node:assert/strict');
const {build,check,encode,dma}=require('../../data/gear-layout.js');
const two={w:3,h:2,kind:'snake'};
assert.deepEqual(build(two),[0,1,2,5,4,3]);
assert.deepEqual(build({...two,reverse:'2'}),[0,1,2,3,4,5]);
assert.deepEqual(build({...two,kind:'stairs',lengths:'3,2'}),[0,1,2,3,4,-1]);
assert.deepEqual(build({...two,offset:1,bad:'2'}),[1,3,4,-1,-1,5]);
assert.deepEqual(build({...two,window:'1 0 1 2'}),[-1,0,-1,-1,1,-1]);
assert.deepEqual(build({kind:'ring',w:4,h:1,angle:90}),[3,0,1,2]);
assert.deepEqual(build({kind:'pair',w:4,h:2}),[0,1,5,4,2,3,7,6]);
assert.deepEqual(build({kind:'rows',w:4,h:4,circle:true}),[-1,0,1,-1,2,3,4,5,6,7,8,9,-1,10,11,-1]);
assert.throws(()=>build({...two,bad:'6'}));
assert.throws(()=>build({...two,reverse:'0'}));
assert.throws(()=>build({...two,w:4097}));
assert.throws(()=>check([1,1],2));
assert.equal(encode([3,2,-1,1],4),'00030002ffff0001');
assert.equal(dma(128,64,6,8).bytes,49152);
assert.throws(()=>dma(128,63,6,8));
console.log('Gear layout and panel calculations passed');

const {feeds}=require('../../data/gear-layout.js');
assert.deepEqual(feeds('8 400 80 95 100\n8 450 100 90 95',16)[1],{n:8,ma:450,r:100,g:90,b:95});
for(const invalid of ['','1 1 1 1 1','16 8 100 90 95','16 555 95 255 90','16 155 1 1 0.9'])
  assert.throws(()=>feeds(invalid,16));
