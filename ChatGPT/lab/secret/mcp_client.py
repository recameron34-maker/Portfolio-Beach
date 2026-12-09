"""Run MCP discovery and a single read against a local, allowlisted fixture."""
import asyncio
import json
import sys
from pathlib import Path

from mcp_fixture import TOOLS, VERSION


class ProbeError(ValueError):
    pass


async def exchange(service, scenario, discover_only):
    process = await asyncio.create_subprocess_exec(
        sys.executable, str(Path(__file__).with_name("mcp_fixture.py")), service, scenario,
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)

    async def send(method, params, ident=None):
        message = {"jsonrpc": "2.0", "method": method, "params": params}
        if ident is not None:
            message["id"] = ident
        process.stdin.write(json.dumps(message).encode() + b"\n")
        await process.stdin.drain()
        if ident is None:
            return
        response = json.loads(await process.stdout.readline())
        if response.get("id") == ident and response.get("error", {}).get("code") == -32001:
            raise ProbeError("Test user has no read access.")
        if response.get("id") != ident or "error" in response:
            raise ProbeError("The fixture returned an invalid response.")
        return response["result"]

    try:
        hello = await send("initialize", {"protocolVersion": VERSION, "capabilities": {},
                                          "clientInfo": {"name": "portfolio-beach-lab", "version": "1.0"}}, 1)
        if hello["protocolVersion"] != VERSION or "tools" not in hello["capabilities"]:
            raise ProbeError("Tool discovery is unavailable.")
        await send("notifications/initialized", {})
        discovered = await send("tools/list", {}, 2)
        name = TOOLS[service]
        if name not in {tool["name"] for tool in discovered["tools"]}:
            raise ProbeError("Expected read tool is unavailable.")
        if discover_only:
            return {"tool": name}
        reply = await send("tools/call", {"name": name, "arguments": {}}, 3)
        if reply.get("isError"):
            raise ProbeError(reply["content"][0]["text"])
        return json.loads(reply["content"][0]["text"])
    finally:
        process.stdin.close()
        if process.returncode is None:
            try:
                await asyncio.wait_for(process.wait(), 1)
            except TimeoutError:
                process.kill()
                await process.wait()


def read_fixture(service, scenario, discover_only=False):
    try:
        return asyncio.run(asyncio.wait_for(exchange(service, scenario, discover_only), timeout=5))
    except (OSError, TimeoutError, KeyError, json.JSONDecodeError) as exc:
        raise ProbeError("The local server could not complete its read.") from exc
