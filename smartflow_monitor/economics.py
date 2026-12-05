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
OP_ORACLE='0x420000000000000000000000000000000000000f'
OP_CHAINS=frozenset({'base','optimism'})
L1_BOUND='0xf1c7a58b'
OPERATOR='0x275aedd2'
MODEL_UNSIGNED_BYTES=256
MODEL_PRIORITY_WEI=10_000_000  # 0.01 gwei; scenario, not market recommendation
MAX_GAS_BUDGET=36_000_000

def abi_arg(selector,value):
    return selector+format(value,'064x')

def model_gas(gas):
    if type(gas) is not int or not 21000<=gas<=30000000:raise ReadError('invalid gas estimate')
    return (gas*120+99)//100

def fee_scenario(chain,gas,base,raw,rpc,tag,price):
    if chain not in OP_CHAINS:raise ReadError('OP fee model not supported on this chain')
    budget=model_gas(gas)
    if type(base) is not int or not 0<base<=10**14:raise ReadError('invalid base fee')
    def oracle(selector,arg):
        return word(rpc.call('eth_call',[{'to':OP_ORACLE,'data':abi_arg(selector,arg)},tag]))
    l1=oracle(L1_BOUND,MODEL_UNSIGNED_BYTES)
    operator=oracle(OPERATOR,budget)
    if l1>10**18 or operator>10**18:raise ReadError('fee component outside model bounds')
    execution=budget*(base+MODEL_PRIORITY_WEI)
    total=execution+l1+operator
    out={'gas_budget':budget,'assumed_unsigned_bytes':MODEL_UNSIGNED_BYTES,
         'assumed_priority_wei':MODEL_PRIORITY_WEI,'gas_headroom_percent':20,
         'l1_fee_bound_for_assumed_size_native':str(amount(l1)),
         'operator_fee_scenario_native':str(amount(operator)),
         'execution_fee_scenario_native':str(amount(execution)),
         'network_fee_scenario_native':str(amount(total)),
         'quote_minus_network_fee_scenario_native':str(amount(raw-total)),
         'network_fee_scenario_usd':None,'quote_minus_network_fee_scenario_usd':None,
         'status':'BELOW_MODELED_NETWORK_FEES' if raw<=total else 'ABOVE_MODELED_NETWORK_FEES_UNPROVEN'}
    with localcontext() as ctx:
        ctx.prec=100
        if price is not None:
            p=Decimal(price['usd_per_eth'])
            out['network_fee_scenario_usd']=str(amount(total)*p)
            out['quote_minus_network_fee_scenario_usd']=str(amount(raw-total)*p)
    return out

class EconomicsRPC(BeefyRPC):
    def __init__(self,chain,vault,strategy):
        super().__init__(chain,vault,strategy)
        self.token=WRAPPED[chain]
        self.chain=chain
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
            if method=='eth_call' and self.chain in OP_CHAINS and set(tx)=={'to','data'} and tx['to']==OP_ORACLE:
                data=tx['data']
                if data==abi_arg(L1_BOUND,MODEL_UNSIGNED_BYTES):
                    return self._request(method,params)
                if isinstance(data,str) and re.fullmatch(OPERATOR+'[0-9a-f]{64}',data) and 21000<=int(data[10:],16)<=MAX_GAS_BUDGET:
                    return self._request(method,params)
                raise ReadError('oracle selector or argument forbidden')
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
         'total_cost_usd':None,'net_profit':None,'network_fee_scenario':None,'execution_authorized':False,
         'limitations':['native getter matches wrapped ETH; actual transfer unverified',
                        'base fee fields exclude L1 data, operator and priority; separate scenario models these when supported',
                        'scenario excludes failure, slippage, conversion and competition; reward and future costs may change',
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
            if chain in OP_CHAINS:
                try:out['network_fee_scenario']=fee_scenario(chain,gas,base,raw,rpc,tag,price)
                except (ReadError,ValueError,TypeError,KeyError) as ex:out['fee_scenario_error']=str(ex)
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
    return 2 if price is None or any(x['status']=='UNAVAILABLE' or 'simulation_or_estimate_error' in x or 'fee_scenario_error' in x for x in results) else 0
if __name__=='__main__':sys.exit(main())
