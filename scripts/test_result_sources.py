from datetime import date,datetime
from pathlib import Path
import copy
import json
from urllib.error import HTTPError
import unittest
from result_sources import parse_fallback,corroborate,urls_for,expected_draws,PH,PCSOTODAY as PCSOTODAY_PROVIDER
from update_results import collect_results,SOURCE,should_write_status,watch_should_continue,watch_sleep_seconds

DAY=date(2026,11,1)
TAYO='''<h1>Lotto results for Sunday, November 1, 2026</h1><table>
<tr><td>Ultra Lotto 6/58</td><td><span>14</span><span>34</span><span>54</span><span>18</span><span>05</span><span>46</span></td><td>₱468,922,422.10</td><td>0 · rolls over</td></tr>
<tr><td>Super Lotto 6/49</td><td>44 16 40 19 27 32</td><td>₱78,612,615.50</td><td>0</td></tr></table>'''
TAYO_5COL='''<h1>Lotto results for Sunday, November 1, 2026</h1><table>
<tr><th>Game</th><th>Result</th><th>Jackpot</th><th>Winners</th><th>vs last draw</th></tr>
<tr><td><a href="/6-58">Ultra Lotto 6/58</a></td><td><span class="balls lg" role="img" aria-label="14, 34, 54, 18, 05, 46"><span class="ball" aria-hidden="true">14</span><span class="ball" aria-hidden="true">34</span><span class="ball" aria-hidden="true">54</span><span class="ball" aria-hidden="true">18</span><span class="ball" aria-hidden="true">05</span><span class="ball" aria-hidden="true">46</span></span></td><td><strong class="pot">₱468,922,422.10</strong></td><td class="muted">0<span class="small"> · rolls over</span></td><td class="small muted"><span>+₱84,764 since Oct 30 · 3 rollovers</span></td></tr>
<tr><td><a href="/6-49">Super Lotto 6/49</a></td><td><span class="balls lg" role="img" aria-label="44, 16, 40, 19, 27, 32"><span class="ball" aria-hidden="true">44</span><span class="ball" aria-hidden="true">16</span><span class="ball" aria-hidden="true">40</span><span class="ball" aria-hidden="true">19</span><span class="ball" aria-hidden="true">27</span><span class="ball" aria-hidden="true">32</span></span></td><td><strong class="pot">₱78,612,615.50</strong></td><td class="muted">0<span class="small"> · rolls over</span></td><td class="small muted"><span>−₱1,000 since Oct 29 · 2 rollovers</span></td></tr>
<tr><td><a href="/6d">6D Lotto</a></td><td><span class="balls lg">9 8 1 4 1 5</span></td><td>₱150,000</td><td>0</td><td>—</td></tr></table>'''
SUMMIT='''<table><tr><th>Ultra Lotto 6/58</th><th>November 1, 2026</th></tr>
<tr><td>Winning Numbers</td><td>14-34-54-18-05-46</td></tr><tr><td>Jackpot Prize</td><td>₱468,922,422.10</td></tr><tr><td>Jackpot Winner(s)</td><td>0</td></tr></table>
<table><tr><th>Super Lotto 6/49</th><th>November 1, 2026</th></tr><tr><td>Winning Numbers</td><td>44-16-40-19-27-32</td></tr><tr><td>Jackpot Prize</td><td>₱78,612,615.50</td></tr><tr><td>Jackpot Winner(s)</td><td>0</td></tr></table>'''
PCSOTODAY='''<h1>PCSO Lotto Result November 1, 2026 – 6/58, 6/45, 4D, Swertres, EZ2</h1>
<table><thead><tr><th>Game</th><th>Winning numbers</th><th class="r">Jackpot / prize</th><th class="r">Winners</th><th>Status</th></tr></thead><tbody>
<tr><td><a href="https://lottopcsotoday.com/ultra-lotto-6-58-results/">Ultra Lotto 6/58</a></td><td><span class="p3-balls"><span class="p3-b sm d1">14</span><span class="p3-b sm d3">34</span><span class="p3-b sm d5">54</span><span class="p3-b sm d1">18</span><span class="p3-b sm d0">05</span><span class="p3-b sm d4">46</span></span></td><td class="r num">₱468,922,422.10</td><td class="r num">0</td><td><span class="p3-pill p3-roll">Rolled over</span></td></tr>
<tr><td><a href="https://lottopcsotoday.com/super-lotto-6-49-results/">Super Lotto 6/49</a></td><td><span class="p3-balls"><span class="p3-b sm d4">44</span><span class="p3-b sm d1">16</span><span class="p3-b sm d4">40</span><span class="p3-b sm d1">19</span><span class="p3-b sm d2">27</span><span class="p3-b sm d3">32</span></span></td><td class="r num">₱78,612,615.50</td><td class="r num">0</td><td><span class="p3-pill p3-roll">Rolled over</span></td></tr>
<tr><td><a href="https://lottopcsotoday.com/4d-lotto-results/">4D Lotto</a></td><td><span class="p3-balls">9 8 1 4</span></td><td class="r num">₱12,000</td><td class="r num">22</td><td>Won</td></tr>
</tbody></table>'''
class SourceTests(unittest.TestCase):
    def parse(self,html,provider):return parse_fallback(html,DAY,provider,urls_for(DAY)[provider])
    def test_nested_numbers_and_agreement(self):
        a=self.parse(TAYO,0);b=self.parse(SUMMIT,1);rows,conflicts=corroborate(a,b)
        self.assertEqual(len(rows),2);self.assertEqual(conflicts,[])
        self.assertEqual(rows[0]['numbers'],[44,16,40,19,27,32])
        self.assertEqual(len(rows[0]['verifiedSources']),2)
    def test_five_column_page_with_trailing_change_column(self):
        rows=self.parse(TAYO_5COL,0)
        self.assertEqual([r['game'] for r in rows],['ultra','super'])
        self.assertEqual(rows[0]['numbers'],[14,34,54,18,5,46])
        self.assertEqual(rows[0]['jackpot'],468922422.10);self.assertEqual(rows[0]['winners'],0)
        self.assertEqual(rows[1]['numbers'],[44,16,40,19,27,32])
        verified,conflicts=corroborate(rows,self.parse(SUMMIT,1))
        self.assertEqual(len(verified),2);self.assertEqual(conflicts,[])
    def test_estimated_jackpot_label_is_accepted(self):
        rows=self.parse(SUMMIT.replace('Jackpot Prize','Estimated Jackpot'),1)
        self.assertEqual(len(rows),2);self.assertEqual(rows[0]['jackpot'],468922422.10)
    def test_wrong_date_placeholder_and_invalid_numbers(self):
        self.assertEqual(self.parse(TAYO.replace('Sunday, November 1','Saturday, October 31')+'<a>November 1, 2026</a>',0),[])
        self.assertEqual(self.parse(SUMMIT.replace('November 1','October 31'),1),[])
        self.assertEqual(len(self.parse(TAYO.replace('44 16 40 19 27 32','9:00 PM'),0)),1)
        self.assertEqual(len(self.parse(SUMMIT.replace('14-34-54','14-14-54'),1)),1)
    def test_disagreement_is_not_published(self):
        rows,conflicts=corroborate(self.parse(TAYO,0),self.parse(SUMMIT.replace('14-34-54','14-35-54'),1))
        self.assertEqual([r['game'] for r in rows],['super']);self.assertEqual(len(conflicts),1)
    def test_publisher_grace_period(self):
        early=expected_draws(datetime(2026,11,2,21,20,tzinfo=PH))
        late=expected_draws(datetime(2026,11,2,21,45,tzinfo=PH))
        self.assertNotIn(('2026-11-02','grand'),early);self.assertIn(('2026-11-02','grand'),late)
    def test_403_uses_verified_fallback_and_keeps_existing_history(self):
        old=json.loads((Path(__file__).parent.parent/'results.json').read_text())
        old['draws']=[r for r in old['draws'] if (r['date'],r['game'])!=('2026-11-01','ultra')]
        before=copy.deepcopy(old)
        def fetch(url):
            if url==urls_for(DAY)[0]:return TAYO
            if url==urls_for(DAY)[1]:return SUMMIT
            raise HTTPError(url,403,'Forbidden',{},None)
        updated,health=collect_results(old,datetime(2026,11,2,8,tzinfo=PH),fetch=fetch)
        self.assertEqual(old,before);self.assertEqual(len(updated['draws']),len(old['draws'])+1)
        self.assertEqual(health['status'],'ok');self.assertEqual(health['mode'],'cross-checked fallback')
        for row in before['draws']:self.assertIn(row,updated['draws'])
    def test_backfill_days_recovers_older_missing_draw(self):
        old={'draws':[]}
        def fetch(url):
            if url==urls_for(DAY)[0]:return TAYO_5COL
            if url==urls_for(DAY)[1]:return SUMMIT
            raise HTTPError(url,403,'Forbidden',{},None)
        recent,_=collect_results(old,datetime(2026,11,20,8,tzinfo=PH),fetch=fetch)
        self.assertEqual(recent['draws'],[])
        updated,health=collect_results(old,datetime(2026,11,20,8,tzinfo=PH),fetch=fetch,days=30)
        self.assertEqual([(r['date'],r['game']) for r in updated['draws']],[('2026-11-01','super'),('2026-11-01','ultra')])
        self.assertEqual(updated['draws'][0]['verification'],'two-source agreement')
    def test_third_source_parser_and_three_way_quorum(self):
        lpt=self.parse(PCSOTODAY,PCSOTODAY_PROVIDER)
        self.assertEqual([r['game'] for r in lpt],['ultra','super'])
        self.assertEqual(lpt[0]['jackpot'],468922422.10);self.assertEqual(lpt[0]['winners'],0)
        rows,conflicts=corroborate(self.parse(TAYO,0),self.parse(SUMMIT,1),lpt)
        self.assertEqual([r['game'] for r in rows],['super','ultra']);self.assertEqual(conflicts,[])
        self.assertTrue(all(len(r['verifiedSources'])==3 for r in rows))
    def test_one_source_alone_is_unconfirmed(self):
        rows,conflicts=corroborate(self.parse(TAYO,0),[],[])
        self.assertEqual(rows,[]);self.assertEqual(conflicts,[])
    def test_two_sources_suffice_when_the_third_is_down(self):
        rows,conflicts=corroborate([],self.parse(SUMMIT,1),self.parse(PCSOTODAY,PCSOTODAY_PROVIDER))
        self.assertEqual([r['game'] for r in rows],['super','ultra']);self.assertEqual(conflicts,[])
        self.assertTrue(all(r['verification']=='two-source agreement' for r in rows))
    def test_dissenting_third_source_is_flagged_but_pair_publishes(self):
        dissent=self.parse(PCSOTODAY.replace('>46<','>45<'),PCSOTODAY_PROVIDER)
        rows,conflicts=corroborate(self.parse(TAYO,0),self.parse(SUMMIT,1),dissent)
        self.assertEqual([r['game'] for r in rows],['super','ultra'])
        self.assertEqual(conflicts,['2026-11-01|ultra'])
        ultra=next(r for r in rows if r['game']=='ultra');self.assertEqual(len(ultra['verifiedSources']),2)
    def test_pcsotoday_wrong_heading_is_rejected(self):
        self.assertEqual(parse_fallback(PCSOTODAY.replace('November 1, 2026','October 31, 2026'),DAY,PCSOTODAY_PROVIDER,urls_for(DAY)[2]),[])
    def test_pcsotoday_rescues_when_summit_is_unreachable(self):
        old={'draws':[]}
        def fetch(url):
            if url==urls_for(DAY)[0]:return TAYO
            if url==urls_for(DAY)[2]:return PCSOTODAY
            raise HTTPError(url,404,'Not Found',{},None)
        updated,health=collect_results(old,datetime(2026,11,2,8,tzinfo=PH),fetch=fetch,days=1)
        self.assertEqual([(r['date'],r['game']) for r in updated['draws']],[('2026-11-01','super'),('2026-11-01','ultra')])
        self.assertEqual(health['status'],'ok');self.assertEqual(health['mode'],'cross-checked fallback')
        self.assertTrue(any('thesummitexpress' in note for note in health['notes']))
    def test_evening_watch_waits_for_publication_then_stops_when_ok(self):
        ok={'status':'ok','conflicts':[]};degraded={'status':'degraded','conflicts':[]}
        at=lambda h,m:datetime(2026,11,2,h,m,tzinfo=PH)
        self.assertTrue(watch_should_continue(at(20,30),ok))   # previous day's ok is not enough yet
        self.assertTrue(watch_should_continue(at(21,44),ok))
        self.assertFalse(watch_should_continue(at(21,45),ok))
        self.assertTrue(watch_should_continue(at(21,50),degraded))
        self.assertFalse(watch_should_continue(at(23,0),degraded))
        self.assertFalse(watch_should_continue(at(23,30),ok))
        self.assertFalse(watch_should_continue(at(20,0),degraded))
        self.assertFalse(watch_should_continue(at(21,50),{'status':'degraded','conflicts':['2026-11-02|ultra']}))
        self.assertEqual(watch_sleep_seconds(at(22,59),120),60)
        self.assertEqual(watch_sleep_seconds(at(21,50),120),120)
    def test_status_file_skips_checked_at_only_churn(self):
        base={'checkedAt':'2026-11-02T21:50:00+08:00','status':'ok','missingDraws':[],'conflicts':[],'notes':[],'mode':'official'}
        at=lambda m:datetime(2026,11,2,22,m,tzinfo=PH)
        self.assertTrue(should_write_status(None,base,at(0)))
        self.assertFalse(should_write_status(base,{**base,'checkedAt':at(10).isoformat()},at(10)))
        self.assertTrue(should_write_status(base,{**base,'checkedAt':at(10).isoformat()},datetime(2026,11,2,22,51,tzinfo=PH)))
        self.assertTrue(should_write_status(base,{**base,'checkedAt':at(2).isoformat(),'missingDraws':[{'date':'2026-11-02','game':'grand'}]},at(2)))
    def test_total_outage_preserves_history_and_reports_failure(self):
        old=json.loads((Path(__file__).parent.parent/'results.json').read_text())
        def fetch(url):raise HTTPError(url,403,'Forbidden',{},None)
        updated,health=collect_results(old,datetime(2026,11,2,8,tzinfo=PH),fetch=fetch)
        self.assertEqual(updated,old);self.assertEqual(health['status'],'degraded')
if __name__=='__main__':unittest.main()
