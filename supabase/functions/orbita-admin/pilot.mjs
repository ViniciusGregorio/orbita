// Restrict real payment operations to one owner-controlled pilot account and reference.
export function createPilotGate(handler, { email, reference }) {
  const unavailable = () => Response.json({ error: 'service_unavailable' }, { status: 503, headers: { 'cache-control': 'private, no-store' } });
  return async request => {
    if (request.method !== 'POST' || !request.body) return unavailable();
    try {
      const reader = request.clone().body.getReader(), chunks = []; let size = 0;
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 8192) { void reader.cancel(); return unavailable(); } chunks.push(value); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      const body = JSON.parse(new TextDecoder().decode(bytes));
      if (body?.action === 'status') return handler(request);
      if (body?.reference !== reference) return unavailable();
      if (body.action === 'reconcile') return handler(request);
      if (body.action === 'grant' && typeof body.email === 'string' && body.email.trim().toLowerCase() === email) return handler(request);
      return unavailable();
    } catch { return unavailable(); }
  };
}
