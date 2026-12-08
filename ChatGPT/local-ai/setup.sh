#!/usr/bin/env bash
# Online bootstrap for a Mac. Run once, and again when refreshing the profile.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
state="${PB_LOCAL_AI_STATE:-$HOME/Library/Application Support/PortfolioBeach/local-ai}"
if [[ "$(uname -s)" != Darwin ]]; then
  echo "This installer targets macOS with Homebrew." >&2
  exit 1
fi
command -v brew >/dev/null || { echo "Install Homebrew from https://brew.sh then rerun setup." >&2; exit 1; }
brew install ollama python@3.12
mkdir -p "$state"
"$(brew --prefix python@3.12)/bin/python3.12" -m venv "$state/venv"
"$state/venv/bin/python" -m pip install 'aider-chat==0.86.2'
export TIKTOKEN_CACHE_DIR
TIKTOKEN_CACHE_DIR=$("$state/venv/bin/python" -c 'from importlib.metadata import distribution; print(distribution("litellm").locate_file("litellm/litellm_core_utils/tokenizers"))')
"$state/venv/bin/python" -c 'import tiktoken; tiktoken.get_encoding("cl100k_base"); tiktoken.get_encoding("o200k_base")'

export OLLAMA_HOST=127.0.0.1:11434
if ! curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  "$here/serve.sh" >"$state/ollama-setup.log" 2>&1 &
  server_pid=$!
  trap 'kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true' EXIT
  for _ in {1..60}; do
    if curl --noproxy '*' -fsS --max-time 1 http://127.0.0.1:11434/api/version >/dev/null 2>&1; then break; fi
    kill -0 "$server_pid" 2>/dev/null || { echo "See $state/ollama-setup.log" >&2; exit 1; }
    sleep 1
  done
fi
ollama pull qwen2.5-coder:7b
"$state/venv/bin/python" "$here/verify.py"
echo "Setup complete. Follow the offline smoke test in ChatGPT/local-ai/README.md."
