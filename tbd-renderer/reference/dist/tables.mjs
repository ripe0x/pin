import {titleSize} from './type.mjs?v=16';
import {silverFrame,edgeTable} from './silver.mjs?v=14';
import {gridParams} from './grid.mjs?v=11';
import {pageInk,escapeHTML as escape} from './pages.mjs';
import {rng,validID} from './render.mjs?v=7';
import {inkSets} from './palettes.mjs?v=6';

export const formats=['Cell','Rows','Ledger','Columns','Panels','Split','Recess','Grid','Subdivision'];
export const keys=formats.map(k=>k.toLowerCase());
// A full cycle visits every structure, even when the first ID is a large uint256.
export function layoutFor(p,id){
 const r=rng(p.seed+'/tables/1169');
 const offset=Math.floor(r()*9),step=[1,2,4,5,7,8][Math.floor(r()*6)];
 return keys[[5,7,2,6,4,0,8,1,3][(offset+Number(BigInt(id)%9n)*step)%9]]
}
function tone(hex,amount){
 const v=amount<0?0:255;
 return '#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*(1-Math.abs(amount))+v*Math.abs(amount)).toString(16).padStart(2,'0')).join('')
}
// Estimate a conservative line width in ems. Leave the line breaking to the browser.
function measure(s){
 return Array.from(s).reduce((n,c)=>n+(/[\sijlI!.,:;'|]/.test(c)?.3:/[mwMW@%]/.test(c)?.91:/[a-z0-9]/.test(c)?.5:c.codePointAt(0)>255?1:.68),0)
}
function fit(s,width,cap,lines){
 const widest=Math.max(...s.split(/\s+/).map(measure),1);
 return Math.max(8,Math.min(cap,Math.floor(width/Math.max(Math.min(widest,16),measure(s)/lines))))
}
function frameTitle(title,text){
 const size=fit(title,title.length<22?233:204,54,title.length>70?4:3);
 return '<strong style="font-size:'+size+'em">'+text+'</strong>'
}
const byteLength=s=>new TextEncoder().encode(s).length;
export function renderTable(p,id,layout=layoutFor(p,id),settings={}){
 const index=keys.indexOf(layout);
 if(!validID(id)||index===-1)throw Error('Invalid edition or table layout.');
 const frame=layout==='grid'&&settings.frame?(settings.silver?silverFrame:gridParams)(p.seed,id,settings):null;
 const palette=frame&&settings.silver?'Silver':pageInk(p,id);
 const [paper,ink]=inkSets.pages[palette];
 if(frame&&(settings.silver||!Object.hasOwn(settings,'accent')||settings.accent==='auto'||frame.accent===paper))frame.accent=ink;
 const seed=p.seed+'/'+id+'/'+layout;
 const r=rng(seed);
 const num=(a,b)=>a+Math.floor(r()*(b-a+1)),pick=values=>values[num(0,values.length-1)];
 const title=p.title.trim()||'Untitled',artist=p.artist.trim()||'Anon';
 const titleText=escape(title),by=escape(artist);
 const automatic=[num(4,9),num(5,10),num(3,8),num(7,12),num(4,9),num(3,6),num(4,7),num(2,5),num(2,6)];
 const border=frame?6:[1,2,4,8,12,16].includes(settings.border)?settings.border:automatic[index];
 const space=frame?4:[0,1,2,4,8].includes(settings.space)?settings.space:pick([2,2,3,4]);
 const surface=frame?'duo':['native','silver','tonal','duo'].includes(settings.surface)?settings.surface:['tonal','duo','native','tonal','duo','tonal','tonal','duo','duo'][index];
 const backdrop=surface==='silver'?'#c0c0c0':paper;
 const kind=surface==='silver'?'s':'p';
 const reversed=surface==='duo';
 const relief=c=>'border-color:'+tone(c,.53)+' '+tone(c,-.51)+' '+tone(c,-.51)+' '+tone(c,.53);
 const colors={p:[paper,ink],n:[frame?.accent||ink,paper],s:['#c0c0c0','#000080']};
 const top=num(0,1);
 const large=title.length>54||artist.length>24||id.length>16;
 const type=(content,sz,tag='span')=>'<'+tag+' style="font-size:'+sz+'em">'+content+'</'+tag+'>';
 const titleAt=(w,cap=54,lines=3)=>type(titleText,fit(title,w,cap,large?4:lines),'strong');
 const who=w=>type(by,frame?Math.min(fit(artist,w,23,2),Math.max(8,Math.floor(339/Math.max(1,measure(artist))))):fit(artist,w,23,2),'i');
 const edition=w=>type('#'+id,Math.max(8,Math.min(20,Math.floor(w/(.62*(id.length+1)))*(id.length>20?4:1))),'tt');
 const mark='<span style="font-size:18em">TBD</span>';
 const centered=(w,cap=48)=>mark+'<h1>'+titleAt(w,cap)+'</h1>'+who(w)+'<p>'+edition(w)+'</p>';
 const pad=n=>' style="padding:'+n+'em"';
 const td=(body='',spec='',color='')=>'<td'+(spec?' '+spec:'')+(color?' class="'+color+'"':'')+'>'+body+'</td>';
 const row=(...cells)=>'<tr>'+cells.join('')+'</tr>';
 const pct=(v)=>'height="'+v+'%"';
 // The document uses separate borders, real cell spacing and native HTML spans.
 const borders=new Set(),spaces=new Set();
 const tbl=(rows,b=border,g=space,c=kind,cols=[])=>{
  borders.add(b);spaces.add(g);
  const cg=cols.length?'<colgroup>'+cols.map(w=>'<col width="'+w+'%">').join('')+'</colgroup>':'';
  return '<table role="presentation" border="'+b+'" cellspacing="'+g+'" cellpadding="0" bgcolor="'+colors[c][0]+'" class="'+c+'">'+cg+rows+'</table>'
 };
 const minor=Math.max(1,Math.min(5,Math.round(border*.53)));
 const gap=Math.min(space,3);
 const strip=(n,vertical=false,c=kind,solid=false)=>{
  const run=Array.from({length:n},(_,i)=>td('', '',solid&&reversed&&i===Math.floor(n/2)?'n':''));
  return tbl(vertical?run.map(v=>row(v)).join(''):row(...run),Math.min(3,minor),Math.min(2,space),c)
 };
 const inner=s=>tbl(row(td(s,pad(6),'p')),minor,gap,kind);
 const band=(w,sz=38)=>td(titleAt(w,sz),pad(6),'p');
 // Divide the longer dimension if the next split would crush the short side.
 function divide(d,vertical,budget,width,height){
  const line=Math.min(minor,Math.max(1,d-1)),air=Math.min(space,2);
  const dx=width-2*line-2*air-2,dy=height-2*line-2*air-2;
  if(!d||budget<2||Math.min(dx,dy)<5||Math.max(dx,dy)<17)return '';
  if(dx>dy*1.9||dy<16)vertical=false;
  else if(dy>dx*1.9||dx<16)vertical=true;
  const share=pick([32,40,50,50,60,68]);
  const left=Math.max(1,Math.floor(budget*share/100)),right=budget-left;
  const make=(n,weight)=>{
   const next=divide(d-1,!vertical,n,vertical?dx:(dx-air)*weight/100,vertical?(dy-air)*weight/100:dy);
   const c=!next&&reversed&&r()<.2?'n':'';
   return {next,c}
  };
  const a=make(left,share),b=make(right,100-share);
  const out=vertical?row(td(a.next,pct(share),a.c))+row(td(b.next,'',b.c)):row(td(a.next,'',a.c),td(b.next,'',b.c));
  return tbl(out,line,air,kind,vertical?[]:[share,100-share])
 }
 let work='',w=94,h=92,typography;
 switch(layout){
 case 'cell':{
  w=num(78,92);h=large?86:num(54,73);
  const available=w*4-2*(border+space+12);
  if(title.length>18||border>10)h=Math.max(79,h);
  work=tbl(row(td(centered(available,title.length>18?41:56),pad(10),'p')));
  break
 }
 case 'rows':{
  w=num(82,96);h=num(76,93);
  const cap=reversed?'n':'p';
  const foot=td(who(160)+type(' &nbsp; ',18)+edition(112),pct(large?24:num(12,20))+pad(6),'p');
  work=tbl(row(td(mark,pct(num(11,16)),cap))+row(band(w*4-55,58))+row(foot));
  break
 }
 case 'ledger':{
  w=num(83,94);h=large?86:num(63,85);
  const left=num(32,46);
  const hero=td(titleAt(w*4-55,54),'colspan="2"'+pad(9),'p');
  const meta=(key,value)=>row(td('<b>'+key+'</b>','align="left"'+pad(7)),td(value,'align="left"'+pad(7),'p'));
  work=tbl(row(td(mark,'colspan="2" '+pct(12)))+row(hero)+meta('Artist',who(147))+meta('Edition',edition(139)),border,space,kind,[left,100-left]);
  break
 }
 case 'columns':{
  w=num(82,97);h=num(82,96);
  const n=num(3,10),side=num(8,15);
  const header=td(mark,pct(13));
  const rail=()=>td(strip(n,true),'rowspan="3"');
  work=tbl(row(rail(),header,rail())+row(td(titleAt(205,46)+'<p>'+who(195)+'</p>',pad(4),'p'))+row(td(edition(190),pct(13))),border,space,kind,[side,100-2*side,side]);
  break
 }
 case 'panels':{
  w=num(87,97);h=num(77,93);
  const ratio=num(54,71);
  const banner=td(titleAt(267,56),'colspan="2" '+pct(num(34,52))+pad(8),'p');
  const tag=td(type('TBD',23,'b'),'rowspan="2"',reversed?'n':'p');
  const field=content=>td(tbl(row(td(content,pad(4),'p')),minor,gap));
  work=tbl(row(banner)+row(field(who(138)),tag)+row(field(edition(141))),border,space,kind,[ratio,100-ratio]);
  break
 }
 case 'split':{
  w=num(89,97);h=num(81,96);
  if(large)h=96;
  const area=(height,n)=>row(td(divide(num(2,4),false,n,313,height*3.65),pct(height)));
  const side=num(15,24);
  const text=td(centered(204,43),pad(5),'p');
  const rail=td(divide(4,true,num(4,8),side*3,240));
  const middle=tbl(top?row(rail,text):row(text,rail),minor,gap,kind,top?[side,100-side]:[100-side,side]);
  work=tbl(area(num(9,21),num(4,8))+row(td(middle))+area(num(7,16),num(2,5)));
  break
 }
 case 'recess':{
  w=num(89,98);h=num(81,97);
  const count=large?3:Math.min(num(4,7),border>10?5:7);
  let box=tbl(row(td(mark,pct(17)))+row(td(titleAt(181,42)+'<p>'+who(182)+'</p>',pad(5),'p'))+row(td(edition(190),pct(16))),minor,gap);
  for(let i=0;i<count;i++){
   const innerBorder=i===count-1?border:Math.min(7,minor+(i%2?0:2));
   box=tbl(row(td(box)),innerBorder,i===count-1?space:Math.min(gap,i%2?3:1),reversed&&i%2?'n':kind)
  }
  work=box;break
 }
 case 'grid':{
  if(frame&&settings.silver){
   w=h=100;
   const [north,east,south,west]=frame.edges;
   const left=west?.thickness||0,right=east?.thickness||0;
   const cols=[left,100-left-right,right].filter(Boolean);
   const cap=edge=>edge?row(td(edgeTable(edge,false,tbl,td),'colspan="'+cols.length+'" '+pct(edge.thickness))):'';
   const rail=edge=>edge?td(edgeTable(edge,true,tbl,td)):'';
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
   typography={title,artist,id,size,credit,digits};
   const number='<span style="font:bold '+digits+'em monospace">#'+id+'</span>';
   const heading=row(td(type(titleText,size,'strong'),'colspan="2"'+pad(7)));
   const footer=row(td(type(by,credit,'i'),pct(15)+pad(4)),td(number));
   const center=td(tbl(heading+footer,3,3,'p',[72,28]));
   // Let either pair of edges run through the corners, or let each
   // own one turn. This keeps the entire face a single native HTML table.
   const band=(edge,span)=>td(edgeTable(edge,false,tbl,td),'colspan="'+span+'" '+pct(edge.thickness));
   const post=(edge,span)=>td(edgeTable(edge,true,tbl,td),'rowspan="'+span+'"');
   let body;
   switch(frame.join){
   case 'sides':
    body=row(post(west,3),band(north,1),post(east,3))+row(center)+row(band(south,1));break;
   case 'right':
    body=row(band(north,2),post(east,2))+row(post(west,2),center)+row(band(south,2));break;
   case 'left':
    body=row(post(west,2),band(north,2))+row(center,post(east,2))+row(band(south,2));break;
   default:
    body=cap(north)+row(rail(west),center,rail(east))+cap(south);
   }
   work=tbl(body,border,space,'p',cols);
   break
  }
  if(frame){
   w=100;h=100;
   // The four border tables are the only moving parts. The outer table's
   // column widths and content rows are shared by every edition.
   const edge=({weights,active},side=false)=>{
    const cells=weights.map((size,i)=>td('',side?pct(size):'',i===active?'n':''));
    return tbl(side?cells.map(v=>row(v)).join(''):row(...cells),2,2,'p',side?[]:weights)
   };
   const horizontal=e=>row(td(edge(e),'colspan="4" '+pct(9)));
   const vertical=e=>td(edge(e,true),'rowspan="2"');
   const heading=frameTitle(title,titleText);
   const hero=td(tbl(row(td(heading,pad(6))),3,2),'colspan="2"');
   work=tbl(horizontal(frame.top)+row(vertical(frame.left),hero,vertical(frame.right))+
    row(td(mark,pct(12)),td(edition(126)))+
    row(td(who(306),'colspan="4" '+pct(12)))+
    horizontal(frame.bottom),border,space,'p',[9.7,42,38.6,9.7]);
   break
  }
  w=num(89,98);h=num(83,98);
  const across=num(5,9),down=num(6,10);
  const rail=num(8,14);
  const tower=td(strip(down,true,kind,true),'rowspan="2"');
  const head=row(td(strip(across,false,kind,true),'colspan="4" '+pct(9)));
  const main=row(tower,td(inner(titleAt(181,43)),'colspan="2"'),tower);
  const end=row(td(mark,pct(12)),td(edition(116)));
  const mid=num(43,60);
  work=tbl(head+main+end+row(td(who(213),'colspan="4" '+pct(12),'p'))+head,border,space,kind,[rail,mid-rail,100-rail-mid,rail]);break
 }
 case 'subdivision':{
  w=num(92,98);h=num(87,98);
  const side=num(11,20);
  const region=(n,vertical)=>divide(5,vertical,n,vertical?side*3:n===4?76:315,vertical?235:n===4?38:48);
  const cap=(a,b)=>row(td(region(num(8,18),false),'colspan="3" '+pct(num(a,b))));
  const left=td(region(num(6,13),true)),right=td(region(num(5,12),true));
  const nest=tbl(row(td(mark,pct(17),reversed?'n':'p'))+row(td(titleAt(169,39),pad(4),'p'))+row(td(who(158),pct(17),'p')),minor,gap,kind);
  const core=tbl(row(left,td(nest),right),minor,gap,kind,[side,100-2*side,side]);
  work=tbl(cap(10,16)+row(td(core,'colspan="3"'))+row(td(region(4,false),pct(10)),td(edition(125)),td(region(4,false)))+cap(11,19),border,space,kind,[25,50,25]);break
 }
 }
 const styles=Object.entries(colors).map(([name,[bg,fg]])=>{
  const rules=surface==='native'?'':('table.'+name+'{'+relief(bg)+'}table.'+name+'>tbody>tr>td{border-color:'+tone(bg,-.47)+' '+tone(bg,.66)+' '+tone(bg,.66)+' '+tone(bg,-.47)+'}');
  return '.'+name+'{background-color:'+bg+';color:'+fg+'}'+rules
 }).join('');
 const stats={tables:(work.match(/<table /g)||[]).length,cells:(work.match(/<td[ >]/g)||[]).length};
 const css=`html{height:100%;display:grid;place-items:center}
body{margin:0;${frame?'width:100%;height:100%;':'width:min(100vw,76.923vh);height:min(130vw,100vh);'}font-family:"Times New Roman",Times,serif;font-size:min(.25vw,.19230769vh)}
main{width:${w}%;height:${h}%;margin:auto}
body{display:grid;grid-template:100% / 100%;place-items:center;-webkit-text-size-adjust:100%}
table{width:100%;height:100%;font-size:inherit;table-layout:fixed;border-style:outset;border-collapse:separate}
td{text-align:center;vertical-align:middle;font-size:inherit;overflow-wrap:anywhere;border-style:inset}
td[align=left]{text-align:left}
${[...borders].map(n=>'table[border="'+n+'"]{border-width:'+n+'em}').join('')}
${[...spaces].map(n=>'table[cellspacing="'+n+'"]{border-spacing:'+n+'em}').join('')}
h1{font-size:inherit;margin:20em 0 13em}p{margin:14em 0 0}
strong{line-height:1.02;display:block;text-wrap:balance}
${styles}
`;
 const contents=`<main id="art">${work}</main>
`;
 const source=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titleText} #${id} | TBD</title>
<style>
${css}</style>
</head>
<body bgcolor="${backdrop}" text="${ink}">
${contents}</body></html>`;
 return {html:source,css,contents,frame,typography,palette,bg:backdrop,fg:ink,bytes:byteLength(source),layout,border,space,surface,...stats}
}
