"use strict";
// Research-only keyless quotes. No wallet, referral account, order execution or transaction storage.
const assert=require("node:assert/strict");
const USDC="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL="So11111111111111111111111111111111111111112";
const qty=x=>typeof x==="string"&&/^[0-9]{1,20}$/.test(x)&&BigInt(x)>0n&&BigInt(x)<2n**64n;
function quoteSummary(q,amount,input=USDC,output=SOL){
 if(!q||q.inputMint!==input||q.outputMint!==output||q.inAmount!==amount||!qty(q.outAmount))throw Error("unexpected quote identity or amounts");
 if(q.transaction!==null&&q.transaction!=="")throw Error("unexpected transaction payload");
 if(q.errorCode!=null||q.errorMessage||q.error)throw Error("quote error");
 if(!Number.isSafeInteger(q.feeBps)||q.feeBps<0||q.feeBps>10000)throw Error("invalid fee rate");
 return {status:"INDICATIVE_QUOTE_ONLY",inputMint:input,outputMint:output,inputAtoms:amount,expectedOutputAtoms:q.outAmount,quotedTotalFeeBps:q.feeBps,transactionReceived:false,executionVerified:false};
}
function roundTrip(a,b,elapsedMs){
 if(!Number.isSafeInteger(elapsedMs)||elapsedMs<0||elapsedMs>15000||a?.status!=="INDICATIVE_QUOTE_ONLY"||b?.status!=="INDICATIVE_QUOTE_ONLY"||a.inputMint!==USDC||a.outputMint!==SOL||b.inputMint!==SOL||b.outputMint!==USDC||a.expectedOutputAtoms!==b.inputAtoms||!qty(a.inputAtoms)||!qty(b.expectedOutputAtoms))throw Error("unmatched or stale quote pair");
 const start=BigInt(a.inputAtoms),end=BigInt(b.expectedOutputAtoms);
 return {status:"SEQUENTIAL_QUOTE_ESTIMATE_ONLY",startUSDCAtoms:start.toString(),returnUSDCAtoms:end.toString(),differenceUSDCAtoms:(end-start).toString(),differenceBpsNumerator:((end-start)*10000n).toString(),differenceBpsDenominator:start.toString(),differenceMicroBps:((end-start)*10000000000n/start).toString(),differenceSign:end===start?"ZERO":end>start?"POSITIVE":"NEGATIVE",elapsedMs,networkFeesIncluded:false,profitVerified:false};
}
async function getQuote(input,output,amount){
 const url=new URL("https://api.jup.ag/swap/v2/order");
 url.search=new URLSearchParams({inputMint:input,outputMint:output,amount});
 const r=await fetch(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{accept:"application/json"}});
 if(!r.ok)throw Error("HTTP "+r.status);
 return quoteSummary(await r.json(),amount,input,output);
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
 const forward=quoteSummary(q,q.inAmount);
 const back=quoteSummary({...q,inputMint:SOL,outputMint:USDC,inAmount:q.outAmount,outAmount:"9900000"},q.outAmount,SOL,USDC);
 assert.equal(roundTrip(forward,back,1000).differenceMicroBps,"-100000000");
 assert.equal(roundTrip(forward,{...back,expectedOutputAtoms:"10100000"},1000).differenceUSDCAtoms,"100000");
 assert.throws(()=>roundTrip(forward,{...back,inputAtoms:"5"},1000));
 assert.throws(()=>roundTrip(forward,back,15001));
 assert.throws(()=>roundTrip(forward,back,-1));
 assert.throws(()=>roundTrip(back,forward,1000));
 const tiny=roundTrip(forward,{...back,expectedOutputAtoms:"9999999"},1000);
 assert.equal(tiny.differenceSign,"NEGATIVE");
 assert.equal(tiny.differenceMicroBps,"-1000");
 assert.equal(tiny.differenceBpsNumerator,"-10000");
 assert.equal(tiny.differenceBpsDenominator,"10000000");
 assert.equal(roundTrip(forward,{...back,expectedOutputAtoms:forward.inputAtoms},1000).differenceSign,"ZERO");
 console.log(JSON.stringify({passed:21}));
}
async function main(){
 if(process.argv.includes("--self-test"))return selfTest();
 const samples=[];
 for(const amount of ["10000000","100000000","1000000000"]){
  if(samples.length)await new Promise(r=>setTimeout(r,2500));
  try{
   const t=Date.now(),forward=await getQuote(USDC,SOL,amount);
   let diagnostic;
   try{
    await new Promise(r=>setTimeout(r,1500));
    const reverse=await getQuote(SOL,USDC,forward.expectedOutputAtoms);
    diagnostic=roundTrip(forward,reverse,Date.now()-t);
   }catch(e){diagnostic={status:"UNKNOWN",reason:e.message,profitVerified:false};}
   samples.push({...forward,roundTrip:diagnostic});
  }catch(e){samples.push({status:"UNKNOWN",inputUSDCAtoms:amount,reason:e.message});}
 }
 console.log(JSON.stringify({mode:"KEYLESS_QUOTE_PRODUCT_FEASIBILITY_ONLY",sampledAt:new Date().toISOString(),samples,indicativeQuoteCount:samples.filter(x=>x.status==="INDICATIVE_QUOTE_ONLY").length,feeScenarios:[1000,10000,100000].map(v=>({hypotheticalDailyVolumeUSD:v,grossFeeBps:50,platformShareBps:2000,illustrativeRevenueUSDCents:feeScenario(BigInt(v)*100n)})),limitations:["No trading or referral setup; no wallets or user transactions","Sequential quote estimates are not simultaneous or executable; exclude actual network and account costs, execution slippage and settlement risk","Not a measured income forecast; volume is hypothetical","Fee scenario does not predict actual quote pricing with referral or account setup costs","Not a guarantee of gasless collection, user demand, legality or commercial eligibility"],validRoundTripEstimates:samples.filter(x=>x.roundTrip?.status==="SEQUENTIAL_QUOTE_ESTIMATE_ONLY").length,actualRevenue:null,decision:"RESEARCH_ONLY_NO_LIVE_CAPITAL"},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
