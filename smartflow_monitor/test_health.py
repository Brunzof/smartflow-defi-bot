import unittest
from health import *
from monitor import ALLOWED

def abi(n): return '0x'+format(n,'064x')
class Fake:
    def __init__(self, closed=0,last=123,age=3600,chain=8453,reorg=False):
        self.closed=closed; self.last=last; self.age=age; self.chain=chain; self.reorg=reorg; self.calls=[]; self.headers=0
    def call(self,method,params):
        self.calls.append((method,params))
        if method=='eth_chainId': return hex(self.chain)
        if method=='eth_blockNumber': return hex(112)
        if method=='eth_getCode': return '0x1234'
        if method=='eth_getBlockByNumber':
            self.headers+=1
            return {'number':hex(100),'hash':'0x'+('2' if self.reorg and self.headers>1 else '1')*64,'timestamp':hex(1780000000)}
        if method=='eth_call':
            self.assert_tag(params)
            data=params[0]['data']
            for name,value in [('isShutdown',self.closed),('shutdownAt',1780000000),('lastDraw',self.last),('period',86400),('token',123),('closesAt',1780000000-self.age)]:
                if data.startswith(SELECTORS[name]):return abi(value)
        raise AssertionError(method)
    def assert_tag(self,params):
        assert params[1]==hex(100) and params[0]['to']==DEPLOYMENTS['base'][1]

class LifecycleTests(unittest.TestCase):
    def test_active_unproven(self):
        r=inspect_pool('base',Fake());self.assertEqual(r['status'],'ACTIVE_STATE_UNPROVEN');self.assertIsNone(r['available_opportunities']);self.assertFalse(r['execution_authorized'])
    def test_shutdown(self):
        self.assertEqual(inspect_pool('base',Fake(closed=1))['status'],'SHUTDOWN')
    def test_stale(self):
        self.assertEqual(inspect_pool('base',Fake(age=300000))['status'],'STALE_DRAWS')
    def test_no_draw(self):
        self.assertEqual(inspect_pool('base',Fake(last=0))['status'],'STALE_DRAWS')
    def test_invalid_bool(self):
        with self.assertRaises(ReadError):inspect_pool('base',Fake(closed=2))
    def test_wrong_chain(self):
        with self.assertRaises(ReadError):inspect_pool('base',Fake(chain=10))
    def test_reorg(self):
        with self.assertRaises(ReadError):inspect_pool('base',Fake(reorg=True))
    def test_future_draw(self):
        with self.assertRaises(ReadError):inspect_pool('base',Fake(age=-1))
    def test_word(self):
        with self.assertRaises(ReadError):word('0x1')
    def test_forbidden_methods(self):
        r=HealthRPC('base')
        for method in ['eth_sendRawTransaction','eth_sendTransaction','eth_sign','personal_sign']:
            with self.assertRaisesRegex(ReadError,'forbidden'):r.call(method,[])
        self.assertNotIn('eth_call',ALLOWED)
    def test_forbidden_call_target(self):
        with self.assertRaisesRegex(ReadError,'forbidden'):HealthRPC('base').call('eth_call',[{'to':'0x'+'0'*40,'data':SELECTORS['isShutdown']},'0x1'])
    def test_forbidden_selector(self):
        with self.assertRaisesRegex(ReadError,'forbidden'):HealthRPC('base').call('eth_call',[{'to':DEPLOYMENTS['base'][1],'data':'0xdeadbeef'},'0x1'])
    def test_forbidden_value(self):
        with self.assertRaisesRegex(ReadError,'forbidden'):HealthRPC('base').call('eth_call',[{'to':DEPLOYMENTS['base'][1],'data':SELECTORS['isShutdown'],'value':'0x1'},'0x1'])
    def test_deployments(self):
        self.assertEqual(len(DEPLOYMENTS),7)
        for chain,pool,url in DEPLOYMENTS.values():
            self.assertEqual(address(pool),pool);self.assertTrue(url.startswith('https://'))

    def test_retry_changed_snapshot(self):
        calls=[]
        def operation():
            calls.append(1)
            if len(calls)==1:raise ReadError('snapshot changed')
            return {'status':'SHUTDOWN'}
        r=retry_snapshot(operation,delay=lambda _:None)
        self.assertEqual(r['snapshot_attempts'],2);self.assertEqual(r['prior_snapshot_errors'],['snapshot changed'])
    def test_retry_exhausted(self):
        def operation():raise ReadError('block mismatch')
        r=retry_snapshot(operation,delay=lambda _:None)
        self.assertEqual(r['status'],'UNAVAILABLE');self.assertEqual(r['snapshot_attempts'],2)
    def test_no_retry_deterministic_failure(self):
        def operation():raise ReadError('chain mismatch')
        r=retry_snapshot(operation,delay=lambda _:None)
        self.assertEqual(r['snapshot_attempts'],1);self.assertEqual(r['status'],'UNAVAILABLE')

if __name__=='__main__': unittest.main()
