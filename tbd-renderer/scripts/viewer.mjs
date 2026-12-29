import fs from 'node:fs';
const read=s=>JSON.parse(fs.readFileSync('results/'+s+'.json'));
const img=(i,s)=>fs.readFileSync('results/'+s+'/'+i+'.svg').toString('base64');
const samples=read('cases').map(c=>({...c,evm:img(c.index,'svg'),ref:img(c.index,'reference')}));
const data={samples,summary:read('summary'),projects:read('projects'),controls:read('config').controls,stress:read('stress'),verification:read('comparison').summary};
const html=fs.readFileSync('viewer/template.html','utf8').replace('DATASET_HERE',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
fs.writeFileSync('results/solidity.html',html);
