// Netlify Function pro /api/game – jen převede požadavek a předá ho herní logice v lib/
import { handleApiRequest } from '../../lib/game.js';

export default async (request, context) => {
  const url = new URL(request.url);

  let body;
  if (request.method === 'POST') {
    try {
      body = await request.json();
    } catch {
      body = undefined; // prázdné nebo poškozené tělo → "Neznámá akce"
    }
  }

  const result = await handleApiRequest({
    method: request.method,
    query: Object.fromEntries(url.searchParams),
    body,
    ip: context.ip
  });

  return Response.json(result.body, {
    status: result.status,
    headers: { 'Cache-Control': 'no-store' }
  });
};

export const config = { path: '/api/game' };
