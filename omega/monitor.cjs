"use strict";
// Bounded public-market polling. No wallet, signing, order submissions or broadcasts.
const assert=require("node:assert/strict");
const {scan}=require("./scanner.cjs");
const {explore}=require("./extended-cycles.cjs");
const {setTimeout:sleep}=require("node:timers/promises");
const SOURCE="https://api.uniswap.org/v2/orders?orderStatus=open&chainId=1&orderType=Dutch_V2&limit=50";
function sample(rows,now){
 const scans=["conservative","decay_end"].map(s=>scan(rows,s,now));
 const extended=["conservative","decay_end"].map(s=>explore(rows,now,s));
 return {status:"OK",at:new Date(now*1000).toISOString(),received:rows.length,accepted:scans[0].accepted,extended,orderHashes:[...new Set(rows.filter(r=>typeof r?.orderHash==="string"&&/^0x[0-9a-f]{64}$/i.test(r.orderHash)).map(r=>r.orderHash.toLowerCase()))],scans:scans.map(s=>({scenario:s.scenario,examined:s.examined,rejected:s.rejected,candidateCount:s.candidateCount,displayedGroups:s.candidates.map(c=>c.orders.slice().sort().join(":"))}))};
}
function aggregate(samples){
 const good=samples.filter(s=>s.status==="OK"),orders=new Set(),groups=new Set();let observed=0,accepted=0,conservative=0,truncated=0;
 for(const s of good){
  observed+=s.received;accepted+=s.accepted;for(const h of s.orderHashes)orders.add(h);
  for(const x of s.scans){
   if(x.scenario==="conservative")conservative+=x.candidateCount;
   if(x.candidateCount>x.displayedGroups.length)truncated++;
   for(const g of x.displayedGroups)groups.add(g);
  }
 }
 const extendedGroups=new Set();let extendedStructural=0,extendedTruncated=0;
 for(const s of good)for(const e of s.extended??[]){extendedStructural+=e.structuralCycles;if(e.truncated)extendedTruncated++;for(const g of e.displayedGroups)extendedGroups.add(g);}
 return {extendedStructuralCycleObservations:extendedStructural,extendedDistinctDisplayedGroups:extendedGroups.size,extendedTruncatedScenarioSamples:extendedTruncated,mode:"BOUNDED_PUBLIC_PAPER_MONITOR",source:SOURCE,startedAt:samples[0]?.at??null,finishedAt:samples.at(-1)?.at??null,attempted:samples.length,successful:good.length,failed:samples.length-good.length,health:good.length===samples.length&&good.length>0?"OK":good.length?"DEGRADED":"UNAVAILABLE",orderObservations:observed,distinctObservedOrderHashes:orders.size,acceptedObservations:accepted,conservativeCandidateObservations:conservative,distinctDisplayedGroups:groups.size,truncatedScenarioSamples:truncated,atomicSimulation:"NOT_PERFORMED",profitMeasured:false,realizedProfit:null,expectedDailyProfit:null,samples:samples.map(({orderHashes,scans,extended,...s})=>({...s,extended:extended?.map(({displayedGroups,...e})=>e),scans:scans?.map(({displayedGroups,...x})=>x)})),limitations:["Counts reflect sampled observations only; orders can repeat or be missed between polls","No claim of uninterrupted monitoring","No signature, atomic settlement or economic profit verification","Extended exploration is limited to simple four-to-six-order cycles with a fixed search budget"]};
}
function pollCount(value){
 if(value===undefined)return 12;
 if(!["12","60"].includes(value))throw Error("unsupported sample count; use 12 or 60");
 return Number(value);
}
async function live(){
 const target=pollCount(process.env.OMEGA_MONITOR_SAMPLES);
 const samples=[];
 for(let i=0;i<target;i++){
  try{
   const r=await fetch(SOURCE,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("HTTP "+r.status);
   const p=await r.json();samples.push(sample(p.orders,Math.floor(Date.now()/1000)));
  }catch(e){samples.push({status:"UNKNOWN",at:new Date().toISOString(),error:e.message});}
  if(i+1<target)await sleep(10000);
 }
 const result={...aggregate(samples),targetSamples:target,intervalSeconds:10,campaignVerdict:samples.some(s=>s.status==="OK"&&[...(s.scans??[]),...(s.extended??[])].some(x=>x.candidateCount>0))?"UNVERIFIED_CANDIDATE_OBSERVED":samples.every(s=>s.status==="OK")?"NO_CANDIDATE_IN_OBSERVED_WINDOW":"INCOMPLETE_EVIDENCE",liveCapitalDecision:"NO_GO"};
 console.log(JSON.stringify(result,null,2));
 if(result.health==="UNAVAILABLE")process.exitCode=2;
}
function selfTest(){
 const a=sample([],100),failure={status:"UNKNOWN",at:"t",error:"timeout"};
 const fake={...a,received:2,accepted:2,orderHashes:["a","b"],scans:[{scenario:"conservative",candidateCount:1,displayedGroups:["a:b"]},{scenario:"decay_end",candidateCount:1,displayedGroups:["a:b"]}]};
 let x=aggregate([fake,fake,failure]);
 assert.equal(x.attempted,3);assert.equal(x.successful,2);assert.equal(x.failed,1);assert.equal(x.health,"DEGRADED");assert.equal(x.orderObservations,4);assert.equal(x.distinctObservedOrderHashes,2);assert.equal(x.distinctDisplayedGroups,1);assert.equal(x.conservativeCandidateObservations,2);assert.equal(x.realizedProfit,null);assert.equal(aggregate([failure]).health,"UNAVAILABLE");assert.equal(aggregate([a]).health,"OK");assert.equal(aggregate([{...fake,scans:[{scenario:"conservative",candidateCount:101,displayedGroups:["a:b"]}]}]).truncatedScenarioSamples,1);
 assert.equal(pollCount(undefined),12);assert.equal(pollCount("60"),60);assert.throws(()=>pollCount("0"));assert.throws(()=>pollCount("600"));
 console.log(JSON.stringify({passed:16}));
}
if(process.argv.includes("--self-test"))selfTest();else live().catch(e=>{console.error(e.message);process.exitCode=1;});
