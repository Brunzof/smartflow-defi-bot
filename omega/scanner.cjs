"use strict";
// SMARTFLOW Omega: research-only, no signing, no transaction submission.
// Partial ABI header inspection only; not signature or full ABI validation.
function orderWindow(row,now){
 try{
   const hex=row.encodedOrder;
   if(typeof hex!=="string"||!/^0x[0-9a-f]+$/i.test(hex)||hex.length>131074||(hex.length-2)%64!==0)return {reason:"invalid_encoded_order"};
   const size=(hex.length-2)/2;
   const word=offset=>{if(!Number.isSafeInteger(offset)||offset<0||offset%32||offset+32>size)throw Error("offset");return hex.slice(2+2*offset,66+2*offset).toLowerCase();};
   const num=offset=>{const n=BigInt("0x"+word(offset));if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error("range");return Number(n);};
   const address=offset=>{const w=word(offset);if(!/^0{24}[0-9a-f]{40}$/.test(w))throw Error("address");return "0x"+w.slice(24);};
   const root=num(0);if(root!==32)return {reason:"unexpected_abi_root"};
   const info=root+num(root);
   if(info<root+256||info+192>size)return {reason:"unexpected_info_offset"};
   const reactor=address(info),maker=address(info+32),deadline=num(info+96),validation=address(info+128);
   if(reactor!=="0x00000011f84b9aa48e5f8aa8b9897600006289be"||maker!==String(row.swapper).toLowerCase())return {reason:"reactor_or_maker_mismatch"};
   if(validation!=="0x"+"0".repeat(40))return {reason:"custom_validation_unsupported"};
   const c=row.cosignerData;
   if(!c||!Number.isSafeInteger(c.decayStartTime)||!Number.isSafeInteger(c.decayEndTime)||c.decayEndTime<c.decayStartTime||deadline<c.decayEndTime)return {reason:"invalid_time_window"};
   if(deadline<=now)return {reason:"expired_order"};
   // Exclude the exclusive interval entirely, including the boundary second.
   const publicFrom=c.decayStartTime+1;
   if(publicFrom>deadline)return {reason:"empty_public_window"};
   return {deadline,publicFrom,reactor,nonce:BigInt('0x'+word(info+64)).toString()};
 }catch{return {reason:"invalid_encoded_header"};}
}
function commonWindow(group,scenario,now){
 const start=Math.max(now,...group.map(o=>scenario==="decay_end"?Math.max(o.end,o.window.publicFrom):o.window.publicFrom));
 const end=Math.min(...group.map(o=>o.window.deadline));
 return start<=end?{start,end,seconds:end-start,status:"UNVERIFIED_TIME_WINDOW"}:null;
}
function normalize(row, scenario, reject=()=>{}) {
  const no=reason=>{reject(reason);return null;};
  const addr = x => typeof x === "string" && /^0x[0-9a-f]{40}$/i.test(x) && !/^0x0{40}$/i.test(x) && !/^0xe{40}$/i.test(x) ? x.toLowerCase() : null;
  const amount = x => {if(typeof x !== "string" || !/^[0-9]{1,78}$/.test(x)) throw Error("amount"); const n=BigInt(x); if(n<=0n || n>=2n**256n) throw Error("range");return n;};
  try {
    if(!row || row.type!=="Dutch_V2") return no("unsupported_type");
    if(row.orderStatus!=="open" || row.chainId!==1) return no("status_or_chain");
    if(typeof row.orderHash!=="string" || !/^0x[0-9a-f]{64}$/i.test(row.orderHash) || !addr(row.swapper)) return no("identity");
    const c=row.cosignerData;
    if(!c || !Number.isSafeInteger(c.decayStartTime) || !Number.isSafeInteger(c.decayEndTime) || c.decayStartTime<0 || c.decayEndTime<c.decayStartTime) return no("missing_or_invalid_decay");
    let i=row.effectiveInput, outputs=row.effectiveOutputs;
    // Effective fields are optional. Reconstruct only from explicit, complete override data.
    const override=(o,v)=>{
      if(!o || typeof v!=="string" || !/^[0-9]{1,78}$/.test(v) || BigInt(v)>=2n**256n) throw Error("override");
      return {...o,startAmount:BigInt(v)===0n?o.startAmount:v};
    };
    if(i===undefined && row.input && c.inputOverride!==undefined) i=override(row.input,c.inputOverride);
    if(outputs===undefined && Array.isArray(row.outputs) && Array.isArray(c.outputOverrides) && row.outputs.length===c.outputOverrides.length) outputs=row.outputs.map((o,k)=>override(o,c.outputOverrides[k]));
    if(!i || !Array.isArray(outputs) || !outputs.length) return no("missing_effective_amounts");
    const pick=(o,input)=>{const a=amount(o.startAmount),b=amount(o.endAmount);return scenario==="decay_end" ? b : input ? (a<b?a:b) : (a>b?a:b);};
    const token=addr(i.token); if(!token) return no("unsupported_input_token");
    const changes=new Map([[token,pick(i,true)]]);
    for(const o of outputs){const t=addr(o.token);if(!t || !addr(o.recipient)) return no("unsupported_output_or_recipient");changes.set(t,(changes.get(t)||0n)-pick(o,false));}
    return {id:row.orderHash.toLowerCase(),maker:addr(row.swapper),end:c.decayEndTime,changes,inputToken:token,maxInput:(amount(i.startAmount)>amount(i.endAmount)?amount(i.startAmount):amount(i.endAmount)).toString()};
  } catch {return no("invalid_amount_or_override");}
}
function scan(rows,scenario,now=null) {
  if(!["conservative","decay_end"].includes(scenario)) throw Error("scenario");
  if(!Array.isArray(rows)||rows.length>50) throw Error("unexpected order page");
  const counts=new Map();
  for(const r of rows){const id=String(r?.orderHash).toLowerCase();counts.set(id,(counts.get(id)||0)+1);}
  const rejected={};
  const reject=reason=>{rejected[reason]=(rejected[reason]||0)+1;};
  const orders=[];
  for(const r of rows){
    if(counts.get(String(r?.orderHash).toLowerCase())!==1){reject("duplicate_hash");continue;}
    const o=normalize(r,scenario,reject);if(!o)continue;
    if(now!==null){const w=orderWindow(r,now);if(w.reason){reject(w.reason);continue;}o.window=w;}
    orders.push(o);
  }
  const candidates=[];let examined=0, candidateCount=0;
  function check(group){
    examined++;
    if(new Set(group.map(o=>o.maker)).size!==group.length) return;
    const net=new Map(),funded=new Set(),owed=new Set();
    for(const o of group)for(const [token,n] of o.changes){net.set(token,(net.get(token)||0n)+n);if(n>0n)funded.add(token);if(n<0n)owed.add(token);}
    if([...funded].some(t=>!owed.has(t)) || [...owed].some(t=>!funded.has(t))) return;
    // Require one connected group of mutually related orders.
    const reachable=new Set([0]);for(let p=0;p<group.length;p++)for(let a=0;a<group.length;a++)if(reachable.has(a))for(let b=0;b<group.length;b++)if([...group[a].changes].some(([t,n])=>n*(group[b].changes.get(t)||0n)<0n))reachable.add(b);
    if(reachable.size!==group.length || [...net.values()].some(n=>n<0n) || ![...net.values()].some(n=>n>0n))return;
    const window=now===null?null:commonWindow(group,scenario,now);
    if(now!==null&&!window)return;
    candidateCount++;if(candidates.length<100)candidates.push({window,orders:group.map(o=>o.id),notBeforeDecayEnd:Math.max(...group.map(o=>o.end)),grossResidualRaw:Object.fromEntries([...net].filter(([,n])=>n>0n).map(([t,n])=>[t,n.toString()])),status:"UNVERIFIED_MATH_ONLY"});
  }
  for(let i=0;i<orders.length;i++)for(let j=i+1;j<orders.length;j++){check([orders[i],orders[j]]);for(let k=j+1;k<orders.length;k++)check([orders[i],orders[j],orders[k]]);}
  return {scenario,received:rows.length,accepted:orders.length,examined,rejected,candidateCount,candidates,displayCap:100,realizedProfit:null,netProfit:null};
}
function selfTest(){
 const token=n=>"0x"+n.toString(16).padStart(40,"0"), hash=n=>"0x"+n.toString(16).padStart(64,"0");
 const order=(id,a,b,x,y,end=y)=>({type:"Dutch_V2",orderStatus:"open",chainId:1,orderHash:hash(id),swapper:token(id+20),effectiveInput:{token:token(a),startAmount:String(x),endAmount:String(x)},effectiveOutputs:[{token:token(b),recipient:token(id+20),startAmount:String(y),endAmount:String(end)}],cosignerData:{decayStartTime:100,decayEndTime:200}});
 const a=order(1,1,2,10000,300),b=order(2,2,3,300,9970),c=order(3,3,1,9970,9950);
 let count=0;const eq=(a,b)=>{if(a!==b)throw Error(`test ${count+1}: ${a} != ${b}`);count++;};
 eq(scan([a,b,c],"conservative").candidates[0].grossResidualRaw[token(1)],"50");
 eq(scan([a,b],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10001)],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10000)],"conservative").candidates.length,0);
 eq(scan([a,b,{...c,chainId:8453}],"conservative").accepted,2);
 eq(scan([a,b,c,c],"conservative").accepted,2);
 eq(scan([a,b,{...c,orderStatus:"filled"}],"conservative").accepted,2);
 eq(scan([a,b,{...c,swapper:a.swapper}],"conservative").candidates.length,0);
 eq(scan([a,b,{...c,effectiveOutputs:[...c.effectiveOutputs,{token:token(4),recipient:token(33),startAmount:"1",endAmount:"1"}]}],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10010,9950)],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10010,9950)],"decay_end").candidates.length,1);
 eq(scan([a,b,{...c,effectiveInput:undefined}],"conservative").accepted,2);
 eq(scan([a,b,{...c,effectiveInput:{...c.effectiveInput,startAmount:"0"}}],"conservative").accepted,2);
 eq(scan([a,b,c],"conservative").realizedProfit,null);
 const raw={...c,input:c.effectiveInput,outputs:c.effectiveOutputs,effectiveInput:undefined,effectiveOutputs:undefined,cosignerData:{...c.cosignerData,inputOverride:"0",outputOverrides:["9955"]}};
 eq(scan([a,b,raw],"conservative").candidates[0].grossResidualRaw[token(1)],"45");
 eq(scan([a,b,{...raw,cosignerData:{...raw.cosignerData,outputOverrides:[]}}],"conservative").rejected.missing_effective_amounts,1);
 eq(scan([a,b,{...c,cosignerData:undefined}],"conservative").rejected.missing_or_invalid_decay,1);
 eq(scan([a,b,c,c],"conservative").rejected.duplicate_hash,2);
 eq(scan([a,b,c],"conservative").candidateCount,1);
 eq(scan([null],"conservative").rejected.unsupported_type,1);
 const word=n=>BigInt(n).toString(16).padStart(64,"0");
 const reactor="00000011f84b9aa48e5f8aa8b9897600006289be";
 const encoded=(maker,deadline)=>"0x"+[word(32),word(256),...Array(7).fill(word(0)),reactor.padStart(64,"0"),maker.slice(2).padStart(64,"0"),word(1),word(deadline),word(0),word(192),word(0)].join("");
 const live=(r,deadline=250)=>({...r,encodedOrder:encoded(r.swapper,deadline)});
 eq(orderWindow(live(a),150).deadline,250);
 eq(orderWindow(live(a),250).reason,"expired_order");
 eq(orderWindow(live(a,199),150).reason,"invalid_time_window");
 eq(orderWindow({...live(a),swapper:b.swapper},150).reason,"reactor_or_maker_mismatch");
 eq(orderWindow({...a,encodedOrder:"0x00"},150).reason,"invalid_encoded_order");
 eq(scan([live(a),live(b),live(c)],"decay_end",150).candidates[0].window.start,200);
 eq(scan([live(a,200),live(b),live({...c,cosignerData:{decayStartTime:201,decayEndTime:220}})],"decay_end",150).candidateCount,0);
 eq(scan([a,b,c],"conservative",150).accepted,0);
 const state={maxInput:"100",window:{nonce:"257"}};
 eq(assessState(state,100n,100n,0n).status,"PARTIAL_STATE_CHECK_ONLY");
 eq(assessState(state,100n,100n,2n).reasons[0],"nonce_consumed_or_cancelled");
 eq(assessState(state,99n,100n,0n).reasons[0],"balance_below_max_input");
 eq(assessState(state,100n,99n,0n).reasons[0],"allowance_below_max_input");
 eq(assessState(state,99n,99n,2n).reasons.length,3);
 eq(assessState(state,100n,100n,1n).reasons.length,0);
 eq(uintResult("0x"+"0".repeat(63)+"a").toString(),"10");
 eq(orderWindow(live(a),150).nonce,"1");
 return {passed:count};
}
const RPC="https://ethereum-rpc.publicnode.com";
const PERMIT2="0x000000000022d473030f116ddee9f6b43ac78ba3";
const uintWord=n=>BigInt(n).toString(16).padStart(64,"0");
const addrWord=a=>{if(!/^0x[0-9a-f]{40}$/.test(a))throw Error("address");return a.slice(2).padStart(64,"0");};
function uintResult(v){if(typeof v!=="string"||!/^0x[0-9a-f]{64}$/i.test(v))throw Error("invalid uint256 response");return BigInt(v);}
function assessState(order,balance,allowance,bitmap){
 const required=BigInt(order.maxInput), nonce=BigInt(order.window.nonce);
 const reasons=[];
 if((bitmap&(1n<<(nonce&255n)))!==0n)reasons.push("nonce_consumed_or_cancelled");
 if(balance<required)reasons.push("balance_below_max_input");
 if(allowance<required)reasons.push("allowance_below_max_input");
 return {status:reasons.length?"STATE_CONDITION_NOT_MET":"PARTIAL_STATE_CHECK_ONLY",reasons,requiredMaxRaw:required.toString()};
}
async function rpc(method,params){
 if(!["eth_chainId","eth_getBlockByNumber","eth_call"].includes(method))throw Error("read-only RPC methods only");
 const r=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("RPC HTTP "+r.status);
 const j=await r.json();if(j.id!==1||j.error||j.result===undefined||j.result===null)throw Error("RPC response error");return j.result;
}
async function preflight(rows,now){
 const result={mode:"READ_ONLY_PARTIAL_STATE",block:null,checked:0,eligible:0,limit:8,orders:{},signatureVerified:false,atomicSimulation:"NOT_PERFORMED"};
 const list=[],seen=new Set(),counts=new Map();
 for(const r of rows){const id=String(r?.orderHash).toLowerCase();counts.set(id,(counts.get(id)||0)+1);}
 for(const r of rows){const o=normalize(r,"conservative");if(!o||seen.has(o.id)||counts.get(o.id)!==1)continue;const w=orderWindow(r,now);if(w.reason)continue;seen.add(o.id);list.push({...o,window:w});}
 result.eligible=list.length;
 try{
  if(await rpc("eth_chainId",[])!=="0x1")throw Error("wrong chain");
  const block=await rpc("eth_getBlockByNumber",["latest",false]);
  if(!/^0x[0-9a-f]+$/i.test(block.number)||!/^0x[0-9a-f]{64}$/i.test(block.hash)||!/^0x[0-9a-f]+$/i.test(block.timestamp)||Math.abs(now-Number(BigInt(block.timestamp)))>120)throw Error("stale or invalid block");
  result.block={number:block.number,hash:block.hash,timestamp:block.timestamp};
  for(let i=0;i<Math.min(list.length,8);i+=4){
   await Promise.all(list.slice(i,Math.min(i+4,8)).map(async o=>{
    const call=async(to,data)=>uintResult(await rpc("eth_call",[{to,data},block.number]));
    try{
     const [balance,allowance,bitmap]=await Promise.all([call(o.inputToken,"0x70a08231"+addrWord(o.maker)),call(o.inputToken,"0xdd62ed3e"+addrWord(o.maker)+addrWord(PERMIT2)),call(PERMIT2,"0x4fe02b44"+addrWord(o.maker)+uintWord(BigInt(o.window.nonce)>>8n))]);
     result.orders[o.id]=assessState(o,balance,allowance,bitmap);result.checked++;
    }catch{result.orders[o.id]={status:"UNKNOWN_RPC_OR_TOKEN",reasons:["read_failed"]};}
   }));
  }
  const verify=await rpc("eth_getBlockByNumber",[block.number,false]);if(verify.hash!==block.hash)throw Error("block changed");
  result.sourceStatus="OK";
 }catch(e){result.sourceStatus="UNKNOWN";result.error=e.message;result.orders={};result.checked=0;}
 return result;
}
const URL="https://api.uniswap.org/v2/orders?orderStatus=open&chainId=1&orderType=Dutch_V2&limit=50";
async function main(){
 if(process.argv.includes("--self-test")){console.log(JSON.stringify(selfTest()));return;}
 const response=await fetch(URL,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json"}});
 if(!response.ok)throw Error("HTTP "+response.status);
 const data=await response.json();if(!Array.isArray(data.orders))throw Error("Unexpected API schema");
 const now=Math.floor(Date.now()/1000);
 const scans=[scan(data.orders,"conservative",now),scan(data.orders,"decay_end",now)];
 const chainState=await preflight(data.orders,now);
 for(const scan of scans)for(const candidate of scan.candidates){
  candidate.stateChecks=candidate.orders.map(id=>({id,status:chainState.orders[id]?.status||"UNKNOWN_NOT_CHECKED"}));
 }
 console.log(JSON.stringify({mode:"PAPER_RESEARCH_ONLY",source:URL,retrievedAt:new Date().toISOString(),feeEstimate:null,atomicSimulation:"NOT_PERFORMED",chainState,scans},null,2));
}
if(require.main===module)main().catch(e=>{console.error("SCAN_FAILED:",e.message);process.exitCode=1;});
module.exports={normalize,scan,selfTest,orderWindow,commonWindow};
