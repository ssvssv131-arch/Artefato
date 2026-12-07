// POST /api/view  body: { voterId: string }
// Counts +1 view per voter per hour (server-side guard). The frontend also
// only calls once per session via sessionStorage.
// Response: { likes, dislikes, views, backend: true }
const { CONFIGURED, BASE, redis, ensureSeeded, getStats, sendJson, readBody, cleanVoterId, checkAbuse } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  if (!CONFIGURED) {
    return sendJson(res, 503, { likes: BASE.likes, dislikes: BASE.dislikes, views: BASE.views, backend: false, error: 'backend_not_configured' });
  }
  const body = await readBody(req);
  const voterId = cleanVoterId(body.voterId);
  if (!voterId) return sendJson(res, 400, { error: 'missing_voterId' });

  try {
    const abuse = await checkAbuse(req);
    if (abuse.blocked) return sendJson(res, 429, { error: 'rate_limited', retry_after_seconds: 7200 });
    await ensureSeeded();
    const seenKey = 'viewed:' + voterId;
    const seen = await redis('/get/' + encodeURIComponent(seenKey));
    if (!seen.result) {
      await redis('/pipeline', { method: 'POST', body: [
        ['SET', seenKey, '1', 'EX', '3600'],
        ['INCR', 'views'],
      ]});
    }
    const stats = await getStats();
    return sendJson(res, 200, { likes: stats.likes, dislikes: stats.dislikes, views: stats.views, backend: true });
  } catch (e) {
    return sendJson(res, 500, { likes: BASE.likes, dislikes: BASE.dislikes, views: BASE.views, backend: false, error: 'upstash_error' });
  }
};
