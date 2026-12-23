/**
 * PIYAS ENTERPRISE ERP — Multi-User Cloudflare Worker + KV Backend
 *
 * Anyone can sign up and log in with their own Gmail/Email + Password.
 * Each user's ERP data is stored separately under their own account (`db:<email>`).
 *
 * Setup steps:
 * 1. Go to https://dash.cloudflare.com -> Storage & Databases -> KV
 * 2. Create a KV Namespace named: PIYAS_ERP_KV
 * 3. Go to Workers & Pages -> Create Worker -> paste this code -> Deploy
 * 4. Go to Worker Settings -> Bindings -> Add KV Namespace Binding:
 *    - Variable name: ERP_KV
 *    - KV namespace: PIYAS_ERP_KV
 * 5. Copy your Worker URL (e.g. https://piyas-erp-sync.<you>.workers.dev)
 *    and paste it into the ERP app -> Login screen -> Cloud server settings
 *    (or inside Settings & Backup -> Cloud sync URL).
 *
 * Endpoints:
 *   POST /api/signup  { name, email, password } -> { ok, token, user }
 *   POST /api/login   { email, password }       -> { ok, token, user }
 *   POST /api/logout  (Bearer token)            -> { ok }
 *   GET  /api/data    (Bearer token)            -> { upd, data }
 *   POST /api/data    (Bearer token) { upd, data } -> { ok, upd }
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function randomHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function getSession(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  const raw = await env.ERP_KV.get('session:' + token);
  if (!raw) return null;
  try {
    return { token, ...JSON.parse(raw) };
  } catch (_) {
    return null;
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (!env.ERP_KV) {
      return json({ ok: false, error: 'KV binding ERP_KV is not configured.' }, 500);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      // SIGN UP
      if (path === '/api/signup' && request.method === 'POST') {
        const body = await request.json();
        const name = String(body.name || '').trim();
        const email = normalizeEmail(body.email);
        const password = String(body.password || '');

        if (!name) return json({ ok: false, error: 'Name is required.' }, 400);
        if (!isValidEmail(email)) return json({ ok: false, error: 'Enter a valid email.' }, 400);
        if (password.length < 6) return json({ ok: false, error: 'Password must be at least 6 characters.' }, 400);

        const userKey = 'user:' + email;
        const exists = await env.ERP_KV.get(userKey);
        if (exists) {
          return json({ ok: false, error: 'An account with this email already exists.' }, 409);
        }

        const salt = randomHex(16);
        const hash = await sha256Hex(salt + ':' + password);
        const user = { name, email, salt, hash, createdAt: Date.now() };
        await env.ERP_KV.put(userKey, JSON.stringify(user));

        const token = randomHex(32);
        await env.ERP_KV.put(
          'session:' + token,
          JSON.stringify({ email, name, createdAt: Date.now() }),
          { expirationTtl: 60 * 60 * 24 * 90 }
        );

        return json({ ok: true, token, user: { name, email } }, 201);
      }

      // LOGIN
      if (path === '/api/login' && request.method === 'POST') {
        const body = await request.json();
        const email = normalizeEmail(body.email);
        const password = String(body.password || '');

        if (!isValidEmail(email) || !password) {
          return json({ ok: false, error: 'Email and password are required.' }, 400);
        }

        const raw = await env.ERP_KV.get('user:' + email);
        if (!raw) return json({ ok: false, error: 'Incorrect email or password.' }, 401);

        const user = JSON.parse(raw);
        const hash = await sha256Hex(user.salt + ':' + password);
        if (hash !== user.hash) {
          return json({ ok: false, error: 'Incorrect email or password.' }, 401);
        }

        const token = randomHex(32);
        await env.ERP_KV.put(
          'session:' + token,
          JSON.stringify({ email: user.email, name: user.name, createdAt: Date.now() }),
          { expirationTtl: 60 * 60 * 24 * 90 }
        );

        return json({ ok: true, token, user: { name: user.name, email: user.email } });
      }

      // LOGOUT
      if (path === '/api/logout' && request.method === 'POST') {
        const session = await getSession(request, env);
        if (session) {
          await env.ERP_KV.delete('session:' + session.token);
        }
        return json({ ok: true });
      }

      // PER-USER DATA
      if (path === '/api/data') {
        const session = await getSession(request, env);
        if (!session) return json({ ok: false, error: 'Unauthorized. Please log in.' }, 401);

        const dataKey = 'db:' + session.email;

        if (request.method === 'GET') {
          const stored = await env.ERP_KV.get(dataKey);
          return stored ? json(JSON.parse(stored)) : json({ upd: 0, data: null });
        }

        if (request.method === 'POST') {
          const body = await request.json();
          if (!body || typeof body !== 'object' || !body.data) {
            return json({ ok: false, error: 'Invalid payload. Expected { upd, data }.' }, 400);
          }

          const incomingUpd = Number(body.upd) || Date.now();
          const existingRaw = await env.ERP_KV.get(dataKey);
          if (existingRaw) {
            try {
              const existing = JSON.parse(existingRaw);
              if ((Number(existing.upd) || 0) > incomingUpd) {
                return json({ ok: true, skipped: true, upd: existing.upd });
              }
            } catch (_) {}
          }

          await env.ERP_KV.put(dataKey, JSON.stringify({ upd: incomingUpd, data: body.data }));
          return json({ ok: true, upd: incomingUpd });
        }
      }

      return json({ ok: false, error: 'Not found' }, 404);
    } catch (err) {
      return json({ ok: false, error: 'Server error' }, 500);
    }
  }
};
