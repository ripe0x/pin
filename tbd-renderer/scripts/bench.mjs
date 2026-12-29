import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ZeroAddress,parseEther,keccak256,toUtf8Bytes} from 'ethers';
import {artifact,bind,data,deployed,withChain} from './local.mjs';
import {examples,subjects,reference} from './fixtures.mjs';

const output=process.env.OUTPUT || 'results';
for(const dir of ['svg','reference'])mkdirSync(output+'/'+dir,{recursive:true});
const save=(name,value)=>writeFileSync(output+'/'+name+'.json',JSON.stringify(value,null,2)+'\n');
const stats=xs=>{
  const a=xs.slice().sort((x,y)=>x-y);
  return {min:a[0],median:(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2,p95:a[Math.ceil(a.length*0.95)-1],max:a.at(-1)}
};
const description='An edition in progress.';
const pending='ipfs://collection-card';
const published='ipfs://finished-work';
const payment=parseEther('0.001');
const parse=(prefix,uri)=>{
  assert(uri.startsWith(prefix));
  return Buffer.from(uri.slice(prefix.length),'base64').toString('utf8');
};
const metadata=uri=>JSON.parse(parse('data:application/json;base64,',uri));
const image=json=>parse('data:image/svg+xml;base64,',json.image);
const cases=[],projects=[],controls={},stress=[];
const digest=s=>keccak256(toUtf8Bytes(s));
const sampleCount=Number(process.env.SAMPLE || subjects.length);
const csv=(s)=>'"'+String(s).replaceAll('"','""')+'"';

await withChain(async ({rpc,from,accounts,deploy,call,trace,tx})=>{
  async function limitedRead(token,id,cap,expected){
    let returned;
    try{
      returned=await rpc('eth_call',[{from,to:token.address,gas:'0x'+cap.toString(16),data:data(token,'tokenURI',[id])},'latest']);
    } catch(e){
      if(!/revert|out of gas|outofgas|gas limit/i.test(e.message))throw e;
      return false
    }
    assert.equal(token.iface.decodeFunctionResult('tokenURI',returned)[0],expected);
    return true
  }
  const frames=await deploy('SilverFrames'),type=await deploy('SilverType');
  const art=await deploy('SilverArt',[frames.address,type.address]);
  const impl=await deploy('TBD'),stock=await deploy('TBDRenderer'),silver=await deploy('TBDRendererSilver',[art.address]);
  const setup=async renderer=>deploy('TBDFactory',[from,impl.address,renderer.address,ZeroAddress,0]);
  const baseFactory=await setup(stock),factory=await setup(silver);
  console.log(deployed);
  const terms=title=>({
    name:title,symbol:'TBD',artist:from,feeRecipient:ZeroAddress,earlyPrice:payment,minPublicPrice:payment,
    minCopies:1,earlyLimit:0,cap:0,publicAllotment:100,maxPerAddress:0,
    windowStart:0,windowLength:604800,streamLength:2592000,advanceBps:2000,feeBps:0,royaltyBps:500
  });
  async function create(standard,p,check=false){
    const f=standard?baseFactory:factory;
    const creation=await tx(f,'create',[terms(p.title)]);
    const log=creation.logs.filter(l=>l.address.toLowerCase()===f.address.toLowerCase()).map(l=>f.iface.parseLog(l)).find(l=>l?.name==='ProjectCreated');
    const token=bind('TBD',log.args.project),rend=bind(standard?'TBDRenderer':'TBDRendererSilver',log.args.renderer);
    const set=(await tx(rend,'setProject',[description,pending])).gas;
    const collection=await call(token,'contractURI');
    assert.equal(metadata(collection).image,pending);
    await assert.rejects(call(token,'tokenURI',[1]),/revert/);
    let card=0;
    if(!standard){
      if(check) {
        for(const s of [' '.repeat(4),'W'.repeat(73),'bad\x01'])await assert.rejects(call(rend,'configureCard',[s,p.seed]),/revert/);
      }
      card=(await tx(rend,'configureCard',[p.artist,p.seed])).gas;
      assert.equal(await call(token,'contractURI'),collection);
      assert.equal(await call(rend,'published'),false);
      assert.equal(await call(rend,'firstPublishedAt'),0n);
      await assert.rejects(call(rend,'configureCard',[p.artist,p.seed]),/revert/);
    }
    const activate=(await tx(token,'activate',[from])).gas;
    const mint=(await tx(token,'mint',[1],payment)).gas;
    const second=(await tx(token,'mint',[1],payment)).gas;
    return {token,rend,gas:{create:creation.gas,setProject:set,configureCard:card,activate,firstMint:mint,nextMint:second}}
  }
  // Paired control uses two fresh factories, the same terms, and the same calls.
  for(const standard of [true,false]){
    const p=subjects[6];
    const {token,rend,gas}=await create(standard,p,true);
    const before=await trace(token,'tokenURI',[1]);
    const ret=metadata(before.value);
    assert.equal(ret.attributes[1].value,'Pending');
    if(standard)assert.equal(ret.image,pending);
    else assert.equal(image(ret),reference(p,'1').ref);
    assert.equal(before.gas,(await tx(token,'tokenURI',[1])).gas);
    gas.pendingRead=before.gas;
    gas.transfer=(await tx(token,'transferFrom',[from,accounts[1],1])).gas;
    assert.equal(await call(token,'tokenURI',[1]),before.value);
    gas.publish=(await tx(rend,'setArtwork',[published,''])).gas;
    const after=await trace(token,'tokenURI',[1]);
    assert.equal(metadata(after.value).image,published);
    assert.equal(metadata(after.value).attributes[1].value,'Published');
    gas.publishedRead=after.gas;
    await tx(rend,'setArtwork',['','']);
    assert.equal(await call(token,'tokenURI',[1]),before.value);
    assert((await call(rend,'firstPublishedAt'))>0n);
    await tx(rend,'setArtwork',['','ipfs://animation']);
    const anim=metadata(await call(token,'tokenURI',[1]));
    assert.equal(anim.animation_url,'ipfs://animation');assert.equal(anim.image,undefined);
    await tx(rend,'setArtwork',[published,'']);
    await tx(rend,'lockArtwork');
    await assert.rejects(call(rend,'setArtwork',['','']),/revert/);
    controls[standard?'stock':'silver']=gas
  }
  console.log('Controls',controls);
  for(const key of ['firstMint','nextMint','transfer'])assert.equal(controls.stock[key],controls.silver[key]);
  const t=artifact('TBD');
  save('config',{compiler:t.compiler,settings:t.settings,client:await rpc('web3_clientVersion'),deployed,controls,description,pending,published,terms:JSON.parse(JSON.stringify(terms('sample'),(k,v)=>typeof v==='bigint'?v.toString():v)),payment:String(payment)});
  for(const [projectIndex,p] of subjects.slice(0,sampleCount).entries()){
    const {token,rend,gas}=await create(false,p);
    const batch=examples.filter(c=>c.projectIndex===projectIndex);
    const max=Number(batch.at(-1).id);
    let minted=2;
    while(minted<max){
      const n=Math.min(max-minted,900);
      await tx(token,'mint',[n],payment*BigInt(n));minted+=n
    }
    assert.equal(await call(token,'totalSupply'),BigInt(max));
    for(const ex of batch){
      const {index,ref,id,title,artist,seed,...rest}=ex;
      const args=[seed,title,artist,id];
      const [raw,full]=await Promise.all([trace(art,'svg',args),trace(token,'tokenURI',[id])]);
      const json=metadata(full.value);
      assert.equal(json.description,description);assert.equal(json.name,title+' #'+id);
      assert.equal(json.attributes[0].value,'Early');assert.equal(json.attributes[1].value,'Pending');
      const svg=image(json);
      assert.equal(svg,raw.value,'raw and tokenURI differ');
      if(index%9===0){
        assert.equal(raw.gas,(await tx(art,'svg',args)).gas);
        assert.equal(full.gas,(await tx(token,'tokenURI',[id])).gas);
        assert.equal(full.value,await call(token,'tokenURI',[id]));
      }
      const readAt2m=await limitedRead(token,id,2_000_000,full.value);
      const readAt3m=await limitedRead(token,id,3_000_000,full.value);
      assert(readAt3m);
      const same=svg===ref;
      if(!same)console.warn('DIFF',index,svg.length,ref.length);
      const calls=raw.tree.calls;
      const child=c=>Number(calls.find(x=>x.to.toLowerCase()===c.address.toLowerCase()).gasUsed);
      const row={index,projectIndex,id,title,artist,seed,...rest,readAt2m,readAt3m,bytes:Buffer.byteLength(svg),uriBytes:Buffer.byteLength(full.value),
        svgGas:raw.gas,svgIntrinsic:raw.intrinsic,frameInternalGas:child(frames),typeInternalGas:child(type),
        tokenURIGas:full.gas,tokenURIIntrinsic:full.intrinsic,same,hash:digest(svg),refHash:digest(ref)};
      cases.push(row);
      writeFileSync(output+'/svg/'+index+'.svg',svg);
      writeFileSync(output+'/reference/'+index+'.svg',ref)
    }
    gas.publish=(await tx(rend,'setArtwork',[published,''])).gas;
    const live=await trace(token,'tokenURI',[p.ids[0]]);
    assert.equal(metadata(live.value).image,published);
    gas.publishedRead=live.gas;
    projects.push({projectIndex,title:p.title,artist:p.artist,seed:p.seed,minted,...gas});
    console.log('Project',projectIndex+1, p.title.slice(0,20),'minted',minted,'checked',cases.length);
    save('cases',cases);save('projects',projects)
  }
  // Beyond the gallery. Test difficult text and wide IDs without minting 2^256 editions.
  for(const [label,title,artist,id] of [
    ['long Latin','W'.repeat(180),'W'.repeat(72),41n],
    ['max ID','Intervals','ripe',(1n<<256n)-1n],
    ['Unicode','星'.repeat(180),'🎨'.repeat(72),(1n<<256n)-1n],
    ['escaping','<&"\' > <script>','<b>&"\'',255n],
    ['accents','L’été à São Paulo','Zoë',67n],
    ['mixed','In the Garden of Forking Paths','Studio & Co',123456789n]
  ]){
    const seed='0xa66d410a';
    const {gas,value}=await trace(art,'svg',[seed,title,artist,id]);
    assert(!value.includes('<script>')&&!value.includes('<b>'));
    assert.equal(value,await call(art,'svg',[seed,title,artist,id]));
    const ref=reference({seed,title,artist},String(id)).ref;
    stress.push({label,svgGas:gas,bytes:Buffer.byteLength(value),same:ref===value});
    if(label==='Unicode'||label==='long Latin'){
      const {token}=await create(false,{seed,title,artist});
      const full=await trace(token,'tokenURI',[1]);
      assert.equal(image(metadata(full.value)),await call(art,'svg',[seed,title,artist,1]));
      stress.at(-1).tokenURIGasAtId1=full.gas;
      stress.at(-1).readAt3m=await limitedRead(token,1,3_000_000,full.value);
      stress.at(-1).readAt5m=await limitedRead(token,1,5_000_000,full.value)
    }
  }
  save('stress',stress);
  const statsOf=(rows,keys)=>Object.fromEntries(keys.map(k=>[k,stats(rows.map(c=>c[k]))]));
  const shared=['SilverType','SilverArt','SilverFrames','TBDRendererSilver'].reduce((v,name)=>v+deployed[name].gas,0);
  const summary={tested:cases.length,readAt2m:cases.filter(c=>c.readAt2m).length,readAt3m:cases.filter(c=>c.readAt3m).length,identical:cases.filter(c=>c.same).length,shared,incremental:shared-deployed.TBDRenderer.gas,
    cards:statsOf(cases,['svgGas','tokenURIGas','bytes','uriBytes','frameInternalGas','typeInternalGas']),
    projects:statsOf(projects,['configureCard','create','firstMint','nextMint','publishedRead']),
    byMotif:Object.fromEntries([...new Set(cases.map(c=>c.motif))].map(k=>[k,statsOf(cases.filter(c=>c.motif===k),['cells','tokenURIGas'])]))};
  save('summary',summary);
  const keys=Object.keys(cases[0]);
  writeFileSync(output+'/cases.csv',[keys.join(','),...cases.map(c=>keys.map(k=>csv(c[k])).join(','))].join('\n')+'\n');
  console.log(JSON.stringify({...summary,byMotif:undefined}),stress);
  assert.equal(summary.tested,summary.identical)
})
