import {webFrame} from './borders.mjs?v=7';
import {nested,composition} from './contours.mjs';
import {colorsFor,resolveWeb} from './palettes.mjs?v=6';
import {continuous} from './continuous.mjs';
// The exact same SVG bytes are used for display, inspection, and export.
export const styles=['Continuous','Dotted','Dot field'],faces={i:'Inter Bold',b:'Bodoni Moda',m:'DM Mono'};
export const clamp=(x,l,h)=>Math.min(h,Math.max(x,l)),MAX_ID=(1n<<256n)-1n;
export const validID=s=>/^\d{1,78}$/.test(s)&&BigInt(s)>0n&&BigInt(s)<=MAX_ID;
const tau=Math.PI*2,round=Math.round,fp=x=>Number(x.toFixed(2));
export function rng(s){
 let a=2166136261;
 for(const c of String(s))a=Math.imul(a^c.codePointAt(0),16777619);
 return ()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296}
}
export function contrast(a,b){
 function lum(c){return [1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],.05)}
 const r=lum(a)/lum(b);return r<1?1/r:r
}
function normalize(s){return s.normalize('NFC').replace(/\s+/gu,' ').trim()}
function textTools(F,warnings){
 const missing=new Set(),sub=new Set();
 function line(s,face){
  const letters=[]; let x=0,l=Infinity,r=-Infinity,b=Infinity,t=-Infinity,prior='',pc='';
  for(const char of s){
   let font=face,c=char;
   if(!F[font].glyph[c]){
    if(F.i.glyph[c]){font='i';sub.add(c)}
    else {missing.add(c);c='?'}
   }
   const m=F[font].glyph[c];
   if(prior===font)x+=F[font].pairs[pc+c]||0;
   if(m.b){
    const [ll,bb,rr,tt]=m.b;
    l=Math.min(l,ll+x);r=Math.max(r,rr+x);b=Math.min(b,bb);t=Math.max(t,tt);
    letters.push({id:font+c.codePointAt(0),x,d:m.d})
   }
   x+=m.a;prior=font;pc=c
  }
  return {s,letters,l,r,b,t,w:r-l}
 }
 function layout(title,face,W,H,cap){
  // Find balanced line breaks using actual glyph bounds. Cache possible lines.
  let words=[];
  for(const word of title.split(' ')){
   if(line(word,face).w<=W*1000/24){words.push(word);continue}
   warnings.add('Word split across lines');
   const chars=[...word],n=Math.ceil(line(word,face).w/(W*1000/34)),size=Math.ceil(chars.length/n);
   for(let i=0;i<chars.length;i+=size)words.push(chars.slice(i,i+size).join('')+(i+size<chars.length?'\u0001':''))
  }
  const memo=new Map(),n=words.length;
  function range(a,b){
   const k=a*(n+1)+b;
   if(!memo.has(k))memo.set(k,line(words.slice(a,b).join(' ').replace(/\x01 ?/g,''),face));
   return memo.get(k)
  }
  const whole=range(0,n),step=Math.max(1050,whole.t-whole.b+45);
  let best;
  for(let rows=1;rows<=Math.min(n,6);rows++){
   const maxByHeight=1000*H/(whole.t-whole.b+(rows-1)*step);
   if(best&&maxByHeight*1.21<best.score)break;
   const target=whole.w/rows;
   let prev=[{bad:0,lines:[]}];
   for(let k=1;k<=rows;k++){
    let next=[];
    for(let j=(k===rows?n:k);j<=n-rows+k;j++){
     if(k===1){next[j]={bad:(range(0,j).w-target)**2,lines:[range(0,j)]};continue}
     for(let i=k-1;i<j;i++){
      if(!prev[i])continue;
      const q=range(i,j),bad=prev[i].bad+(q.w-target)**2;
      if(!next[j]||bad<next[j].bad)next[j]={bad,lines:prev[i].lines.concat(q)}
     }
    }
    prev=next
   }
   const ll=prev[n].lines,hi=Math.max(...ll.map((l,i)=>l.t-step*i)),lo=Math.min(...ll.map((l,i)=>l.b-step*i));
   const maxW=Math.max(...ll.map(l=>l.w)), fs=Math.min(cap,Math.floor(W*1000/maxW),Math.floor(H*1000/(hi-lo)));
   const score=fs-5*ll.reduce((d,l)=>d+(1-l.w/maxW)**2,0)-rows*.25;
   if(!best||score>best.score)best={ll,step,fs,score,hi,lo}
  }
  return best
 }
 const defs=new Map(),boxes=[];
 function typeset(lines,fs,x,y,align,key,step=1050){
  const high=Math.max(...lines.map((l,i)=>l.t-i*step)),low=Math.min(...lines.map((l,i)=>l.b-i*step));
  return lines.map(({letters,l,r,b,t},i)=>{
   const off=align==='start'?l:align==='end'?r:round((l+r)/2);
   const top=fp(y+((high+low)/2+step*i)*fs/1000);
   boxes.push({key,x:x+(l-off)*fs/1000,y:top-t*fs/1000,w:(r-l)*fs/1000,h:(t-b)*fs/1000});
   return '<g transform="translate('+x+' '+top+') scale('+fs/1000+' -'+fs/1000+')">'+letters.map(p=>{
    defs.set(p.id,p.d);
    return '<use xlink:href="#'+p.id+'" x="'+(p.x-off)+'"/>'
   }).join('')+'</g>'
  }).join('')
 }
 function label(txt,cap,W,x,y,align,key){
  const l=line(txt,'m'),fs=Math.min(cap,Math.floor(W*1000/l.w));
  if(fs<18)warnings.add(key+' below 18 units');
  return typeset([l],fs,x,y,align,key)
 }
 function finish(txt){
   if(sub.size)warnings.add('Inter fallback for '+[...sub].join(' '));
   if(missing.size)warnings.add('Missing glyphs shown as ? ('+[...missing].join(' ')+')');
   const dir='<defs>'+[...defs].map(([id,d])=>'<path id="'+id+'" d="'+d+'"/>').join('')+'</defs>';
   return {text:dir+txt,boxes,glyphs:defs.size}
 }
 return {layout,typeset,label,finish}
}
// Closed chains use the original midpoint quadratic curves. Project seed
// changes phase and shape. The exact decimal token ID drives small variations.
function frame(p,id,dotted){
 const [,ink,accent]=p.colors;
 const rand=rng(p.seed), tk=rng(p.seed+'/'+id), phi=rand()*tau, f=rand()*1.1+.7;
 const amp=p.warp/100, phase=phi+.21*(tk()-.5), twist=rand()*2-1;
 const n=round(dotted?3+p.density*.095:10+p.density*.42);
 const hot=Math.floor(tk()*n), start=Math.floor(tk()*16);
 const paths=[],mid=(a,b)=>[round((a[0]+b[0])/2),round((a[1]+b[1])/2)],xy=a=>a.join(' ');
 let lit='',spot;
 const weight=(.45+p.weight*.011);
 const width=fp(dotted?(6-p.density*.025)*weight:1.4*weight);
 const spacing=fp(Math.max(width*1.6,20-.105*p.density));
 for(let j=0;j<n;j++){
  const u=j/(n-1),s=(u-.5), a=phase+tau*u*f;
  const depth=(h,k)=>{
    const wave=Math.sin(a+k*1.82)*.62+Math.cos(phi+k*2.65+u*4.1)*.38;
    const shifted=u+.68*wave*amp;
    return clamp(3+(h?134:83)*shifted,-20,h?139:88)
  };
  const points=[];
  for(let q=0;q<4;q++){
    const vert=q%2, len=vert?900:600;
    const x0=depth(0,2*q),y0=depth(1,2*q+.52);
    points.push([q===1||q===2?600-x0:x0,q>1?900-y0:y0]);
    for(let k=1;k<=3;k++){
     const pos=len*(k/4+.105*amp*Math.sin(k*1.95+phase+q*1.44+u*4+twist)+s*.08*twist);
     const d=depth(!vert,2*q+k*.48);
     points.push([[pos,d],[600-d,pos],[600-pos,900-d],[d,900-pos]][q])
    }
  }
  let pt=points.map(([x,y])=>[round(x),round(y)]);
  let si=start;
  if(j===hot&&dotted){
    for(let k=0;k<16;k++){
     const idx=(start+k)%16,[x,y]=mid(pt[(idx+15)%16],pt[idx]);
     if(x>11&&y>11&&x<589&&y<889){si=idx;break}
    }
  }
  pt=pt.slice(si).concat(pt.slice(0,si));
  const st=mid(pt[15],pt[0]);
  let d='M'+xy(st)+'Q'+pt.map((a,i)=>xy(a)+' '+xy(mid(a,pt[(i+1)%16]))).join(' ')+'Z';
  if(j===hot&&!dotted&&p.accent){lit='<path d="'+d+'" stroke="'+accent+'" stroke-width="'+fp(width*1.8)+'"/>';continue}
  if(j===hot)spot=st;
  paths.push('<path d="'+d+'"/>')
 }
 if(dotted&&p.accent){
   let x=round(clamp(spot[0],11,589)),y=round(clamp(spot[1],11,889));
   lit='<circle cx="'+x+'" cy="'+y+'" r="10" stroke="none" fill="'+accent+'"/>';
 }
 return {count:n,art:'<g fill="none" stroke="'+ink+'" stroke-width="'+width+'"'+(dotted?' stroke-linecap="round" stroke-dasharray="0 '+spacing+'"':'')+'>'+paths.join('')+lit+'</g>'}
}
function disk(p,id,titleBottom){
 const n=round(20+(.1024*p.density*p.density)), r=rng(p.seed), phi=tau*r(), v=rng(p.seed+'/'+id);
 const A=240, B=round(clamp((780-titleBottom-26)/2,144,240)),cy=780-B;
 const pick=Math.floor(v()*n),theta0=phi+v()*.13;
 const radius=clamp(Math.sqrt(A*B/n)*.39*(.45+.011*p.weight),1.6,21);
 let a,d='';
 for(let i=0;i<n;i++){
  const q=Math.sqrt((i+.5)/n),angle=i*2.399963229728653+theta0+q*q*(p.warp-50)*.096;
  const pt=[round(300+(A-radius)*q*Math.cos(angle)),round(cy+(B-radius)*q*Math.sin(angle))];
  if(p.accent&&i===pick)a=pt;else d+='M'+pt.join(' ')+'h0'
 }
 return {count:n,art:'<path fill="none" stroke="'+p.colors[1]+'" stroke-linecap="round" stroke-width="'+fp(2*radius)+'" d="'+d+'"/>'+(a?'<circle cx="'+a[0]+'" cy="'+a[1]+'" r="'+fp(clamp(radius*2.2,10,24))+'" fill="'+p.colors[2]+'"/>':'')}
}
export function render(F,p,id,style,frameMode='nested'){
 if(!validID(id))throw Error('Invalid token ID');
 if(p.earlyWeb)p=resolveWeb(p,id,rng);
 else if(p.byId)p={...p,colors:colorsFor(p,id,rng)};
 const isWeb=frameMode==='web';
 const useNested=style===0&&(frameMode==='nested'||frameMode==='uniform');
 const warnings=new Set(),{layout,typeset,label,finish}=textTools(F,warnings);
 const clean=normalize(p.title),by=normalize(p.artist);
 if(!clean)warnings.add('No title, using Untitled');
 if(!by)warnings.add('No artist name');
 const title=clean||'Untitled',artist=by||'Anon',left=!isWeb&&style===2;
 const plan=(isWeb||useNested&&frameMode==='nested')?composition(p,id,rng):null;
 const zoom=plan?.zoom??1;
 const compact=plan?.compact;
 const t=layout(title,p.face,left?506:(plan?346:386)*zoom,left?239:254*zoom,left?104:164*zoom);
 t.fs=Math.max(1,round(t.fs*p.scale/100));
 if(t.fs<30)warnings.add('Title below 30 units');
 const top=left?round(122+(t.hi-t.lo)*t.fs/2000):round(450-(compact?48:36)*zoom);
 let ink=typeset(t.ll,t.fs,left?47:300,top,left?'start':'mid','Title',t.step);
 const idspace=left?clamp((id.length+1)*18,78,244):compact?460:(plan?255:390)*zoom;
 const aux=plan?clamp(zoom**.67,.71,1.04):1;
 // On smaller frames, put the mark and edition number in the open margins.
 const dy=compact?225+216*plan.size:(plan?240:268)*zoom;
 ink+=label('TBD',round(28*(compact?1:aux)),160,left?46:300,left?839:round(450-dy),left?'start':'mid','TBD');
 ink+=label(artist,round(32*aux),left?480-idspace:(plan?335:393)*zoom,left?47:300,left?63:round(450+151*zoom),left?'start':'mid','Artist');
 ink+=label('#'+id,round(29*(compact?1:aux)),idspace,left?553:300,left?63:round(450+(compact?dy:(plan?243:271)*zoom)),left?'end':'mid','ID');
 const {text,glyphs,boxes}=finish(ink);
 for(let i=0;i<boxes.length;i++){
  const a=boxes[i];
  if(a.x<0||a.x+a.w>600||a.y<0||a.y+a.h>900)warnings.add('Outside canvas');
  for(const b of boxes.slice(0,i))if(a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h)warnings.add('Type overlap')
 }
 const ratio=contrast(...p.colors);
 if(ratio<4.5)warnings.add('Low type contrast');
 const usesColor=isWeb?false:useNested?['Gradient','Stripes','Waves','Indexed'].includes(p.lineColor):p.accent;
 if(usesColor&&contrast(p.colors[0],p.colors[2])<1.65)warnings.add('Low secondary color contrast');
 const {art,count,limit,shape,spacing,frameSize,band,inkWidth,lineColor}=isWeb?webFrame(p,id,rng,boxes,plan,style):useNested?nested(p,id,rng,boxes,plan):left?disk(p,id,Math.max(...boxes.filter(b=>b.key==='Title').map(b=>b.y+b.h))):
   style===0&&frameMode!=='original'?continuous(p,id,rng,frameMode==='classic'?'nested':frameMode):frame(p,id,style===1);
 if(lineColor==='Indexed'&&count>2&&contrast(p.colors[0],p.colors[3])<1.65)warnings.add('Low middle ink contrast');
 const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="600" height="900" viewBox="0 0 600 900" fill="'+p.colors[1]+'"><rect width="600" height="900" fill="'+p.colors[0]+'"/>'+art+text+'</svg>';
 return {svg,limit,webName:p.earlyWeb?p.webName:undefined,shape,spacing,frameSize,band,inkWidth,lineColor,colors:p.colors,layout:t.ll.map(l=>l.s),size:t.fs,glyphs,boxes,count,ratio,warnings:[...warnings],textBytes:text.length,artBytes:art.length,bytes:svg.length}
}
