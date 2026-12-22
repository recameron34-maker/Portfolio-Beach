#!/usr/bin/env bash
# pnpm check:audit:py (decision 0016): known vulnerabilities in the Python worker's locked
# dependencies. uv writes the lock as hashed requirements (the worker itself left out) and
# pip-audit checks exactly those versions against the PyPI advisory database. It needs the
# network; it installs nothing into the project. What it found is judged by
# tools/dependency-check/src/python-audit.mjs, which also lists the exceptions: an advisory with
# no fixed version yet, with its reason.
set -euo pipefail
cd "$(dirname "$0")/.."

requirements="$(mktemp)"
report="$(mktemp)"
trap 'rm -f "$requirements" "$report"' EXIT

uv export --project apps/worker-py --frozen --format requirements-txt --no-emit-project \
  > "$requirements"
# pip-audit ends in an error when it finds something and when it could not run. The report tells
# the two apart: without one the check fails.
uvx pip-audit@2.10.1 --require-hashes --disable-pip -r "$requirements" --format json \
  > "$report" || true
node tools/dependency-check/src/python-audit-cli.mjs "$report"
