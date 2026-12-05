"use strict";
// Temporary fork-test input only. Never publish signed payloads or submit transactions.
const fs=require("node:fs"),assert=require("node:assert/strict");
const {scan,normalize}=require("./scanner.cjs");
const RPC="https://ethereum-rpc.publicnode.com";
const SOURCE="https://api.uniswap.org/v2/orders?orderStatus=open&chainId=1&orderType=Dutch_V2&limit=50";
const hex=(v,max)=>typeof v==="string"&&/^0x(?:[0-9a-f]{2})+$/i.test(v)&&v.length<=max;
function choose(rows,scans,now){
 const by=new Map(rows.map(r=>[String(r?.orderHash).toLowerCase(),r]));
 for(const s of scans)for(const c of s.candidates){
  if(!c.window||c.window.start>now||c.window.end<=now||c.orders.length<2||c.orders.length>3)continue;
  const group=c.orders.map(id=>by.get(id));
  if(group.some(r=>!r||!hex(r.encodedOrder,131074)||!hex(r.signature,8194)))continue;
  const normalized=group.map(r=>normalize(r,s.scenario));
  if(normalized.some(x=>!x))continue;
  const tokens=[...new Set(normalized.flatMap(o=>[...o.changes.keys()]))];
  if(tokens.length<2||tokens.length>12)continue;
  return {count:group.length,tokens,orders:group.map(r=>r.encodedOrder),signatures:group.map(r=>r.signature),ids:c.orders,scenario:s.scenario};
 }
 return null;
}
async function request(url,options={}){
 const r=await fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("HTTP "+r.status);return r.json();
}
async function rpc(method,params){
 if(!["eth_chainId","eth_getBlockByNumber"].includes(method))throw Error("read only");
 const j=await request(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});if(j.id!==1||j.error||!j.result)throw Error("RPC unavailable");return j.result;
}
async function main(){
 if(process.argv.includes("--self-test")){
  assert.equal(choose([],[],0),null);
  assert.equal(choose([],[{candidates:[{window:{start:10,end:20},orders:["a","b"]}]}],5),null);
  assert.equal(choose([],[{candidates:[{window:{start:0,end:5},orders:["a","b"]}]}],5),null);
  assert.equal(choose([],[{candidates:[{window:{start:0,end:10},orders:["a","b"]}]}],5),null);
  assert.equal(hex("0xabc",99),false);assert.equal(hex("0xab",99),true);
  console.log(JSON.stringify({passed:6}));return;
 }
 const output=process.argv[2];if(!output)throw Error("missing private output path");
 if(await rpc("eth_chainId",[])!=="0x1")throw Error("chain mismatch");
 const data=await request(SOURCE);if(!Array.isArray(data.orders))throw Error("unexpected orders schema");
 const b=await rpc("eth_getBlockByNumber",["latest",false]);
 if(!/^0x[0-9a-f]+$/i.test(b.number)||!/^0x[0-9a-f]+$/i.test(b.timestamp)||!/^0x[0-9a-f]{64}$/i.test(b.hash))throw Error("invalid block");
 const now=Number(BigInt(b.timestamp));if(!Number.isSafeInteger(now)||Math.abs(Date.now()/1000-now)>120)throw Error("stale block");
 const scans=["conservative","decay_end"].map(s=>scan(data.orders,s,now));
 const c=choose(data.orders,scans,now);
 if(!c){console.log(JSON.stringify({status:"NO_ELIGIBLE_CURRENT_CANDIDATE",received:data.orders.length,counts:scans.map(s=>s.candidateCount),atomicSimulation:"NOT_PERFORMED"}));return;}
 const payload={...c,block:Number(BigInt(b.number)),blockHash:b.hash};
 for(let i=0;i<c.count;i++){payload["order"+i]=c.orders[i];payload["signature"+i]=c.signatures[i];}
 delete payload.orders;delete payload.signatures;
 fs.writeFileSync(output,JSON.stringify(payload),{mode:0o600,flag:"wx"});
 console.log(JSON.stringify({status:"CANDIDATE_CAPTURED_FOR_LOCAL_FORK",count:c.count,block:payload.block,scenario:c.scenario,atomicSimulation:"PENDING"}));
}
main().catch(e=>{console.error("CAPTURE_UNAVAILABLE:",e.message);process.exitCode=1;});
