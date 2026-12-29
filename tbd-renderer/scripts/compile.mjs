import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';

const paths = process.argv.slice(2);
const files=paths.length?paths:['src','bench'].flatMap(dir=>fs.readdirSync(dir,{recursive:true}).filter(s=>s.endsWith('.sol')).map(s=>dir+'/'+s));
const settings={
  optimizer:{enabled:true,runs:200},
  viaIR:true,
  evmVersion:'cancun',
  outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','storageLayout']}}
};
const sources=Object.fromEntries(files.map(file=>[file,{content:fs.readFileSync(file,'utf8')}]));
const input={language:'Solidity',settings,sources};
function imports(file){
  const resolved=file.replace(/^openzeppelin-contracts-upgradeable\/contracts\//,'@openzeppelin/contracts-upgradeable/')
    .replace(/^openzeppelin-contracts\/contracts\//,'@openzeppelin/contracts/').replace(/^solady\/utils\//,'solady/src/utils/');
  const local=/^(src|bench)\//.test(file);
  const dest=local?file:'node_modules/'+resolved;
  if(fs.existsSync(dest))return {contents:fs.readFileSync(dest,'utf8')};
  return {error:'Missing '+file}
}
const output=JSON.parse(solc.compile(JSON.stringify(input),{import:imports}));
for(const err of output.errors||[])console.error(err.formattedMessage);
if(output.errors?.some(e=>e.severity==='error'))process.exit(1);
fs.mkdirSync('out',{recursive:true});
for(const file of files)for(const [name,data] of Object.entries(output.contracts[file]??{})){
  if(!data.evm.bytecode.object)continue;
  const runtime=data.evm.deployedBytecode.object.length/2;
  console.log(name,runtime,'bytes runtime');
  if(runtime>24576)process.exitCode=1;
  fs.writeFileSync('out/'+name+'.json',JSON.stringify({name,compiler:solc.version(),settings,abi:data.abi,bytecode:'0x'+data.evm.bytecode.object,runtime,storageLayout:data.storageLayout}));
}
