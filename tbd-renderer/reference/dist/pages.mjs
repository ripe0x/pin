import {gif,icons,globe,glass} from './web-art.mjs';
import {inkSets,pairName} from './palettes.mjs?v=6';
import {rng,validID,MAX_ID} from './render.mjs?v=7';

export const layouts=['Homepage','Directory','Webring'];
export const starts=['home','index','ring'];
export const pageColors=Object.keys(inkSets.pages);
export const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function sampleIDs(id){
 const num=BigInt(id),start=num<5n?1n:num>=MAX_ID-4n?MAX_ID-8n:num-4n;
 return Array.from({length:9},(_,i)=>String(start+BigInt(i)))
}
export function pageInk(project,id){
 return pairName({seed:project.seed,inkSet:'pages',pages:project.pages||{}},id,rng)
}
const json=value=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
const cache=new Map();
function artwork(fg,bg){
 const key=fg+bg;
 if(!cache.has(key)){
  const items={};
  for(const [k,mask] of Object.entries(icons))items[k]=gif(mask,fg,bg);
  items.sand=[0,1,2,3,4,5].map(n=>gif(glass(n),fg,bg));
  cache.set(key,items)
 }
 return cache.get(key)
}
// All navigation stays in the file. No window messaging, account access or network requests.
function navigatePages(config){
 const {ids,seed,fg,bg,sand,start,title}=config;
 let current=config.id,section=start;
 const $=id=>document.getElementById(id);
 const list=$('pick'),num=$('digits');
 const planet=$('world');
 function setID(id){
  if(!ids.includes(id))return;
  current=id;
  list.value=id;
  const digits=id.padStart(6,'0');
  num.replaceChildren(...Array.from(digits,x=>{
   const el=document.createElement('span');el.textContent=x;return el
  }));
  num.classList.toggle('many',digits.length>10);
  num.setAttribute('aria-label','Edition '+id);
  document.querySelectorAll('[data-id]').forEach(el=>el.textContent=id);
  planet.src=gif(globe(seed,id),fg,bg);
  planet.alt='Globe for edition '+id;
  document.title=title+' #'+id+' | TBD'
 }
 function show(key,focus=true){
  const next=$(key);
  if(!next||next.tagName!=='MAIN')return;
  section=key;
  for(const page of document.querySelectorAll('main'))page.hidden=page!==next;
  if(focus){next.focus({preventScroll:true});window.scrollTo(0,0)}
 }
 document.addEventListener('click',e=>{
  const link=e.target.closest('a');
  if(!link)return;
  e.preventDefault();
  const to=link.getAttribute('href').slice(1);
  if(['next','prev','random'].includes(to)){
   const step=to==='next'?1:to==='prev'?-1:1+Math.floor(Math.random()*(ids.length-1));
   setID(ids[(ids.indexOf(current)+step+ids.length)%ids.length]);
  }else show(to)
 });
 $('go').onclick=()=>setID(list.value);
 $('jump').addEventListener('submit',e=>{e.preventDefault();setID(list.value)});
 $('origin').onclick=()=>setID(config.id);
 let phase=0;
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)setInterval(()=>{
  if(section==='home'&&!document.hidden)$('glass').src=sand[++phase%sand.length]
 },620);
 setID(current);show(start,false)
}
export function renderPage(p,id,start='home',ids=sampleIDs(id)){
 if(!starts.includes(start)||!validID(id)||!ids.includes(id)||ids.some(v=>!validID(v)))throw Error('Invalid page or edition.');
 const palette=pageInk(p,id),[bg,fg]=inkSets.pages[palette],art=artwork(fg,bg);
 const title=p.title.trim()||'Untitled',artist=p.artist.trim()||'Anon';
 const work=escapeHTML(title),by=escapeHTML(artist);
 const config={seed:String(p.seed),id,ids,start,title,bg,fg,sand:art.sand};
 const size=title.length>95?1.6:title.length>48?2.05:title.length>24?2.45:title.length>12?3.15:3.8;
 const nav=(key,label)=>'<a href="#'+key+'">'+label+'</a>';
 const home=nav('home','Home'),index=nav('index','Directory'),ring=nav('ring','Webring');
 const info=nav('about','About this edition');
 const no='<span data-id>'+id+'</span>';
 const image=k=>'<img alt="" width="19" height="19" src="'+art[k]+'">';
 const main=k=>'<main tabindex="-1" id="'+k+'"'+(start===k?'':' hidden')+'>';
 const options=ids.map(v=>'<option value="'+v+'"'+(v===id?' selected':'')+'>#'+v+'</option>').join('');
 const src=`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;script-src 'unsafe-inline';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
<title>${work} #${id} | TBD</title>
<style>
html{color-scheme:light;background:${bg};color:${fg};font-size:clamp(16px,4.55vw,20px)}
body{margin:0 auto;max-width:40rem;padding:1.1em 1em;font-family:"Times New Roman",Times,serif;overflow-wrap:anywhere}
main:focus{outline:none}main[hidden]{display:none}a:link,a:visited{color:inherit}a:active{color:${bg};background:${fg}}
img{image-rendering:pixelated;vertical-align:middle}h1,h2,h3,p{margin:.75em 0}h1,h2{line-height:1.02}
h1.work{font-size:min(${size}em,${Math.min(15,size*4.6)}vw);margin:.15em 0;letter-spacing:-.042em;text-wrap:balance}
hr{margin:1.05em 0;border:0;border-top:1px solid ${fg}}
center hr{width:86%}tt,pre,code,.fixed{font: .84em "Courier New",monospace}
.address{font-size:.95em}address{margin-top:1em}pre{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.4}
#home{padding-top:.65em}#home .credit{font-size:1.25em;margin:.35em 0 .95em}
#home .notice{margin:.4em 0 .85em}#home .waiting{margin:1.4em 0 .55em}
#digits{display:inline-block;background:${fg};color:${bg};font:bold 1.14em/1.15 'Courier New',monospace;padding:2px;margin:.25em 0}
#digits span{display:inline-block;padding:.04em .13em .015em;border-right:1px solid ${bg}}#digits span:last-child{border-right:0}
#digits.many{font-size:.9em;max-width:95%}
.links{margin:1em 0;line-height:1.6}
#index h1{font-size:1.95em;letter-spacing:-.03em;margin:.32em 0}
#index .path{font-size:.84em;display:block;margin:.6em 0 1em}
table{width:100%;text-align:left;border-collapse:collapse;table-layout:fixed}th,td{padding:.34em .08em;vertical-align:middle;line-height:1.25}
th{border-bottom:1px solid;padding-bottom:.55em}th:first-child{width:1.7em}th:last-child{width:5.8em;text-align:right}
td:last-child{text-align:right;font-size:.85em}#index address{font-size:.92em}
#ring{padding-top:.55em}#ring h1{font-size:min(${size*.83}em,${Math.min(14,size*4.2)}vw);font-style:italic;letter-spacing:-.045em;margin:.22em 0;text-wrap:balance}
#ring .ringtitle{font:bold .9em "Courier New",monospace;letter-spacing:.28em;margin:.6em 0 1.2em}
#world{max-width:53vw;height:auto;aspect-ratio:1}
#ring .travel{margin:.65em 0;font-size:1.07em;line-height:1.7}
#ring select{font: .8em "Courier New",monospace;max-width:53%}#ring input{font: .8em Arial,sans-serif}
#ring form{margin:1em 0}small{font-size:.85em}
#about h2,#artist h2,#pending h2{font-size:2em;letter-spacing:-.03em}
@media(max-width:315px){body{padding:.65em}.travel{font-size:.9em!important}#index table{font-size:.94em}}
</style>
</head>
<body bgcolor="${bg}" text="${fg}" link="${fg}" vlink="${fg}">
${main('home')}
<center>
<h1 class="work">${work}</h1>
<p class="credit"><i>by ${nav('artist',by)}</i></p>
<hr>
<p class="waiting"><img id="glass" src="${art.sand[0]}" width="60" height="78" alt="Hourglass"></p>
<p class="notice"><b>Under construction</b></p>
<p>${info}</p>
<hr>
<p>TBD edition number<br><a href="#ring" title="Browse editions"><span id="digits">${id.padStart(6,'0')}</span></a></p>
<p class="links"><small>[ ${index} | ${ring} ]</small></p>
</center>
</main>
${main('index')}
<h1>Index of<br>/${work}/</h1>
<tt class="path">${nav('artist','~'+by)} / TBD / #${no}</tt>
<table cellpadding="3">
<thead><tr><th></th><th>Name</th><th>Type</th></tr></thead>
<tbody>
<tr><td>${image('up')}</td><td>${nav('artist','Parent Directory')}</td><td>Folder</td></tr>
<tr><td>${image('file')}</td><td>${nav('about','README.txt')}</td><td>Text</td></tr>
<tr><td>${image('page')}</td><td>${nav('home','index.html')}</td><td>Page</td></tr>
<tr><td>${image('folder')}</td><td>${nav('ring','editions/')}</td><td>Folder</td></tr>
<tr><td>${image('picture')}</td><td>${nav('pending','artwork')}</td><td><i>Pending</i></td></tr>
</tbody>
</table>
<hr><address>TBD &nbsp;/&nbsp; ${nav('home','Edition #'+no)}<br>A work by ${nav('artist',by)}</address>
</main>
${main('ring')}
<center>
<h1>${work}</h1>
<p class="ringtitle">WEBRING</p>
<a href="#next" title="Next edition"><img src="${gif(globe(p.seed,id),fg,bg)}" id="world" width="148" height="148" alt="Globe for edition ${id}"></a>
<p><b>Edition #${no}</b> &nbsp;by ${nav('artist',by)}</p>
<p class="travel">[ ${nav('prev','&lt; Prev')} | ${nav('random','Random')} | ${nav('next','Next &gt;')} ]</p>
<form id="jump"><label for="pick">Jump to </label><select id="pick">${options}</select> <input id="go" type="button" value="Go"> <input id="origin" type="button" value="Reset"></form>
<hr><small>[ ${home} | ${index} | ${nav('about','About TBD')} ]</small>
</center>
</main>
${main('about')}
<h2>README.txt</h2><hr>
<pre>${work}
by ${by}

TBD / Edition #${no}

This edition backs a new work before it's finished. The artist can publish the artwork to the edition when it's ready.

Until then, the artwork is TBD.

You can visit the other editions in the webring.</pre>
<hr><p>[ ${home} | ${index} | ${ring} ]</p>
</main>
${main('artist')}
<h2>~${by}</h2><hr><h3>Works</h3>
<ul><li>${nav('home',work)} <i>(unpublished)</i></li></ul>
<hr><address>${index} &nbsp; / &nbsp; ${ring}</address>
</main>
${main('pending')}
<h2>Awaiting artwork</h2><hr>
<p><i>${work}</i> by ${nav('artist',by)} hasn't been published yet.</p>
<p>${info}</p><hr><p>[ ${home} | ${index} | ${ring} ]</p>
</main>
<script>
${gif.toString()}
${globe.toString()}
(${navigatePages.toString()})(${json(config)});
<\/script>
</body></html>`;
 return {html:src,palette,bg,fg,bytes:new TextEncoder().encode(src).length}
}
