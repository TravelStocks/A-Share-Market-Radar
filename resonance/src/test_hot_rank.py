import unittest
import tempfile
from pathlib import Path
from datetime import datetime
from hot_rank import normalize, save, CN


class RankingTests(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2026,12,22,9,15,7,tzinfo=CN)
        self.date='Tue, 22 Dec 2026 01:15:07 GMT'
        self.payload={'status_code':0,'data':{'stock_list':[{'code':str(600000+i),'name':'股票'+str(i),'order':i} for i in range(1,101)]}}

    def test_top30_and_capture_time(self):
        result=normalize(self.payload,self.now,self.date)
        self.assertEqual(len(result['stocks']),30)
        self.assertEqual(result['asof'],'09:15:07')
        self.assertEqual(result['timeBasis'],'captured')

    def test_bad_and_stale(self):
        with self.assertRaises(ValueError):normalize(self.payload,self.now,self.date,500)
        self.payload['data']['stock_list'][0]['order']=2
        with self.assertRaises(ValueError):normalize(self.payload,self.now,self.date)

    def test_late_capture_retains_actual_time(self):
        late=self.now.replace(hour=16, minute=8, second=25)
        result=normalize(self.payload,late,'Tue, 22 Dec 2026 08:08:25 GMT')
        self.assertEqual(result['captureMode'],'supplement')
        self.assertEqual(result['asof'],'16:08:25')
        self.assertEqual(normalize(self.payload,self.now,self.date)['captureMode'],'morning')

    def test_first_capture_is_immutable(self):
        result=normalize(self.payload,self.now,self.date)
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            self.assertTrue(save(result,root))
            self.assertFalse(save(result,root))
            result['day']='2026-12-21'
            with self.assertRaises(ValueError):save(result,root)

if __name__=='__main__':unittest.main()
