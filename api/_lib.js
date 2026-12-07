// Shared helpers for the Samuel Flot engagement API (Upstash Redis via REST).
// Environment variables (Vercel -> project "artefato" -> Settings -> Environment
// Variables, scope Production):
//   UPSTASH_REDIS_REST_URL    e.g. https://xxxx.upstash.io
//   UPSTASH_REDIS_REST_TOKEN  Upstash REST token (NOT the Redis password)
// Base counters used when the keys do not exist yet in Redis.
const BASE = { likes: 78, dislikes: 3, views: 560 };

const URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/$/, '');
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const CONFIGURED = Boolean(URL && TOKEN);

function redis(path, options) {
  return fetch(URL + path, {
    method: (options && options.method) || 'GET',
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      'Content-Type': 'application/json',
    },
    body: options && options.body ? JSON.stringify(options.body) : undefined,
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error('Upstash error: ' + (data.error || res.status));
      err.status = res.status;
      throw err;
    }
    return data;
  });
}

function toNum(v, fallback) {
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? fallback : n;
}

// Create the three counters with the base values, but only if missing (NX).
async function ensureSeeded() {
  await Promise.all([
    redis('/set/likes/' + BASE.likes + '/NX'),
    redis('/set/dislikes/' + BASE.dislikes + '/NX'),
    redis('/set/views/' + BASE.views + '/NX'),
  ]);
}

async function getStats() {
  if (!CONFIGURED) return { likes: BASE.likes, dislikes: BASE.dislikes, views: BASE.views, backend: false };
  await ensureSeeded();
  const data = await redis('/mget/likes/dislikes/views');
  const values = data.result || [];
  return {
    likes: toNum(values[0], BASE.likes),
    dislikes: toNum(values[1], BASE.dislikes),
    views: toNum(values[2], BASE.views),
    backend: true,
  };
}

function sendJson(res, status, obj) {
  res.status(status);
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); }
    });
  });
}

function cleanVoterId(v) {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, 128);
}

// Abuse guard: block an IP for hours when it hammers the API.
// Normal visitors make ~3 calls per visit, so 100 calls in 10 minutes
// is far above any human. A blocked IP gets 429 until the block expires.
const BLOCK_TTL_S = 7200; // 2 hours
const RATE_WINDOW_S = 600; // 10 minutes
const RATE_MAX = 100;

function getClientIp(req) {
  const xff = (req.headers && req.headers['x-forwarded-for']) || '';
  const first = String(xff).split(',')[0].trim();
  if (first) return first;
  return (req.headers && req.headers['x-real-ip']) || 'unknown';
}

async function checkAbuse(req) {
  if (!CONFIGURED) return { blocked: false };
  const ip = getClientIp(req);
  if (!ip || ip === 'unknown') return { blocked: false };
  const blockKey = 'block:' + ip;
  const blocked = await redis('/get/' + encodeURIComponent(blockKey));
  if (blocked.result) return { blocked: true };
  const key = 'rate:' + ip;
  const count = await redis('/incr/' + encodeURIComponent(key));
  const n = parseInt(count.result, 10);
  if (n === 1) await redis('/expire/' + encodeURIComponent(key) + '/' + RATE_WINDOW_S);
  if (n > RATE_MAX) {
    await redis('/set/' + encodeURIComponent(blockKey) + '/1/EX/' + BLOCK_TTL_S);
    return { blocked: true };
  }
  return { blocked: false };
}

module.exports = { BASE, CONFIGURED, redis, ensureSeeded, getStats, sendJson, readBody, cleanVoterId, checkAbuse };
