import { createOrbitaRouter } from '../src/orbita-router.mjs';
import { createAdminRouter } from '../src/admin-handler.mjs';
import { orbitaAssets, adminAssets } from '../src/assets.mjs';

const orbita = createOrbitaRouter(orbitaAssets);
const admin = createAdminRouter(adminAssets);

export default {
  async fetch(request) {
    const env = {
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
    };
    if (admin.handles(request)) return admin.fetch(request, env);
    if (orbita.handles(request)) return orbita.fetch(request, env);
    return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  },
};
