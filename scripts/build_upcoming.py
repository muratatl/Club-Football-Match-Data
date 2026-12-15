#!/usr/bin/env python3
"""Build docs/data/upcoming.json from football-data.co.uk/fixtures.csv.

Usage:  python3 scripts/build_upcoming.py [--fixtures PATH_OR_URL] [--today YYYY-MM-DD]

- Keeps only 2-letter/digit divisions (E0, T1, SP1, ...).
- Keeps fixtures dated today or later that are not already in the results data.
- Team names are mapped to the dataset's names: exact match first, then
  difflib (cutoff 0.85) within the same country. Unmatched names are kept as
  they are and listed in the JSON; they are not guessed.
- Adds each team's latest Elo snapshot, plus a club -> Elo map used by the
  page's manual-entry form.
- Records what the fixtures file actually contained (leagues, dates, how many
  were in the past), so the page can say why a match is missing.
Standard library only.
"""
import argparse
import csv
import datetime as dt
import difflib
import io
import json
import os
import re
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MATCHES = [os.path.join(ROOT, 'data', 'Matches_updated.csv'), os.path.join(ROOT, 'data', 'Matches.csv')]
ELO = [os.path.join(ROOT, 'data', 'EloRatings_updated.csv'), os.path.join(ROOT, 'data', 'EloRatings.csv')]
OUT = os.path.join(ROOT, 'docs', 'data', 'upcoming.json')
FIXTURES_URL = 'https://www.football-data.co.uk/fixtures.csv'
ELO_COMPUTED_AFTER = '2026-09-01'   # later snapshots are computed here, not taken from ClubElo
COUNTRY = {'E': 'ENG', 'EC': 'ENG', 'SC': 'SCO', 'D': 'GER', 'I': 'ITA', 'SP': 'ESP', 'F': 'FRA',
           'B': 'BEL', 'G': 'GRE', 'N': 'NED', 'P': 'POR', 'T': 'TUR'}
TWO_LETTER = re.compile(r'^[A-Z]{1,2}\d?$')


def country(div):
    return COUNTRY.get(div.rstrip('0123456789'), div)


def first_existing(paths):
    return next(p for p in paths if os.path.exists(p))


def read_text(src):
    if re.match(r'^https?://', src):
        req = urllib.request.Request(src, headers={'User-Agent': 'Mozilla/5.0 (data-update script)'})
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read().decode('utf-8-sig')
    with open(src, encoding='utf-8-sig') as f:
        return f.read()


def num(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fixtures', default=FIXTURES_URL)
    ap.add_argument('--today', default=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d'))
    ap.add_argument('--out', default=OUT)
    a = ap.parse_args()

    # names and played games from the results data
    pool, played = {}, set()
    with open(first_existing(MATCHES), newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            d = r['Division']
            if not TWO_LETTER.match(d) or re.fullmatch(r'[A-Z]{3}', d):
                continue
            pool.setdefault(country(d), set()).update([r['HomeTeam'], r['AwayTeam']])
            played.add((r['MatchDate'], r['HomeTeam'], r['AwayTeam']))

    # Elo snapshots per club (countries of the 2-letter leagues)
    hist = {}
    wanted = set(COUNTRY.values())
    with open(first_existing(ELO), newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            if r['country'] in wanted:
                hist.setdefault(r['club'], []).append((r['date'], round(float(r['elo']), 2)))

    def elo_at(club, date):
        """latest snapshot dated on or before `date` -> (elo, snapshot_date) or None"""
        best = None
        for d, e in hist.get(club, ()):
            if d <= date and (best is None or d > best[1]):
                best = (e, d)
        return best

    fuzzy, unmatched = {}, {}

    def map_name(n, div):
        p = pool.get(country(div), set())
        if n in p:
            return n
        c = difflib.get_close_matches(n, sorted(p), n=1, cutoff=0.85)
        if c:
            fuzzy[f'{div}: {n}'] = c[0]
            return c[0]
        unmatched.setdefault(div, set()).add(n)
        return n

    text = read_text(a.fixtures)
    rows = list(csv.DictReader(io.StringIO(text)))
    info = {'rows': len(rows), 'divisions': {}, 'date_min': None, 'date_max': None,
            'in_past': 0, 'already_played': 0, 'other_divisions': 0, 'columns': list(rows[0].keys()) if rows else []}
    out = []
    for r in rows:
        div = (r.get('Div') or '').strip()
        try:
            date = dt.datetime.strptime(r['Date'].strip(), '%d/%m/%Y').strftime('%Y-%m-%d')
        except (KeyError, ValueError):
            continue
        info['divisions'][div] = info['divisions'].get(div, 0) + 1
        info['date_min'] = min(info['date_min'] or date, date)
        info['date_max'] = max(info['date_max'] or date, date)
        if not TWO_LETTER.match(div):
            info['other_divisions'] += 1
            continue
        home, away = map_name(r['HomeTeam'].strip(), div), map_name(r['AwayTeam'].strip(), div)
        if date < a.today:
            info['in_past'] += 1
            continue
        if (date, home, away) in played:
            info['already_played'] += 1
            continue
        g = lambda k: num(r.get(k))
        eh, ea = elo_at(home, date), elo_at(away, date)
        out.append({
            'div': div, 'date': date, 'time': (r.get('Time') or '').strip(), 'home': home, 'away': away,
            'odds': {
                'b365': {'H': g('B365H'), 'D': g('B365D'), 'A': g('B365A'), 'O': g('B365>2.5'), 'U': g('B365<2.5')},
                'max': {'H': g('MaxH'), 'D': g('MaxD'), 'A': g('MaxA'), 'O': g('Max>2.5'), 'U': g('Max<2.5')},
            },
            'ah': {'line': g('AHh'), 'b365': {'H': g('B365AHH'), 'A': g('B365AHA')}, 'max': {'H': g('MaxAHH'), 'A': g('MaxAHA')}}
            if g('AHh') is not None else None,
            'elo': {'home': eh[0] if eh else None, 'away': ea[0] if ea else None,
                    'date': max([x[1] for x in (eh, ea) if x], default=None)},
        })
    out.sort(key=lambda m: (m['date'], m['time'], m['div']))
    res = {
        'generated_at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'today': a.today, 'source': a.fixtures if re.match(r'^https?://', a.fixtures) else os.path.basename(a.fixtures),
        'fixtures_file': info, 'matches': out,
        'name_mapping': {'fuzzy': fuzzy, 'unmatched': {k: sorted(v) for k, v in unmatched.items()}},
        'elo_computed_after': ELO_COMPUTED_AFTER,
        'elo': {k: v for k, v in sorted((c, elo_at(c, a.today)) for c in hist) if v},
    }
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    # keep the old file (and its timestamp) when nothing but the timestamp would change
    if os.path.exists(a.out):
        try:
            with open(a.out, encoding='utf-8') as f:
                old = json.load(f)
            if {k: v for k, v in old.items() if k != 'generated_at'} == \
                    json.loads(json.dumps({k: v for k, v in res.items() if k != 'generated_at'})):
                print('upcoming.json unchanged')
                return
        except (OSError, ValueError):
            pass
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, separators=(',', ':'))
    print(f"fixtures: {info['rows']} rows, {info['date_min']}..{info['date_max']}, "
          f"in past {info['in_past']}, already played {info['already_played']} -> upcoming {len(out)}; "
          f"unmatched {sum(len(v) for v in unmatched.values())}, fuzzy {len(fuzzy)} -> {a.out}")


if __name__ == '__main__':
    main()
