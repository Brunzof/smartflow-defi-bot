"use strict";
// Research-only keyless quotes. No wallet, referral account, order execution or transaction storage.
const assert=require("node:assert/strict");
const USDC="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL="So11111111111111111111111111111111111111112";
const qty=x=>typeof x==="string"&&/^[0-9]{1,20}$/.test(x)&&BigInt(x)>0n&&BigInt(x)<2n**64n;
function quoteSummary(q,amount){
 if(!q||q.inputMint!==USDC||q.outputMint!==SOL||q.inAmount!==amount||!qty(q.outAmount))throw Error("unexpected quote identity or amounts");
 if(q.transaction!==null&&q.transaction!=="")throw Error("unexpected transaction payload");
 if(q.errorCode!=null||q.errorMessage||q.error)throw Error("quote error");
 if(!Number.isSafeInteger(q.feeBps)||q.feeBps<0||q.feeBps>10000)throw Error("invalid fee rate");
 return {status:"INDICATIVE_QUOTE_ONLY",inputUSDCAtoms:amount,expectedSOLAtoms:q.outAmount,quotedTotalFeeBps:q.feeBps,transactionReceived:false,executionVerified:false};
}
// Illustrative referral fee: 50 bps gross with 20% platform share, not measured revenue.
// Use nominal USD cents. USDC parity and customer demand are not established.
function feeScenario(volumeCents,grossBps=50,platformShareBps=2000){
 if(typeof volumeCents!=="bigint"||volumeCents<0n||!Number.isSafeInteger(grossBps)||grossBps<0||grossBps>10000||!Number.isSafeInteger(platformShareBps)||platformShareBps<0||platformShareBps>10000)throw Error("invalid scenario");
 return (volumeCents*BigInt(grossBps)*BigInt(10000-platformShareBps)/100000000n).toString();
}
function selfTest(){
 const q={inputMint:USDC,outputMint:SOL,inAmount:"10000000",outAmount:"100000000",transaction:null,feeBps:5};
 assert.equal(quoteSummary(q,q.inAmount).status,"INDICATIVE_QUOTE_ONLY");
 assert.throws(()=>quoteSummary({...q,transaction:"unexpected"},q.inAmount));
 assert.throws(()=>quoteSummary({...q,inAmount:"1"},q.inAmount));
 assert.throws(()=>quoteSummary({...q,outAmount:"0"},q.inAmount));
 assert.throws(()=>quoteSummary({...q,feeBps:-1},q.inAmount));
 assert.throws(()=>quoteSummary({...q,errorCode:1},q.inAmount));
 assert.equal(feeScenario(100000n),"400");
 assert.equal(feeScenario(0n),"0");
 assert.throws(()=>feeScenario(-1n));
 assert.equal(feeScenario(100000n,50,10000),"0");
 console.log(JSON.stringify({passed:10}));
}
async function main(){
 if(process.argv.includes("--self-test"))return selfTest();
 const samples=[];
 for(const amount of ["10000000","100000000","1000000000"]){
  if(samples.length)await new Promise(r=>setTimeout(r,2500));
  const url=new URL("https://api.jup.ag/swap/v2/order");
  url.search=new URLSearchParams({inputMint:USDC,outputMint:SOL,amount});
  try{
   const r=await fetch(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{accept:"application/json"}});
   if(!r.ok)throw Error("HTTP "+r.status);
   samples.push(quoteSummary(await r.json(),amount));
  }catch(e){samples.push({status:"UNKNOWN",inputUSDCAtoms:amount,reason:e.message});}
 }
 console.log(JSON.stringify({mode:"KEYLESS_QUOTE_PRODUCT_FEASIBILITY_ONLY",sampledAt:new Date().toISOString(),samples,indicativeQuoteCount:samples.filter(x=>x.status==="INDICATIVE_QUOTE_ONLY").length,feeScenarios:[1000,10000,100000].map(v=>({hypotheticalDailyVolumeUSD:v,grossFeeBps:50,platformShareBps:2000,illustrativeRevenueUSDCents:feeScenario(BigInt(v)*100n)})),limitations:["No trading or referral setup; no wallets or user transactions","Not a measured income forecast; volume is hypothetical","Fee scenario does not predict actual quote pricing with referral or account setup costs","Not a guarantee of gasless collection, user demand, legality or commercial eligibility"],actualRevenue:null,decision:"RESEARCH_ONLY_NO_LIVE_CAPITAL"},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
