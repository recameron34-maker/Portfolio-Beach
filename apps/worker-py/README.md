# worker-py

Python side of Portfolio Beach. In Phase 0 it holds `calc_check`, the independent implementation of `docs/08` that cross-checks `packages/calc` (SEC-9.6). Document parsing arrives in a later phase. Office files are made in TypeScript (`packages/report-engine`, decision 0031, D1): `tests/test_report_files.py` opens the engine's samples in `tests/samples/` with openpyxl, python-docx and python-pptx, development dependencies only, so Python checks a file and never makes one (D2). From the repository root, `PB_WRITE_PYTHON_SAMPLES=1 pnpm exec vitest run packages/report-engine/src/python-samples.test.ts` writes the samples again.

```bash
uv sync                                  # one-time environment (uv.lock is committed)
uv run pytest -q                         # golden fixtures (shared with packages/calc) + Hypothesis properties
uv run ruff check . && uv run mypy src   # lint and strict typing
python -m calc_check.cross_check <cases.json>   # compare TS results; run via `pnpm --filter @pb/calc cross-check`
```

`calc_check` is deliberately written without reference to the TypeScript internals so the two implementations are separate evidence.
