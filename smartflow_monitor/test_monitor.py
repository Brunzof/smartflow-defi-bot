import unittest
from monitor import *

POOL=NETWORKS['gnosis'][2]
TX='0x'+'1'*64
PAYER='0x'+'2'*40
OTHER='0x'+'3'*40

def log(index=1,reward=10**17,recipient=PAYER,**kw):
    words=[2,1,index,10**18,reward,int(recipient,16)]
    return {'address':POOL,'topics':[TOPIC]+['0x'+'0'*24+'4'*40]*3,'data':'0x'+''.join(format(w,'064x') for w in words),
            'transactionHash':TX,'blockNumber':hex(100),'logIndex':hex(index),**kw}

def receipt(logs=None,**kw):
    return {'transactionHash':TX,'blockNumber':hex(100),'from':PAYER,'status':'0x1','gasUsed':hex(100000),'effectiveGasPrice':hex(10**9),'logs':logs or [log()],**kw}

class Fake:
    def __init__(self,**kw):
        self.values={'eth_chainId':'0x64','eth_blockNumber':hex(112),'eth_getCode':'0x1234','eth_getLogs':[log()], 'eth_getTransactionReceipt':receipt(),**kw}
        self.calls=[]
    def call(self,m,p):
        self.calls.append((m,p))
        if m not in ALLOWED: raise AssertionError('unsafe method')
        return self.values[m]

class Tests(unittest.TestCase):
    def test_decoding(self):
        c=decode(log(),POOL); self.assertEqual(c['reward'],10**17); self.assertEqual(c['recipient'],PAYER)
    def test_wrong_pool(self):
        with self.assertRaises(ReadError): decode(log(address=OTHER),POOL)
    def test_removed(self):
        with self.assertRaises(ReadError): decode(log(removed=True),POOL)
    def test_malformed_data(self):
        with self.assertRaises(ReadError): decode(log(data='0x12'),POOL)
    def test_word_overflow(self):
        with self.assertRaises(ReadError): decode(log(reward=2**96),POOL)
    def test_scan(self):
        f=Fake(); r=scan('gnosis',rpc=f); self.assertEqual(r['unique_claim_events'],1); self.assertEqual(r['records'][0]['execution_gas_native'],'0.000100000000000000'); self.assertIsNone(r['available_opportunities']); self.assertIsNone(r['realized_profit']); self.assertEqual(len(f.calls),5)
    def test_empty(self):
        r=scan('gnosis',rpc=Fake(eth_getLogs=[])); self.assertEqual(r['status'],'OBSERVED'); self.assertEqual(r['unique_claim_events'],0); self.assertIsNone(r['available_opportunities'])
    def test_duplicate(self):
        r=scan('gnosis',rpc=Fake(eth_getLogs=[log(),log()])); self.assertEqual(r['unique_claim_events'],1)
    def test_conflicting_duplicate(self):
        with self.assertRaises(ReadError): scan('gnosis',rpc=Fake(eth_getLogs=[log(),log(reward=1)]))
    def test_chain_mismatch(self):
        with self.assertRaises(ReadError): scan('gnosis',rpc=Fake(eth_chainId='0x1'))
    def test_no_contract(self):
        with self.assertRaises(ReadError): scan('gnosis',rpc=Fake(eth_getCode='0x'))
    def test_out_of_range(self):
        with self.assertRaises(ReadError): scan('gnosis',rpc=Fake(eth_getLogs=[log(blockNumber=hex(101))]))
    def test_receipt_mismatch(self):
        r=scan('gnosis',rpc=Fake(eth_getTransactionReceipt=receipt(status='0x0'))); self.assertEqual(r['status'],'PARTIAL'); self.assertEqual(r['receipts_sampled'],0)
    def test_receipt_full_group(self):
        r=receipt_report(receipt([log(),log(index=2,recipient=OTHER)]),TX,POOL,[decode(log(),POOL)],False); self.assertEqual(r['claims'],2); self.assertEqual(r['gross_claim_reward_token'],'0.200000000000000000'); self.assertEqual(r['reward_allocated_to_payer_token'],'0.100000000000000000'); self.assertIsNone(r['net_profit'])
    def test_rollup_missing_fee(self):
        r=receipt_report(receipt(),TX,POOL,[decode(log(),POOL)],True); self.assertIsNone(r['l1_fee_native']); self.assertEqual(r['cost_scope'],'partial_rollup')
    def test_rollup_fee(self):
        r=receipt_report(receipt(l1Fee=hex(10**12)),TX,POOL,[decode(log(),POOL)],True); self.assertEqual(r['known_cost_native'],'0.000101000000000000')
    def test_block_limit(self):
        with self.assertRaises(ReadError): scan('gnosis',blocks=501,rpc=Fake())
    def test_no_send(self):
        rpc=RPC('gnosis')
        for m in ['eth_sendRawTransaction','eth_sendTransaction','personal_sign','eth_sign','eth_signTransaction','wallet_sendCalls']:
            with self.assertRaisesRegex(ReadError,'forbidden'): rpc.call(m,[])
    def test_proxy_not_profit(self):
        r=receipt_report(receipt(),TX,POOL,[decode(log(),POOL)],False); self.assertEqual(r['payer_reward_minus_known_cost_proxy'],'0.099900000000000000'); self.assertIsNone(r['net_profit'])
    def test_paper(self):
        r=paper(); self.assertEqual(r['ending_balance'],'531.2'); self.assertIsNone(r['realized_profit']); self.assertTrue(r['not_a_live_backtest'])
    def test_paper_stop(self):
        self.assertEqual(paper(attempts=10,success_percent=0,failed_cost='1',capital='2')['attempts_completed'],2)
    def test_paper_invalid(self):
        for val in ['NaN','Infinity','-1']:
            with self.assertRaises(ValueError): paper(reward=val)
    def test_units_exact(self):
        self.assertEqual(units(1),'0.000000000000000001')

if __name__=='__main__': unittest.main()
