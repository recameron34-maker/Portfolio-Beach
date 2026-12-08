"""Launch the local coding profile, or prove one edit in a disposable checkout."""
import argparse
import ast
import os
import subprocess
import sys
from importlib.metadata import distribution
from pathlib import Path
from tempfile import TemporaryDirectory

import yaml

from verify import BASE, verify

PROFILE = Path(__file__).resolve().parent
WORKSPACE = PROFILE.parent
ROOT = WORKSPACE.parent
STATE = Path(os.environ.get("PB_LOCAL_AI_STATE", Path.home() / "Library/Application Support/PortfolioBeach/local-ai")).resolve()


def git(directory, *args):
    return subprocess.check_output(["git", "-C", str(directory), *args], text=True).strip()


def start(directory, history, extra_args):
    # Aider also searches these locations even when explicit profile files are supplied.
    search_dirs = {Path.home(), directory, Path(git(directory, "rev-parse", "--show-toplevel"))}
    config_files = [Path.home() / ".aider/oauth-keys.env"]
    for base in search_dirs:
        config_files.extend(base / name for name in (
            ".env", ".aider.conf.yml", ".aider.model.settings.yml", ".aider.model.metadata.json",
        ))
    for path in config_files:
        if not path.is_file():
            continue
        if path.parent == ROOT and path.name in {".aider.conf.yml", ".aider.model.settings.yml"}:
            try:
                matches = yaml.safe_load(path.read_text()) == yaml.safe_load((PROFILE / path.name).read_text())
            except yaml.YAMLError:
                matches = False
            if matches:
                continue
        raise ValueError(f"Aider would also load {path}. Use a clean checkout or account for this profile.")

    env = {key: os.environ[key] for key in ("HOME", "PATH", "LANG", "LC_CTYPE", "TERM", "TMPDIR") if key in os.environ}
    env.update({
        "OLLAMA_API_BASE": BASE,
        "OLLAMA_HOST": BASE,
        "LITELLM_LOCAL_MODEL_COST_MAP": "True",
        "HF_HUB_OFFLINE": "1",
        "TIKTOKEN_CACHE_DIR": str(distribution("litellm").locate_file("litellm/litellm_core_utils/tokenizers")),
    })
    command = [
        str(STATE / "venv/bin/aider"),
        "--config", str(PROFILE / ".aider.conf.yml"),
        "--model-settings-file", str(PROFILE / ".aider.model.settings.yml"),
        "--model-metadata-file", str(PROFILE / "model-metadata.json"),
        "--aiderignore", str(PROFILE / ".aiderignore"),
        "--subtree-only",
        "--input-history-file", str(history / "input-history"),
        "--chat-history-file", str(history / "chat-history.md"),
        *extra_args,
    ]
    subprocess.run(command, cwd=directory, env=env, check=True)


def smoke():
    with TemporaryDirectory(prefix="pb-aider-smoke-") as tmp:
        directory = Path(tmp).resolve()
        git(directory, "init", "--quiet")
        source = directory / "math_demo.py"
        baseline = "def add(a, b):\n    return a - b\n"
        source.write_text(baseline)
        git(directory, "add", source.name)
        git(directory, "-c", "user.name=Local smoke test", "-c", "user.email=smoke@portfolio.test",
            "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "Add synthetic example")
        head = git(directory, "rev-parse", "HEAD")
        start(directory, directory, [
            "--no-pretty", "--no-stream", "--yes-always", "--message",
            "Fix add in math_demo.py to return the sum of its arguments. Change only the return expression.",
            source.name,
        ])
        expected = ast.parse(baseline.replace("a - b", "a + b"))
        if ast.dump(ast.parse(source.read_text())) != ast.dump(expected):
            raise ValueError("The model did not make the expected addition edit.")
        if git(directory, "rev-parse", "HEAD") != head or git(directory, "diff", "--cached", "--name-only"):
            raise ValueError("The example was committed or staged.")
        if git(directory, "diff", "--name-only") != source.name:
            raise ValueError("Expected one unstaged edit to the example.")
        print("Smoke test passed. Aider applied the expected edit and left it uncommitted.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--smoke", action="store_true", help="Check a real edit in a temporary repository")
    args = parser.parse_args()
    if sys.platform == "darwin":
        for family in ("-inet", "-inet6"):
            route = subprocess.run(["/sbin/route", "-n", "get", family, "default"], capture_output=True)
            if route.returncode == 0:
                raise ValueError("Disconnect the Mac from external networks before the local session.")
    verify()
    if args.smoke:
        smoke()
        return
    branch = git(ROOT, "branch", "--show-current")
    if not branch.startswith("local-ai-wip/"):
        raise ValueError("Create a local-ai-wip/ work branch before starting Aider.")
    print(git(ROOT, "status", "--short", "--branch"), flush=True)
    rules = [ROOT / "CLAUDE.md", ROOT / "AGENTS.md", ROOT / "docs/10_DATA_CLEARANCE.md", WORKSPACE / "AGENTS.md"]
    start(WORKSPACE, STATE, [arg for rule in rules for arg in ("--read", str(rule))])


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, SyntaxError, subprocess.CalledProcessError) as error:
        sys.exit(f"Local session stopped: {error}")
