"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const SETTLEMENT="0x9008d19f58aabd9ed0d60971565aa8510560ab41";
const SETTLED="0x40338ce1a7c49204f0099533b1e9a7ee0a3d261f84974ab7af36105b8c4e9db4";
const TRADE="0xa07a543ab8a018198e99ca0184c93fe9050a79400a0a723441f84de1d972cc17";
const chains={Ethereum:[1,"ethereum"],Gnosis:[100,"gnosis"],Arbitrum:[42161,"arbitrum-one"],Base:[8453,"base"]};
const hash=x=>typeof x==="string"&&/^0x[0-9a-f]{64}$/i.test(x);
const quantity=x=>{if(typeof x!=="string"||!/^0x[0-9a-f]{1,64}$/i.test(x))throw Error("invalid RPC quantity");return BigInt(x);};
function summarize(tx,r){
 if(!r||!hash(tx)||r.transactionHash?.toLowerCase()!==tx.toLowerCase()||!hash(r.blockHash)||!Array.isArray(r.logs))throw Error("receipt mismatch");
 const gas=quantity(r.gasUsed),price=quantity(r.effectiveGasPrice);
 if(r.status!=="0x1"&&r.status!=="0x0")throw Error("unknown receipt status");
 const logs=r.logs.filter(l=>l.address?.toLowerCase()===SETTLEMENT&&l.removed!==true&&Array.isArray(l.topics));
 const event=(topic)=>logs.filter(l=>l.topics.length===2&&l.topics[0]?.toLowerCase()===topic&&/^0x0{24}[0-9a-f]{40}$/i.test(l.topics[1]));
 const settlements=event(SETTLED).filter(l=>l.data==="0x").length;
 const trades=event(TRADE).length;
 return {tx,blockHash:r.blockHash,blockNumber:quantity(r.blockNumber).toString(),status:r.status==="0x1"?(settlements>0?"SETTLEMENT_EVENT_OBSERVED":"NO_SETTLEMENT_EVENT"):"TRANSACTION_REVERTED",settlementEvents:settlements,tradeEventCount:trades,gasUsed:gas.toString(),effectiveGasPriceWei:price.toString(),executionGasCostWei:(gas*price).toString(),totalNetworkFeeVerified:false,solverProfit:null};
}
async function rpc(url,method,params){
 if(!["eth_chainId","eth_getTransactionReceipt"].includes(method))throw Error("read-only methods only");
 const res=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error("RPC HTTP "+res.status);const j=await res.json();if(j.id!==1||j.error||j.result==null)throw Error("missing RPC result");return j.result;
}
async function inspect(n){
 const c=chains[n.network];if(!c||n.status!=="OK")return {network:n.network,status:"UNKNOWN",receipts:[]};
 const sample=[...new Set((n.receiptSample??[]).filter(hash))].slice(0,3);
 if(!sample.length)return {network:n.network,status:"NO_REPORTED_TRANSACTIONS",receipts:[]};
 const url="https://"+c[1]+"-rpc.publicnode.com";
 try{
 if(quantity(await rpc(url,"eth_chainId",[]))!==BigInt(c[0]))throw Error("chain mismatch");
 const receipts=await Promise.all(sample.map(async tx=>{try{return summarize(tx,await rpc(url,"eth_getTransactionReceipt",[tx]));}catch(e){return {tx,status:"UNKNOWN",error:e.message};}}));
 return {network:n.network,status:"SAMPLED",receipts};
 }catch(e){return {network:n.network,status:"UNKNOWN",receipts:[],error:e.message};}
}
function selfTest(){
 const tx="0x"+"1".repeat(64), topic="0x"+"0".repeat(24)+"2".repeat(40), blockHash="0x"+"3".repeat(64);
 const log={address:SETTLEMENT,topics:[SETTLED,topic],data:"0x"},r={transactionHash:tx,blockHash,blockNumber:"0x1",status:"0x1",gasUsed:"0x10",effectiveGasPrice:"0x2",logs:[log]};
 const x=summarize(tx,r);assert.equal(x.status,"SETTLEMENT_EVENT_OBSERVED");assert.equal(x.executionGasCostWei,"32");assert.equal(x.solverProfit,null);assert.equal(x.totalNetworkFeeVerified,false);assert.equal(summarize(tx,{...r,status:"0x0"}).status,"TRANSACTION_REVERTED");assert.equal(summarize(tx,{...r,logs:[{...log,address:"0x"+"4".repeat(40)}]}).status,"NO_SETTLEMENT_EVENT");assert.equal(summarize(tx,{...r,logs:[{...log,removed:true}]}).settlementEvents,0);assert.equal(summarize(tx,{...r,logs:[log,{...log,topics:[TRADE,topic]}]}).tradeEventCount,1);assert.throws(()=>summarize(tx,{...r,transactionHash:blockHash}));assert.throws(()=>summarize(tx,{...r,effectiveGasPrice:null}));console.log(JSON.stringify({passed:10}));
}
async function main(){if(process.argv.includes("--self-test")){selfTest();return;}const c=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));if(c.mode!=="HISTORICAL_COMPETITION_CENSUS")throw Error("wrong evidence mode");console.log(JSON.stringify({mode:"HISTORICAL_RECEIPT_AUDIT",atomicReplayPerformed:false,profitMeasured:false,finalityVerified:false,networks:await Promise.all(c.networks.map(inspect))},null,2));}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
