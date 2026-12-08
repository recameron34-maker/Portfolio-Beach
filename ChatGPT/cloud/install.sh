#!/usr/bin/env bash
set -euo pipefail
cd /workspace/Portfolio-Beach
mkdir -p /workspace/scratch/portfolio-beach/bin
corepack enable --install-directory /workspace/scratch/portfolio-beach/bin pnpm
export PATH="/workspace/scratch/portfolio-beach/bin:$PATH"
export NODE_USE_ENV_PROXY=1
export COREPACK_HOME=/tmp/portfolio-beach-corepack
export UV_CACHE_DIR=/tmp/portfolio-beach-uv-cache
CI=1 pnpm install --frozen-lockfile --store-dir /tmp/portfolio-beach-pnpm-store
uv sync --project apps/worker-py --frozen
bash scripts/check-employer-data.sh
