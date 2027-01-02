"""Exercise archive construction and retries with local data only."""
import json
import gzip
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
    def test_rhythm_refresh_only_adds_missing_rows_and_preserves_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            index = dest / 'index.json'
            rows = [dict(title='机器人', label='分歧', level=2, avg=-1, n=5, total=6)]
            current = dict(day=FRIDAY, prevDay=THURSDAY, review=dict(total=6))
            old = dict(day=THURSDAY, review=dict(total=6), rhythm=rows)
            before = [current, old]
            index.write_bytes(archive.radar.encoded(before))
            with patch.object(archive.subprocess, 'run', side_effect=OSError('offline')):
                archive.refresh_rhythm(dest)
            self.assertEqual(json.loads(index.read_bytes()), before)
            with patch.object(archive.subprocess, 'run') as run:
                run.return_value.returncode = 0
                run.return_value.stdout = json.dumps(dict(day=FRIDAY, rows=rows))
                archive.refresh_rhythm(dest)
                archive.refresh_rhythm(dest)
                run.assert_called_once()
                self.assertEqual(run.call_args.args[0][2:], [str(dest / (FRIDAY+'.json.gz'))])
            self.assertEqual(json.loads(index.read_bytes()), [dict(current, rhythm=rows), old])

    def test_restore_only_verified_flat_afternoon_print(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            s = session()
            tape = {CODE:[[34200,10.5]]}
            raw = [[33900,10.5],[34200,10.5],[46821,10.5],[54000,10]]
            cache = root / FRIDAY
            cache.mkdir()
            f = cache / (CODE + '.json.gz')
            before = archive.save(root, s, tape)
            f.write_bytes(gzip.compress(json.dumps(raw).encode()))
            self.assertEqual(archive.restore_resume(session(THURSDAY), tape, root), tape)
            after = archive.save(root, deepcopy(s), tape, before, resume_cache=root)
            self.assertEqual(after['tape']['stocks'][CODE], [[34200,10.5],[46821,10.5]])
            self.assertEqual(before['tape']['stocks'][CODE], [[34200,10.5]])
            for idx in [1,2]:
                other = deepcopy(raw)
                other[idx][1] = 10.4
                f.write_bytes(gzip.compress(json.dumps(other).encode()))
                with self.assertRaises(ValueError):
                    archive.restore_resume(s, tape, root)

    def test_resume_before_later_price_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / FRIDAY).mkdir()
            f = root / FRIDAY / (CODE + '.json.gz')
            old = {CODE:[[34200,10.5],[46812,10.4]]}
            raw = [[33900,10.5],[34200,10.5],[46803,10.5],[46812,10.4],[54000,10]]
            f.write_bytes(gzip.compress(json.dumps(raw).encode()))
            saved = archive.restore_resume(session(), old, root)
            self.assertEqual(saved[CODE], raw[1:4])
            self.assertEqual(archive.restore_resume(session(), saved, root), saved)
            self.assertEqual(old[CODE], [raw[1],raw[3]])
            raw[3][1] = 10.3
            f.write_bytes(gzip.compress(json.dumps(raw).encode()))
            with self.assertRaises(ValueError):
                archive.restore_resume(session(), old, root)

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

    def test_fixed_review_is_separate_and_coverage_is_unique(self):
        s = session()
        group = dict(title='样本', stocks=[dict(code=c,name='样本'+c,role='后排')
                                        for c in [CODE, '600001','600002','300110','688001']])
        url = 'https://travelstocks.github.io/daily-trading-review/pages/2026-12-17.html#review-ladders'
        s['review'] = dict(day=THURSDAY, url=url, groups=[group,dict(title='重叠', stocks=group['stocks'][:1])])
        s['lines']['600001'] = dict(base=10, down=9, p=[9]*242)
        with tempfile.TemporaryDirectory() as tmp:
            snapshot = archive.save(Path(tmp), s, {CODE:[[34200,10]]})
            item = json.loads((Path(tmp)/'index.json').read_bytes())[0]
            self.assertEqual(item['review'], dict(total=3, ten=1, minutes=2))
            self.assertEqual(item['total'], 3)
            self.assertEqual(s['down'], [])
            with self.assertRaisesRegex(ValueError, '公开题材字段'):
                archive.save(Path(tmp), dict(s, review=dict(s['review'], plans=[])), {})
            changed = deepcopy(s)
            del changed['review']
            with self.assertRaisesRegex(ValueError, '复盘梯队'):
                archive.save(Path(tmp), changed, snapshot['tape']['stocks'], snapshot)
            changed['review'] = dict(day=FRIDAY, groups=[group])
            with self.assertRaisesRegex(ValueError, '上一交易日'):
                archive.describe(changed, {})


if __name__ == '__main__':
    unittest.main()
