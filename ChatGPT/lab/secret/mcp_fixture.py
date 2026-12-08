"""Local MCP stdio servers for the two synthetic portal sources."""
import json
import sys
from pathlib import Path

VERSION = "2025-03-26"
TOOLS = {"dataverse": "read_position_extract", "powerapps": "request_assistance"}
FIXTURE = Path(__file__).with_name("portal_fixture.json")


def serve(service, scenario):
    initialized = ready = False
    for line in sys.stdin:
        request = json.loads(line)
        method = request.get("method")
        ident = request.get("id")
        params = request.get("params", {})
        error = None
        if method == "initialize":
            initialized = True
            result = {"protocolVersion": VERSION, "capabilities": {"tools": {}},
                      "serverInfo": {"name": f"lab-{service}-fixture", "version": "1.0"}}
        elif method == "notifications/initialized" and initialized:
            ready = True
            continue
        elif not ready:
            error = (-32002, "Initialize the connection first")
        elif method == "tools/list" and service == "powerapps" and scenario == "denied":
            error = (-32001, "Test user has no discovery access")
        elif method == "tools/list":
            result = {"tools": [{"name": TOOLS[service], "description": "Rehearse the configured September pilot action",
                                 "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
                                 "annotations": {"readOnlyHint": service == "dataverse"}}]}
        elif method == "tools/call" and params.get("name") == TOOLS[service] and not params.get("arguments"):
            data = json.loads(FIXTURE.read_text())
            if scenario == "denied":
                result = {"isError": True, "content": [{"type": "text", "text": "Test user has no read access."}]}
            else:
                if service == "dataverse":
                    data = {key: data[key] for key in ("table", "as_of", "currency", "records")}
                    if scenario == "missing":
                        data["records"][1]["lab_fairvalueusd"] = None
                    if scenario == "drift":
                        for row in data["records"]:
                            row["lab_oldvalue"] = row.pop("lab_fairvalueusd")
                else:
                    data = {"feed": "Needs Attention", "summary": "Review September PE holdings"}
                result = {"content": [{"type": "text", "text": json.dumps(data)}]}
        else:
            error = (-32601, "Unsupported method or tool")
        response = {"jsonrpc": "2.0", "id": ident}
        if error:
            response["error"] = {"code": error[0], "message": error[1]}
        else:
            response["result"] = result
        print(json.dumps(response), flush=True)


if __name__ == "__main__":
    serve(sys.argv[1], sys.argv[2])
