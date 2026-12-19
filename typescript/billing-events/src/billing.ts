import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler, Response } from "express";

interface ChargeRequest {
  event: string;
  count: number;
}

interface BillingContext {
  pendingCharge: ChargeRequest | null;
  userId: string | null;
  subscriptionId: string | null;
}

function validateCharge(event: string, count: number): void {
  if (!event.trim()) throw new Error("Missing billing event code");
  if (count < 1 || !Number.isSafeInteger(count)) {
    throw new Error("Count must be a positive integer");
  }
}

export function setChargeHeader(res: Response, event: string, count = 1): void {
  validateCharge(event, count);
  res.setHeader("X-MCPize-Charge", JSON.stringify({ event, count }));
}

export class MCPizeBilling {
  // A single Cloud Run instance can serve multiple subscribers at once.
  private readonly storage = new AsyncLocalStorage<BillingContext>();

  /** Call after successful work. The last call determines the single charge. */
  charge(event: string, count = 1): void {
    validateCharge(event, count);
    const context = this.storage.getStore();
    if (!context) throw new Error("Install billing.middleware() on the MCP route");
    context.pendingCharge = { event, count };
  }

  getPendingCharge(): ChargeRequest | null {
    return this.storage.getStore()?.pendingCharge ?? null;
  }

  getSubscriber(): { userId: string | null; subscriptionId: string | null } {
    const context = this.storage.getStore();
    return {
      userId: context?.userId ?? null,
      subscriptionId: context?.subscriptionId ?? null,
    };
  }

  middleware(): RequestHandler {
    return (req, res, next) => {
      // Only trust these identifiers behind the authenticated MCPize gateway.
      const context: BillingContext = {
        userId: req.get("X-MCPize-User-ID") ?? null,
        subscriptionId: req.get("X-MCPize-Subscription-ID") ?? null,
        pendingCharge: null,
      };

      // Both SDK transports commit headers before end(). Keep the request's
      // own context in scope even when a transport finishes on another task.
      const writeHead = res.writeHead;
      res.writeHead = (status: number, ...args: unknown[]) => {
        const charge = context.pendingCharge;
        if (charge && !res.headersSent && status >= 200 && status < 300) {
          setChargeHeader(res, charge.event, charge.count);
        }
        return Reflect.apply(writeHead, res, [status, ...args]);
      };

      this.storage.run(context, next);
    };
  }
}

export function createBilling(): MCPizeBilling {
  return new MCPizeBilling();
}
