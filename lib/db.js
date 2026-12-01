// Databázová vrstva: Upstash Redis, bez přístupových údajů záložně paměť.
//
// Klíče v Redisu:
//   current_game        slovo nastavené adminem { word, date, created_at }
//   results:YYYY-MM-DD  seznam výsledků daného dne (po 45 dnech se sám smaže)
//   used_game:<id>      značka, že výsledek této hry už je uložený (proti dvojímu odeslání)
//   submits:DATE:IP     počet odeslaných výsledků z jedné IP za den (anti-spam)
//   stats:total_games   počítadlo všech uložených her
//
// Každý den má vlastní seznam a výsledky se jen přidávají na konec (RPUSH),
// takže se dvě současná odeslání nemůžou navzájem přepsat.

import { Redis } from '@upstash/redis';

const DAY = 24 * 60 * 60;
const RESULTS_TTL = 45 * DAY;
const SHORT_TTL = 2 * DAY;

let redis = null;

if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN
  });
} else {
  console.log('⚠️ Chybí přístup k Redisu, data se ukládají jen do paměti (nepřežijí restart)');
}

// Záložní úložiště v paměti – stačí pro lokální vývoj
const memory = {
  currentGame: null,
  results: new Map(),
  usedGames: new Set(),
  submits: new Map(),
  totalGames: 0
};

// Redis operace s timeoutem; při chybě nebo bez Redisu se použije paměť
async function withFallback(redisOperation, memoryOperation, timeoutMs = 5000) {
  if (!redis) return memoryOperation();

  let timer;
  try {
    return await Promise.race([
      redisOperation(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Redis timeout')), timeoutMs);
      })
    ]);
  } catch (error) {
    console.error('Redis operation failed:', error.message);
    return memoryOperation();
  } finally {
    clearTimeout(timer);
  }
}

export const GameDB = {
  usingRedis: Boolean(redis),

  getCurrentGame() {
    return withFallback(
      () => redis.get('current_game'),
      () => memory.currentGame
    );
  },

  setCurrentGame(game) {
    memory.currentGame = game;
    return withFallback(
      () => redis.set('current_game', game),
      () => 'OK'
    );
  },

  async getResultsForDate(date) {
    const results = await withFallback(
      () => redis.lrange(`results:${date}`, 0, -1),
      () => memory.results.get(date) || []
    );
    return Array.isArray(results) ? results : [];
  },

  addResult(result) {
    const key = `results:${result.date}`;
    return withFallback(
      async () => {
        await redis.rpush(key, result);
        await redis.expire(key, RESULTS_TTL);
        await redis.incr('stats:total_games');
      },
      () => {
        if (!memory.results.has(result.date)) memory.results.set(result.date, []);
        memory.results.get(result.date).push(result);
        memory.totalGames++;
      }
    );
  },

  // Vrátí true jen poprvé – stejnou hru nejde uložit dvakrát
  async claimGame(gameId) {
    const response = await withFallback(
      () => redis.set(`used_game:${gameId}`, 1, { nx: true, ex: SHORT_TTL }),
      () => {
        if (memory.usedGames.has(gameId)) return null;
        memory.usedGames.add(gameId);
        return 'OK';
      }
    );
    return response === 'OK';
  },

  // Zvýší počet odeslání z dané IP za den a vrátí nový stav
  async countSubmit(date, ip) {
    const key = `submits:${date}:${ip}`;
    const count = await withFallback(
      async () => {
        const value = await redis.incr(key);
        if (value === 1) await redis.expire(key, SHORT_TTL);
        return value;
      },
      () => {
        const value = (memory.submits.get(key) || 0) + 1;
        memory.submits.set(key, value);
        return value;
      }
    );
    return Number(count) || 0;
  },

  async getTotalGames() {
    const total = await withFallback(
      () => redis.get('stats:total_games'),
      () => memory.totalGames
    );
    return Number(total) || 0;
  },

  async healthCheck() {
    if (!redis) return { database: 'Memory', connected: true };
    try {
      await redis.ping();
      return { database: 'Redis', connected: true };
    } catch (error) {
      return { database: 'Redis', connected: false, error: error.message };
    }
  }
};
