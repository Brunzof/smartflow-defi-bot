"use strict";
// Historical published auction sample only. Never fetch the permissioned live auction.
const assert=require("node:assert/strict");
const cases=[["Ethereum","mainnet",14393093],["Gnosis","xdai",18251464],["Arbitrum","arbitrum_one",10136002],["Base","base",30269121]];
const uid=x=>typeof x==="string"&&/^0x[0-9a-f]{112}$/i.test(x);
const addr=x=>typeof x==="string"&&/^0x[0-9a-f]{40}$/i.test(x)&&!/^0x(?:0{40}|e{40})$/i.test(x);
const qty=x=>typeof x==="string"&&/^[0-9]{1,78}$/.test(x)&&BigInt(x)>0n&&BigInt(x)<2n**256n;
function pick(ids,limit=128){
 if(!Array.isArray(ids)||!ids.every(uid))throw Error("unexpected auction IDs");
 const unique=[...new Set(ids.map(x=>x.toLowerCase()))].sort();
 const n=Math.min(unique.length,limit);
 return Array.from({length:n},(_,i)=>unique[Math.floor(i*unique.length/n)]);
}
// Original-amount upper bounds only; not remaining balances or uniform clearing prices.
const ceilDiv=(a,b)=>(a+b-1n)/b;
function partialWitness(x,y){
 if(!x.partial&&!y.partial)return null;
 if(x.s*y.s<x.bq*y.bq)return null;
 function direction(a,b){
  const ac=a.cap??a.s,bc=b.cap??b.s;
  if(ac<=0n||bc<=0n||(!a.partial&&ac<a.s)||(!b.partial&&bc<b.s))return null;
  const cap=bc*a.s/a.bq;
  const max=a.partial?(cap<ac?cap:ac):a.s;
  // Deterministic bounded probes; a negative result is not a proof of impossibility.
  const probes=new Set([max]);
  if(a.partial){for(let k=1n;k<=16n;k++)probes.add(max*k/16n);}
  for(const p of probes){
   if(p<=0n||p>ac||p>a.s||(!a.partial&&p!==a.s))continue;
   const minQ=ceilDiv(p*a.bq,a.s);
   const q=b.partial?minQ:b.s;
   if(q<=0n||q>bc||q>b.s||q<minQ)continue;
   const minP=ceilDiv(q*b.bq,b.s);
   if(p<minP||(p===minP&&q===minQ))continue;
   if(p===a.s&&q===b.s)continue;
   return {p,q,minP,minQ,legs:[{order:a,fill:p},{order:b,fill:q}],residuals:[[a.a,p-minP],[b.a,q-minQ]]};
  }
  return null;
 }
 return direction(x,y)||direction(y,x);
}
// Optimistic rate-only relaxation: exact rational arithmetic, no capacity, maker,
// signature, remaining-quantity, fee, or execution assumptions. Closed walks may repeat edges.
function rateGraph(rows,requested,budget=1000000){
 const allowed=new Set(requested),counts=new Map(),edges=new Map();let eligible=0;
 for(const r of rows){const id=r?.order?.uid;if(uid(id)){const k=id.toLowerCase();counts.set(k,(counts.get(k)||0)+1);}}
 for(const {order:o} of rows.filter(r=>r&&typeof r==="object")){
  if(!o||!uid(o.uid)||!allowed.has(o.uid.toLowerCase())||counts.get(o.uid.toLowerCase())!==1)continue;
  if(!["buy","sell"].includes(o.kind)||o.isLiquidityOrder!==false||o.feeAmount!=="0"||o.sellTokenBalance!=="erc20"||o.buyTokenBalance!=="erc20"||!addr(o.sellToken)||!addr(o.buyToken)||!qty(o.sellAmount)||!qty(o.buyAmount))continue;
  const from=o.sellToken.toLowerCase(),to=o.buyToken.toLowerCase();
  if(from===to)continue;
  eligible++;
  const n=BigInt(o.sellAmount),d=BigInt(o.buyAmount),key=from+":"+to,old=edges.get(key);
  if(!old||n*old.d>old.n*d)edges.set(key,{from,to,n,d});
 }
 const list=[...edges.values()],tokens=[...new Set(list.flatMap(e=>[e.from,e.to]))].sort();
 const byFrom=new Map();for(const e of list){if(!byFrom.has(e.from))byFrom.set(e.from,[]);byFrom.get(e.from).push(e);}
 const found=Array(6).fill(0);let steps=0,truncated=false,completedStarts=0;
 outer:for(const start of tokens){
  let cur=new Map([[start,{n:1n,d:1n}]]);
  for(let len=1;len<=6;len++){
   const next=new Map();
   for(const [from,p] of cur)for(const e of byFrom.get(from)||[]){
    if(steps>=budget){truncated=true;break outer;}steps++;
    const n=p.n*e.n,d=p.d*e.d,old=next.get(e.to);
    if(!old||n*old.d>old.n*d)next.set(e.to,{n,d});
   }
   const loop=next.get(start);if(loop&&loop.n>loop.d)found[len-1]++;
   cur=next;if(!cur.size)break;
  }
  completedStarts++;
 }
 return {status:truncated?"SEARCH_TRUNCATED":"RATE_RELAXATION_COMPLETE",eligibleOrders:eligible,distinctTokens:tokens.length,bestDirectedEdges:edges.size,relaxationSteps:steps,budget,completedStarts,positiveClosedWalkStartsByLength:Object.fromEntries(found.slice(1).map((n,i)=>[i+2,n])),positiveRateWalkObserved:found.some(x=>x>0),economicProfit:null,atomicSimulation:"NOT_PERFORMED"};
}
// Reference prices are native atoms per token atom scaled by 1e18, not cash proceeds.
// Benchmark only: with a shared reciprocal price and zero fees, rounding up both sell
// outputs precludes a positive nonnegative two-token residual. Directional pricing
// and actual dynamic fee/reward rules are NOT modeled by this benchmark.
function sharedPriceBenchmark(p,q,num,den){
 if([p,q,num,den].some(x=>typeof x!=="bigint"||x<=0n))throw Error("invalid benchmark");
 const outQ=ceilDiv(p*num,den),outP=ceilDiv(q*den,num);
 return {a:p-outP,b:q-outQ};
}
function referenceValue(w,prices){
 let total=0n;
 for(const [token,amount] of w.residuals){
  if(amount===0n)continue;
  if(!token||amount<0n||!qty(prices?.[token]))return null;
  total+=amount*BigInt(prices[token]);
 }
 return total/10n**18n;
}
function valueSummary(values,missing){
 const sorted=values.slice().sort((a,b)=>a<b?-1:a>b?1:0);
 return {pricedWitnessPairs:sorted.length,unpricedWitnessPairs:missing,maximumReferenceResidualNativeAtoms:sorted.length?sorted.at(-1).toString():null,medianLowerReferenceResidualNativeAtoms:sorted.length?sorted[Math.floor((sorted.length-1)/2)].toString():null,zeroRoundedNativeAtomValues:sorted.filter(x=>x===0n).length,sharedReciprocalZeroFeeSellBenchmark:"NO_POSITIVE_NONNEGATIVE_RESIDUAL",directionalPriceAndFeeCompliance:"NOT_VERIFIED",solverRevenue:null,netProfit:null};
}
function retainWitness(selection,value,witness){
 if(!selection)return;
 const key=witness.legs.map(l=>l.order.id).sort().join(":");
 const list=selection.shortlist??(selection.shortlist=[]);
 if(list.some(x=>x.key===key))return;
 list.push({key,value,witness});
 list.sort((a,b)=>a.value>b.value?-1:a.value<b.value?1:a.key.localeCompare(b.key));
 if(list.length>5)list.length=5;
 selection.top=list[0];
}
function inspect(rows,requested,prices={},privateSelection=null){
 if(!Array.isArray(rows))throw Error("unexpected batch response");
 const allowed=new Set(requested),seen=new Set(),dupes=new Set(),valid=[],partial=[],reject={};let errors=0;
 const no=k=>{reject[k]=(reject[k]||0)+1;};
 for(const item of rows){const o=item?.order;if(o&&uid(o.uid)){const id=o.uid.toLowerCase();if(seen.has(id))dupes.add(id);seen.add(id);}}
 seen.clear();
 for(const item of rows){
  const o=item?.order;if(!o){errors++;continue;}
  if(!uid(o.uid)||!allowed.has(o.uid.toLowerCase())){no("unexpected_uid");continue;}
  const id=o.uid.toLowerCase();
  if(seen.has(id)||dupes.has(id)){no("duplicate_uid");seen.add(id);continue;}seen.add(id);
  if(o.kind!=="sell"||typeof o.partiallyFillable!=="boolean"||o.isLiquidityOrder!==false||o.feeAmount!=="0"||o.sellTokenBalance!=="erc20"||o.buyTokenBalance!=="erc20"){no("unsupported_order_terms");continue;}
  if(!addr(o.sellToken)||!addr(o.buyToken)||!addr(o.owner)||!qty(o.sellAmount)||!qty(o.buyAmount)){no("invalid_asset_or_amount");continue;}
  const a=o.sellToken.toLowerCase(),b=o.buyToken.toLowerCase();if(a===b){no("same_asset");continue;}
  const record={a,b,s:BigInt(o.sellAmount),bq:BigInt(o.buyAmount),owner:o.owner.toLowerCase(),partial:o.partiallyFillable,id,executedBeforeFees:o.executedSellAmountBeforeFees};
  partial.push(record);
  if(record.partial)no("partial_order_excluded_from_full_baseline");else valid.push(record);
 }
 let reciprocal=0,limitCompatible=0,fullAmountNonnegative=0,positiveResidual=0;
 for(let i=0;i<valid.length;i++)for(let j=i+1;j<valid.length;j++){
  const x=valid[i],y=valid[j];
  if(x.a!==y.b||x.b!==y.a||x.owner===y.owner)continue;
  reciprocal++;
  if(x.s*y.s>=x.bq*y.bq)limitCompatible++;
  if(x.s>=y.bq&&y.s>=x.bq){fullAmountNonnegative++;if(x.s>y.bq||y.s>x.bq)positiveResidual++;}
 }
 let partialReciprocalPairs=0,partialLimitCompatiblePairs=0,partialPositiveWitnessPairs=0,unpriced=0;const values=[];
 for(let i=0;i<partial.length;i++)for(let j=i+1;j<partial.length;j++){
  const x=partial[i],y=partial[j];if(x.a!==y.b||x.b!==y.a||x.owner===y.owner||(!x.partial&&!y.partial))continue;
  partialReciprocalPairs++;if(x.s*y.s>=x.bq*y.bq)partialLimitCompatiblePairs++;
  const w=partialWitness(x,y);if(w){partialPositiveWitnessPairs++;const v=referenceValue(w,prices);if(v===null)unpriced++;else {values.push(v);retainWitness(privateSelection,v,w);}}
 }
 return {referenceResidual:valueSummary(values,unpriced),eligibleIncludingPartial:partial.length,partialReciprocalPairs,partialLimitCompatiblePairs,partialPositiveWitnessPairs,requested:requested.length,returned:rows.length,matchedUnique:seen.size,missing:requested.length-seen.size,reportedErrors:errors,eligibleOriginalOrders:valid.length,rejected:reject,reciprocalPairs:reciprocal,limitCompatiblePairs:limitCompatible,fullAmountNonnegativePairs:fullAmountNonnegative,positiveOriginalAmountResidualPairs:positiveResidual};
}
async function request(url,options={}){
 const r=await fetch(url,{...options,redirect:"error",signal:options.signal??AbortSignal.timeout(20000),headers:{accept:"application/json",...(options.headers??{})}});
 if(!r.ok)throw Error("HTTP "+r.status);return r.json();
}
// Hindsight trade history: reconstruct an API-reported interval at auction start.
// Same-block trades are ambiguous. No balance, cancellation, signature or fee proof.
function historicalCapacity(order,fill,trades,block){
 if(!Number.isSafeInteger(block)||block<1||!Array.isArray(trades)||trades.length>=1000||!uid(order.id)||typeof order.executedBeforeFees!=="string"||!/^\d{1,78}$/.test(order.executedBeforeFees))throw Error("incomplete trade history");
 let prior=0n,same=0n,total=0n;const seen=new Set();
 for(const t of trades){
  if(t.orderUid?.toLowerCase()!==order.id||t.sellToken?.toLowerCase()!==order.a||t.buyToken?.toLowerCase()!==order.b||t.owner?.toLowerCase()!==order.owner||!Number.isSafeInteger(t.blockNumber)||t.blockNumber<1||!Number.isSafeInteger(t.logIndex)||t.logIndex<0||!qty(t.sellAmountBeforeFees))throw Error("trade mismatch");
  const key=t.blockNumber+":"+t.logIndex;if(seen.has(key))throw Error("duplicate trade");seen.add(key);
  const n=BigInt(t.sellAmountBeforeFees);total+=n;
  if(t.blockNumber<block)prior+=n;else if(t.blockNumber===block)same+=n;
 }
 if(total!==BigInt(order.executedBeforeFees)||total>order.s)throw Error("trade totals inconsistent with order metadata");
 const upper=order.s-prior,lower=upper-same;
 return {status:fill>upper?"INSUFFICIENT_BEFORE_AUCTION":fill>lower?"SAME_BLOCK_AMBIGUOUS":"WITHIN_RECONSTRUCTED_CAPACITY",priorTradeCount:trades.filter(t=>t.blockNumber<block).length,sameBlockTradeCount:trades.filter(t=>t.blockNumber===block).length,tradeCount:trades.length,priorFilledBps:(prior*10000n/order.s).toString(),witnessFillBps:(fill*10000n/order.s).toString(),postHistoryFilledBps:(total*10000n/order.s).toString()};
}
async function auditTop(base,selection,block){
 if(!selection.top)return {status:"NO_PRICED_WITNESS"};
 if(!Number.isSafeInteger(block)||block<1)return {status:"UNKNOWN",reason:"missing auction start block"};
 try{
  const legs=await Promise.all(selection.top.witness.legs.map(async({order,fill})=>{
   const trades=await request(base+"v2/trades?orderUid="+order.id+"&offset=0&limit=1000");
   return historicalCapacity(order,fill,trades,block);
  }));
  return {status:legs.some(l=>l.status==="INSUFFICIENT_BEFORE_AUCTION")?"ORIGINAL_WITNESS_EXCEEDS_CAPACITY":legs.some(l=>l.status==="SAME_BLOCK_AMBIGUOUS")?"SAME_BLOCK_AMBIGUOUS":"API_HISTORY_CAPACITY_NOT_DISPROVED",auctionStartBlock:block,referenceResidualNativeAtoms:selection.top.value.toString(),legs,executionVerified:false,profit:null};
 }catch(e){return {status:"UNKNOWN",reason:e.message,executionVerified:false,profit:null};}
}
// Public historical state check, Arbitrum only. No calls that modify state.
const settlement="0x9008d19f58aabd9ed0d60971565aa8510560ab41";
const word=n=>BigInt(n).toString(16).padStart(64,"0");
function filledCalldata(id){
 if(!uid(id))throw Error("invalid order identifier");
 return "0x2479fb6e"+word(32)+word(56)+id.slice(2).padEnd(128,"0");
}
function rpcWord(v){if(typeof v!=="string"||!/^0x[0-9a-f]{64}$/i.test(v))throw Error("invalid return word");return BigInt(v);}
function rpcAddress(v){rpcWord(v);const a="0x"+v.slice(26).toLowerCase();if(!/^0x0{24}/i.test(v)||!addr(a))throw Error("invalid relayer");return a;}
function stateVerdict(o,fill,balance,allowance,filled,timestamp){
 const expiry=Number.parseInt(o.id.slice(-8),16);
 const insufficient=[];
 if(timestamp>expiry)insufficient.push("expired");
 if(balance<fill)insufficient.push("balance");
 if(allowance<fill)insufficient.push("allowance");
 if(filled>o.s||fill>o.s-filled)insufficient.push("filled_amount");
 return {status:insufficient.length?"STATE_CONDITION_NOT_MET":"READ_ONLY_STATE_CONDITIONS_MET",insufficient,checkedSignedFeeZero:true};
}
function availableCap(o,balance,allowance,filled,timestamp){
 const expiry=Number.parseInt(o.id.slice(-8),16);
 if(timestamp>expiry||filled>=o.s)return 0n;
 const remaining=o.s-filled;
 const cap=[balance,allowance,remaining].reduce((a,b)=>a<b?a:b);
 return !o.partial&&cap<o.s?0n:cap;
}
async function historicalRpc(url,method,params){
 if(!["eth_chainId","eth_getBlockByNumber","eth_call"].includes(method))throw Error("method forbidden");
 const j=await request(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(8000)});
 if(j.id!==1)throw Error("RPC response ID mismatch");
 if(j.error)throw Error("RPC "+String(j.error.code).slice(0,12)+": "+String(j.error.message??"unavailable").replace(/[\r\n]/g," ").slice(0,180));
 if(j.result==null)throw Error("RPC null result");
 return j.result;
}
function ageGate(timestamp,now,maxAge=180){
 if(!Number.isSafeInteger(timestamp)||!Number.isSafeInteger(now)||!Number.isSafeInteger(maxAge)||maxAge<1)throw Error("invalid freshness inputs");
 const age=now-timestamp;
 return {ageSeconds:age,status:age< -30?"FUTURE_BLOCK":age>maxAge?"STALE_BLOCK":"RECENT_BLOCK"};
}
async function auditArbitrumState(selection,block,recentOnly=false){
 if(!selection.top)return {status:"NO_WITNESS"};
 if(!Number.isSafeInteger(block)||block<1)return {status:"UNKNOWN",reason:"missing block"};
 const tag="0x"+block.toString(16),errors=[];
 for(const url of ["https://arb1.arbitrum.io/rpc","https://arbitrum-one-rpc.publicnode.com","https://arbitrum.drpc.org"]){
  let stage="chain_identity";
  try{
   const rpc=(m,p)=>historicalRpc(url,m,p),call=(to,data)=>rpc("eth_call",[{to,data},tag]);
   if(await rpc("eth_chainId",[])!=="0xa4b1")throw Error("wrong chain");
   stage="historical_block";const b=await rpc("eth_getBlockByNumber",[tag,false]);
   if(typeof b.hash!=="string"||!/^0x[0-9a-f]{64}$/i.test(b.hash)||BigInt(b.number)!==BigInt(block)||!/^0x[0-9a-f]+$/i.test(b.timestamp))throw Error("bad historical block");
   const timestamp=Number(BigInt(b.timestamp));if(!Number.isSafeInteger(timestamp))throw Error("bad timestamp");
   const freshness=ageGate(timestamp,Math.floor(Date.now()/1000));
   if(recentOnly&&freshness.status!=="RECENT_BLOCK")return {status:"RECENT_STATE_NOT_ATTEMPTED",block,source:url,freshness,atomicSimulation:"NOT_PERFORMED",profit:null};
   stage="historical_vault_relayer";const relayer=rpcAddress(await call(settlement,"0x9b552cc2"));stage="historical_balances_allowances_and_fills";
   const candidates=recentOnly?selection.shortlist.slice(0,5):[selection.top];
   const cache=new Map();
   const cached=(to,data)=>{
    const key=to+":"+data;
    if(!cache.has(key))cache.set(key,call(to,data).then(rpcWord));
    return cache.get(key);
   };
   const results=[];
   for(const [i,c] of candidates.entries()){
    if(recentOnly&&ageGate(timestamp,Math.floor(Date.now()/1000)).status!=="RECENT_BLOCK"){
     results.push({rank:i+1,status:"NOT_CHECKED_STALE_BLOCK"});continue;
    }
    const referenceResidualNativeAtoms=c.value.toString();
    try{
     const states=await Promise.all(c.witness.legs.map(async({order:o,fill})=>{
      const ownerWord=o.owner.slice(2).padStart(64,"0"),spenderWord=relayer.slice(2).padStart(64,"0");
      const [balance,allowance,filled]=await Promise.all([cached(o.a,"0x70a08231"+ownerWord),cached(o.a,"0xdd62ed3e"+ownerWord+spenderWord),cached(settlement,filledCalldata(o.id))]);
      return {order:o,fill,balance,allowance,filled};
     }));
     const legs=states.map(t=>stateVerdict(t.order,t.fill,t.balance,t.allowance,t.filled,timestamp));
     const capped=states.map(t=>({...t.order,cap:availableCap(t.order,t.balance,t.allowance,t.filled,timestamp)}));
     const resized=partialWitness(capped[0],capped[1]);
     const resizedValue=resized?referenceValue(resized,selection.prices):null;
     const resizedStatus=resized?"CAP_LIMITED_MATH_WITNESS":capped.some(o=>o.cap===0n)?"ZERO_AVAILABLE_CAPACITY":"NO_WITNESS_IN_BOUNDED_PROBES";
     results.push({rank:i+1,referenceResidualNativeAtoms,status:legs.some(l=>l.status==="STATE_CONDITION_NOT_MET")?"STATE_CONDITION_NOT_MET":"READ_ONLY_STATE_CONDITIONS_MET",legs,capacityAdjusted:{status:resizedStatus,availableCapBps:capped.map(o=>(o.cap*10000n/o.s).toString()),referenceResidualNativeAtoms:resizedValue===null?null:resizedValue.toString(),settlementVerified:false,profit:null}});
    }catch(e){results.push({rank:i+1,referenceResidualNativeAtoms,status:"UNKNOWN",reason:e.message});}
   }
   if(results.every(r=>r.status==="UNKNOWN"))throw Error(results[0].reason);
   stage="block_consistency";const after=await rpc("eth_getBlockByNumber",[tag,false]);if(after.hash!==b.hash)throw Error("block changed");
   const counts={passed:results.filter(r=>r.status==="READ_ONLY_STATE_CONDITIONS_MET").length,rejected:results.filter(r=>r.status==="STATE_CONDITION_NOT_MET").length,unknown:results.filter(r=>!["READ_ONLY_STATE_CONDITIONS_MET","STATE_CONDITION_NOT_MET"].includes(r.status)).length};
   return {status:results[0].status,block,blockHash:b.hash,source:url,freshness,legs:results[0].legs??[],shortlist:{limit:5,selected:candidates.length,...counts,uniqueStateCalls:cache.size,results,independentPairsOnly:true,capacityAdjustedWitnesses:results.filter(r=>r.capacityAdjusted?.status==="CAP_LIMITED_MATH_WITNESS").length},blockState:"END_OF_AUCTION_START_BLOCK_NOT_EXACT_AUCTION_STATE",signatureVerified:false,atomicSimulation:"NOT_PERFORMED",profit:null};
  }catch(e){errors.push({source:url,stage,reason:e.message});}
 }
 return {status:"UNKNOWN",errors,atomicSimulation:"NOT_PERFORMED",profit:null};
}
async function run([network,path,id],recentOnly=false){
 const base="https://api.cow.fi/"+path+"/api/";
 try{
  const a=await request(base+"v2/solver_competition/"+id);
  if(!Number.isSafeInteger(a.auctionId)||a.auctionId<0||(id!=="latest"&&a.auctionId!==id))throw Error("auction mismatch");
  const auctionId=a.auctionId;
  const sample=pick(a.auction?.orders,512);
  if(!sample.length)return {network,auctionId,status:"EMPTY_HISTORICAL_AUCTION"};
  // Documented read-only lookup: POST /orders/by_uids is a query, not order creation.
  const rows=[];
  for(let i=0;i<sample.length;i+=128){const batch=await request(base+"v1/orders/by_uids",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(sample.slice(i,i+128))});if(!Array.isArray(batch))throw Error("unexpected batch response");rows.push(...batch);}
  const selection={prices:a.auction?.prices};const report=inspect(rows,sample,a.auction?.prices,selection);
  return {network,auctionId,status:"HISTORICAL_SAMPLE",auctionOrderCount:new Set(a.auction.orders.map(x=>x.toLowerCase())).size,...report,historicalState:network==="Arbitrum"?await auditArbitrumState(selection,a.auctionStartBlock,recentOnly):{status:"NOT_REQUESTED"},topWitnessHistory:await auditTop(base,selection,a.auctionStartBlock),rateGraph:rateGraph(rows,sample)};
 }catch(e){return {network,auctionId:id,status:"UNKNOWN",error:e.message};}
}
function selfTest(){
 const token=n=>"0x"+n.toString(16).padStart(40,"0"),id=n=>"0x"+n.toString(16).padStart(112,"0");
 const order=(i,a,b,s,q)=>({uid:id(i),owner:token(i+10),sellToken:token(a),buyToken:token(b),sellAmount:String(s),buyAmount:String(q),kind:"sell",partiallyFillable:false,isLiquidityOrder:false,feeAmount:"0",sellTokenBalance:"erc20",buyTokenBalance:"erc20"});
 const a=order(1,1,2,100,95),b=order(2,2,1,100,99),req=[id(1),id(2)];
 const evaluate=(rows)=>inspect(rows.map(order=>({order})),req);
 assert.deepEqual(pick([id(2),id(1),id(1)]),req);
 assert.equal(pick(Array.from({length:200},(_,i)=>id(i))).length,128);
 assert.equal(evaluate([a,b]).positiveOriginalAmountResidualPairs,1);
 assert.equal(evaluate([a,{...b,buyAmount:"1000"}]).limitCompatiblePairs,0);
 assert.equal(evaluate([a,{...b,sellAmount:"96",buyAmount:"101"}]).fullAmountNonnegativePairs,0);
 assert.equal(evaluate([a,{...b,partiallyFillable:true}]).eligibleOriginalOrders,1);
 assert.equal(evaluate([a,a,b]).eligibleOriginalOrders,1);
 assert.equal(evaluate([a]).missing,1);
 assert.equal(evaluate([a,{...b,owner:a.owner}]).reciprocalPairs,0);
 assert.equal(evaluate([a,{...b,feeAmount:"1"}]).eligibleOriginalOrders,1);
 assert.throws(()=>pick(["bad"]));
 assert.throws(()=>inspect({},req));
 const p={s:100n,bq:80n,partial:false},q={s:200n,bq:150n,partial:true};
 assert.ok(partialWitness(p,q));
 assert.equal(partialWitness(p,{...q,partial:false}),null);
 assert.equal(partialWitness(p,{...q,bq:300n}),null);
 assert.equal(partialWitness({s:100n,bq:100n,partial:true},{s:100n,bq:100n,partial:true}),null);
 assert.ok(partialWitness({s:100n,bq:80n,partial:true},{s:200n,bq:150n,partial:false})===null);
 const z=evaluate([a,{...b,partiallyFillable:true,sellAmount:"200",buyAmount:"180"}]);
 assert.equal(z.eligibleIncludingPartial,2);
 assert.equal(z.partialReciprocalPairs,1);
 assert.equal(z.partialPositiveWitnessPairs,1);
 const graph=(orders,budget)=>rateGraph(orders.map(order=>({order})),orders.map(o=>o.uid),budget);
 const tri=[order(1,1,2,100,99),order(2,2,3,100,99),order(3,3,1,100,99)];
 assert.equal(graph(tri).positiveClosedWalkStartsByLength[3],3);
 assert.equal(graph(tri).positiveClosedWalkStartsByLength[2],0);
 assert.equal(graph(tri.map(o=>({...o,buyAmount:"101"}))).positiveRateWalkObserved,false);
 assert.equal(graph(tri.map(o=>({...o,buyAmount:"100"}))).positiveRateWalkObserved,false);
 assert.equal(graph([tri[0],{...tri[1],kind:"buy"},tri[2]]).eligibleOrders,3);
 assert.equal(graph(tri,1).status,"SEARCH_TRUNCATED");
 assert.equal(graph(tri).economicProfit,null);
 assert.equal(graph([...tri,tri[0]]).eligibleOrders,2);
 const mark="1000000000000000000",w={residuals:[[token(1),2n],[token(2),3n]]};
 assert.equal(referenceValue(w,{[token(1)]:mark,[token(2)]:mark}),5n);
 assert.equal(referenceValue(w,{[token(1)]:mark}),null);
 assert.equal(referenceValue({residuals:[[token(1),0n],[token(2),3n]]},{[token(2)]:mark}),3n);
 assert.equal(referenceValue(w,{[token(1)]:"0",[token(2)]:mark}),null);
 assert.equal(valueSummary([4n,2n,8n],1).medianLowerReferenceResidualNativeAtoms,"4");
 assert.equal(valueSummary([],1).maximumReferenceResidualNativeAtoms,null);
 assert.equal(valueSummary([1n],0).solverRevenue,null);
 assert.deepEqual(sharedPriceBenchmark(100n,50n,1n,2n),{a:0n,b:0n});
 assert.deepEqual(sharedPriceBenchmark(100n,49n,1n,2n),{a:2n,b:-1n});
 assert.throws(()=>sharedPriceBenchmark(1n,1n,0n,1n));
 let checked=0;for(let p=1n;p<=12n;p++)for(let q=1n;q<=12n;q++)for(let n=1n;n<=8n;n++)for(let d=1n;d<=8n;d++){const r=sharedPriceBenchmark(p,q,n,d);assert.ok(!(r.a>=0n&&r.b>=0n&&(r.a>0n||r.b>0n)));checked++;}
 assert.equal(checked,9216);
 const ho={id:id(1),a:token(1),b:token(2),owner:token(11),s:100n,executedBeforeFees:"60"};
 const tr=(blockNumber,logIndex,amount)=>({orderUid:ho.id,sellToken:ho.a,buyToken:ho.b,owner:ho.owner,blockNumber,logIndex,sellAmountBeforeFees:String(amount)});
 const history=[tr(9,0,30),tr(10,1,20),tr(11,0,10)];
 assert.equal(historicalCapacity(ho,71n,history,10).status,"INSUFFICIENT_BEFORE_AUCTION");
 assert.equal(historicalCapacity(ho,60n,history,10).status,"SAME_BLOCK_AMBIGUOUS");
 assert.equal(historicalCapacity(ho,50n,history,10).status,"WITHIN_RECONSTRUCTED_CAPACITY");
 assert.equal(historicalCapacity(ho,50n,history,10).priorFilledBps,"3000");
 assert.throws(()=>historicalCapacity(ho,50n,history.slice(0,2),10));
 assert.throws(()=>historicalCapacity(ho,50n,[...history,history[0]],10));
 assert.throws(()=>historicalCapacity(ho,50n,history,0));
 assert.throws(()=>historicalCapacity(ho,50n,[{...history[0],orderUid:id(2)},...history.slice(1)],10));
 const stateOrder={id:"0x"+"1".repeat(104)+"00000064",s:100n};
 assert.equal(filledCalldata(stateOrder.id).length,266);
 assert.equal(rpcWord("0x"+word(23)),23n);
 assert.equal(rpcAddress("0x"+token(4).slice(2).padStart(64,"0")),token(4));
 assert.throws(()=>rpcWord("0x1"));
 assert.equal(stateVerdict(stateOrder,50n,50n,50n,50n,100).status,"READ_ONLY_STATE_CONDITIONS_MET");
 assert.deepEqual(stateVerdict(stateOrder,50n,49n,49n,51n,101).insufficient,["expired","balance","allowance","filled_amount"]);
 assert.equal(stateVerdict(stateOrder,50n,100n,100n,101n,100).status,"STATE_CONDITION_NOT_MET");
 assert.throws(()=>filledCalldata("bad"));
 assert.equal(ageGate(1000,1180).status,"RECENT_BLOCK");
 assert.equal(ageGate(1000,1181).status,"STALE_BLOCK");
 assert.equal(ageGate(1031,1000).status,"FUTURE_BLOCK");
 assert.throws(()=>ageGate(NaN,1000));
 const ranked={};
 const witnessFor=i=>({legs:[{order:{id:id(i+1)}},{order:{id:id(i+100)}}]});
 for(let i=0;i<8;i++)retainWitness(ranked,BigInt(i),witnessFor(i));
 assert.equal(ranked.shortlist.length,5);
 assert.equal(ranked.top.value,7n);
 assert.equal(ranked.shortlist.at(-1).value,3n);
 retainWitness(ranked,999n,witnessFor(7));
 assert.equal(ranked.top.value,7n);
 assert.equal(new Set(ranked.shortlist.map(x=>x.key)).size,5);
 assert.equal(JSON.stringify(ranked.shortlist.map(x=>x.value.toString())),'["7","6","5","4","3"]');
 const cappedA={s:100n,bq:80n,partial:true,a:token(1),cap:50n},cappedB={s:200n,bq:150n,partial:true,a:token(2),cap:100n};
 const cw=partialWitness(cappedA,cappedB);
 assert.ok(cw);
 assert.ok(cw.legs.every(l=>l.fill<=l.order.cap));
 assert.equal(partialWitness({...cappedA,cap:0n},cappedB),null);
 assert.equal(partialWitness({...cappedA,partial:false},cappedB),null);
 assert.equal(availableCap({...stateOrder,partial:true},90n,70n,50n,100),50n);
 assert.equal(availableCap({...stateOrder,partial:false},90n,100n,0n,100),0n);
 assert.equal(availableCap({...stateOrder,partial:true},100n,100n,0n,101),0n);
 assert.equal(availableCap({...stateOrder,partial:true},100n,100n,101n,100),0n);
 assert.equal(availableCap({...stateOrder,partial:true},100n,25n,0n,100),25n);
 console.log(JSON.stringify({passed:74,sharedPriceGridCases:checked}));
}
async function main(){
 if(process.argv.includes("--self-test")){selfTest();return;}
 if(process.argv.includes("--recent-arbitrum")){
  const report=await run(["Arbitrum","arbitrum_one","latest"],true);
  console.log(JSON.stringify({mode:"RECENT_PUBLISHED_AUCTION_DIAGNOSTIC",sampledAt:new Date().toISOString(),maxBlockAgeSeconds:180,liveOrders:false,profitMeasured:false,executionVerified:false,report},null,2));
  return;
 }
 console.log(JSON.stringify({mode:"FIXED_HISTORICAL_ORIGINAL_LIMIT_DIAGNOSTIC",sampledAt:new Date().toISOString(),liveOrders:false,simulationPerformed:false,profitMeasured:false,limitations:["Arbitrum historical state check uses public RPC, end-of-block state, balance, allowance to vaultRelayer and settlement filledAmount only; exact auction state, signatures, hooks, dynamic fees, and settlement are not established.","Top witness only: public indexed trade history, complete page under 1000 and matching current aggregate required. Auction-start-block capacity is an interval because same-block ordering is unknown. This is not proof of available funds or settlement eligibility.","Reference residuals are hypothetical values using the historical auction price marks, not receipts; values are not summed across overlapping pairs. A common reciprocal zero-fee sell benchmark is not the current directional fee-aware CoW protocol.","Sample of at most 512 sorted UID-spaced original order records per fixed historical auction, not representative of full order book","Original signed amounts do not reconstruct remaining quantities, balances, validity, fees or executable auction state","Compatible limits and positive residuals are mathematical diagnostics, not solver revenue; no execution eligibility established","Partial witnesses use rounded-up proportional minimum receipts and original caps, at least one actual partial fill, and bounded probes. No uniform clearing-price, remaining amount, fee or settlement verification; a missed witness is not proof of infeasibility." ,"Rate graph is an optimistic exact-ratio relaxation over original buy and sell limits, up to six edges. Positive closed walks can repeat edges and do not establish feasible settlements; no positive walk in a completed sample excludes only that relaxed sampled cycle class."],networks:await Promise.all(cases.map(c=>run(c,false)))},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
