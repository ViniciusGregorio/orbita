import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStatusHandler } from './status.mjs';

const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-secret', SUPABASE_ANON_KEY: 'test-public' };
const request = action => new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer aaa.bbb.ccc', 'content-type': 'application/json' }, body: JSON.stringify({ action }) });
const user = { id: '11111111-1111-4111-8111-111111111111', email_confirmed_at: '2026-01-01' };
function handler({ isAdmin = true, identity = user } = {}) {
  return createStatusHandler(env, async url => String(url).endsWith('/auth/v1/user') ? Response.json(identity) : Response.json(isAdmin));
}
test('only confirmed administrators can start a session', async () => {
  assert.equal((await handler()(request('status'))).status, 200);
  assert.equal((await handler({ isAdmin: false })(request('status'))).status, 403);
  assert.equal((await handler({ identity: { ...user, email_confirmed_at: null } })(request('status'))).status, 401);
  assert.equal((await handler()(new Request('https://example.test', { method: 'POST' }))).status, 401);
});
test('payment and recovery actions remain unavailable', async () => {
  for (const action of ['grant', 'reconcile', 'recovery']) assert.equal((await handler()(request(action))).status, 503);
});
