import {nestedFrame} from './nested.mjs?v=14';
import {rng} from './render.mjs?v=7';

export const motifs=['Corners','Cascade','Circuit','Spans','Checks','Stripes','Bricks','Windows','Offset'];

// An edge is a little table. Draw along its long axis, then turn the cells
// into rows for a vertical edge. All spans are in native table units.
function strip(length,depth,thickness){
 const cells=[];
 function put(x,y,w,h,ink){cells.push({x,y,w,h,ink:Boolean(ink)})}
 function grid(paint){
  for(let y=0;y<depth;y++)for(let x=0;x<length;x++)put(x,y,1,1,paint(x,y))
 }
 return {length,depth,thickness,cells,put,grid}
}
function reflect(edge,along,across){
 const {length,depth,thickness,cells}=edge;
 const other=strip(length,depth,thickness);
 for(const {x,y,w,h,ink} of cells)other.put(along?length-x-w:x,across?depth-y-h:y,w,h,ink);
 return other
}
export function silverFrame(seed,id,options={}){
 if(options.nested&&!motifs.includes(options.motif)&&options.motif!=='previous')return nestedFrame(seed,id,options);
 const phase=Math.floor(rng(seed+'/edge')()*9);
 const name=motifs.includes(options.motif)?options.motif:motifs[(phase+Number(BigInt(id)%9n))%9];
 const rand=rng(seed+'/silver/'+id+'/'+name);
 const int=n=>Math.floor(rand()*n),pick=a=>a[int(a.length)],bit=()=>int(2)===1;
 const base=int(3),variant=rng(seed+'/variant/'+id)();
 const d=['low','medium','high'].includes(options.density)?['low','medium','high'].indexOf(options.density):base;
 const flip=bit(),side=bit();
 // North and south span the frame. East and west run between them.
 const edges=[null,null,null,null];
 const pair=(i,a,b)=>{edges[i]=a;edges[i+2]=b};
 const same=(i,a,rev=true,cross=true)=>pair(i,a,reflect(a,rev,cross));
 const glint=(n,t,lit=[])=>{
  const a=strip(n,1,t);a.grid(x=>lit.includes(x));return a
 };
 switch(name){
 case 'Corners':{
  // Small divided corners separated by unbroken rails.
  const k=3+d,n=2*k+10+int(5),a=strip(n,k,14+2*d);
  const both=bit()&&variant>.3;
  for(let y=0;y<k;y++){
   for(let x=0;x<k;x++)a.put(x,y,1,1,x<=k-1-y&&(x+y)%2===0||x+y===k-1);
   a.put(k,y,n-2*k,1,false);
   if(both)for(let x=0;x<k;x++)a.put(n-1-x,y,1,1,x===y||x+y===k-1);
   else if(y===0)a.put(n-k,0,k,k,false)
  }
  same(0,reflect(a,flip,false),true,false);
  const rail=glint(3+2*d,6+d);
  same(1,rail);
  break
 }
 case 'Cascade':{
  // Grow a connected silhouette from the outside, leaving silver above it.
  const n=10+4*d+int(3),k=4+d,t=15+2*d,a=strip(n,k,t);
  const period=2*(k-1),shift=int(period);
  const heights=Array.from({length:n},(_,x)=>Math.abs((x+shift)%period-k+1));
  a.grid((x,y)=>y<heights[x]);
  same(+side,a,flip,true);
  break
 }
 case 'Circuit':{
  // Step a narrow path between lanes, then turn it on the opposite edge.
  const k=3+int(2),n=13+4*d+int(4),span=2+int(3);
  const path=(n,t)=>{
   const a=strip(n,k,t);
   let lane=flip?0:k-1,dir=flip?1:-1;
   for(let x=0;x<n;x++){
    const prev=lane;
    if(x%span===span-1&&x<n-1){lane+=dir;if(lane===0||lane===k-1)dir*=-1}
    for(let y=0;y<k;y++)a.put(x,y,1,1,y===prev||y===lane)
   }
   return a
  };
  const t=3*k+5-d;
  same(0,path(n,t),true,true);
  same(1,path(n+2,t+2),true,true);
  break
 }
 case 'Spans':{
  // Subdivide whole modules, leaving room for wide flat panes of either tone.
  const build=(n,k,t)=>{
   const a=strip(n,k,t);
   let i=0;
   for(let x=0;x<n;i++){
    const w=Math.min(n-x,pick([1,2,3,4]));
    const split=i%3!==0&&w>1?1+int(k-1):k;
    a.put(x,0,w,split,i%4===0||i%5===2);
    if(split<k){
     if(bit())a.put(x,split,w,k-split,i%4===1);
     else for(let j=0;j<w;j++)a.put(x+j,split,1,k-split,j===w-1&&i%2===0)
    }
    x+=w
   }
   return a
  };
  const n=13+6*d;
  pair(0,build(n,3,11+int(6)),reflect(build(n+3,3,10+int(5)),true,true));
  const deep=build(n+2,4,15+int(5)),thin=glint(4+d,6,[1,2+d]);
  pair(1,flip?thin:deep,flip?deep:thin);
  break
 }
 case 'Checks':{
  const n=11+d*6+int(3),k=2+int(2);
  const a=strip(n,k,(side?13:11)+3*(k-2)-d*2);
  a.grid((x,y)=>(x+y)%2===+flip);
  if(variant>.68){
   const ring=(n,t)=>{
    const e=strip(n,2,t);e.grid((x,y)=>(x+y)%2===+flip);return e
   };
   same(0,ring(n+4,10-d),false,true);
   same(1,ring(n+5,12-d),false,true)
  }else{
   same(+side,a,true,true);
   if(bit())same(+!side,glint(3+d*2,5));
  }
  break
 }
 case 'Stripes':{
  // Groups of pinstripes with a small number of much longer rests.
  const a=strip(21+d*10,1,9+int(6));
  for(let x=0,i=0;x<a.length;i++){
   const w=Math.min(a.length-x,i%6===0?5+int(3):1+int(2));
   a.put(x,0,w,1,i%2===1);
   x+=w
  }
  const b=reflect(a,true,false);b.thickness=5+int(3);
  if(variant<.31){
   edges[side?0:1]=a
  }else{
   pair(+side,flip?b:a,flip?a:b);
   if(bit())edges[+!side+2*int(2)]=glint(2,5)
  }
  break
 }
 case 'Bricks':{
  const n=4+2*d+int(2),k=4+int(2),a=strip(n*2,k,17+int(3));
  const start=int(n),spacing=3+int(2);
  for(let y=0;y<k;y++){
   for(let x=0;x<n*2;){
    const w=x===0&&y%2===1||x===2*n-1?1:2;
    a.put(x,y,w,1,(Math.floor(x/2)+Math.floor(y/2)+start)%spacing===0);
    x+=w
   }
  }
  const b=glint(n,6,[start,(start+2)%n]);
  pair(+side,flip?a:b,flip?b:a);
  if(bit())same(+!side,glint(n-1,7));
  break
 }
 case 'Windows':{
  // A repeated small window with a shared shape. Pause between windows
  // with a single spanning cell, or let one window invert.
  const count=2+d,k=3+int(2),n=k*count+2*(count-1);
  const a=strip(n,k,16-d*2+int(3)),focus=int(count);
  const glyph=pick([(x,y)=>x===y||x+y===k-1,(x,y)=>x*y===0||x===k-1||y===k-1,(x,y)=>x===y,(x,y)=>x===0||y===k-1]);
  for(let i=0;i<count;i++){
   const px=i*(k+2);
   for(let y=0;y<k;y++)for(let x=0;x<k;x++)a.put(px+x,y,1,1,glyph(x,y)!==(i===focus));
   if(i<count-1)a.put(px+k,0,2,k,false)
  }
  if(variant>.72){
   edges[+side+2*int(2)]=a;
   edges[+!side+2*int(2)]=glint(count+1,6,[0,count]);
  }else{
   same(+side,a,flip,true);
   if(bit())same(+!side,glint(count+1,6))
  }
  break
 }
 case 'Offset':{
  // Let one pair of large navy blocks slip past one another.
  const n=9+5*d,first=2+int(3),a=strip(n,1,10+int(7));
  a.put(0,0,first,1,false);
  a.put(first,0,3+d,1,true);
  for(let x=first+3+d;x<n;x++)a.put(x,0,1,1,false);
  same(+side,reflect(a,flip,false));
  const b=glint(2+d,5+d,[0]);
  if(variant<.5){
   edges[+side+2]=null;
   edges[+!side+2]=b
  }else if(bit())same(+!side,b);else edges[+!side+2*int(2)]=b;
  break
 }
 }
 // Apply ink after all structural choices so the toggle never rerolls a frame.
 const cells=edges.flatMap(edge=>edge?.cells||[]);
 if(options.colored===false)for(const cell of cells)cell.ink=false;
 return {name,density:['low','medium','high'][d],edges,borderCells:cells.length,filled:cells.filter(c=>c.ink).length,accent:'#000080'}
}

export function edgeTable(edge,vertical,tbl,td){
 const {length,depth,cells,insets=[]}=edge;
 const [cols,rows]=vertical?[depth,length]:[length,depth];
 const lines=Array.from({length:rows},()=>[]);
 for(let i=0;i<cells.length;i++){
  const inset=insets.find(g=>g.first===i);
  const {x,y,w,h,ink}=inset||cells[i];
  let contents='';
  if(inset){
   const inner=cells.slice(inset.first,inset.last).map(c=>({...c,x:c.x-x,y:c.y-y}));
   contents=edgeTable({length:w,depth:h,cells:inner,lip:inset.lip},vertical,tbl,td);
   i=inset.last-1
  }
  const [col,r,cs,rs]=vertical?[y,x,h,w]:[x,y,w,h];
  const span=[cs>1?'colspan="'+cs+'"':'',rs>1?'rowspan="'+rs+'"':''].filter(Boolean).join(' ');
  lines[r].push([col,td(contents,span,ink?'n':'')])
 }
 const body=lines.map(line=>'<tr height="'+ +(100/rows).toFixed(3)+'%">'+line.sort((a,b)=>a[0]-b[0]).map(c=>c[1]).join('')+'</tr>').join('');
 return tbl(body,edge.lip||2,depth>2||length>18?1:2,'p',Array(cols).fill(+(100/cols).toFixed(3)))
}
