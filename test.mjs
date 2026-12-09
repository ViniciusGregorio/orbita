import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import app from './api/index.mjs';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_example';
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const req = (path, options) => new Request(`https://orbita.example${path}`, options);
const reply = value => Response.json(value);

test('páginas públicas carregam e arquivos do aplicativo exigem sessão', async () => {
  assert.equal((await app.fetch(req('/auth'))).status, 200);
  assert.equal((await app.fetch(req('/admin'))).status, 200);
  assert.equal((await app.fetch(req('/'))).status, 303);
  for (const path of ['/app.js', '/style.css', '/orbita-account.js', '/orbita-storage.js']) {
    assert.equal((await app.fetch(req(path))).status, 401, path);
  }
  assert.equal((await app.fetch(req('/src/assets.mjs'))).status, 404);
});

test('acesso ativo é necessário para receber o aplicativo', async () => {
  let active = true;
  globalThis.fetch = async url => String(url).includes('/auth/v1/user')
    ? reply({id:'e58c07f8-602c-4165-8646-57c9f5b0dc70', email_confirmed_at:'2026-01-01'})
    : reply(active ? [{expires_at: new Date(Date.now() + 60000).toISOString()}] : []);
  const headers = {cookie:'__Host-orbita_session=aaa.bbb.ccc'};
  const response = await app.fetch(req('/', {headers}));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /e58c07f8-602c-4165-8646-57c9f5b0dc70/);
  active = false;
  assert.equal((await app.fetch(req('/app.js', {headers}))).status, 403);
});

test('ações administrativas rejeitam requisições de outra origem', async () => {
  const response = await app.fetch(req('/api/admin/action', {method:'POST', headers:{origin:'https://evil.example','content-type':'application/json'}, body:'{}'}));
  assert.equal(response.status, 403);
});
