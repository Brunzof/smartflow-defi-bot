import unittest
from beefy import *
V='0x'+'1'*40
S='0x'+'2'*40
ITEM={'id':'one','chain':'base','vault':V,'strategy':S}
def row(**kw):return {'id':'one','chain':'base','status':'active','earnContractAddress':V,'strategy':S,'lastHarvest':100,**kw}
def abi(n):return '0x'+format(n,'064x')
class Fake:
    def __init__(self,reward=1,paused=0,stale=False):self.reward=reward;self.paused=paused;self.stale=stale
    def call(self,m,p):
        if m=='eth_chainId':return hex(8453)
        if m=='eth_blockNumber':return hex(112)
        if m=='eth_getBlockByNumber':return {'number':hex(100),'hash':'0x'+'3'*64,'timestamp':hex(1780000000)}
        if m=='eth_getCode':return '0x1234'
        if m=='eth_call':
            return abi({SELECTORS['strategy']:1 if self.stale else int(S,16),SELECTORS['paused']:self.paused,SELECTORS['callReward']:self.reward,SELECTORS['lastHarvest']:1779999000}[p[0]['data']])
        raise AssertionError(m)
class Tests(unittest.TestCase):
    def test_inventory(self):
        r=inventory([row(),row(id='retired',status='eol'),row(id='other',chain='gnosis')]);self.assertEqual(r['active_by_chain'],{'base':1,'gnosis':1});self.assertEqual(len(r['sample']),1)
    def test_duplicate(self):
        with self.assertRaises(ReadError):inventory([row(),row()])
    def test_duplicate_strategy(self):
        self.assertEqual(len(inventory([row(),row(id='two')])['sample']),1)
    def test_invalid_address(self):
        self.assertEqual(inventory([row(strategy='bad')])['sample'],[])
    def test_positive_not_profit(self):
        r=probe(ITEM,Fake());self.assertEqual(r['status'],'POSITIVE_RAW_QUOTE_UNPROVEN');self.assertIsNone(r['net_profit']);self.assertFalse(r['execution_authorized'])
    def test_zero(self):
        self.assertEqual(probe(ITEM,Fake(reward=0))['status'],'ZERO_RAW_QUOTE')
    def test_paused(self):
        self.assertIsNone(probe(ITEM,Fake(paused=1))['call_reward_raw'])
    def test_stale_api(self):
        with self.assertRaises(ReadError):probe(ITEM,Fake(stale=True))
    def test_forbidden_send(self):
        with self.assertRaises(ReadError):BeefyRPC('base',V,S).call('eth_sendRawTransaction',[])
    def test_forbidden_selector(self):
        with self.assertRaises(ReadError):BeefyRPC('base',V,S).call('eth_call',[{'to':S,'data':'0xdeadbeef'},'0x1'])
    def test_forbidden_target(self):
        with self.assertRaises(ReadError):BeefyRPC('base',V,S).call('eth_call',[{'to':V,'data':SELECTORS['callReward']},'0x1'])
if __name__=='__main__':unittest.main()
