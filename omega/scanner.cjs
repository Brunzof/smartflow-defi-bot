"use strict";
// SMARTFLOW Omega: research-only, no signing, no transaction submission.
function normalize(row, scenario) {
  const addr = x => typeof x === "string" && /^0x[0-9a-f]{40}$/i.test(x) && !/^0x0{40}$/i.test(x) && !/^0xe{40}$/i.test(x) ? x.toLowerCase() : null;
  const amount = x => {if(typeof x !== "string" || !/^[0-9]{1,78}$/.test(x)) throw Error("amount"); const n=BigInt(x); if(n<=0n || n>=2n**256n) throw Error("range");return n;};
  try {
    if(row.type!=="Dutch_V2" || row.orderStatus!=="open" || row.chainId!==1 || !/^0x[0-9a-f]{64}$/i.test(row.orderHash) || !addr(row.swapper)) return null;
    const i=row.effectiveInput, outputs=row.effectiveOutputs, c=row.cosignerData;
    if(!i || !Array.isArray(outputs) || !outputs.length || !c || !Number.isSafeInteger(c.decayStartTime) || !Number.isSafeInteger(c.decayEndTime) || c.decayEndTime<c.decayStartTime) return null;
    const pick=(o,input)=>{const a=amount(o.startAmount),b=amount(o.endAmount);return scenario==="decay_end" ? b : input ? (a<b?a:b) : (a>b?a:b);};
    const token=addr(i.token); if(!token) return null;
    const changes=new Map([[token,pick(i,true)]]);
    for(const o of outputs){const t=addr(o.token);if(!t || !addr(o.recipient)) return null;changes.set(t,(changes.get(t)||0n)-pick(o,false));}
    return {id:row.orderHash.toLowerCase(),maker:addr(row.swapper),end:c.decayEndTime,changes};
  } catch {return null;}
}
function scan(rows,scenario) {
  if(!["conservative","decay_end"].includes(scenario)) throw Error("scenario");
  if(!Array.isArray(rows)||rows.length>50) throw Error("unexpected order page");
  const counts=new Map();
  for(const r of rows){const id=String(r?.orderHash).toLowerCase();counts.set(id,(counts.get(id)||0)+1);}
  const orders=rows.filter(r=>counts.get(String(r?.orderHash).toLowerCase())===1).map(r=>normalize(r,scenario)).filter(Boolean);
  const candidates=[];let examined=0;
  function check(group){
    examined++;
    if(new Set(group.map(o=>o.maker)).size!==group.length) return;
    const net=new Map(),funded=new Set(),owed=new Set();
    for(const o of group)for(const [token,n] of o.changes){net.set(token,(net.get(token)||0n)+n);if(n>0n)funded.add(token);if(n<0n)owed.add(token);}
    if([...funded].some(t=>!owed.has(t)) || [...owed].some(t=>!funded.has(t))) return;
    // Require one connected group of mutually related orders.
    const reachable=new Set([0]);for(let p=0;p<group.length;p++)for(let a=0;a<group.length;a++)if(reachable.has(a))for(let b=0;b<group.length;b++)if([...group[a].changes].some(([t,n])=>n*(group[b].changes.get(t)||0n)<0n))reachable.add(b);
    if(reachable.size!==group.length || [...net.values()].some(n=>n<0n) || ![...net.values()].some(n=>n>0n))return;
    if(candidates.length<100)candidates.push({orders:group.map(o=>o.id),notBeforeDecayEnd:Math.max(...group.map(o=>o.end)),grossResidualRaw:Object.fromEntries([...net].filter(([,n])=>n>0n).map(([t,n])=>[t,n.toString()])),status:"UNVERIFIED_MATH_ONLY"});
  }
  for(let i=0;i<orders.length;i++)for(let j=i+1;j<orders.length;j++){check([orders[i],orders[j]]);for(let k=j+1;k<orders.length;k++)check([orders[i],orders[j],orders[k]]);}
  return {scenario,received:rows.length,accepted:orders.length,examined,candidates,displayCap:100,realizedProfit:null,netProfit:null};
}
function selfTest(){
 const token=n=>"0x"+n.toString(16).padStart(40,"0"), hash=n=>"0x"+n.toString(16).padStart(64,"0");
 const order=(id,a,b,x,y,end=y)=>({type:"Dutch_V2",orderStatus:"open",chainId:1,orderHash:hash(id),swapper:token(id+20),effectiveInput:{token:token(a),startAmount:String(x),endAmount:String(x)},effectiveOutputs:[{token:token(b),recipient:token(id+20),startAmount:String(y),endAmount:String(end)}],cosignerData:{decayStartTime:100,decayEndTime:200}});
 const a=order(1,1,2,10000,300),b=order(2,2,3,300,9970),c=order(3,3,1,9970,9950);
 let count=0;const eq=(a,b)=>{if(a!==b)throw Error(`test ${count+1}: ${a} != ${b}`);count++;};
 eq(scan([a,b,c],"conservative").candidates[0].grossResidualRaw[token(1)],"50");
 eq(scan([a,b],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10001)],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10000)],"conservative").candidates.length,0);
 eq(scan([a,b,{...c,chainId:8453}],"conservative").accepted,2);
 eq(scan([a,b,c,c],"conservative").accepted,2);
 eq(scan([a,b,{...c,orderStatus:"filled"}],"conservative").accepted,2);
 eq(scan([a,b,{...c,swapper:a.swapper}],"conservative").candidates.length,0);
 eq(scan([a,b,{...c,effectiveOutputs:[...c.effectiveOutputs,{token:token(4),recipient:token(33),startAmount:"1",endAmount:"1"}]}],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10010,9950)],"conservative").candidates.length,0);
 eq(scan([a,b,order(3,3,1,9970,10010,9950)],"decay_end").candidates.length,1);
 eq(scan([a,b,{...c,effectiveInput:undefined}],"conservative").accepted,2);
 eq(scan([a,b,{...c,effectiveInput:{...c.effectiveInput,startAmount:"0"}}],"conservative").accepted,2);
 eq(scan([a,b,c],"conservative").realizedProfit,null);
 return {passed:count};
}
const URL="https://api.uniswap.org/v2/orders?orderStatus=open&chainId=1&orderType=Dutch_V2&limit=50";
async function main(){
 if(process.argv.includes("--self-test")){console.log(JSON.stringify(selfTest()));return;}
 const response=await fetch(URL,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json"}});
 if(!response.ok)throw Error("HTTP "+response.status);
 const data=await response.json();if(!Array.isArray(data.orders))throw Error("Unexpected API schema");
 console.log(JSON.stringify({mode:"PAPER_RESEARCH_ONLY",source:URL,retrievedAt:new Date().toISOString(),feeEstimate:null,atomicSimulation:"NOT_PERFORMED",scans:[scan(data.orders,"conservative"),scan(data.orders,"decay_end")]},null,2));
}
if(require.main===module)main().catch(e=>{console.error("SCAN_FAILED:",e.message);process.exitCode=1;});
module.exports={normalize,scan,selfTest};
