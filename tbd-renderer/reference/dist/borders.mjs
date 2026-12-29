// Two inks including paper. Each family draws around exactly the same typeset space.
const {round,min,max,floor,ceil,sqrt,abs}=Math;
export const webStyles=['Table','Bitmap','Tile'];
export const motifs=[
 ['Cells','Inset','Rails','Corners','Rows','Windows','Rules','Grid','Columns'],
 ['Arch','Capsule','Step','Disk','Ticket','Fold','Facet','Round','Portal'],
 ['Check','Stars','Hatch','Cross','Diamond','Dots','Weave','Steps','Squares']
];
// An independent permutation gives each example project its own family of patterns.
const order=[7,3,1,5,6,2,4,0,8];
export const layerControl=['layers','Outlines',1,8,''];
export function motifIndex(p,id,rng,s){
 const choice=p.borders?.[s];
 if(Number.isInteger(choice))return choice;
 const r=rng(p.seed+'/edges/69'),base=order[floor(r()*9)];
 return choice==='token'?(base+Number(BigInt(id)%9n)*[1,2,4,5,7,8][floor(r()*6)])%9:base
}
function rect(x,y,w,h){
 return 'M'+x+' '+y+'h'+w+'v'+h+'H'+x+'Z'
}
const box=(x,y)=>rect(x,y,600-2*x,900-2*y);
const fill=d=>d?'<path d="'+d+'" fill-rule="evenodd"/>':'';
const point=(x,y)=>x+' '+y;
function table({i,x,y,bx,by,r,strength}){
 let d='',cells=0;
 const width=min(floor(min(bx,by)/4),2+round(3*strength));
 const t=max(2,width),gap=max(3,min(t+floor(3*r()),floor(min(bx,by)*.17)));
 // A heavy bottom and right edge gives the raised table and recessed cells their depth.
 const shadow=(i===0||i===1||i===5)?round(min(bx*.16,by*.16,2+t*(.45+1.3*r()))):0;
 const border=(l,a,w,h,k,bevel=0)=>{
  const b=min(k,max(1,floor((min(w,h)-1)/2)));
  const offset=max(0,min(abs(bevel),min(w,h)-2*b-2));
  const u=bevel<0?offset:0;
  d+=rect(l,a,w,h)+rect(l+b+u,a+b+u,w-2*b-offset,h-2*b-offset);
  cells++
 };
 const rim=(a,b,w,bevel=0)=>border(x+a,y+b,600-2*(x+a),900-2*(y+b),w,bevel);
 const depth=min(bx,by);
 const wide=600-2*x,tall=900-2*y;
 if(depth<30||i===1||i===6||i===7){
  const n=depth<23?1:depth<30?2:i===6?min(floor(depth/7),3+floor(6*r())):i===7?3+floor(3*r()):2;
  const pitch=floor(depth/n);
  for(let j=0;j<n;j++){
   const v=n===1?0:j/n;
   const a=round(v*bx),b=round(v*by);
   const k=n===1?max(2,round(depth*(.15+.6*strength))):i===6?min(t,round(pitch*.52)):i===7&&j%2===1?max(2,round(pitch*(.35+.45*strength))):t;
   rim(a,b,k,i===1?(j?-1:1)*max(0,min(shadow*2,pitch-k-3)):0)
  }
 }else{
  rim(0,0,t,shadow);
  const pad=t+gap+shadow;
  const N=2+floor(r()*6),M=round(N*tall/wide);
  const ox=x+pad,oy=y+pad,w=wide-pad*2,h=tall-pad*2;
  const inset=pad+gap+max(0,t+shadow-5);
  const cx=i===4?0:max(0,bx-inset),cy=i===8?0:max(0,by-inset);
  const carve=(l,a,W,H,n,m)=>{
   if(W<=0||H<=0)return;
   n=min(n,max(1,floor(W/(2*t+gap+shadow+4))));
   m=min(m,max(1,floor(H/(2*t+gap+shadow+4))));
   for(let row=0;row<m;row++)for(let col=0;col<n;col++){
    const dx=j=>round((W+gap)*j/n),dy=j=>round((H+gap)*j/m);
    border(l+dx(col),a+dy(row),dx(col+1)-dx(col)-gap,dy(row+1)-dy(row)-gap,t,-shadow)
   }
  };
  const side=i===2||i===5||i===8;
  const L=cx?cx+gap:0,T=cy?cy+gap:0;
  for(let j of [0,1]){
   carve(ox+(side?0:L),oy+j*(h-cy),w-(side?0:2*L),cy,i===3||i===2?1:N,1);
   carve(ox+j*(w-cx),oy+(side?T:0),cx,h-(side?2*T:0),1,i===3||i===2?1:M)
  }
  carve(ox+L,oy+T,w-2*L,h-2*T,1,1);
 }
 return {art:fill(d),count:cells}
}
// Draw a quarter of a low resolution silhouette. Repeat it by reflection. Each
// successive outline moves inward in both axes, so the pixel stairs stay nested.
function bitmap({x,y,bx,by,i,r,strength,plan,guards,texture,layers}){
 const depth=min(bx,by),rough=r();
 const auto=max(1,min(8,floor(depth/8),round(.8+sqrt(plan.strokes)*(.72+r()*.6))));
 const limit=min(8,floor(depth/5));
 const n=min(limit,layers??auto);
 const pitch=floor(depth/n);
 const px=max(2,min(13,round((.18+.52*strength)*pitch)));

 const wall=texture?depth:(n-1)*pitch+px;
 const maxX=300-x-wall,maxY=450-y-wall;
 const profile=[[.96,1.12],[1,1],[.72,.74],[1,1],[.55,.28],[.92,.92],[.72,.60],[.84,.42],[.86,.50]][i];
 const slope=i===0||i===3||i===7||i===1?1:(.72+.25*r());
 const steps=i===2?3+floor(rough*3):i===6?8+floor(rough*6):4+floor(rough*10);
 const active=[0,1,2,3].map(q=>i===0?q<2:i===5?q%2===0:true);
 const radius=(X,Y)=>[X*profile[0]*slope,(i===1?min(X,Y):Y)*profile[1]*slope];
 function corner(rx,ry){
  const out=[];
  let prev=ry;
  for(let step=1;step<=steps;step++){
   const t=(step-.5)/steps;
   const f=i===2||i===6?1-t:i===4?(t<.46?.94:.35):i===8?(t<.20?1:t<.6?.4:.15):1-sqrt(1-(1-t)**2);
   const cut=min(steps-1,round(f*steps));
   const b=step===steps?0:round(ry*cut/steps);
   if(b>=prev)continue;
   const a=out.length?round(rx*(step-1)/steps):0;
   out.push([a,prev],[a,b]);prev=b
  }
  return out
 }
 // Pixel rounding can pull a corner inward. Test the actual stairs against
 // the padded text rectangles, reducing the radius before committing a path.
 let corners;
 for(let scale=1;scale>=-.001;scale-=.05){
  corners=active.map(on=>{
   const [w,h]=radius(maxX,maxY);
   return on?corner(round(w*scale),round(h*scale)):[]
  });
  if(corners.every((pairs,q)=>pairs.every(([a,b])=>guards.every(g=>
    a<=maxX-g.w||b<=maxY-(q<2?g.up:g.down)))))break
 }
 function contour(pad){
  const u=x+pad,v=y+pad;
  return 'M'+corners.map((arr,q)=>{
   const pts=arr.length?arr:[[0,0]];
   const seq=q%2?pts.slice().reverse():pts;
   return seq.map(([a,b])=>point(q===1||q===2?600-u-a:u+a,q>1?900-v-b:v+b)).join(' ')
  }).join(' ')+'Z'
 }
 if(texture){
  const w=max(2,min(floor(depth/3),round(2+strength*4)));
  const band=min(depth,max(12,round((.35+strength*.52)*depth)));
  const begin=floor((depth-band)/2);
  const end=begin+band;
  const pat=texture(contour(begin)+contour(end));
  return {art:pat+fill(contour(begin)+contour(begin+w)+contour(end-w)+contour(end)),count:1}
 }
 let d='';
 const accent=rough>.55&&n>2;
 for(let j=0;j<n;j++){
  const weight=accent&&j%2?max(2,round(px*.45)):px;
  d+=contour(j*pitch)+contour(j*pitch+weight)
 }
 return {art:fill(d),count:n,limit}
}
// Small binary masks. Repeat the same tile at integer intervals on both axes.
const masks=[
 [240,240,240,240,15,15,15,15],
 [16,16,56,254,56,16,16,0],
 [3,6,12,24,48,96,192,129],
 [0,24,24,126,126,24,24,0],
 [24,36,66,129,129,66,36,24],
 [192,192,0,0,12,12,0,0],
 [204,204,51,51,204,204,51,51],
 [3,3,12,12,48,48,192,192],
 [0,126,66,66,66,66,126,0]
];
function tile(options){
 const {i,x,y,bx,by,r,strength,ink,stepped}=options;
 const depth=min(bx,by);
 const pitch=stepped?max(1,min(round(1.7+2*r()),floor(depth/10))):max(1,min(8,round((i===0?3:4)*(.5+r())*(.75+strength*.75)),floor(depth/12)));
 const size=8*pitch;
 let path='';
 for(const [row,bits] of masks[i].entries()){
  for(let j=0;j<8;j++){
   if(!(bits&(128>>j)))continue;
   const start=j;
   while(j<7&&(bits&(64>>j)))j++;
   path+=rect(start*pitch,row*pitch,(j-start+1)*pitch,pitch)
  }
 }
 const fit=(L,v)=>v+floor(((L-v*2)%size)/2);
 const X=fit(600,x),Y=fit(900,y);
 const dep=(v,shift)=>min(2*size,max(size,size*floor((v-shift-3)/size)));
 const dx=dep(bx,X-x),dy=dep(by,Y-y);
 const line=round(2+3*strength);
 const offset=min(4+round(7*r()),max(2,min(bx-dx-X+x,by-dy-Y+y)-line+4));
 const tx=X+dx+offset,ty=Y+dy+offset;
 const panel=fill(box(tx,ty)+box(tx+line,ty+line));
 const rim=i===0||i===7||i===5||min(X,Y)<=9?'':fill(box(X-7,Y-7)+box(X-7+line,Y-7+line));
 const texture=d=>'<defs><pattern id="tile" patternUnits="userSpaceOnUse" x="'+X+'" y="'+Y+'" width="'+size+'" height="'+size+'"><path fill="'+ink+'" d="'+path+'"/></pattern></defs><path fill="url(#tile)" fill-rule="evenodd" d="'+d+'"/>';
 if(stepped)return bitmap({...options,i:options.profile,texture});
 const art=texture(box(X,Y)+box(X+dx,Y+dy))+rim+panel;
 return {art,count:(dx+dy)/size}
}
export function webFrame(p,id,rng,boxes,plan,s){
 const i=motifIndex(p,id,rng,s),family=webStyles[s];
 const r=rng(p.seed+'/'+family.toLowerCase()+'/'+id);
 const guards=boxes.filter(b=>!plan.compact||b.key==='Title'||b.key==='Artist').map(b=>({
  w:ceil(b.w/2)+15,up:ceil(450-b.y)+15,down:ceil(b.y+b.h-450)+15
 }));
 const X=300-max(...guards.map(g=>g.w)),Y=450-max(...guards.map(g=>max(g.up,g.down)));
 const x=min(X-18,max(14,round(300-286*plan.size))),y=min(Y-18,max(14,round(450-436*plan.size)));
 const bx=max(13,min(X-x-3,round(285*plan.size*plan.depth))),by=max(13,min(Y-y-3,round(420*plan.size*plan.depth)));
 const result=[table,bitmap,tile][s]({x,y,bx,by,guards,plan,i,r,layers:p.frameOverrides?.layers,stepped:p.stepped,profile:motifIndex(p,id,rng,1),strength:plan.inkWeight/100,ink:p.colors[1]});
 return {...result,shape:family,spacing:motifs[s][i],lineColor:'Ink'}
}
