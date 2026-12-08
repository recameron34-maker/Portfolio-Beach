"""Exercise the pinned Aider client with a canned Ollama response (no model download)."""
import json
import os
import shutil
import subprocess
import threading
import unittest
from contextlib import contextmanager
from tempfile import TemporaryDirectory
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from verify import MODEL

HERE = Path(__file__).resolve().parent
STATE = Path(os.environ.get("PB_LOCAL_AI_STATE", Path.home() / "Library/Application Support/PortfolioBeach/local-ai"))
EDIT = "\n".join((
    "math_demo.py", "```python", "<<<<<<< SEARCH", "    return a - b",
    "=======", "    return a + b", ">>>>>>> REPLACE", "```",
))


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/tags":
            self.reply({"models": [{"name": MODEL, "model": MODEL}]})
        else:
            self.send_error(404)

    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/api/show":
            self.reply({"details": {"family": "qwen2"}, "model_info": {"general.architecture": "qwen2", "qwen2.context_length": 32768}})
        elif self.path == "/api/chat":
            self.server.requests.append(payload)
            self.reply({"model": MODEL, "message": {"role": "assistant", "content": EDIT},
                        "created_at": "2026-01-01T00:00:00Z", "done": True, "done_reason": "stop",
                        "prompt_eval_count": 30, "eval_count": 15})
        else:
            self.send_error(404)


@contextmanager
def fixture_server():
    # Binding fails before any Aider request if this port is already in use.
    with ThreadingHTTPServer(("127.0.0.1", 11434), Fixture) as server:
        server.requests = []
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


@unittest.skipUnless((STATE / "venv/bin/aider").is_file(), "Install Aider with setup.sh to test the profile")
class ProfileTest(unittest.TestCase):
    def test_smoke_uses_local_profile(self):
        with fixture_server() as server:
            run = subprocess.run([HERE / "start.sh", "--smoke"], capture_output=True, text=True, timeout=90)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertIn("Smoke test passed", run.stdout)
        self.assertTrue(server.requests)
        for request in server.requests:
            self.assertEqual(request["model"], MODEL)
            self.assertEqual(request["options"]["num_ctx"], 16384)
            self.assertEqual(request["options"]["num_predict"], 2048)

    def test_work_branch_with_repository_profiles(self):
        root = HERE.parent.parent
        with TemporaryDirectory() as tmp, fixture_server():
            state = Path(tmp) / "state"
            state.mkdir()
            (state / "venv").symlink_to((STATE / "venv").resolve(), target_is_directory=True)
            checkout = Path(tmp).resolve() / "checkout"
            profile = checkout / "ChatGPT/local-ai"
            shutil.copytree(HERE, profile, ignore=shutil.ignore_patterns("__pycache__"))
            for name in (".aider.conf.yml", ".aider.model.settings.yml", "CLAUDE.md",
                         "AGENTS.md", "ChatGPT/AGENTS.md", "docs/10_DATA_CLEARANCE.md"):
                (checkout / name).parent.mkdir(exist_ok=True)
                shutil.copyfile(root / name, checkout / name)
            subprocess.run(["git", "init", "--quiet", "-b", "local-ai-wip/test"], cwd=checkout, check=True)
            subprocess.run(["git", "add", "."], cwd=checkout, check=True)
            run = subprocess.run([profile / "start.sh"], cwd=checkout, input="/exit\n",
                                 capture_output=True, text=True, timeout=60,
                                 env={**os.environ, "PB_LOCAL_AI_STATE": str(state)})
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertIn("local-ai-wip/test", run.stdout)
        self.assertIn("2048", run.stdout)
        self.assertIn("read-only", run.stdout)


if __name__ == "__main__":
    unittest.main()
