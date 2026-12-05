"use strict";
const assert=require("node:assert/strict");
const networks=[["Ethereum","mainnet"],["Gnosis","xdai"],["Arbitrum","arbitrum_one"],["Base","base"]];
const uid=x=>typeof x==="string"&&/^0x[0-9a-f]{112}$/i.test(x);
function summarize(p){
 if(!p||!Number.isSafeInteger(p.auctionId)||p.auctionId<0||!Array.isArray(p.auction?.orders)||!Array.isArray(p.solutions)||!Array.isArray(p.transactionHashes))throw Error("unexpected competition schema");
 if(!p.auction.orders.every(uid)||!p.transactionHashes.every(x=>typeof x==="string"&&/^0x[0-9a-f]{64}$/i.test(x)))throw Error("invalid identifiers");
 const orders=new Set(p.auction.orders.map(x=>x.toLowerCase()));
 const solvers=new Set(), touched=new Set();let winners=0,filtered=0;
 for(const s of p.solutions){
  if(!s||!Array.isArray(s.orders)||!s.orders.every(o=>uid(o?.id)))throw Error("invalid solution");
  if(typeof s.solverAddress==="string"&&/^0x[0-9a-f]{40}$/i.test(s.solverAddress)&&!/^0x0{40}$/i.test(s.solverAddress))solvers.add(s.solverAddress.toLowerCase());
  if(s.isWinner===true)winners++;
  if(s.filteredOut===true)filtered++;
  for(const o of s.orders)if(orders.has(o.id.toLowerCase()))touched.add(o.id.toLowerCase());
 }
 return {auctionId:p.auctionId,auctionStartBlock:p.auctionStartBlock??null,uniqueAuctionOrders:orders.size,solutions:p.solutions.length,uniqueKnownSolvers:solvers.size,winningSolutions:winners,filteredSolutions:filtered,auctionOrdersTouched:touched.size,reportedTransactionHashes:new Set(p.transactionHashes.map(x=>x.toLowerCase())).size,receiptSample:[...new Set(p.transactionHashes.map(x=>x.toLowerCase()))].slice(0,3)};
}
async function inspect([network,path]){
 const source="https://api.cow.fi/"+path+"/api/v2/solver_competition/latest";
 try{const r=await fetch(source,{method:"GET",redirect:"error",signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("HTTP "+r.status);return {network,source,status:"OK",...summarize(await r.json())};}
 catch(e){return {network,source,status:"UNKNOWN",error:e.message};}
}
async function main(){
 if(process.argv.includes("--self-test")){
 const id="0x"+"1".repeat(112),addr="0x"+"a".repeat(40),tx="0x"+"b".repeat(64),s={solverAddress:addr,isWinner:true,orders:[{id}]},p={auctionId:1,auction:{orders:[id,id]},solutions:[s,s],transactionHashes:[tx,tx]};
 const x=summarize(p);
 assert.equal(x.uniqueAuctionOrders,1);assert.equal(x.uniqueKnownSolvers,1);assert.equal(x.solutions,2);assert.equal(x.winningSolutions,2);assert.equal(x.auctionOrdersTouched,1);assert.equal(x.reportedTransactionHashes,1);assert.throws(()=>summarize({...p,auction:null}));assert.throws(()=>summarize({...p,solutions:[{orders:[{id:"bad"}]}]}));
 console.log(JSON.stringify({passed:8}));return;
 }
 console.log(JSON.stringify({mode:"HISTORICAL_COMPETITION_CENSUS",sampledAt:new Date().toISOString(),liveOrders:false,profitMeasured:false,networks:await Promise.all(networks.map(inspect))},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
