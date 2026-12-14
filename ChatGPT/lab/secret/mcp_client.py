"""Run MCP discovery and a single read against a local, allowlisted fixture."""
import asyncio
import json
import sys
from pathlib import Path

from mcp_fixture import TOOLS, VERSION


class ProbeError(ValueError):
    pass


def rpc_result(response, ident):
    if (not isinstance(response, dict) or response.get("jsonrpc") != "2.0"
            or type(response.get("id")) is not int or response["id"] != ident):
        raise ProbeError("The fixture returned an invalid response.")
    if "error" in response:
        error = response["error"]
        if "result" not in response and isinstance(error, dict) and error.get("code") == -32001:
            raise ProbeError("Test user has no read access.")
        raise ProbeError("The fixture returned an invalid response.")
    if not isinstance(response.get("result"), dict):
        raise ProbeError("The fixture returned an invalid response.")
    return response["result"]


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
        return rpc_result(response, ident)

    try:
        hello = await send("initialize", {"protocolVersion": VERSION, "capabilities": {},
                                          "clientInfo": {"name": "portfolio-beach-lab", "version": "1.0"}}, 1)
        if hello.get("protocolVersion") != VERSION or not isinstance(hello.get("capabilities", {}).get("tools"), dict):
            raise ProbeError("Tool discovery is unavailable.")
        await send("notifications/initialized", {})
        discovered = await send("tools/list", {}, 2)
        name = TOOLS[service]
        tools = discovered.get("tools")
        if not isinstance(tools, list) or any(not isinstance(tool, dict) for tool in tools):
            raise ProbeError("The fixture returned an invalid tool list.")
        matches = [tool for tool in tools if tool.get("name") == name]
        if (len(matches) != 1 or matches[0].get("inputSchema", {}).get("type") != "object"
                or matches[0].get("annotations", {}).get("readOnlyHint") is not (service == "dataverse")):
            raise ProbeError("Expected read tool is unavailable.")
        if discover_only:
            return {"tool": name}
        reply = await send("tools/call", {"name": name, "arguments": {}}, 3)
        content = reply.get("content")
        if (not isinstance(content, list) or len(content) != 1 or not isinstance(content[0], dict)
                or content[0].get("type") != "text" or not isinstance(content[0].get("text"), str)):
            raise ProbeError("The fixture returned invalid tool content.")
        if reply.get("isError", False) is not False:
            raise ProbeError("Test user has no read access.")
        data = json.loads(content[0]["text"])
        if not isinstance(data, dict) or (service == "powerapps" and data.get("feed") != "Needs Attention"):
            raise ProbeError("The fixture returned invalid tool data.")
        return data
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
    except (OSError, TimeoutError, AttributeError, TypeError, KeyError, json.JSONDecodeError) as exc:
        raise ProbeError("The local server could not complete its read.") from exc
