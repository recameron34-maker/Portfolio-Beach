"""Verify the installed model at the fixed local Ollama endpoint."""
import json
import shutil
import subprocess
import sys
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener

BASE = "http://127.0.0.1:11434"
MODEL = "qwen2.5-coder:7b"


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def verify():
    if sys.platform == "darwin":
        lsof = shutil.which("lsof") or "/usr/sbin/lsof"
        sockets = subprocess.run([lsof, "-nP", "-iTCP:11434", "-sTCP:LISTEN", "-Fn"],
                                 capture_output=True, text=True, check=False)
        names = {line[1:] for line in sockets.stdout.splitlines() if line.startswith("n")}
        if not names or not names <= {"127.0.0.1:11434", "[::1]:11434"}:
            raise ValueError("Expected a loopback-only listener. Start ChatGPT/local-ai/serve.sh.")
    client = build_opener(ProxyHandler({}), DirectOnly())
    with client.open(BASE + "/api/tags", timeout=5) as response:
        models = json.load(response)["models"]
    if not any(entry.get("name") == MODEL for entry in models):
        raise ValueError(f"Missing {MODEL}. Run the online setup first.")
    print(f"Found {MODEL} at {BASE}.")


if __name__ == "__main__":
    try:
        verify()
    except (OSError, URLError, ValueError, KeyError, TypeError) as error:
        sys.exit(f"Local inference check failed: {error}")
