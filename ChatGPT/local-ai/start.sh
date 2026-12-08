#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
state="${PB_LOCAL_AI_STATE:-$HOME/Library/Application Support/PortfolioBeach/local-ai}"
if [[ ! -x "$state/venv/bin/aider" ]]; then
  echo "Install the profile with ChatGPT/local-ai/setup.sh first." >&2
  exit 1
fi
exec "$state/venv/bin/python" "$here/session.py" "$@"
