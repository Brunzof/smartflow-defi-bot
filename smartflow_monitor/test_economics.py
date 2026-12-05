import unittest
from economics import *
V='0x'+'1'*40
S='0x'+'2'*40
HASH='0x'+'3'*64
ITEM={'id':'one','chain':'base','vault':V,'strategy':S,'block':100,'block_hash':HASH,
      'status':'POSITIVE_RAW_QUOTE_UNPROVEN','call_reward_raw':str(10**15)}
PRICE={'usd_per_eth':'2000'}
def abi(v):return '0x'+format(v,'064x')
class Fake:
    def __init__(self,native=None,gas=100000,base=10**9,fail=False,reorg=False,raw=10**15,oracle_fail=False):
        self.native=int(WRAPPED['base'],16) if native is None else native
        self.gas=gas;self.base=base;self.fail=fail;self.reorg=reorg;self.raw=raw;self.headers=0;self.oracle_fail=oracle_fail
    def call(self,m,p):
        if m=='eth_chainId':return hex(8453)
        if m=='eth_getBlockByNumber':
            self.headers+=1
            return {'number':hex(100),'hash':'0x'+'4'*64 if self.reorg and self.headers>1 else HASH,'baseFeePerGas':hex(self.base)}
        if m=='eth_getCode':return '0x1234'
        if m=='eth_estimateGas':return hex(self.gas)
        if m=='eth_call':
            data=p[0]['data']
            if p[0]['to']==OP_ORACLE:
                if self.oracle_fail:raise ReadError('oracle unavailable')
                if data==abi_arg(L1_BOUND,MODEL_UNSIGNED_BYTES):return abi(10**12)
                if data==abi_arg(OPERATOR,model_gas(self.gas)):return abi(10**11)
                raise AssertionError(data)
            if data==HARVEST:
                if self.fail:raise ReadError('simulation reverted')
                return '0x'
            return abi({SELECTORS['strategy']:int(S,16),SELECTORS['paused']:0,SELECTORS['callReward']:self.raw,NATIVE:self.native,DECIMALS:18}[data])
        raise AssertionError(m)
class Tests(unittest.TestCase):
    def test_partial(self):
        r=evaluate(ITEM,PRICE,Fake());self.assertEqual(r['status'],'PARTIAL_COST_MODEL');self.assertEqual(Decimal(r['reward_usd_quote']),2);self.assertEqual(Decimal(r['execution_base_fee_usd']),Decimal('.2'));self.assertIsNone(r['net_profit']);self.assertIsNone(r['total_cost_usd']);self.assertFalse(r['execution_authorized'])
    def test_negative(self):
        self.assertEqual(evaluate(ITEM,PRICE,Fake(base=10**11))['status'],'QUOTE_BELOW_ESTIMATED_BASE_FEE')
    def test_unknown_native(self):
        with self.assertRaisesRegex(ReadError,'unknown reward'):evaluate(ITEM,PRICE,Fake(native=1))
    def test_quote_changed(self):
        with self.assertRaisesRegex(ReadError,'quote mismatch'):evaluate(ITEM,PRICE,Fake(raw=1))
    def test_reorg(self):
        with self.assertRaisesRegex(ReadError,'snapshot changed'):evaluate(ITEM,PRICE,Fake(reorg=True))
    def test_failed_sim(self):
        r=evaluate(ITEM,PRICE,Fake(fail=True));self.assertEqual(r['status'],'TOKEN_QUOTE_ONLY');self.assertIsNone(r['gas_units_estimated']);self.assertIn('simulation_or_estimate_error',r)
    def test_no_price(self):
        r=evaluate(ITEM,None,Fake());self.assertIsNone(r['reward_usd_quote']);self.assertIsNone(r['net_profit'])
    def test_price(self):
        self.assertEqual(parse_price({'coins':{'coingecko:ethereum':{'price':2000,'timestamp':1000,'confidence':.95}}},1010)['usd_per_eth'],'2000')
    def test_price_stale(self):
        with self.assertRaises(ReadError):parse_price({'coins':{'coingecko:ethereum':{'price':2000,'timestamp':1000,'confidence':.95}}},2000)
    def test_price_nan(self):
        with self.assertRaises(ReadError):parse_price({'coins':{'coingecko:ethereum':{'price':'NaN','timestamp':1000,'confidence':.95}}},1010)
    def test_price_low_confidence(self):
        with self.assertRaises(ReadError):parse_price({'coins':{'coingecko:ethereum':{'price':2000,'timestamp':1000,'confidence':.8}}},1010)
    def test_no_send(self):
        r=EconomicsRPC('base',V,S)
        for m in ['eth_sendRawTransaction','eth_sendTransaction','personal_sign']:
            with self.assertRaises(ReadError):r.call(m,[])
    def test_estimate_restricted(self):
        r=EconomicsRPC('base',V,S)
        with self.assertRaises(ReadError):r.call('eth_estimateGas',[{'from':SIM_FROM,'to':V,'data':HARVEST},'0x1'])
    def test_no_value_override(self):
        r=EconomicsRPC('base',V,S)
        with self.assertRaises(ReadError):r.call('eth_call',[{'from':SIM_FROM,'to':S,'data':HARVEST,'value':'0x1'},'0x1'])
    def test_fee_scenario(self):
        r=evaluate(ITEM,PRICE,Fake());f=r['network_fee_scenario']
        self.assertEqual(f['gas_budget'],120000)
        self.assertEqual(Decimal(f['network_fee_scenario_native']),Decimal('0.0001223'))
        self.assertEqual(f['status'],'ABOVE_MODELED_NETWORK_FEES_UNPROVEN');self.assertIsNone(r['net_profit'])
    def test_fee_scenario_negative(self):
        r=evaluate(ITEM,PRICE,Fake(base=10**11));self.assertEqual(r['network_fee_scenario']['status'],'BELOW_MODELED_NETWORK_FEES')
    def test_fee_oracle_failure(self):
        r=evaluate(ITEM,PRICE,Fake(oracle_fail=True));self.assertIsNone(r['network_fee_scenario']);self.assertIn('fee_scenario_error',r)
    def test_oracle_argument_guard(self):
        r=EconomicsRPC('base',V,S)
        for data in [abi_arg(L1_BOUND,257),abi_arg(OPERATOR,36000001),'0xdeadbeef']:
            with self.assertRaises(ReadError):r.call('eth_call',[{'to':OP_ORACLE,'data':data},'0x1'])
    def test_other_chain_model_rejected(self):
        with self.assertRaises(ReadError):fee_scenario('arbitrum',100000,10**9,10**15,Fake(),'0x1',PRICE)
if __name__=='__main__':unittest.main()
