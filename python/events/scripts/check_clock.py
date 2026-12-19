"""Poll a running local clock, then replay the same event with the FastMCP client."""

import asyncio
import os

from fastmcp import Client
from fastmcp_events import EventsClientExtension, list_events, poll_events_mcp


async def check(*, auth: str | None = None) -> None:
    url = f"http://127.0.0.1:{int(os.getenv('PORT', '8080'))}/mcp"
    async with Client(url, auth=auth, extensions=[EventsClientExtension()]) as client:
        (event,) = await list_events(client)
        assert event.name == "clock-tick" and event.delivery == ["poll"]
        first = await poll_events_mcp(client, event.name)
        assert not first.events and first.cursor
        await asyncio.sleep(first.next_poll_ms / 1000)
        batch = await poll_events_mcp(client, event.name, cursor=first.cursor, max_events=1)
        (occurrence,) = batch.events
        assert occurrence.event_id and batch.cursor != first.cursor
        replay = await poll_events_mcp(client, event.name, cursor=first.cursor, max_events=1)
        assert replay.events == batch.events
        result = await client.call_tool("clock_now", {})
        assert int(result.content[0].text) >= occurrence.data["tick"]
        print(f"{url} replayed {occurrence.name} {occurrence.event_id} exactly")


if __name__ == "__main__":
    asyncio.run(check())
