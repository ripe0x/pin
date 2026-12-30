// Design preview of the uncolored nested table study. The preview seed is fixed.
// This module does not predict a deployed token URI or fetch any external media.
function rng(s){
 let a=2166136261;
 for(const c of String(s))a=Math.imul(a^c.codePointAt(0),16777619);
 return ()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296}
}

const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Width estimates in thousandths of an em, rounded from the local
// Times-compatible Liberation Serif Bold advances. No font file or script
// is embedded in an edition. Browser line balancing handles the final breaks.
const advances=new Map();
for(const [w,letters] of [
 [250,' ,.'],[278,"'/\\il"],[333,'!()-:;[]`fjt’‘'],[389,'Is'],[444,'cerz'],
 [500,'#$*0123456789?J_agovxy'],[556,'Sbdhknpqu"'],[611,'FP'],[667,'BELTZ“”'],
 [722,'ACDNRUVXYw'],[778,'GHKOQ'],[833,'&m'],[944,'M@'],[1000,'%W…']
])for(const c of letters)advances.set(c,w);

function runs(text){
 const words=[];
 let width=0;
 for(const c of text.normalize('NFD')){
  if(/\p{M}/u.test(c))continue;
  if(/\s/u.test(c)){
   if(width)words.push(width);
   width=0
  }else if(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c)){
   if(width)words.push(width);
   words.push(1000);width=0
  }else width+=advances.get(c)??(c.codePointAt(0)<256?700:1000)
 }
 if(width)words.push(width);
 return words
}

function titleSize(text,width,height){
 const words=runs(text);
 // Reserve breathing room above and below the title. Prefer whole words,
 // but let very long single strings wrap rather than becoming illegible.
 const widest=Math.max(...words,1);
 const max=Math.max(19,Math.min(55,Math.floor(width*1000/widest)));
 for(let size=max;size>=8;size--){
  const limit=width*1000/size;
  let used=0,lines=1;
  for(const word of words){
   if(used&&used+250+word>limit){lines++;used=0}
   if(word>limit){
    const count=Math.ceil(word/(limit-1000));
    lines+=count-1;used=limit
   }else used+=word+(used?250:0)
  }
  if(lines*size*1.02<=height*.76)return size
 }
 return 8
}



const studies=['Joints','Stacks','Inlay','Partitions','Fold','Courts','Steps','Pinwheel','Registers'];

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
function nestedFrame(seed,id,options={}){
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
 return {name,join,density:levels[d],edges,borderCells:cells.length,filled:cells.filter(c=>c.ink).length,accent:'#000080'}
}

// Portable, static comparison for the silver studies. Geometry comes from
// the same integer cell partitions as HTML. No DOM, foreignObject or scripts.



const italic=new Map();
for(const [w,letters] of [
 [250,' ,.'],[333,'!()-:;I’‘'],[420,'"'],[500,'#$*0123456789?S_abdghnopqu'],
 [833,'%MW'],[778,'&'],[214,"'"],[675,'+<=>'],[278,'/\\fijlt'],[920,'@'],
 [611,'ABEFPRVX'],[667,'CKNw'],[722,'DGHOQUm'],[444,'Jcekvxy'],[556,'LTYZ'],[389,'[]rsz']
])for(const c of letters)italic.set(c,w);

// Use one row per line of text. Unlike a browser, the image viewer is
// never asked to fit or wrap a title. Units are thousandths of an em.
function wrap(text,width,size,widths,balance){
 const budget=Math.floor(width*1000/size);
 const words=[];
 let part='',used=0;
 function flush(){
  if(part)words.push({part,used});
  part='';used=0
 }
 for(const c of text){
  if(/\s/u.test(c)){flush();continue}
  const w=widths.get(c.normalize('NFD')[0])??(/\p{M}/u.test(c)?0:1000);
  if(used+w>budget)flush();
  used+=w;part+=c
 }
 flush();
 function lines(limit){
  const result=[];
  let row='',total=0;
  for(const word of words){
   if(row&&total+250+word.used>limit){result.push(row);row='';total=0}
   if(row){row+=' ';total+=250}
   row+=word.part;total+=word.used
  }
  return [...result,row]
 }
 const full=lines(budget);
 if(!balance||full.length===1||full.length>6)return full;
 // Keep the line count, then find the shortest maximum line.
 let lo=Math.max(...words.map(w=>w.used)),hi=budget;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(lines(mid).length>full.length)lo=mid+1;
  else hi=mid
 }
 return lines(hi)
}

function renderSilverSVG({frame,typography,bg,fg}){
 const {title,artist,id,size,credit,digits}=typography;
 const {join,edges}=frame;
 const [north,east,south,west]=edges;
 const paths=new Map(),fills=[];
 let highlights='',shadows='';
 const round=Math.round;
 function bevel([x,y,r,b],weight=1,raised=false){
  const l=x+weight,t=y+weight,h=r-weight,v=b-weight;
  if(raised){
   // A cut through both corners is what gives a thick table its bevel.
   highlights+='M'+x+' '+b+'V'+y+'H'+r+'l-'+weight+' '+weight+'H'+l+'V'+v+'Z';
   shadows+='M'+r+' '+y+'V'+b+'H'+x+'l'+weight+'-'+weight+'H'+h+'V'+t+'Z'
  }else{
   // Double coordinates put one-pixel strokes on half-pixel centers.
   const X=2*x+1,Y=2*y+1,R=2*r-1,B=2*b-1;
   paths.set('#111',(paths.get('#111')||'')+'M'+X+' '+B+'V'+Y+'H'+R);
   paths.set('#fff',(paths.get('#fff')||'')+'M'+R+' '+Y+'V'+B+'H'+X)
  }
  return [l,t,h,v]
 }
 function panel({cells,length,depth,insets=[],lip=2},vertical,rect){
  const [l,t,r,b]=bevel(bevel(rect),lip,true);
  const gap=depth>2||length>18?1:2;
  const cols=vertical?depth:length,rows=vertical?length:depth;
  const X=i=>l+round(i*(r-l-gap)/cols),Y=i=>t+round(i*(b-t-gap)/rows);
  for(let i=0;i<cells.length;i++){
   const sub=insets.find(p=>p.first===i);
   const {x,y,w,h,ink}=sub||cells[i];
   const [a,c,u,v]=vertical?[y,x,h,w]:[x,y,w,h];
   const box=[X(a)+gap,Y(c)+gap,X(a+u),Y(c+v)];
   if(sub){
    const inner=cells.slice(sub.first,sub.last).map(s=>({...s,x:s.x-x,y:s.y-y}));
    panel({cells:inner,length:w,depth:h,lip:sub.lip},vertical,box);
    i=sub.last-1
   }else{
    if(ink)fills.push('M'+box[0]+' '+box[1]+'H'+box[2]+'V'+box[3]+'H'+box[0]+'Z');
    bevel(box)
   }
  }
 }
 bevel([0,0,400,520],6,true);
 const left=14+round(372*west.thickness/100),right=386-round(372*east.thickness/100);
 const top=14+round(492*north.thickness/100),bottom=506-round(492*south.thickness/100);
 const nw=join==='caps'||join==='right',ne=join==='caps'||join==='left';
 panel(north,false,[nw?10:left,10,ne?390:right,top-4]);
 panel(east,true,[right+4,ne?top:10,390,nw?bottom:510]);
 panel(south,false,[ne?10:left,bottom+4,nw?390:right,510]);
 panel(west,true,[10,nw?top:10,left-4,ne?bottom:510]);

 const [a,c,u,v]=bevel(bevel([left,top,right,bottom]),3,true);
 const x=a+3,y=c+3,r=u-3,b=v-3,split=x+round((r-x-3)*.72);
 const artistLines=wrap(artist,split-x-10,credit,italic,false);
 const ids=('#'+id).match(new RegExp('.{1,'+Math.max(1,Math.floor((r-split-5)*100/(digits*61)))+'}','gu'));
 const foot=b-Math.max(round((b-y-3)*.15),round(credit*1.15*artistLines.length)+10,round(digits*1.2*ids.length)+4);
 bevel([x,y,r,foot-3]);bevel([x,foot,split,b]);bevel([split+3,foot,r,b]);
 const titleLines=wrap(title,r-x-16,size,advances,true);
 function block(lines,fontSize,mx,my,style,leading){
  return '<g font-size="'+fontSize+'" '+style+'>'+lines.map((s,i)=>{
   const baseline=round(my+fontSize*((i-(lines.length-1)/2)*leading+.33));
   return '<text x="'+round(mx)+'" y="'+baseline+'">'+escapeHTML(s)+'</text>'
  }).join('')+'</g>'
 }
 const strokes=Array.from(paths,([color,d])=>'<path stroke="'+color+'" d="'+d+'"/>').join('');
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 520" width="1200" height="1560">'+
  '<rect width="400" height="520" fill="'+bg+'"/>'+(fills.length?'<path fill="'+fg+'" d="'+fills.join('')+'"/>':'')+
  '<path fill="#fff" d="'+highlights+'"/><path fill="#111" d="'+shadows+'"/>'+
  '<g transform="scale(.5)" stroke-width="2" fill="none" stroke-linecap="square">'+strokes+'</g>'+
  '<g fill="'+fg+'" text-anchor="middle" font-family="Times New Roman,Liberation Serif,Times,serif">'+
  block(titleLines,size,(x+r)/2,(y+foot-3)/2,'font-weight="bold"',1.02)+
  block(artistLines,credit,(x+split)/2,(foot+b)/2,'font-style="italic"',1.15)+
  block(ids,digits,(r+split+3)/2,(foot+b)/2,'font-family="monospace" font-weight="bold"',1.2)+'</g></svg>'
}

function measure(s){
 return Array.from(s).reduce((n,c)=>n+(/[\sijlI!.,:;'|]/.test(c)?.3:/[mwMW@%]/.test(c)?.91:/[a-z0-9]/.test(c)?.5:c.codePointAt(0)>255?1:.68),0)
}
function fit(s,width,cap,lines){
 const widest=Math.max(...s.split(/\s+/).map(measure),1);
 return Math.max(8,Math.min(cap,Math.floor(width/Math.max(Math.min(widest,16),measure(s)/lines))))
}

/** @param {string} title @param {string} artist @param {string} id */
export function tokenPreview(title, artist, id) {
 const frame = nestedFrame("0x12347875", id)
 const [north,east,south,west]=frame.edges;
   const left=west?.thickness||0,right=east?.thickness||0;
   const available=3.7*(100-left-right)-27;
   const credit=fit(artist,available*.67,23,2);
   const idWidth=available*.26, idLength=id.length+1;
   const lines=Math.max(1,Math.ceil(idLength/Math.floor(idWidth/5.3)));
   const digits=Math.max(8,Math.min(18,Math.floor(idWidth/(.62*Math.ceil(idLength/lines)))));
   // Work in the 400 by 520 master. Subtract outer table borders,
   // spacing, the inset cell and the larger of the two credit heights.
   const bodyHeight=4.92*(100-(north?.thickness||0)-(south?.thickness||0))-18;
   const footerHeight=Math.max(.15*bodyHeight,lines*digits*1.2+4,Math.min(2,1+Math.floor(measure(artist)*credit/(available*.67)))*credit*1.17+10);
   const size=titleSize(title,available-10,bodyHeight-footerHeight-16);
   const typography={title,artist,id,size,credit,digits};

 return renderSilverSVG({frame,typography,bg:"#c0c0c0",fg:"#000080"})
}
