"""Bounded public Beefy inventory and read-only reward probes, never an execution engine."""
import json
import re
import sys
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
from monitor import RPC, NoRedirect, ReadError, address, quantity, hash32
from health import word, utc

API='https://api.beefy.finance/vaults'
MAX_API_BYTES=32_000_000
MAX_ROWS=30000
SAMPLE_PER_CHAIN=4
CHAINS={'base':(8453,'https://base-rpc.publicnode.com'),
        'optimism':(10,'https://optimism-rpc.publicnode.com'),
        'arbitrum':(42161,'https://arbitrum-one-rpc.publicnode.com')}
SELECTORS={'strategy':'0xa8c62e76','paused':'0x5c975abb','callReward':'0x97fd323d','lastHarvest':'0xf1a392da'}
class BeefyRPC(RPC):
    def __init__(self,chain,vault,strategy):
        self.url=CHAINS[chain][1]
        self.vault=address(vault);self.strategy=address(strategy)
        self.opener=urllib.request.build_opener(NoRedirect())
    def call(self,method,params):
        if method not in {'eth_chainId','eth_blockNumber','eth_getBlockByNumber','eth_getCode','eth_call'}:
            raise ReadError('Beefy RPC method forbidden')
        if method=='eth_call':
            if not isinstance(params,list) or len(params)!=2 or not isinstance(params[0],dict) or set(params[0])!={'to','data'}:
                raise ReadError('invalid call')
            target,selector=params[0]['to'],params[0]['data']
            if not ((target==self.vault and selector==SELECTORS['strategy']) or
                    (target==self.strategy and selector in [SELECTORS[k] for k in ('paused','callReward','lastHarvest')])):
                raise ReadError('Beefy call target or selector forbidden')
            quantity(params[1])
        return self._request(method,params)

def fetch_vaults():
    req=urllib.request.Request(API,headers={'User-Agent':'SmartFlow-readonly/0.4','Accept':'application/json'})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=20) as res:
            data=res.read(MAX_API_BYTES+1)
        if len(data)>MAX_API_BYTES: raise ReadError('Beefy API body limit')
        return json.loads(data)
    except (OSError,ValueError,UnicodeError) as e:
        raise ReadError('Beefy API unavailable or malformed') from e

def inventory(rows):
    if not isinstance(rows,list) or not 1<=len(rows)<=MAX_ROWS:
        raise ReadError('invalid Beefy inventory')
    active=Counter(); statuses=Counter(); candidates={k:[] for k in CHAINS};seen=set();invalid=0
    for v in rows:
        if not isinstance(v,dict) or not isinstance(v.get('id'),str) or not isinstance(v.get('status'),str):
            invalid+=1;continue
        ident=v['id']
        if ident in seen: raise ReadError('duplicate Beefy vault id')
        seen.add(ident)
        statuses[v['status']]+=1
        if v['status']!='active':continue
        chain=v.get('chain')
        if not isinstance(chain,str):invalid+=1;continue
        active[chain]+=1
        if chain not in CHAINS:continue
        try:
            vault=address(v.get('earnContractAddress'));strat=address(v.get('strategy'))
            if int(vault,16)==0 or int(strat,16)==0:raise ReadError('zero address')
        except ReadError:
            invalid+=1;continue
        last=v.get('lastHarvest')
        # Selection only: lastHarvest is not interpreted as a timestamp until confirmed on chain.
        score=last if type(last) is int and last>=0 else 0
        candidates[chain].append((score,ident,vault,strat))
    chosen=[]
    for chain,items in candidates.items():
        # De-duplicate strategies within a chain.
        seen_strat=set()
        for score,ident,vault,strat in sorted(items,key=lambda v:(-v[0],v[1])):
            if strat in seen_strat:continue
            seen_strat.add(strat)
            chosen.append({'chain':chain,'id':ident,'vault':vault,'strategy':strat})
            if len(seen_strat)>=SAMPLE_PER_CHAIN:break
    return {'api_rows':len(rows),'statuses':dict(statuses),'active_by_chain':dict(active),'invalid_rows':invalid,'sample':chosen}

def probe(item,rpc=None):
    chain=item['chain'];vault=address(item['vault']);strategy=address(item['strategy'])
    rpc=rpc or BeefyRPC(chain,vault,strategy)
    if quantity(rpc.call('eth_chainId',[]))!=CHAINS[chain][0]:raise ReadError('chain mismatch')
    block=max(0,quantity(rpc.call('eth_blockNumber',[]))-12);tag=hex(block)
    header=rpc.call('eth_getBlockByNumber',[tag,False])
    if not isinstance(header,dict) or quantity(header.get('number'))!=block:raise ReadError('block mismatch')
    digest=hash32(header.get('hash'));now=quantity(header.get('timestamp'));utc(now)
    def view(target,key):
        return word(rpc.call('eth_call',[{'to':target,'data':SELECTORS[key]},tag]))
    if view(vault,'strategy')!=int(strategy,16):raise ReadError('API strategy mismatch')
    for target in (vault,strategy):
        code=rpc.call('eth_getCode',[target,tag])
        if not isinstance(code,str) or not re.fullmatch(r'0x(?:[0-9a-fA-F]{2})+',code) or not int(code,16):raise ReadError('contract absent')
    paused=view(strategy,'paused')
    if paused not in (0,1):raise ReadError('invalid paused bool')
    reward=None;last=None
    if not paused:
        reward=view(strategy,'callReward')
        last=view(strategy,'lastHarvest')
        if last>now:raise ReadError('future harvest')
    again=rpc.call('eth_getBlockByNumber',[tag,False])
    if not isinstance(again,dict) or quantity(again.get('number'))!=block or hash32(again.get('hash'))!=digest:raise ReadError('snapshot changed')
    return {**item,'block':block,'block_time_utc':utc(now),
            'status':'PAUSED' if paused else ('POSITIVE_RAW_QUOTE_UNPROVEN' if reward else 'ZERO_RAW_QUOTE'),
            'call_reward_raw':None if reward is None else str(reward),
            'last_harvest_utc':None if last is None or last==0 else utc(last),
            'reward_token_verified':False,'gas_estimate':None,'net_profit':None,'execution_authorized':False}

def safe_probe(item):
    try:return probe(item)
    except (ReadError,ValueError,KeyError,TypeError,OverflowError) as e:
        return {**item,'status':'UNAVAILABLE','error':str(e),'call_reward_raw':None,'net_profit':None,'execution_authorized':False}

def main():
    try: result=inventory(fetch_vaults())
    except ReadError as e:
        print(json.dumps({'mode':'BEEFY_READ_ONLY','status':'UNAVAILABLE','error':str(e),'realized_profit':None}));return 2
    with ThreadPoolExecutor(max_workers=3) as executor:
        records=list(executor.map(safe_probe,result.pop('sample')))
    print(json.dumps({'mode':'BEEFY_READ_ONLY','timestamp_utc':datetime.now(timezone.utc).isoformat(),
                      **result,'records':records,'sample_size':len(records),
                      'available_opportunities':None,'realized_profit':None},indent=2))
    return 2 if not records or any(r['status']=='UNAVAILABLE' for r in records) else 0

if __name__=='__main__':sys.exit(main())
