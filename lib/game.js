// Herní logika API – nezávislá na hostingu.
// Netlify funkce (netlify/functions/game.mjs) je jen tenký adaptér, který volá handleApiRequest().
//
// Pravidla: jedno slovo a jedno zamíchání na den, stejné pro všechny.
// Každý hráč (náhodné ID z prohlížeče) má jednu soutěžní hru denně; když stránku
// zavře a vrátí se, pokračuje stejná hra a čas mezitím běží. Pak může trénovat
// s náhodným zamícháním mimo žebříček.
//
// Průběh soutěžní hry:
//   1. start_game      server vrátí dnešní zamíchání a podepsaný "lístek" hry hráče
//   2. finish_game     klient pošle lístek + seznam tahů; server tahy přehraje,
//                      ověří, že vedou ke složenému slovu, a sám změří čas
//   3. submit_result   klient pošle podepsaný výsledek + jméno, server ho uloží
//
// Díky podpisu nejde výsledek vymyslet: tahy musí opravdu složit puzzle,
// které vydal server, a čas měří server.

import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { GameDB } from './db.js';

// Jen slova, ve kterých se žádné písmeno neopakuje. Se dvěma stejnými písmeny
// šlo puzzle někdy dokončit jen tak, že si prohodí místa, a to hráč nemá jak poznat.
// A a Á (I a Í, E a Ě…) jsou různá písmena, rozdíl je na dlaždici vidět.
const WORDS = [
  "UČITELKA", "KRÁLOVNA", "SLUNÍČKO", "KYSELINA", "PLAMEŇÁK", "HOLUBICE", "JEŠTĚRKA", "POJISTKA",
  "ČLENSTVÍ", "KOMUNITA", "SOFTWARE", "NÁSTUPCE", "JEDNOTKA", "SVĚTÝLKO", "VYHLÁŠKA", "PAMĚTNÍK",
  "LISTOPAD", "PROSINEC", "HOUSENKA", "LIMONÁDA", "ŠÍLENOST", "PŘEDLOHA", "SKAUTING", "SNĚHULÁK",
  "KALENDÁŘ", "RUKAVICE", "BRUSLENÍ", "LYŽOVÁNÍ", "DINOSAUR", "ZVÍŘÁTKO", "PRAVÍTKO", "PASTELKY",
  "ZÁPISNÍK", "SLABIKÁŘ", "JEDNIČKA", "PÍSNIČKA", "MUZIKANT", "CYKLISTA", "ZÁVODNÍK", "ŠVIHADLO",
  "POMERANČ", "JABLÍČKO", "LEDNIČKA", "KOUPELNA", "POSTÝLKA", "PRSTÝNEK", "DORTÍČEK", "RYBNÍČEK",
  "MUŠLIČKA", "VYHLÍDKA"
];

const COUNTDOWN_MS = 3500;     // odpočítávání 3–2–1–START na klientovi
const MAX_MOVES = 1000;
const MAX_SUBMITS_PER_IP = 30; // za den; víc kvůli školám a firmám za jednou IP
const MAX_NAME_LENGTH = 20;

// Bez nastaveného ADMIN_PASSWORD je admin vypnutý – žádné výchozí heslo
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

// Tajný klíč pro podpisy her a pořadí slov. Upstash token je dlouhý náhodný řetězec,
// který už v produkci existuje, takže není potřeba další proměnná. Bez Redisu
// (lokální vývoj) se vygeneruje náhodný klíč pro tento běh.
const SECRET = process.env.GAME_SECRET
  || process.env.UPSTASH_REDIS_REST_TOKEN
  || randomBytes(32).toString('hex');
const SIGNING_KEY = createHash('sha256').update(`pismenka-signing:${SECRET}`).digest();

// ---------- Datum a slovo dne ----------

// Den podle českého času; formát en-CA je YYYY-MM-DD
function getTodayDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());
}

// Pořadí slov je zamíchané tajným klíčem, takže z veřejného kódu nejde
// odhadnout, jaké slovo přijde zítra. Každé slovo se objeví jednou za 50 dní.
const WORD_ORDER = [...WORDS].sort((a, b) =>
  hmac(`word:${a}`).localeCompare(hmac(`word:${b}`))
);

function getDailyWord(date) {
  const dayNumber = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  return WORD_ORDER[dayNumber % WORD_ORDER.length];
}

// Slovo nastavené adminem má přednost, jinak se použije slovo dne.
// Uloží se do Redisu, aby všechny instance funkce hrály stejné slovo.
async function getTodaysWord(today) {
  const currentGame = await GameDB.getCurrentGame();
  if (currentGame && currentGame.date === today) {
    return { word: currentGame.word, custom: Boolean(currentGame.custom) };
  }

  const word = getDailyWord(today);
  await GameDB.setCurrentGame({ word, date: today, created_at: new Date().toISOString() });
  return { word, custom: false };
}

// ---------- Podepsané lístky ----------

function hmac(text) {
  return createHmac('sha256', SIGNING_KEY).update(text).digest('base64url');
}

function sign(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${data}.${hmac(data)}`;
}

// Vrátí obsah lístku, nebo null, pokud je podvržený či poškozený
function verify(token, expectedType) {
  if (typeof token !== 'string') return null;
  const [data, signature] = token.split('.');
  if (!data || !signature || !safeEqual(signature, hmac(data))) return null;

  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
    return payload.type === expectedType ? payload : null;
  } catch {
    return null;
  }
}

// Porovnání v konstantním čase (útočník nepozná z rychlosti odpovědi, kolik znaků trefil)
function safeEqual(a, b) {
  const hashA = createHash('sha256').update(String(a)).digest();
  const hashB = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(hashA, hashB);
}

// ---------- Puzzle ----------

function goalTiles(word) {
  return [...word, ''];
}

function sameTiles(a, b) {
  return a.length === b.length && a.every((tile, i) => tile === b[i]);
}

// Opakovatelná "náhoda": stejný text dá vždy stejnou posloupnost čísel 0…max-1.
// Díky tajnému klíči ji ale nejde dopředu spočítat.
function seededRandom(seedText) {
  let counter = 0;
  const pool = [];
  return (max) => {
    if (pool.length === 0) {
      const bytes = createHmac('sha256', SIGNING_KEY).update(`${seedText}:${counter++}`).digest();
      for (let i = 0; i < bytes.length; i += 4) pool.push(bytes.readUInt32BE(i));
    }
    return pool.shift() % max;
  };
}

// Dnešní zamíchání – stejné pro všechny hráče (a jiné, když admin změní slovo)
function dailyTiles(date, word) {
  return shuffleTiles(word, seededRandom(`scramble:${date}:${word}`));
}

// Zamíchá písmena tak, aby šla složit. Na mřížce 3×3 je pozice řešitelná,
// právě když je počet inverzí dlaždic sudý – lichý stav opravíme prohozením dvou dlaždic.
function shuffleTiles(word, random = randomInt) {
  const goal = goalTiles(word);
  const BLANK = 8;

  while (true) {
    const order = [...Array(9).keys()];
    for (let i = order.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }

    const tiles = order.filter(n => n !== BLANK);
    let inversions = 0;
    for (let i = 0; i < tiles.length; i++) {
      for (let j = i + 1; j < tiles.length; j++) {
        if (tiles[i] > tiles[j]) inversions++;
      }
    }

    if (inversions % 2 === 1) {
      const first = order.findIndex(n => n !== BLANK);
      const second = order.findIndex((n, i) => n !== BLANK && i > first);
      [order[first], order[second]] = [order[second], order[first]];
    }

    const state = order.map(n => goal[n]);
    if (!sameTiles(state, goal)) return state;
  }
}

// Přehraje tahy (pozice 0–8 dlaždice posunuté do mezery) a ověří, že skončí složeným slovem
function movesSolvePuzzle(tiles, moves, word) {
  if (!Array.isArray(moves) || moves.length === 0 || moves.length > MAX_MOVES) return false;

  const state = [...tiles];
  let empty = state.indexOf('');

  for (const position of moves) {
    if (!Number.isInteger(position) || position < 0 || position > 8) return false;
    const rowDiff = Math.abs(Math.floor(position / 3) - Math.floor(empty / 3));
    const colDiff = Math.abs((position % 3) - (empty % 3));
    if (rowDiff + colDiff !== 1) return false;

    state[empty] = state[position];
    state[position] = '';
    empty = position;
  }

  return sameTiles(state, goalTiles(word));
}

// ---------- Akce API ----------

function reply(status, body) {
  return { status, body };
}

function compareResults(a, b) {
  if (a.moves !== b.moves) return a.moves - b.moves;
  return a.time - b.time;
}

function isAdmin(body) {
  return ADMIN_PASSWORD !== '' && safeEqual(body?.admin_password ?? '', ADMIN_PASSWORD);
}

async function startGame(params, today) {
  const { word } = await getTodaysWord(today);

  // Trénink: náhodné zamíchání, bez lístku – do žebříčku se nepočítá
  if (params.practice) {
    return reply(200, { success: true, practice: true, word, date: today, tiles: shuffleTiles(word) });
  }

  const player = String(params.player ?? '');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(player)) {
    return reply(400, { error: 'Chybí identifikace hráče. Načti stránku znovu.' });
  }

  // Jedna soutěžní hra na hráče a den. Opakované otevření vrátí tutéž hru,
  // včetně původního času startu. Novou dostane hráč jen po změně slova adminem.
  let token = await GameDB.getPlayerGame(today, player);
  let game = verify(token, 'game');
  let resumed = Boolean(game && game.date === today && game.word === word);

  if (!resumed) {
    token = sign({ type: 'game', id: randomUUID(), date: today, word, tiles: dailyTiles(today, word), issued: Date.now() });
    token = await GameDB.savePlayerGame(today, player, token, { replace: Boolean(game) });
    game = verify(token, 'game');
    resumed = Date.now() - game.issued > 1000; // souběžný požadavek mohl hru založit o chvilku dřív
  }

  return reply(200, {
    success: true,
    word,
    date: today,
    tiles: game.tiles,
    token,
    game_id: game.id,
    resumed,
    elapsed: Math.max(0, Math.floor((Date.now() - game.issued - COUNTDOWN_MS) / 1000)),
    submitted: await GameDB.isGameUsed(game.id)
  });
}

async function finishGame(body, today) {
  const game = verify(body.token, 'game');
  if (!game) {
    return reply(400, { error: 'Neplatná hra. Načti stránku znovu.' });
  }
  if (game.date !== today) {
    return reply(400, { error: 'Mezitím začal nový den. Zahraj si dnešní slovo.' });
  }

  const { word } = await getTodaysWord(today);
  if (game.word !== word) {
    return reply(400, { error: 'Slovo se mezitím změnilo. Zahraj si nové.' });
  }

  if (!movesSolvePuzzle(game.tiles, body.moves, game.word)) {
    return reply(400, { error: 'Tahy nevedou ke složenému slovu.' });
  }

  // Čas měří server: od vydání hry minus odpočítávání
  const time = Math.max(1, Math.floor((Date.now() - game.issued - COUNTDOWN_MS) / 1000));
  const moves = body.moves.length;
  const resultToken = sign({ type: 'result', id: game.id, date: game.date, word: game.word, moves, time });

  return reply(200, { success: true, moves, time, result_token: resultToken });
}

async function submitResult(body, today, ip) {
  const result = verify(body.result_token, 'result');
  if (!result) {
    return reply(400, { error: 'Neplatný výsledek.' });
  }
  if (result.date !== today) {
    return reply(400, { error: 'Mezitím začal nový den, výsledek už nejde uložit.' });
  }

  // Jedna hra = jeden záznam (dvojklik, opakované odeslání)
  if (!(await GameDB.claimGame(result.id))) {
    return reply(200, { success: true, message: 'Výsledek již uložen', deduplicated: true });
  }

  if ((await GameDB.countSubmit(today, ip)) > MAX_SUBMITS_PER_IP) {
    return reply(429, { error: 'Příliš mnoho výsledků z této sítě za dnešek.' });
  }

  const playerName = String(body.player_name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH) || 'Anonym';

  await GameDB.addResult({
    id: result.id,
    word: result.word,
    moves: result.moves,
    time: result.time,
    player_name: playerName,
    date: result.date,
    ip_address: ip,
    created_at: new Date().toISOString()
  });

  return reply(200, { success: true, message: 'Výsledek uložen' });
}

// Výsledky pro dnešní slovo. Každý hráč má jen jednu soutěžní hru a ta jde uložit
// jen jednou, takže jeden výsledek = jeden hráč.
async function getTodaysResults(today) {
  const [{ word, custom }, allResults] = await Promise.all([
    getTodaysWord(today),
    GameDB.getResultsForDate(today)
  ]);

  // Po změně slova adminem se počítají jen výsledky pro nové slovo
  return { word, custom, results: allResults.filter(r => r.word === word) };
}

async function getLeaderboard(today) {
  const { results } = await getTodaysResults(today);

  const leaderboard = results
    .sort(compareResults)
    .slice(0, 10)
    .map((result, index) => ({
      rank: index + 1,
      player_name: result.player_name,
      moves: result.moves,
      time: result.time
    }));

  return reply(200, { success: true, date: today, leaderboard, total_players: results.length });
}

async function adminGetStats(body, today) {
  if (!isAdmin(body)) {
    return reply(401, { error: ADMIN_PASSWORD ? 'Neplatné admin heslo' : 'Admin není nastavený (chybí ADMIN_PASSWORD)' });
  }

  const [{ word, custom, results }, startedToday, totalGames] = await Promise.all([
    getTodaysResults(today),
    GameDB.getStartedCount(today),
    GameDB.getTotalGames()
  ]);

  return reply(200, {
    success: true,
    date: today,
    word,
    word_is_custom: custom,
    today_started: startedToday,
    today_results: results.length,
    total_games: totalGames,
    using_redis: GameDB.usingRedis
  });
}

async function adminSetWord(body, today) {
  if (!isAdmin(body)) {
    return reply(401, { error: ADMIN_PASSWORD ? 'Neplatné admin heslo' : 'Admin není nastavený (chybí ADMIN_PASSWORD)' });
  }

  const newWord = String(body.word ?? '').trim().toUpperCase();

  if ([...newWord].length !== 8) {
    return reply(400, { error: 'Slovo musí mít přesně 8 písmen' });
  }
  if (!/^[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]+$/.test(newWord)) {
    return reply(400, { error: 'Slovo může obsahovat pouze písmena' });
  }
  if (new Set(newWord).size !== 8) {
    return reply(400, { error: 'Žádné písmeno se nesmí opakovat' });
  }

  await GameDB.setCurrentGame({ word: newWord, date: today, custom: true, created_at: new Date().toISOString() });

  return reply(200, { success: true, word: newWord, message: `Nové slovo nastaveno: ${newWord}. Platí do půlnoci.` });
}

async function healthCheck() {
  return reply(200, {
    status: 'OK',
    version: '3.0.0',
    date: getTodayDate(),
    database: await GameDB.healthCheck(),
    admin_configured: ADMIN_PASSWORD !== ''
  });
}

// ---------- Vstupní bod ----------

export async function handleApiRequest({ method, query, body, ip }) {
  const params = (method === 'GET' ? query : body) || {};
  const today = getTodayDate();

  try {
    switch (params.action) {
      case 'start_game':      return await startGame(params, today);
      case 'finish_game':     return await finishGame(params, today);
      case 'submit_result':   return await submitResult(params, today, ip || 'unknown');
      case 'get_leaderboard': return await getLeaderboard(today);
      case 'health_check':    return await healthCheck();
      case 'admin_get_stats': return await adminGetStats(params, today);
      case 'admin_set_word':  return await adminSetWord(params, today);
      default:                return reply(400, { error: 'Neznámá akce' });
    }
  } catch (error) {
    console.error('API Error:', error);
    return reply(500, { error: 'Interní chyba serveru' });
  }
}
