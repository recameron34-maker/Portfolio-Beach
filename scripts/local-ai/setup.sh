#!/usr/bin/env bash
# Online preparation only. No project code is sent to the model.
set -euo pipefail
source "$(dirname "$0")/common.sh"
mac_only
need brew
printf 'Use only an approved device and synthetic-only checkout. Type SETUP to install tools and weights online: '
read -r answer
[[ "$answer" == SETUP ]] || fail "Setup cancelled."
brew install bash ollama pipx
if ! command -v aider >/dev/null 2>&1; then
  pipx install aider-chat
fi
need aider
state_init
server_start
server_env ollama pull "$MODEL"
model_check
server_stop
SERVER_PID=
cd "$ROOT"
if [[ -n "$(git config --get core.hooksPath || true)" ]]; then
  fail "Custom hooks path detected. Have the owner integrate the existing employer-data hook manually."
fi
if [[ ! -e "$(git rev-parse --git-path hooks/pre-push)" ]]; then
  bash scripts/install-hooks.sh
else
  printf 'Existing pre-push hook preserved; verify that it runs the employer-data check.\n'
fi
printf 'Installed tools:\n'
ollama --version || true
printf 'Setup complete. Add the deny list locally, prepare dependencies, disconnect networking, then run the smoke test.\n'
