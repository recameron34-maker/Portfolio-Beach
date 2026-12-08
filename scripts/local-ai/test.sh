#!/usr/bin/env bash
# Portable static checks. No model install, network, or user data.
set -euo pipefail
cd "$(dirname "$0")/../.."
for f in scripts/local-ai/*.sh; do bash -n "$f"; done
git check-ignore -q config/local/local-ai/agent-home
git check-ignore -q .aider.chat.history.md
git check-ignore -q .aider.tags.cache.v4/cache
# Ensure the root configs themselves are tracked or staged.
for f in AGENTS.md .aider.conf.yml .aider.model.settings.yml .aiderignore; do
  git ls-files --error-unmatch "$f" >/dev/null
done
printf 'local-ai static checks passed. macOS smoke test still required.\n'
# Exercise branch and dirty-tree rejections with a synthetic disposable repository.
source scripts/local-ai/common.sh
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
(
  ROOT="$fixture"
  cd "$ROOT"
  git init -q
  git -c core.hooksPath=/dev/null -c user.name='Synthetic Test' -c user.email=test@example.com -c commit.gpgsign=false commit --allow-empty -qm 'Synthetic fixture'
  git branch -M main
  if (repo_check) >"$fixture/result" 2>&1; then fail "main unexpectedly accepted"; fi
  grep -q 'Use a local-ai-wip/' "$fixture/result"
  git switch -qc local-ai-wip/test
  if (repo_check) >"$fixture/result" 2>&1; then fail "dirty tree unexpectedly accepted"; fi
  grep -q 'Working tree must be clean' "$fixture/result"
)
printf 'local-ai branch and dirty-tree rejection checks passed.\n'
