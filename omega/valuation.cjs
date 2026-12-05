"use strict";
// Research-only valuation. No transaction construction or submission.
const PRICE="https://coins.llama.fi/prices/current/";
const RPC="https://ethereum-rpc.publicnode.com";
const MAX_AGE=900;
function usable(p,now,token=true){
 return !!p && Number.isFinite(p.price)&&p.price>0&&Number.isFinite(p.confidence)&&p.confidence>=0.9&&Number.isSafeInteger(p.timestamp)&&p.timestamp<=now+30&&p.timestamp>=now-MAX_AGE&&(!token||(Number.isInteger(p.decimals)&&p.decimals>=0&&p.decimals<=36));
}
function estimate(c,prices,gas,now){
 const unknown=reason=>({status:"UNPRICED",reason,grossUsd:null,gasScenarioUsd:null,netScenarioUsd:null,realizedProfit:null});
 const eth=prices["coingecko:ethereum"];
 if(!usable(eth,now,false)||typeof gas!=="string"||!/^0x[0-9a-f]{1,16}$/i.test(gas)||BigInt(gas)===0n)return unknown("gas_or_eth_quote_unavailable");
 let gross=0;
 for(const [t,n] of Object.entries(c.grossResidualRaw)){
   if(!/^0x[0-9a-f]{40}$/.test(t)||typeof n!=="string"||!/^\d{1,80}$/.test(n))return unknown("invalid_residual");
   const p=prices["ethereum:"+t];if(!usable(p,now))return unknown("missing_stale_or_low_confidence_price");
   const v=Number(n)/10**p.decimals*p.price;if(!Number.isFinite(v)||v>1e12)return unknown("valuation_range");gross+=v;
 }
 const gasUnits=150000+150000*c.orders.length;
 const gasScenarioUsd=gasUnits*Number(BigInt(gas))/1e18*eth.price;
 return {status:"ILLUSTRATIVE_ONLY",grossUsd:gross,gasUnitsAssumed:gasUnits,gasScenarioUsd,netScenarioUsd:gross-gasScenarioUsd,realizedProfit:null,limitations:["No eth_estimateGas or atomic simulation","No surplus entitlement, fee, slippage or inclusion verification","End-of-decay scenarios use current marks, not predicted prices"]};
}
async function json(url,options={}){
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000),redirect:"error"});if(!r.ok)throw Error("HTTP "+r.status);return r.json();
}
async function enrich(report){
 const all=report.scans.flatMap(s=>s.candidates);
 const tokens=[...new Set(all.flatMap(c=>Object.keys(c.grossResidualRaw)))].filter(t=>/^0x[0-9a-f]{40}$/.test(t)).slice(0,40);
 const keys=["coingecko:ethereum",...tokens.map(t=>"ethereum:"+t)];
 const [p,g]=await Promise.allSettled([json(PRICE+keys.join(",")),json(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_gasPrice",params:[]})})]);
 const prices=p.status==="fulfilled"?p.value?.coins||{}:{};
 const gas=g.status==="fulfilled"?g.value?.result:null;
 const now=Math.floor(Date.now()/1000);
 report.valuation={mode:"SCENARIO_ONLY",source:PRICE,rpc:RPC,gasPriceWei:typeof gas==="string"&&/^0x[0-9a-f]{1,16}$/i.test(gas)?BigInt(gas).toString():null,ethQuoteUsable:usable(prices["coingecko:ethereum"],now,false),priceSourceStatus:p.status,gasSourceStatus:g.status,pricedTokenLimit:40,asOf:new Date(now*1000).toISOString()};
 for(const s of report.scans)for(const c of s.candidates)c.valuation=estimate(c,prices,gas,now);
 return report;
}
function selfTest(){
 const token="0x"+"1".repeat(40), now=1000, c={orders:["a","b"],grossResidualRaw:{[token]:"50000000"}}, p={price:1,decimals:6,confidence:1,timestamp:now},prices={["ethereum:"+token]:p,"coingecko:ethereum":{...p,price:2000}};
 let passed=0;const eq=(a,b)=>{if(a!==b)throw Error("valuation test "+(passed+1)+": "+a+" != "+b);passed++;};
 const r=estimate(c,prices,"0x3b9aca00",now);
 eq(r.grossUsd,50);eq(r.gasUnitsAssumed,450000);eq(r.gasScenarioUsd,0.9);eq(r.netScenarioUsd,49.1);eq(r.realizedProfit,null);
 eq(estimate(c,prices,null,now).status,"UNPRICED");
 eq(estimate(c,{"coingecko:ethereum":prices["coingecko:ethereum"]},"0x1",now).status,"UNPRICED");
 eq(estimate(c,{...prices,["ethereum:"+token]:{...p,timestamp:1}},"0x1",now).status,"UNPRICED");
 eq(estimate(c,{...prices,["ethereum:"+token]:{...p,confidence:0.2}},"0x1",now).status,"UNPRICED");
 eq(estimate(c,{...prices,["ethereum:"+token]:{...p,decimals:99}},"0x1",now).status,"UNPRICED");
 return {passed};
}
async function main(){
 if(process.argv.includes("--self-test")){console.log(JSON.stringify(selfTest()));return;}
 const fs=require("node:fs");const report=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
 if(report.mode!=="PAPER_RESEARCH_ONLY")throw Error("unexpected report mode");
 console.log(JSON.stringify(await enrich(report),null,2));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={estimate,enrich,selfTest};
