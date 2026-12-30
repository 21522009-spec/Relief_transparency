const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),net=require('node:net')
const {spawn,execFileSync}=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const contracts=path.resolve(__dirname,'..','packages','contracts')
const ethers=require(path.join(contracts,'node_modules','ethers'))
const artifacts=path.join(contracts,'artifacts','contracts')
const fixtures=path.resolve(contracts,'..','circuits','test-vectors')
const file=path.resolve(__dirname,'../apps/web/public/blockchain-evidence.json')
const read=(p)=>JSON.parse(fs.readFileSync(p,'utf8'))
const defs={Groth16Verifier:'GeneratedReliefVerifier.sol',ReliefVerifierAdapter:'ReliefVerifierAdapter.sol',MockVND:'MockVND.sol',ReliefTreasury:'ReliefTreasury.sol'}
const artifact=n=>read(path.join(artifacts,defs[n],n+'.json'))
const ti=new ethers.Interface(artifact('MockVND').abi)
const ri=new ethers.Interface(artifact('ReliefTreasury').abi)
const s=read(path.join(fixtures,'public.synthetic.json')).map(BigInt), j=read(path.join(fixtures,'proof.synthetic.json'))
const proof={a:j.pi_a.slice(0,2),b:j.pi_b.slice(0,2).map(x=>x.slice(0,2)),c:j.pi_c.slice(0,2)}
const normal=x=>x.toLowerCase()
const pretty=x=>new Intl.NumberFormat('vi-VN').format(BigInt(x))
const title=x=>console.log('\n=== '+x+' ===')
let serial=0
async function rpc(url,method,params=[]){
 const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++serial,method,params}),signal:AbortSignal.timeout(6000)})
 assert.equal(res.ok,true,'HTTP '+res.status)
 return res.json()
}
const readRPC=async(u,m,p)=>{const r=await rpc(u,m,p);if(r.error)throw Error(r.error.message);return r.result}
const bal=async(u,token,holder)=>BigInt(await readRPC(u,'eth_call',[{to:token,data:ti.encodeFunctionData('balanceOf',[holder])},'latest']))
async function quorum(url,treasury,token,to,executor,mode){
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/)
 const check=[...s];if(mode==='wrong-amount')check[4]+=1n
 console.log('> JSON-RPC eth_call: ReliefTreasury.executeProposal(1, proof, publicSignals)')
 if(mode==='wrong-amount')console.log('  Giữ nguyên bằng chứng, chỉ đổi số tiền công khai thêm 1 rVND.')
 const result=await rpc(url,'eth_call',[{from:executor,to:treasury,data:ri.encodeFunctionData('executeProposal',[1,proof,check])},'latest'])
 const raw=result.error?.data
 const data=typeof raw==='string'?raw:(raw?.data??raw?.return)
 assert.match(data||'',/^0x[0-9a-f]+$/i)
 const decoded=ri.parseError(data)
 assert.equal(decoded?.name,mode==='wrong-amount'?'PublicSignalMismatch':'QuorumNotReached')
 console.log('  RPC trả lỗi:',JSON.stringify({code:result.error.code,data}))
 console.log('  Giải mã theo ABI:',decoded.name)
 const b=await bal(url,token,to);assert.equal(b,0n)
 console.log('  balanceOf(người nhận) = '+pretty(b)+' rVND. Không ghi giao dịch giải ngân.')
 return {name:decoded.name,data,balance:b.toString()}
}
async function audit(url,hash,token,treasury,to,beforeT,beforeR){
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/)
 console.log('> JSON-RPC eth_getTransactionReceipt('+hash+')')
 const q=await readRPC(url,'eth_getTransactionReceipt',[hash])
 assert.equal(q.status,'0x1');assert.equal(normal(q.to),normal(treasury))
 const hits=q.logs.filter(l=>normal(l.address)===normal(token)&&l.topics[0]===ti.getEvent('Transfer').topicHash)
 assert.equal(hits.length,1)
 const evt=ti.parseLog(hits[0])
 assert.equal(normal(evt.args[0]),normal(treasury));assert.equal(normal(evt.args[1]),normal(to));assert.equal(evt.args[2],s[4])
 const T=await bal(url,token,treasury),R=await bal(url,token,to)
 assert.equal(BigInt(beforeT)-T,evt.args[2]);assert.equal(R-BigInt(beforeR),evt.args[2])
 const out={hash,status:q.status,block:Number(BigInt(q.blockNumber)),token,treasury,recipient:to,amount:evt.args[2].toString(),beforeTreasury:beforeT,beforeRecipient:beforeR,afterTreasury:T.toString(),afterRecipient:R.toString()}
 console.log('  status = '+q.status+' (thành công), khối '+out.block)
 console.log('  Transfer: '+evt.args[0]+' -> '+evt.args[1])
 console.log('  Lượng chuyển: '+pretty(evt.args[2])+' rVND thử')
 console.log('> JSON-RPC eth_call: balanceOf(quỹ), balanceOf(người nhận)')
 console.log('  Quỹ: '+pretty(beforeT)+' -> '+pretty(T)+' rVND')
 console.log('  Người nhận: '+pretty(beforeR)+' -> '+pretty(R)+' rVND')
 return out
}
async function driver(){
 title('DEMO NT547: KIỂM CHỨNG TỪ TERMINAL')
 console.log('Chỉ Hardhat trên Windows; không truy cập blockchain công khai hoặc ví thật.')
 const socket=net.createServer()
 await new Promise((resolve,reject)=>socket.listen(0,'127.0.0.1',resolve).once('error',reject))
 const port=socket.address().port;await new Promise(resolve=>socket.close(resolve))
 const url='http://127.0.0.1:'+port
 const cli=path.join(contracts,'node_modules','hardhat','internal','cli','cli.js')
 const child=spawn(process.execPath,[cli,'node','--hostname','127.0.0.1','--port',String(port)],{cwd:contracts,windowsHide:true,stdio:'ignore',env:{...process.env,HARDHAT_DISABLE_TELEMETRY_PROMPT:'true'}})
 let provider
 try{
  let chain, who
  for(let i=0;i<42;i++){
   if(child.exitCode!==null)throw Error('Node vừa khởi chạy đã thoát.')
   try{chain=await readRPC(url,'eth_chainId',[]);who=await readRPC(url,'web3_clientVersion',[]);break}catch{await wait(250)}
  }
  assert.equal(chain,'0x7a69');assert.match(who,/hardhat/i)
  console.log('Node thử: '+url+' | Chain ID: 31337')
  provider=new ethers.JsonRpcProvider(url,31337,{batchMaxCount:1,cacheTimeout:-1})
  const [admin,proposer,guardian,a,b,c,d,e,donor,executor]=await Promise.all(Array.from({length:10},(_,i)=>provider.getSigner(i)))
  const deploy=async(name,args=[])=>{const z=artifact(name);const f=await new ethers.ContractFactory(z.abi,z.bytecode,admin).deploy(...args);return f.waitForDeployment()}
  const tx=async t=>(await t).wait()
  const v=await deploy('Groth16Verifier'),adapter=await deploy('ReliefVerifierAdapter',[await v.getAddress()]),token=await deploy('MockVND',[admin.address])
  const k=await token.getAddress()
  const treasury=await deploy('ReliefTreasury',[admin.address,proposer.address,guardian.address,[a.address,b.address,c.address,d.address,e.address],3,k,await adapter.getAddress(),true])
  const T=await treasury.getAddress(), to=ethers.getAddress(ethers.toBeHex(s[3],20))
  for(let i=0;i<7;i++)await tx(treasury.connect(proposer).createCampaign('ipfs://synthetic-no-PII',s[0]))
  await tx(token.mint(donor.address,s[4]));await tx(token.connect(donor).approve(T,s[4]));await tx(treasury.connect(donor).donate(7,k,s[4]))
  const end=(await provider.getBlock('latest')).timestamp+86400
  await tx(treasury.connect(proposer).createProposal(7,k,to,s[4],ethers.sha256(ethers.toUtf8Bytes('synthetic receipt')),s[5],end))
  const beforeT=await bal(url,k,T),beforeR=await bal(url,k,to)
  console.log('Ban đầu: quỹ '+pretty(beforeT)+' rVND; người nhận '+pretty(beforeR)+' rVND.')
  await tx(treasury.connect(a).approveProposal(1));await tx(treasury.connect(b).approveProposal(1))
  assert.equal((await treasury.proposals(1)).approvalCount,2n)
  await wait(2400)
  title('1. HAI LƯỢT DUYỆT: HỢP ĐỒNG NÓI GÌ?')
  const call=(args)=>execFileSync(process.execPath,[__filename,...args],{encoding:'utf8',windowsHide:true,timeout:20000})
  const q=call(['quorum',url,T,k,to,executor.address,'two'])
  process.stdout.write(q)
  await wait(4200)
  title('2. ĐỦ BA LƯỢT DUYỆT, NHƯNG SAI SỐ TIỀN')
  await tx(treasury.connect(c).approveProposal(1))
  assert.equal((await treasury.proposals(1)).approvalCount,3n)
  const m=call(['quorum',url,T,k,to,executor.address,'wrong-amount'])
  process.stdout.write(m)
  await wait(4200)
  title('3. GIAO DỊCH HỢP LỆ VÀ KIỂM CHỨNG ĐỘC LẬP')
  assert.equal(await adapter.verifyProof(proof,s),true)
  const sent=await tx(treasury.connect(executor).executeProposal(1,proof,s))
  console.log('Giao dịch vừa được gửi. Tiến trình khác chỉ đọc biên nhận và số dư:')
  const independent=call(['audit',url,sent.hash,k,T,to,beforeT.toString(),beforeR.toString()])
  process.stdout.write(independent)
    const transfers=(await readRPC(url,'eth_getLogs',[{address:k,fromBlock:'0x0',toBlock:'latest',topics:[ti.getEvent('Transfer').topicHash]}])).map(log=>{
    const parsed=ti.parseLog(log);
    return {transactionHash:log.transactionHash,blockNumber:Number(BigInt(log.blockNumber)),logIndex:Number(BigInt(log.logIndex)),from:parsed.args[0],to:parsed.args[1],amount:parsed.args[2].toString()};
  });
  const receipt=await readRPC(url,'eth_getTransactionReceipt',[sent.hash]);
  const result={schemaVersion:1,source:'isolated-hardhat-verification',capturedAt:new Date().toISOString(),chainId:31337,network:'Hardhat isolated test chain',token:k,treasury:T,recipient:to,campaignId:7,proposalId:1,amount:s[4].toString(),decimals:0,symbol:'rVND',transactionHash:sent.hash,blockNumber:sent.blockNumber,threshold:3,signerCount:5,approvals:3,status:'success',checks:{twoApprovalsRejected:true,wrongAmountRejected:true,groth16Verified:true,balancesMatched:true},balances:{treasuryBefore:beforeT.toString(),treasuryAfter:(await bal(url,k,T)).toString(),recipientBefore:beforeR.toString(),recipientAfter:(await bal(url,k,to)).toString()},transfers,receipt};
  fs.writeFileSync(file,JSON.stringify(result,null,2),{encoding:'utf8',flag:'w'})
  console.log('\nĐã lưu transcript kiểm chứng trong thư mục tmp của đồ án.')
 }finally{if(provider)provider.destroy();if(child.exitCode===null)child.kill()}
}
const [mode,...args]=process.argv.slice(2)
;(mode==='quorum'?quorum(...args):mode==='audit'?audit(...args):driver()).catch(e=>{console.error(e.stack??e);process.exitCode=1})

