# Písmenka_

Denní slovní hlavolam. Osmipísmenné české slovo je zamíchané v mřížce 3 × 3 s jedním prázdným polem. Všichni hráči řeší každý den stejné slovo ve stejném zamíchání a v žebříčku vyhrává ten, kdo ho složí na nejméně tahů. Při shodě rozhoduje čas.

Hra běží na [pismenka.inspiruj.se](https://pismenka.inspiruj.se).

## Jak hrát

1. Klikneš na Začít, po odpočítávání 3–2–1 se spustí čas.
2. Písmeno vedle prázdného pole posuneš kliknutím, klepnutím, tažením prstem nebo šipkami.
3. Písmeno na správném místě zezelená.
4. Po složení slova odešleš výsledek do dnešního žebříčku.

Soutěžní hra je jedna denně. Když stránku zavřeš a vrátíš se, pokračuješ v rozehrané hře a čas mezitím běží. Po dohrání můžeš trénovat s náhodným zamícháním, to se do žebříčku nepočítá. Nové slovo začíná o půlnoci českého času.

## Jak to funguje

- **Frontend:** čisté HTML, CSS a JavaScript (`public/index.html`, `public/admin.html`)
- **Backend:** Netlify Function `netlify/functions/game.mjs`, herní logika je v `lib/game.js`
- **Databáze:** Upstash Redis (`lib/db.js`). Bez přístupových údajů běží hra jen v paměti a data se nezachovají.

Výsledky nejde jednoduše podvrhnout. Zamíchaná písmena vydá server spolu s podepsaným „lístkem“ hry. Po složení prohlížeč pošle seznam tahů, server je přehraje, ověří, že vedou ke složenému slovu, a sám změří čas. Hráče server rozlišuje podle náhodného ID uloženého v prohlížeči. Kdo ho smaže nebo přejde do jiného prohlížeče, dostane novou hru; bez přihlašování to jinak nejde.

## Nastavení na Netlify

Proměnné prostředí (Site configuration → Environment variables):

| Proměnná | K čemu |
|---|---|
| `UPSTASH_REDIS_REST_URL` | adresa databáze Upstash |
| `UPSTASH_REDIS_REST_TOKEN` | přístupový token k databázi, slouží i k podepisování her |
| `ADMIN_PASSWORD` | heslo do admin panelu; bez něj je admin vypnutý |

Založení databáze krok za krokem popisuje [SETUP_DATABASE.md](SETUP_DATABASE.md).

## Lokální vývoj

Potřebuješ [Netlify CLI](https://docs.netlify.com/cli/get-started/).

```bash
npm install
npm run dev
```

Hra pak běží na `http://localhost:8888`. Proměnné prostředí si můžeš dát do souboru `.env` (vzor je v `.env.example`).

## Admin panel

Běží na `/admin.html` a v patičce hry na něj záměrně nevede odkaz. Ukazuje dnešní slovo, počet hráčů a her a dnešní žebříček. Umí nastavit vlastní slovo do půlnoci. Po změně slova začíná žebříček od nuly.

## API

Všechno jde přes `/api/game`, akce se volí parametrem `action`:

| Akce | Metoda | Co dělá |
|---|---|---|
| `start_game` | GET | soutěžní hra hráče (`player`), nebo trénink (`practice=1`) |
| `finish_game` | POST | ověří tahy (`token`, `moves`) a vrátí podepsaný výsledek |
| `submit_result` | POST | uloží výsledek (`result_token`, `player_name`) |
| `get_leaderboard` | GET | top 10 pro dnešní slovo |
| `health_check` | GET | stav API a databáze |
| `admin_get_stats` | POST | statistiky (`admin_password`) |
| `admin_set_word` | POST | nastaví nové slovo do půlnoci (`admin_password`, `word`) |

Z jedné IP adresy jde za den uložit nejvýš 30 výsledků.

## Licence

MIT, viz [LICENSE](LICENSE).
