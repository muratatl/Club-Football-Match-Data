# CLAUDE.md

## Amaç
xgabora/Club-Football-Match-Data fork'u. Üzerine iki şey eklendi (GitHub Pages, `docs/`):
- **Backtest simülatörü:** hazır stratejileri geçmiş maçlarda dener.
- **"Bu hafta" maç kartları:** yaklaşan ya da elle girilen maçlar için geçmiş verilerden sıklıklar.

Araç bilgi verir, **bahis önerisi vermez**.

## Klasörler ve scriptler
| Yol | Ne yapar |
|---|---|
| `data/Matches.csv`, `data/EloRatings.csv` | Orijinal veri. **Dokunma.** |
| `data/Matches_updated.csv`, `data/EloRatings_updated.csv` | Orijinal + 2026/27 eklemeleri (sadece ekleme). `data/UPDATE_NOTES.md` ayrıntılar. |
| `build_data.py` | `Matches_updated.csv` → `docs/data/matches.csv`. Yalnız 2 harfli ligler, küçültülmüş sütunlar (HTR dahil). |
| `scripts/update_results.py` | football-data.co.uk'tan biten maçları ekler. Due Elo snapshot'larını (ayın 1'i ve 15'i) **hesaplar**, Form3/5 doldurur, sonra `build_data.py`'yi çalıştırır. Eşleşmeyen takım adlarını loga yazar. |
| `scripts/build_upcoming.py` | `fixtures.csv` → `docs/data/upcoming.json`. Takım adı eşleştirme (difflib 0.85) ve Elo haritası. Eşleşmeyenler JSON'da `name_mapping.unmatched` altında. |
| `docs/` | Statik site: `index.html`, `strategies.js`, `backtest.js`, `analysis.js` (kart motoru), `week.js` (kart arayüzü), `entry.js` (elle giriş). |
| `tests/` | Node testleri (`*.test.js`). |
| `.github/workflows/update-data.yml` | **Update data**. Salı 04:17 UTC (TSİ 07:17: hafta sonu sonuçları + hafta içi fikstürü), cuma 18:17 UTC (TSİ 21:17: hafta sonu fikstürü + hafta içi sonuçları) ve elle çalışır; GitHub zamanlanmış işleri birkaç saat geciktirebilir. Sırası: update_results → build_upcoming → testler → commit → Pages deploy. |
| `.github/workflows/pages.yml` | **Deploy Pages**: `docs/` yayınlar. |

## Bilinen sorunlar
- **Elo:** 2026-09-01 sonrası Elo, ClubElo'dan değil, bu projede hesaplandı (ClubElo 503 verdi). Kartlarda bu not gösteriliyor.
- **3 harfli ligler:** orijinal `MatchDate`'te gün ≤ 12 ise gün ile ay yer değiştirmiş. Bu liglerde oran kaynağı da karışık: Bet365 yoksa Pinnacle kapanış oranı kullanıldı (3.810 satır), RUS'ta hiç Bet365 yok. Site bu ligleri kullanmıyor.
- **Açılış oranı:** geçmişte gerçek açılış oranı verisi yok. Veri setinde tek oran var; kaynakta yalnız Cuma/Salı öğleden sonra ve kapanış oranı var. Oran hareketi analizi bu yüzden yapılmıyor.
- **Korner ve İY/MS:** bu pazarlar için oran verisi yok. Yalnız geçmiş sıklık gösterilir, kâr/zarar hesaplanmaz.

## Haftalık rutin
1. Actions > **Update data** > **Run workflow** ile veriyi güncelle.
2. ClubElo açıksa gerçek Elo'yu dene (örn. `curl https://api.clubelo.com/YYYY-MM-DD`). Scriptler ClubElo'yu çekmez; hesaplanan snapshot'ları gerçek değerlerle değiştirmek elle yapılan bir iştir.
3. Workflow loglarında `Unmatched names` satırına ve `upcoming.json` içindeki `name_mapping.unmatched` alanına bak. Eşleşmeyen takım adlarını kontrol et, tahmin etme.
4. Sonuçları main'e **PR ile** al.

## Kurallar
- Deploy Pages'i **Re-run ile değil, Run workflow ile** başlat. Re-run iki artifact hatası veriyor.
- Orijinal `data/Matches.csv` ve `data/EloRatings.csv`'ye dokunma; sadece `*_updated.csv`'ye ekleme yap.
- Maç sonrası veriyi (skor, İY sonucu, korner vb.) strateji veya kart karar mantığında kullanma. Kartlar yalnız maç tarihinden **önceki** maçları kullanır (`analysis.js` → `cutoff`).
- Kartlarda "oyna", "değerli bahis" gibi öneri dili kullanma.

## Test
```bash
node --test tests/*.test.js
```
`node --test tests/` çalışmıyor (MODULE_NOT_FOUND); glob ile ver. Gerçek veri testleri `docs/data/matches.csv` yoksa atlanır.
