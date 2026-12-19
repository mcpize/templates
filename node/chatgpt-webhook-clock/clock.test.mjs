import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import test from 'node:test'
import { createClock } from './clock.mjs'

const alice = 'alice'
const url = 'https://jywvaocqguhhvphhbquv.supabase.co/functions/v1/mcp-webhook-inbox?id=' + 'a'.repeat(64)
const secret = 'whsec_' + randomBytes(32).toString('base64')
const delivery = { mode: 'webhook', url, secret }
const subscription = { name: 'clock.tick', arguments: {}, delivery }
const tool = { name: 'emit_test_tick', arguments: {} }

function setup(badEcho = false) {
  let time = Date.parse('2026-12-19T12:52:24.095Z')
  const posts = []
  const clock = createClock({
    now: () => time,
    send: async (target, req) => {
      const body = JSON.parse(req.body)
      posts.push({ target, req, body })
      return body.type === 'verification'
        ? Response.json({ challenge: badEcho ? 'invalid' : body.challenge })
        : new Response(null, { status: 202 })
    },
  })
  const call = (method, params = {}, user = alice) =>
    clock({ jsonrpc: '2.0', id: 1, method, params }, user, '2026-07-28')
  return { call, posts, advance: ms => { time += ms } }
}

test('discovery and tool schema expose a manual, empty-input write', async () => {
  const { call } = setup()
  const { result } = await call('server/discover')
  assert.deepEqual(result.capabilities.extensions['io.modelcontextprotocol/events'], {})
  assert.equal(result.resultType, 'complete')
  const [event] = (await call('events/list')).result.events
  assert.deepEqual(event.delivery, ['webhook'])
  assert.equal(event.name, 'clock.tick')
  const [write] = (await call('tools/list')).result.tools
  assert.equal(write.name, tool.name)
  assert.equal(write.annotations.readOnlyHint, false)
  assert.equal(write.inputSchema.additionalProperties, false)
})

test('verified subscription and event use matching signatures and subscription IDs', async () => {
  const { call, posts } = setup()
  const { result } = await call('events/subscribe', subscription)
  const sent = await call('tools/call', tool)
  assert.equal(sent.result.content[0].text, 'MCPize accepted tick 1 at 2026-12-19T12:52:24.095Z.')
  assert.equal(posts.length, 2)
  assert.equal(posts[0].body.type, 'verification')
  assert.equal(posts[1].body.name, 'clock.tick')
  assert.deepEqual(posts[1].body.data, { tick: 1, utc: posts[1].body.timestamp })
  assert.equal(posts[1].req.headers['webhook-id'], posts[1].body.eventId)
  for (const { target, req } of posts) {
    assert.equal(target, url)
    assert.equal(req.method, 'POST')
    assert.equal(req.redirect, 'error')
    const h = req.headers
    assert.equal(h['X-MCP-Subscription-Id'], result.id)
    const mac = createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
    mac.update([h['webhook-id'], h['webhook-timestamp'], req.body].join('.'))
    assert.equal(h['webhook-signature'], 'v1,' + mac.digest('base64'))
  }
})

test('no anonymous access, nonempty filters, arbitrary callbacks or custom data', async () => {
  const { call, posts } = setup()
  assert.ok((await call('events/subscribe', subscription, null)).error)
  for (const target of ['https://example.com/', url + '&target=bad', url + '#x', url.replace('https:', 'http:')]) {
    const bad = { ...subscription, delivery: { ...delivery, url: target } }
    assert.ok((await call('events/subscribe', bad)).error)
  }
  assert.ok((await call('events/subscribe', { ...subscription, arguments: { bad: true } })).error)
  assert.equal(posts.length, 0)
  await call('events/subscribe', subscription)
  assert.ok((await call('tools/call', { ...tool, arguments: { tick: 5 } })).error)
  assert.equal(posts.length, 1)
})

test('another user cannot emit or cancel. Unsubscribe is idempotent', async () => {
  const { call, posts } = setup()
  const cancel = { name: 'clock.tick', delivery: { url } }
  await call('events/subscribe', subscription)
  await call('events/unsubscribe', cancel, 'bob')
  assert.ok((await call('tools/call', tool, 'bob')).result.isError)
  assert.equal(posts.length, 1)
  await call('tools/call', tool)
  assert.equal(posts.length, 2)
  for (let i = 0; i < 2; i++) assert.ok((await call('events/unsubscribe', cancel)).result)
  assert.ok((await call('tools/call', tool)).result.isError)
  assert.equal(posts.length, 2)
})

test('reject a bad verification echo and never activate the subscription', async () => {
  const { call, posts } = setup(true)
  assert.equal((await call('events/subscribe', subscription)).error.code, -32015)
  assert.ok((await call('tools/call', tool)).result.isError)
  assert.equal(posts.length, 1)
})

test('renewal keeps the identity and expires within fifteen minutes', async () => {
  const { call, posts, advance } = setup()
  const first = await call('events/subscribe', { ...subscription, ttlMs: 60_000 })
  advance(50_000)
  const second = await call('events/subscribe', subscription)
  assert.equal(first.result.id, second.result.id)
  advance(15 * 60_000)
  assert.ok((await call('tools/call', tool)).result.isError)
  assert.equal(posts.length, 2)
})
