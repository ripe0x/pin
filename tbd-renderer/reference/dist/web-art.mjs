// Hand drawn, two colour GIFs. Each row is a string of pixels.
// LZW literals with clear codes keep the encoder small enough for a local file.
export function gif(rows,fg,bg){
 const h=rows.length,w=rows[0].length;
 const pal=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
 const data=[71,73,70,56,57,97,w,0,h,0,128,0,0,...pal(bg),...pal(fg),44,0,0,0,0,w,0,h,0,0,2];
 const bits=rows.join(''),block=[];
 let a=0,n=0;
 function write(v){a|=v<<n;n+=3;if(n>=8){block.push(a&255);a>>=8;n-=8}}
 for(let i=0;i<bits.length;i++){if(!(i%2))write(4);write(bits[i]==='1'?1:0)}
 write(5);if(n)block.push(a);
 for(let i=0;i<block.length;i+=255)data.push(Math.min(255,block.length-i),...block.slice(i,i+255));
 data.push(0,59);
 return 'data:image/gif;base64,'+btoa(String.fromCharCode(...data))
}
export const icons={
 folder:[
 '0000000000000000','0000000000000000','0111111100000000','0100000111111110',
 '0100000000000010','0101111111111111','0110000000000001','0110000000000011',
 '0110000000000010','1100000000000010','1100000000000110','1100000000000100',
 '1111111111111100','0000000000000000','0000000000000000','0000000000000000'],
 file:[
 '0011111111100000','0010000001110000','0010000001011000','0010000001111100',
 '0010000000000100','0010111111100100','0010000000000100','0010111111100100',
 '0010000000000100','0010111111100100','0010000000000100','0010111100000100',
 '0010000000000100','0010000000000100','0011111111111100','0000000000000000'],
 up:[
 '0000000000000000','0000010000000000','0000110000000000','0001110000000000',
 '0011111111111000','0111111111111100','0011110000001100','0001110000001100',
 '0000110000001100','0000010000001100','0000000000001100','0000000000001100',
 '0000000000001100','0000000000000000','0000000000000000','0000000000000000'],
 picture:[
 '0000000000000000','0000000000000000','1111111111111111','1000000000000001',
 '1011000000000001','1011000000100001','1000000001110001','1000000011111001',
 '1000100111111101','1001111111111111','1011111111111111','1111111111111111',
 '1000000000000001','1111111111111111','0000000000000000','0000000000000000'],
 page:[
 '0011111111100000','0010000001110000','0010000001011000','0010000001111100',
 '0010000000000100','0010000010000100','0010010010100100','0010100100010100',
 '0010010100100100','0010001000000100','0010000000000100','0010111111100100',
 '0010000000000100','0010000000000100','0011111111111100','0000000000000000']
};
// The hourglass is a looping wait cursor. Its phase never measures progress.
export function glass(phase){
 const rows=[];
 for(let y=0;y<26;y++){
  let row='';
  for(let x=0;x<20;x++){
   const u=Math.abs(x-9.5),t=Math.min(y,25-y);
   const wall=t<6?7.5:Math.max(1.5,13.5-t);
   const rim=t<2||u===wall||t>=6&&u===wall+1;
   const sand=y<12?y>=4+phase&&u<wall-1.5:y>14?y>=22-phase+Math.floor(u*.55)&&t>=3&&u<wall-1:0;
   const stream=y>=10&&y<22-phase&&u<1&&((y-phase)%3);
   row+=(rim||sand||stream)?'1':'0'
  }
  rows.push(row)
 }
 return rows
}
// A low resolution, procedurally mapped globe. The project defines the
// land masses and each edition gives a distinct view of the same world.
export function globe(seed,id){
 let hash=17;
 for(const c of seed)hash=(Math.imul(hash,33)+c.codePointAt(0))>>>0;
 const a=hash/687000000,theta=Number(BigInt(id)%4093n)*2.399963229728653+a;
 const size=74,rows=[];
 for(let y=0;y<size;y++){
  let row='';
  for(let x=0;x<size;x++){
   const u=(x-36.5)/36,v=(y-36.5)/36,r=u*u+v*v;
   const z=Math.sqrt(Math.max(0,1-r)),l=Math.atan2(u,z)+theta,t=Math.asin(Math.max(-1,Math.min(1,v)));
   const h=Math.sin(l*3+a+Math.cos(4*t))*Math.cos(t*4-a)+.43*Math.cos(l*5-t*7+a)+.29*Math.sin(t*11+l*3)+.16*Math.cos(l*18+14*t+a)+.12*Math.sin(24*l-t*19);
   const shade=u*.68+v*.58-z*.72;
   const land=h>.13||Math.abs(t)>1.39;
   const grid=Math.abs(Math.sin(l*6))*z<.092||Math.abs(Math.sin(t*6))*z<.066;
   const dot=(x+y)%2===0;
   const ink=r<1&&(r>.938||grid||(land?shade>-.64||dot:shade>.33&&dot));
   row+=ink?'1':'0'
  }
  rows.push(row)
 }
 return rows
}
