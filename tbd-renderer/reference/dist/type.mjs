// Width estimates in thousandths of an em, rounded from the local
// Times-compatible Liberation Serif Bold advances. No font file or script
// is embedded in an edition. Browser line balancing handles the final breaks.
export const advances=new Map();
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

export function titleSize(text,width,height){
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
