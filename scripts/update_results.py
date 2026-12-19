"""Import validated major-game results from PCSO; preserve historical metadata."""
import argparse
from datetime import date, datetime, time as daytime
from html.parser import HTMLParser
import json
import math
from pathlib import Path
import re
import time as clock

from result_sources import PH

SOURCE = 'https://www.pcso.gov.ph/SearchLottoResult.aspx'
GAMES = {'6/58': ('ultra', 58), '6/55': ('grand', 55), '6/49': ('super', 49),
         '6/45': ('mega', 45), '6/42': ('lotto', 42)}

# Evening publication watch (Philippine time). The 9 PM draw results normally appear 9:30-9:45 PM;
# the grace period ends at 9:45 PM, and a watch started during the window stops by 11:00 PM.
WATCH_START = daytime(20, 30)
PUBLISHED_FROM = daytime(21, 45)
WATCH_END = daytime(23, 0)
POLL_SECONDS = 120
STATUS_HEARTBEAT_MINUTES = 60

class Rows(HTMLParser):
    def __init__(self):
        super().__init__(); self.rows = []; self.row = None; self.cell = None
    def handle_starttag(self, tag, attrs):
        if tag == 'tr': self.row = []
        elif tag in ('td', 'th') and self.row is not None: self.cell = []
    def handle_data(self, data):
        if self.cell is not None: self.cell.append(data)
    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self.cell is not None:
            self.row.append(' '.join(' '.join(self.cell).split())); self.cell = None
        elif tag == 'tr' and self.row is not None:
            self.rows.append(self.row); self.row = None

def parse_row(cells, today):
    """Parse one 5-cell PCSO table row; return None for non-major games."""
    match = re.search(r'6/(58|55|49|45|42)\b', cells[0])
    if not match: return None
    game, maximum = GAMES[match[0]]
    numbers = [int(n) for n in re.split(r'\s*[-–]\s*', cells[1])]
    day = datetime.strptime(cells[2], '%m/%d/%Y').date()
    jackpot = float(cells[3].replace(',', '').replace('₱', '').strip())
    winners = int(cells[4].replace(',', ''))
    if (len(numbers) != 6 or len(set(numbers)) != 6 or
        any(n < 1 or n > maximum for n in numbers) or
        not math.isfinite(jackpot) or jackpot < 0 or winners < 0 or day > today):
        raise ValueError(f'Invalid PCSO row: {game} {day}')
    return dict(date=day.isoformat(), game=game, numbers=numbers,
                jackpot=jackpot, winners=winners, source=SOURCE)

def parse_results(html, today=None, skipped=None):
    """Return every valid major-game row. A malformed row is skipped (and recorded in
    `skipped`) instead of aborting the whole import; no valid rows at all still fails."""
    today = today or date.today()
    parser = Rows(); parser.feed(html); draws = {}; conflicts=set()
    skipped = skipped if skipped is not None else []
    for cells in parser.rows:
        if len(cells) != 5: continue
        try:
            row = parse_row(cells, today)
        except (ValueError, IndexError) as error:
            skipped.append(f'{cells[0]} | {cells[2]}: {error}'); continue
        if row is None: continue
        key = (row['date'], row['game'])
        if key in conflicts: continue
        if key in draws and {**draws[key], 'numbers': sorted(draws[key]['numbers'])} != {**row, 'numbers': sorted(row['numbers'])}:
            skipped.append(f'{row["game"]} {row["date"]}: conflicting rows quarantined');conflicts.add(key);draws.pop(key);continue
        draws[key] = row
    if not draws: raise ValueError('No major-game results found; refusing to overwrite data')
    return list(draws.values())

def merge_results(document, incoming):
    rows = {(d['date'], d['game']): dict(d) for d in document['draws']}
    for draw in incoming:
        key = (draw['date'], draw['game'])
        rows[key] = {**rows.get(key, {}), **draw}
    merged = {**document, 'draws': sorted(rows.values(), key=lambda d: (d['date'], d['game']))}
    return merged

def collect_results(old, now, fetch=None, force_fallback=False, days=7):
    from result_sources import fetch_text, expected_draws, fallback_results, same_result
    fetch=fetch or fetch_text; notes=[]; primary=[]
    if not force_fallback:
        try: primary=parse_results(fetch(SOURCE),today=now.date(),skipped=notes)
        except Exception as error: notes.append('PCSO unavailable: '+type(error).__name__+(' '+str(error.code) if hasattr(error,'code') else ''))
    existing={(r['date'],r['game']):r for r in old['draws']}
    official={(r['date'],r['game']):r for r in primary}
    expected=expected_draws(now,days=days)
    missing=expected-(existing.keys()|official.keys())
    dates={datetime.fromisoformat(k[0]).date() for k in missing}
    if not primary:
        # Recheck the latest scheduled date for each game, even when no rows are missing.
        dates.update(datetime.fromisoformat(max(day for day,g in expected if g==game)).date() for game in {g for _,g in expected})
    fallback,conflicts,errors=fallback_results(dates,fetch=fetch) if dates else ([],[],[])
    notes+=errors
    incoming=list(primary)
    for row in fallback:
        k=(row['date'],row['game'])
        if k in official:continue
        if k in existing:
            if not same_result(existing[k],row):conflicts.append('|'.join(k))
            continue  # Never downgrade an existing official/provenanced record to a mirror.
        incoming.append(row)
    merged=merge_results(old,incoming)
    remaining=sorted(expected-{(r['date'],r['game']) for r in merged['draws']})
    healthy=not remaining and not conflicts and bool(primary or fallback)
    health={'checkedAt':now.isoformat(), 'status':'ok' if healthy else 'degraded',
            'mode':'official' if primary else 'cross-checked fallback' if fallback else 'unavailable',
            'missingDraws':[{'date':d,'game':g} for d,g in remaining],
            'conflicts':sorted(set(conflicts)), 'notes':notes,
            'latestByGame':{g:max((r['date'] for r in merged['draws'] if r['game']==g),default=None) for g,_ in GAMES.values()}}
    return merged,health

def status_signature(health):
    return {key: value for key, value in health.items() if key != 'checkedAt'}

def should_write_status(previous, current, now, heartbeat_minutes=STATUS_HEARTBEAT_MINUTES):
    """Skip checkedAt-only rewrites so frequent checks do not create commit noise.

    A changed status (mode, missing draws, conflicts, notes, latest dates) is always written.
    An unchanged healthy status is refreshed at most once per heartbeat interval.
    """
    if previous is None or status_signature(previous) != status_signature(current): return True
    try: age = (now - datetime.fromisoformat(previous['checkedAt'])).total_seconds()
    except (KeyError, TypeError, ValueError): return True
    return age >= heartbeat_minutes * 60 or age < 0

def watch_should_continue(now, health):
    """Whether an evening watch should poll again after a check at `now` (aware datetime).

    Before 9:45 PM the expected set still belongs to the previous day, so even an `ok`
    status is not evidence that tonight's draws are in. From 9:45 PM onward `ok` ends the
    watch; conflicts end it immediately; otherwise poll until WATCH_END.
    """
    local = now.astimezone(PH)
    at = local.time()
    if not (WATCH_START <= at < WATCH_END): return False
    if health.get('conflicts'): return False
    if health.get('status') == 'ok': return at < PUBLISHED_FROM
    return True

def watch_sleep_seconds(now, poll_seconds=POLL_SECONDS):
    local = now.astimezone(PH)
    until_end = (datetime.combine(local.date(), WATCH_END, tzinfo=PH) - local).total_seconds()
    return max(1, min(poll_seconds, until_end))

def atomic_json(path, value):
    tmp=path.with_suffix('.tmp');tmp.write_text(json.dumps(value,indent=2)+'\n');tmp.replace(path)

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--html',type=Path)
    ap.add_argument('--output',type=Path,default=Path('results.json'))
    ap.add_argument('--status',type=Path,default=Path('update-status.json'))
    ap.add_argument('--force-fallback',action='store_true',help='Test public-source agreement without contacting PCSO')
    ap.add_argument('--backfill-days',type=int,default=7,help='Check scheduled draws this many days back (default 7; use e.g. 60 after an outage)')
    ap.add_argument('--watch-evening',action='store_true',help='During the 8:30-11:00 PM Philippine window, poll until the evening draws are verified or 11:00 PM')
    ap.add_argument('--poll-seconds',type=int,default=POLL_SECONDS,help='Seconds between evening watch polls (default 120)')
    ap.add_argument('--dry-run',action='store_true');args=ap.parse_args()
    if not 1<=args.backfill_days<=366:ap.error('--backfill-days must be between 1 and 366')
    if not 15<=args.poll_seconds<=900:ap.error('--poll-seconds must be between 15 and 900')
    old=json.loads(args.output.read_text())
    merged,health=old,None
    while True:
        now=datetime.now(PH)
        if args.html:
            notes=[];incoming=parse_results(args.html.read_text(),today=now.date(),skipped=notes)
            merged=merge_results(old,incoming);health=None
        else:merged,health=collect_results(old,now,force_fallback=args.force_fallback,days=args.backfill_days)
        if args.html or not (args.watch_evening and not args.dry_run and watch_should_continue(now,health)):break
        missing=', '.join(f"{m['date']} {m['game']}" for m in health['missingDraws']) or 'none'
        print(f"[{now.astimezone(PH):%H:%M} PH] {health['status']} · missing: {missing} · next check in {watch_sleep_seconds(now,args.poll_seconds)}s",flush=True)
        clock.sleep(watch_sleep_seconds(now,args.poll_seconds))
    if merged!=old:merged['updatedAt']=now.isoformat()
    if not args.dry_run:
        if merged!=old:atomic_json(args.output,merged)
        if health:
            previous=json.loads(args.status.read_text()) if args.status.exists() else None
            if should_write_status(previous,health,now):atomic_json(args.status,health)
    print(f"Draws retained: {len(merged['draws'])}; latest {max(d['date'] for d in merged['draws'])}")
    if health:
        print(json.dumps(health,indent=2))
        if health.get('conflicts'):raise SystemExit(2)  # conflicting sources need attention; pending draws do not fail the run

if __name__=='__main__':main()
