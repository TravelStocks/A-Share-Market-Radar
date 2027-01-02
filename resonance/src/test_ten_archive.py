"""Offline tests for the dated, incremental trade tape collector."""
import json
import threading
import time
import unittest
from unittest.mock import patch

import ten_archive as tape


DAY = '2026-12-21'
CODE = '600376'
LINE = dict(open=None, p=[10, 10.5], up=11, down=9)
QUOTES = [[33900, 10], [34201, 10.1], [34202, 10.1], [46801, 10.2], [54000, 10.5]]
EXPECTED = [[34201, 10.1], [46801, 10.2]]
INDEX = ['20261221', '09:25:00~09:30:02|13:00:01~15:00:00']
FIRST = [0, '0/09:25:00/10|1/09:30:01/10.1|2/09:30:02/10.1']
LAST = [1, '3/13:00:01/10.2|4/15:00:00/10.5']


def session(*codes):
    return dict(day=DAY, lines=dict.fromkeys(codes, LINE))


class TapeTests(unittest.TestCase):
    def setUp(self):
        no_network = patch.object(tape.urllib.request, 'urlopen', side_effect=AssertionError('offline'))
        self.network = no_network.start()
        self.addCleanup(no_network.stop)
        self.addCleanup(self.network.assert_not_called)

    def test_flat_price_keeps_first_afternoon_execution(self):
        trades = [[33900, 10], [34201, 10.1], [41400, 10.1],
                  [46817, 10.1], [46820, 10.1], [53820, 10.2], [54000, 10.5]]
        self.assertEqual(tape.validate(trades, LINE), [[34201, 10.1], [46817, 10.1], [53820, 10.2]])
        with self.assertRaisesRegex(ValueError, 'incomplete trading day'):
            tape.validate(trades[:3] + trades[-1:], LINE)

    @patch('ten_archive.time.sleep', return_value=None)
    def test_incremental_fetch_and_date_checks(self, _sleep):
        existing = {'000001': [[34201, 4]]}
        data = session(CODE, '000001')
        with patch.object(tape.Source, 'query', side_effect=[INDEX, FIRST, LAST, INDEX]) as query:
            auctions = {}
            result = tape.collect(data, existing, auctions=auctions)
            self.assertEqual(auctions, {CODE: ['09:25:00', 10]})
            self.assertEqual(query.call_count, 4)
            self.assertEqual(result, {**existing, CODE: EXPECTED})
            self.assertNotIn(CODE, existing)
            self.assertEqual(tape.collect(data, result), result)
            self.assertEqual(query.call_count, 4)

        stale = ['20261218', INDEX[1]]
        missing = [1, '4/13:00:01/10.2|5/15:00:00/10.5']
        for pages in [[stale], [INDEX, FIRST, LAST, stale], [INDEX, FIRST, missing]]:
            with self.subTest(pages=pages), patch.object(tape.Source, 'query', side_effect=pages):
                self.assertEqual(tape.collect(data, existing), existing)

    def test_invalid_or_partial_stock(self):
        for quotes in (QUOTES[1:], QUOTES[:-1], QUOTES[:3] + QUOTES[-1:],
                       QUOTES[:-1] + [[54000, 10.1]], [[33900, 9]] + QUOTES[1:],
                       QUOTES[:1] + [[34200, 12]] + QUOTES[1:]):
            with self.subTest(quotes=quotes), self.assertRaises(ValueError):
                tape.validate(quotes, LINE)

    @patch('ten_archive.time.sleep', return_value=None)
    def test_dated_pages(self, _sleep):
        def page(rows, day=20261221):
            return json.dumps(dict(data=dict(date=day, data=rows)))

        first = page(['3/15:00:00/10.5', '2/13:00:01/10.2'])
        older = ['2/13:00:01/10.2', '1/09:30:01/10.1', '0/09:25:00/10']
        code = '920876'
        with patch.object(tape.Source, 'read', side_effect=[first, page(older)]):
            self.assertEqual(tape.collect(session(code), {}), {code: EXPECTED})
        for bad in [page(older, 20261218), page(['2/13:00:01/10.3'] + older[1:])]:
            with self.subTest(bad=bad), patch.object(tape.Source, 'read', side_effect=[first, bad]):
                self.assertEqual(tape.collect(session(code), {}), {})

    def test_unavailable_source_does_not_retry_whole_market(self):
        data = session(*(str(600000 + k) for k in range(50)))
        with patch.object(tape.Source, 'paged_details', side_effect=TimeoutError) as request:
            self.assertEqual(tape.collect(data, {}, 0), {})
            request.assert_not_called()
            self.assertEqual(tape.collect(data, {}), {})
            self.assertLessEqual(request.call_count, 8)

    def test_focus_then_review_before_ordinary_market(self):
        codes = [str(600000+k) for k in range(8)]
        s = session(*codes)
        s['focus'] = [codes[-1]]
        with patch.object(tape.Source, 'paged_details', return_value=QUOTES) as retrieve, \
                patch.object(tape.futures, 'ThreadPoolExecutor', return_value=tape.futures.ThreadPoolExecutor(1)):
            self.assertEqual(len(tape.collect(s, {}, reviewed={codes[-2]})), len(codes))
        self.assertEqual([call.args[0] for call in retrieve.call_args_list[:3]],
                         ['sh600007','sh600006','sh600000'])

    def test_keep_completed_stocks_at_deadline(self):
        release = threading.Event()

        def load(sym):
            if sym != 'sh' + CODE:
                release.wait(3)
            return QUOTES

        with patch.object(tape.Source, 'paged_details', side_effect=load):
            try:
                start = time.monotonic()
                result = tape.collect(session(CODE, '600000'), {}, .2)
                self.assertEqual(result, {CODE: EXPECTED})
                self.assertLess(time.monotonic() - start, 2)
            finally:
                release.set()


if __name__ == '__main__':
    unittest.main()
