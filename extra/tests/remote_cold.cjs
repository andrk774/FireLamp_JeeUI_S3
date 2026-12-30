// Run without a phone. No program state is passed from one browser to the next.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
async function test(profile,folders){
 const errors=[];
 let baseline;
 // Restart on the final version once more to catch faulty one-time migrations.
 for(const [idx,dir] of [...folders,folders.at(-1)].entries()){
  const ctx=await chromium.launchPersistentContext(profile,{
   executablePath:process.env.CHROME_PATH||undefined,viewport:{width:390,height:900},
   serviceWorkers:'block'
  });
  try{
   const p=ctx.pages()[0];
   p.on('pageerror',e=>errors.push(e.message));
   await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://app.local'||!/^\/[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(url.pathname))return route.abort();
    return route.fulfill({path:path.join(dir,path.basename(url.pathname)),headers:{'Cache-Control':'no-store'}});
   });
   await p.goto('https://app.local/index.html');
   await p.evaluate(first=>{
    if(!first)return;
    act('nav:settings');act('interval');act('poll:30');
    act('cfg:demo');document.querySelector('#name').value='Кухня 30';act('saveProject');
    act('edit');act('widget:1');document.querySelector('#title').value='Тёплый свет';act('saveWidget');act('edit');
   },idx===0);
   const state=await p.evaluate(()=>({
    id:current.id,name:current.name,interval:db.interval,
    widgets:current.widgets.map(w=>({key:w.key,type:w.type,title:w.title})),
    stored:!!localStorage.getItem('firelamp.v1')
   }));
   assert.equal(state.stored,true);
   assert.equal(state.name,'Кухня 30');
   assert.equal(state.widgets[1].title,'Тёплый свет');
   assert.equal(state.interval,30);
   assert.ok(state.widgets.some(w=>w.key),'No bindings found');
   if(!idx)baseline=state;
   assert.deepEqual(state,baseline);
   assert.deepEqual(errors,[]);
   console.log(path.basename(dir),idx===folders.length?'cold restart':'cold load','OK, widget bindings:',state.widgets.length);
  }finally{await ctx.close()}
 }
}
const [profile,...folders]=process.argv.slice(2);
if(!profile||folders.length<2||fs.existsSync(profile))throw Error('Use remote_upgrade.py --cold-web --apks ...');
test(profile,folders).catch(e=>{console.error(e);process.exitCode=1});
