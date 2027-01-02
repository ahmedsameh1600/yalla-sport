// yalla-news — refreshes يلا سبورت's news on a cron into the KV namespace that
// already backs the site (yalla-sport-stats), under the key "news".
// The builder is shared with the site's /api/news function: functions/api/news.js.
import { buildNewsDetailed } from '../functions/api/news.js';

const KEY = 'news';

async function refresh(env) {
  const built = await buildNewsDetailed();
  const body = { generatedAt: new Date().toISOString(), count: built.items.length, caps: built.caps, sources: built.sources, items: built.items };
  await env.NEWS.put(KEY, JSON.stringify(body));
  return body;
}

function json(body, status) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: status || 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60',
      'access-control-allow-origin': '*'
    }
  });
}

export default {
  async scheduled(event, env, ctx) {
    const body = await refresh(env);
    console.log('yalla-news refreshed', body.count, 'items');
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.searchParams.get('refresh') === '1') {
      const body = await refresh(env);
      return json({ refreshed: true, generatedAt: body.generatedAt, count: body.count });
    }
    const cached = await env.NEWS.get(KEY);
    if (!cached) {
      const body = await refresh(env);
      return json({ generatedAt: body.generatedAt, count: body.count, caps: body.caps, sources: body.sources, items: body.items, cold: true });
    }
    return json(cached);
  }
};
