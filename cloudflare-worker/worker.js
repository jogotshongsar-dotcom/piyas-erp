/**
 * PIYAS ENTERPRISE ERP — Cloudflare Worker + KV Cloud Sync Backend
 *
 * Setup steps:
 * 1. Go to https://dash.cloudflare.com -> Storage & Databases -> KV
 * 2. Create a KV Namespace named: PIYAS_ERP_KV
 * 3. Go to Workers & Pages -> Create Worker -> paste this code -> Deploy
 * 4. Go to Worker Settings -> Variables & Secrets -> KV Namespace Bindings
 *    - Variable name: ERP_KV
 *    - KV namespace: PIYAS_ERP_KV
 * 5. Copy your Worker URL (e.g. https://piyas-erp-sync.<you>.workers.dev)
 *    and paste it into the ERP app -> Settings & Backup -> Cloud sync URL -> Sync now
 *
 * Compatible with the built-in sync format:
 *   GET  -> returns { upd: number, data: object } (or { upd: 0, data: null })
 *   POST -> accepts { upd: number, data: object }, saves when upd >= stored upd
 */

const DATA_KEY = 'piyas_erp_db';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (!env.ERP_KV) {
      return new Response(
        JSON.stringify({ error: 'KV binding ERP_KV is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    if (request.method === 'GET') {
      const stored = await env.ERP_KV.get(DATA_KEY);
      if (!stored) {
        return new Response(JSON.stringify({ upd: 0, data: null }), {
          status: 200,
          headers: CORS_HEADERS
        });
      }
      return new Response(stored, { status: 200, headers: CORS_HEADERS });
    }

    if (request.method === 'POST') {
      try {
        const body = await request.json();
        if (!body || typeof body !== 'object' || !body.data) {
          return new Response(
            JSON.stringify({ error: 'Invalid payload. Expected { upd, data }.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const incomingUpd = Number(body.upd) || Date.now();
        const existingRaw = await env.ERP_KV.get(DATA_KEY);
        if (existingRaw) {
          try {
            const existing = JSON.parse(existingRaw);
            if ((Number(existing.upd) || 0) > incomingUpd) {
              return new Response(
                JSON.stringify({ ok: true, skipped: true, upd: existing.upd }),
                { status: 200, headers: CORS_HEADERS }
              );
            }
          } catch (_) {
            // Overwrite corrupted stored value
          }
        }

        const payload = JSON.stringify({ upd: incomingUpd, data: body.data });
        await env.ERP_KV.put(DATA_KEY, payload);

        return new Response(JSON.stringify({ ok: true, upd: incomingUpd }), {
          status: 200,
          headers: CORS_HEADERS
        });
      } catch (err) {
        return new Response(
          JSON.stringify({ error: 'Invalid JSON body.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: CORS_HEADERS
    });
  }
};
