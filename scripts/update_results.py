#!/usr/bin/env python3
"""Append newly finished matches (2-letter/digit leagues) and computed Elo snapshots.

Usage:  python3 scripts/update_results.py [--today YYYY-MM-DD] [--data-dir data] [--no-build]
Requires: pandas.

What it does (only appends; existing rows are never changed):
1. Downloads football-data.co.uk/mmz4281/<season>/<DIV>.csv for the 22 main
   divisions and adds finished matches that are not yet in
   data/Matches_updated.csv (key: MatchDate + HomeTeam + AwayTeam).
   Team names: exact match, else difflib >= 0.85 within the same country,
   else the source name is kept and reported.
2. Computes the Elo snapshots due on the 1st/15th of the month since the
   last snapshot (ClubElo-style: K=20, home advantage +100, goal-difference
   multiplier 1 / 1.5 / 1.75 / 1.75+(N-3)/8). These are COMPUTED and do not
   come from ClubElo.
3. Fills HomeElo/AwayElo (latest snapshot on or before the match date) and
   Form3/Form5 (points from previous 3/5 matches, across seasons) for the new rows.
4. Rebuilds docs/data/matches.csv (build_data.py).
"""
import argparse
import csv
import datetime as dt
import difflib
import io
import os
import sys
import urllib.request

import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAIN = ['B1', 'D1', 'D2', 'E0', 'E1', 'E2', 'E3', 'EC', 'F1', 'F2', 'G1', 'I1', 'I2', 'N1', 'P1',
        'SC0', 'SC1', 'SC2', 'SC3', 'SP1', 'SP2', 'T1']
COUNTRY = {'E': 'ENG', 'EC': 'ENG', 'SC': 'SCO', 'D': 'GER', 'I': 'ITA', 'SP': 'ESP', 'F': 'FRA',
           'B': 'BEL', 'G': 'GRE', 'N': 'NED', 'P': 'POR', 'T': 'TUR'}
country = lambda d: COUNTRY.get(d.rstrip('0123456789'), d)


def season_code(today):
    y = today.year if today.month >= 7 else today.year - 1
    return f'{y % 100:02d}{(y + 1) % 100:02d}'


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (data-update script)'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode('utf-8-sig', errors='replace')


def f(x):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return ''
    return '' if np.isnan(v) else repr(round(v, 2))


def t(x):
    x = str(x).strip()
    return x + ':00' if len(x) == 5 else ''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--today', default=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d'))
    ap.add_argument('--data-dir', default=os.path.join(ROOT, 'data'))
    ap.add_argument('--source-dir', help='read <DIV>.csv from this folder instead of downloading')
    ap.add_argument('--no-build', action='store_true')
    a = ap.parse_args()
    today = a.today
    mpath, epath = os.path.join(a.data_dir, 'Matches_updated.csv'), os.path.join(a.data_dir, 'EloRatings_updated.csv')
    orig = pd.read_csv(mpath, dtype=str, keep_default_na=False)
    elo = pd.read_csv(epath, dtype=str, keep_default_na=False)
    cols = list(orig.columns)
    keys = set(zip(orig.MatchDate, orig.HomeTeam, orig.AwayTeam))
    pool = {}
    for d, h, w in zip(orig.Division, orig.HomeTeam, orig.AwayTeam):
        pool.setdefault(country(d), set()).update([h, w])
    unmatched, fuzzy = set(), {}

    def map_name(n, div):
        p = pool.get(country(div), set())
        if n in p:
            return n
        c = difflib.get_close_matches(n, sorted(p), n=1, cutoff=0.85)
        if c:
            fuzzy[f'{div}: {n}'] = c[0]
            return c[0]
        unmatched.add(f'{div}: {n}')
        return n

    # ---- 1. new finished matches ----
    code = season_code(dt.date.fromisoformat(today))
    new_rows, failed = [], []
    for div in MAIN:
        try:
            text = open(os.path.join(a.source_dir, f'{div}.csv'), encoding='utf-8-sig').read() if a.source_dir \
                else fetch(f'https://www.football-data.co.uk/mmz4281/{code}/{div}.csv')
            s = pd.read_csv(io.StringIO(text))
        except Exception as e:  # one bad league must not stop the others
            failed.append(f'{div}: {e}')
            continue
        if 'FTHG' not in s or 'HomeTeam' not in s:
            failed.append(f'{div}: unexpected columns')
            continue
        s = s.dropna(subset=['HomeTeam', 'FTHG'])
        for _, r in s.iterrows():
            try:
                d = pd.to_datetime(r.Date, dayfirst=True).strftime('%Y-%m-%d')
            except Exception:
                continue
            if d >= today:
                continue
            g = r.get
            row = dict.fromkeys(cols, '')
            row.update(Division=div, MatchDate=d, MatchTime=t(g('Time', '')),
                       HomeTeam=map_name(str(r.HomeTeam).strip(), div), AwayTeam=map_name(str(r.AwayTeam).strip(), div),
                       FTHome=f(g('FTHG')), FTAway=f(g('FTAG')), FTResult=g('FTR', ''),
                       HTHome=f(g('HTHG')), HTAway=f(g('HTAG')), HTResult=g('HTR') if isinstance(g('HTR'), str) else '',
                       HomeShots=f(g('HS')), AwayShots=f(g('AS')), HomeTarget=f(g('HST')), AwayTarget=f(g('AST')),
                       HomeFouls=f(g('HF')), AwayFouls=f(g('AF')), HomeCorners=f(g('HC')), AwayCorners=f(g('AC')),
                       HomeYellow=f(g('HY')), AwayYellow=f(g('AY')), HomeRed=f(g('HR')), AwayRed=f(g('AR')),
                       OddHome=f(g('B365H')), OddDraw=f(g('B365D')), OddAway=f(g('B365A')),
                       MaxHome=f(g('MaxH')), MaxDraw=f(g('MaxD')), MaxAway=f(g('MaxA')),
                       Over25=f(g('B365>2.5')), Under25=f(g('B365<2.5')),
                       MaxOver25=f(g('Max>2.5')), MaxUnder25=f(g('Max<2.5')),
                       HandiSize=f(g('AHh')), HandiHome=f(g('B365AHH')), HandiAway=f(g('B365AHA')))
            if (row['MatchDate'], row['HomeTeam'], row['AwayTeam']) not in keys:
                new_rows.append(row)
    new = pd.DataFrame(new_rows, columns=cols).drop_duplicates(['MatchDate', 'HomeTeam', 'AwayTeam'])
    new = new.sort_values(['MatchDate', 'MatchTime'], kind='stable').reset_index(drop=True)

    # ---- 2. computed Elo snapshots due since the last one ----
    last_snap = elo.date.max()
    due = [d.strftime('%Y-%m-%d') for d in pd.date_range(last_snap, today, freq='SMS') if d.strftime('%Y-%m-%d') > last_snap]
    base = elo[elo.date == last_snap]
    rating = dict(zip(base.club, base.elo.astype(float)))
    country_of = dict(zip(base.club, base.country))
    allm = pd.concat([orig, new], ignore_index=True)
    games = allm[(allm.MatchDate >= last_snap) & (allm.FTHome != '') & ~allm.Division.str.fullmatch('[A-Z]{3}')]
    games = games.sort_values(['MatchDate', 'MatchTime'], kind='stable')
    gi, p, snaps, skipped = list(games.itertuples(index=False)), 0, [], 0
    for sd in due:
        while p < len(gi) and gi[p].MatchDate < sd:
            g = gi[p]; p += 1
            if g.HomeTeam not in rating or g.AwayTeam not in rating:
                skipped += 1
                continue
            hg, ag = float(g.FTHome), float(g.FTAway)
            we = 1 / (10 ** (-(rating[g.HomeTeam] - rating[g.AwayTeam] + 100) / 400) + 1)
            w = 1.0 if hg > ag else 0.5 if hg == ag else 0.0
            n = abs(hg - ag)
            dlt = 20 * (1 if n <= 1 else 1.5 if n == 2 else 1.75 + (n - 3) / 8) * (w - we)
            rating[g.HomeTeam] += dlt
            rating[g.AwayTeam] -= dlt
        snaps += [{'date': sd, 'club': c, 'country': country_of[c], 'elo': f'{rating[c]:.2f}'} for c in sorted(rating)]
    elo_all = pd.concat([elo, pd.DataFrame(snaps, columns=elo.columns)], ignore_index=True)

    if new.empty and not snaps:
        print(f'No new matches, no Elo snapshot due (season {code}).', *failed, sep='\n  ')
        return 0

    # ---- 3. Elo + Form for new rows ----
    if not new.empty:
        E = elo_all.assign(e=elo_all.elo.astype(float)).sort_values('date', kind='stable')
        by_club = {c: (g.date.values, g.e.values) for c, g in E.groupby('club')}

        def lookup(club, d):
            if club not in by_club:
                return ''
            ds, es = by_club[club]
            i = np.searchsorted(ds, d, side='right') - 1
            return '' if i < 0 else repr(round(float(es[i]), 2))
        new['HomeElo'] = [lookup(h, d) for h, d in zip(new.HomeTeam, new.MatchDate)]
        new['AwayElo'] = [lookup(w, d) for w, d in zip(new.AwayTeam, new.MatchDate)]

        hist = pd.concat([orig[~orig.Division.str.fullmatch('[A-Z]{3}')].assign(nid=-1), new.assign(nid=np.arange(len(new)))])
        hist = hist.sort_values(['MatchDate', 'MatchTime'], kind='stable').reset_index(drop=True)
        hist['o'] = np.arange(len(hist))
        pts = lambda res, side: np.where(res == 'D', 1, np.where(res == side, 3, 0))
        long = pd.concat([pd.DataFrame({'o': hist.o, 'nid': hist.nid, 'team': hist.HomeTeam, 'p': pts(hist.FTResult, 'H'), 's': 'H'}),
                          pd.DataFrame({'o': hist.o, 'nid': hist.nid, 'team': hist.AwayTeam, 'p': pts(hist.FTResult, 'A'), 's': 'A'})])
        long = long.sort_values(['o', 's'])
        gp = long.groupby('team').p
        long['f3'] = gp.transform(lambda x: x.shift(1).rolling(3, min_periods=1).sum()).fillna(0)
        long['f5'] = gp.transform(lambda x: x.shift(1).rolling(5, min_periods=1).sum()).fillna(0)
        ln = long[long.nid >= 0]
        for side, c3, c5 in [('H', 'Form3Home', 'Form5Home'), ('A', 'Form3Away', 'Form5Away')]:
            x = ln[ln.s == side].set_index('nid')
            new[c3] = [repr(float(v)) for v in x.loc[new.index, 'f3']]
            new[c5] = [repr(float(v)) for v in x.loc[new.index, 'f5']]

    # ---- 4. write (existing rows untouched, stable order) ----
    out = pd.concat([orig.assign(_n=0), new.assign(_n=1)], ignore_index=True)
    out = out.sort_values(['MatchDate', 'MatchTime', '_n'], kind='stable').drop(columns='_n')
    out.to_csv(mpath, index=False)
    elo_all.to_csv(epath, index=False, quoting=csv.QUOTE_ALL)
    by_div = new.Division.value_counts().sort_index().to_dict() if not new.empty else {}
    print(f'Season {code}: +{len(new)} matches {by_div}; Elo snapshots computed: {due or "none"} '
          f'(games without both Elo ratings: {skipped})')
    if fuzzy:
        print('Fuzzy name matches:', fuzzy)
    if unmatched:
        print('Unmatched names (kept as in source):', sorted(unmatched))
    if failed:
        print('Failed downloads:', failed)
    if not a.no_build:
        sys.path.insert(0, ROOT)
        import build_data
        build_data.main(mpath)
    return 0


if __name__ == '__main__':
    sys.exit(main())
