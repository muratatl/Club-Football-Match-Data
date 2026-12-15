# Update notes – 15 December 2026

Files: `Matches_updated.csv`, `EloRatings_updated.csv`. The originals (`Matches.csv`, `EloRatings.csv`) are unchanged.

## What was added
- **12,490 match rows** (latest match: 2026-12-14). All original rows are kept byte-identical and in their original order. New rows are merged in by `MatchDate` + `MatchTime`. The only original line removed is a single blank line in each file.
- **6,888 Elo rows**: 7 snapshots × 984 clubs.

## Elo – COMPUTED, not from ClubElo
api.clubelo.com was unreachable on 2026-12-15 (5 attempts, all HTTP 503 / connection reset).
These snapshots are **computed** and do not come from ClubElo:

`2026-09-15, 2026-10-01, 2026-10-15, 2026-11-01, 2026-11-15, 2026-12-01, 2026-12-15`

- Method (ClubElo style): starts from the 2026-09-01 snapshot. Uses K = 20, home advantage +100, and a goal-difference multiplier of 1 / 1.5 / 1.75 / 1.75+(N−3)/8.
- Snapshot D = ratings after every match dated before D.
- A match updates Elo only when both clubs have a rating (1,288 matches skipped, all in the 3-letter leagues).
- The README already labels every snapshot from 2025-06-15 onward as provisional. For non-big-5 countries (POL, SWE, NOR, …), those 2025-06-15 → 2026-09-01 snapshots are flat because no matches were applied to them.

## Match columns
- `HomeElo`/`AwayElo` = latest snapshot dated on or before `MatchDate`. Blank when the club has no Elo record (ARG, BRA, CHN, IRL, JAP, MEX, SUI and USA have no Elo coverage at all).
- `Form3*`/`Form5*`: points from the team's previous 3/5 matches across all divisions, with no reset between seasons. This is the same rule the original data uses (99.6 % agreement).
- `C_*` cluster columns are blank for every new row.
- Main leagues (`mmz4281/2627`): OddHome/Draw/Away = B365H/D/A, Max* = MaxH/D/A, Over25/Under25 = B365>2.5/<2.5, MaxOver25/MaxUnder25 = Max>2.5/<2.5, Handi* = AHh / B365AHH / B365AHA.
- 3-letter leagues (`new/*.csv`): source has only results and closing 1X2 odds.
  - OddHome/Draw/Away = Bet365 closing (B365CH/CD/CA). **When Bet365 is missing, Pinnacle closing (PSCH/CD/CA) is used**: 3,810 rows dated 2024-10-12 → 2025-10-27. RUS has no Bet365 column at all.
  - Max* = MaxCH/CD/CA.
  - HT, shot, card, corner, O/U and handicap columns are blank.
  - Note: the original 3-letter-league rows used *market-average* closing odds (AvgCH…) as OddHome, not Bet365.

## Known issues in the ORIGINAL data (not fixed here)
- 3-letter leagues: day and month are swapped in `MatchDate` whenever day ≤ 12. For example, source `12/08/2024` (12 Aug) is stored as `2024-12-08`. As a result, these leagues seem to end in Dec 2024, but they actually end around **5–18 Oct 2024**. New rows start after each league's true last date and use correct dates.
- MEX: some older team names differ from the current source (e.g. `Tigres UANL`, `UNAM Pumas`). Those new rows keep the source name.

## Team names
- All main-league names matched the existing names exactly.
- One fuzzy match (difflib ≥ 0.85): `Dinamo Bucuresti` → `Din. Bucuresti` (ROM).
- Unmatched names are kept as in the source: ARG Estudiantes Rio Cuarto, Gimnasia Mendoza · BRA Mirassol, Remo · CHN Chongqing Tonglianglong, Dalian Yingbo, Liaoning Tieren, Yunnan Yukun · DEN Fredericia · FIN PK-35 · JAP Chiba, Mito · MEX Tigres UANL, UNAM Pumas · NOR Bryne, Moss · POL Wieczysta Krakow · ROM Corvinul, Metaloglobus Bucharest · SWE Landskrona, Orgryte · USA San Diego FC
