const key='firelamp-ui-12';
const assets=["/workshop.html","/motion.js","/chroma.js","/framebook.js","/signage.js","/pixel-games.js","/workshop.js","/ir.html","/ir.js","/pocket.html", "/pocket.js", "/command-confirmation.js", "/bridge.html", "/bridge.js", "/center.html", "/center.js", "/gear-layout.js", "/gear.html", "/gear.js", "/guide.js", "/lab.html", "/lab.js", "/lamp.svg", "/pro.html", "/pro.js", "/qr.js", "/radio.html", "/radio.css", "/radio-cities.js", "/radio-directory.js", "/radio.js", "/stage-editor.js", "/stage-font.js", "/stage-fx.js", "/stage-media.js", "/stage-scenes.js", "/stage.html", "/stage.js", "/lamp.webmanifest"];
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('firelamp-ui-')&&k!==key).map(k=>caches.delete(k))))));
self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(c=>c.addAll(assets))));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||u.search||!assets.includes(u.pathname))return;
 e.respondWith((async()=>{
  const c=await caches.open(key);
  try{
   const r=await fetch(e.request);
   if(r.ok)await c.put(e.request,r.clone());
   return r;
  }catch{ return (await c.match(e.request))||Response.error() }
 })());
});
