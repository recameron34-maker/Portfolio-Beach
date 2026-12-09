#!/usr/bin/env bash
# Shared helpers. Source from the launcher scripts; no network actions on import.
set -euo pipefail
umask 077
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
STATE="$ROOT/config/local/local-ai"
MODEL=qwen2.5-coder:7b
URL=http://127.0.0.1:11434
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

fail() { printf 'local-ai: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null || fail "Missing $1; run setup on an approved device."; }
mac_only() { [[ "$(uname -s)" == Darwin ]] || fail "This launcher targets macOS."; }
state_init() {
  mkdir -p "$STATE/ollama" "$STATE/agent-home" "$STATE/models"
  chmod 700 "$STATE" "$STATE/ollama" "$STATE/agent-home" "$STATE/models"
  git -C "$ROOT" check-ignore -q "$STATE/agent-home" || fail "Local state is not Git-ignored."
}
offline_check() {
  # No default route is necessary, not sufficient: LAN routes may remain.
  if /sbin/route -n get -inet default >/dev/null 2>&1 ||
     /sbin/route -n get -inet6 default >/dev/null 2>&1; then
    fail "Default network route present. Disconnect Wi-Fi, Ethernet, VPN and tethering."
  fi
}
offline_confirm() {
  offline_check
  printf 'Confirm all external networking is disconnected for this session. Type OFFLINE: '
  read -r answer
  [[ "$answer" == OFFLINE ]] || fail "Offline confirmation required."
}
repo_check() {
  cd "$ROOT"
  local branch
  branch="$(git symbolic-ref --quiet --short HEAD)" || fail "Detached HEAD."
  case "$branch" in local-ai-wip/*) ;; *) fail "Use a local-ai-wip/ branch, never main or the setup branch." ;; esac
  [[ -z "$(git status --porcelain --untracked-files=normal)" ]] || fail "Working tree must be clean at session start."
  [[ ! -e .env && ! -L .env ]] || fail "Root .env exists; use a clean synthetic-only checkout without it."
  [[ -s config/local/denylist.txt ]] || fail "Create the local deny list per docs/10. Do not paste its contents into chat."
  [[ -z "$(git config --get core.hooksPath || true)" ]] || fail "Custom hooks path requires separate owner review; use the standard hook path for this launcher."
  [[ -x "$(git rev-parse --git-path hooks/pre-push)" ]] || fail "Install and verify the repository pre-push hook."
  # The existing checker uses mapfile, which requires modern Bash on macOS.
  bash -c '(( BASH_VERSINFO[0] >= 4 ))' || fail "Modern Bash required; run setup first."
  bash scripts/check-employer-data.sh
}
SERVER_ENV=(env -i HOME="$STATE/ollama" PATH="$PATH"
  OLLAMA_MODELS="$STATE/models" OLLAMA_HOST=127.0.0.1:11434
  OLLAMA_NO_CLOUD=1 OLLAMA_CONTEXT_LENGTH=16384 OLLAMA_NUM_PARALLEL=1
  OLLAMA_MAX_LOADED_MODELS=1)
server_env() { "${SERVER_ENV[@]}" "$@"; }
server_stop() {
  if [[ -n "${SERVER_PID:-}" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
server_start() {
  need ollama; need lsof; need curl
  # Never reuse an unknown server or silently kill someone else's process.
  if lsof -nP -iTCP:11434 -sTCP:LISTEN -t >/dev/null 2>&1; then
    fail "Port 11434 is occupied. Quit the Ollama app or stop its existing service first."
  fi
  "${SERVER_ENV[@]}" ollama serve >"$STATE/server.log" 2>&1 &
  SERVER_PID=$!
  trap server_stop EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  local i
  for ((i=0; i<30; i++)); do
    kill -0 "$SERVER_PID" 2>/dev/null || fail "Ollama exited; inspect the local server log."
    if curl --noproxy '*' -fsS --max-time 2 "$URL/api/tags" >/dev/null 2>&1; then
      listener_check
      return
    fi
    sleep 1
  done
  fail "Ollama did not become ready; inspect the local server log."
}
listener_check() {
  local names
  names="$(lsof -nP -a -p "$SERVER_PID" -iTCP:11434 -sTCP:LISTEN -Fn | sed -n 's/^n//p')"
  [[ "$names" == "127.0.0.1:11434" ]] || fail "Ollama listener is not exclusively IPv4 loopback."
}
model_check() {
  server_env ollama show "$MODEL" >/dev/null || fail "Local weights unavailable. Run setup online first."
}
agent() {
  # Strip inherited cloud keys, proxies, Git credentials and user Aider config.
  env -i HOME="$STATE/agent-home" PATH="$PATH" TERM="${TERM:-xterm}" \
    OLLAMA_API_BASE="$URL" LITELLM_LOCAL_MODEL_COST_MAP=True \
    HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_DATASETS_OFFLINE=1 \
    DO_NOT_TRACK=1 GIT_TERMINAL_PROMPT=0 \
    aider --config "$ROOT/.aider.conf.yml" --env-file /dev/null \
    --model-settings-file "$ROOT/.aider.model.settings.yml" \
    --aiderignore "$ROOT/.aiderignore" \
    --input-history-file "$STATE/input.history" \
    --chat-history-file "$STATE/chat.history.md" "$@"
}
