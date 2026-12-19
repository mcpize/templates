import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { EventsError, EventsExtension } from "@modelcontextprotocol/server/ext/events";
import * as z from "zod/v4";

export function createClock(tickMs: number, now = Date.now) {
  if (!Number.isInteger(tickMs) || tickMs < 100 || tickMs > 60_000) {
    throw new Error("TICK_MS must be an integer from 100 to 60000");
  }
  const events = new EventsExtension({ defaultNextPollMs: tickMs });
  events.registerEvent("clock-tick", {
    description: "A clock tick, optionally filtered to odd or even ticks.",
    delivery: { push: false },
    inputSchema: z.strictObject({ parity: z.enum(["all", "odd", "even"]).default("all") }),
    payloadSchema: z.object({ tick: z.int(), parity: z.enum(["odd", "even"]) }),
    check({ maxEvents = 100, maxAgeMs }, { parity }, cursor) {
      // Tick numbers count intervals since the Unix epoch, so replay survives restarts.
      const time = now();
      const current = Math.floor(time / tickMs);
      const prefix = `${tickMs}:${parity}:`;
      if (cursor === null) return { events: [], cursor: prefix + current };

      const previous = Number(cursor.slice(prefix.length));
      if (
        !Number.isSafeInteger(previous) ||
        previous < 0 ||
        previous > current ||
        cursor !== prefix + previous
      ) {
        throw new EventsError("invalidParams", "Invalid clock cursor for this subscription");
      }

      // Bound the work on a stale cursor, including when a filter skips every tick.
      const oldest = maxAgeMs === undefined ? 0 : Math.ceil((time - maxAgeMs) / tickMs);
      const start = Math.max(previous, current - 120, oldest - 1);
      let position = current;
      const page = [];
      for (let tick = start + 1; tick <= current; tick++) {
        const data = { tick, parity: tick % 2 ? "odd" : "even" } as const;
        if (parity !== "all" && parity !== data.parity) continue;
        // Only ask for another page when there is another matching tick.
        if (page.length === maxEvents) {
          position = tick - 1;
          break;
        }
        page.push({
          eventId: `${tickMs}:${tick}`,
          timestamp: new Date(tick * tickMs).toISOString(),
          data,
        });
      }
      return {
        events: page,
        cursor: prefix + position,
        truncated: start > previous,
        hasMore: position < current,
      };
    },
  });

  return createMcpHandler(() => {
    const server = new McpServer({ name: "clock", version: "1.0.0" }, { extensions: [events] });
    server.registerTool(
      "clock_now",
      {
        description: "Read the current tick number.",
        inputSchema: z.strictObject({}),
      },
      () => ({
        content: [{ type: "text", text: String(Math.floor(now() / tickMs)) }],
      }),
    );
    return server;
  });
}
