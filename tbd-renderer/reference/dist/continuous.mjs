const {PI,sin,cos,round,min}=Math, tau=2*PI;
const mix=(a,b,t)=>a+(b-a)*t, xy=p=>p.join(' ');
const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
function path(p){
 const m=p.map((v,i)=>mid(v,p[(i+1)%p.length]));
 return 'M'+xy(m.at(-1))+'Q'+xy(p[0])+' '+xy(m[0])+'T'+m.slice(1).map(xy).join(' ')+'Z'
}
export function continuous(p,id,rng,mode='nested'){
 const rand=rng(p.seed), tk=rng(p.seed+'/'+id);
 const phase=tau*rand()+.28*(tk()-.5), freq=rand(), turn=rand()<.5?-1:1,alt=tau*rand();
 const f=p.warp/100, n=round(10+p.density*.22);
 const hot=Math.floor(tk()*n),w=min(1.5*(.5+p.weight*.009),36/(n-1));
 const [,ink,accent]=p.colors;
 const layers=[];
 // Calculate the shared band only once.
 function at(t){
   const a=t*tau, bend=.42+.58*f;
   const wave=2*a+phase+(.25+.35*freq)*sin(3*a+alt)+.27*sin(a+alt);
   const offset=.108*bend*sin(wave+alt);
   const lo=.015+.12*bend+offset,hi=.985-.12*bend+offset;
   const strength=(.35+.65*f)*(mode==='nested'?.14:.27+.105*cos(2*a+phase+1.6));
   return {wave,lo,hi,strength}
 }
 const sides=Array.from({length:4},(_,q)=>{
   const steps=q%2?8:6;
   return Array.from({length:steps},(_,i)=>at((q+i/steps)/4))
 });
 for(let j=0;j<n;j++){
   const u=j/(n-1),points=[],rot=turn*(u-.5);
   const delta=mode==='nested'?2.8*rot:5*rot, effect=mode==='nested'?sin(PI*u):sin(PI*u)**1.22;
   const depth=sides.map(side=>side.map(({wave,lo,hi,strength})=>mix(lo,hi,u+effect*strength*sin(wave+delta))));
   for(let q=0;q<4;q++){
     const vert=q%2,L=vert?900:600;
     const dp=depth[q][0],ex=8+dp*84,ey=8+dp*131;
     points.push([q===1||q===2?600-ex:ex,q>=2?900-ey:ey]);
     const end=L-8-depth[(q+1)%4][0]*(vert?131:84);
     for(let i=1;i<depth[q].length;i++){
       const t=mix(vert?ey:ex,end,i/depth[q].length),d=8+depth[q][i]*(vert?84:131);
       points.push([[t,d],[600-d,t],[600-t,900-d],[d,900-t]][q])
     }
   }
   const pt=points.map(pair=>pair.map(round));
   const el='<path d="'+path(pt)+'"';
   if(j===hot&&p.accent)layers.push(el+' stroke="'+accent+'" stroke-width="'+(round(w*18)/10)+'"/>');
   else layers.unshift(el+'/>')
 }
 return {count:n,art:'<g fill="none" stroke="'+ink+'" stroke-width="'+(round(w*10)/10)+'">'+layers.join('')+'</g>'}
}
