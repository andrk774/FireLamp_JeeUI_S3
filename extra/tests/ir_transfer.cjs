const { chromium }=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:340,height:760}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
 await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id="demo"></div>'}));
 await page.goto('https://panel.local/');
 await page.addScriptTag({path:path.resolve(__dirname,'../../data/ir.js')});
 await page.evaluate(()=>Handsets.mount(document.getElementById('demo'),{exit:()=>{}}) && true);
 const L=id=>page.locator('#'+id);
 await L('learn').click();
 await page.locator('summary').first().click();
 await L('portable').click();
 const doc=JSON.parse(await L('json').inputValue());
 assert.equal(doc.keys[0][3],'red');
 doc.keys[0][3]='notAvailable';
 await L('json').fill(JSON.stringify(doc));await L('import').click();
 assert.match(await L('msg').innerText(),/notAvailable/);
 doc.keys[0][3]='blue';doc.keys.push([1,'NEC','FF01','green',...Array(8).fill('none')]);
 await L('json').fill(JSON.stringify(doc));
 await page.locator('summary').nth(1).click();
 await L('compare').click();const choices=L('mergeList').locator('select');
 assert.equal(await choices.count(),2);
 await choices.first().selectOption('keep');await L('combine').click();
 assert.match(await L('msg').innerText(),/решение/);
 await choices.last().selectOption('take');await L('combine').click();await L('export').click();
 assert.deepEqual(JSON.parse(await L('json').inputValue()).keys.map(k=>k[3]),[12,13]);
 await page.locator('summary').nth(2).click();
 await L('known').check();await L('allow3').uncheck();
 await L('save').click();await L('clear').click();await L('recall').click();
 await L('export').click();const restored=JSON.parse(await L('json').inputValue());
 assert.equal(restored.keys.length,2);assert.equal(restored.enabled,507);assert.equal(restored.knownOnly,true);
 for(let i=0;i<7;i++){await L('allow'+(i+1)).click();await L('save').click()}
 assert.equal(await L('snapshots').locator('option').count(),5);
 await L('forget').click();assert.equal(await L('snapshots').locator('option').count(),0);
 assert.deepEqual(errors,[]);console.log('Portable names, missing actions, explicit merge, filters and 5 snapshots passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
