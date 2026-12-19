import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { createClockServer } from './server.mjs'

test('HTTP supports legacy clients, discovery and the authenticated delivery boundary', async t => {
  const app = createClockServer()
  app.listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => app.close(resolve)))
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port
  const post = (method, params = {}, headers = {}) => fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  assert.equal((await fetch(base + '/health')).status, 200)
  for (const protocolVersion of ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']) {
    const { result } = await (await post('initialize', { protocolVersion })).json()
    assert.equal(result.protocolVersion, protocolVersion)
    assert.equal(result.resultType, undefined)
  }
  assert.equal((await post('notifications/initialized')).status, 202)
  const { result } = await (await post('server/discover')).json()
  assert.deepEqual(result.supportedVersions, ['2026-07-28'])
  const list = await (await post('events/list', {}, { 'mcp-protocol-version': '2026-07-28' })).json()
  assert.equal(list.result.events[0].name, 'clock.tick')
  assert.deepEqual(list.result.events[0].delivery, ['webhook'])
  assert.equal((await post('tools/list', {}, { origin: 'https://example.com' })).status, 403)
  const call = await (await post('tools/call', { name: 'emit_test_tick' })).json()
  assert.equal(call.error.code, -32024)
  assert.equal((await (await post('events/stream')).json()).error.code, -32601)
})
