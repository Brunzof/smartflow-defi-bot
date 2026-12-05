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
function inspect(rows,requested){
 if(!Array.isArray(rows))throw Error("unexpected batch response");
 const allowed=new Set(requested),seen=new Set(),dupes=new Set(),valid=[],reject={};let errors=0;
 const no=k=>{reject[k]=(reject[k]||0)+1;};
 for(const item of rows){const o=item?.order;if(o&&uid(o.uid)){const id=o.uid.toLowerCase();if(seen.has(id))dupes.add(id);seen.add(id);}}
 seen.clear();
 for(const item of rows){
  const o=item?.order;if(!o){errors++;continue;}
  if(!uid(o.uid)||!allowed.has(o.uid.toLowerCase())){no("unexpected_uid");continue;}
  const id=o.uid.toLowerCase();
  if(seen.has(id)||dupes.has(id)){no("duplicate_uid");seen.add(id);continue;}seen.add(id);
  if(o.kind!=="sell"||o.partiallyFillable!==false||o.isLiquidityOrder!==false||o.feeAmount!=="0"||o.sellTokenBalance!=="erc20"||o.buyTokenBalance!=="erc20"){no("unsupported_order_terms");continue;}
  if(!addr(o.sellToken)||!addr(o.buyToken)||!addr(o.owner)||!qty(o.sellAmount)||!qty(o.buyAmount)){no("invalid_asset_or_amount");continue;}
  const a=o.sellToken.toLowerCase(),b=o.buyToken.toLowerCase();if(a===b){no("same_asset");continue;}
  valid.push({a,b,s:BigInt(o.sellAmount),bq:BigInt(o.buyAmount),owner:o.owner.toLowerCase()});
 }
 let reciprocal=0,limitCompatible=0,fullAmountNonnegative=0,positiveResidual=0;
 for(let i=0;i<valid.length;i++)for(let j=i+1;j<valid.length;j++){
  const x=valid[i],y=valid[j];
  if(x.a!==y.b||x.b!==y.a||x.owner===y.owner)continue;
  reciprocal++;
  if(x.s*y.s>=x.bq*y.bq)limitCompatible++;
  if(x.s>=y.bq&&y.s>=x.bq){fullAmountNonnegative++;if(x.s>y.bq||y.s>x.bq)positiveResidual++;}
 }
 return {requested:requested.length,returned:rows.length,matchedUnique:seen.size,missing:requested.length-seen.size,reportedErrors:errors,eligibleOriginalOrders:valid.length,rejected:reject,reciprocalPairs:reciprocal,limitCompatiblePairs:limitCompatible,fullAmountNonnegativePairs:fullAmountNonnegative,positiveOriginalAmountResidualPairs:positiveResidual};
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
  const sample=pick(a.auction?.orders);
  if(!sample.length)return {network,auctionId:id,status:"EMPTY_HISTORICAL_AUCTION"};
  // Documented read-only lookup: POST /orders/by_uids is a query, not order creation.
  const rows=await request(base+"v1/orders/by_uids",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(sample)});
  return {network,auctionId:id,status:"HISTORICAL_SAMPLE",auctionOrderCount:new Set(a.auction.orders.map(x=>x.toLowerCase())).size,...inspect(rows,sample)};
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
 console.log(JSON.stringify({passed:12}));
}
async function main(){
 if(process.argv.includes("--self-test")){selfTest();return;}
 console.log(JSON.stringify({mode:"FIXED_HISTORICAL_ORIGINAL_LIMIT_DIAGNOSTIC",sampledAt:new Date().toISOString(),liveOrders:false,simulationPerformed:false,profitMeasured:false,limitations:["Sample of at most 128 sorted UID-spaced original order records per fixed historical auction, not representative of full order book","Original signed amounts do not reconstruct remaining quantities, balances, validity, fees or executable auction state","Compatible limits and positive residuals are mathematical diagnostics, not solver revenue; no execution eligibility established"],networks:await Promise.all(cases.map(run))},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
