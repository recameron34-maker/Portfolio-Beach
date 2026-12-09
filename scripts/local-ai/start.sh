#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/common.sh"
mac_only
need aider
[[ $# -le 1 ]] || fail "Usage: start.sh [--smoke | --verify]"
mode="${1:-edit}"
case "$mode" in edit|--smoke|--verify) ;; *) fail "Unknown mode." ;; esac
offline_confirm
state_init
if [[ "$mode" == edit ]]; then
  repo_check
  [[ -f "$STATE/smoke.ok" ]] || fail "Run start.sh --smoke offline first."
fi
server_start
model_check
offline_check
if [[ "$mode" == --verify ]]; then
  printf 'Verified: loopback listener, local weights and no default route. Not a firewall certification.\n'
elif [[ "$mode" == --smoke ]]; then
  rm -f "$STATE/smoke.ok"
  scratch="$(mktemp -d "$STATE/smoke.XXXXXXXX")"
  (
    cd "$scratch"
    git init -q
    printf 'hello world\n' > greeting.txt
    git add greeting.txt
    git -c core.hooksPath=/dev/null -c user.name='Synthetic Test' -c user.email=test@example.com -c commit.gpgsign=false commit -qm 'Synthetic fixture'
    agent --message 'Change greeting.txt to exactly one line: hello local. Do not change anything else.' --yes-always greeting.txt
    grep -qx 'hello local' greeting.txt && [[ "$(wc -l < greeting.txt | tr -d ' ')" == 1 ]] || fail "Smoke edit did not match."
    [[ "$(git status --porcelain --untracked-files=normal | grep -vE '^[?][?] \.aider\.tags\.cache[^/]*[/]?$')" == " M greeting.txt" ]] || fail "Unexpected files or staged changes in smoke repository."
    [[ "$(git diff --name-only)" == greeting.txt ]] || fail "Unexpected tracked edits or commit in smoke repository."
  )
  offline_check
  touch "$STATE/smoke.ok"
  printf 'Offline dummy edit passed. Scratch files remain under ignored local state.\n'
else
  cd "$ROOT"
  agent --read AGENTS.md --read CLAUDE.md --read docs/10_DATA_CLEARANCE.md
  printf '\nReview git status and git diff. Run the relevant tests and employer-data check before manually committing.\n'
fi
