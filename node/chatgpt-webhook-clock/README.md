# Send one clock tick to a ChatGPT task

This Node.js 22.12+ demo emits a synthetic UTC timestamp and a counter only when you call `emit_test_tick`. No dependencies, signing keys or separate webhook receiver setup are required.

## Try it

Use the [MCPize CLI](https://github.com/mcpize/cli) from outside any existing Git repository or linked MCPize project. This avoids targeting an existing deployment.

```bash
npm install -g mcpize
mcpize init clock-demo --template node/chatgpt-webhook-clock
cd clock-demo
npm test
```

1. For a local check, run `mcpize dev --events` with CLI 1.4 or later. This checks discovery without creating a subscription. Stop it with Ctrl+C. The tests use a synthetic receiver and local HTTP only.
2. Run `mcpize login`, then `mcpize deploy --skip-wizard`. Choose **Create new server** on Starter, Pro or Team hosting and give it a unique name. Run `mcpize publish --unlist` to hide the listing. The URL remains accessible. Hosting usage counts towards your account limits.
3. In a ChatGPT workspace with custom MCP servers and event-triggered cloud tasks, add the HTTPS **mcpize.run** address from your deployment. Select OAuth, connect the plugin and sign in to MCPize.
4. Start a chat with that plugin and send this prompt.

> Create a cloud task triggered by clock.tick with empty filters. On the first event, report `Tick <tick> — <utc>` here using only the two fields from the event. Do not call any tools to generate a tick or set up a timer.

5. Check that the task is active in Scheduled. Your workspace must allow write actions. In a **second chat** with the same plugin and signed-in account, ask “Call emit_test_tick once with empty arguments. Show me the result. Do not schedule anything.” Confirm the tool call if prompted.
6. Compare the timestamp in the tool's acceptance message with the result in the task chat. Acceptance only confirms that the MCPize inbox received the tick. The task result confirms delivery.
7. Pause the task, disconnect the plugin and remove the temporary deployment when finished.

[Setup guide and troubleshooting](https://mcpize.com/docs/mcp-events) · [ChatGPT event triggers](https://developers.openai.com/plugins/build/mcp-events)

## How the example works

- `server.mjs` serves Streamable HTTP requests on `/mcp` and a readiness check on `/health`. The Docker image listens on port 8080 unless the host supplies `PORT`. Running `node server.mjs` directly binds to loopback by default.
- `clock.mjs` publishes `clock.tick` with webhook delivery. It checks a signed verification challenge before saving the subscription, signs each event with the gateway-provided secret and stops on cancellation or expiry. The gateway handles the ChatGPT callback.
- Only use the container behind MCPize's private authenticated ingress. It relies on the gateway-supplied `X-MCPize-User-ID` for identity. Never make this origin directly accessible on the public internet. The demo accepts only the MCPize inbox address, refuses redirects and never sends arbitrary tool arguments.

## Limits

Each grant lasts up to 15 minutes. One process holds one subscription per user, up to 16 total. No replay or automatic publisher retries. Try it promptly on an idle demo server. If you see “No active clock.tick subscription for this account.”, check that both chats use the same connection. A restart, scale-to-zero or another replica can also lose access to the subscription. Pause the task and subscribe again.

For production, persist subscriptions and signing secrets in encrypted shared storage, apply per-user authorization and rate limits, and use a durable producer with idempotent retries. Keep secrets and callback URLs out of logs.
