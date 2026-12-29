import {rng} from './render.mjs?v=7';

export const studies=['Joints','Stacks','Inlay','Partitions','Fold','Courts','Steps','Pinwheel','Registers'];

// A score for each edge, read clockwise, with the outer lip at y=0.
// Every operation partitions a rectangle into non-overlapping integer spans.
// The final HTML has a single inset seam even where three cuts meet.
function panel(length,depth,thickness,side){
 const cells=[],insets=[];
 const box=[0,0,length,depth];
 function pane([x,y,w,h]){
  cells.push({x,y,w,h,ink:false})
 }
 function sections(b,axis,weights){
  const total=weights.reduce((a,b)=>a+b),size=b[axis+2];
  let offset=0,done=0;
  return weights.map((weight,i)=>{
   done+=weight;
   const end=Math.min(size-weights.length+i+1,Math.max(offset+1,Math.round(size*done/total)));
   const part=b.slice();
   part[axis]+=offset;part[axis+2]=end-offset;offset=end;
   return part
  })
 }
 const x=(b,...weights)=>sections(b,0,weights);
 const y=(b,...weights)=>sections(b,1,weights);
 const tiles=(b,cols=1,rows=1)=>{
  for(const r of y(b,...Array(Math.min(b[3],rows)).fill(1)))
   x(r,...Array(Math.min(b[2],cols)).fill(1)).forEach(pane)
 };
 // Distinguish a collection of small cuts with one shared bevel.
 function sink([x,y,w,h],draw,lip=2){
  const first=cells.length;
  draw();
  if(cells.length>first+1)insets.push({x,y,w,h,first,last:cells.length,lip})
 }
 function finish(reverse,invert){
  for(const c of [...cells,...insets]){
   if(reverse!== (side>=2))c.x=length-c.w-c.x;
   if(invert!== (side===1||side===2))c.y=depth-c.h-c.y
  }
  return {length,depth,thickness,cells,insets}
 }
 return {box,pane,x,y,tiles,sink,finish}
}
export function nestedFrame(seed,id,options={}){
 // A cycle covers every study for any run of nine adjacent token IDs.
 const phase=Math.floor(rng(seed+'/edge')()*9);
 const name=studies.includes(options.motif)?options.motif:studies[(phase+Number(BigInt(id)%9n))%9];
 const key=seed+'/nested/'+id+'/'+name;
 const r=rng(key),int=n=>Math.floor(r()*n),pick=a=>a[int(a.length)],bit=()=>int(2)===1;
 const levels=['low','medium','high'],base=int(3),d=levels.includes(options.density)?levels.indexOf(options.density):base;
 const start=int(4),flip=bit(),reverse=bit(),offset=int(3);
 const form=rng(seed+'/compose/'+id),variant=Math.floor(form()*4),balance=Math.floor(form()*4);
 const spin=flip?'left':'right';
 const join=({
  Partitions:pick(['caps','sides',spin]),Fold:spin,Courts:'caps',Pinwheel:spin,
  Joints:bit()?'caps':'sides',Stacks:bit()?'sides':'caps',Steps:spin,
  Registers:bit()?'caps':'sides',Inlay:spin
 })[name];
 // For each side choose depth and relative band thickness, independently of
 // the number of cuts. Taper the frame while keeping a generous title area.
 const sizes={
  Partitions:[[6,19],[3,10],[4,13],[5,16]],
  Fold:[[5,16],[5,16],[3,10],[3,10]],
  Courts:[[7,21],[3,10],[7,21],[3,10]],
  Pinwheel:[[5,16],[5,16],[5,16],[5,16]],
  Joints:[[6,17],[4,12],[6,17],[4,12]],
  Stacks:[[4,13],[6,19],[4,13],[6,19]],
  Steps:[[6,18],[4,13],[6,18],[4,13]],
  Registers:[[3,10],[7,21],[3,10],[4,12]],
  Inlay:[[6,19],[3,10],[5,15],[3,10]]
 }[name];
 const edges=[];
 for(let i=0;i<4;i++){
  const index=(i+start)%4;
  const [k,t]=sizes[index];
  const narrow=i%2===1?join==='caps':join==='sides';
  const length=(narrow?20:24)+2*d;
  const tilt=[[2,-2,1,-3],[0,0,0,0],[4,1,-4,-1],[-3,4,-2,0]][balance][index];
  const thickness=Math.max(7,Math.min(24,t+(i%2===1?1:-1)+int(3)-1+tilt));
  const {box,pane,x,y,tiles,sink,finish}=panel(length,k,thickness,i);
  let rev=reverse,inv=false;
  const random=rng(key+'/'+i),roll=n=>Math.floor(random()*n),coin=()=>roll(2)===1;
  // Two related cuts recur inside larger panels.
  function split(b,n=2){
   if(b[3]<2){tiles(b,n);return}
   const [a,c]=y(b,coin()?1:2,1);
   if(coin()){pane(a);tiles(c,n)}else{tiles(a,n);pane(c)}
  }
  function inset(b,level){
   if(b[2]<3||b[3]<3){split(b,level+2);return}
   const [a,m,c]=y(b,1,b[3]-2,1);
   const [l,core,h]=x(m,1,m[2]-2,1);
   pane(a);pane(l);pane(h);pane(c);
   if(level>1&&core[2]>=5&&core[3]>=3)inset(core,level-2);
   else if(level&&core[2]>=3)tiles(core,level+1);else pane(core)
  }
  function divide(b,steps,along){
   if(steps<1||b[2]*b[3]<=2){pane(b);return}
   if(b[along?2:3]<2)along=!along;
   const cut=along?x:y;
   const [a,c]=cut(b,1+roll(3),1+roll(3));
   const small=a[2]*a[3]<c[2]*c[3]?a:c;
   const large=small===a?c:a;
   if(steps>2&&coin())divide(small,steps-2,!along);
   else pane(small);
   divide(large,steps-1,!along)
  }
  switch(name){
  case 'Partitions':{
   // Each module starts at full depth. Keep one whole, quarter another,
   // and keep cutting only the larger half of a third.
   const parts=x(box,5+roll(4),3+roll(3),6+roll(4),2+roll(2),5+roll(3));
   const pos=roll(5);
   parts.forEach((b,j)=>{
    switch((j+pos)%5){
    case 0:pane(b);break;
    case 1:split(b,2+d);break;
    case 2:divide(b,3+d*2,false);break;
    case 3:tiles(b,1+roll(2),1+roll(2));break;
    case 4:divide(b,2+d,true);break;
    }
   });
   rev=coin();inv=coin();break
  }
  case 'Fold':{
   // The same compression continues on the far side of a shared corner.
   const tight=index===0||index===1;
   const parts=x(box,7+offset+variant*2,5+roll(4),4,3,2,1+d);
   pane(parts[0]);
   tiles(parts[1],1,2);
   split(parts[2],2);
   if(tight){
    tiles(parts[3],2,2+d);
    tiles(parts[4],1+d,k);
    tiles(parts[5],1+d,1)
   }else{
    pane(parts[3]);tiles(parts[4],1,2+d);tiles(parts[5],2,1)
   }
   rev=index%2===1;
   inv=flip;break
  }
  case 'Courts':{
   // Larger rooms enclose a smaller court. The ends are intentionally plain.
   const parts=x(box,3+offset,8+variant*2+roll(3),2,6+roll(3),3);
   pane(parts[0]);
   if(k>=5)sink(parts[1],()=>inset(parts[1],d),3);
   else inset(parts[1],d);
   tiles(parts[2],1,2+d);
   if(k>=5&&variant!==1)inset(parts[3],d+1);else split(parts[3],d+2);
   tiles(parts[4],1+d,1);
   rev=i%2===0?flip:reverse;break
  }
  case 'Pinwheel':{
   // Non-slicing five-cell joints. None of the four long seams runs through.
   const weights=[[8,2,6,5,3],[10,4,4,3,6],[5,3,11,4,1],[5,4,3,9,2]][variant];
   const parts=x(box,...weights.map(n=>n+roll(3)));
   const spiral=(b,steps)=>{
    const [x0,y0,w,h]=b;
    if(w<3||h<3){split(b);return}
    const a=Math.max(1,Math.floor(w/4)),b1=Math.max(1,Math.floor(h/4));
    pane([x0,y0,w-a,b1]);pane([x0+w-a,y0,a,h-b1]);
    pane([x0+a,y0+h-b1,w-a,b1]);pane([x0,y0+b1,a,h-b1]);
    const core=[x0+a,y0+b1,w-2*a,h-2*b1];
    if(steps>0)spiral(core,steps-1);else pane(core)
   };
   if(variant===3&&index%2===1)divide(parts[0],2+d,false);
   else spiral(parts[0],d>1?1:0);
   if(variant===1)split(parts[1],2+d);
   else tiles(parts[1],1,1+d);
   pane(parts[2]);
   if(variant===1||variant===2&&index%2===1)tiles(parts[3],1,d+2);
   else if(variant===3)sink(parts[3],()=>spiral(parts[3],d));
   else spiral(parts[3],d);
   tiles(parts[4],d+1,1);
   rev=flip;inv=reverse;break
  }
  case 'Joints':{
   // Concentrate the smallest joints near the corners and run long seams
   // between them. Opposite corners take turns carrying the detail.
   const [a,b,c]=x(box,5+roll(3),11+offset,4+roll(2));
   const [u,v]=y(a,2,1);
   if(variant>1)sink(u,()=>tiles(u,2+d,2+d));else tiles(u,2+d,2+d);
   tiles(v,1+d);
   const middle=y(b,1,k-2,1);
   pane(middle[0]);pane(middle[2]);
   if(d>0)split(middle[1],d+1);else pane(middle[1]);
   const [l,h]=x(c,1,3);tiles(l,1,2+d);divide(h,2+d,false);
   rev=index%2===0?flip:!flip;break
  }
  case 'Stacks':{
   // Stagger small cuts along one long shared seam like printer's cases.
   const [outer,middle,inner]=y(box,1,k-2,1);
   const p=x(outer,4,6+offset,1,6,4);
   p.forEach((b,j)=>tiles(b,j===1?3+d:1));
   const mid=x(middle,5+roll(4),2+roll(3),4+variant,3+offset,3);
   pane(mid[0]);tiles(mid[1],1,2+d);
   if(k>4&&variant===3)sink(mid[2],()=>divide(mid[2],3+d,false));
   else split(mid[2],2+d);
   tiles(mid[3],2+d,1);pane(mid[4]);
   x(inner,1,8+roll(6),2,3).forEach((b,j)=>tiles(b,j===3?2+d:1));
   rev=i%2===1?flip:reverse;inv=i%2===0;break
  }
  case 'Steps':{
   // Successive storeys gain width. Compress the leftover strips into short
   // vertical keys, staggered by one step from the previous strip.
   let gap=box;
   const count=k-1;
   for(let s=0;s<count;s++){
    const step=1+(s+variant)%3+roll(2);
    const [head,tail]=x(gap,step,gap[2]-step);
    if(d>0&&s%2===0)tiles(head,1,d+1);else pane(head);
    const [bar,next]=y(tail,1,tail[3]-1);
    if(d>0){
     const [rest,end]=x(bar,bar[2]-(2+d),2+d);
     pane(rest);tiles(end,1+d)
    }else pane(bar);
    gap=next
   }
   tiles(gap,1+d);rev=flip;inv=reverse;break
  }
  case 'Registers':{
   // One edge is an instrument of fine parallel cuts. The opposite one
   // answers with a broad panel and one smaller group of the same cuts.
   const [a,b,c,e,f]=x(box,6+roll(4),3+d,3+variant+roll(2),5+roll(2),3);
   if(k>4){
    const [s,blank]=y(a,1,3);tiles(s,3+d);pane(blank);
    tiles(b,3+d,1);split(c,2+d);tiles(e,1,k-2+d);pane(f)
   }else{
    pane(a);tiles(b,2+d);tiles(c,1,2+d);
    divide(e,2+d,false);pane(f)
   }
   rev=index%2===0?flip:!flip;inv=reverse;break
  }
  case 'Inlay':{
   // A field of small cells sunk into a single broad panel.
   const [a,b,c]=x(box,5+offset,13+roll(4),4+roll(2));
   split(a,2+d);
   const [s,m,e]=y(b,1,k-2,1);
   const [l,core,r]=x(m,1,m[2]-2,1);
   pane(s);pane(l);pane(r);pane(e);
   const [h,g]=x(core,3+roll(3),2);
   if(k>3){
    sink(h,()=>divide(h,3+d*2,false),3);
    sink(g,()=>tiles(g,2+d,1+d))
   }else{
    tiles(h,2+d);tiles(g,2+d,1+d)
   }
   if(variant===1)split(c,d+1);else pane(c);
   rev=coin();inv=index%2===1;break
  }
  }
  edges.push(finish(rev,inv))
 }
 const cells=edges.flatMap(e=>e.cells);
 if(options.colored===true){
  const ink=rng(key+'/ink');
  for(const edge of edges){
   const ranked=edge.cells.map(c=>[c,ink()*Math.sqrt(c.w*c.h)]).sort((a,b)=>a[1]-b[1]);
   for(const [cell] of ranked.slice(0,Math.max(1,Math.floor(ranked.length/5))))cell.ink=true
  }
 }
 return {name,join,density:levels[d],edges,borderCells:cells.length,filled:cells.filter(c=>c.ink).length,accent:'#000080'}
}
