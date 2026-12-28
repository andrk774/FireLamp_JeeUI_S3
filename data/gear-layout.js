'use strict';
const GearLayout=(()=>{
  function numbers(text,max,min=0){
    if(!text.trim())return [];
    return text.trim().split(/[ ,;]+/).map(v=>{
      if(!/^\d+$/.test(v)||Number(v)<min||Number(v)>=max)throw Error('Номер вне диапазона');
      return Number(v);
    });
  }
  function check(map,n){
    if(map.length!==n)throw Error('Размер карты не совпадает');
    const used=new Set();
    for(const p of map){
      if(p===-1)continue;
      if(!Number.isInteger(p)||p<0||p>=n)throw Error('Адрес за границей ленты');
      if(used.has(p))throw Error('Повторный адрес '+p);
      used.add(p);
    }
    return used.size;
  }
  function build({w,h,kind,offset=0,angle=0,bad='',reverse='',lengths='',circle=false,window=''}){
    const n=w*h;
    if(![w,h,offset,angle].every(Number.isInteger)||w<1||h<1||n>4096||offset<0||offset>=n)
      throw Error('Нужно от 1 до 4096 пикселей и допустимый отступ');
    const omit=new Set(numbers(bad,n)),flip=new Set(numbers(reverse,h+1,1));
    const steps=kind==='stairs'?numbers(lengths,w+1,1):[];
    if(kind==='stairs'&&steps.length!==h)throw Error('Задайте длину для каждой ступени');
    if(kind==='pair'&&w%2)throw Error('Для пары нужна чётная ширина');
    const rect=numbers(window,Math.max(w,h)+1);
    if(rect.length&&(rect.length!==4||!rect[2]||!rect[3]||rect[0]+rect[2]>w||rect[1]+rect[3]>h))
      throw Error('Окно должно помещаться в полотне');
    const map=Array(n).fill(-1);
    const order=[];
    if(kind==='pair'){
      for(let side=0;side<2;side++)for(let y=0;y<h;y++)for(let i=0;i<w/2;i++){
        const x=flip.has(y+1)?w/2-1-i:i;
        order.push(y*w+(side?w-1-x:x));
      }
    }else{
      for(let y=0;y<h;y++){
        let len=steps[y]||w;
        const reversed=Boolean(kind==='snake' && y%2)!==flip.has(y+1);
        const shift=kind==='cylinder'||kind==='ring'?Math.round(len*angle/360):0;
        for(let i=0;i<len;i++){
          let x=((reversed?len-1-i:i)+shift)%len;
          if(x<0)x+=len;
          order.push(y*w+x);
        }
      }
    }
    let p=offset;
    for(const logical of order){
      const x=logical%w,y=Math.floor(logical/w);
      if(circle&&((2*x+1-w)/w)**2+((2*y+1-h)/h)**2>1)continue;
      if(rect.length&&(x<rect[0]||x>=rect[0]+rect[2]||y<rect[1]||y>=rect[1]+rect[3]))continue;
      while(omit.has(p))p++;
      if(p<n)map[logical]=p++;
    }
    check(map,n);
    return map;
  }
  function encode(map,n){
    check(map,n);
    return map.map(v=>v<0?'ffff':v.toString(16).padStart(4,'0')).join('');
  }
  function dma(w,h,bits,clock){
    if(![w,h,bits,clock].every(Number.isInteger)||w<1||w>2048||h<2||h%2||h>256||bits<2||bits>12||clock<1||clock>40)
      throw Error('Проверьте ширину, чётную высоту, глубину и такт');
    return {bytes:w*h*bits,row:w*bits*2,scan:h/2,ideal:clock*1e6/(w*h/2*(2**bits-1))};
  }
  function feeds(text,n){
    const lines=text.trim().split(/\r?\n/);
    if(!text.trim()||lines.length>8)throw Error('Нужно от одной до восьми линий');
    const data=lines.map(row=>{
      const fields=row.trim().split(/\s+/);
      if(fields.length!==5||fields.some(v=>!/^\d+$/.test(v)))throw Error('Укажите пять целых значений на строку');
      const [n,ma,r,g,b]=fields.map(Number);
      if(n<1||ma<n||ma>16000||Math.max(r,g,b)>100)throw Error('Проверьте длину, предел и проценты каналов');
      return {n,ma,r,g,b};
    });
    if(data.reduce((total,o)=>total+o.n,0)!==n)throw Error('Сумма длин должна совпадать с числом диодов');
    return data;
  }
  return {build,check,encode,dma,feeds};
})();
if(typeof module!=='undefined')module.exports=GearLayout;
