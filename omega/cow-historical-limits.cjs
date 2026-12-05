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
  const cap=b.s*a.s/a.bq;
  const max=a.partial?(cap<a.s?cap:a.s):a.s;
  // Deterministic bounded probes; a negative result is not a proof of impossibility.
  const probes=new Set([max]);
  if(a.partial){for(let k=1n;k<=16n;k++)probes.add(max*k/16n);}
  for(const p of probes){
   if(p<=0n||p>a.s||(!a.partial&&p!==a.s))continue;
   const minQ=ceilDiv(p*a.bq,a.s);
   const q=b.partial?minQ:b.s;
   if(q<=0n||q>b.s||q<minQ)continue;
   const minP=ceilDiv(q*b.bq,b.s);
   if(p<minP||(p===minP&&q===minQ))continue;
   if(p===a.s&&q===b.s)continue;
   return {p,q,minP,minQ};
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
function inspect(rows,requested){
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
  const record={a,b,s:BigInt(o.sellAmount),bq:BigInt(o.buyAmount),owner:o.owner.toLowerCase(),partial:o.partiallyFillable};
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
 let partialReciprocalPairs=0,partialLimitCompatiblePairs=0,partialPositiveWitnessPairs=0;
 for(let i=0;i<partial.length;i++)for(let j=i+1;j<partial.length;j++){
  const x=partial[i],y=partial[j];if(x.a!==y.b||x.b!==y.a||x.owner===y.owner||(!x.partial&&!y.partial))continue;
  partialReciprocalPairs++;if(x.s*y.s>=x.bq*y.bq)partialLimitCompatiblePairs++;
  if(partialWitness(x,y))partialPositiveWitnessPairs++;
 }
 return {eligibleIncludingPartial:partial.length,partialReciprocalPairs,partialLimitCompatiblePairs,partialPositiveWitnessPairs,requested:requested.length,returned:rows.length,matchedUnique:seen.size,missing:requested.length-seen.size,reportedErrors:errors,eligibleOriginalOrders:valid.length,rejected:reject,reciprocalPairs:reciprocal,limitCompatiblePairs:limitCompatible,fullAmountNonnegativePairs:fullAmountNonnegative,positiveOriginalAmountResidualPairs:positiveResidual};
}
async function request(url,options={}){
 const r=await fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(20000),headers:{accept:"application/json",...(options.headers??{})}});
 if(!r.ok)throw Error("HTTP "+r.status);return r.json();
}
async function run([network,path,id]){
 const base="https://api.cow.fi/"+path+"/api/";
 try{
  const a=await request(base+"v2/solver_competition/"+id);
  if(a.auctionId!==id)throw Error("auction mismatch");
  const sample=pick(a.auction?.orders,512);
  if(!sample.length)return {network,auctionId:id,status:"EMPTY_HISTORICAL_AUCTION"};
  // Documented read-only lookup: POST /orders/by_uids is a query, not order creation.
  const rows=[];
  for(let i=0;i<sample.length;i+=128){const batch=await request(base+"v1/orders/by_uids",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(sample.slice(i,i+128))});if(!Array.isArray(batch))throw Error("unexpected batch response");rows.push(...batch);}
  return {network,auctionId:id,status:"HISTORICAL_SAMPLE",auctionOrderCount:new Set(a.auction.orders.map(x=>x.toLowerCase())).size,...inspect(rows,sample),rateGraph:rateGraph(rows,sample)};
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
 console.log(JSON.stringify({passed:28}));
}
async function main(){
 if(process.argv.includes("--self-test")){selfTest();return;}
 console.log(JSON.stringify({mode:"FIXED_HISTORICAL_ORIGINAL_LIMIT_DIAGNOSTIC",sampledAt:new Date().toISOString(),liveOrders:false,simulationPerformed:false,profitMeasured:false,limitations:["Sample of at most 512 sorted UID-spaced original order records per fixed historical auction, not representative of full order book","Original signed amounts do not reconstruct remaining quantities, balances, validity, fees or executable auction state","Compatible limits and positive residuals are mathematical diagnostics, not solver revenue; no execution eligibility established","Partial witnesses use rounded-up proportional minimum receipts and original caps, at least one actual partial fill, and bounded probes. No uniform clearing-price, remaining amount, fee or settlement verification; a missed witness is not proof of infeasibility." ,"Rate graph is an optimistic exact-ratio relaxation over original buy and sell limits, up to six edges. Positive closed walks can repeat edges and do not establish feasible settlements; no positive walk in a completed sample excludes only that relaxed sampled cycle class."],networks:await Promise.all(cases.map(run))},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
