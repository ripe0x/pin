// Portable, static comparison for the silver studies. Geometry comes from
// the same integer cell partitions as HTML. No DOM, foreignObject or scripts.
import {advances} from './type.mjs?v=16';
import {escapeHTML} from './pages.mjs';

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

export function renderSilverSVG({frame,typography,bg,fg}){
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
