"""Read-only PoolTogether claim activity monitor. No signing or transaction methods."""
import argparse
import json
import re
import sys
import urllib.request
import urllib.error
from datetime import datetime, timezone
from collections import defaultdict
from decimal import Decimal

TOPIC = '0x81d4e3306aa30f56dc9c3949abd8c27539b445f9ef380425f39f3f7114888e4f'
# Addresses from upstream constants/address.js, checked against official deployment docs.
NETWORKS = {
    'base': (8453, 'https://mainnet.base.org', '0x45b2010d8a4f08b53c9fa7544c51dfd9733732cb', 'WETH', 'ETH'),
    'optimism': (10, 'https://mainnet.optimism.io', '0xf35fe10ffd0a9672d0095c435fd8767a7fe29b55', 'WETH', 'ETH'),
    'gnosis': (100, 'https://rpc.gnosischain.com', '0x0c08c2999e1a14569554eddbcda9da5e1918120f', 'WXDAI', 'XDAI'),
}
FALLBACKS = {
    'base': 'https://base-rpc.publicnode.com',
    'optimism': 'https://optimism-rpc.publicnode.com',
    'gnosis': 'https://gnosis-rpc.publicnode.com',
}
MAX_BLOCKS = 5000
LOG_CHUNK = 500
ALLOWED = frozenset({'eth_chainId', 'eth_blockNumber', 'eth_getCode', 'eth_getLogs', 'eth_getTransactionReceipt'})
MAX_BODY = 4_000_000
MAX_LOGS = 3000

class ReadError(Exception):
    pass

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ReadError('redirect rejected')

def quantity(value):
    if not isinstance(value, str) or not re.fullmatch(r'0x[0-9a-fA-F]+', value) or len(value) > 66:
        raise ReadError('invalid hex quantity')
    return int(value, 16)

def hash32(value):
    if not isinstance(value, str) or not re.fullmatch(r'0x[0-9a-fA-F]{64}', value):
        raise ReadError('invalid hash')
    return value.lower()

def address(value):
    if not isinstance(value, str) or not re.fullmatch(r'0x[0-9a-fA-F]{40}', value):
        raise ReadError('invalid address')
    return value.lower()

def units(n):
    return ('-' if n < 0 else '') + str(abs(n)//10**18) + '.' + str(abs(n)%10**18).zfill(18)

class RPC:
    def __init__(self, network, fallback=False):
        if network not in NETWORKS or type(fallback) is not bool:
            raise ReadError('unknown network or endpoint')
        self.url = FALLBACKS[network] if fallback else NETWORKS[network][1]
        self.opener = urllib.request.build_opener(NoRedirect())
    def call(self, method, params):
        if method not in ALLOWED:
            raise ReadError('RPC method forbidden')
        return self._request(method, params)
    def _request(self, method, params):
        body = json.dumps({'jsonrpc':'2.0','id':1,'method':method,'params':params}).encode()
        req = urllib.request.Request(self.url, body, {'Content-Type':'application/json','User-Agent':'SmartFlow-readonly/0.1'})
        try:
            with self.opener.open(req, timeout=8) as response:
                raw = response.read(MAX_BODY+1)
            if len(raw) > MAX_BODY:
                raise ReadError('response too large')
            value = json.loads(raw)
        except urllib.error.HTTPError as exc:
            raise ReadError(f'{method}: HTTP {exc.code}') from exc
        except (OSError, ValueError, UnicodeError) as exc:
            raise ReadError(f'{method}: unavailable or malformed response') from exc
        if not isinstance(value, dict) or value.get('id') != 1 or value.get('jsonrpc') != '2.0' or 'error' in value or 'result' not in value:
            raise ReadError(f'{method}: RPC error or invalid envelope')
        return value['result']

def decode(log, pool):
    if not isinstance(log, dict) or address(log.get('address')) != pool:
        raise ReadError('wrong log contract')
    topics = log.get('topics')
    if not isinstance(topics, list) or len(topics) != 4 or hash32(topics[0]) != TOPIC:
        raise ReadError('wrong event topics')
    for t in topics[1:]:
        if not hash32(t).startswith('0x'+'0'*24):
            raise ReadError('invalid indexed address')
    if log.get('removed') is True:
        raise ReadError('removed log')
    data = log.get('data')
    if not isinstance(data,str) or not re.fullmatch(r'0x[0-9a-fA-F]{384}',data):
        raise ReadError('invalid event payload')
    w = [int(data[i:i+64],16) for i in range(2,386,64)]
    if any(v >= 2**bits for v,bits in zip(w,[24,8,32,152,96,160])):
        raise ReadError('event word overflow')
    return {'tx':hash32(log.get('transactionHash')), 'block':quantity(log.get('blockNumber')),
            'index':quantity(log.get('logIndex')), 'draw':w[0], 'tier':w[1], 'prize_index':w[2],
            'payout':w[3], 'reward':w[4], 'recipient':'0x'+format(w[5],'040x')}

def receipt_report(receipt, tx, pool, expected, rollup):
    if not isinstance(receipt,dict) or hash32(receipt.get('transactionHash')) != tx or quantity(receipt.get('status')) != 1:
        raise ReadError('receipt mismatch or unsuccessful')
    payer = address(receipt.get('from'))
    block = quantity(receipt.get('blockNumber'))
    logs = receipt.get('logs')
    if not isinstance(logs,list) or len(logs)>MAX_LOGS:
        raise ReadError('invalid receipt logs')
    claims = {}
    for log in logs:
        if isinstance(log,dict) and str(log.get('address','')).lower()==pool and isinstance(log.get('topics'),list) and log['topics'] and str(log['topics'][0]).lower()==TOPIC:
            c=decode(log,pool)
            if c['tx']!=tx or c['block']!=block or c['index'] in claims:
                raise ReadError('inconsistent receipt logs')
            claims[c['index']]=c
    if not claims or any(claims.get(c['index'])!=c for c in expected):
        raise ReadError('receipt does not match sampled logs')
    execution = quantity(receipt.get('gasUsed'))*quantity(receipt.get('effectiveGasPrice'))
    l1 = quantity(receipt['l1Fee']) if rollup and receipt.get('l1Fee') is not None else None
    # Receipt's OP operator fee may be absent, and other costs/rewards are not measured.
    operator = quantity(receipt['operatorFee']) if rollup and receipt.get('operatorFee') is not None else None
    known_cost = execution+(l1 or 0)+(operator or 0)
    reward = sum(c['reward'] for c in claims.values())
    payer_reward = sum(c['reward'] for c in claims.values() if c['recipient']==payer)
    return {'tx':tx,'block':block,'claims':len(claims),'payer':payer,
            'gross_claim_reward_token':units(reward),'reward_allocated_to_payer_token':units(payer_reward),
            'execution_gas_native':units(execution),'l1_fee_native':None if l1 is None else units(l1),
            'operator_fee_native':None if operator is None else units(operator),'known_cost_native':units(known_cost),
            'cost_scope':'partial_rollup' if rollup else 'execution_gas_only',
            'payer_reward_minus_known_cost_proxy':units(payer_reward-known_cost),
            'proxy_assumption':'Configured wrapped prize token is valued 1:1 with native gas token; not verified on-chain. Missing fees and conversion costs excluded.',
            'net_profit':None,'note':'Historical allocations, not necessarily withdrawn; other costs and token conversion not measured.'}

def scan(network, blocks=120, receipt_limit=10, rpc=None):
    if type(blocks) is not int or not 1<=blocks<=MAX_BLOCKS or type(receipt_limit) is not int or not 1<=receipt_limit<=20:
        raise ReadError('limits out of range')
    chain,_,pool,token,native=NETWORKS[network]
    rpc=rpc or RPC(network)
    if quantity(rpc.call('eth_chainId',[]))!=chain:
        raise ReadError('chain mismatch')
    tip=quantity(rpc.call('eth_blockNumber',[]))
    end=max(0,tip-12)
    start=max(0,end-blocks+1)
    code=rpc.call('eth_getCode',[pool,hex(end)])
    if not isinstance(code,str) or not re.fullmatch(r'0x(?:[0-9a-fA-F]{2})+',code) or not int(code,16):
        raise ReadError('prize pool code not found')
    logs=[]
    for low in range(start,end+1,LOG_CHUNK):
        high=min(end,low+LOG_CHUNK-1)
        batch=rpc.call('eth_getLogs',[{'address':pool,'topics':[TOPIC],'fromBlock':hex(low),'toBlock':hex(high)}])
        if not isinstance(batch,list) or len(logs)+len(batch)>MAX_LOGS:
            raise ReadError('log response exceeds limits')
        for raw in batch:
            if not isinstance(raw,dict) or not low<=quantity(raw.get('blockNumber'))<=high:
                raise ReadError('event outside requested range')
        logs.extend(batch)
    grouped=defaultdict(list); seen={}
    for raw in logs:
        c=decode(raw,pool)
        if not start<=c['block']<=end:
            raise ReadError('event outside requested range')
        k=(c['tx'],c['index'])
        if k in seen:
            if seen[k]!=c: raise ReadError('conflicting duplicate')
            continue
        seen[k]=c; grouped[c['tx']].append(c)
    ordered=sorted(grouped,key=lambda tx:(max(c['block'] for c in grouped[tx]),tx),reverse=True)
    records=[]; errors=[]
    for tx in ordered[:receipt_limit]:
        try:
            records.append(receipt_report(rpc.call('eth_getTransactionReceipt',[tx]),tx,pool,grouped[tx],network!='gnosis'))
        except (ReadError, TypeError, KeyError) as e:
            errors.append({'tx':tx,'error':str(e)})
    return {'network':network,'chain_id':chain,'from_block':start,'to_block':end,'tip':tip,
            'prize_token_configured':token,'gas_currency':native,'unique_claim_events':len(seen),
            'transactions_found':len(ordered),'receipts_sampled':len(records),'receipt_errors':errors,
            'truncated_receipts':len(ordered)>receipt_limit,'records':records,
            'status':'PARTIAL' if errors or len(ordered)>receipt_limit else 'OBSERVED',
            'available_opportunities':None,'realized_profit':None,'historical_only':True}

def scan_live(network, blocks=MAX_BLOCKS, rpc_factory=RPC):
    errors=[]
    # Retry the complete snapshot on another fixed endpoint, not a mixture of chain states.
    for fallback in (False,True):
        try:
            result=scan(network,blocks=blocks,rpc=rpc_factory(network,fallback=fallback))
            result['endpoint']=FALLBACKS[network] if fallback else NETWORKS[network][1]
            result['prior_endpoint_errors']=errors
            return result
        except (ReadError, TypeError, KeyError) as exc:
            errors.append({'endpoint':FALLBACKS[network] if fallback else NETWORKS[network][1],
                           'error':str(exc)})
    return {'network':network,'status':'UNAVAILABLE','endpoint_errors':errors,
            'available_opportunities':None,'realized_profit':None}

def paper(attempts=30, success_percent=60, reward='2', success_cost='0.2', failed_cost='0.1', capital='500'):
    if type(attempts) is not int or not 0<=attempts<=10000 or type(success_percent) is not int or not 0<=success_percent<=100:
        raise ValueError('invalid scenario')
    vals=[Decimal(str(v)) for v in (reward,success_cost,failed_cost,capital)]
    if any(not v.is_finite() or v<0 or v>1000000 for v in vals): raise ValueError('invalid scenario amount')
    reward, success_cost, failed_cost, capital=vals
    # Deterministic stress scenario, not a forecast or backtest: failures first.
    wins=attempts*success_percent//100; losses=attempts-wins
    balance=capital; completed=0
    for i in range(attempts):
        cost=failed_cost if i<losses else success_cost
        if balance<cost: break
        balance-=cost
        if i>=losses: balance+=reward
        completed+=1
    return {'mode':'SYNTHETIC_PAPER_ONLY','currency':'USDT_ASSUMED','starting_balance':str(capital),
            'ending_balance':str(balance),'simulated_change':str(balance-capital),'attempts_completed':completed,
            'attempts_planned':attempts,'assumed_success_percent':success_percent,'planned_wins':wins,
            'reward_assumed':str(reward),'success_cost_assumed':str(success_cost),'failure_cost_assumed':str(failed_cost),
            'realized_profit':None,'not_a_live_backtest':True}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--live-read',action='store_true',help='Read historical on-chain activity only')
    parser.add_argument('--network',choices=NETWORKS,action='append')
    parser.add_argument('--blocks',type=int,choices=range(1,MAX_BLOCKS+1),default=MAX_BLOCKS,metavar='1..5000')
    args=parser.parse_args()
    report={'timestamp_utc':datetime.now(timezone.utc).isoformat(),'mode':'READ_ONLY','paper':paper(),'networks':[]}
    if args.live_read:
        for network in args.network or NETWORKS:
            report['networks'].append(scan_live(network,blocks=args.blocks))
    print(json.dumps(report,indent=2,ensure_ascii=False))
    if args.live_read and any(n['status']=='UNAVAILABLE' or n.get('receipt_errors') for n in report['networks']): return 2
    return 0

if __name__=='__main__': sys.exit(main())
