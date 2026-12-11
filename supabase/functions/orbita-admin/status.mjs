// Initial deployment: allow administrator sign-in while payment flows remain disabled.
export function createStatusHandler(env, fetcher = fetch) {
  const base = env.SUPABASE_URL, secret = env.SUPABASE_SERVICE_ROLE_KEY, publicKey = env.SUPABASE_ANON_KEY;
  const reply = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
  return async request => {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base || '') || !secret || !publicKey) return reply({ error: 'not_configured' }, 503);
    if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
    const authorization = request.headers.get('authorization') || '';
    if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization)) return reply({ error: 'unauthorized' }, 401);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return reply({ error: 'bad_request' }, 400);
    try {
      const userResponse = await fetcher(`${base}/auth/v1/user`, { headers: { apikey: publicKey, authorization } });
      if (!userResponse.ok) return reply({ error: 'unauthorized' }, 401);
      const user = await userResponse.json();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id || '') || !user.email_confirmed_at || user.is_anonymous) return reply({ error: 'unauthorized' }, 401);
      const check = await fetcher(`${base}/rest/v1/rpc/orbita_admin_check`, { method: 'POST', headers: { apikey: secret, authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_actor: user.id }) });
      if (!check.ok) return reply({ error: 'service_unavailable' }, 503);
      if (await check.json() !== true) return reply({ error: 'forbidden' }, 403);
      if (!request.body) return reply({ error: 'bad_request' }, 400);
      const reader = request.body.getReader(), chunks = []; let size = 0;
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 8192) { await reader.cancel(); return reply({ error: 'bad_request' }, 400); } chunks.push(value); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      let body; try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: 'bad_request' }, 400); }
      if (body?.action === 'status') return reply({ administrator: true }, 200);
      return reply({ error: 'service_unavailable' }, 503);
    } catch { return reply({ error: 'service_unavailable' }, 503); }
  };
}
