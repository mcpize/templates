import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { createClock } from './clock.mjs'

export function createClockServer(rpc = createClock()) {
  return createServer(async (req, res) => {
    const status = code => res.writeHead(code).end()
    const json = body => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    if (req.url === '/health' && req.method === 'GET') return json({ ok: true })
    if (req.url?.split('?')[0] !== '/mcp') return status(404)
    if (req.method !== 'POST') return status(405)
    // Browser clients must use the authenticated gateway, never this origin.
    if (req.headers.origin) return status(403)
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return status(415)
    const chunks = []
    let bytes = 0
    try {
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 64 * 1024) return status(413)
        chunks.push(chunk)
      }
      const message = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (message?.method === 'notifications/initialized') return status(202)
      json(await rpc(message, req.headers['x-mcpize-user-id'], req.headers['mcp-protocol-version']))
    } catch (error) {
      if (error instanceof SyntaxError) {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      }
      status(500)
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createClockServer().listen(Number(process.env.PORT ?? 8080), process.env.HOST ?? '127.0.0.1')
}
