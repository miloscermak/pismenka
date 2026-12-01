# Písmenka – Word Sliding Puzzle

## Co to je
Denní slovní hra typu "osmička" (sliding puzzle 3x3) s českými 8-písmennými slovy. Všichni hráči řeší každý den stejné slovo. Výsledky se zapisují do žebříčku.

## Tech stack
- **Frontend:** Vanilla HTML + CSS + JS (vše v `public/index.html`, 1 soubor)
- **Backend:** Netlify Function `netlify/functions/game.mjs` → logika v `lib/game.js`
- **Databáze:** Upstash Redis (REST API), s fallbackem na in-memory storage
- **Deploy:** Netlify, automaticky po pushi do větve `main` na GitHubu

## Struktura projektu
```
netlify.toml        # Netlify konfigurace (publish = public, funkce, hlavičky)
package.json        # "type": "module", závislost @upstash/redis
README.md           # Popis projektu (záměrně mimo public/, aby nebyl veřejně na webu)
SETUP_DATABASE.md   # Návod na založení Upstash Redis
public/             # Vše tady je veřejně dostupné na webu
  index.html        # Hlavní hra (UI + game logic)
  admin.html        # Admin panel (statistiky, nastavení slova)
lib/
  game.js           # Herní logika API – nezávislá na hostingu
  db.js             # Databázová vrstva (Redis / in-memory fallback)
netlify/functions/
  game.mjs          # Tenký adaptér: Request → lib/game.js → Response, cesta /api/game
```

## API (`/api/game`, parametr `action`)
- `GET start_game&player=<id>` – soutěžní hra hráče (stejná po celý den, `resumed`, `elapsed`, `submitted`)
- `GET start_game&practice=1` – trénink: náhodné zamíchání, bez lístku, nic se neukládá
- `POST finish_game` – `token` + `moves` (pozice 0–8) → server přehraje tahy, změří čas, vrátí podepsaný výsledek
- `POST submit_result` – `result_token` + `player_name` → uloží do žebříčku
- `GET get_leaderboard` – top 10 pro dnešní slovo (jeden výsledek = jeden hráč)
- `GET health_check` – stav API a databáze
- `POST admin_get_stats`, `POST admin_set_word` – vyžadují `admin_password`

## Herní mechanika
- Slovník 50 českých 8-písmenných slov (hardcoded v `lib/game.js`), v žádném se neopakuje písmeno – se dvěma stejnými písmeny šlo puzzle někdy dokončit jen jejich prohozením, což hráč nepozná. Admin slovo s opakovaným písmenem odmítne.
- Den se počítá podle času Europe/Prague
- Pořadí slov je zamíchané tajným klíčem (HMAC), každé slovo jednou za 50 dní
- Slovo nastavené adminem platí do půlnoci; aktuální slovo je v Redisu (`current_game`)
- Jedno zamíchání na den pro všechny (deterministicky z data + slova + tajného klíče)
- Jedna soutěžní hra na hráče a den; hráč = náhodné ID v localStorage (`pismenka_player_id`)
- Po obnovení stránky hra pokračuje: server vrátí tutéž hru, tahy si pamatuje prohlížeč (`pismenka_ranked_game`), čas běží od prvního startu
- Písmena se ukážou až po kliknutí na Začít (aby si je nikdo neprohlédl před startem času)
- Po dohrání trénink s náhodným zamícháním, mimo žebříček
- Míchá server (vždy řešitelný stav), klient jen hraje a zapisuje tahy
- Výsledek nejde podvrhnout: lístky jsou podepsané, tahy se přehrávají, čas měří server
- Žebříček: řazení podle tahů, pak podle času
- Anti-spam: max 30 uložených výsledků na IP za den
- Jména hráčů se do HTML vkládají přes `escapeHtml()` – nikdy přímo

## Redis klíče
- `current_game` – `{ word, date, custom? }`
- `player_game:DATE:ID` – soutěžní hra hráče `{ token }`, TTL 2 dny
- `stats:started:DATE` – počet začatých soutěžních her, TTL 45 dní
- `results:YYYY-MM-DD` – seznam výsledků dne (RPUSH), TTL 45 dní
- `used_game:<id>` – ochrana proti dvojímu uložení, TTL 2 dny
- `submits:DATE:IP` – počítadlo pro anti-spam, TTL 2 dny
- `stats:total_games` – celkový počet uložených her

## Env proměnné
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` – Redis; token je zároveň tajný klíč pro podpisy
- `ADMIN_PASSWORD` – heslo do adminu; **bez něj je admin vypnutý**, žádné výchozí heslo
- `GAME_SECRET` – volitelný vlastní klíč pro podpisy (jinak Upstash token)

Pozor: změna Upstash tokenu nebo `GAME_SECRET` změní pořadí budoucích slov a zneplatní rozehrané hry.

## Lokální vývoj
```bash
npm install
npm run dev   # netlify dev → http://localhost:8888
```

## Poznámky
- Frontend je celý v jednom HTML souboru (inline CSS + JS)
- Admin panel: `/admin.html` (z hry na něj záměrně nevede odkaz)
- Herní UI tyká
