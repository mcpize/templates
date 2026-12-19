import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

const protocol = '2026-07-28'
const serverInfo = { name: 'chatgpt-webhook-clock', version: '1.0.0' }
const capabilities = { tools: {}, events: {}, extensions: { 'io.modelcontextprotocol/events': {} } }
const empty = { type: 'object', properties: {}, additionalProperties: false }
const event = {
  name: 'clock.tick',
  description: 'One UTC test tick when you manually run emit_test_tick.',
  delivery: ['webhook'],
  inputSchema: empty,
  payloadSchema: {
    type: 'object',
    properties: { tick: { type: 'integer' }, utc: { type: 'string', format: 'date-time' } },
    required: ['tick', 'utc'],
    additionalProperties: false,
  },
}
const tool = {
  name: 'emit_test_tick',
  description: 'Send one synthetic UTC tick to your own subscribed task. Only run when explicitly requested.',
  inputSchema: empty,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
}

// The gateway replaces the client callback and secret. Only this fixed HTTPS
// destination may receive a request. No user-provided redirects or other hosts.
const inbox = 'https://jywvaocqguhhvphhbquv.supabase.co/functions/v1/mcp-webhook-inbox?id='
const maxLifetime = 15 * 60_000
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isEmpty = (args = {}) => isObject(args) && !Object.keys(args).length

function validInbox(url) {
  return typeof url === 'string' && url.startsWith(inbox) &&
    /^[a-f0-9]{64}$/.test(url.slice(inbox.length))
}

export function createClock({ now = Date.now, send = fetch } = {}) {
  const subscriptions = new Map()
  const pending = new Set()

  async function post(sub, payload) {
    const body = JSON.stringify(payload)
    const id = payload.eventId ?? 'msg_verification_' + randomUUID()
    const time = String(Math.floor(now() / 1000))
    const mac = createHmac('sha256', sub.key).update([id, time, body].join('.')).digest('base64')
    try {
      const response = await send(sub.url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
        headers: {
          'Content-Type': 'application/json',
          'webhook-id': id,
          'webhook-timestamp': time,
          'webhook-signature': 'v1,' + mac,
          'X-MCP-Subscription-Id': sub.id,
        },
        body,
      })
      if (payload.type === 'verification' && response.ok) {
        const { challenge } = await response.json()
        return typeof challenge === 'string' &&
          Buffer.byteLength(challenge) === Buffer.byteLength(payload.challenge) &&
          timingSafeEqual(Buffer.from(challenge), Buffer.from(payload.challenge))
      }
      await response.body?.cancel()
      return response.ok
    } catch {
      return false
    }
  }

  return async function rpc(message, user, version) {
    const id = message?.id
    const base = { jsonrpc: '2.0', id: id ?? null }
    const fail = (code, message, data) => ({ ...base, error: { code, message, data } })
    if (!isObject(message) || message.jsonrpc !== '2.0' ||
        !['number', 'string'].includes(typeof id) || typeof message.method !== 'string') {
      return fail(-32600, 'Invalid request')
    }
    const { method, params = {} } = message
    if (!isObject(params)) return fail(-32602, 'Invalid parameters')
    const modern = method === 'server/discover' || version === protocol ||
      params._meta?.['io.modelcontextprotocol/protocolVersion'] === protocol
    const ok = result => ({ ...base, result: modern ? { resultType: 'complete', ...result } : result })
    const reply = (text, isError = false) => ok({ content: [{ type: 'text', text }], isError })

    switch (method) {
      case 'initialize':
        return ok({ protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18'].includes(params.protocolVersion) ? params.protocolVersion : '2025-11-25', serverInfo, capabilities })
      case 'server/discover':
        return ok({ supportedVersions: [protocol], capabilities, _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } })
      case 'ping': return ok({})
      case 'tools/list': return ok({ tools: [tool] })
      case 'events/list': return ok({ events: [event] })
      case 'tools/call':
      case 'events/subscribe':
      case 'events/unsubscribe': break
      default: return fail(-32601, 'Method not found')
    }

    // Only trust this principal behind MCPize's authenticated gateway and private ingress.
    if (typeof user !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(user)) {
      return fail(-32024, 'Sign in through MCPize.')
    }
    if (!isEmpty(params.arguments)) return fail(-32602, 'Expected empty arguments')
    for (const [owner, sub] of subscriptions) {
      if (sub.expires <= now()) subscriptions.delete(owner)
    }
    const current = subscriptions.get(user)
    if (pending.has(user)) return fail(-32000, 'A request is in progress.')
    if (method === 'tools/call') {
      if (params.name !== tool.name) return fail(-32602, 'Unknown tool')
      if (!current) return reply('No active clock.tick subscription for this account.', true)
      const utc = new Date(now()).toISOString()
      const tick = ++current.tick
      pending.add(user)
      try {
        const sent = await post(current, {
          eventId: randomUUID(), timestamp: utc, name: event.name, data: { tick, utc }, cursor: null,
        })
        return sent ? reply(`MCPize accepted tick ${tick} at ${utc}.`)
          : reply('Could not confirm acceptance. Check your task before trying again.', true)
      } finally {
        pending.delete(user)
      }
    }

    const { delivery, ttlMs } = params
    if (params.name !== event.name || !validInbox(delivery?.url)) {
      return fail(-32602, 'Invalid subscription')
    }
    if (method === 'events/unsubscribe') {
      if (current?.url === delivery.url) subscriptions.delete(user)
      return ok({})
    }
    if (delivery.mode !== 'webhook' || typeof delivery.secret !== 'string' ||
        !/^whsec_[A-Za-z0-9+/]{43}=$/.test(delivery.secret) ||
        (ttlMs != null && (!Number.isSafeInteger(ttlMs) || ttlMs <= 0))) {
      return fail(-32602, 'Invalid delivery settings')
    }
    if (current && current.url !== delivery.url) return fail(-32000, 'Pause your existing clock task first.')
    if (!current && subscriptions.size + pending.size >= 16) return fail(-32000, 'Demo capacity reached.')
    const sub = {
      id: createHash('sha256').update(JSON.stringify([user, delivery.url, event.name, {}])).digest('hex'),
      url: delivery.url,
      key: Buffer.from(delivery.secret.slice(6), 'base64'),
      expires: now() + Math.min(ttlMs ?? maxLifetime, maxLifetime),
      tick: current?.tick ?? 0,
    }
    pending.add(user)
    try {
      const verified = await post(sub, { type: 'verification', challenge: randomUUID() })
      if (!verified || sub.expires <= now()) {
        return fail(-32015, 'Callback verification failed', { reason: 'challenge_failed' })
      }
      subscriptions.set(user, sub)
      return ok({
        id: sub.id,
        refreshBefore: new Date(sub.expires).toISOString(),
        cursor: null,
        truncated: params.cursor != null,
      })
    } finally {
      pending.delete(user)
    }
  }
}
