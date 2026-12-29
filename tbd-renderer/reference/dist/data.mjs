import {layerControl} from './borders.mjs?v=7';
import {rng,clamp,validID,MAX_ID} from './render.mjs?v=7'
import {palettes,webNames,inkSets,choices} from './palettes.mjs?v=6';
import {shapes,patterns,colorModes,controls} from './contours.mjs';
export {palettes};
const samples=[
 ['Intervals','ripe','17','0x87ac42e1'],['Negative Space','sora','132','0x80de3a0e'],['A Short History of Everything That Never Happened','northwindow','1082','0xada81290'],
 ['Air','ellie','3','0xfd948214'],['Everything I Remember About the House Before We Moved','mk','41','0x01a873fd'],
 ['Soft Index','luca studio','28','0x31683c41'],['The First Day of the Last Summer','nobody.works','509','0xdcae3f07'],['32° North','analog','1','0x978a741c'],['A Picture of the Light Left On','léa','784','0x9a23f4b9']
];
const short=['Air','I','Blue','No. 8','Ash','1:1','/','O','Echo','A.M.','Nº 7','W','Å','1984','Dust','Copy','V','Here','Six'];
const med=['Intervals','Negative Space','Letter to an Island','Soft Index','The Shape of Water','32° North','Studies in Light','Still Life No. 4','Print (1 of 1)','The Empty Set','Floor Plan','Surface Tension','Image Pending','Été sans fin','Ink & Salt','Black Box','Public Record','No Signal','West of Here','In Passing'];
const long=['A Short History of Everything That Never Happened','Everything I Remember About the House Before We Moved','Things That Only Become Visible When the Light Is Gone','An Inventory of the Objects I Thought I Had Lost','The Light in an Empty Room at the End of the Day','Somewhere Between the Beginning of the World and the Last Train Home','On the Impossibility of Making the Same Picture Twice','A Diagram of Every Street I Walked Before I Knew the Name of This City','An Attempt to Record Every Passing Cloud in December','A Collection of Shadows in the Shape of a Single Afternoon','To the Person Who Will Stand Here When I Am Gone'];
const names=['ripe','northwindow','sora','mk','studio for small things','a. line','luca.eth','e','mira & leo','extraordinarymachines','sofia','000','jules','the department of light','álvaro','O’Neill','A Collective of People in Transit','Ü','josé','pixelresearch'];
const edges=[['IIIIIIIIIIIIIIIIIIIIIIII','iii'],['WWWWWWWWWWWWWWWWWWWWWWWWWW','WWW'],['L’été / São Paulo • 2026','Zoë & André'],['No Title <Test> & "Proof"','<artist>'],['The Space Between '+long[2]+' and '+long[3],'A very long artist name that spans several lines in the gallery'],['X','a'],['Untitled (夜) ✨','mina'],['Untitled','museumofcontinuousreproductionanddistributedpractice'],['777 / 777','0123456789'],['Ένα μικρό φως','Иван'],['.','@'],[long[9],'é']];
export function initial(){return samples.map(([title,artist,id,seed],i)=>({title,artist,ids:[id],seed,face:[5,7].includes(i)?'b':'i',colors:palettes[i].slice(),density:[59,46,53,26,80,48,68,37,55][i],warp:[87,71,50,86,32,82,47,61,63][i],weight:54,scale:100,accent:false,lineColor:['Ink','Gradient','Stripes','Spectrum','Ink','Waves','Gradient','Ink','Stripes'][i]}))}
export function newSeed(){return '0x'+crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0')}
export const design=p=>({borders:{...p.borders},stepped:!!p.stepped,inkSet:p.inkSet||'',browser:{...p.browser},pages:{...p.pages},earlyWeb:!!p.earlyWeb,web:structuredClone(p.web||{}),colors:p.colors.slice(),frameOverrides:{...p.frameOverrides},warp:p.warp,weight:p.weight,scale:p.scale,face:p.face,density:p.density,accent:p.accent,shape:p.shape||'',spacing:p.spacing||'',lineColor:p.lineColor||'Ink',byId:!!p.byId});
function randomLook(r){return {frameOverrides:{},colors:[...palettes[Math.floor(r()*palettes.length)]],warp:round(18+r()*80),weight:round(34+r()*41),scale:100,face:r()<.65?'i':r()>.33?'b':'m',density:round(18+r()*76),accent:false,shape:'',spacing:'',lineColor:colorModes[Math.floor(r()*colorModes.length)],byId:false}}
const round=Math.round;
export function shuffle(p){
 const r=rng(newSeed()),next={...p,...randomLook(r)};
 if(p.earlyWeb){
  const names=choices(p);
  next[p.inkSet||'web']={palette:names[Math.floor(r()*names.length)]};
  next.colors=p.colors;next.lineColor=p.lineColor;next.byId=p.byId
 }
 return next
}
export function parseIDs(str){
 const ids=[];if(!str.trim())return ids;
 for(const v of str.split(',')){
  const a=v.trim().replaceAll('#','').split('-').map(x=>x.trim());
  if(a.length>2||!a.every(validID))throw Error('Use positive IDs or a range such as 1, 17, 80-85.');
  const first=BigInt(a[0]),last=BigInt(a[1]||a[0]);
  if(last<first||last-first>99n)throw Error('Use ascending ranges of up to 100 IDs.');
  for(let k=first;k<=last;k++)ids.push(String(k));
  if(ids.length>100)throw Error('Choose up to 100 IDs per project.')
 }
 return [...new Set(ids)]
}
export function recipe({mode,amount,custom,common,keep,key},current,token){
 const ids=parseIDs(common),r=rng(key),pick=l=>l[Math.floor(r()*l.length)];
 const seed=()=> '0x'+Math.floor(r()*4294967296).toString(16).padStart(8,'0');
 if(mode==='current')return [{...current,ids:ids.length?ids:[token]}];
 let rows=[];
 if(mode==='custom'){
  for(const [i,line] of custom.split('\n').entries()){
   if(!line.trim())continue;
   const a=line.split('|').map(x=>x.trim());
   if(a.length>4||!a[0]||!a[1])throw Error('Check line '+(i+1)+'. Enter a title and artist separated by |.');
   if(a[0].length>180||a[1].length>72||a[2]?.length>90)throw Error('Line '+(i+1)+' exceeds the title (180), artist (72), or seed (90) limit.');
   rows.push(a)
  }
  if(!rows.length)throw Error('Enter at least one project.')
 }else{
  if(!Number.isInteger(amount)||amount<1||amount>100)throw Error('Enter 1 to 100 projects.');
  const offsets=[r(),r(),r(),r()];
  for(let i=0;i<amount;i++){
   const t=mode==='mixed'?i%3:mode==='long'?2:mode==='short'?0:1;
   const list=[short,med,long][t],j=mode==='mixed'?Math.floor(i/3):i;
   const name=names[(Math.floor(offsets[3]*names.length)+i*7)%names.length];
   const [title,artist]=mode==='edge'?edges[i%edges.length]:[list[(j+Math.floor(offsets[t]*list.length))%list.length],name];
   rows.push([title,artist,'',mode==='edge'&&!ids.length&&i%edges.length===7?String(MAX_ID):''])
  }
 }
 const projects=rows.map(([title,artist,s,spec])=>{
  const tok=spec?parseIDs(spec):ids.length?ids:[String(1+Math.floor(r()*pick([9,50,200,3000,100000])))];
  return {title,artist,seed:s||seed(),ids:tok,inkSet:current.inkSet||'',earlyWeb:!!current.earlyWeb,...(keep?design(current):randomLook(r))}
 })
 if(projects.reduce((n,p)=>n+p.ids.length,0)>120)throw Error('Use up to 120 project and ID combinations per batch.');
 return projects
}
export function validate(P){
 if(!Array.isArray(P)||!P.length||P.length>120)throw Error('Expected a TBD settings file.');
 let sum=0;
 for(const p of P){
  if(!p||typeof p.title!=='string'||p.title.length>180||typeof p.artist!=='string'||p.artist.length>72||typeof p.seed!=='string'||p.seed.length>90||!Array.isArray(p.ids)||!p.ids.length||p.ids.some(v=>typeof v!=='string'||!validID(v)||String(BigInt(v))!==v)||new Set(p.ids).size!==p.ids.length||!['i','b','m'].includes(p.face)||!Array.isArray(p.colors)||p.colors.length!==3||!p.colors.every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))||typeof p.accent!=='boolean'||!['warp','density','weight','scale'].every(k=>Number.isInteger(p[k])&&p[k]>= (k==='scale'?35:0)&&p[k]<=(100)))throw Error('One of the projects has invalid settings.');
  if(p.shape!=null&&!['','token',...shapes].includes(p.shape)||
     p.spacing!=null&&!['',...patterns].includes(p.spacing)||
     p.lineColor!=null&&!colorModes.includes(p.lineColor)||
     p.byId!=null&&typeof p.byId!=='boolean')throw Error('Invalid shape, line pattern, or color settings.');
  if(p.stepped!==undefined&&typeof p.stepped!=='boolean')throw Error('Invalid tile setting.');
  if(p.borders!==undefined){
   const b=p.borders;
   if(!b||typeof b!=='object'||Array.isArray(b)||Object.entries(b).some(([k,v])=>
      !['0','1','2'].includes(k)||(v!=='token'&&!(Number.isInteger(v)&&v>=0&&v<9))))throw Error('Invalid border pattern.');
  }
  if(p.earlyWeb!==undefined&&typeof p.earlyWeb!=='boolean')throw Error('Invalid color mode.');
  if(p.inkSet!==undefined&&p.inkSet!==''&&(!p.earlyWeb||typeof p.inkSet!=='string'||!Object.hasOwn(inkSets,p.inkSet)))throw Error('Invalid ink set.');
  for(const k of Object.keys(inkSets)){
   const w=p[k];
   if(w!==undefined&&(!w||typeof w!=='object'||Array.isArray(w)||
     w.palette!==undefined&&(typeof w.palette!=='string'||!Object.hasOwn(inkSets[k],w.palette))||
     w.byId!==undefined&&typeof w.byId!=='boolean'))throw Error('Invalid ink choice.');
  }
  if(p.web!==undefined){
   const w=p.web;
   if(!w||typeof w!=='object'||Array.isArray(w)||
     w.palette!==undefined&&!webNames.includes(w.palette)||
     w.byId!==undefined&&typeof w.byId!=='boolean'||
     w.lineColor!==undefined&&!['Indexed',...colorModes].includes(w.lineColor)||
     w.colors!==undefined&&(!Array.isArray(w.colors)||w.colors.length!==4||!w.colors.every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))))throw Error('Invalid early web palette.');
  }
  if(p.frameOverrides!==undefined){
   const v=p.frameOverrides;
   if(!v||typeof v!=='object'||Array.isArray(v)||Object.entries(v).some(([key,value])=>
    ![...controls,layerControl].some(([k,,a,b])=>key===k&&Number.isInteger(value)&&value>=a&&value<=b)))throw Error('Invalid frame size, count, spread, or weight.');
  }
  sum+=p.ids.length
 }
 if(sum>120)throw Error('The file exceeds 120 project and ID pairs.');
 return P
}

// Older exported settings always used the original continuous renderer.
export const frames = {web:'Web frames',nested:'Nested',uniform:'Nested uniform',classic:'Nested classic',fold:'Controlled fold',original:'Original'};
export function readSettings(data){
 const projects=validate(data?.projects);
 if(data.version===1 || data.version==null)return {projects,frame:'original'};
 if(data.version===2&&data.frame==='nested')return {projects,frame:'classic'};
 if(data.version===3&&data.frame==='nested')return {projects,frame:'uniform'};
 if(![2,3,4,5,6,7].includes(data.version) || !Object.hasOwn(frames,data.frame))throw Error('Unknown frame or settings version.');
 return {projects,frame:data.frame}
}
export const writeSettings=(projects,frame='nested')=>JSON.stringify({version:7,frame,projects},null,2);
