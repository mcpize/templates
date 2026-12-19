"""A resumable clock over MCP Events and a tool for older clients."""

import os
import time
from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, datetime
from typing import Literal, Self

from fastmcp import FastMCP
from fastmcp_events import Event, EventBatch, EventPoll, EventsExtension
from mcp.shared.exceptions import MCPError
from mcp_types import INVALID_PARAMS
from pydantic import BaseModel
from starlette.requests import Request
from starlette.responses import PlainTextResponse


def now_ms() -> int:
    return time.time_ns() // 1_000_000


def create_clock(tick_ms: int, now: Callable[[], int] = now_ms) -> FastMCP:
    if not 100 <= tick_ms <= 60_000:
        raise ValueError("TICK_MS must be an integer from 100 to 60000")

    mcp = FastMCP("clock", version="1.0.0")
    events = EventsExtension(push=False, poll_interval_ms=tick_ms)
    mcp.add_extension(events)

    @mcp.custom_route("/health", methods=["GET"])
    async def health(request: Request) -> PlainTextResponse:
        return PlainTextResponse("ok")

    @mcp.tool()
    def clock_now() -> str:
        """Read the current tick number."""
        return str(now() // tick_ms)

    @events.event("clock-tick")
    class Tick(BaseModel):
        """A clock tick, optionally filtered to odd or even ticks."""

        tick: int
        parity: Literal["odd", "even"]

        def for_subscription(self, parity: Literal["all", "odd", "even"] = "all") -> Self:
            # The reader applies this filter before counting the page size.
            return self

    @events.reader(Tick)
    def read_ticks(poll: EventPoll) -> EventBatch:
        # A tick is an interval since the Unix epoch, so replay survives restarts.
        timestamp = now()
        current = timestamp // tick_ms
        parity = poll.arguments["parity"]
        prefix = f"{tick_ms}:{parity}:"
        if poll.cursor is None:
            return EventBatch(cursor=f"{prefix}{current}")

        suffix = poll.cursor.removeprefix(prefix)
        if not (suffix.isascii() and suffix.isdigit() and len(suffix) <= 16):
            raise MCPError(INVALID_PARAMS, "Invalid clock cursor")
        previous = int(suffix)
        if previous > current or poll.cursor != f"{prefix}{previous}":
            raise MCPError(INVALID_PARAMS, "Invalid clock cursor for this subscription")

        # Bound replay work even when a filter skips every tick.
        start = max(previous, current - 120)
        if poll.max_age_ms is not None:
            start = max(start, (timestamp - poll.max_age_ms - 1) // tick_ms)
        position = current
        page = []
        for tick in range(start + 1, current + 1):
            kind = "odd" if tick % 2 else "even"
            if parity != "all" and parity != kind:
                continue
            # Only ask for another page when there is another matching tick.
            if len(page) == (poll.max_events or 100):
                position = tick - 1
                break
            page.append(
                Event(
                    event_id=f"{tick_ms}:{tick}",
                    timestamp=datetime.fromtimestamp(tick * tick_ms / 1000, UTC),
                    data={"tick": tick, "parity": kind},
                )
            )
        return EventBatch(
            events=page,
            cursor=f"{prefix}{position}",
            truncated=start > previous,
            has_more=position < current,
        )

    return mcp


if __name__ == "__main__":
    with suppress(KeyboardInterrupt):
        create_clock(int(os.getenv("TICK_MS", "5000"))).run(
            transport="http",
            host=os.getenv("HOST", "127.0.0.1"),
            port=int(os.getenv("PORT", "8080")),
            path="/mcp",
            json_response=True,
            stateless_http=True,
            show_banner=False,
        )
