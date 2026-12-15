#!/usr/bin/env python3
"""Build the slimmed-down CSV used by the backtest web app (docs/).

Usage:  python3 build_data.py            (reads data/Matches_updated.csv,
                                         falls back to data/Matches.csv)
        python3 build_data.py SRC OUT     (custom paths)

- Keeps only 2-letter/digit division codes (E0, SC1, EC, ...); drops the
  3-letter country leagues (ARG, BRA, ...).
- Keeps only the columns the app needs and writes numbers compactly
  ("3.0" -> "3").
- Rows without a full-time score (unplayed fixtures) are kept; the app
  leaves them out of backtests.
- The original data files are only read, never written.
Standard library only, no extra packages.
"""
import csv
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SRC = [os.path.join(HERE, 'data', 'Matches_updated.csv'), os.path.join(HERE, 'data', 'Matches.csv')]
DEFAULT_OUT = os.path.join(HERE, 'docs', 'data', 'matches.csv')

# output column -> source column
COLUMNS = [
    ('Div', 'Division'), ('Date', 'MatchDate'), ('Home', 'HomeTeam'), ('Away', 'AwayTeam'),
    ('FTH', 'FTHome'), ('FTA', 'FTAway'),
    ('HElo', 'HomeElo'), ('AElo', 'AwayElo'),
    ('F3H', 'Form3Home'), ('F5H', 'Form5Home'), ('F3A', 'Form3Away'), ('F5A', 'Form5Away'),
    ('B365H', 'OddHome'), ('B365D', 'OddDraw'), ('B365A', 'OddAway'),
    ('MaxH', 'MaxHome'), ('MaxD', 'MaxDraw'), ('MaxA', 'MaxAway'),
    ('B365O', 'Over25'), ('B365U', 'Under25'), ('MaxO', 'MaxOver25'), ('MaxU', 'MaxUnder25'),
    ('HC', 'HomeCorners'), ('AC', 'AwayCorners'), ('AHh', 'HandiSize'),
    ('HTR', 'HTResult'),  # half-time result H/D/A, blank when unknown
]
NUMERIC = {c for c, _ in COLUMNS[4:]} - {'HTR'}
RESULT = {'H', 'D', 'A'}
ROUND0 = {'HElo', 'AElo'}  # Elo rounded to whole points: smaller file, no effect on threshold rules
THREE_LETTER = re.compile(r'^[A-Z]{3}$')


def compact(v, ndigits=2):
    v = v.strip()
    if v == '':
        return ''
    try:
        x = float(v)
    except ValueError:
        return ''
    if x != x:  # NaN
        return ''
    x = round(x, ndigits)
    return str(int(x)) if x == int(x) else repr(x)


def main(src=None, out=None):
    if src is None:
        src = next(p for p in DEFAULT_SRC if os.path.exists(p))
    out = out or DEFAULT_OUT
    os.makedirs(os.path.dirname(out), exist_ok=True)
    rows = []
    with open(src, newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            div = (r.get('Division') or '').strip()
            if not div or THREE_LETTER.match(div):
                continue
            row = [compact(r[s], 0 if c in ROUND0 else 2) if c in NUMERIC else r[s].strip()
                   for c, s in COLUMNS]
            if row[-1] not in RESULT:
                row[-1] = ''
            rows.append(row)
    rows.sort(key=lambda r: r[1])  # stable: keeps source order within a day
    with open(out, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f, lineterminator='\n')
        w.writerow([c for c, _ in COLUMNS])
        w.writerows(rows)
    size = os.path.getsize(out)
    print(f'{src} -> {out}: {len(rows)} rows, {size / 1e6:.1f} MB')


if __name__ == '__main__':
    main(*sys.argv[1:3])
