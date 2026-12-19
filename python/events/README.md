# Poll MCP Events with Python

This [FastMCP Events](https://gofastmcp.com/docs/servers/events) example uses `fastmcp` and `fastmcp-events` 4.2.10. It requires Python 3.11 or later and uv. No API key or external service is needed.

```bash
uv sync --frozen
.venv/bin/python -m unittest discover -s tests -v
.venv/bin/python src/server.py
```

In another terminal, run `.venv/bin/python scripts/check_clock.py` from this directory. The FastMCP client waits for a tick, checks replay and calls `clock_now`. Use the same `PORT` for the server and client.

Connect an Events-capable client to `http://127.0.0.1:8080/mcp`. The process also serves `GET /health`. Set `PORT` to change the port and `TICK_MS` to change the interval from its 5,000 ms default. Valid intervals range from 100 to 60,000 ms. The local process binds to loopback by default. The Docker image sets `HOST=0.0.0.0`.

## Read a tick

1. Use MCP `2026-07-28`. Advertise `io.modelcontextprotocol/events` in the client's extensions and check for the same key in the `server/discover` response.
2. Call `events/list` to see the `clock-tick` schemas and `delivery: ["poll"]`.
3. Send `events/poll` with these parameters. A new subscription starts at the current time, so the first batch is empty.

```json
{ "name": "clock-tick", "arguments": { "parity": "even" }, "cursor": null }
```

4. Save the returned cursor after processing the entire batch, even when it is empty. Repeat with that cursor and the same arguments. Wait `nextPollMs` between requests unless `hasMore` is true, in which case poll immediately. Stop sending requests to cancel.
5. Expect a payload such as `{"tick":12,"parity":"even"}`. Choose `odd` for odd ticks or omit the filter for all ticks. Start with a new cursor when changing filters or intervals.

The clock counts intervals since the Unix epoch. With the same interval, a restart can reconstruct the last 120 ticks. `maxAgeMs` can narrow that window. When `truncated` is true, check the current count with `clock_now` and continue with the new cursor. Replaying a page returns stable `eventId` values. Deduplicate them per subscription before acting. Clients using legacy `initialize` can read `clock_now` with `tools/call` and empty arguments.

## Hosting

This example exposes public data without authentication. Before adapting it to private events, authorize every list and poll against the authenticated user and bind cursors to that identity and filter. Treat event data as untrusted input.

Starter, Pro and Team hosting automatically include polling for compatible native Streamable HTTP servers. Connect through the authenticated Gateway URL from your deployment. Check `server/discover` and `events/list` there. Free hosting returns `MCP_EVENTS_PAID_HOSTING_REQUIRED` for authenticated Events requests. Ordinary tools still work.

The gateway may require a longer poll interval than this local demo. Follow the returned `nextPollMs` or `Retry-After` and persist each cursor. Empty polls count toward the [account limits](https://mcpize.com/docs/mcp-events#limits). ChatGPT tasks need [webhook delivery](https://github.com/mcpize/templates/tree/main/node/chatgpt-webhook-clock). The hosted gateway does not relay `events/stream`.
