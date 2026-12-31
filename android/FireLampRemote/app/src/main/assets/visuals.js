'use strict';
const Visuals = (() => {
 const paths={
 home:'M3 4h7v8H3zM14 4h7v4h-7zM3 16h7v4H3zM14 12h7v8h-7z',
 projects:'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
 config:'M4 6h5m5 0h6 M4 18h7m5 0h4 M4 12h10m5 0h1 M14 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M19 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M16 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
 power:'M12 2v10 M7 5.7a8.5 8.5 0 1 0 10 0',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M19 19l-1.4-1.4M19 5l-1.4 1.4M5 19l1.4-1.4',
 color:'M12 3a9 9 0 1 0 0 18c2 0 2.7-1.6 1.7-3.1S13 15 15 15h2a4 4 0 0 0 4-4c0-5-5-8-9-8 M7 11h.5M10 7.5h.5M14 7.5h.5M17 10.5h.5',
 magic:'M10 4q1.4 7.6 8 9-6.6 1.4-8 8-1.4-6.6-8-8 6.6-1.4 8-9z M18 2v6m-3-3h6',
 clock:'M12 7v5l3.5 2.5 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
 edit:'M4 16l12-12a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1zM14 6l4 4',
 trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 plus:'M12 4v16M4 12h16',check:'M4 13l5 5 11-12',right:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6',up:'M6 15l6-6 6 6',x:'M6 6l12 12M18 6L6 18',
 refresh:'M4 10a8 8 0 0 1 14-4l2 3m0-6v6h-6 M20 14a8 8 0 0 1-14 4l-2-3m0 6v-6h6',
 graph:'M3 4v16h18M6 14l4-5 4 3 6-7',wifi:'M2 8q10-9 20 0M5 12q7-7 14 0M9 16q3-3 6 0M12 20h.01',
 info:'M12 16v-5m0-4v.2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
 play:'M6 4l13 8-13 8z',
 bulb:'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM10 21h4',
 };
 function icon(name){return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'}
 const mark='<svg class="brand" viewBox="27 17 56 74" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M51 19C51 34 30 44 30 62C30 77 41 87 54 87C72 87 81 73 79 57C78 48 73 42 68 38C69 46 66 49 64 50C67 38 61 25 51 19Z M55 49C55 57 43 61 43 70C43 77 48 81 54 81C69 81 68 63 55 49Z"/></svg>';
 const palettes=[['#6437ef','#eb5f96','#ff9243','#ffde92'],['#0c4462','#28dbce','#8cfcad','#f1ffb0'],['#8e1637','#fc4527','#ff9f43','#fff898'],['#2e23b1','#357dec','#40cbdc','#bce3ff'],['#150e50','#b330ed','#fa56ae','#ffbea0']];
 // Keep the local preview moving across automatic refreshes of the dashboard.
 function balancePreview(){
  return '<i class="balancePreview" aria-hidden="true" style="--phase:-'+Math.floor(performance.now()%16384)+'ms"></i>';
 }
 function lamp(state,balance=false){
  const color=state.color;
  const [a,b,c,d]=color ? [color,color,color,color] : balance ? ['#f113d7','#00f6d6','#498cff','#f113d7'] : palettes[(state.fx||0)%palettes.length];
  const gain=state.on ? .16+.84*state.bri/255 : 0;
  return `<svg class="lamp" viewBox="0 0 190 170" aria-hidden="true"><defs>
  <linearGradient id="fire" ${balance?'x2="1" y2="0"':'x2=".15" y2="1"'}><stop stop-color="${a}"/><stop offset=".43" stop-color="${b}"/><stop offset=".72" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
  <radialGradient id="halo"><stop stop-color="${b}" stop-opacity=".76"/><stop offset="1" stop-color="${b}" stop-opacity="0"/></radialGradient>
  <radialGradient id="pool"><stop stop-color="${c}" stop-opacity=".9"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
  <linearGradient id="metal"><stop stop-color="#090f18"/><stop offset=".14" stop-color="#404356"/><stop offset=".44" stop-color="#242535"/><stop offset=".82" stop-color="#151620"/><stop offset="1" stop-color="#06070f"/></linearGradient>
  <linearGradient id="edge"><stop stop-color="#110b1e" stop-opacity=".48"/><stop offset=".11" stop-color="#fff" stop-opacity=".05"/><stop offset=".36" stop-color="#fff" stop-opacity=".22"/><stop offset=".73" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#09061c" stop-opacity=".56"/></linearGradient>
  <pattern id="mesh" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="white" opacity=".27"/></pattern>
  <path id="shade" d="M53 30c20 8 64 8 84 0v101c-10 15-75 15-84 0z"/></defs>
  <g opacity="${gain}"><ellipse cx="95" cy="84" rx="112" ry="111" fill="url(#halo)"/><ellipse cx="95" cy="144" rx="94" ry="26" fill="url(#pool)"/></g>
  <ellipse cx="95" cy="148" rx="54" ry="8" fill="#080916" opacity=".59"/>
  <path d="M52 129h86v13c0 14-86 14-86 0z" fill="url(#metal)"/>
  <use href="#shade" fill="#444653"/><g opacity="${gain}"><use href="#shade" fill="url(#fire)"/><use href="#shade" fill="url(#mesh)"/></g>
  <use href="#shade" fill="url(#edge)"/>
  <path d="M52 26h86v5c0 11-86 11-86 0z" fill="url(#metal)"/>
  <ellipse cx="95" cy="26" rx="43" ry="8" fill="#424252" stroke="#59596c"/><ellipse cx="95" cy="26" rx="37" ry="6" fill="#2a2c3a"/>
  <ellipse cx="95" cy="26" rx="8" ry="1.8" fill="#666477"/><circle cx="95" cy="146" r="1.4" fill="${state.on?'#79ffe6':'#58586a'}"/></svg>`;
 }
 return {icon,mark,lamp,balancePreview};
})();
