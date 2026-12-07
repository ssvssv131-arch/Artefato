// POST /api/vote  body: { voterId: string, vote: "like" | "dislike" | null }
// Like and dislike are mutually exclusive; the same voterId never counts twice.
// vote === null (or anything else) removes the current vote.
// Response: { likes, dislikes, views, vote, backend: true }
const { CONFIGURED, BASE, redis, ensureSeeded, getStats, sendJson, readBody, cleanVoterId, checkAbuse } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  if (!CONFIGURED) {
    return sendJson(res, 503, { likes: BASE.likes, dislikes: BASE.dislikes, views: BASE.views, backend: false, error: 'backend_not_configured' });
  }
  const body = await readBody(req);
  const voterId = cleanVoterId(body.voterId);
  const vote = body.vote === 'like' || body.vote === 'dislike' ? body.vote : null;
  if (!voterId) return sendJson(res, 400, { error: 'missing_voterId' });

  try {
    const abuse = await checkAbuse(req);
    if (abuse.blocked) return sendJson(res, 429, { error: 'rate_limited', retry_after_seconds: 7200 });
    await ensureSeeded();
    const key = 'vote:' + voterId;
    const prevData = await redis('/get/' + encodeURIComponent(key));
    const prev = prevData.result === 'like' || prevData.result === 'dislike' ? prevData.result : null;
    if (prev === vote) {
      const stats = await getStats();
      return sendJson(res, 200, { likes: stats.likes, dislikes: stats.dislikes, views: stats.views, vote: prev, backend: true });
    }
    const commands = [];
    if (prev === 'like') commands.push(['DECR', 'likes']);
    if (prev === 'dislike') commands.push(['DECR', 'dislikes']);
    if (vote === 'like') commands.push(['INCR', 'likes']);
    if (vote === 'dislike') commands.push(['INCR', 'dislikes']);
    if (vote) commands.push(['SET', key, vote]);
    else commands.push(['DEL', key]);
    // One pipeline round-trip for the counter changes + vote record.
    // (Not a transaction: a tiny race window is acceptable at this scale.)
    await redis('/pipeline', { method: 'POST', body: commands });
    const stats = await getStats();
    return sendJson(res, 200, { likes: stats.likes, dislikes: stats.dislikes, views: stats.views, vote, backend: true });
  } catch (e) {
    return sendJson(res, 500, { likes: BASE.likes, dislikes: BASE.dislikes, views: BASE.views, backend: false, error: 'upstash_error' });
  }
};
