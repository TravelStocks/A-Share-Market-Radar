"""Exercise archive construction and retries with local data only."""
import json
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import close_archive as archive


FRIDAY = '2026-12-18'
THURSDAY = '2026-12-17'
CODE = '600376'


def session(day=FRIDAY):
    line = dict(base=10, open=10.5, up=11, down=9, p=[10.5]+[None]*240+[10])
    row = dict(code=CODE, name='首开股份', tags=['机器人'], boards=4)
    return dict(day=day, prevDay=THURSDAY, stamp='15:00', up=[], down=[], yest=[row],
                lines={CODE:line})


class ArchiveTests(unittest.TestCase):
    def test_no_skipping_missing_day(self):
        known = {THURSDAY, FRIDAY}
        self.assertEqual(archive.prior_day('2026-12-21', (), known), FRIDAY)
        self.assertEqual(archive.prior_day('2026-12-22', (), known), '')
        self.assertEqual(archive.prior_day('2026-12-22', ('2026-12-21','2026-12-22'), known),
                         '2026-12-21')

    def test_mismatched_minutes(self):
        m = dict(day=THURSDAY, code=CODE, prev=10, points=[['09:30',10],['15:00',11]])
        with self.assertRaises(ValueError):
            archive.line(m, FRIDAY, CODE, 11)
        with self.assertRaises(ValueError):
            archive.line(m, THURSDAY, CODE, 10)
        self.assertEqual(archive.line(m, THURSDAY, CODE, 11)['p'][-1], 11)

    def test_keep_fullest_version_and_older_dates(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            d = session(THURSDAY)
            d.update(prevDay='', yest=[], up=d['yest'])
            archive.save(dest, d, {})
            s = session()
            before = archive.save(dest, s, {})
            tape = {CODE:[[34203,9],[34205,10]]}
            after = archive.save(dest, deepcopy(s), tape, before)
            self.assertTrue(after['session']['down'][0]['opened'])
            self.assertEqual(archive.read(dest/(FRIDAY+'.json.gz')), after)
            with self.assertRaises(ValueError):
                archive.save(dest, deepcopy(after['session']), {}, after)
            with self.assertRaises(ValueError):
                archive.save(dest, d, tape, after)
            index = json.loads((dest/'index.json').read_bytes())
            self.assertEqual([(r['day'],r['ten']) for r in index], [(FRIDAY,1),(THURSDAY,0)])
            self.assertEqual(archive.read(dest/(FRIDAY+'.json.gz')), after)

    def test_popularity_quotes_do_not_change_market_pools(self):
        s = session()
        s['hot'] = dict(day=FRIDAY, stocks=[dict(code='600001'), dict(code=CODE)])
        s['lines']['600001'] = dict(base=10, down=9, p=[9]*242)
        archive.include_touches(s, {})
        self.assertEqual(s['down'], [])
        self.assertEqual(archive.describe(s, {})['total'], 2)

    def test_focus_coverage_is_not_a_market_pool(self):
        s = session()
        s['focus'] = list(archive.FOCUS)
        for code in archive.FOCUS[:2]:
            s['lines'][code] = dict(base=10, down=9, p=[9]*242)
        tape = {archive.FOCUS[0]: [[34203, 9]]}
        archive.include_touches(s, tape)
        self.assertEqual(s['down'], [])
        item = archive.describe(s, tape)
        self.assertEqual(item['total'], 5)
        self.assertEqual(list(item['focus'].values()), ['tape','minute','none','none'])

    @patch('close_archive.request')
    def test_crosscheck_fallback(self, request):
        zt = dict(c=CODE, n='首开股份', p=3200, lbc=3, hybk='房地产')
        yz = dict(c=CODE, ylbc=2)
        request.side_effect = [dict(data=dict(pool=[r], tc=1, qdate='20261218')) for r in (zt,yz)]
        with self.assertRaises(ValueError):
            archive.east_prior(FRIDAY, THURSDAY, FRIDAY)


if __name__ == '__main__':
    unittest.main()
