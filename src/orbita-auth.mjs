// Isolated proof of concept: protects every non-public asset on the server.
const COOKIE = '__Host-orbita_session';
const publicAssets = new Map([['/auth', '/auth.html'], ['/auth.mjs', '/auth.mjs'], ['/auth.css', '/auth.css']]);
const baseHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' };
const json = (value, status, extra = {}) => new Response(JSON.stringify(value), { status, headers: { ...baseHeaders, 'content-type': 'application/json; charset=utf-8', ...extra } });
function configured(env) {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(env.SUPABASE_URL || '') && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY || '');
}
function cookieToken(request) {
  const matches = (request.headers.get('cookie') || '').split(';').map(x => x.trim()).filter(x => x.startsWith(`${COOKIE}=`));
  if (matches.length !== 1) return '';
  const token = matches[0].slice(COOKIE.length + 1);
  return token.length <= 4096 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ? token : '';
}
const setCookie = token => `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600`;
const clearCookie = `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
function sameOrigin(request) { return request.headers.get('origin') === new URL(request.url).origin; }
async function readBoundedJson(request) {
  if (!request.body) throw new Error('missing body');
  const reader = request.body.getReader(); let size = 0; const chunks = [];
  while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 8192) { await reader.cancel(); throw new Error('body too large'); } chunks.push(value); }
  const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function authorize(token, env) {
  if (!token) return { status: 401, error: 'unauthenticated' };
  const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}` };
  try {
    const identity = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers });
    if (identity.status === 401 || identity.status === 403) return { status: 401, error: 'unauthenticated' };
    if (!identity.ok) return { status: 503, error: 'auth_unavailable' };
    const user = await identity.json();
    if (typeof user.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id) || user.is_anonymous || !user.email_confirmed_at) return { status: 401, error: 'unauthenticated' };
    // A separately configured RLS policy compares auth.uid() and database time.
    const access = await fetch(`${env.SUPABASE_URL}/rest/v1/orbita_access?select=expires_at&limit=1`, { headers });
    if (!access.ok) return { status: 503, error: 'access_unavailable' };
    const rows = await access.json();
    if (!Array.isArray(rows) || rows.length !== 1 || !(Date.parse(rows[0].expires_at) > Date.now())) return { status: 403, error: 'access_inactive' };
    return { status: 200, expires_at: rows[0].expires_at, user_id: user.id };
  } catch { return { status: 503, error: 'service_unavailable' }; }
}
async function asset(request, env, pathname, userId) {
  const url = new URL(request.url); url.pathname = pathname;
  const response = await env.ASSETS.fetch(new Request(url, request));
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(baseHeaders)) headers.set(key, value);
  headers.set('content-security-policy', `default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' ${env.SUPABASE_URL}`);
  if (pathname === '/index.html' && userId && response.ok) {
    const html = (await response.text()).replace('ORB_USER_ID_PLACEHOLDER', userId);
    return new Response(html, { status: response.status, headers });
  }
  return new Response(response.body, { status: response.status, headers });
}
export default {
  async fetch(request, env) {
    if (!configured(env)) return json({ error: 'not_configured' }, 503);
    const url = new URL(request.url), path = url.pathname;
    if (path === '/api/config' && request.method === 'GET') return json({ supabaseUrl: env.SUPABASE_URL, publishableKey: env.SUPABASE_PUBLISHABLE_KEY }, 200);
    if (publicAssets.has(path) && request.method === 'GET') return asset(request, env, publicAssets.get(path));
    if (path === '/api/session') {
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
      if (!sameOrigin(request)) return json({ error: 'origin_forbidden' }, 403);
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '') || Number(request.headers.get('content-length') || 0) > 8192) return json({ error: 'bad_request' }, 400);
      let data;
      try { data = await readBoundedJson(request); } catch { return json({ error: 'bad_request' }, 400); }
      if (typeof data.access_token !== 'string' || data.access_token.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.access_token)) return json({ error: 'bad_request' }, 400);
      const result = await authorize(data.access_token, env);
      if (result.status !== 200) return json({ error: result.error }, result.status);
      return json({ active: true, expires_at: result.expires_at }, 200, { 'set-cookie': setCookie(data.access_token) });
    }
    if (path === '/api/logout') {
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
      if (!sameOrigin(request)) return json({ error: 'origin_forbidden' }, 403);
      return json({ signed_out: true }, 200, { 'set-cookie': clearCookie });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method_not_allowed' }, 405);
    const result = await authorize(cookieToken(request), env);
    if (result.status !== 200) {
      if ((path === '/' || path === '/index.html') && result.status !== 503) return new Response(null, { status: 303, headers: { ...baseHeaders, location: '/auth' } });
      return json({ error: result.error }, result.status);
    }
    if (path === '/api/access') return json({ active: true, expires_at: result.expires_at }, 200);
    return asset(request, env, path === '/' ? '/index.html' : path, result.user_id);
  }
};
