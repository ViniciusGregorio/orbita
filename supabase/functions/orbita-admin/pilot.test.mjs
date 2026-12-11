import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPilotGate } from './pilot.mjs';

const email = 'pilot@example.test', reference = 'E00000000000000000003TESTONLYABC';
const handler = createPilotGate(async () => Response.json({ passed: true }), { email, reference });
const send = data => handler(new Request('https://example.test', { method: 'POST', body: JSON.stringify(data) }));
test('pilot only permits status and the specified test account and reference', async () => {
  for (const data of [{ action: 'status' }, { action: 'grant', email, reference }, { action: 'reconcile', reference }]) assert.equal((await send(data)).status, 200);
  for (const data of [{ action: 'grant', email: 'other@example.test', reference }, { action: 'grant', email, reference: reference + 'X' }, { action: 'recovery', reference }, { action: 'reconcile', reference: 'other' }]) assert.equal((await send(data)).status, 503);
});
