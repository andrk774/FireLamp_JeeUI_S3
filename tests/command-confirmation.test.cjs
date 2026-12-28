const test=require('node:test'),assert=require('node:assert/strict');
require('../data/command-confirmation.js');
test('live parameter schema rejects malformed ranges and out of bounds replies',()=>{
 const control={min:1,max:255};
 assert.equal(LampControlValue(control,128),true);
 for(const value of [0,256,1.5,'128',NaN,undefined])assert.equal(LampControlValue(control,value),false);
 assert.equal(LampControlValue({min:255,max:1},128),false);
 assert.equal(LampControlValue(null,1),false);
});
test('HTTP success alone cannot confirm a different effect or missing state',()=>{
 assert.deepEqual(LampConfirmation('effect=7&brtpct=40&on',{effect:7,brtpct:40,pwr:true}),[]);
 assert.deepEqual(LampConfirmation('effect=7&brtpct=40&on',{effect:6,brtpct:80,pwr:false}),['effect','brtpct','on']);
 assert.deepEqual(LampConfirmation('effect=7',{}),['effect']);
 assert.deepEqual(LampConfirmation('brtpct=40',{brtpct:41}),[]);
 assert.deepEqual(LampConfirmation('off',{pwr:true}),['off']);
});
