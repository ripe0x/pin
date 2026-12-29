// Place three complete and unchanged contract drawings on the same page.
import fs from 'node:fs';
import {Resvg} from '@resvg/resvg-js';
const samples=[60,54,159];
const page=samples.map((i,j)=>{
 const card=fs.readFileSync('results/svg/'+i+'.svg','utf8');
 return '<g transform="translate('+(j*412)+' 0)">'+card.replace(/^<svg [^>]+>/,'').replace(/<\/svg>$/,'')+'</g>';
}).join('');
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1224" height="520" viewBox="0 0 1224 520"><rect width="1224" height="520" fill="#fff"/>'+page+'</svg>';
const png=new Resvg(svg,{font:{serifFamily:'Liberation Serif',monospaceFamily:'Liberation Mono',defaultFontFamily:'Liberation Serif'}}).render().asPng();
fs.writeFileSync(process.argv[2]||'results/preview.png',png)
