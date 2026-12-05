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
// Independent spot reference only: Kraken ticker has no per-quote exchange timestamp.
// Local reception timestamps constrain observation order, not market-data freshness.
function priceAtoms(v){
 if(typeof v!=="string"||!/^\d{1,10}(\.\d{1,8})?$/.test(v))throw Error("invalid reference price");
 const [a,b=""]=v.split(".");
 const n=BigInt(a)*100000000n+BigInt(b.padEnd(8,"0"));if(n<=0n)throw Error("zero reference price");return n;
}
function parseReference(q){
 if(!Array.isArray(q?.error)||q.error.length||!q.result||Object.keys(q.result).length!==1)throw Error("reference response mismatch");
 const k=Object.keys(q.result)[0];
 if(!["SOLUSDC","SOL/USDC"].includes(k))throw Error("reference pair mismatch");
 const r=q.result[k],bid=priceAtoms(r.b?.[0]),ask=priceAtoms(r.a?.[0]);
 if(ask<bid)throw Error("crossed reference market");
 return {bid:bid.toString(),ask:ask.toString(),midNumerator:(bid+ask).toString(),midDenominator:"200000000"};
}
async function reference(){
 const started=Date.now();
 try{
  const r=await fetch("https://api.kraken.com/0/public/Ticker?pair=SOLUSDC",{method:"GET",redirect:"error",signal:AbortSignal.timeout(5000),headers:{accept:"application/json"}});
  if(!r.ok)throw Error("HTTP "+r.status);
  const parsed=parseReference(await r.json()),receivedAtMs=Date.now();
  return {status:"REFERENCE_ONLY",...parsed,receivedAtMs,requestMs:receivedAtMs-started,exchangeTimestampVerified:false};
 }catch(e){return {status:"UNKNOWN",reason:e.message};}
}
function compareReference(before,after,round,forward,reverse,startMs,endMs){
 if(before?.status!=="REFERENCE_ONLY"||after?.status!=="REFERENCE_ONLY"||round?.status!=="SEQUENTIAL_QUOTE_ESTIMATE_ONLY")return {status:"UNKNOWN",reason:"missing reference or quote pair"};
 if(before.receivedAtMs>startMs||startMs-before.receivedAtMs>5000||after.receivedAtMs<endMs||after.receivedAtMs-endMs>5000)return {status:"UNKNOWN",reason:"reference timing outside bound"};
 const b=BigInt(before.midNumerator),a=BigInt(after.midNumerator);
 // USDC atoms / SOL atoms, adjusted for 6 versus 9 decimals.
 const buyN=BigInt(forward.inputAtoms)*1000n,buyD=BigInt(forward.expectedOutputAtoms);
 const sellN=BigInt(reverse.expectedOutputAtoms)*1000n,sellD=BigInt(reverse.inputAtoms);
 const scale=10000000000n,den=200000000n;
 return {status:"INDICATIVE_CROSS_MARKET_REFERENCE_ONLY",referenceMidMoveMicroBps:((a-b)*scale/b).toString(),buyVersusBeforeMidMicroBps:((buyN*den-b*buyD)*scale/(b*buyD)).toString(),sellVersusAfterMidMicroBps:((sellN*den-a*sellD)*scale/(a*sellD)).toString(),exchangeTimestampVerified:false,feesAndDepthVerified:false,causalityEstablished:false,arbitrageVerified:false};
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
 const mark=parseReference({error:[],result:{SOLUSDC:{a:["101.00"],b:["99.00"]}}});
 assert.equal(mark.midNumerator,"20000000000");
 assert.throws(()=>parseReference({error:[],result:{OTHER:{a:["101"],b:["99"]}}}));
 assert.throws(()=>parseReference({error:[],result:{SOLUSDC:{a:["99"],b:["101"]}}}));
 assert.throws(()=>priceAtoms("1e2"));
 assert.throws(()=>priceAtoms("0"));
 const rb={status:"REFERENCE_ONLY",...mark,receivedAtMs:1000};
 const ra={...rb,receivedAtMs:3000};
 const rr=roundTrip(forward,back,1000);
 assert.equal(compareReference(rb,ra,rr,forward,back,1000,2000).referenceMidMoveMicroBps,"0");
 assert.equal(compareReference(rb,ra,rr,forward,back,1000,2000).buyVersusBeforeMidMicroBps,"0");
 assert.equal(compareReference(rb,ra,rr,forward,back,1000,2000).sellVersusAfterMidMicroBps,"-100000000");
 assert.equal(compareReference(rb,{...ra,receivedAtMs:8000},rr,forward,back,1000,2000).status,"UNKNOWN");
 assert.equal(compareReference({status:"UNKNOWN"},ra,rr,forward,back,1000,2000).status,"UNKNOWN");
 console.log(JSON.stringify({passed:31}));
}
async function main(){
 if(process.argv.includes("--self-test"))return selfTest();
 const samples=[];
 for(const amount of ["10000000","100000000","1000000000"]){
  if(samples.length)await new Promise(r=>setTimeout(r,2500));
  try{
   const before=await reference();
   const t=Date.now(),forward=await getQuote(USDC,SOL,amount);
   let diagnostic;
   try{
    await new Promise(r=>setTimeout(r,1500));
    const reverse=await getQuote(SOL,USDC,forward.expectedOutputAtoms);
    const end=Date.now();
    diagnostic=roundTrip(forward,reverse,end-t);
    const after=await reference();
    diagnostic.referenceComparison=compareReference(before,after,diagnostic,forward,reverse,t,end);
    diagnostic.referenceBefore=before;diagnostic.referenceAfter=after;
   }catch(e){diagnostic={status:"UNKNOWN",reason:e.message,profitVerified:false};}
   samples.push({...forward,roundTrip:diagnostic});
  }catch(e){samples.push({status:"UNKNOWN",inputUSDCAtoms:amount,reason:e.message});}
 }
 console.log(JSON.stringify({mode:"KEYLESS_QUOTE_PRODUCT_FEASIBILITY_ONLY",sampledAt:new Date().toISOString(),samples,indicativeQuoteCount:samples.filter(x=>x.status==="INDICATIVE_QUOTE_ONLY").length,feeScenarios:[1000,10000,100000].map(v=>({hypotheticalDailyVolumeUSD:v,grossFeeBps:50,platformShareBps:2000,illustrativeRevenueUSDCents:feeScenario(BigInt(v)*100n)})),limitations:["No trading or referral setup; no wallets or user transactions","Sequential quote estimates are not simultaneous or executable; exclude actual network and account costs, execution slippage and settlement risk","Not a measured income forecast; volume is hypothetical","Fee scenario does not predict actual quote pricing with referral or account setup costs","Not a guarantee of gasless collection, user demand, legality or commercial eligibility"],validRoundTripEstimates:samples.filter(x=>x.roundTrip?.status==="SEQUENTIAL_QUOTE_ESTIMATE_ONLY").length,validReferenceComparisons:samples.filter(x=>x.roundTrip?.referenceComparison?.status==="INDICATIVE_CROSS_MARKET_REFERENCE_ONLY").length,actualRevenue:null,decision:"RESEARCH_ONLY_NO_LIVE_CAPITAL"},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
