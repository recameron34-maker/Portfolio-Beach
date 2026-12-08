# Local coding on a Mac

This profile runs Aider 0.86.2 against the local Ollama model `qwen2.5-coder:7b`. It requests a 16,384-token context, up to 2,048 generated tokens per response, and a 2,048-token repository map. The 7B model is a starting point for a 16 GB Apple Silicon Mac. Memory use and response time depend on the Mac and the files you add.

## First run

1. While online, open Terminal in your Portfolio Beach clone. Fetch the profile and install its dependencies. The installer requires [Homebrew](https://brew.sh), downloads the model through Ollama, and installs Aider into its own Python 3.12 environment.

   ```sh
   git fetch origin local-ai-development
   git switch local-ai-development
   git switch -c local-ai-wip/lab
   git status --short --branch
   ChatGPT/local-ai/setup.sh
   ```

2. In the first terminal, start the loopback-only model server. If the Ollama app or a background service already owns port 11434, quit that instance before running the command. Leave this terminal open.

   ```sh
   ChatGPT/local-ai/serve.sh
   ```

3. Disconnect the Mac from external networks, including Ethernet if connected. In a second terminal at the repository root, run the smoke test. This exercises the model and the edit path while disconnected, including any subprocesses. The test checks that Aider fixed an addition function in a temporary Git repository and left the change uncommitted. It inspects the edited syntax without running model-generated code. A rejected edit fails the test.

   ```sh
   ChatGPT/local-ai/start.sh --smoke
   ```

4. Start a session on your development branch. Add a specific file with Aider's `/add` command, ask for one change, and inspect it with `/diff`. Type `/exit` to return to the shell. An example first task is to add a test for a missing synthetic valuation in the Lab.

   ```sh
   ChatGPT/local-ai/start.sh
   git diff -- ChatGPT
   python3 -m unittest discover -s ChatGPT/lab/secret -v
   ```

   Review the diff and commit the files you choose. Reconnect when ready to push. Use Ctrl-C in the server terminal to stop Ollama. During a response, `ollama ps` in another terminal shows the loaded model, processor allocation and context.

## What the session uses

- All three Aider model roles point to the same Ollama tag at `127.0.0.1:11434`. The Mac launcher checks for IPv4 and IPv6 default routes, the loopback listener and the installed model. Disconnect Wi-Fi, VPN, Ethernet and tethering before starting it. Setup downloads the current copy of the tag. Use `ollama list` to record the installed model ID if you need to reproduce a run.
- Aider starts in `ChatGPT/` with its subtree setting, reads the [root project rules](../../CLAUDE.md) and [local instructions](../AGENTS.md), and filters its repository map through the supplied ignore file. Only add synthetic, in-scope files. Aider and any shell commands you run retain your macOS user's permissions.
- The launcher passes a small set of environment variables and checks for additional Aider profiles or dotenv files in the locations Aider searches. The existing root model profiles are accepted when their settings match this profile. If the launcher names a conflicting file, use a clean checkout or a dedicated macOS account. Existing profiles remain available to your other sessions.
- Aider's update check, analytics, auto-commits, auto-lint and auto-tests are disabled. Run the relevant project checks yourself before committing. Aider's local tag cache is disposable. The model lives in Ollama's local storage. The venv and chat history live under `~/Library/Application Support/PortfolioBeach/local-ai/`.
- To check the running server separately, run `python3 ChatGPT/local-ai/verify.py`. For a model-independent test of the pinned client, stop Ollama, stay disconnected and run `python3 ChatGPT/local-ai/test_profile.py -v` after setup. That regression test uses a canned response on the same local port and checks the model, context and edit. The disconnected smoke test exercises the actual model.

The profile is for development. The application runtime and its Microsoft connector rehearsal have their own configuration. The repository's [synthetic-data rules](../../docs/10_DATA_CLEARANCE.md) apply to local coding sessions.
