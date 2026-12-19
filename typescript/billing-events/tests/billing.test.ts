import { once } from "node:events";
import express from "express";
import { expect, it } from "vitest";
import { createBilling } from "../src/billing.js";

it("keeps subscribers and pending charges separate across overlapping requests", async () => {
  const billing = createBilling();
  const app = express();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let waiting = 0;
  app.get("/test/:count", billing.middleware(), async (req, res) => {
    const count = Number(req.params.count);
    if (count) billing.charge("example", count);
    // Force all contexts to overlap before any response is committed.
    if (++waiting === 3) release();
    await gate;
    // The test route can inspect synthetic identities. Never expose them in a real tool.
    res.json(billing.getSubscriber());
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP");
    await Promise.all([0, 1, 4].map(async (count) => {
      const headers = new Headers();
      if (count) {
        headers.set("X-MCPize-User-ID", `user-${count}`);
        headers.set("X-MCPize-Subscription-ID", `sub-${count}`);
      }
      const res = await fetch(`http://127.0.0.1:${address.port}/test/${count}`, { headers });
      expect(await res.json()).toEqual({
        userId: count ? `user-${count}` : null,
        subscriptionId: count ? `sub-${count}` : null,
      });
      const value = res.headers.get("X-MCPize-Charge");
      expect(value && JSON.parse(value)).toEqual(count ? { event: "example", count } : null);
    }));
    expect(billing.getPendingCharge()).toBeNull();
    expect(billing.getSubscriber()).toEqual({ userId: null, subscriptionId: null });
  } finally {
    release();
    server.close();
  }
});

it("rejects invalid counts and empty event codes", () => {
  const billing = createBilling();
  for (const value of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => billing.charge("example", value)).toThrow("positive integer");
  }
  expect(() => billing.charge(" ")).toThrow("event code");
});
