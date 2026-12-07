// GET /api/stats -> { likes, dislikes, views, backend: true|false }
// When the Upstash env vars are missing, returns the base values with
// backend:false (the frontend then keeps its localStorage behaviour).
// TEMPORARY DIAGNOSTIC: the catch also returns whether the backend is
// configured and the Upstash error message (no secret values).
const { getStats, sendJson, BASE, CONFIGURED } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' });
  try {
    const stats = await getStats();
    return sendJson(res, 200, stats);
  } catch (e) {
    return sendJson(res, 200, { likes: BASE.likes, dislikes: BASE.dislikes, views: BASE.views, backend: false, diag: { configured: CONFIGURED, error: (e && e.message) || 'unknown' } });
  }
};
