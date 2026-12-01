# Písmenka_

Denní slovní hlavolam. Osmipísmenné české slovo je zamíchané v mřížce 3 × 3 s jedním prázdným polem. Všichni hráči řeší každý den stejné slovo a v žebříčku vyhrává ten, kdo ho složí na nejméně tahů. Při shodě rozhoduje čas.

Hra běží na [pismenka.inspiruj.se](https://pismenka.inspiruj.se).

## Jak hrát

1. Po odpočítávání 3–2–1 se spustí čas.
2. Písmeno vedle prázdného pole posuneš kliknutím, klepnutím, tažením prstem nebo šipkami.
3. Písmeno na správném místě zezelená.
4. Po složení slova odešleš výsledek do dnešního žebříčku.

## Technologie

- **Frontend:** čisté HTML, CSS a JavaScript (`public/index.html`, `public/admin.html`)
- **Backend:** jedna serverless funkce na Vercelu (`api/game.js`)
- **Databáze:** Upstash Redis (`api/db.js`). Bez přístupových údajů běží hra jen v paměti a data se mezi instancemi funkce ani po restartu nezachovají.

## Nastavení

Proměnné prostředí (ve Vercelu: Settings → Environment Variables):

| Proměnná | K čemu |
|---|---|
| `UPSTASH_REDIS_REST_URL` | adresa databáze Upstash |
| `UPSTASH_REDIS_REST_TOKEN` | přístupový token k databázi |
| `ADMIN_PASSWORD` | heslo do admin panelu |

Založení databáze krok za krokem popisuje [SETUP_DATABASE.md](SETUP_DATABASE.md).

## Lokální vývoj

```bash
npm install
npm run dev
```

`npm run dev` spouští `vercel dev`, takže je potřeba Vercel CLI.

## Admin panel

Běží na `/admin.html`. Ukazuje statistiky a dnešní žebříček a umí nastavit vlastní slovo na zbytek dne. Den se počítá v UTC. Po změně slova začíná žebříček od nuly.

## API

Všechno jde přes `/api/game`, akce se volí parametrem `action`:

| Akce | Metoda | Co dělá |
|---|---|---|
| `get_current_word` | GET | vrátí dnešní slovo |
| `get_leaderboard` | GET | top 10 pro dnešní slovo |
| `get_archive` | GET | archiv posledních 30 dní |
| `health_check` | GET | stav API a databáze |
| `submit_result` | POST | uloží výsledek (`word`, `moves`, `time`, `player_name`) |
| `admin_get_stats` | POST | statistiky (`admin_password`) |
| `admin_set_word` | POST | nastaví nové slovo (`admin_password`, `word`) |

Jedna IP adresa může za den odeslat nejvýš 10 výsledků.
