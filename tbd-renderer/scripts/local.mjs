import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {Interface,concat,toBeHex,toQuantity} from 'ethers';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';

export const artifact=name=>JSON.parse(readFileSync('out/'+name+'.json'));
export const bind=(name,address)=>({name,address,iface:new Interface(artifact(name).abi)});
export const data=(c,fn,args=[])=>c.iface.encodeFunctionData(fn,args);
export const deployed={};

export async function withChain(callback){
  const socket=createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const {port}=socket.address();
  await new Promise(done=>socket.close(done));
  const binary=process.env.ANVIL || 'node_modules/@foundry-rs/anvil-linux-amd64/bin/anvil';
  const anvil=spawn(binary,['--host','127.0.0.1','--port',String(port),'--hardfork','cancun','--gas-limit','30000000','--prune-history','4','--silent'],{stdio:['ignore','ignore','inherit']});
  const url='http://127.0.0.1:'+port;
  let seq=0;
  const rpc=async (method,params=[])=>{
    const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({method,params,id:++seq,jsonrpc:'2.0'})});
    const {result,error}=await r.json();
    if(error)throw Error(method+' '+JSON.stringify(error).slice(0,500));
    return result
  };
  try{
    let accounts;
    for(let i=0;i<100;i++){
      if(anvil.exitCode!=null)throw Error('Anvil exited '+anvil.exitCode);
      try{accounts=await rpc('eth_accounts');break}catch{await delay(30)}
    }
    if(!accounts)throw Error('Cannot start local Anvil');
    const [from]=accounts;
    const opts={from,gas:toQuantity(29_000_000)};
    async function send(req){
      const id=await rpc('eth_sendTransaction',[{...opts,...req}]);
      let receipt;
      for(let i=0;i<500;i++){
        receipt=await rpc('eth_getTransactionReceipt',[id]);
        if(receipt)break;
        await delay(10)
      }
      if(!receipt)throw Error("Timed out waiting for receipt");
      if(Number(receipt.status)!==1)throw Error('Transaction reverted: '+JSON.stringify({to:req.to,data:req.data.slice(0,44),gasUsed:Number(receipt.gasUsed)}));
      return {gas:Number(receipt.gasUsed),address:receipt.contractAddress,logs:receipt.logs}
    }
    async function deploy(name,args=[]){
      const a=artifact(name);
      const c=bind(name,null);
      const receipt=await send({data:concat([a.bytecode,c.iface.encodeDeploy(args)])});
      const runtime=(await rpc('eth_getCode',[receipt.address,'latest'])).length/2-1;
      assert.equal(runtime,a.runtime);assert(runtime<=24576);
      deployed[name]={gas:receipt.gas,runtime,init:a.bytecode.length/2-1};
      c.address=receipt.address;
      return c
    }
    const tx=(c,fn,args=[],value=0n)=>send({to:c.address,data:data(c,fn,args),value:toQuantity(value)});
    const req=(c,fn,args)=>({...opts,to:c.address,data:data(c,fn,args)});
    async function call(c,fn,args=[]){
      const result=await rpc('eth_call',[req(c,fn,args),'latest']);
      return c.iface.decodeFunctionResult(fn,result)[0]
    }
    async function trace(c,fn,args=[]){
      const request=req(c,fn,args);
      const intrinsic=21000+Buffer.from(request.data.slice(2),'hex').reduce((v,b)=>v+(b?16:4),0);
      const tree=await rpc('debug_traceCall',[request,'latest',{tracer:'callTracer'}]);
      if(tree.error||!tree.output)throw Error(fn+' failed: '+JSON.stringify(tree).slice(0,500));
      const value=c.iface.decodeFunctionResult(fn,tree.output)[0];
      const gas=Number(tree.gasUsed);
      return {gas,intrinsic,value,tree};
    }
    return await callback({rpc,accounts,from,send,tx,call,deploy,trace})
  } finally{anvil.kill('SIGTERM')}
}
