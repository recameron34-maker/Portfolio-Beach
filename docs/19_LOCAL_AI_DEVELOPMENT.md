# 19: Local AI development (optional, synthetic-only)

## Scope and approval

This is a supervised alternative for small development tasks on an approved Mac, not a change to the cloud builder, production architecture, runtime AI adapter or data clearance policy. Follow docs/10 and docs/16. The repository must be private before use under those policies; verify its visibility with the owner. No employer information, secrets or real records, even offline. Do not use an unapproved device or copy the repo outside approved locations.

The starting configuration targets a 16 GB Apple Silicon Mac: Qwen2.5-Coder 7B via Ollama, 16,384 context tokens, one loaded model, one parallel request, a 2,048-token repository map. This is a starting point, not a benchmark. Keep edits small and monitor Activity Monitor memory pressure. Do not assume a local model is competent for security or financial changes.

## 1. Prepare while online

On the approved Mac, in the primary local clone of the reviewed branch:

    bash scripts/local-ai/setup.sh

Homebrew must already be installed and approved. Setup installs Homebrew Bash, Ollama and pipx, then Aider if missing, and downloads the model into ignored local state. Stop any existing Ollama app or service first; the launcher does not reuse it. Verify the tool versions and model license with IT before use; the setup does not pin package versions or replace a working Aider install. A tool update requires a new smoke test.

Run the existing dependency preparation from README and docs/12 while online, using the lockfiles (pnpm install --frozen-lockfile, and uv sync --locked in apps/worker-py). Install Playwright browser assets if needed. Do not download or install dependencies during an offline agent session.

Create config/local/denylist.txt manually as specified in docs/10. Never give the contents to Aider. Check that the existing pre-push hook invokes scripts/check-employer-data.sh; setup preserves existing hooks. Homebrew Bash must precede macOS Bash 3.2 on PATH when running the existing checks. The local clone must have no root .env file.

## 2. Verify offline before editing

Turn Wi-Fi off, unplug Ethernet, disable VPN, tethering and other external links. Keep them disconnected until Aider and Ollama exit. On the approved Mac:

    bash scripts/local-ai/test.sh
    bash scripts/local-ai/verify.sh
    bash scripts/local-ai/start.sh --smoke

The first checks shell syntax and Git exclusions. The second starts its own loopback server, confirms weights exist and checks for default routes. The third asks Aider to edit a single synthetic text file in a disposable Git repository inside ignored local state, then verifies the result. Neither reads application files into the model. A successful smoke test is a prerequisite for normal launch. If it fails, inspect local logs, do not weaken the guard.

## 3. Edit on a throwaway branch

From the reviewed setup branch with a clean working tree:

    git switch -c local-ai-wip/first-task
    bash scripts/local-ai/start.sh

Start with a small UI or documentation change. Ask for a plan, then add only the files needed using Aider's /add and /read-only commands. The launcher loads AGENTS.md, CLAUDE.md and the data clearance policy read-only; read the applicable docs before each task. Use /diff and /drop to review and reduce context. Do not use /run, /web, /git, /commit or shell escapes. Exit with /exit.

Auto commits, automatic tests and shell suggestions are disabled. The owner reviews every edit and runs tests explicitly. Start the next session from a clean committed or reverted tree. Never merge or push from the agent session.

## 4. Validate and review

After exit, while still offline, review git status and git diff, including new files, then run appropriate existing checks:

    pnpm check:employer-data
    pnpm check:style
    pnpm typecheck
    pnpm lint
    pnpm test
    pnpm test:rls
    pnpm test:calc
    pnpm test:workflows

Use the README and docs/12 for additional module-specific suites. Tests that require package registries or external APIs are separate, approved online work. Financial calculations and permission changes require the full applicable negative tests and human review. Append the session log manually; it is excluded from the repo map to limit context.

Before reconnecting, exit the agent, confirm the launcher-owned Ollama server is stopped, and inspect remaining processes. Only then decide whether to commit and manually push to a private approved remote. Open a normal human-reviewed PR; CI gates are unchanged.

## 5. Limits and containment

The launcher binds its own Ollama process to 127.0.0.1:11434, disables Ollama cloud features, pins all three Aider model roles to the local model and clears inherited environment credentials for the agent. It suppresses known update, analytics and URL features. Model weights, local homes and history live under config/local/local-ai; Aider map caches and default history files are Git-ignored. Git ignore and Aider ignore are context and accidental-commit controls, not filesystem access controls. Local histories and logs are not encrypted by these scripts; protect and delete them under device policy.

The default-route check and listener inspection are diagnostic checks, not proof of zero egress. No-default-route networks can still reach LAN peers. Aider and subprocesses have ordinary user filesystem access; a separate HOME is not a sandbox. Do not grant access to sensitive files, approve arbitrary commands, reconnect during a session or use direct Aider launch as a bypass. For stronger protection, have IT enforce outbound denial of non-loopback traffic for the agent, model and subprocesses, or use an approved isolated environment. Use lsof -nP -i during a dummy session to inspect sockets; a snapshot does not prove that no packets left. A Mac firewall configuration and live test are outside this repository change.

Aider may attempt incidental network access through its dependencies even with known settings disabled. Physical disconnection is required by this initial workflow, not just a firewall claim. Keep Wi-Fi off for the full session. If a default route remains, diagnose it rather than bypassing the check.

References checked 2026-12-08: https://aider.chat/docs/config/options.html, https://aider.chat/docs/llms/ollama.html, https://aider.chat/docs/config/adv-model-settings.html, https://github.com/ollama/ollama/blob/main/docs/faq.mdx. Recheck when upgrading.

## 6. Decision

Keep the existing cloud builder and runtime mock defaults. Choose Aider over a fully autonomous shell agent to reduce context pressure and make edits reviewable on 16 GB. OpenCode, larger weights and application runtime inference are separate future decisions. No new application dependencies, permissions, deployments or production data paths are introduced.
