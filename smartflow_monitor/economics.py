"""Conservative read-only economics for positive Beefy caller quotes.

A call/estimate is not a transaction. No signer, balance override, or broadcast.
Only known wrapped native tokens and a fixed synthetic simulation identity.
"""
import argparse
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, localcontext
from concurrent.futures import ThreadPoolExecutor
from monitor import ReadError, address, quantity, hash32, NoRedirect
from health import word
from beefy import BeefyRPC, CHAINS, SELECTORS

WRAPPED={'base':'0x4200000000000000000000000000000000000006',
         'optimism':'0x4200000000000000000000000000000000000006',
         'arbitrum':'0x82af49447d8a07e3bd95bd0d56f35241523fbab1'}
NATIVE='0x11b0b42d'
DECIMALS='0x313ce567'
SIM_FROM='0x000000000000000000000000000000000000dead'
HARVEST='0x0e5c011e'+'0'*24+SIM_FROM[2:]
PRICE_URL='https://coins.llama.fi/prices/current/coingecko:ethereum'
MAX_AGE=900
MAX_PROBES=12
# Estimates exclude L1 data fees, possible operator fees, competition and conversion costs.

class EconomicsRPC(BeefyRPC):
    def __init__(self,chain,vault,strategy):
        super().__init__(chain,vault,strategy)
        self.token=WRAPPED[chain]
    def call(self,method,params):
        if method in ('eth_call','eth_estimateGas'):
            if not isinstance(params,list) or len(params)!=2 or not isinstance(params[0],dict):
                raise ReadError('invalid economics call')
            tx,tag=params
            quantity(tag)
            if tx=={'to':self.strategy,'data':NATIVE} or tx=={'to':self.token,'data':DECIMALS}:
                if method!='eth_call':raise ReadError('economic method forbidden')
                return self._request(method,params)
            if tx=={'from':SIM_FROM,'to':self.strategy,'data':HARVEST}:
                return self._request(method,params)
            if method=='eth_estimateGas':raise ReadError('economic estimate forbidden')
        return super().call(method,params)

def parse_price(payload,now):
    try:
        p=payload['coins']['coingecko:ethereum']
        v=Decimal(str(p['price']));confidence=Decimal(str(p['confidence']));ts=p['timestamp']
        if not v.is_finite() or not 0<v<1000000 or not confidence.is_finite() or not Decimal('0.9')<=confidence<=1:
            raise ReadError('price confidence or value invalid')
        if type(ts) is not int or not -60<=now-ts<=MAX_AGE:
            raise ReadError('price timestamp stale or future')
        return {'usd_per_eth':str(v),'timestamp':ts,'confidence':str(confidence),'source':PRICE_URL}
    except (KeyError,TypeError,InvalidOperation) as ex:raise ReadError('invalid price payload') from ex

def fetch_price():
    req=urllib.request.Request(PRICE_URL,headers={'Accept':'application/json','User-Agent':'SmartFlow-readonly/0.5'})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=12) as res:
            data=res.read(100001)
        if len(data)>100000:raise ReadError('price payload too large')
        return parse_price(json.loads(data),int(datetime.now(timezone.utc).timestamp()))
    except (OSError,ValueError,UnicodeError) as ex:raise ReadError('price unavailable') from ex

def amount(v):
    with localcontext() as ctx:
        ctx.prec=100
        return Decimal(v)/Decimal(10**18)

def evaluate(item,price=None,rpc=None):
    if item.get('status')!='POSITIVE_RAW_QUOTE_UNPROVEN':raise ReadError('positive quote required')
    chain=item['chain'];vault=address(item['vault']);strategy=address(item['strategy'])
    token=WRAPPED[chain];rpc=rpc or EconomicsRPC(chain,vault,strategy)
    block=item['block']
    if type(block) is not int or block<0:raise ReadError('invalid block')
    tag=hex(block);expected=hash32(item.get('block_hash'))
    if quantity(rpc.call('eth_chainId',[]))!=CHAINS[chain][0]:raise ReadError('chain mismatch')
    def header():
        h=rpc.call('eth_getBlockByNumber',[tag,False])
        if not isinstance(h,dict) or quantity(h.get('number'))!=block or hash32(h.get('hash'))!=expected:
            raise ReadError('snapshot changed')
        return h
    h=header()
    def view(to,data):
        return word(rpc.call('eth_call',[{'to':to,'data':data},tag]))
    if view(vault,SELECTORS['strategy'])!=int(strategy,16):raise ReadError('strategy changed')
    if view(strategy,SELECTORS['paused'])!=0:raise ReadError('strategy paused or invalid')
    raw=view(strategy,SELECTORS['callReward'])
    if raw<=0 or str(raw)!=item.get('call_reward_raw'):raise ReadError('quote mismatch')
    native=view(strategy,NATIVE)
    if native!=int(token,16):raise ReadError('unknown reward token')
    code=rpc.call('eth_getCode',[token,tag])
    if not isinstance(code,str) or not re.fullmatch(r'0x(?:[0-9a-fA-F]{2})+',code) or not int(code,16):
        raise ReadError('token code absent')
    if view(token,DECIMALS)!=18:raise ReadError('unexpected reward decimals')
    # The getter confirms configured native token, not actual transfer or payout.
    out={'id':item['id'],'chain':chain,'block':block,'block_hash':expected,
         'status':'TOKEN_QUOTE_ONLY','reward_token':token,'token_decimals':18,
         'reward_native_quote':str(amount(raw)),'reward_usd_quote':None,
         'simulation':'NOT_CHECKED','gas_units_estimated':None,'execution_base_fee_native':None,
         'execution_base_fee_usd':None,'quote_minus_base_fee_usd':None,
         'total_cost_usd':None,'net_profit':None,'execution_authorized':False,
         'limitations':['native getter matches wrapped ETH; actual transfer unverified',
                        'L1 data, operator, priority, failure, slippage and competition costs not included',
                        'synthetic sender; no funded wallet or transaction']}
    with localcontext() as ctx:
        ctx.prec=100
        if price is not None:
            out['reward_usd_quote']=str(amount(raw)*Decimal(price['usd_per_eth']))
        tx={'from':SIM_FROM,'to':strategy,'data':HARVEST}
        try:
            result=rpc.call('eth_call',[tx,tag])
            if not isinstance(result,str) or not re.fullmatch(r'0x(?:[0-9a-fA-F]{2})*',result):
                raise ReadError('invalid simulation return')
            out['simulation']='RETURNED_WITHOUT_REVERT'
            gas=quantity(rpc.call('eth_estimateGas',[tx,tag]))
            base=quantity(h.get('baseFeePerGas'))
            if not 21000<=gas<=30000000 or not 0<base<=10**14:raise ReadError('gas data invalid')
            cost=gas*base
            out['gas_units_estimated']=gas
            out['execution_base_fee_native']=str(amount(cost))
            out['status']='PARTIAL_COST_MODEL'
            if price is not None:
                p=Decimal(price['usd_per_eth'])
                out['execution_base_fee_usd']=str(amount(cost)*p)
                out['quote_minus_base_fee_usd']=str(amount(raw-cost)*p)
            if raw<=cost:out['status']='QUOTE_BELOW_ESTIMATED_BASE_FEE'
        except (ReadError,ValueError,TypeError,KeyError) as ex:
            out['simulation_or_estimate_error']=str(ex)
    header()
    return out

def safe_evaluate(item,price):
    try:return evaluate(item,price)
    except (ReadError,ValueError,TypeError,KeyError,OverflowError) as ex:
        return {'id':item.get('id'),'chain':item.get('chain'),'status':'UNAVAILABLE','error':str(ex),
                'net_profit':None,'execution_authorized':False}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('report');args=p.parse_args()
    with open(args.report,encoding='utf-8') as f:report=json.load(f)
    if report.get('mode')!='BEEFY_READ_ONLY':raise ReadError('invalid source report')
    rows=report.get('records',[])
    if not isinstance(rows,list) or len(rows)>MAX_PROBES:raise ReadError('invalid source sample')
    candidates=[x for x in rows if x.get('status')=='POSITIVE_RAW_QUOTE_UNPROVEN']
    price=None;price_error=None
    try:price=fetch_price()
    except ReadError as ex:price_error=str(ex)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda x:safe_evaluate(x,price),candidates))
    print(json.dumps({'mode':'BEEFY_ECONOMICS_READ_ONLY','price':price,'price_error':price_error,
                      'candidates':len(candidates),'records':results,'verified_opportunities':None,
                      'realized_profit':None},indent=2))
    return 2 if price is None or any(x['status']=='UNAVAILABLE' or 'simulation_or_estimate_error' in x for x in results) else 0
if __name__=='__main__':sys.exit(main())
