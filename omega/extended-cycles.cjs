"use strict";
// Bounded mathematical exploration only: simple cycles of four to six orders.
const assert=require("node:assert/strict");
const {normalize,orderWindow,commonWindow}=require("./scanner.cjs");
function explore(rows,now,scenario="conservative",budget=20000){
 if(!Array.isArray(rows)||rows.length>50||!Number.isSafeInteger(now)||!Number.isSafeInteger(budget)||budget<1||budget>20000||!["conservative","decay_end"].includes(scenario))throw Error("invalid exploration input");
 const counts=new Map();
 for(const r of rows){const id=String(r?.orderHash).toLowerCase();counts.set(id,(counts.get(id)||0)+1);}
 const edges=[],byInput=new Map();
 for(const r of rows){
  if(counts.get(String(r?.orderHash).toLowerCase())!==1)continue;
  const o=normalize(r,scenario);if(!o||o.changes.size!==2)continue;
  const w=orderWindow(r,now);if(w.reason)continue;
  const pos=[...o.changes].filter(([,n])=>n>0n),neg=[...o.changes].filter(([,n])=>n<0n);
  if(pos.length!==1||neg.length!==1)continue;
  const e={...o,window:w,from:pos[0][0],to:neg[0][0],s:pos[0][1],b:-neg[0][1]};
  edges.push(e);if(!byInput.has(e.from))byInput.set(e.from,[]);byInput.get(e.from).push(e);
 }
 edges.sort((a,b)=>a.id.localeCompare(b.id));
 for(const list of byInput.values())list.sort((a,b)=>a.id.localeCompare(b.id));
 const out={scenario,eligibleSimpleEdges:edges.length,steps:0,budget,truncated:false,structuralCycles:0,deficitCycles:0,noCommonWindow:0,zeroSurplus:0,candidateCount:0,displayedGroups:[],status:"UNVERIFIED_MATH_ONLY"};
 function dfs(path,tokens,makers){
  if(out.truncated)return;
  const first=path[0],last=path.at(-1);
  if(last.to===first.from){
   if(path.length<4)return;
   out.structuralCycles++;
   const w=commonWindow(path,scenario,now);if(!w||w.end<=w.start){out.noCommonWindow++;return;}
   const net=new Map();
   for(const e of path){net.set(e.from,(net.get(e.from)||0n)+e.s);net.set(e.to,(net.get(e.to)||0n)-e.b);}
   if([...net.values()].some(n=>n<0n)){out.deficitCycles++;return;}
   if(![...net.values()].some(n=>n>0n)){out.zeroSurplus++;return;}
   out.candidateCount++;if(out.displayedGroups.length<100)out.displayedGroups.push(path.map(e=>e.id).sort().join(":"));
   return;
  }
  if(path.length>=6)return;
  for(const e of byInput.get(last.to)||[]){
   if(out.steps>=budget){out.truncated=true;return;}out.steps++;
   if(e.id<=first.id||makers.has(e.maker)||(tokens.has(e.to)&&e.to!==first.from))continue;
   dfs([...path,e],new Set([...tokens,e.to]),new Set([...makers,e.maker]));
   if(out.truncated)return;
  }
 }
 for(const e of edges){if(out.steps>=budget){out.truncated=true;break;}out.steps++;dfs([e],new Set([e.from,e.to]),new Set([e.maker]));if(out.truncated)break;}
 return out;
}
function selfTest(){
 const addr=n=>"0x"+n.toString(16).padStart(40,"0"),word=n=>BigInt(n).toString(16).padStart(64,"0"),reactor="00000011f84b9aa48e5f8aa8b9897600006289be";
 const row=(id,a,b,s=100,buy=99,deadline=250,start=100,end=200)=>{const maker=addr(id+100);return {type:"Dutch_V2",orderStatus:"open",chainId:1,orderHash:"0x"+word(id),swapper:maker,effectiveInput:{token:addr(a),startAmount:String(s),endAmount:String(s)},effectiveOutputs:[{token:addr(b),recipient:maker,startAmount:String(buy),endAmount:String(buy)}],cosignerData:{decayStartTime:start,decayEndTime:end},encodedOrder:"0x"+[word(32),word(256),...Array(7).fill(word(0)),reactor.padStart(64,"0"),maker.slice(2).padStart(64,"0"),word(id),word(deadline),word(0),word(192),word(0)].join("")};};
 const ring=n=>Array.from({length:n},(_,i)=>row(i+1,i+1,(i+1)%n+1));
 assert.equal(explore(ring(4),150).candidateCount,1);
 assert.equal(explore(ring(5),150).candidateCount,1);
 assert.equal(explore(ring(6),150).candidateCount,1);
 assert.equal(explore(ring(3),150).candidateCount,0);
 assert.equal(explore(ring(7),150).candidateCount,0);
 assert.equal(explore([...ring(4).slice(0,3),row(4,4,1,100,101)],150).deficitCycles,1);
 assert.equal(explore(ring(4).map((_,i)=>row(i+1,i+1,(i+1)%4+1,100,100)),150).zeroSurplus,1);
 assert.equal(explore([...ring(4),ring(4)[0]],150).candidateCount,0);
 assert.equal(explore(ring(4),250).candidateCount,0);
 assert.equal(explore(ring(4),150,"conservative",1).truncated,true);
 assert.equal(explore(ring(4).reverse(),150).candidateCount,1);
 assert.equal(explore([row(1,1,2,100,99,200),row(2,2,3),row(3,3,4),row(4,4,1,100,99,300,210,220)],150).noCommonWindow,1);
 console.log(JSON.stringify({passed:12}));
}
if(require.main===module&&process.argv.includes("--self-test"))selfTest();
module.exports={explore};
