"use strict";
const fs=require("node:fs"), assert=require("node:assert/strict");
function evidence(reports,census,cow){
 if(!Array.isArray(reports)||!reports.length||reports.some(r=>r.mode!=="PAPER_RESEARCH_ONLY"||!Array.isArray(r.scans)))throw Error("invalid research evidence");
 const samples=reports.map(r=>{const s=r.scans.find(x=>x.scenario==="conservative");if(!s||![s.received,s.accepted,s.examined,s.candidateCount].every(x=>Number.isSafeInteger(x)&&x>=0)||s.accepted>s.received||s.candidateCount>s.examined)throw Error("invalid sample");return {at:r.retrievedAt,received:s.received,accepted:s.accepted,examined:s.examined,candidates:s.candidateCount};});
 const total=k=>samples.reduce((a,s)=>a+s[k],0);
 const uniqueCandidateGroups=new Set();
 for(const r of reports)for(const s of r.scans)for(const c of s.candidates??[]){if(Array.isArray(c.orders)&&c.orders.length>=2)uniqueCandidateGroups.add(c.orders.slice().sort().join(":"));}
 const networks=(census?.networks??[]).map(n=>({network:n.network,status:n.status,uniqueOpen:n.status==="OK"?n.uniqueOpen:null}));
 const historical=(cow?.networks??[]).map(n=>({network:n.network,status:n.status,auctionId:n.auctionId??null,auctionOrders:n.status==="OK"?n.uniqueAuctionOrders:null,knownSolvers:n.status==="OK"?n.uniqueKnownSolvers:null,touched:n.status==="OK"?n.auctionOrdersTouched:null,access:"HISTORICAL_ONLY"}));
 const historicalCount=historical.filter(n=>Number.isSafeInteger(n.auctionOrders)).reduce((a,n)=>a+n.auctionOrders,0);
 return {mode:"ECONOMIC_EVIDENCE_ONLY",samples:samples.length,firstSample:samples[0].at,lastSample:samples.at(-1).at,orderObservations:total("received"),acceptedObservations:total("accepted"),combinationsExamined:total("examined"),conservativeCandidateObservations:total("candidates"),distinctDisplayedCandidateGroups:uniqueCandidateGroups.size,countsAreNotIndependentTrades:true,networks,historical,historicalOrderCountAcrossAuctions:historicalCount,decision:"NO_GO_FOR_LIVE_CAPITAL",researchPriority:historicalCount>0?"ASSESS_AUTHORIZED_COW_ACCESS_AND_HISTORICAL_REPLAY":"COLLECT_MORE_PUBLIC_EVIDENCE",atomicSettlementVerified:false,realizedProfit:null,expectedDailyProfit:null,blockers:["No verified atomic settlement","No verified entitlement to residual","No competition-adjusted execution or costs","CoW access eligibility not established","Short nonrepresentative observation window"],limitations:["Historical auction order counts are not open executable orders or fills","Candidate counts may include repeat observations; distinct groups count displayed candidates only","No daily extrapolation from sparse samples"]};
}
function selfTest(){
 const r={mode:"PAPER_RESEARCH_ONLY",retrievedAt:"t",scans:[{scenario:"conservative",received:2,accepted:2,examined:1,candidateCount:1,candidates:[{orders:["a","b"]}]},{scenario:"decay_end",candidates:[{orders:["b","a"]}]}]};
 const c={networks:[{network:"A",status:"UNKNOWN",uniqueOpen:50}]},w={networks:[{network:"A",status:"OK",uniqueAuctionOrders:100,auctionOrdersTouched:1,uniqueKnownSolvers:2}]};
 const x=evidence([r,r],c,w);
 assert.equal(x.orderObservations,4);assert.equal(x.distinctDisplayedCandidateGroups,1);assert.equal(x.conservativeCandidateObservations,2);assert.equal(x.historicalOrderCountAcrossAuctions,100);assert.equal(x.networks[0].uniqueOpen,null);assert.equal(x.historical[0].access,"HISTORICAL_ONLY");assert.equal(x.expectedDailyProfit,null);assert.equal(x.decision,"NO_GO_FOR_LIVE_CAPITAL");assert.equal(x.atomicSettlementVerified,false);assert.throws(()=>evidence([],c,w));assert.throws(()=>evidence([{...r,mode:"LIVE"}],c,w));assert.equal(evidence([r],c,{networks:[]}).researchPriority,"COLLECT_MORE_PUBLIC_EVIDENCE");
 console.log(JSON.stringify({passed:12}));
}
if(process.argv.includes("--self-test"))selfTest();else{
 const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
 console.log(JSON.stringify(evidence(process.argv.slice(4).map(read),read(process.argv[2]),read(process.argv[3])),null,2));
}
