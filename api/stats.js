// GET /api/stats -> { likes, dislikes, views, backend: true|false }
// When the Upstash env vars are missing, returns the base values with
// backend:false (the frontend then keeps its localStorage behaviour).
const { getStats, sendJson, BASE, checkAbuse } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' });
  try {
    const abuse = await checkAbuse(req);
    if (abuse.blocked) return sendJson(res, 429, { error: 'rate_limited', retry_after_seconds: 7200 });
    const stats = await getStats();
    return sendJson(res, 200, stats);
  } catch (e) {
    return sendJson(res, 200, { likes: BASE.likes, dislikes: BASE.dislikes, views: BASE.views, backend: false });
  }
};
