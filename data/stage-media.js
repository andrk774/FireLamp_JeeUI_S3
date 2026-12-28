'use strict';
// Frame timing is in milliseconds. Editors use RGBA including transparent pixels.
const StageMedia=(()=>{
 const require=(ok,msg='Повреждённый файл')=>{if(!ok)throw Error(msg)};
 function checked(w,h,n){
   require(Number.isInteger(w)&&Number.isInteger(h)&&Number.isInteger(n)&&w>0&&h>0&&n>0&&w<=255&&h<=255&&n<=255&&w*h*n<=2097152,'Превышен предел размера или числа кадров');
 }
 // RGB E1.31, 510 contiguous channels per universe. Keep the first pixel aligned.
 function xlights(w,h,u,c){
   if(![w,h,u,c].every(Number.isInteger)||Math.min(w,h,u,c)<1||w>128||h>128||c>508||(c-1)%3)
     throw Error('Начальный канал RGB должен быть 1, 4, 7 и далее до 508');
   const final=c-1+3*w*h,last=u+Math.floor((final-1)/510),end=(final-1)%510+1;
   if(last>63999)throw Error('Превышен диапазон вселенных sACN');
   const rows=Array.from({length:h},(_,y)=>Array.from({length:w},(_,x)=>1+x+y*w).join(','));
   const start='#'+u+':'+c;
   const xml='<?xml version="1.0" encoding="UTF-8"?>\n'+
     '<custommodel name="FireLamp '+w+'x'+h+'" parm1="'+w+'" parm2="'+h+'" parm3="1" '+
     'StringType="RGB Nodes" PixelSize="2" Transparency="0" ModelBrightness="0" Antialias="1" '+
     'StartChannel="'+start+'" CustomModel="'+rows.join(';')+'"/>\n';
   return {xml,start,last,end}
 }
 function pack(frames,w,h,mode,dither){
   checked(w,h,frames.length);
   const two=mode==='565',out=new Uint8Array(3+frames.length*w*h*(two?2:1));
   out.set([w,h,frames.length]);let j=3;
   const pattern=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
   for(const {data} of frames)for(let i=0;i<w*h;i++){
     const bias=dither&&!two?(pattern[(i%w)%4+4*(Math.floor(i/w)%4)]-7.5)/16:0;
     const channel=(k,bits)=>Math.max(0,Math.min((1<<bits)-1,Math.floor(data[i*4+k]*data[i*4+3]/255/(256>>bits)+bias)));
     if(two){
       const v=channel(0,5)<<11|channel(1,6)<<5|channel(2,5);
       out[j++]=v>>8;out[j++]=v;
     }else out[j++]=channel(0,3)<<5|channel(1,3)<<2|channel(2,2);
   }
   return out
 }
 function unpack(raw,mode,ms){
   const [w,h,n]=raw;checked(w,h,n);
   const two=mode==='565';
   require(raw.length===3+w*h*n*(two?2:1),'Длина файла не совпадает с заголовком');
   const frames=[];let j=3;
   for(let f=0;f<n;f++){
     const data=new Uint8ClampedArray(w*h*4);
     for(let i=0;i<w*h;i++){
       const v=two?(raw[j++]<<8|raw[j++]):raw[j++];
       data.set(two?[(v>>11)*255/31,(v>>5&63)*255/63,(v&31)*255/31,255]:[(v>>5)*255/7,(v>>2&7)*255/7,(v&3)*85,255],4*i)
     }
     frames.push({data,ms});
   }
   return {w,h,frames}
 }
 // STG1 stores exact timings and only the pixels changed since the preceding frame.
 function delta(frames,w,h){
   checked(w,h,frames.length);
   const bytes=new Uint8Array(7+frames.length*(4+w*h*6)),view=new DataView(bytes.buffer);
   bytes.set([83,84,71,49,w,h,frames.length]);
   let pos=7,prev=new Uint8ClampedArray(w*h*4);
   for(const frame of frames){
     view.setUint16(pos,frame.ms);const countPos=pos+2;
     pos+=4;let count=0;
     for(let i=0;i<w*h;i++){
       const k=i*4;
       if(frame.data[k]===prev[k]&&frame.data[k+1]===prev[k+1]&&frame.data[k+2]===prev[k+2]&&frame.data[k+3]===prev[k+3])continue;
       view.setUint16(pos,i);bytes.set(frame.data.subarray(k,k+4),pos+2);pos+=6;count++;
     }
     view.setUint16(countPos,count);prev=frame.data;
   }
   return bytes.slice(0,pos)
 }
 function restore(bytes){
   require(bytes.slice(0,4).join()==='83,84,71,49');
   const [w,h,n]=bytes.slice(4,7);checked(w,h,n);
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),frames=[];
   let pos=7,prev=new Uint8ClampedArray(w*h*4);
   for(let frame=0;frame<n;frame++){
     require(pos+4<=bytes.length);
     const ms=view.getUint16(pos),count=view.getUint16(pos+2);
     pos+=4;require(ms>0&&count<=w*h&&pos+6*count<=bytes.length);
     const data=prev.slice();let last=-1;
     for(let i=0;i<count;i++){
       const idx=view.getUint16(pos);require(idx>last&&idx<w*h);last=idx;
       data.set(bytes.subarray(pos+2,pos+6),4*idx);pos+=6;
     }
     frames.push({data,ms});prev=data;
   }
   require(pos===bytes.length);
   return {w,h,frames}
 }
 function fit(src,w,h,W,H,crop){
   if(w===W&&h===H)return src.slice();
   const ratio=(crop?Math.max:Math.min)(W/w,H/h),output=new Uint8ClampedArray(W*H*4);
   for(let y=0;y<H;y++)for(let x=0;x<W;x++){
     const a=Math.floor(w/2+(x+.5-W/2)/ratio),b=Math.floor(h/2+(y+.5-H/2)/ratio);
     if(a>=0&&a<w&&b>=0&&b<h){
       const k=(b*w+a)*4;output.set(src.subarray(k,k+4),4*(y*W+x))
     }
   }
   return output
 }
 async function load(file,W,H,crop,ms){
   require(file.size<=8388608,'Файл больше 8 МиБ');
   const ext=file.name.split('.').pop().toLowerCase();
   if(['332','565','stg'].includes(ext)){
     const bytes=new Uint8Array(await file.arrayBuffer());
     const clip=ext==='stg'?restore(bytes):unpack(bytes,ext,ms);
     checked(W,H,clip.frames.length);
     return clip.frames.map(f=>({data:fit(f.data,clip.w,clip.h,W,H,crop),ms:f.ms}))
   }
   require(['gif','png'].includes(ext),'Нужен GIF, PNG, STG, 332 или 565');
   const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
   const context=canvas.getContext('2d');context.imageSmoothingEnabled=false;
   const capture=(bmp,w,h,duration)=>{
     const k=(crop?Math.max:Math.min)(W/w,H/h);
     context.clearRect(0,0,W,H);
     context.drawImage(bmp,(W-w*k)/2,(H-h*k)/2,w*k,h*k);
     return {data:context.getImageData(0,0,W,H).data,ms:Math.max(1,Math.min(65535,duration))};
   };
   const raw=await file.arrayBuffer(),v=new DataView(raw);
   if(ext==='png'){
     require(v.byteLength>=24&&v.getUint32(0)===0x89504e47&&v.getUint32(16)*v.getUint32(20)<=4194304,'Проверьте PNG, предел — 4 Мп');
     const image=await createImageBitmap(file);
     try{return [capture(image,image.width,image.height,ms)]}finally{image.close()}
   }
   require(v.byteLength>10&&v.getUint32(0)===0x47494638&&v.getUint16(6,true)*v.getUint16(8,true)<=1048576,'Проверьте GIF, предел — 1 Мп');
   require(typeof ImageDecoder!=='undefined','Для GIF откройте эту страницу через localhost или HTTPS в Chromium');
   const decoder=new ImageDecoder({data:raw,type:'image/gif'}),frames=[];
   try{
     await decoder.tracks.ready;
     await decoder.completed;
     const count=decoder.tracks.selectedTrack.frameCount;checked(W,H,count);
     for(let j=0;j<count;j++){
       const {image}=await decoder.decode({frameIndex:j});
       try{frames.push(capture(image,image.displayWidth,image.displayHeight,Math.round(image.duration/1000)||ms))}
       finally{image.close()}
     }
   }finally{decoder.close()}
   return frames
 }
 function limitFlash(frames){
   // Bound the per-channel jump across the loop seam as well as adjacent frames.
   const low=frames[0].data.slice(),high=low.slice();
   for(const f of frames)for(let i=0;i<f.data.length;i++){
     low[i]=Math.min(low[i],f.data[i]);high[i]=Math.max(high[i],f.data[i])
   }
   let altered=false;
   for(const f of frames)for(let i=0;i<f.data.length;i++){
     if(high[i]-low[i]<=48)continue;
     altered=true;
     const mid=(low[i]+high[i])/2;
     f.data[i]=Math.round(mid+(f.data[i]-mid)*46/(high[i]-low[i]))
   }
   return altered
 }
 function sequence(frames,mode){
   if(mode==='back')return frames.slice().reverse();
   if(mode==='ping')return frames.concat(frames.slice(1,-1).reverse());
   return frames;
 }
 function at(frames,elapsed){
   const span=frames.reduce((n,f)=>n+f.ms,0);
   let t=elapsed%span;
   for(const f of frames)if((t-=f.ms)<0)return f;
   return frames[0];
 }
 function fixed(frames,fps){
   const ms=1000/fps,n=Math.max(1,Math.round(frames.reduce((s,f)=>s+f.ms,0)/ms));
   require(n<=255,'Больше 255 кадров после учёта времени. Снизьте частоту');
   return Array.from({length:n},(_,i)=>at(frames,i*ms))
 }
 function overlay(rgb,data){
   for(let j=0,k=0;j<data.length;j+=4,k+=3)for(let c=0;c<3;c++)rgb[k+c]+=(data[j+c]-rgb[k+c])*data[j+3]/255
 }
 return {xlights,pack,unpack,delta,restore,fit,load,limitFlash,sequence,at,fixed,overlay}
})();
