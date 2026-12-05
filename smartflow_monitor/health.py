"""Read-only lifecycle check of documented PoolTogether deployments."""
import argparse
import json
import re
import sys
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
from time import sleep
from monitor import RPC, ReadError, quantity, address, hash32

# Official PoolTogether deployment documentation, verified 2026-12-05.
# Fixed public endpoints, no wallet, no transaction methods.
DEPLOYMENTS = {
    'base': (8453, '0x45b2010d8a4f08b53c9fa7544c51dfd9733732cb', 'https://base-rpc.publicnode.com'),
    'optimism': (10, '0xf35fe10ffd0a9672d0095c435fd8767a7fe29b55', 'https://optimism-rpc.publicnode.com'),
    'gnosis': (100, '0x0c08c2999e1a14569554eddbcda9da5e1918120f', 'https://gnosis-rpc.publicnode.com'),
    'arbitrum': (42161, '0x52e7910c4c287848c8828e8b17b8371f4ebc5d42', 'https://arbitrum-one-rpc.publicnode.com'),
    'ethereum': (1, '0x7865d01da4c9ba2f69b7879e6d2483ab6b354d95', 'https://ethereum-rpc.publicnode.com'),
    'scroll': (534352, '0xa6ecd65c3eecdb59c2f74956ddf251ab5d899845', 'https://scroll-rpc.publicnode.com'),
    'world': (480, '0x99ffb0a6c0cd543861c8de84dd40e059fd867dcf', 'https://worldchain-mainnet.g.alchemy.com/public'),
}
# Keccak-256 selectors of documented public view functions.
SELECTORS = {'isShutdown':'0xbf86d690','shutdownAt':'0x5758e705',
             'lastDraw':'0x49421996','closesAt':'0xdd1ecaec',
             'token':'0xd0ef024a','period':'0xed88b77f'}
READ_METHODS = frozenset({'eth_chainId','eth_blockNumber','eth_getCode','eth_getBlockByNumber','eth_call'})
class HealthRPC(RPC):
    def __init__(self, network):
        if network not in DEPLOYMENTS:
            raise ReadError('unsupported deployment')
        # Reuse the transport without expanding the historical monitor allowlist.
        from urllib.request import build_opener
        from monitor import NoRedirect
        self.url = DEPLOYMENTS[network][2]
        self.pool = DEPLOYMENTS[network][1]
        self.opener = build_opener(NoRedirect())
    def call(self, method, params):
        if method not in READ_METHODS:
            raise ReadError('health RPC method forbidden')
        if method=='eth_call':
            if not isinstance(params,list) or len(params)!=2 or not isinstance(params[0],dict) or set(params[0])!={'to','data'} or params[0]['to']!=self.pool:
                raise ReadError('call target forbidden')
            data=params[0]['data']
            if data not in [v for k,v in SELECTORS.items() if k!='closesAt'] and not (isinstance(data,str) and re.fullmatch(SELECTORS['closesAt']+'0{58}[0-9a-f]{6}',data)):
                raise ReadError('call selector forbidden')
            quantity(params[1])
        return self._request(method,params)

def word(value):
    if not isinstance(value,str) or not re.fullmatch(r'0x[0-9a-fA-F]{64}',value):
        raise ReadError('invalid ABI return word')
    return int(value,16)

def utc(ts):
    if not 0<=ts<=4102444800:
        raise ReadError('timestamp out of range')
    return datetime.fromtimestamp(ts,timezone.utc).isoformat()

def inspect_pool(network, rpc=None):
    chain,pool,endpoint=DEPLOYMENTS[network]
    rpc=rpc or HealthRPC(network)
    if quantity(rpc.call('eth_chainId',[]))!=chain:
        raise ReadError('chain mismatch')
    tip=quantity(rpc.call('eth_blockNumber',[]))
    n=max(0,tip-12)
    tag=hex(n)
    block=rpc.call('eth_getBlockByNumber',[tag,False])
    if not isinstance(block,dict) or quantity(block.get('number'))!=n:
        raise ReadError('block mismatch')
    block_hash=hash32(block.get('hash'))
    now=quantity(block.get('timestamp'))
    utc(now)
    code=rpc.call('eth_getCode',[pool,tag])
    if not isinstance(code,str) or not re.fullmatch(r'0x(?:[0-9a-fA-F]{2})+',code) or not int(code,16):
        raise ReadError('contract absent')
    def view(name,arg=None):
        data=SELECTORS[name]+('' if arg is None else format(arg,'064x'))
        return word(rpc.call('eth_call',[{'to':pool,'data':data},tag]))
    closed=view('isShutdown')
    if closed not in (0,1):
        raise ReadError('invalid shutdown bool')
    shut_at=view('shutdownAt')
    last=view('lastDraw')
    period=view('period')
    token=view('token')
    if not 0<=last<2**24 or not 1<=period<=365*86400 or not 0<token<2**160:
        raise ReadError('invalid contract metadata')
    last_close=view('closesAt',last) if last else None
    if last_close is not None and last_close>now:
        raise ReadError('last awarded draw closes in future')
    # Recheck block hash after calls to detect inconsistent snapshot.
    again=rpc.call('eth_getBlockByNumber',[tag,False])
    if not isinstance(again,dict) or quantity(again.get('number'))!=n or hash32(again.get('hash'))!=block_hash:
        raise ReadError('snapshot changed')
    status='SHUTDOWN' if closed else 'ACTIVE_STATE_UNPROVEN'
    if not closed and (not last or now-last_close>2*period):
        status='STALE_DRAWS'
    return {'network':network,'chain_id':chain,'pool':pool,'endpoint':endpoint,'block':n,
            'block_hash':block_hash,'block_time_utc':utc(now),'status':status,
            'is_shutdown':bool(closed),'shutdown_at_raw':str(shut_at),
            'shutdown_at_utc':utc(shut_at) if shut_at<=4102444800 else None,
            'last_awarded_draw':last,'last_draw_close_utc':utc(last_close) if last_close is not None else None,
            'draw_age_seconds':now-last_close if last_close is not None else None,
            'draw_period_seconds':period,'prize_token_address':'0x'+format(token,'040x'),
            'available_opportunities':None,'net_profit':None,'execution_authorized':False}

def retry_snapshot(operation, delay=sleep):
    errors=[]
    for attempt in range(2):
        try:
            result=operation()
            result['snapshot_attempts']=attempt+1
            result['prior_snapshot_errors']=errors
            return result
        except (ReadError,TypeError,KeyError,ValueError,OverflowError) as e:
            errors.append(str(e))
            if attempt==0 and str(e) in ('block mismatch','snapshot changed'):
                delay(1)
                continue
            return {'status':'UNAVAILABLE','error':str(e),'snapshot_attempts':attempt+1,
                    'prior_snapshot_errors':errors,'available_opportunities':None,
                    'net_profit':None,'execution_authorized':False}
    raise AssertionError('unreachable')

def safe_inspect(network):
    return {'network':network,**retry_snapshot(lambda:inspect_pool(network))}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--network',action='append',choices=DEPLOYMENTS)
    args=parser.parse_args()
    with ThreadPoolExecutor(max_workers=3) as executor:
        records=list(executor.map(safe_inspect,args.network or DEPLOYMENTS))
    print(json.dumps({'mode':'READ_ONLY_LIFECYCLE','timestamp_utc':datetime.now(timezone.utc).isoformat(),
                      'records':records,'realized_profit':None},indent=2))
    return 2 if any(r['status']=='UNAVAILABLE' for r in records) else 0

if __name__=='__main__': sys.exit(main())
