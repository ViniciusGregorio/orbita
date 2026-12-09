import auth from './orbita-auth.mjs';

// Only these endpoints belong to Órbita. Everything else remains with Vinext
// and the Sites runtime, including native sign-in routes.
const routes = new Set(['/', '/index.html', '/app.js', '/style.css', '/orbita-account.js', '/orbita-storage.js',
  '/auth', '/auth.mjs', '/auth.css', '/api/config', '/api/session', '/api/logout', '/api/access']);

export function createOrbitaRouter(assets) {
  const map = new Map(Object.entries(assets));
  const binding = { async fetch(request) {
    const asset = map.get(new URL(request.url).pathname);
    if (!asset) return new Response('Not found', { status: 404 });
    return new Response(asset.body, { headers: { 'content-type': asset.type } });
  }};
  return {
    handles(request) { return routes.has(new URL(request.url).pathname); },
    fetch(request, env) { return auth.fetch(request, { ...env, ASSETS: binding }); },
  };
}
