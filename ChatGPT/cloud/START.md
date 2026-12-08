# Portfolio Beach development

Cloud tasks already run in isolated environments. Use the existing checkout at /workspace/Portfolio-Beach. Only create a Git worktree when the user explicitly requests one. Use synthetic data and the built-in mock adapters. The local workflow requires no credentials, external Postgres, or Docker.

In each shell, run:
```bash
cd /workspace/Portfolio-Beach
export PATH=/workspace/scratch/portfolio-beach/bin:$PATH NODE_USE_ENV_PROXY=1 COREPACK_HOME=/tmp/portfolio-beach-corepack UV_CACHE_DIR=/tmp/portfolio-beach-uv-cache
```

The snapshot can retain installed dependencies and the ignored synthetic dataset and local database. Re-run the environment install script if dependencies or the pnpm shim are missing, or if a lockfile changes. From the checkout root, build the TypeScript projects and initialize synthetic data if needed:
```bash
set -e
pnpm typecheck
if [ ! -s .synthetic/dataset.json ]; then
  node tools/synthetic/dist/cli.js generate --profile small --seed 42 --out .synthetic/
fi
mkdir -p .pglite
if [ ! -s .pglite/dev/PG_VERSION ]; then
  env -u PB_DATABASE_URL PB_PGLITE_DIR="$PWD/.pglite/dev" node packages/db/dist/cli/seed.js "$PWD/.synthetic/dataset.json"
fi
```

Check that ports 3001 and 5173 are available, or reuse listeners already running for this checkout. In separate long-running shell sessions at the checkout root, start the API and the web app using the commands below. Start them again in a new task when needed because live processes do not survive snapshot restoration. The API command runs from the root so its relative data directories resolve there.

API:
```bash
env -u PB_DATABASE_URL NODE_ENV=development PB_MOCK_IDENTITY=true PB_MOCK_USERS="$PWD/.synthetic/dataset.json" PB_CONFIG_DIR="$PWD/config" PB_PGLITE_DIR="$PWD/.pglite/dev" PORT=3001 node --enable-source-maps apps/api/dist/main.js
```

Web:
```bash
PB_API_URL=http://127.0.0.1:3001 pnpm --filter @pb/web exec vite --host 0.0.0.0 --port 5173 --strictPort
```

For readiness, request /health/ready on port 3001 and verify that status is ok and the database check is true. On port 5173, verify that / serves the web app and /api/v1/auth/mock-users returns the seeded mock users through Vite's proxy. Use a returned synthetic user's externalId as the bearer credential for a local GET to /api/v1/investments when checking the seeded portfolio.

Verification commands from the checkout root include pnpm build, pnpm test --maxWorkers=3, and uv run --project apps/worker-py --frozen pytest.
