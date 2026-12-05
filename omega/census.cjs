"use strict";
const assert=require("node:assert/strict");
const networks=[{name:"Ethereum",id:1,type:"Dutch_V2"},{name:"Arbitrum",id:42161,type:"Dutch_V3"},{name:"Base",id:8453,type:"Dutch_V3"},{name:"Unichain",id:130,type:"Dutch_V3"}];
function census(n,p){
 if(!p||!Array.isArray(p.orders)||p.orders.length>50)throw Error("unexpected order page");
 const hashes=new Set();let duplicates=0,invalid=0;
 for(const o of p.orders){
  if(!o||o.chainId!==n.id||o.type!==n.type||o.orderStatus!=="open"||typeof o.orderHash!=="string"||!/^0x[0-9a-f]{64}$/i.test(o.orderHash)){invalid++;continue;}
  const h=o.orderHash.toLowerCase();if(hashes.has(h))duplicates++;else hashes.add(h);
 }
 return {network:n.name,chainId:n.id,type:n.type,status:"OK",received:p.orders.length,uniqueOpen:hashes.size,duplicates,invalid,paginationPresent:!!p.cursor,hashes:[...hashes]};
}
async function inspect(n){
 try{const u=new URL("https://api.uniswap.org/v2/orders");u.search=new URLSearchParams({orderStatus:"open",chainId:String(n.id),orderType:n.type,limit:"50"});
 const r=await fetch(u,{method:"GET",redirect:"error",signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("HTTP "+r.status);
 return census(n,await r.json());
 }catch(e){return {network:n.name,chainId:n.id,type:n.type,status:"UNKNOWN",received:null,uniqueOpen:null,error:e.message};}
}
async function main(){
 if(process.argv.includes("--self-test")){
 const n=networks[1],o={chainId:n.id,type:n.type,orderStatus:"open",orderHash:"0x"+"1".repeat(64)};
 assert.equal(census(n,{orders:[o]}).uniqueOpen,1);
 assert.equal(census(n,{orders:[o,o]}).duplicates,1);
 assert.equal(census(n,{orders:[{...o,chainId:1}]}).invalid,1);
 assert.equal(census(n,{orders:[{...o,type:"Dutch_V2"}]}).invalid,1);
 assert.equal(census(n,{orders:[{...o,orderStatus:"filled"}]}).uniqueOpen,0);
 assert.equal(census(n,{orders:[],cursor:"next"}).paginationPresent,true);
 assert.throws(()=>census(n,{orders:null}));
 assert.equal(census(n,{orders:[null]}).invalid,1);
 console.log(JSON.stringify({passed:8}));return;
 }
 console.log(JSON.stringify({mode:"READ_ONLY_ORDER_CENSUS",sampledAt:new Date().toISOString(),crossChainMatching:false,executionVerified:false,networks:await Promise.all(networks.map(inspect))},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
