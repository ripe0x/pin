export const palettes=[
 ['#c6d6ff','#102361','#254bff'],['#083f32','#fff6dd','#eaff36'],['#ffb994','#381b20','#ed2b08'],
 ['#faf0ac','#252414','#173de2'],['#17171c','#efefdf','#efff00'],['#faceda','#761934','#ef3131'],
 ['#2146b4','#e0eaff','#ffbd5c'],['#d5e4c4','#273615','#c44213'],['#f8f5ee','#242322','#ea4226'],
 ['#f45123','#201e19','#fff7e6'],['#532c55','#ffe4dd','#f59442'],['#c8f0ec','#173e47','#ec3964'],
 ['#462921','#f5dec3','#ff7737'],['#d7bbfa','#392444','#5f2bff'],['#f9eee3','#cf2115','#1530c4']
];

// Rotate through every palette once in each run of IDs. Use BigInt for uint256 IDs.
export function colorsFor(p,id,rng){
 if(!p.byId)return p.colors;
 const seed=rng(p.seed+'/palette');
 const start=Math.floor(seed()*palettes.length), stride=[1,2,4,7,8,11,13,14][Math.floor(seed()*8)];
 return palettes[(start+Number(BigInt(id)%BigInt(palettes.length))*stride)%palettes.length]
}

// The paper, text, outer ink and middle ink are explicit colors. The
// innermost contour repeats the type color, even on a two stroke frame.
export const webPalettes={
 Hyperlink: ['#ffffff','#0000ee','#551a8b','#ff0000'],
 Desktop:   ['#c0c0c0','#000080','#ffffff','#666666'],
 Webring:   ['#000080','#ffff00','#00ffff','#ffffff'],
 Guestbook: ['#000000','#00ff00','#ff00ff','#00ffff'],
 Homepage:  ['#ffff99','#000000','#ff0000','#0000ee'],
 Chatroom:  ['#00ffff','#000066','#ff00ff','#0000ff'],
 'Dial up': ['#008080','#ffffff','#000033','#00ffff'],
 Hotlist:   ['#0000ff','#ffffff','#ff00ff','#ffff00'],
 'Fan club':['#ff99cc','#330066','#cc0066','#6600cc']
};
export const webNames=Object.keys(webPalettes);
// The initial gallery has one example of each palette.
const order=['Fan club','Homepage','Dial up','Guestbook','Webring','Desktop','Hyperlink','Hotlist','Chatroom'];
export function webName(p,id,rng){
 if(p.inkSet)return pairName(p,id,rng);
 const web=p.web||{};
 if(!web.byId&&web.colors)return 'Custom';
 if(!web.byId&&web.palette)return web.palette;
 const random=rng(p.seed+'/web/970');
 const start=Math.floor(random()*9);
 const step=[1,2,4,5,7,8][Math.floor(random()*6)];
 return order[(start+(web.byId?Number(BigInt(id)%9n)*step:0))%9]
}
export function resolveWeb(p,id,rng){
 const name=webName(p,id,rng);
 if(p.inkSet){
  const [paper,ink]=inkSets[p.inkSet][name];
  return {...p,webName:name,colors:[paper,ink,ink],lineColor:'Ink',accent:false}
 }
 return {...p,webName:name,colors:name==='Custom'?p.web.colors:webPalettes[name],lineColor:p.web?.lineColor||'Indexed'}
}

// Only one ink is used throughout the SVG, including all the text.
export const inkSets={
 browser:{
  'Link':['#ffffff','#0000ee'],
  'Silver':['#c0c0c0','#0000ee'],
  'Visited':['#ffffff','#551a8b']
 },
 pages:{
  'Lemon':['#ffff99','#0000ee'],
  'Yellow':['#ffff00','#000000'],
  'Navy':['#000080','#ffff00'],
  'Teal':['#008080','#ffffff'],
  'Maroon':['#ffffcc','#800000'],
  'Aqua':['#ccffff','#000080'],
  'Link':['#ffffff','#0000ee'],
  'Silver':['#c0c0c0','#000080'],
  'Visited':['#ffccff','#551a8b']
 }
};
const sequence={browser:[1,0,2,1,1,2,0,0,0],pages:[7,1,3,2,6,4,0,8,5]};
export const choices=p=>p.inkSet?Object.keys(inkSets[p.inkSet]):webNames;
export function pairName(p,id,rng){
 const v=p[p.inkSet]||{},names=choices(p);
 if(!v.byId&&v.palette)return v.palette;
 const r=rng(p.seed+'/web/970');
 const index=sequence[p.inkSet][Math.floor(r()*9)];
 const step=[1,2,4,5,7,8][Math.floor(r()*6)];
 const offset=v.byId?Number(BigInt(id)%BigInt(names.length))*step:0;
 return names[(index+offset)%names.length]
}
export const galleryMode=p=>p.inkSet||(p.earlyWeb?'bright':'original');
export function applyMode(projects,mode){
 for(const p of projects){
  p.inkSet=Object.hasOwn(inkSets,mode)?mode:'';
  p.earlyWeb=mode!=='original'
 }
 return projects
}
// Upgrade old local galleries once. Switching modes never clears earlier edits.
export function upgradeGallery(projects,requested){
 if(['browser','pages','bright','original'].includes(requested))return applyMode(projects,requested);
 if(projects.every(p=>p.inkSet===undefined))return applyMode(projects,'browser');
 return projects
}
