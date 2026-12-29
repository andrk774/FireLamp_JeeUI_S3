'use strict';
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const assert=require('node:assert/strict'), child=require('node:child_process');
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cities-'));
const target=path.join(dir,'assets');
try {
  child.execFileSync('python3',[path.join(__dirname,'../tools/city_slices.py'),target]);
  const data=fs.readFileSync(path.join(target,'cities.dat')), reads=[];
  const window={Native:{cityRows(from,size){
    reads.push(size);
    return data.subarray(from,from+size).toString();
  }}};
  vm.runInNewContext(fs.readFileSync(path.join(target,'radio-cities.js'),'utf8'),{window});
  const reference={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../app/src/main/assets/radio-cities.js'),'utf8'),{window:reference});
  const {match,suggest}=window.RadioCities;
  assert.equal(reads.length,0);
  assert.equal(match('London','GB').name,'Лондон');
  assert.equal(match('нет','GB'),null);
  assert.equal(match('нет','constructor'),null);
  assert.equal(reads.length,1);
  assert.ok(reads[0]<data.length/2);
  const all=reference.RadioCities.suggest('','',10000);
  for (const code of new Set(all.map(c=>c.code))) {
    const before=reads.length;
    assert.equal(JSON.stringify(suggest('',code,10000)),JSON.stringify(all.filter(c=>c.code===code)));
    assert.ok(reads.length<=before+1 && reads.at(-1)<data.length);
  }
  assert.equal(JSON.stringify(suggest('','',10000)),JSON.stringify(all));
  assert.equal(match('Аксай',''),null);
  assert.equal(match('Аксай','KZ').code,'KZ');
  console.log('APK city slices, cache and global ranking passed:',all.length,'cities');
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
