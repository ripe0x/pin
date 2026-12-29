import {rng,MAX_ID} from './render.mjs?v=7';
import {initial} from './data.mjs?v=7';

export const gridProject=()=>[{...initial()[0],title:'EchoEcho Echo EchoEchoEcho EchoEcho Echo',artist:'luca.eth',pages:{palette:'Silver'},seed:'0xa66d410a',ids:['41']}];
// Fixed projects give a repeatable comparison across the nine Homepage palettes.
// With the exception of the original Silver example the seed selects the palette.
export function homepageProjects(){
 const base=initial()[0];
 const rows=[
  ['Intervals','ripe',17,'0x12347875'],
  ['A Short History of Everything That Never Happened','northwindow',1082,'0x123cace2'],
  ['I','the department of light',3,'0x12345c90'],
  null,
  ['The Shape of Water','mk',88,'0x12350506'],
  ['32° North','Inés & Lou',120,'0x1235448f'],
  ['Air','a studio for small things',1,'0x12345898'],
  ['Still Life No. 4','A. Ito',23,'0x123483e2'],
  ['The View From the Last Seat on the Train Home','jules.eth',4562,'0x12577dc2'],
  ['Soft Index','luca studio',213,'0x1235fbf4'],
  ['A Map of the Room Before the Furniture Arrived','Studio for the Study of Everyday Objects',8,'0x12346648'],
  ['404','signal_loss',404,'0x1237736f'],
  ['Afterimage','extraordinarymachines',99999,'0x1536e627'],
  ['L’été à São Paulo','Zoë',67,'0x1234daff'],
  ['The Light That Slipped Through the Blinds and Landed on the Kitchen Floor','a. line',5,'0x12346067'],
  ['NO SIGNAL','000',216,'0x12360144'],
  ['Untitled (Reflection)','Margaret Liu & Francesca D’Amico',621,'0x12391fcf'],
  ['O','a',7,'0x123464fd']
 ];
 return rows.map(row=>{
  if(!row)return gridProject()[0];
  const [title,artist,id,seed]=row;
  return {...base,title,artist,seed,ids:[String(id)]}
 })
}
export const accents={Navy:'#000080',Blue:'#0000ee',Maroon:'#800000',Teal:'#008080',Purple:'#551a8b',Red:'#ee0000',Black:'#000000',Yellow:'#ffff00'};
export function gridIDs(id){
 const start=BigInt(id)>MAX_ID-8n?MAX_ID-8n:BigInt(id);
 return Array.from({length:9},(_,i)=>String(start+BigInt(i)))
}
// Each nine successive IDs sample the full range of densities. The seed determines
// where the cycle starts. The full ID controls the divisions within each edge.
const recipes=[
 [9,7,'equal','center'],
 [3,3,'equal','opposite'],
 [23,17,'equal','free'],
 [6,5,'steps','opposite'],
 [15,4,'pulse','aligned'],
 [5,14,'equal','free'],
 [6,4,'split','aligned'],
 [13,10,'steps','opposite'],
 [10,8,'split','free']
];
export function gridParams(seed,id,opts={}){
 const phase=Math.floor(rng(seed+'/edge')()*9);
 const index=(phase+Number(BigInt(id)%9n))%9;
 const [x,y,rhythm,order]=recipes[index];
 const random=rng(seed+'/grid/'+id);
 const int=n=>Math.floor(random()*n);
 const pick=values=>values[int(values.length)];
 const count=(n,cap)=>Math.min(cap,Math.max(3,n+int(n>10?6:3)-1));
 const [autoX,autoY]=index===0?[[7,5],[x,y],[11,9],[13,9],[15,11]][Math.floor(rng(seed+'/grid/ref/'+id)()*5)]:[count(x,28),count(y,21)];
 const across=Number.isInteger(opts.across)&&opts.across>=3&&opts.across<=28?opts.across:autoX;
 const down=Number.isInteger(opts.down)&&opts.down>=3&&opts.down<=21?opts.down:autoY;
 const widths=['equal','steps','pulse','split'].includes(opts.widths)?opts.widths:rhythm;
 const placement=['aligned','opposite','free','center'].includes(opts.placement)?opts.placement:order;
 const colors=Object.values(accents);
 const colorIndex=(Number(BigInt(id)%BigInt(colors.length))*3+Math.floor(rng(seed+'/hue')()*colors.length))%colors.length;
 const accent=opts.accent==='vary'?colors[colorIndex]:Object.hasOwn(accents,opts.accent)?accents[opts.accent]:accents.Navy;
 function pair(n){
  const cursor=int(n),flip=int(2),series=Array.from({length:n},(_,i)=>{
   const k=flip?i:n-1-i;
   if(widths==='steps')return 1+4*k/(n-1);
   if(widths==='pulse')return k%2===0?3.5:1;
   if(widths==='split')return pick([1,1,1,2,3,5]);
   return 1
  });
  const sum=series.reduce((a,b)=>a+b,0);
  const weights=series.map(v=>Math.round(100000*(.42/n+.58*v/sum))/1000);
  const first=placement==='center'?Math.floor(n/2):cursor;
  const second=placement==='free'?(first+1+int(n-1))%n:placement==='opposite'?n-1-first:first;
  return [{weights,active:first},{weights:placement==='opposite'?[...weights].reverse():weights,active:second}]
 }
 const [top,bottom]=pair(across),[left,right]=pair(down);
 return {across,down,placement,widths,accent,top,bottom,left,right}
}

// Two examples per composition. Preserve the seeds and IDs of the earlier
// gallery wherever possible so the frames can be compared directly.
export function typeProjects(){
 const bases=homepageProjects();
 const examples=[
  [2,'I','a'],
  [0,'A Short History of Everything That Never Happened','Margaret Liu & Francesca D’Amico'],
  [6,'Soft Focus','luca.eth'],
  [5,'32° North','Inés & Lou'],
  [8,'A Study in Blue','Elena Marqués'],
  [4,'The Light That Slipped Through the Blinds and Landed on the Kitchen Floor','Studio for the Study of Everyday Objects'],
  [3,'Intervals','ripe'],
  [7,'The Shape of an Absence','northwindow'],
  [1,'Everything I Remember About the House Before We Moved','mk'],
  [14,'Air','the department of light'],
  [9,'Still Life No. 4','A. Ito'],
  [12,'The View From the Last Seat on the Train Home','jules.eth'],
  [16,'Untitled (Reflection)','extraordinarymachines'],
  [13,'L’été à São Paulo','Zoë'],
  [15,'A Map of the Room Before the Furniture Arrived','a. line'],
  [11,'404','signal_loss'],
  [17,'The First Day of the Last Summer','Clara Yu & Milo Hart'],
  [0,'A List of Every Window I Could See From the Kitchen Table on the Morning We Left the Apartment for the Last Time','The Office for Ordinary Observations','26']
 ];
 return examples.map(([i,title,artist,id])=>({...bases[i],title,artist,ids:[id||bases[i].ids[0]]}))
}
