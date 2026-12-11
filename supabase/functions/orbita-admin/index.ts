import { createAdminEdge } from './edge-core.mjs';
import { createPilotGate } from './pilot.mjs';

Deno.serve(createPilotGate(createAdminEdge({
  SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY'),
  ORBITA_INVITE_REDIRECT: 'https://orbita-orbita-vercel.vercel.app/auth',
}), { email: 'viniciusgr88@gmail.com', reference: 'E00000000000000000003TESTONLYABC' }));
