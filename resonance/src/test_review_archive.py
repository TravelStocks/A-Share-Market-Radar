"""Verify exact-date public ladder imports without live requests."""
from copy import deepcopy
from http.client import IncompleteRead
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import review_archive as review


DAY = '2026-12-25'
URL = review.BASE+'pages/2026-12-25.html#review-ladders'


def source():
    return dict(day=DAY, url=URL, groups=[dict(title='示例题材', stocks=[
        dict(code='000158', name='常山北明', role='核心'),
        dict(code='600410', name='华胜天成', role='后排')])])


def staged():
    item = source()
    group = item['groups'][0]
    group['stage'] = '观察'
    for row in group['stocks']:
        row['stage'] = '观察'
    return item


def page():
    return '''<!doctype html><html><head><title>复盘（2026.12.25 周五）</title></head>
    <body><section id="review-ladders"><h3>题材梯队 1 组 · 2 只个股</h3>
    <details class="rx-ladder"><summary>示例题材 · 2 只</summary><table>
    <thead><tr><th>标的</th><th>题材阶段</th><th>角色</th></tr></thead><tbody>
    <tr><td><b>常山北明</b>（000158）</td><td>观察</td><td>核心</td></tr>
    <tr><td>华胜天成 600410</td><td>观察</td><td>后排</td></tr>
    </tbody></table></details></section>
    <script data-plan-defaults>unrelated sample content</script>
    <section id="holding-handling-table"><table><tr><td>unrelated</td></tr></table></section>
    </body></html>'''


class ReviewArchiveTests(unittest.TestCase):
    def test_only_public_fields_leave_local_cache(self):
        raw = source()
        raw.update(plans=[dict(code='600000')], holdings=[dict(code='600001')], holdingDay='2026-12-28')
        raw['groups'][0]['comment'] = 'discard'
        raw['groups'][0]['stocks'][0].update(positionSize='discard', nextStrategy='discard')
        with tempfile.TemporaryDirectory() as root, patch.object(review, 'SRC', Path(root)), patch.object(review, '_read') as network:
            Path(root, 'review-history.json').write_text(json.dumps({DAY: raw}), encoding='utf8')
            result = review.get_review(DAY, network=True)
            self.assertEqual(result, source())
            network.assert_not_called()
            self.assertEqual(raw['holdings'], [dict(code='600001')])

    def test_exact_day_and_offline_fallback(self):
        with tempfile.TemporaryDirectory() as root, patch.object(review, 'SRC', Path(root)), patch.object(review, '_read') as network:
            Path(root, 'review-history.json').write_text('{}', encoding='utf8')
            Path(root, 'review-seed.json').write_text(json.dumps(source()), encoding='utf8')
            self.assertEqual(review.get_review(DAY), source())
            for day in ['2026-12-24', '2026-02-30', '2026-2-3', '', None, '2099-01-01']:
                self.assertIsNone(review.get_review(day))
            network.assert_not_called()

    def test_parse_table_only(self):
        self.assertEqual(review.parse(page(), DAY, URL), staged())
        renamed = page().replace('<details class="rx-ladder"><summary>', '<div class="rx-ladder"><h4>').replace('</summary>', '</h4>').replace('</details>', '</div>')
        self.assertEqual(review.parse(renamed, DAY, URL), staged())

    def test_stage_position_and_role_are_distinct(self):
        html = (page().replace('<th>角色', '<th>个股地位</th><th>角色')
                .replace('<td>核心', '<td>趋势总龙</td><td>核心')
                .replace('<td>后排', '<td>跟随修复</td><td>后排'))
        parsed = review.parse(html, DAY, URL)
        self.assertEqual(review.normalize(parsed, DAY), parsed)
        group = parsed['groups'][0]
        self.assertEqual(group['stage'], '观察')
        self.assertEqual(group['stocks'][0]['position'], '趋势总龙')
        self.assertEqual(group['stocks'][0]['role'], '核心')
        self.assertNotIn('plans', parsed)
        for other in ['修复', '待核', '', '&lt;script&gt;']:
            mixed = html.replace('<td>观察', '<td>'+other, 1)
            group = review.parse(mixed, DAY, URL)['groups'][0]
            self.assertNotIn('stage', group)
            self.assertEqual(group['stocks'][1]['stage'], '观察')
        for duplicate in ['阶段', '定位', '角色']:
            with self.assertRaises(ValueError):
                review.parse(html.replace('<th>标的', '<th>'+duplicate+'</th><th>标的'), DAY, URL)

    def test_embedded_ladder_matches_public_projection(self):
        history = json.loads((review.SRC/'review-history.json').read_text('utf8'))
        for day in ['2026-12-25', '2026-12-28', '2026-12-29']:
            self.assertEqual(review.normalize(history[day], day)['groups'], history[day]['groups'])
            self.assertNotIn('planNotes', review.normalize(history[day], day))

    def test_dated_network_directory(self):
        directory = [dict(date_iso='2026-12-24', page_path='pages/older.html'),
                     dict(date_iso=DAY, page_path='pages/2026-12-25.html')]
        with tempfile.TemporaryDirectory() as root, patch.object(review, 'SRC', Path(root)), patch.object(review, '_read', side_effect=[json.dumps(directory), page()]) as read:
            self.assertEqual(review.get_review(DAY, network=True), staged())
            self.assertEqual([call.args[0] for call in read.call_args_list],
                             [review.BASE+'site-data.json', URL.split('#')[0]])
            self.assertEqual(list(Path(root).iterdir()), [])

    def test_dated_legacy_directory_separator(self):
        directory = [dict(date_iso=DAY, page_path=r'pages\2026.12.25.html')]
        with tempfile.TemporaryDirectory() as root, patch.object(review, 'SRC', Path(root)), patch.object(review, '_read', side_effect=[json.dumps(directory), page()]) as read:
            self.assertEqual(review.get_review(DAY, network=True)['groups'], staged()['groups'])
            self.assertEqual(read.call_args_list[-1].args[0], review.BASE+'pages/2026.12.25.html')

    def test_missing_ambiguous_or_unsafe_directory(self):
        good = dict(date_iso=DAY, page_path='pages/2026-12-25.html')
        directories = [[], [dict(good, date_iso='2026-12-24')], [good, good]]
        directories.extend([dict(good, page_path=p)] for p in [
            '../pages/day.html', 'pages/nested/day.html', 'https://other.example/day.html',
            'pages/day.html?other', 'pages/day.html#other', 'pages\\day.html'])
        for rows in directories:
            with tempfile.TemporaryDirectory() as root, patch.object(review, 'SRC', Path(root)), patch.object(review, '_read', return_value=json.dumps(rows)) as read:
                self.assertIsNone(review.get_review(DAY, network=True))
                self.assertEqual(read.call_count, 1)

    def test_incomplete_or_ambiguous_html(self):
        html = page()
        damaged = [html.replace('2026.12.25', '2026.12.24'),
                   html.replace('1 组', '2 组'), html.replace('2 只个股', '3 只个股'),
                   html.replace('示例题材 · 2 只', '示例题材 · 3 只'),
                   html.replace('600410', '000158'), html.replace('<th>角色</th>', '<th>未知</th>'),
                   html.replace('</tbody>', ''), html.replace('</section>', '', 1),
                   html.replace('</table>', '', 1), html.replace('600410', '123456'),
                   html.replace('</body>', '<section id="review-ladders"></section></body>')]
        for text in damaged:
            with self.subTest(text=text[:40]), self.assertRaises(ValueError):
                review.parse(text, DAY, URL)

    def test_projection_rejects_duplicates_and_foreign_urls(self):
        bad = []
        for key, value in [('day', '2026-12-24'), ('url', 'https://other.example/pages/day.html#review-ladders'),
                           ('url', review.BASE+'pages/a%2Fb.html#review-ladders'),
                           ('url', URL+'?extra'), ('groups', [])]:
            bad.append(dict(source(), **{key: value}))
        duplicate = source()
        duplicate['groups'].append(deepcopy(duplicate['groups'][0]))
        bad.append(duplicate)
        duplicate = source()
        duplicate['groups'][0]['stocks'].append(deepcopy(duplicate['groups'][0]['stocks'][0]))
        bad.append(duplicate)
        for item in bad:
            with self.assertRaises(ValueError):
                review.normalize(item, DAY)

    def test_no_redirect_or_source_change(self):
        with self.assertRaises(ValueError):
            review._NoRedirect().redirect_request(None, None, 302, '', {}, 'https://other.example')
        with self.assertRaises(ValueError):
            review._read('https://other.example/page.html', 0)
        for error in [TimeoutError(), IncompleteRead(b'partial'), UnicodeDecodeError('utf8', b'\xff', 0, 1, 'invalid')]:
            with tempfile.TemporaryDirectory() as root, patch.object(review, 'SRC', Path(root)), patch.object(review, '_read', side_effect=error):
                self.assertIsNone(review.get_review(DAY, network=True))


if __name__ == '__main__':
    unittest.main()
