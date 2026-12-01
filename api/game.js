// DOČASNÝ adaptér pro Vercel. Drží hru na staré adrese, dokud doména nepřejde na Netlify.
// Po přepnutí DNS smazat spolu se složkou api/ a souborem vercel.json.
import { handleApiRequest } from '../lib/game.js';

export default async function handler(req, res) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = forwarded ? String(forwarded).split(',')[0].trim() : req.socket?.remoteAddress;

  const result = await handleApiRequest({
    method: req.method,
    query: req.query || {},
    body: req.body,
    ip
  });

  res.setHeader('Cache-Control', 'no-store');
  res.status(result.status).json(result.body);
}
