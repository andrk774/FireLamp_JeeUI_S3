// Rehearse imports in an isolated gallery on each of the two workshop pages.
module.exports=async page=>page.evaluate(async()=>{
 const key='firelamp.clips.v1',prior=localStorage.getItem(key);
 const ok=(value,name)=>{if(!value)throw Error(name)};
 const root=document.createElement('div');root.hidden=true;document.body.append(root);
 const $=id=>root.querySelector('#'+id);
 const saved=()=>JSON.parse(localStorage.getItem(key)||'[]');
 const size=()=>new TextEncoder().encode(localStorage.getItem(key)).length;
 const sketch=(title,c,tags='')=>({title,n:16,personal:false,publish:true,tags,frames:[{ms:100,rgb:c.repeat(256)}]});
 const one=sketch('Север','ff0000','море, ночь, зима'),two={...sketch('Юг','00ff00','зима'),author:'Море'};
 const json=(...items)=>JSON.stringify({clips:items});
 const file=(name,...items)=>new File([json(...items)],name);
 function select(id,value){$(id).value=value;$(id).onchange()}
 function paste(...entries){$('pasted').value=json(...entries);$('inspect').click()}
 function checkAll(){for(const box of $('candidates').querySelectorAll('input'))box.click()}
 async function choose(...files){
  const transfer=new DataTransfer();files.forEach(f=>transfer.items.add(f));
  $('incoming').files=transfer.files;await $('incoming').onchange();
 }
 let book,download;
 function mount(){
  root.innerHTML='<input id="size" value="16"><button id="tab-editor"></button>'+FrameBook.markup+LampGallery.markup;
  book=FrameBook.mount($,()=>{},()=>{},()=>{},()=>{});
  const album=LampGallery.mount($,()=>{},book,(name,uri)=>{download=uri},{name:'Test'});
  album.refresh();
 }
 try{
  localStorage.removeItem(key);mount();
  paste(one);checkAll();await choose(new File(['x'.repeat(2100001)],'large.json'));
  ok($('acceptArt').hidden&&!$('candidates').childElementCount,'725 previous selection survives failed file');
  $('acceptArt').click();ok(!saved().length&&$('report').textContent.includes('large.json'),'725 reject oversized input by name');
  const slow=file('slow.json',two);
  let finish;slow.text=()=>new Promise(resolve=>{finish=resolve});
  const loading=choose(slow);
  await choose(file('first.json',one));finish(json(two));await loading;
  ok($('candidates').textContent.includes('Север')&&!$('candidates').textContent.includes('Юг'),'725 late result replaces new file');
  checkAll();$('acceptArt').click();ok(saved().length===1,'725 retry with valid data');
  const three=sketch('Юг','00aabb');
  await choose(file('set-A.json',two),file('set-B.json',three));
  checkAll();$('acceptArt').click();
  ok(['set-A.json','set-B.json'].every(name=>$('report').textContent.includes(name)),'725 report source names');
  mount();
  ok($('importBatch').options.length===3&&$('importBatch').options[1].textContent.includes('set-A.json'),'715 reload batches');
  select('importBatch',$('importBatch').options[1].value);
  ok($('artList').childElementCount===2&&!$('artList').textContent.includes('Север'),'715 whole last batch');
  $('bundle').click();
  const payload=atob(download.split(',')[1]);
  ok(!payload.includes('set-A.json')&&!payload.includes('batchId'),'715 no file names in shared JSON');
  select('importBatch','');
  function search(q){$('tagSearch').value=q;$('tagSearch').oninput();return $('artList').childElementCount}
  ok(search('ЗИМА')===2&&search('зима, море')===1&&search('море зима')===2&&search('зима, мор')===0&&search('море, лето')===0,'720 tags in either order');
  search('');
  const labels=[],original=CanvasRenderingContext2D.prototype.fillText;
  try{
   CanvasRenderingContext2D.prototype.fillText=function(text,...args){labels.push(text);original.call(this,text,...args)};
   $('poster').click();
  }finally{CanvasRenderingContext2D.prototype.fillText=original}
  ok(['1','2','3','Север','Юг'].every(v=>labels.includes(v))&&labels.filter(v=>v==='Юг').length===2,'722 numbered poster');
  paste({...one,title:'Опять'});
  ok($('report').textContent.includes('повтор')&&$('acceptArt').hidden,'702 skip duplicate');
  $('candidates').querySelector('button').click();
  ok($('artName').value.includes('Север')&&saved().length===3,'702 reopen original');
  $('size').value=8;$('size').dispatchEvent(new Event('input'));$('archive').click();
  ok(saved().length===4&&saved()[0].n===8&&$('albumSize').value==='8'&&$('artList').childElementCount===1,'707 separate matrix albums');
  select('albumSize','16');ok($('artList').childElementCount===3,'707 original preserved');
  const trashButton=() => Array.from($('artList').querySelectorAll('button')).find(b=>b.textContent==='В корзину');
  trashButton().click();select('albumSize','8');trashButton().click();
  $('rights').selectedIndex=3;$('rights').onchange();
  const before=size();
  $('clearTrash').click();$('keepTrash').click();ok(size()===before,'717 cancel purge');
  $('clearTrash').click();$('purgeNow').click();
  ok(saved().length===3&&saved().filter(v=>v.deleted).length===1,'717 purge only filtered trash');
  ok(before>size()&&$('freedSpace').textContent.includes(String(before-size())),'717 exact UTF-8 delta');
  book.load(Array.from({length:16},()=>({c:Array(64).fill('#000000'),ms:70,lock:false})));
  $('size').value=16;$('size').dispatchEvent(new Event('input'));
  const buttons=$('frames').children;
  ok(buttons.length===16&&buttons[14].dataset.fit==='yes'&&buttons[15].dataset.fit==='no'&&buttons[15].title,'706 capacity boundary');
  ok($('reel').disabled,'706 oversized cycle stays blocked');
 }finally{
  root.remove();if(prior===null)localStorage.removeItem(key);else localStorage.setItem(key,prior);
 }
});
