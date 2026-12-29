const {PI,abs,min,max,cos,sin,sqrt,round,floor}=Math, tau=PI*2;
export const shapes=['Tide','Arch','Facet','Orbit','Terrace','Petal','Leaf','Ripple','Fan'];
export const patterns=['Even','Pairs','Bands','Channels','Fade','Pulse','Echo'];
const lerp=(a,b,t)=>a+t*(b-a);
export const colorModes=['Ink','Gradient','Stripes','Waves','Spectrum'];
// Store coordinates as integers in a 20x grid. The midpoints remain exact.
const point=([x,y])=>2*x+' '+2*y;
function chain(points){
 const midpoints=points.map(([x,y],i)=>{
   const [a,b]=points[(i+1)%points.length];
   return (x+a)+' '+(y+b)
 });
 return 'M'+midpoints.at(-1)+'Q'+point(points[0])+' '+midpoints[0]+'T'+midpoints.slice(1).join(' ')+'Z'
}
function dome(x,y,b){
 if(y<=b)return 1;
 const h=1-b,A=x*x*h*h+y*y,B=b*y;
 return (B+sqrt(max(0,B*B-A*(b*b-h*h))))/A
}
// Both sides of the band use the same rays, so shrinking the radius moves a line inward.
function profile(name,x,y,a,ph,dir,span,f,alt) {
 const X=abs(x),Y=abs(y),rnd=n=>(X**n+Y**n)**(-1/n);
 const bend=.25+.75*f;
 const wave=sin(2*a+ph+.46*cos(3*a+alt));
 const depth=.057*bend*wave;
 switch(name){
 case 'Tide':{
   const hull=rnd(9+span*16);
   return [hull*.908-depth,.732*hull+depth*.61,2.5]
 }
 case 'Arch':{
   const h=dome(X,-y,.245+.21*span);
   return [(.953+depth*.14)*h,.736*dome(X,-y,.47+.11*span)-depth*.22,1.65]
 }
 case 'Facet':{
   const d=1.48+span*.23+.045*dir*x*y;
   return [.964*min(1,d/(X+Y)),.738*min(1,(1.57+.142*span+.02*dir*x*y)/(X+Y))+depth*.16,1.8]
 }
 case 'Orbit':{
   const cap=.166+.24*span;
   return [dome(X,Y,cap)*(.954+.011*wave*bend),dome(X,Y,.44+.10*span)*.743+depth*.19,1.5]
 }
 case 'Terrace':{
   function step(r){return max(min(1,r/X),.875,min(1,r/Y))}
   return [.962*step(.55+.14*span),.715*step(.52+.09*span)+depth*.13,1.25]
 }
 case 'Petal':{
   const p=cos(4*a+.27*wave);
   return [rnd(5)*(.895+.077*p),rnd(5)*(.764+.047*p)+depth*.19,2]
 }
 case 'Leaf':{
   const c=dir*x*y<0?dome(X,Y,.145+.23*span):1;
   return [c*(.95+.018*wave),(dir*x*y<0?dome(X,Y,.445+.154*span):1)*.735+depth*.30,2.1]
 }
 case 'Ripple':{
   const cycles=10+2*floor(span*3),v=cos(cycles*a+ph);
   return [rnd(8)*(.902+(.044+.024*f)*v),rnd(6)*(.741+.039*v)-depth*.20,2.2]
 }
 case 'Fan':{
   const d=cos(a+ph);
   return [rnd(26)*(.935+.03*bend*sin(3*a+alt)),(.805+.087*d*bend)*dome(X,Y,.47+.37*span),2.4]
 }
 }
}
// Sum positive intervals before normalizing. Groups can widen without changing the line order.
function spacings(n,name,dir){
 if(n===2)return [0,1];
 let ticks=[0],total=0;
 for(let j=0;j<n-1;j++){
   const t=j/(n-2);
   const d= name==='Pairs'?(j%2===0?.59:1.75):
    name==='Bands'?(j%4===3?4.6:.85):
    name==='Fade'?.51+1.32*(dir>0?t:1-t):
    name==='Channels'?([floor(n*.26),floor(n*.68)].includes(j)?1+n*.20:1):
    name==='Echo'?(j%5===4?4:j%5===0?2:1):1;
   ticks.push(total+=d)
 }
 return ticks.map(x=>x/total)
}

// Stable assignment for a whole project, with an optional token override.
// The ordering gives the starting gallery a distinct shape for each of its seeds.
const order=['Leaf','Fan','Petal','Ripple','Terrace','Orbit','Arch','Facet','Tide'];
export function traits(p,id,rng){
 const pick=rng(p.seed+'/shape/1557'),start=floor(pick()*order.length);
 const stride=[1,2,4,5,7,8][floor(pick()*6)];
 const offset=p.shape==='token'?Number(BigInt(id)%9n)*stride:0;
 const shape=p.shape&&p.shape!=='token'?p.shape:order[(start+offset)%order.length];
 const spacing=p.spacing||patterns[floor(rng(p.seed+'/spacing/'+id)()*patterns.length)];
 return {shape,spacing}
}
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
function gradient(a,b,t){
 return '#'+a.map((v,i)=>round(lerp(v,b[i],t)).toString(16).padStart(2,'0')).join('')
}
function paints(p,k,n){
 const [paper,ink,color]=p.colors, a=rgb(ink), b=rgb(color);
 const light=rgb(paper).reduce((s,x,i)=>s+x*[.21,.72,.07][i],0)>147;
 const ramp=(light?['#1032b5','#6031c1','#b92492','#e32931','#df6800','#147f5f','#1032b5']:['#87edff','#979cff','#f399ff','#ff897f','#ffe868','#96ff99','#87edff']).map(rgb);
 return j=>{
   const u=j/(n-1);
   switch(p.lineColor){
    case 'Indexed':{
     // Use three solid bands. A smaller central band acts like a rule.
     const edge=max(1,min(floor((n-1)/2),round(n*.38)));
     return j<edge?color:j>=n-edge?ink:p.colors[3]
    }
    case 'Gradient':return gradient(a,b,k>.5?u:1-u);
    case 'Stripes':return floor(j/(k<.5||n<=3?1:3))%2?color:ink;
    case 'Waves':return n<=3?(j%2?color:ink):gradient(a,b,.5+.5*cos(tau*(2*u+k)));
    case 'Spectrum':{
     const t=((u*.79+k)%1)*(ramp.length-1),i=floor(t);
     return gradient(ramp[i],ramp[i+1],t-i)
    }
    default:return ink
   }
 }
}
// Each set of nine IDs covers the full range of counts. Size, width and ink are
// sampled within ranges that leave enough room for each group of strokes.
// The sequence is independent of shape and palette and handles uint256 IDs.
const groups=[
 // min/max strokes, outer size, band width, ink weight
 [2,2,84,98,7,22,36,84],
 [16,21,55,68,24,35,35,63],
 [5,7,93,100,29,44,14,38],
 [23,29,92,100,37,48,51,76],
 [3,3,55,66,12,24,52,80],
 [11,14,79,90,12,21,30,61],
 [4,4,95,100,29,41,54,86],
 [8,10,62,73,13,22,19,52],
 [33,44,97,100,31,45,23,51]
];
export const controls=[
 ['frameSize','Frame size',52,100,'%'],
 ['strokes','Strokes',2,48,''],
 ['band','Spread',6,48,'%'],
 ['inkWeight','Weight',0,100,'']
];
export function composition(p,id,rng){
 // Reorder between sets so the same shape can appear at different scales.
 const block=(BigInt(id)-1n)/9n;
 // This sequence gives the example gallery one of each count group.
 const seed=rng(p.seed+'/run/324055/'+block);
 const j=(floor(seed()*9)+Number(BigInt(id)%9n)*[1,2,4,5,7,8][floor(seed()*6)])%9;
 const g=groups[j], r=rng(p.seed+'/bounds/'+id);
 const sample=i=>g[i]+floor(r()*(g[i+1]-g[i]+1));
 const auto={strokes:sample(0),frameSize:sample(2),band:sample(4),inkWeight:sample(6)};
 const chosen={...auto,...p.frameOverrides};
 const {strokes,frameSize,inkWeight}=chosen;
 // At least 1.27 units of nominal spacing, even with a custom stroke count.
 const minBand=max(6,Math.ceil((strokes-1)*47/frameSize));
 const band=max(minBand,chosen.band);
 const size=frameSize/100,depth=band/100,compact=frameSize<=75;
 const zoom=size*(1-depth)/.78;
 return {strokes,frameSize,band,inkWeight,size,depth,compact,zoom,minBand}
}

function legacyCount(density,spacing){
 const base=round(8+.167*density);
 let n=base;
 if(spacing==='Pairs')n=2*round(base/2);
 if(spacing==='Bands')n=4*max(2,round(base*.23));
 if(spacing==='Echo')n=5*max(2,round(base*.18));
 if(spacing==='Pulse')n=round(base*.74);
 if(spacing==='Channels')n=round(base*.86);
 return n
}
export function nested(p,id,rng,boxes=[],plan=composition(p,id,rng)){
 const {shape,spacing}=traits(p,id,rng);
 const pr=rng('guide/'+p.seed),t=rng('copy/'+p.seed+'/'+id);
 const k=t(),f=p.warp/100;
 const n=plan?plan.strokes:legacyCount(p.density,spacing);
 const dir=pr()<.5?-1:1, ph=tau*pr()+3*(t()-.5),alt=tau*pr()+2.4*(t()-.5);
 const span=.45*pr()+.55*t(), pos=spacings(n,spacing,dir);
 const rays=[],idBox=boxes.find(b=>b.key==='ID');
 const boxScale=plan?.zoom??1;
 const extra=plan?max(.65,boxScale):1;
 const foot=(idBox?.w||45)/600+.063*extra;
 const wide=boxes.filter(b=>plan&&!plan.compact||b.key==='Title'||b.key==='Artist');
 const guards=wide.map(b=>[(b.w/2+23*extra)/300,(Math.max(0,450-b.y)+18*extra)/450,(Math.max(0,b.y+b.h-450)+18*extra)/450]);
 for(let q=0;q<4;q++){
   const steps=shape==='Ripple'?16:shape==='Terrace'?16:q%2?12:10;
   for(let i=0;i<steps;i++){
     const s=i/steps,w=s*2-1;
     const [x,y]=[[w,-1],[1,w],[-w,1],[-1,-w]][q],a=tau*(q+s)/4;
     const X=abs(x),Y=abs(y);
     const [out,inn,twist]=profile(shape,x,y,a,ph,dir,span,f,alt);
     // Reserve space around the actual text, including unusually wide token IDs.
     const labelGuard=plan?0:min((y<0?.18*boxScale:foot)/X,.68*boxScale/Y);
     const safe=max((plan ? .686 : .701)*boxScale*dome(X,Y,.51),labelGuard, ...guards.map(([w,up,dn])=>min(w/X,(y<0?up:dn)/Y)));
     let hi=max(out,safe+.088),lo=max(safe,min(inn,hi-.088));
     if(plan){
       const {size,depth}=plan;
       hi=out*size;
       const target=(1-depth)*size*lerp(out,inn/.78,min(.85,depth*3));
       lo=max(min(safe,hi*(1-depth*.52)),min(target,hi*(1-depth*.55)));
     }
     const phase=2*a+ph+(.27+.58*span)*sin(3*a+alt)+.32*cos(5*a+ph);
     rays.push({x:300*x,y:450*y,hi,lo,phase,twist})
   }
 }
 // Keep the slider responsive even where the contours get dense.
 const scale=({Petal:.80,Fan:.88,Ripple:.93}[shape]||1);
 const paint=paints(p,k,n);let stroke=(.68+.014*p.weight)*min(1.12,17/(n-1))*scale;
 if(plan){
   const pitch=plan.size*plan.depth*278/(n-1);
   stroke=min(24,max(.32,(.025+.0069*plan.inkWeight)*pitch*scale));
 }
 const paths=new Map();
 const penLimit=plan?min(1.48*300*(1-max(...rays.map(r=>r.hi))),29*boxScale):Infinity;
 const lines=[];
 function weight(j){
   const t=j/(n-1),wave=.5+.5*cos(tau*(t*(1.5+floor(k*2))+k));
   switch(spacing){
    case 'Echo':return j%5===0?2.16:.72;
    case 'Pulse':return .57+2.44*wave**2;
    case 'Fade':return .44+1.85*(dir>0?t:1-t);
    case 'Pairs':return j%2===0?1.47:.70;
    case 'Bands':return .92;
    case 'Channels':return 1.12;
    default:return 1;
   }
 }
 for(let j=0;j<n;j++){
   const u=pos[j],mod=(.03+f*.111)*sin(PI*u);
   const points=rays.map(({x,y,hi,lo,phase,twist})=>{
     const d=lerp(hi,lo,u+mod*sin(phase+dir*twist*(u-.5)));
     return [round(3000+10*x*d),round(4500+10*y*d)]
   })
   let pen=weight(j)*stroke;
   if(plan){
     const gap=min(j===0?1:u-pos[j-1],j===n-1?1:pos[j+1]-u)*(n-1);
     pen=max(.35,min(pen*(n<5?.85+.15/weight(j):1),penLimit,stroke*min(1.95,.76+.57*gap)));
   }
   lines.push({points,pen,paint:paint(j)});
 }
 // Estimate separation in the direction normal to the smoothed curves.
 // Reduce ink only on the lines on either side of a pinch point.
 if(plan)for(let j=1;j<n;j++){
   const a=lines[j-1],b=lines[j],m=a.points.length;
   let room=Infinity;
   for(let i=0;i<m;i++){
     const l=(i+m-1)%m,h=(i+1)%m;
     const [x,y]=a.points[i], [u,v]=b.points[i];
     for(const points of [a.points,b.points]){
       const dx=points[h][0]-points[l][0],dy=points[h][1]-points[l][1];
       const distance=(dx*(v-y)-dy*(u-x))/sqrt(dx*dx+dy*dy);
       // Check the join too. At a turn, the midpoint tangent can differ
       // substantially from the direction through the control point.
       const sx=points[h][0]-points[i][0],sy=points[h][1]-points[i][1];
       const midX=u-x+b.points[h][0]-a.points[h][0];
       const midY=v-y+b.points[h][1]-a.points[h][1];
       const join=(sx*midY-sy*midX)/sqrt(sx*sx+sy*sy);
       room=min(room,distance*.1,join*.05);
     }
   }
   const ratio=min(1,(1.75*room-.05)/(a.pen+b.pen));
   a.pen=max(.1,ratio*a.pen); b.pen=max(.1,ratio*b.pen);
 }
 for(const {points,pen,paint:color} of lines){
   const key=color+'/'+round(pen*20);
   paths.set(key,(paths.get(key)||'')+chain(points))
 }
 const pathsSVG=[...paths].map(([key,d])=>{
   const [color,w]=key.split('/');
   return '<path stroke="'+color+'" stroke-width="'+w+'" d="'+d+'"/>'
 }).join('');
 return {count:n,shape,spacing,frameSize:plan?.frameSize,band:plan?.band,inkWidth:plan?lines.reduce((s,l)=>s+round(l.pen*20),0)/(20*n):undefined,lineColor:p.lineColor||'Ink',art:'<g transform="scale(.05)" fill="none">'+pathsSVG+'</g>'}
}
